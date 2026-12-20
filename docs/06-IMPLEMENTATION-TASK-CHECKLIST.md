# Implementation Task Checklist: RowZero 3.0

Update `[ ]` to `[x]` as each task is implemented **and** verified by passing tests.

---

## Phase 0: Environment Bootstrap & Upstream Verification
- [x] Root `LICENSE` (Apache-2.0) created at `/LICENSE`
- [x] Monorepo configuration templates (`.env.example`, `.gitignore`, `Makefile`, `docker-compose.yml`, `docker-compose.nebius-gpu.yml`) scaffolded
- [ ] Run `python3 scripts/verify_phase0.py` to check Nebius Token Factory `/v1/models` live Nemotron slugs and `NVIDIA/structured-data-models` environment status
- [ ] Run `python3 datasets/templates/generate_all.py` and verify generated JSON/CSV artifacts for all 6 industries under `datasets/templates/generated/`

## Phase 1: Storage Layer, 6 Industry Seeders & Automated Schema/PII Profiler
- [ ] Configure `apps/api/app/config.py` (Pydantic Settings + strict Nebius Token Factory URL validator)
- [ ] Configure `apps/api/app/db.py` (SQLAlchemy 2.0 async engine + startup table initialization)
- [ ] Implement SQLAlchemy entities (`Workspace`, `Policy`, `AnchorRow`, `StreamDecision`, `ArenaRun`) in `apps/api/app/models/entities.py`
- [ ] Implement strict Pydantic v2 contracts in `apps/api/app/schemas/`
- [ ] Implement `apps/api/app/services/profiler.py` (column type inference, cardinality/null stats, automatic PII detection & redaction, candidate lever suggestions)
- [ ] Implement automatic startup database seeder loading all 6 generated industry workspaces if DB is empty
- [ ] Pass Phase 1 pytest suite (`test_compliance_nebius_direct.py`, `test_profiler_and_pii.py`)

## Phase 2: Nebius AI Cloud NVIDIA GPU Worker & Counterfactual Tensor Sweeper
- [ ] Implement `services/gpu_worker/adapters/ood_sentinel.py` (robust median/IQR standardized distance + normalized Shannon entropy OOD detector)
- [ ] Implement `services/gpu_worker/adapters/tabular_foundation.py` (`NVIDIA Kumo-Labs TLP` <=10-class classification + `NVIDIA KumoTabular` P10/P50/P90 quantile regression + `GPU_EXECUTION_BACKEND` CUDA/fallback isolation)
- [ ] Implement `services/gpu_worker/checkpoint_store.py` (S3/MinIO context persistence + `SIGTERM` graceful preemption flush)
- [ ] Implement `services/gpu_worker/server.py` (`/health`, `/context/sync`, `/score`, `/preemption/simulate`)
- [ ] Pass Phase 2 pytest suite (`services/gpu_worker/tests/`)

## Phase 3: FastAPI Control Plane, `Delta-EV` Optimizer, Direct Token Factory Forensics & 3-Way Arena
- [ ] Implement `apps/api/app/services/gpu_client.py` (async batched client to `gpu_worker` with latency & hardware telemetry passthrough)
- [ ] Implement `apps/api/app/services/counterfactual.py` (safe AST declarative constraint pruning + single-batch 64-candidate `Delta-EV` ranking + `/what-if` endpoint)
- [ ] Implement `apps/api/app/services/nebius_llm.py` (direct `AsyncOpenAI` client to Nebius Token Factory + startup `/v1/models` Nemotron fast/reasoning model resolver)
- [ ] Implement `apps/api/app/services/forensics_agent.py` (read-only DuckDB workspace snapshot + SQL injection/DDL guard + `query_hash` ledger + post-generation numeric verification gate)
- [ ] Implement `apps/api/app/services/active_learning.py` (1-click Confirm/Override -> `anchor_rows` -> GPU context refresh -> holdout slice Macro-F1 delta calculation)
- [ ] Implement `apps/api/app/services/stream_manager.py` (background async stream emitter, `inject_anomaly_burst`, and SSE pub/sub broadcaster)
- [ ] Implement `apps/api/app/services/arena_runner.py` (live scarce-label evaluation comparing `ColdStartXGBoost`, `CSVPromptLLM`, and `RowZeroHybridGPU`)
- [ ] Implement `apps/api/app/services/rate_limiter.py` (judge-friendly IP sliding-window rate limiter)
- [ ] Wire all REST & SSE routes in `apps/api/app/main.py` and pass full Phase 3 pytest suite

## Phase 4: Precision Operational Command Frontend (`apps/web`)
- [ ] Configure Next.js 15 App Router, Tailwind CSS tokens (`globals.css` dark/light palette, `JetBrains Mono` `tabular-nums`), and typed API/SSE hooks
- [ ] Build Persistent Top Telemetry Bar (6-Industry Workspace Switcher, screen nav tabs, live NVIDIA GPU + Nebius Token Factory status strip, keyboard shortcut modal)
- [ ] Build `Command Center` (`/`) Left Rail: Plain-English Policy hot-deploy editor, Active GPU Reference Anchor cards, and Controllable Levers cost editor
- [ ] Build `Command Center` (`/`) Center Stage: Virtualized live stream grid (`@tanstack/react-table` + `@tanstack/react-virtual`), Play/Pause/Inject Zero-Day Burst toolbar, and live `Net Value Saved ($)` KPI banner
- [ ] Build `Command Center` (`/`) Right Inspector Tab A: Class distribution bars, Top 3 `Delta-EV` Counterfactual cards, Approve CTA, interactive `<100ms` What-If lever dropdowns, and inline Active-Learning Override popover
- [ ] Build `Command Center` (`/`) Right Inspector Tab B: Nemotron Forensics runner with live tool trace and clickable **Verified SQL Provenance Pills** expanding raw DuckDB SQL + rows
- [ ] Build `3-Way Benchmark Arena` (`/arena`) with live 3-lane progress and 4 Recharts comparative panels (Macro-F1, Net Dollars Saved, P95 Latency, Cost per 10k)
- [ ] Build `Connect Custom Data Wizard` (`/connect`) (drag-and-drop CSV/Parquet upload -> auto-profiled PII/lever review -> 3-anchor tagger + policy editor -> live launch)
- [ ] Build `Nebius & GPU FinOps` (`/finops`) (Spot vs On-Demand economics calculator + interactive `Simulate Spot VM Preemption` checkpoint recovery drill)
- [ ] Wire global keyboard shortcuts (`Space`, `B`, `J`, `K`, `Enter`, `O`, `F`, `?`) and pass `npm run typecheck` + `npm run build`

## Phase 5: End-to-End Testing, Empirical Benchmarks & Submission Polish
- [ ] Implement and pass all 5 Playwright E2E test specs in `apps/web/e2e/`
- [ ] Implement and run `scripts/run_reproducible_benchmarks.py` across all 6 industry templates, generating `docs/BENCHMARK_RESULTS.md`
- [ ] Verify `docker compose up --build` boots cleanly from a fresh clone and serves zero-login judge mode on `http://localhost:3000`
- [ ] Final audit of `README.md`, architecture diagram, and Devpost compliance checklist in `docs/04-TESTING-EVALS-AND-SUBMISSION.md`
