# Technical Specification Document: RowZero 3.0

---

## 1. System Architecture & Runtime Components

RowZero consists of three decoupled services plus transactional/analytical persistence:

1. **`apps/web` (Next.js 15+ App Router, TypeScript 5.7+, React 19):**
   - Renders the zero-login 4-Zone Operational Command Center (`/`), 3-Way Benchmark Arena (`/arena`), Custom Data Onboarding Wizard (`/connect`), and Nebius/NVIDIA FinOps & Spot Preemption Telemetry (`/finops`).
   - Consumes `GET /api/v1/workspaces/{id}/stream` via `EventSource` (SSE) and sends mutations via typed `fetch` helpers.

2. **`apps/api` (Python 3.12, FastAPI, SQLAlchemy 2.0 Async, DuckDB, Redis):**
   - Owns workspace state (PostgreSQL 16; host port `5433` in native local development, ADR-010), analytical cohort snapshots (in-process read-only DuckDB), IP sliding-window rate limiting (Redis with in-memory fallback), schema/PII profiling, constraint-checked counterfactual ranking, and SSE broadcasting.
   - Connects **directly** to **Nebius Token Factory** (`https://api.tokenfactory.nebius.com/v1`) via `openai.AsyncOpenAI`—zero third-party LLM routers permitted.
   - Holds two worker URLs (ADR-009): `GPU_WORKER_URL` (primary, remote GPU) and `GPU_WORKER_FALLBACK_URL` (always-on `KumoTabular` small on CPU). `gpu_client.py` switches to the fallback when a health check or request exceeds 3 seconds, probes the primary, and switches back when it recovers. Context bundles are pushed to both.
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
    row_data: dict[str, Any]                    # holds the regression value under `regression_column`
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
    unobserved_classes: list[str] = Field(default_factory=list)  # classes with no enabled anchor; scored 0.0 (O-11)

class ContextSyncResponse(BaseModel):
    workspace_id: str
    policy_version: int
    anchor_count: int
    engine_used: str
    policy_predicates: list[str]                # empty on the GPU tier, which reads the text itself
    policy_clauses_not_applied: list[str]
    unobserved_classes: list[str]
    fit_ms: float
    checkpoint_ms: float
