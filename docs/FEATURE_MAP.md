# Feature Map: RowZero 3.0

User-facing features and the one name each goes by. A feature's row is updated in the same commit that changes the feature. Status: `planned`, `built` (tests pass), `live-verified` (checked against the Nebius GPU and Token Factory).

| Feature | Where | Phase | Status |
|---|---|---|---|
| Six seeded industry workspaces | Loaded at API startup when the database is empty (`services/seeder.py`) | 1 | built |
| Column profiling and PII masking | `services/profiler.py`; reached through `POST /workspaces/{slug}/ingest` (Phase 3); the `/connect` page is Phase 4 | 1 | built (service and API) |
| Row scoring engine (three tiers) | `services/gpu_worker`: `POST /score`, `POST /context/sync`; the two CPU tiers are tested, the GPU tier is written and untested | 2 | built (CPU tiers) |
| Drift (OOD) score | `services/gpu_worker/adapters/ood_sentinel.py`; returned with every score | 2 | built |
| Checkpoint and SIGTERM recovery | `services/gpu_worker`: S3 checkpoint per workspace, `POST /preemption/simulate` | 2 | built |
| Worker contract for the control plane | `services/gpu_worker/contracts.py`, `worker.py`, `server.py`: `context_key`, `POST /context/sync?persist=false`, `409` on a stale context, optional regression value per anchor. Test: `services/gpu_worker/tests/test_server.py`, `test_tabular_adapter_contracts.py` | 3 | built (CPU tiers) |
| Dual-tier worker client with failover | `services/gpu_client.py` (primary, fallback after a timeout, re-sync on a stale or lost context). Test: `tests/test_gpu_client.py` | 3 | built |
| Score endpoint with Delta-EV rescue actions | `POST /workspaces/{slug}/score`; `services/scoring.py`, `services/counterfactual.py` (single and two-lever candidates, constraint pruning, ranking). Test: `tests/test_counterfactual_delta_ev.py`, `tests/test_api_endpoints.py` | 3 | built |
| What-if endpoint | `POST /workspaces/{slug}/what-if`; `routes/workspaces.py`. Test: `tests/test_api_endpoints.py` | 3 | built |
| Policy update and hot deploy (API) | `PUT /workspaces/{slug}/policy`: new policy version, bundle sent to the worker. Test: `tests/test_api_endpoints.py` | 3 | built |
| Execution modes and approval | `services/scoring.py` (`shadow`, `copilot`, `autonomous`), `POST /decisions/{id}/approve`. Test: `tests/test_api_endpoints.py` | 3 | built |
| Live stream replay over SSE | `services/stream_manager.py`; `POST /workspaces/{slug}/stream/control`, `GET /workspaces/{slug}/stream`. Test: `tests/test_api_endpoints.py`, `tests/test_sse_over_http.py` | 3 | built |
| Active learning from operator feedback | `services/active_learning.py`; `POST /decisions/{id}/feedback` (new anchor, validation Macro-F1 before and after). Test: `tests/test_active_learning_loop.py` | 3 | built (CPU fallback engine) |
| Read-only SQL sandbox | `services/forensics_sandbox.py` (parser-based SELECT-only guard, row limit, timeout, ledger). Test: `tests/test_forensics_duckdb_sandbox.py` | 3 | built |
| Forensics brief with numeric verification gate | `services/forensics_agent.py`; `POST /decisions/{id}/forensics`. Test: `tests/test_forensics_agent.py`, `tests/test_forensics_duckdb_sandbox.py` | 3 | built (scripted Token Factory; not run against a live key) |
| Direct Token Factory client | `services/nebius_llm.py` (model discovery, content normalisation, `json_schema` with `json_object` retry). Test: `tests/test_nebius_llm.py`, `tests/test_compliance_nebius_direct.py` | 3 | built (scripted Token Factory; not run against a live key) |
| Image to draft workspace | `services/vision.py`; image branch of `POST /workspaces/{slug}/ingest`. Test: `tests/test_vision_connect.py` | 3 | built (scripted Token Factory; not run against a live key) |
| Workspace creation from CSV, Parquet or JSON rows | `services/workspace_builder.py`; `POST /workspaces`; `database_uri` always rejected. Test: `tests/test_api_endpoints.py` | 3 | built |
| Benchmark Arena (API) | `services/arena_runner.py`; `POST /workspaces/{slug}/arena/run` (SSE). Test: `tests/test_arena_runner.py`, `tests/test_api_endpoints.py` | 3 | built (CSV-in-prompt lane needs a key) |
| Per-address rate limits | `services/rate_limiter.py`, `routes/deps.py`; `TRUSTED_PROXY_HOPS`. Test: `tests/test_rate_limiter.py`, `tests/test_api_endpoints.py` | 3 | built (in memory, one process) |
| Preemption drill (API) | `POST /finops/simulate-preemption`; `routes/system.py`. Test: `tests/test_api_endpoints.py` | 3 | built (CPU tiers) |
| Health and asset endpoints | `GET /health`; `/api/v1/assets/evidence`, `/api/v1/assets/connect_samples`. Test: `tests/test_api_endpoints.py` | 3 | built |
| LLM eval set (forensics and vision) | `apps/api/evals/` (`make eval-llm`). Test: `tests/test_llm_evals.py` | 3 | built (harness; live run needs a key) |
| Delta-EV coverage measurement | `scripts/measure_delta_ev_coverage.py` (`make measure-coverage`); output `docs/measurements/delta_ev_coverage.json` | 3 | built |
| Workspace switcher | Top bar; `GET /workspaces` | 4 | planned |
| Engine / Token Factory status strip | Top bar; `GET /health` | 4 | planned |
| Keyboard shortcuts | Global; `?` modal | 4 | planned |
| Policy hot-deploy editor | `/` left rail; `PUT /workspaces/{slug}/policy` | 4 | planned |
| Anchor cards | `/` left rail | 4 | planned |
| Lever cost editor | `/` left rail; `PUT /workspaces/{slug}/policy` | 4 | planned |
| Live stream grid | `/` centre; `GET /workspaces/{slug}/stream` (SSE) | 4 | planned |
| Zero-day burst | `/` toolbar; `POST /workspaces/{slug}/stream/control` | 4 | planned |
| Net Value Saved banner | `/` toolbar | 4 | planned |
| Row Inspector: class bars | `/` right drawer, tab A | 4 | planned |
| Row Inspector: Delta-EV cards | `/` right drawer, tab A; `POST /workspaces/{slug}/score`, `POST /decisions/{id}/approve` | 4 | planned |
| Shell: workspace switcher, engine badge, Token Factory status, theme, shortcuts | Every page (`apps/web/src/components/shell/`); `GET /health`, `GET /workspaces` | 4 | built |
| Command center: live decision grid and totals | `/` (`apps/web/src/components/command/DecisionGrid.tsx`, `KpiLine.tsx`, `state/stream.tsx`); `GET /workspaces/{slug}/stream`, `POST …/stream/control`; keys `Space`, `B`, `J`, `K` | 4 | built |
| Command center: policy, anchors and lever costs | `/` left rail (`apps/web/src/components/command/PolicyEditor.tsx`, `AnchorList.tsx`, `LeverList.tsx`); `PUT /workspaces/{slug}/policy`, `PATCH …/anchors/{id}` | 4 | built |
| Row Inspector: priced rescue and approval | `/` inspector, Rescue tab (`apps/web/src/components/command/ActionCard.tsx`), key `Enter`; `POST /decisions/{id}/approve` | 4 | built |
| Row Inspector: What-If | `/` inspector, Rescue tab (`apps/web/src/components/command/WhatIf.tsx`); `POST /workspaces/{slug}/what-if`. Seen working in the browser | 4 | built |
| Row Inspector: Override & Teach | `/` inspector, Rescue tab (`apps/web/src/components/command/TeachForm.tsx`), key `O`; `POST /decisions/{id}/feedback` | 4 | built |
| Forensics with SQL provenance pills | `/` inspector, Forensics tab (`apps/web/src/components/command/ForensicsTab.tsx`, `TraceList.tsx`, `lib/forensics.ts`); `POST /decisions/{id}/forensics`. Without a Token Factory key the tab shows the API's 503 message; a real report has not been rendered yet | 4 | built (no-key state only) |
| Visual Evidence | `/` inspector, Forensics tab (`apps/web/src/components/command/EvidenceImage.tsx`) | 4 | built (not seen with a real report) |
| Benchmark Arena | `/arena` (`apps/web/src/components/arena/`, `hooks/useArenaRun.ts`, `lib/arena.ts`); `POST /workspaces/{slug}/arena/run`. XGBoost and RowZero lanes seen running; the LLM lane is skipped without a key | 4 | built |
| Connect wizard (CSV/Parquet + image drop) | `/connect` (`apps/web/src/components/connect/`, `lib/connectDraft.ts`); `POST /workspaces`, `POST /workspaces/{slug}/ingest`. The image path needs a Token Factory key | 4 | built (table path) |
| FinOps calculator | `/finops` (`apps/web/src/components/finops/CostSection.tsx`, `lib/finopsCost.ts`): the visitor's Spot and On-Demand prices applied to the measured time per row | 4 | built |
| Spot preemption drill | `/finops` (`apps/web/src/components/finops/DrillSection.tsx`); `POST /finops/simulate-preemption`. Seen working in the browser | 4 | built |
