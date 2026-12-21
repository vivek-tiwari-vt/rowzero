# Technical Specification Document: RowZero 3.0

---

## 1. System Architecture & Runtime Components

RowZero consists of three decoupled services plus transactional/analytical persistence:

1. **`apps/web` (Next.js 15+ App Router, TypeScript 5.7+, React 19):**
   - Renders the zero-login 4-Zone Operational Command Center (`/`), 3-Way Benchmark Arena (`/arena`), Custom Data Onboarding Wizard (`/connect`), and Nebius/NVIDIA FinOps & Spot Preemption Telemetry (`/finops`).
   - Consumes `GET /api/v1/workspaces/{id}/stream` via `EventSource` (SSE) and sends mutations via typed `fetch` helpers.

2. **`apps/api` (Python 3.12, FastAPI, SQLAlchemy 2.0 Async, DuckDB, Redis):**
   - Owns workspace state (PostgreSQL 16; host port `5433` in native local development, ADR-010), analytical cohort snapshots (in-process read-only DuckDB), per-address sliding-window rate limiting (counted in the API process's memory; Redis is provisioned but unused, see `docs/07-DECISION-LOG.md` §7, Phase 3), schema/PII profiling, constraint-checked counterfactual ranking, and SSE broadcasting.
   - Connects **directly** to **Nebius Token Factory** (`https://api.tokenfactory.nebius.com/v1`) via `openai.AsyncOpenAI`—zero third-party LLM routers permitted.
   - Holds two worker URLs (ADR-009): `GPU_WORKER_URL` (primary, remote GPU) and `GPU_WORKER_FALLBACK_URL` (always-on `KumoTabular` small on CPU). `gpu_client.py` tries the primary first and moves to the fallback when a call fails with a transport error (including a timeout) or a 5xx answer: the health check waits 1 second, a score call waits `GPU_TIMEOUT_S` (default 3 seconds). A failed tier is not tried again for 30 seconds, then it is tried first again. A 4xx answer is a refused request and is not retried on the fallback. Context bundles are pushed to both.
   - Never opens connections to visitor-supplied hosts unless `ALLOW_EXTERNAL_DB_URI=true` (default `false`, ADR-011).

3. **`services/gpu_worker` (Python 3.12, PyTorch 2.7+, CUDA 12.6, FastAPI/Uvicorn):**
   - Deployed on a **Nebius AI Cloud NVIDIA GPU** (Preemptible Spot GPU VM such as L40S / H100 / RTX PRO 6000, or Nebius Serverless AI Endpoint).
   - Wraps **NVIDIA Structured Data Models** (PyPI `structured-data-models`, `import sdm`: `sdm.models.KumoLabsTLP` for <=10-class tabular-language classification and `sdm.models.KumoTabular` for numeric quantile forecasts) + **OOD Drift Sentinel** + **Batched Counterfactual Tensor Evaluation**.
   - Traps `SIGTERM` on Spot preemption and flushes active context bundles to **Nebius Object Storage (S3-compatible)** within 5 seconds.

---

## 2. GPU Foundation Adapter & Fallback Isolation (`services/gpu_worker/adapters/tabular_foundation.py`)

### 2.1 Why an Explicit Adapter Contract Is Required
`NVIDIA/structured-data-models` (`sdm.models.KumoLabsTLP` and `sdm.models.KumoTabular`) was open-sourced in mid-December 2026. `scripts/verify_phase0.py` checks the installed class signatures; `tabular_foundation.py` is the only module that imports `sdm` or `torch` (ADR-008, enforced in `ruff.toml`). Weights: `nvidia/Kumo-Labs-Tabular-Language-Predictor` and `nvidia/Kumo-Tabular`, public, revisions pinned.

To ensure local development and CI tests run on non-GPU laptops without blocking frontend/API work—while guaranteeing real GPU execution in production—`GPU_EXECUTION_BACKEND` selects the mode and the worker reports exactly one of three `engine_used` labels (ADR-008):
- `kumo-tlp+kumo-tabular-large-cuda` — `GPU_EXECUTION_BACKEND=cuda` (production Nebius AI Cloud). Requires `torch.cuda.is_available() == True` and loads `KumoLabsTLP` and `KumoTabular` large; raises a hard startup error if CUDA or weights are missing. `HF_HUB_OFFLINE=1` after cache warm-up. Whether `sdm` exposes a `bfloat16` option is checked in the GPU session (decision log O-6).
- `kumo-tabular-small-cpu` — `GPU_EXECUTION_BACKEND=auto` with `sdm` installed and no GPU: real `KumoTabular(size="small", device="cpu")`. Also the always-on failover tier.
- `cpu-dev-fallback` — `auto` without `sdm` (unit tests, CI): `CalibratedHybridFallbackEngine` (vectorized feature similarity over `anchor_df` + policy-predicate evaluation).

`KumoTabular` does not read free text, so the two non-TLP tiers apply the plain-English policy through the same policy-predicate layer, and the badge marks them as degraded (O-3). `/api/v1/health` and the UI badge always show the engine that actually answered.

Within a tier one classifier scores both the baseline row and every perturbed row of a Delta-EV sweep, in the same batch (`KumoLabsTLP` on the GPU tier, `KumoTabular` classification on the CPU tier); `KumoTabular` regression is used only for quantiles (O-12). The adapter calls `fit(...)` once per context bundle and `predict(...)` per batch; quantiles `q100`/`q500`/`q900` map to `p10`/`p50`/`p90`.

Rules the worker follows (Phase 2):
- **Column types are fixed by the bundle** (`column_kinds`), never inferred from the rows of a request. A what-if batch is copies of one row, and inferring types from it would type its columns differently from the anchors.
- **A model holds one fitted context.** The worker keeps every bundle and refits when a request is for another workspace; fit and predict of one request run under one lock, off the event loop. Every fit starts from the same seed, so one bundle always gives the same scores.
- **Policy-predicate layer** (`adapters/policy_predicates.py`, used by the two non-TLP tiers). Three forms are read from the policy text: `column <comparison> number`, category values named in the text, and phrases after "mentions" or "`<text column>` flags". Each becomes a 0/1 column that replaces the free-text columns in the model's features, for anchors and scored rows alike; the anchors decide what the columns mean. Only columns of the bundle are read. `POST /context/sync` returns the predicates found and the clauses in which none was found.
- **The GPU tier gets the text itself:** the policy as `description`, plus `column_descriptions` and `class_descriptions`, passed to `KumoLabsTLP.fit`; free-text columns are typed `text`.
- Outcome columns (`target_column`, `regression_column`) may not be listed in `column_kinds`, and are ignored when they appear in a scored row.

### 2.2 Python Data Structures
```python
from pydantic import BaseModel, Field
from typing import Any, Literal

class AnchorRowSpec(BaseModel):
    row_data: dict[str, Any]                    # may hold a number under `regression_column`; absent or null is allowed, see below
    label: str                                  # one of the described classes
    rationale: str | None = None

class GPUContextBundle(BaseModel):
    workspace_id: str
    policy_version: int
    task_type: Literal["classification", "hybrid"]   # hybrid = classes + quantiles of `regression_column`
    target_column: str
    regression_column: str | None = None
    natural_language_policy: str
    column_descriptions: dict[str, str]
    class_descriptions: dict[str, str] = Field(min_length=2)  # 2..10 classes; more is a 422 naming the limit
    safe_classes: list[str] = Field(min_length=1)
    column_kinds: dict[str, Literal["numeric", "categorical", "free_text"]]  # the feature columns, from the profiler
    anchors: list[AnchorRowSpec] = Field(min_length=2)

class GPUBatchScoreRequest(BaseModel):
    workspace_id: str
    rows: list[dict[str, Any]] = Field(..., min_length=1, max_length=128)
    context_key: str | None = None              # the key a sync returned; a mismatch with the served bundle is a 409

class GPURowScore(BaseModel):
    predicted_class: str
    class_probabilities: dict[str, float]
    p_safe: float
    quantiles: dict[str, float] | None = None   # {"p10": float, "p50": float, "p90": float}
    ood_score: float                            # [0.0, 1.0]

class GPUBatchScoreResponse(BaseModel):
    scores: list[GPURowScore]
    gpu_inference_ms: float
    gpu_device_name: str
    gpu_vram_allocated_mb: float
    engine_used: str                            # one of the three labels in §2.1
    context_key: str                            # identifies the bundle that scored this batch
    unobserved_classes: list[str] = Field(default_factory=list)  # classes with no enabled anchor; scored 0.0 (O-11)

class ContextSyncResponse(BaseModel):
    workspace_id: str
    policy_version: int
    anchor_count: int
    context_key: str
    persisted: bool                             # false for `?persist=false`: served from memory, not checkpointed
    engine_used: str
    policy_predicates: list[str]                # empty on the GPU tier, which reads the text itself
    policy_clauses_not_applied: list[str]
    unobserved_classes: list[str]
    fit_ms: float
    checkpoint_ms: float
```
The code is `services/gpu_worker/contracts.py`; every contract rejects unknown keys. The API holds its own copy in `apps/api/app/schemas/gpu.py`; `tests/test_gpu_client.py` fails when the two drift.

Regression values (`hybrid` bundles): the value under `regression_column` is a number, or absent or null, in each anchor's `row_data`. At least 2 anchors need a number. An anchor without one still teaches the classes and is left out of the quantile model.

### 2.3 Worker Endpoints & Checkpoints (`server.py`, `worker.py`, `checkpoint_store.py`)
| Endpoint | Behaviour |
|---|---|
| `GET /health` | `status`, `engine_used`, `device_name`, `vram_mb`, `workspaces`, `checkpoint_store`, `last_checkpoint_at` (UTC), `last_restore_ms`. |
| `POST /context/sync` | Body `GPUContextBundle`. Fits the engine, writes the bundle to the checkpoint store, returns `ContextSyncResponse`. If the write fails the sync fails and the bundle is not served. With `?persist=true` (the default) the bundle is checkpointed. With `?persist=false` it is served from memory only: no checkpoint is written, the shutdown flush and the preemption drill skip it, and it is gone after a restart (the arena uses this). |
| `POST /score` | Body `GPUBatchScoreRequest`, returns `GPUBatchScoreResponse`. `404` with the instruction to sync first when the workspace has no bundle. `409` when `context_key` is set and is not the key of the bundle being served (a stale context); the API then syncs again and retries once. |
| `POST /preemption/simulate` | Flushes, forgets every bundle, reloads them from the store and refits the live workspace. Returns `flush_ms`, `restore_ms`, `refit_ms`, `recovery_ms`, `bundles_restored`, `anchors_restored`, `zero_loss`, `checkpoint_store`, `engine_used`. |

Checkpoints are one JSON object per workspace, `contexts/<workspace_id>.json`, in `S3_BUCKET_NAME` (path-style addressing). On start the worker reloads every bundle; on `SIGTERM` uvicorn runs the shutdown step, which writes every bundle again before the process exits. Without `S3_ENDPOINT_URL` the store is in memory and `/health` reports `memory (not durable)`.

Anchors are sampled stratified by class (one per class first, when the budget allows), and all three arena lanes receive the same anchors.

---

## 3. Mathematical Specifications

### 3.1 Constrained Expected-Value (`Delta-EV`) Counterfactual Optimization
Let an incoming row $x$ have value-at-risk $V(x) > 0$ and baseline safe-outcome probability:
$$P_{	ext{safe}}(x) = \sum_{c \in \mathcal{C}_{	ext{safe}}} P(y = c \mid x, \mathcal{B})$$
where $\mathcal{B}$ is the active `GPUContextBundle` (anchor rows + plain-English policy).

When $1 - P_{	ext{safe}}(x) \ge 	au_{	ext{risk}}$:
1. **Candidate Enumeration & Constraint Pruning:**
   Given controllable levers $\mathcal{L} = \{l_1, \dots, l_k\}$, enumerate every single-lever change and every two-lever combination of different levers (an option equal to the row's current value is skipped). Evaluate each lever option's declarative `constraint_expr` on the row with the change applied (safe Python `ast` expression evaluator supporting comparisons and boolean operators over the row's fields; never `eval`) to retain only feasible interventions $\mathcal{A}(x) = \{a_1, \dots, a_m\}$, and only then keep the $M = 64$ with the lowest direct cost (prune first, cap second).
2. **Single Batched GPU Forward Pass:**
   Construct perturbed rows $\{x \oplus a_1, \dots, x \oplus a_m\}$ and invoke `gpu_worker /score` in **one batched tensor call**, with the unchanged row as the first row of the same batch, so latency scales sub-linearly with candidate count.
3. **Net Expected Value Ranking:**
   For each feasible candidate $a_j$:
   $$\Delta P_{	ext{safe}}(a_j) = P_{	ext{safe}}(x \oplus a_j) - P_{	ext{safe}}(x)$$
   $$	ext{TotalCost}(a_j, x) = 	ext{DirectCost}(a_j) + 	ext{FrictionRate}(a_j) \cdot V(x)$$
   $$\Delta 	ext{EV}(a_j, x) = \Delta P_{	ext{safe}}(a_j) \cdot V(x) - 	ext{TotalCost}(a_j, x)$$
   Rank descending by $\Delta 	ext{EV}(a_j, x)$, breaking ties by lower $	ext{TotalCost}(a_j, x)$. Retain top 3 interventions with $\Delta 	ext{EV} > 0$.

As built (Phase 3, `counterfactual.py`, `scoring.py`): the baseline row is scored in the same batch as its changed copies, so every $\Delta P_{safe}$ is against the same forward pass. A two-lever combination has the summed direct cost and a friction rate of `min(1, sum of the two rates)`. Constraints are checked on the changed row, and a cell that is missing or of the wrong type fails a constraint. Candidates are sorted by direct cost after pruning, and the top 64 are scored. The sweep runs only for a risky row with a value at risk above 0. Ranking keeps actions with $\Delta$EV > 0 and returns at most 3, ordered by $\Delta$EV rounded to the cent; two actions equal to the cent go to the lower total cost, because a difference of floating-point noise is not a real difference.

### 3.2 Out-of-Distribution (OOD) Drift Sentinel (`ood_sentinel.py`)
Combine standardized numeric feature distance and predictive predictive entropy:
1. Compute robust median/IQR z-scores $z(x)$ across numeric features relative to active anchors (plus historical reference baseline) and take standardized distance $d_{	ext{num}}(x) = \min\left(1.0, rac{\|z(x)\|_2}{3\sqrt{d_{	ext{num}}}}
ight)$.
2. Compute normalized Shannon entropy of class probabilities $H_{	ext{norm}}(x) = -rac{1}{\ln |\mathcal{C}|} \sum_{c \in \mathcal{C}} P(c \mid x) \ln \max(P(c \mid x), 10^{-9})$.
3. Combine into `ood_score` $= 0.65 \cdot d_{	ext{num}}(x) + 0.35 \cdot H_{	ext{norm}}(x) \in [0, 1]$. Flag `is_ood = (ood_score >= policy.ood_threshold)`.

As built (Phase 2): the reference is the active anchors only. The scale of a column is the larger of `IQR / 1.349` and the standard deviation, because counts and lever-like columns often have an IQR of 0 among 32 anchors; a constant column is measured against `max(1, |median|)`. Missing or non-numeric cells add no distance. **Known limit of the formula:** distance contributes at most 0.65, so a far-out row the model is certain about scores 0.65 and is not flagged at the default threshold of 0.78; a row is flagged only when it is far and the model is unsure (normalised entropy of at least 0.37).

---

## 4. Direct Nebius Token Factory & Code-Verified Forensics (`forensics_agent.py`, `forensics_sandbox.py`)

`nebius_llm.py` is the only module that imports `openai`; `forensics_sandbox.py` is the only module that imports `duckdb` (both enforced in `ruff.toml`). `forensics_agent.py` runs the tool loop and calls the sandbox for every query.

### 4.1 Startup Compliance & Dynamic Model Discovery
1. Validate `settings.NEBIUS_BASE_URL`: parse hostname and assert it ends with `.nebius.com` or `.nebius.cloud` (rejecting third-party routers like `openrouter.ai`, `together.xyz`, `fireworks.ai`).
2. Call `GET /models?verbose=true` at FastAPI startup, falling back to `/models`. Match slugs case-insensitively with `.`, `_` and `-` treated as equal (ADR-007):
   - Auto-select **Fast Model** (`NEBIUS_FAST_MODEL_ID` override, else priority: `nemotron-3.5-lightning` -> `nemotron*nano` -> `nemotron*flash` -> `nemotron*super`).
   - Auto-select **Reasoning + Vision Model** (`NEBIUS_REASONING_MODEL_ID` override, else priority: `nemotron-3.5-super-vl` -> `nemotron-3-ultra` -> `nemotron*ultra` -> `nemotron*super` -> `nemotron*`).
   - Expose resolved slugs in `GET /api/v1/health`. With no key configured, `/health` reports `connected: false` and the app still starts.
3. Every call normalises `message.content` (`str` or list of parts) and strips `<think>...</think>` before JSON parsing. Structured extraction calls pass `extra_body={"chat_template_kwargs": {"enable_thinking": False}}`; deep forensics with thinking on uses `max_tokens >= 4096`.
4. Vision (ADR-007): `/connect` sends a dropped image and receives a draft schema, sample anchors and policy; a Forensics run attaches the flagged row's Visual Evidence image. Evidence images are rendered from PII-masked payloads. The model may describe an image; it may not introduce a figure from one.
   Image limits as built (Token Factory documents none, O-8): `POST /workspaces/{slug}/ingest` takes one image per request (the multipart field `file`), at most 4 MB, and accepts PNG, JPEG or WebP, recognised by the first bytes and not the file name; anything else is read as a CSV or Parquet table. The draft's sample rows (at most 12) are PII-masked before they are returned, and nothing is stored: the draft is for the operator to edit. The image itself reaches the model unredacted (O-14).

### 4.2 Zero-Hallucination DuckDB Verification Protocol
When investigating decision `D`:
1. `forensics_sandbox.py` copies the workspace's recent stream decisions (`workspace_events`, the last 50, PII-masked, without the outcome label) and its enabled anchors (`anchor_events`) into an isolated in-memory DuckDB database. Then it sets `memory_limit = '256MB'`, `enable_external_access = false`, `autoinstall_known_extensions = false`, `autoload_known_extensions = false` and `lock_configuration = true`, so the settings cannot be reopened by a query.
2. SQL guard, parser-based. The text goes through DuckDB's own statement parser (`extract_statements`); it runs only if it is exactly one statement and that statement's type is `SELECT` (a `WITH ... SELECT` is one). Text that does not parse, several statements, and any other type (`INSERT`, `DROP`, `COPY`, `ATTACH`, `INSTALL`, `LOAD`, ...) are refused with a message that the model reads and can correct. A keyword list was not used: it blocks column names that contain a keyword and misses statement forms the list does not name. Execution is bounded: at most 200 rows are kept and the result carries `truncated` when there were more (no `LIMIT` is appended), and a query running longer than 5 seconds is interrupted.
3. Every tool call to `run_readonly_sql(sql: str, metric_label: str)` computes `query_hash = sha256(sql.encode()).hexdigest()[:10]` and stores `{ query_hash, metric_label, sql, columns, rows, truncated, elapsed_ms }` in `session_ledger` (a dict keyed by `query_hash`). A session allows at most 12 queries and 6 tool rounds.
4. Ask Nemotron Reasoning Model for structured JSON matching `ForensicBrief` (`schemas/api.py`). The model writes `headline`, `root_cause_synthesis`, `verified_metrics` (`label`, `formatted_value`, `query_hash`), `recommended_policy_refinement` and `visual_evidence_note`; the server adds the rest. An illustrative response, abridged to one metric; every figure in its prose appears in the rows:
   ```json
   {
     "headline": "14 matching orders from one device total $3,142.00 exposure",
     "root_cause_synthesis": "The 14 orders share a device and each note mentions a gift card, which the policy sends to review.",
     "verified_metrics": [
       {
         "label": "Matching cohort exposure (USD)",
         "formatted_value": "$3,142.00",
         "query_hash": "a94f1c20e1",
         "sql": "SELECT COUNT(*) AS orders, SUM(amount_usd) AS exposure FROM workspace_events WHERE device_id = 'dev-0042'",
         "columns": ["orders", "exposure"],
         "rows": [[14, 3142.0]]
       }
     ],
     "recommended_policy_refinement": null,
     "visual_evidence_note": null,
     "narrative_withheld": false,
     "ungrounded_numbers": [],
     "rejected_metrics": [],
     "ledger": [
       {
         "query_hash": "a94f1c20e1",
         "metric_label": "Matching cohort exposure (USD)",
         "sql": "SELECT COUNT(*) AS orders, SUM(amount_usd) AS exposure FROM workspace_events WHERE device_id = 'dev-0042'",
         "columns": ["orders", "exposure"],
         "rows": [[14, 3142.0]],
         "truncated": false,
         "elapsed_ms": 3.1
       }
     ],
     "evidence_image": null,
     "model": "nvidia/Nemotron-3.5-Super-VL",
     "usage": { "calls": 3, "prompt_tokens": 2840, "completion_tokens": 410 }
   }
   ```
   The query hash in the sample is a placeholder, not the hash of its SQL; a real response holds only queries that ran, with their real hashes. `usage` counts the model calls and tokens of the whole investigation.
5. **Server-Side Verification Gate** (`verify_brief`, `investigate`). A metric is kept only when:
   - its `query_hash` is in the session ledger (the SQL and rows are then taken from the ledger, never from the model's text), and
   - its `formatted_value` is found in that query's rows: every number written in it must equal a cell of the result rounded to the digits written (a percentage may match a 0-1 share, so `12.5%` matches `0.125`); a value with no digits must equal a cell's text, ignoring case.

   Then every number written in the headline, the root-cause text, the policy refinement and the visual note must match a number in a kept metric's rows or in the decision facts (the policy text and the row's own fields are among them). If any metric was rejected or any figure is ungrounded, the model gets one retry whose prompt lists each problem. If figures are still ungrounded after the retry, the narrative is withheld: `narrative_withheld = true`, the headline says so, the prose fields are emptied, and `ungrounded_numbers` lists the figures. Rejected metrics are listed in `rejected_metrics` with the reason; the kept ones and the full ledger are returned.

   Known limits of the gate: a number is read only when written in digits, with an optional `$`, thousands commas, decimals and `%`. Numbers written as words (`three`) or with a suffix (`3.1k`, `2M`), and digits attached to letters, `:`, `/` or `-` (dates, times, ids), are not read and so are not checked. The system prompt tells the model to write figures out in full.
---

## 5. PostgreSQL 16 Relational Schema

Implement via SQLAlchemy 2.0 `DeclarativeBase` (`apps/api/app/models/entities.py`):
- `workspaces`: `id (UUID PK)`, `slug (TEXT UNIQUE)`, `name`, `industry_template`, `value_at_risk_column`, `schema_profile (JSONB)`, `controllable_levers (JSONB)`, `created_at`.
- `policies`: `id (UUID PK)`, `workspace_id (FK)`, `version (INT)`, `natural_language_rules (TEXT)`, `target_column`, `regression_column (NULLABLE)`, `class_definitions (JSONB)`, `safe_classes (JSONB)`, `risk_threshold (FLOAT DEFAULT 0.45)`, `ood_threshold (FLOAT DEFAULT 0.78)`, `execution_mode ('shadow'|'copilot'|'autonomous')`, `auto_approve_max_cost_usd (NUMERIC)`, `is_active (BOOL)`, `created_at`.
- `anchor_rows`: `id (UUID PK)`, `workspace_id (FK)`, `row_payload (JSONB)`, `assigned_label (TEXT)`, `operator_rationale (TEXT NULLABLE)`, `source ('seed'|'confirm'|'override'|'upload')`, `is_enabled (BOOL)`, `created_at`.
- `workspace_rows`: `id (UUID PK)`, `workspace_id (FK)`, `split ('validation'|'stream'|'holdout')`, `position (INT)`, `external_row_id (TEXT)`, `masked_payload (JSONB)`, `ground_truth_label (TEXT NULLABLE)`, `is_zero_day (BOOL DEFAULT false)`, `evidence_image (TEXT NULLABLE)`, `created_at`. Unique on `(workspace_id, split, position)`. Rows of a workspace that are not anchors: PII-masked features, with the outcome columns left out of the payload and the label kept in its own column. The stream replays the `stream` split in `position` order; the validation slice scores active learning; the arena tests on the `holdout` split.
- `stream_decisions`: `id (UUID PK)`, `workspace_id (FK)`, `policy_id (FK)`, `external_row_id (TEXT)`, `masked_payload (JSONB)`, `predicted_class (TEXT)`, `class_probabilities (JSONB)`, `p_safe (FLOAT)`, `quantile_forecast (JSONB NULLABLE)`, `ood_score (FLOAT)`, `is_ood (BOOL)`, `value_at_risk_usd (FLOAT)`, `recommended_action (JSONB NULLABLE)`, `alternative_actions (JSONB)`, `execution_status (TEXT)`, `executed_action (JSONB NULLABLE)`, `gpu_latency_ms (FLOAT)`, `engine_used (TEXT)`, `forensic_report (JSONB NULLABLE)`, `ground_truth_label (TEXT NULLABLE)`, `evidence_image (TEXT NULLABLE)`, `created_at`. `execution_status` is one of `no_action` (not risky), `no_viable_action` (risky, no action with Delta-EV > 0), `shadow_logged` (`shadow` mode), `awaiting_approval` (`copilot`, or `autonomous` when the top action's total cost exceeds the auto-approve limit), `auto_executed` (`autonomous` within the limit; `executed_action` is then the recommended action) and `approved` (an operator approved; `executed_action` is the chosen action). `ground_truth_label` is set when an operator gives feedback on the decision. `evidence_image` is the path of the row's Visual Evidence image under `datasets/templates/generated/`.
- `arena_runs`: `id (UUID PK)`, `workspace_id (FK)`, `anchor_count (INT)`, `test_row_count (INT)`, `xgboost_metrics (JSONB)`, `csv_llm_metrics (JSONB)`, `rowzero_metrics (JSONB)`, `created_at`.

### 5.1 Seed-Data Contract (`datasets/templates/generated/`)
Written by `datasets/templates/generate_all.py` (ADR-012) and tracked in git; `make seed-check` regenerates in memory, compares JSON/CSV byte-for-byte with disk, and checks the PNGs exist. Fixed seed `20270311`, one RNG per template and split, so changing one split leaves the others unchanged. The six data specs live in `datasets/templates/template_specs.py`.

Files: `<slug>.json`, `<slug>_stream.csv`, `evidence/*.png`, `connect_samples/*.png` (3 sample images for `/connect`), `manifest.json`.

Each `<slug>.json` holds:
- `slug`, `name`, `id_column`, `target_column` (`ground_truth_label`), `regression_column` (or `null`), `value_at_risk_column`, `free_text_column`, `pii_columns`.
- `classes`, `safe_classes`, `class_descriptions`, `column_descriptions`, `natural_language_policy`.
- `controllable_levers`: list of `{column, options: [{value, direct_cost_usd, friction_rate, constraint_expr}]}`. The constraint is per option; `"True"` when there is none.
- Four disjoint row splits:
  - `anchors` — 32 rows. The first `len(classes)` rows cover every class once, so any prefix at least that long covers every class. Next comes one row per lever option, so every option appears; the rest cycle through the classes with lever changes applied to about half of the risky rows.
  - `validation` — 40 rows, the active-learning holdout slice.
  - `stream` — 200 rows; the zero-day regime starts at index `zero_day.stream_start`.
  - `holdout` — 150 rows; the last 35% are the zero-day regime, starting at `zero_day.holdout_start`.
- `zero_day`: `{description, stream_start, holdout_start}`.
- `evidence`: list of `{row_id, split, image, kind}` for three flagged zero-day stream rows; the images leave out PII columns and the label. File names carry a hash of the row.

Every lever column is a real feature column. A row carries the lever setting that was in force, and its label is the outcome under that setting. Labels are noisy (about 3% flipped) and free-text notes are not one-to-one with labels.

Seeding (`apps/api/app/services/seeder.py`): on startup, when `workspaces` is empty, each generated template becomes one workspace, one active policy (version 1, `copilot`, auto-approve limit $25) and its 32 anchors (`source='seed'`). The templates are read through `load_templates()`, which validates every file against the `SeedTemplate` contract (`apps/api/app/schemas/seed.py`, unknown keys rejected). The `validation`, `stream` and `holdout` splits are stored in `workspace_rows` (Phase 3): masked payload, outcome columns removed, the label in `ground_truth_label`, `is_zero_day` set from the template's `zero_day` start index, and `evidence_image` set for the three evidence rows.

### 5.2 Schema Profiling & PII Rules (`apps/api/app/services/profiler.py`)
- **Input:** `.csv` or `.parquet`, at most 100,000 rows; anything else is rejected with a message that says what to upload.
- **Column kind:** `id` (every value unique and either an identifier-shaped string or an integer column named `id`/`*_id`), `timestamp` (datetime type, or at least 90% of values parse as ISO 8601), `free_text` (three or more words on average, or more than 50 distinct strings), `categorical` (other strings and booleans), `numeric`.
- **Stats:** null rate and distinct count per column.
- **PII:** a column is flagged and `pii_masked=true` when at least half of its values are an email address, a phone number, a US SSN or a card number (13 to 19 digits that pass the Luhn check). Phone and SSN values stored as bare integers are flagged only when the column name says so (`phone`, `mobile`, `tel`, `ssn`, `social`).
- **Redaction (`redact_row`):** a value in a PII column becomes `<kind:12 hex>`, an HMAC-SHA256 of the value under `PII_HASH_SECRET`, so equal values keep equal tokens and SQL can still count them. Email, phone, SSN and card patterns written inside any other text cell are replaced the same way. A blank cell stays empty. Whole numbers that a blank cell turned into floats are read as integers. Seed anchors are redacted before they are stored, so raw PII never reaches the database or a prompt.
- **Lever candidates:** categorical or numeric columns with 2 to 8 distinct values that repeat, excluding the target, `id` and PII columns. This is a suggestion list for the operator, not a decision.

---

## 6. REST & Server-Sent Events (SSE) API Specification

Base prefix: `/api/v1`. Request and response models are in `apps/api/app/schemas/api.py` and reject unknown keys; routes are in `apps/api/app/routes/`.

Status codes, the same on every route: `404` unknown workspace or decision, `409` a conflict with the current state (slug taken, decision not approvable, feedback already given), `422` a request the API refuses (body validation, a rejected upload, a constraint that is not allowed, `database_uri`), `429` rate limited (with `Retry-After`, in seconds), `502` the worker or the model answered with something unusable, `503` no worker answered or Token Factory is not connected. The error body is `{ "detail": ... }`.

1. `GET /health` -> `HealthResponse`: `{ status: "ok" | "degraded", nebius_token_factory: { connected, base_url, fast_model, reasoning_model }, gpu_worker: { connected, tier, engine_used, device_name, vram_mb, last_checkpoint_at, checkpoint_store } }` — `gpu_worker` describes the tier that is answering now (primary or fallback, ADR-009); `status` is `degraded` when no worker answers.
2. `GET /workspaces` -> `list[WorkspaceSummary]`: all seeded and custom workspaces.
3. `POST /workspaces` -> `201 WorkspaceCreated`. Body is either JSON (`WorkspaceCreate`: slug, name, target, value-at-risk and optional regression column, plain-English policy, class descriptions, safe classes, column descriptions, levers, and the data in `rows`) or a multipart form with a `config` field (the same JSON without `rows`) and a CSV or Parquet `file`. Up to 32 labelled rows become anchors (`source='upload'`, stratified by class), up to 40 more become the validation slice, and the rest (at most 2000) become the stream; `rows_dropped` counts those beyond 2000. `409` when the slug exists. `database_uri` is always rejected with `422`: with `ALLOW_EXTERNAL_DB_URI=false` because the server never connects to a host a visitor names, and with `true` because this build has no database connector (ADR-011).
4. `GET /workspaces/{slug}` -> `WorkspaceDetail`: workspace config, active policy, all anchors (enabled and disabled; `AnchorOut.is_enabled` tells them apart, `WorkspaceSummary.anchor_count` counts the enabled ones), the 50 most recent decisions, the `StreamState` (`running`, `position`, `total`, `speed_ms`) and `kpis` (`WorkspaceKpis`: `rows_scored`, `risky_rows`, `actions_executed`, `net_value_saved_usd` over all stored decisions of the workspace; `risky_rows` are those whose status is not `no_action`, `actions_executed` those `auto_executed` or `approved`, and `net_value_saved_usd` the sum of their `executed_action.delta_ev_usd`, the expected value of the actions marked executed, since nothing is sent to an outside system).
5. `POST /workspaces/{slug}/ingest` (multipart field `file`) -> `IngestResponse`. A PNG, JPEG or WebP file (recognised by its first bytes, at most 4 MB) is read by the vision model and returns `kind: "image"` with a `VisionDraft` (schema, class descriptions, up to 12 sample rows with PII masked, policy text); it counts against the forensics rate limit, is `503` without a key and `502` when the reply lacks the required fields. Any other file is read as CSV or Parquet and returns `kind: "table"` with `schema_profile`, `lever_candidates` and 5 masked sample rows. Each profiled column carries `values`: its distinct non-null values, most frequent first, listed only when the column has no `pii_kind` and at most 10 distinct values (empty otherwise, and empty in profiles stored before the field existed). The UI reads lever options and target classes from it. Files over 25 MB are `422`. Nothing is stored; the slug in the path is only the name the new workspace will get. A draft is for the operator to edit, never applied as is.
5a. `PATCH /workspaces/{slug}/anchors/{anchor_id}` -> `AnchorUpdated` (`anchor`, `anchor_count` = enabled anchors after the change, `engine_used`, `tier`, `unobserved_classes`, `persisted`). Body `AnchorUpdate { is_enabled: bool }`. `404` for an unknown workspace or an anchor of another workspace. The bundle is built with the change applied and sent to the worker first; the change is stored only if that succeeded. A bundle the contract or the worker refuses (fewer than 2 anchors, fewer than 2 regression values) is `409` with the reason, and the anchor stays as it was. Counts one scores rate-limit unit. Scoring uses enabled anchors only.
6. `PUT /workspaces/{slug}/policy` -> `PolicyUpdated`. Body `PolicyUpdate`: any of `natural_language_rules`, `controllable_levers`, `execution_mode`, `risk_threshold`, `ood_threshold`, `auto_approve_max_cost_usd`. A change to a policy field stores a new policy version (the old one becomes inactive); a lever change alone edits the workspace. Then the new `GPUContextBundle` is sent to the worker, which checkpoints it; the response carries the sync result (`engine_used`, `policy_predicates`, `policy_clauses_not_applied`, `unobserved_classes`, `checkpoint_ms`, `persisted`) and the answering `tier`.
7. `POST /workspaces/{slug}/score` -> `ScoreResponse` (`decisions`, `telemetry`). Body `ScoreRequest`: 1 to 64 JSON rows; more is `422`. Counts one rate-limit unit per row. Rows are masked and stripped of outcome columns, scored, and a risky row gets its Delta-EV counterfactuals (§3.1). Each result is stored as a decision and broadcast as `decision_created`, followed by `workspace_kpis`. `telemetry` (here, in `what-if` and in `finops_telemetry`) carries `unobserved_classes`, the workspace classes with no enabled anchor as the worker reports them.
8. `POST /workspaces/{slug}/what-if` -> `WhatIfResponse`. Body `WhatIfRequest`: one `row` and optional `overrides` (lever column -> option value). Scores the row, every allowed lever change and the operator's own setting in one batch; returns the baseline, the `override` priced like a candidate (or `override_blocked_by` listing the constraints that forbid it), the ranked actions, `candidates_scored` and `sweep`, every priced candidate in the order `candidates()` produced it (including those with zero or negative Delta-EV; empty when no candidate exists), which `overrides: {}` also returns. An override value that is not an option of the lever is `422`. Counts one rate-limit unit and stores nothing. `< 100 ms` is a target; the measured number per tier is recorded at the Phase 2 gates (O-13).
9. `POST /workspaces/{slug}/stream/control` -> `StreamState`. Body `{ action: "start" | "pause" | "inject_anomaly_burst" | "reset", speed_ms: 900 }` (`speed_ms` 50 to 10000). `inject_anomaly_burst` moves the stream to the first zero-day row if it is before it and scores the next 5 rows; `reset` stops the stream, returns it to row 0 and deletes the workspace's stored decisions.
10. `GET /workspaces/{slug}/stream` -> SSE (`text/event-stream`). Event names: `stream_status` (`StreamState`; the first event, and again after each control action and when the stream ends), `decision_created` (`DecisionOut`), `finops_telemetry` (`Telemetry`), `workspace_kpis` (`WorkspaceKpis`; after each stored decision, after an approve and after a reset), `active_learning_lift` (`ActiveLearningLift` = `FeedbackResponse` plus `decision_id`), `spot_failover_recovered` (`PreemptionDrill`), `stream_error` (`StreamError { message }`). Every payload has a contract in `schemas/api.py` (`STREAM_EVENTS`, `ARENA_EVENTS`) and is listed in `x-sse-events` of the OpenAPI document `apps/web/src/lib/api/openapi.json` (`make gen-api-types`; `tests/test_openapi_snapshot.py` fails when it is stale). One stream per workspace is shared by every subscriber; its position is held in memory.
11. `POST /decisions/{id}/approve` -> `DecisionOut`; it also broadcasts `workspace_kpis`. Body `{ action_index: 0 | 1 | 2 }` (0 = recommended, 1 and 2 = alternatives). Allowed only from `awaiting_approval` or `shadow_logged`, else `409`; sets `executed_action`, status `approved`. Nothing is sent to an outside system; the action's `delta_ev_usd` is the expected recovery that is logged.
12. `POST /decisions/{id}/feedback` -> `FeedbackResponse`. Body `{ corrected_label: str, rationale?: str }`. A label that is not a class is `422`; a decision that already has feedback is `409`. Promotes the row into `anchor_rows` (`source` is `confirm` when the label equals the prediction, else `override`), syncs the worker and scores the validation slice before and after: `{ anchor_count, anchor_source, f1_before, f1_after, validation_rows, engine_used }`. Counts one rate-limit unit; broadcasts `active_learning_lift`.
13. `POST /decisions/{id}/forensics` -> `ForensicBrief` with the hydrated SQL ledger (§4.2). When the row has a Visual Evidence image it is sent to the model with the tool loop (ADR-007). Counts against the forensics rate limit; `503` without a key. The brief is stored on the decision.
14. `POST /workspaces/{slug}/arena/run` -> SSE. Body `{ anchor_count: 8 (4 to 32), test_rows: 100 (20 to 150), include_zero_day: true }`. Runs the 3-Way Live Benchmark (`Cold-Start XGBoost` vs `CSV-in-Prompt LLM` vs `RowZero GPU`) on the same anchors and the last `test_rows` labelled holdout rows (with `include_zero_day: false`, the last ones that are not zero-day rows). The lanes run one after another. Events: `arena_progress` (`ArenaProgress`: `lane`, `done`, `total`, and `macro_f1` and `net_saved_usd` of that lane over the rows done so far, computed by the code that computes the final `LaneMetrics`), then `arena_summary` (`ArenaSummary`, which also has `zero_day_start`, the index of the first zero-day test row or `null`; stored in `arena_runs`), or `arena_error` (`ArenaError { message }`) when the run cannot go on (the HTTP status is already 200 by then). Each completed lane's `LaneMetrics.confusion` (`ConfusionMatrix { labels, counts }`) counts test rows by true class (row) and predicted class (column) in policy class order, computed with `macro_f1` from the same labels, with a final `other` column only when a prediction fell outside the classes (`null` for a skipped lane). The CSV-in-prompt lane is `skipped` with a reason when Token Factory is not connected. The RowZero lane uses its own context (`persist=false`), so the live workspace is untouched. Counts against the forensics rate limit.
15. `POST /finops/simulate-preemption` -> `PreemptionDrill`: triggers a checkpoint flush and a reload of the worker's state from the object store (RustFS locally), returning the measured `recovery_ms` and `zero_loss`; the answering `tier` is included. Counts against the forensics rate limit and broadcasts `spot_failover_recovered` to every open stream.

Static assets: `/api/v1/assets/evidence/*` and `/api/v1/assets/connect_samples/*` serve the PNGs under `datasets/templates/generated/`; nothing else in that folder is served.

Rate limits: a sliding window of 15 minutes per client address, counted in the API process's memory (counts reset on restart and are per process). Scores (`RATE_LIMIT_SCORES_PER_15M`, default 300) apply to `/score` (one unit per row), `/what-if`, `/feedback` and the anchor toggle; the forensics limit (`RATE_LIMIT_FORENSICS_PER_15M`, default 30) applies to forensics, the arena, the preemption drill and image ingest. A request that does not fit is refused whole with `429` and a `Retry-After` header. The client address is the socket address unless `TRUSTED_PROXY_HOPS` is N > 0, in which case it is the Nth entry from the right of `X-Forwarded-For`. CORS allows the origins in `CORS_ORIGINS` (default `http://localhost:3000`).