```
The code is `services/gpu_worker/contracts.py`; every contract rejects unknown keys.

### 2.3 Worker Endpoints & Checkpoints (`server.py`, `worker.py`, `checkpoint_store.py`)
| Endpoint | Behaviour |
|---|---|
| `GET /health` | `status`, `engine_used`, `device_name`, `vram_mb`, `workspaces`, `checkpoint_store`, `last_checkpoint_at` (UTC), `last_restore_ms`. |
| `POST /context/sync` | Body `GPUContextBundle`. Fits the engine, writes the bundle to the checkpoint store, returns `ContextSyncResponse`. If the write fails the sync fails and the bundle is not served. |
| `POST /score` | Body `GPUBatchScoreRequest`, returns `GPUBatchScoreResponse`. `404` with the instruction to sync first when the workspace has no bundle. |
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
   Given controllable levers $\mathcal{L} = \{l_1, \dots, l_k\}$, enumerate all single-lever changes and valid two-lever combinations $\mathcal{A}_{	ext{raw}}(x)$ (capped at $M = 64$ sorted by ascending direct cost). Evaluate each lever option's declarative `constraint_expr` (safe Python `ast` expression evaluator supporting comparisons and boolean operators over the row's fields; never `eval`) to retain only feasible interventions $\mathcal{A}(x) = \{a_1, \dots, a_m\}$.
2. **Single Batched GPU Forward Pass:**
   Construct perturbed rows $\{x \oplus a_1, \dots, x \oplus a_m\}$ and invoke `gpu_worker /score` in **one batched tensor call** so latency scales sub-linearly with candidate count.
3. **Net Expected Value Ranking:**
   For each feasible candidate $a_j$:
   $$\Delta P_{	ext{safe}}(a_j) = P_{	ext{safe}}(x \oplus a_j) - P_{	ext{safe}}(x)$$
   $$	ext{TotalCost}(a_j, x) = 	ext{DirectCost}(a_j) + 	ext{FrictionRate}(a_j) \cdot V(x)$$
   $$\Delta 	ext{EV}(a_j, x) = \Delta P_{	ext{safe}}(a_j) \cdot V(x) - 	ext{TotalCost}(a_j, x)$$
   Rank descending by $\Delta 	ext{EV}(a_j, x)$, breaking ties by lower $	ext{TotalCost}(a_j, x)$. Retain top 3 interventions with $\Delta 	ext{EV} > 0$.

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

### 4.2 Zero-Hallucination DuckDB Verification Protocol
When investigating decision `D`:
1. `forensics_sandbox.py` registers the workspace's recent stream table (`workspace_events`) and anchor table (`anchor_events`) inside an isolated in-memory **read-only DuckDB** session (`enable_external_access = false`).
2. Enforce SQL guardrails before execution: strip comments, require statement to begin with `SELECT` or `WITH`, block DDL/DML keywords (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `COPY`, `ATTACH`, `INSTALL`, `LOAD`), and append `LIMIT 200` if unbounded.
3. Every tool call to `run_readonly_sql(sql: str, metric_label: str)` computes `query_hash = sha256(sql.encode()).hexdigest()[:10]` and stores `{ query_hash, metric_label, sql, rows, elapsed_ms }` in `session_ledger`.
4. Ask Nemotron Reasoning Model for structured JSON output matching `ForensicBrief`:
   ```json
   {
     "headline": "14 matching digital gift-card orders in the last 2 hours total $3,142.00 exposure",
     "root_cause_synthesis": "Plain-English explanation correlating row fields, policy rules, and free-text notes.",
     "verified_metrics": [
       {
         "label": "Matching Cohort Exposure (USD)",
         "formatted_value": "$3,142.00",
         "query_hash": "a94f1c20e1"
       }
     ],
     "recommended_policy_refinement": "Optional suggested rule tweak if OOD or recurring edge case detected."
   }
   ```
5. **Server-Side Verification Gate:** Verify every `query_hash` in `verified_metrics` exists in `session_ledger` and hydrate the full SQL + raw result rows from `session_ledger` (never trusting LLM-fabricated SQL strings in final JSON).

---

## 5. PostgreSQL 16 Relational Schema

Implement via SQLAlchemy 2.0 `DeclarativeBase` (`apps/api/app/models/entities.py`):
- `workspaces`: `id (UUID PK)`, `slug (TEXT UNIQUE)`, `name`, `industry_template`, `value_at_risk_column`, `schema_profile (JSONB)`, `controllable_levers (JSONB)`, `created_at`.
- `policies`: `id (UUID PK)`, `workspace_id (FK)`, `version (INT)`, `natural_language_rules (TEXT)`, `target_column`, `regression_column (NULLABLE)`, `class_definitions (JSONB)`, `safe_classes (JSONB)`, `risk_threshold (FLOAT DEFAULT 0.45)`, `ood_threshold (FLOAT DEFAULT 0.78)`, `execution_mode ('shadow'|'copilot'|'autonomous')`, `auto_approve_max_cost_usd (NUMERIC)`, `is_active (BOOL)`, `created_at`.
- `anchor_rows`: `id (UUID PK)`, `workspace_id (FK)`, `row_payload (JSONB)`, `assigned_label (TEXT)`, `operator_rationale (TEXT NULLABLE)`, `source ('seed'|'confirm'|'override')`, `is_enabled (BOOL)`, `created_at`.
- `stream_decisions`: `id (UUID PK)`, `workspace_id (FK)`, `policy_id (FK)`, `external_row_id (TEXT)`, `masked_payload (JSONB)`, `predicted_class (TEXT)`, `class_probabilities (JSONB)`, `p_safe (FLOAT)`, `quantile_forecast (JSONB NULLABLE)`, `ood_score (FLOAT)`, `is_ood (BOOL)`, `value_at_risk_usd (FLOAT)`, `recommended_action (JSONB NULLABLE)`, `alternative_actions (JSONB)`, `execution_status (TEXT)`, `gpu_latency_ms (FLOAT)`, `engine_used (TEXT)`, `forensic_report (JSONB NULLABLE)`, `ground_truth_label (TEXT NULLABLE)`, `created_at`.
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

Seeding (`apps/api/app/services/seeder.py`): on startup, when `workspaces` is empty, each generated template becomes one workspace, one active policy (version 1, `copilot`, auto-approve limit $25) and its 32 anchors (`source='seed'`). The `validation`, `stream` and `holdout` splits have no table; they are read from the generated JSON through `load_templates()`, which validates every file against the `SeedTemplate` contract (`apps/api/app/schemas/seed.py`, unknown keys rejected).

### 5.2 Schema Profiling & PII Rules (`apps/api/app/services/profiler.py`)
- **Input:** `.csv` or `.parquet`, at most 100,000 rows; anything else is rejected with a message that says what to upload.
- **Column kind:** `id` (every value unique and either an identifier-shaped string or an integer column named `id`/`*_id`), `timestamp` (datetime type, or at least 90% of values parse as ISO 8601), `free_text` (three or more words on average, or more than 50 distinct strings), `categorical` (other strings and booleans), `numeric`.
- **Stats:** null rate and distinct count per column.
- **PII:** a column is flagged and `pii_masked=true` when at least half of its values are an email address, a phone number, a US SSN or a card number (13 to 19 digits that pass the Luhn check). Phone and SSN values stored as bare integers are flagged only when the column name says so (`phone`, `mobile`, `tel`, `ssn`, `social`).
- **Redaction (`redact_row`):** a value in a PII column becomes `<kind:12 hex>`, an HMAC-SHA256 of the value under `PII_HASH_SECRET`, so equal values keep equal tokens and SQL can still count them. Email, phone, SSN and card patterns written inside any other text cell are replaced the same way. A blank cell stays empty. Whole numbers that a blank cell turned into floats are read as integers. Seed anchors are redacted before they are stored, so raw PII never reaches the database or a prompt.
- **Lever candidates:** categorical or numeric columns with 2 to 8 distinct values that repeat, excluding the target, `id` and PII columns. This is a suggestion list for the operator, not a decision.

---

## 6. REST & Server-Sent Events (SSE) API Specification

Base prefix: `/api/v1`

1. `GET /health` -> `{ status, nebius_token_factory: { connected, base_url, fast_model, reasoning_model }, gpu_worker: { connected, engine_used, device_name, vram_mb, last_checkpoint_at } }` — `gpu_worker` describes the tier that is answering now (primary or fallback, ADR-009).
2. `GET /workspaces` -> List all seeded + custom workspaces.
3. `POST /workspaces` -> Create custom workspace from uploaded CSV/Parquet or JSON schema. An external database URI is rejected with a clear error unless `ALLOW_EXTERNAL_DB_URI=true` (ADR-011).
4. `GET /workspaces/{slug}` -> Full workspace config, active policy, active anchors, and recent 50 decisions.
5. `POST /workspaces/{slug}/ingest` -> Upload CSV/Parquet -> returns auto-detected `schema_profile`, PII flags, and candidate controllable levers. The `/connect` image drop (ADR-007) returns a draft schema, sample anchors and policy from an uploaded image; its request shape is fixed in Phase 3 and recorded here.
6. `PUT /workspaces/{slug}/policy` -> Update plain-English policy, controllable lever costs, or execution mode -> pushes updated `GPUContextBundle` to GPU worker + S3 checkpoint.
7. `POST /workspaces/{slug}/score` -> Score 1..64 JSON rows synchronously + compute `Delta-EV` counterfactuals.
8. `POST /workspaces/{slug}/what-if` -> Interactive counterfactual preview for a single row + manual operator lever overrides. `< 100 ms` is a target; the measured number per tier is recorded at the Phase 2 gates (O-13).
9. `POST /workspaces/{slug}/stream/control` -> `{ action: "start" | "pause" | "inject_anomaly_burst" | "reset", speed_ms: 900 }`.
10. `GET /workspaces/{slug}/stream` -> SSE stream (`text/event-stream`) emitting `decision_created`, `active_learning_lift`, `finops_telemetry`, `spot_failover_recovered`.
11. `POST /decisions/{id}/approve` -> Marks recommended (or chosen alternative) rescue action executed and logs simulated dollar recovery.
12. `POST /decisions/{id}/feedback` -> `{ corrected_label: str, rationale?: str }` -> promotes row into `anchor_rows`, hot-refreshes GPU context, evaluates 40-row validation slice to return `{ f1_before, f1_after, anchor_count }`.
13. `POST /decisions/{id}/forensics` -> Runs direct Nebius Token Factory Nemotron + DuckDB SQL investigation and returns verified `ForensicBrief` with hydrated SQL ledger. When the row has a Visual Evidence image it is sent to the model with the tool loop (ADR-007).
14. `POST /workspaces/{slug}/arena/run` -> Executes 3-Way Live Benchmark (`Cold-Start XGBoost` vs `CSV-in-Prompt LLM` vs `RowZero GPU`) and streams per-batch progress + final comparison summary.
15. `POST /finops/simulate-preemption` -> Triggers controlled checkpoint flush & worker state reload from S3 (RustFS locally), returning measured recovery duration (`recovery_ms`) and verifying zero dropped rows.
