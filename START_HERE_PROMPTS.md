# How to Launch Your Coding Agent on RowZero 3.0

Unzip this folder, open a terminal inside `rowzero/`, initialize git (`git init`), copy `.env.example` to `.env` (adding your `NEBIUS_API_KEY` once approved), and paste the prompts below into **Claude Code**, **Cursor**, **Codex**, or **Windsurf**.

---

## Option A: Full Autonomous Multi-Phase Kickoff Prompt (Recommended for Claude Code / Codex CLI)

Copy and paste everything inside the block below:

```text
Read AGENTS.md and every specification document in docs/ (01-PRD.md through 06-IMPLEMENTATION-TASK-CHECKLIST.md) completely before writing code.

Your mission is to build RowZero 3.0 end-to-end from Phase 0 through Phase 5 with production-grade code, real tests, and zero mocked UI shortcuts:

1. Start with Phase 0: run `python3 scripts/verify_phase0.py` and `python3 datasets/templates/generate_all.py`, verify the live environment, inspect exact upstream package/model signatures for Nebius Token Factory (/v1/models) and NVIDIA structured-data-models (Kumo-Labs TLP & KumoTabular), and document any resolved identifiers in .env.example and services/gpu_worker/adapters/tabular_foundation.py.
2. Execute Phase 1 (Data Ingestion, Schema/PII Profiler, 6 Industry Templates, Postgres + DuckDB layer) and run pytest until green.
3. Execute Phase 2 (Nebius AI Cloud GPU Worker: Kumo-Labs TLP 10-class adapter, KumoTabular quantile adapter, single-batch 64-candidate Delta-EV Counterfactual Optimizer, Mahalanobis/Entropy OOD Sentinel, and SIGTERM S3 checkpoint sync) and run GPU worker tests until green.
4. Execute Phase 3 (FastAPI Control Plane, Direct Nebius Token Factory two-tier Nemotron client, Read-Only DuckDB SQL-verified Forensics Agent with query_hash enforcement, Active-Learning reference buffer, SSE stream broadcaster, and 3-Way Live Benchmark Arena comparing Cold-Start XGBoost vs Naive CSV-in-Prompt LLM vs RowZero) and run API tests until green.
5. Execute Phase 4 (Next.js 15 App Router frontend implementing docs/03-DESIGN-SYSTEM-AND-FRONTEND.md: Obsidian Dark Precision Operational Command tokens, tabular-nums, 4-Zone Live Command Center, interactive Counterfactual cards + What-If sliders, clickable Verified SQL Pills, /arena 3-Way live charts, /connect custom DB/CSV wizard, /finops Spot-GPU preemption recovery demo, and J/K/Enter/O/F/B/Space keyboard navigation).
6. Execute Phase 5 (Playwright E2E tests, scripts/run_reproducible_benchmarks.py producing docs/BENCHMARK_RESULTS.md, Docker Compose verification, and final README.md polish).

After each task, run the relevant tests and check off completed items in docs/06-IMPLEMENTATION-TASK-CHECKLIST.md. Do not stub business logic or skip verification gates. Begin now with Phase 0.
```

---

## Option B: Controlled Phase-by-Phase Prompts (Best for Cursor Composer / Windsurf Sessions)

### Session 1 — Phase 0 & Phase 1 (Bootstrap, Datasets, Storage & Profiler)
```text
Read AGENTS.md, docs/01-PRD.md, docs/02-TECHNICAL-SPEC.md, and docs/06-IMPLEMENTATION-TASK-CHECKLIST.md. Execute all tasks in Phase 0 and Phase 1: run scripts/verify_phase0.py and datasets/templates/generate_all.py, implement the SQLAlchemy 2.0 async models + Alembic/startup migrations, build the automated Schema, PII & Controllability Profiler, wire up read-only DuckDB workspace snapshots, write comprehensive pytest tests in apps/api/tests/, run them to pass, and update docs/06-IMPLEMENTATION-TASK-CHECKLIST.md.
```

### Session 2 — Phase 2 (Nebius AI Cloud GPU Worker & Counterfactual Tensor Sweeper)
```text
Read AGENTS.md, docs/02-TECHNICAL-SPEC.md, and docs/05-ARCHITECTURE-DECISIONS-ADR.md. Implement Phase 2 inside services/gpu_worker/: build tabular_foundation.py wrapping NVIDIA Kumo-Labs TLP (up to 10 classes) and KumoTabular (P10/P50/P90 quantiles) with automatic CUDA execution and deterministic CPU fallback for local CI, implement ood_sentinel.py, implement batched 64-candidate counterfactual scoring, add SIGTERM S3 checkpoint flush/restore, and pass all tests in services/gpu_worker/tests/. Update docs/06-IMPLEMENTATION-TASK-CHECKLIST.md.
```

### Session 3 — Phase 3 (Control Plane, Direct Token Factory Forensics & 3-Way Arena)
```text
Read docs/02-TECHNICAL-SPEC.md and docs/04-TESTING-EVALS-AND-SUBMISSION.md. Complete Phase 3 in apps/api/: implement direct Nebius Token Factory dynamic model resolution, the Delta-EV constrained counterfactual ranker, the read-only DuckDB SQL-verified Nemotron Forensics Agent (rejecting any ungrounded numeric claim without a valid query_hash), 1-click Active-Learning anchor promotion, SSE real-time event streaming, IP rate limiting, and the 3-Way Benchmark Arena (Cold-Start XGBoost vs CSV-in-Prompt LLM vs RowZero). Run all pytest suites and update docs/06-IMPLEMENTATION-TASK-CHECKLIST.md.
```

### Session 4 — Phase 4 (Precision Command Frontend & Interactive Visualizations)
```text
Read docs/03-DESIGN-SYSTEM-AND-FRONTEND.md thoroughly. Build the complete Next.js 15 frontend in apps/web/: apply exact CSS tokens and tabular-nums, build the zero-login 4-Zone Command Center (/), virtualized high-FPS stream grid, Counterfactual Inspector with manual What-If sliders, clickable Verified SQL Provenance Pills, /arena 3-Way Live Benchmark charts, /connect 3-step CSV/Postgres onboarding wizard, /finops Nebius Spot-GPU preemption recovery simulator, and full keyboard shortcuts. Verify zero TypeScript errors (`npm run typecheck` and `npm run build`) and update docs/06-IMPLEMENTATION-TASK-CHECKLIST.md.
```

### Session 5 — Phase 5 (Playwright E2E, Empirical Benchmarks & Submission Readiness)
```text
Read docs/04-TESTING-EVALS-AND-SUBMISSION.md. Implement Phase 5: write and run the 5 Playwright E2E test flows, build and run scripts/run_reproducible_benchmarks.py across all 6 industry templates to generate docs/BENCHMARK_RESULTS.md, verify docker-compose up health checks, audit every Devpost compliance rule (root LICENSE, direct Nebius Token Factory calls, zero-login judge mode), and finalize README.md.
```
