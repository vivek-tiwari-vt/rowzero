# Technical Specification Document: RowZero 3.0

---

## 1. System Architecture & Runtime Components

RowZero consists of three decoupled services plus transactional/analytical persistence:

1. **`apps/web` (Next.js 15+ App Router, TypeScript 5.7+, React 19):**
   - Renders the zero-login 4-Zone Operational Command Center (`/`), 3-Way Benchmark Arena (`/arena`), Custom Data Onboarding Wizard (`/connect`), and Nebius/NVIDIA FinOps & Spot Preemption Telemetry (`/finops`).
   - Consumes `GET /api/v1/workspaces/{id}/stream` via `EventSource` (SSE) and sends mutations via typed `fetch` helpers.

2. **`apps/api` (Python 3.12, FastAPI, SQLAlchemy 2.0 Async, DuckDB, Redis):**
   - Owns workspace state (PostgreSQL 16), analytical cohort snapshots (in-process read-only DuckDB), IP sliding-window rate limiting (Redis with in-memory fallback), schema/PII profiling, constraint-checked counterfactual ranking, and SSE broadcasting.
   - Connects **directly** to **Nebius Token Factory** (`https://api.tokenfactory.nebius.com/v1`) via `openai.AsyncOpenAI`—zero third-party LLM routers permitted.

3. **`services/gpu_worker` (Python 3.12, PyTorch 2.7+, CUDA 12.4+, FastAPI/Uvicorn):**
   - Deployed on a **Nebius AI Cloud NVIDIA GPU** (Preemptible Spot GPU VM such as L40S / H100 / RTX PRO 6000, or Nebius Serverless AI Endpoint).
   - Wraps **NVIDIA Structured Data Models** (`Kumo-Labs TLP` for <=10-class tabular-language classification and `KumoTabular` for numeric quantile forecasts) + **OOD Drift Sentinel** + **Batched Counterfactual Tensor Evaluation**.
   - Traps `SIGTERM` on Spot preemption and flushes active context bundles to **Nebius Object Storage (S3-compatible)** within 5 seconds.

---

## 2. GPU Foundation Adapter & Fallback Isolation (`services/gpu_worker/adapters/tabular_foundation.py`)

### 2.1 Why an Explicit Adapter Contract Is Required
`NVIDIA/structured-data-models` (`Kumo-Labs TLP` and `KumoTabular`) was open-sourced in mid-December 2026. During Phase 0 (`scripts/verify_phase0.py`), inspect the exact installed module/class signatures on the target GPU image and bind them inside `TabularFoundationEngine`.

To ensure local development and CI tests run on non-GPU laptops without blocking frontend/API work—while guaranteeing real GPU execution in production—implement two explicit modes controlled by `GPU_EXECUTION_BACKEND`:
- `GPU_EXECUTION_BACKEND=cuda` (Production Nebius AI Cloud): Requires `torch.cuda.is_available() == True` and loads real `Kumo-Labs TLP` & `KumoTabular` weights in `torch.bfloat16`; raises a hard startup error if CUDA or weights are missing.
- `GPU_EXECUTION_BACKEND=auto` (Local Dev / CI): Uses CUDA + real weights if available; otherwise logs a prominent warning and activates `CalibratedHybridFallbackEngine` (combining vectorized feature similarity over `anchor_df` + semantic policy predicate evaluation) reporting `engine_used="cpu-dev-fallback"` so `/api/v1/health` and UI badges always tell the truth about active hardware.

### 2.2 Python Data Structures
```python
from pydantic import BaseModel, Field
from typing import Any, Literal

class AnchorRowSpec(BaseModel):
    row_data: dict[str, Any]
    label: str | float
    rationale: str | None = None

class GPUContextBundle(BaseModel):
    workspace_id: str
    policy_version: int
    task_type: Literal["classification", "regression", "hybrid"]
    target_column: str
    regression_column: str | None = None
    natural_language_policy: str
    column_descriptions: dict[str, str]
    class_descriptions: dict[str, str] = Field(default_factory=dict) # Max 10 classes for Kumo-Labs TLP
    safe_classes: list[str] = Field(default_factory=list)
    anchors: list[AnchorRowSpec]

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
    engine_used: str
```

---

## 3. Mathematical Specifications

### 3.1 Constrained Expected-Value (`Delta-EV`) Counterfactual Optimization
Let an incoming row $x$ have value-at-risk $V(x) > 0$ and baseline safe-outcome probability:
$$P_{	ext{safe}}(x) = \sum_{c \in \mathcal{C}_{	ext{safe}}} P(y = c \mid x, \mathcal{B})$$
where $\mathcal{B}$ is the active `GPUContextBundle` (anchor rows + plain-English policy).

When $1 - P_{	ext{safe}}(x) \ge 	au_{	ext{risk}}$:
1. **Candidate Enumeration & Constraint Pruning:**
   Given controllable levers $\mathcal{L} = \{l_1, \dots, l_k\}$, enumerate all single-lever changes and valid two-lever combinations $\mathcal{A}_{	ext{raw}}(x)$ (capped at $M = 64$ sorted by ascending direct cost). Evaluate each lever's declarative constraint AST (safe Python `ast` expression evaluator supporting comparisons and boolean operators over `row.*` fields) to retain only feasible interventions $\mathcal{A}(x) = \{a_1, \dots, a_m\}$.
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
1. Compute robust median/IQR z-scores $z(x)$ across numeric features relative to active anchors (plus historical reference baseline) and take standardized distance $d_{	ext{num}}(x) = \min\left(1.0, rac{\|z(x)\|_2}{3\sqrt{d_{	ext{num}}}}ight)$.
2. Compute normalized Shannon entropy of class probabilities $H_{	ext{norm}}(x) = -rac{1}{\ln |\mathcal{C}|} \sum_{c \in \mathcal{C}} P(c \mid x) \ln \max(P(c \mid x), 10^{-9})$.
3. Combine into `ood_score` $= 0.65 \cdot d_{	ext{num}}(x) + 0.35 \cdot H_{	ext{norm}}(x) \in [0, 1]$. Flag `is_ood = (ood_score >= policy.ood_threshold)`.

---

## 4. Direct Nebius Token Factory & Code-Verified Forensics (`forensics_agent.py`)

### 4.1 Startup Compliance & Dynamic Model Discovery
1. Validate `settings.NEBIUS_BASE_URL`: parse hostname and assert it ends with `.nebius.com` or `.nebius.cloud` (rejecting third-party routers like `openrouter.ai`, `together.xyz`, `fireworks.ai`).
2. Call `await client.models.list()` at FastAPI startup:
   - Auto-select **Fast Model** (`NEBIUS_FAST_MODEL_ID` override, else match case-insensitive priority: `nemotron-3.5-lightning` -> `nemotron*nano` -> `nemotron*flash` -> `nemotron*super`).
   - Auto-select **Reasoning Model** (`NEBIUS_REASONING_MODEL_ID` override, else match priority: `nemotron-3-ultra` -> `nemotron*ultra` -> `nemotron*super` -> `nemotron*`).
   - Expose resolved slugs in `GET /api/v1/health`.

### 4.2 Zero-Hallucination DuckDB Verification Protocol
When investigating decision `D`:
1. Register the workspace's recent stream table (`workspace_events`) and anchor table (`anchor_events`) inside an isolated in-memory **read-only DuckDB** session (`enable_external_access = false`).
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

---

## 6. REST & Server-Sent Events (SSE) API Specification

Base prefix: `/api/v1`

1. `GET /health` -> `{ status, nebius_token_factory: { connected, base_url, fast_model, reasoning_model }, gpu_worker: { connected, engine_used, device_name, vram_mb, last_checkpoint_at } }`
2. `GET /workspaces` -> List all seeded + custom workspaces.
3. `POST /workspaces` -> Create custom workspace from uploaded CSV/Parquet or JSON schema.
4. `GET /workspaces/{slug}` -> Full workspace config, active policy, active anchors, and recent 50 decisions.
5. `POST /workspaces/{slug}/ingest` -> Upload CSV/Parquet -> returns auto-detected `schema_profile`, PII flags, and candidate controllable levers.
6. `PUT /workspaces/{slug}/policy` -> Update plain-English policy, controllable lever costs, or execution mode -> pushes updated `GPUContextBundle` to GPU worker + S3 checkpoint.
7. `POST /workspaces/{slug}/score` -> Score 1..64 JSON rows synchronously + compute `Delta-EV` counterfactuals.
8. `POST /workspaces/{slug}/what-if` -> Interactive counterfactual preview for a single row + manual operator lever overrides (`< 100ms` target).
9. `POST /workspaces/{slug}/stream/control` -> `{ action: "start" | "pause" | "inject_anomaly_burst" | "reset", speed_ms: 900 }`.
10. `GET /workspaces/{slug}/stream` -> SSE stream (`text/event-stream`) emitting `decision_created`, `active_learning_lift`, `finops_telemetry`, `spot_failover_recovered`.
11. `POST /decisions/{id}/approve` -> Marks recommended (or chosen alternative) rescue action executed and logs simulated dollar recovery.
12. `POST /decisions/{id}/feedback` -> `{ corrected_label: str, rationale?: str }` -> promotes row into `anchor_rows`, hot-refreshes GPU context, evaluates 40-row validation slice to return `{ f1_before, f1_after, anchor_count }`.
13. `POST /decisions/{id}/forensics` -> Runs direct Nebius Token Factory Nemotron + DuckDB SQL investigation and returns verified `ForensicBrief` with hydrated SQL ledger.
14. `POST /workspaces/{slug}/arena/run` -> Executes 3-Way Live Benchmark (`Cold-Start XGBoost` vs `CSV-in-Prompt LLM` vs `RowZero GPU`) and streams per-batch progress + final comparison summary.
15. `POST /finops/simulate-preemption` -> Triggers controlled checkpoint flush & worker state reload from S3/MinIO, returning measured recovery duration (`recovery_ms`) and verifying zero dropped rows.
