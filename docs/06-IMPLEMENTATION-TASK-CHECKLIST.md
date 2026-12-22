# Implementation Task Checklist: RowZero 3.0

Update `[ ]` to `[x]` as each task is implemented **and** verified by passing tests. Lines that need a Nebius GPU session or a Token Factory key stay unticked until that live gate passes, even when later phases proceed (`docs/07-DECISION-LOG.md` §6).

---

## Phase 0: Environment Bootstrap & Upstream Verification
- [x] Root `LICENSE` (Apache-2.0) created at `/LICENSE`
- [x] Monorepo configuration templates (`.env.example`, `.gitignore`, `Makefile`, `docker-compose.yml`, `docker-compose.nebius-gpu.yml`) scaffolded
- [x] (offline) `make verify-phase0` passes: licence, direct Nebius URL, `sdm` signatures
- [ ] (live, needs key — O-1) `/v1/models?verbose=true` lists the Nemotron slugs
- [x] `make seed-check` passes for all 6 templates
- [x] Canonical 202-line Apache-2.0 `LICENSE`
- [x] `Makefile`, compose infra services and `.env.example` work with Podman, `uv` (Python 3.12) and Postgres on host port 5433 (`make -n dev`, `make infra-up`, `make infra-check`). Image builds from the Dockerfiles are checked in Phase 5 (`make dev` from a fresh clone)
- [x] `make smoke-kumo` (`KumoTabular` small on CPU) run and results logged in `docs/07-DECISION-LOG.md` §7
- [x] Lint/boundary config (`ruff.toml`, `uvx ruff check .` clean) and `make test-scripts` green
- [x] Docs synced with ADR-007 to ADR-012 and `docs/FEATURE_MAP.md` created

## Phase 1: Storage Layer, 6 Industry Seeders & Automated Schema/PII Profiler
- [x] Configure `apps/api/app/config.py` (Pydantic Settings + strict Nebius Token Factory URL validator)
- [x] Configure `apps/api/app/db.py` (SQLAlchemy 2.0 async engine + startup table initialization)
- [x] Implement SQLAlchemy entities (`Workspace`, `Policy`, `AnchorRow`, `StreamDecision`, `ArenaRun`) in `apps/api/app/models/entities.py`
- [x] Implement strict Pydantic v2 contracts in `apps/api/app/schemas/` for the column profile, levers and the seed-template file. The worker and endpoint contracts are added with the code that uses them (Phases 2 and 3)
- [x] Implement `apps/api/app/services/profiler.py` (column type inference, cardinality/null stats, automatic PII detection & redaction, candidate lever suggestions)
- [x] Implement automatic startup database seeder loading all 6 generated industry workspaces if DB is empty
- [x] Add the import-linter contract for `apps/api` (routes → services → models/schemas) and run it in `make lint-py`
- [x] Pass Phase 1 pytest suite (`make test-api` and `make test-api-pg`: `test_compliance_nebius_direct.py`, `test_profiler_and_pii.py`, `test_seeder.py`)

## Phase 2: Nebius AI Cloud NVIDIA GPU Worker & Counterfactual Tensor Sweeper
- [x] Implement `services/gpu_worker/adapters/ood_sentinel.py` (robust median/IQR standardized distance + normalized Shannon entropy OOD detector)
- [ ] Implement `services/gpu_worker/adapters/tabular_foundation.py` (`sdm.models.KumoLabsTLP` <=10-class classification + `sdm.models.KumoTabular` P10/P50/P90 quantile regression + `GPU_EXECUTION_BACKEND` isolation, three engine labels, `unobserved_classes`)
- [x] Implement the `kumo-tabular-small-cpu` tier and the policy-predicate layer shared by both non-TLP tiers (O-3)
- [x] Implement `services/gpu_worker/checkpoint_store.py` (S3 (RustFS locally) context persistence + `SIGTERM` graceful preemption flush)
- [x] Implement `services/gpu_worker/server.py` (`/health`, `/context/sync`, `/score`, `/preemption/simulate`)
- [x] Implement the worker contracts of spec §2.2 (`GPUContextBundle`, `GPUBatchScoreRequest`, `GPUBatchScoreResponse`) in the worker (`services/gpu_worker/contracts.py`)
- [x] Add the matching client-side contracts in `apps/api/app/schemas/` when `gpu_client.py` is written (Phase 3)
- [x] Pass Phase 2 pytest suite locally (`make test-gpu` and `make test-gpu-kumo`, with `make infra-up` for the `s3` tests)
- [ ] (live, needs Nebius GPU) `GPU_EXECUTION_BACKEND=cuda pytest tests -v -m cuda` passes on a Nebius GPU VM; measured what-if latency logged (O-13)

## Phase 3: FastAPI Control Plane, `Delta-EV` Optimizer, Direct Token Factory Forensics & 3-Way Arena
- [x] Implement `apps/api/app/services/gpu_client.py` (async batched client to `gpu_worker` with latency & hardware telemetry passthrough, and primary → fallback failover after 3 s, ADR-009)
- [x] Implement `apps/api/app/services/counterfactual.py` (safe AST declarative constraint pruning + single-batch 64-candidate `Delta-EV` ranking + `/what-if` endpoint)
- [x] Implement `apps/api/app/services/nebius_llm.py` (direct `AsyncOpenAI` client to Nebius Token Factory + startup `/v1/models` Nemotron fast/reasoning model resolver)
- [x] Implement `apps/api/app/services/forensics_sandbox.py` (the only `duckdb` importer: read-only workspace snapshot + SQL injection/DDL guard + `query_hash` ledger)
- [x] Implement `apps/api/app/services/forensics_agent.py` (Nemotron tool loop over the sandbox + post-generation numeric verification gate)
- [x] Implement the request and response contracts for every `/api/v1` endpoint in `apps/api/app/schemas/` (unknown keys rejected)
- [x] Implement the two vision calls (ADR-007): `/connect` image → draft schema/anchors/policy, and Visual Evidence in Forensics
- [x] Enforce `ALLOW_EXTERNAL_DB_URI=false` (ADR-011): external database URIs rejected with a clear error
- [x] Build the fixed LLM eval set for forensics and vision prompts (held-out split, token cost reported)
- [x] Implement `apps/api/app/services/active_learning.py` (1-click Confirm/Override -> `anchor_rows` -> GPU context refresh -> holdout slice Macro-F1 delta calculation)
- [x] Implement `apps/api/app/services/stream_manager.py` (background async stream emitter, `inject_anomaly_burst`, and SSE pub/sub broadcaster)
- [x] Implement `apps/api/app/services/arena_runner.py` (live scarce-label evaluation comparing `ColdStartXGBoost`, `CSVPromptLLM`, and `RowZeroHybridGPU`)
- [x] Implement `apps/api/app/services/rate_limiter.py` (judge-friendly IP sliding-window rate limiter)
- [x] Wire all REST & SSE routes in `apps/api/app/main.py` and pass full Phase 3 pytest suite (`make test-api`)
- [ ] (live, needs `NEBIUS_API_KEY`, O-1) Startup resolver picks the fast and reasoning models from the real `/v1/models` list; tool calling, `json_schema` output and image input work on those models
- [ ] (live, needs `NEBIUS_API_KEY`, O-1) `make eval-llm` run recorded: forensics and vision accuracy on the dev and held-out splits, with tokens and cost

## Phase 4: Precision Operational Command Frontend (`apps/web`)
Automated proof for every ticked line: `npm run typecheck`, `npm run lint`, `npm test` (84 unit tests) and `npm run build` pass, and the screen was exercised in the browser against the running API and worker (`docs/07` §7, 2026-12-21). Browser automation (Playwright) is Phase 5.
- [x] Configure Next.js App Router (15 at first, 16 since 2026-12-22), Tailwind CSS tokens (`globals.css` dark/light OKLCH tokens, IBM Plex Sans `tabular-nums`), and typed API/SSE hooks
- [x] Build Persistent Top Telemetry Bar (6-Industry Workspace Switcher, screen nav tabs, live three-state engine badge + Nebius Token Factory status strip, keyboard shortcut modal)
- [x] Build `Command Center` (`/`) Left Rail: Plain-English Policy hot-deploy editor, Active GPU Reference Anchor rows with on/off switches, and Controllable Levers cost editor
- [x] Build `Command Center` (`/`) Center Stage: Virtualized live stream grid (`@tanstack/react-table` + `@tanstack/react-virtual`), Play/Pause/Inject drift burst toolbar, and live `Net value saved` total
- [x] Build `Command Center` (`/`) Right Inspector Tab A: Class distribution bars, `Delta-EV` Counterfactual cards, Approve CTA, interactive What-If lever dropdowns (measured latency shown: 24 ms on the worker, 81 ms round trip on the CPU fallback), and inline Override and teach form
- [x] (local) Build `Command Center` (`/`) Right Inspector Tab B: Forensics runner, tool trace and **Verified SQL Provenance Pills** components; without a key the tab shows the API's 503 message
- [ ] (live, needs `NEBIUS_API_KEY`, O-1) A real forensic report renders in the browser: tool trace, pills that expand to the DuckDB SQL and rows, and the Visual Evidence panel (image thumbnail, sent-to-model marker)
- [x] (local) Build `3-Way Benchmark Arena` (`/arena`) with 3-lane progress, two line charts (Macro-F1, Net Dollars Saved) and two bar panels (P95 Latency, Cost per 10k); XGBoost and RowZero lanes run, the LLM lane shows the API's skip reason
- [ ] (live, needs `NEBIUS_API_KEY`, O-1) Arena with the CSV-in-prompt LLM lane running and costs configured
- [x] (local) Build `Connect Custom Data Wizard` (`/connect`) (CSV/Parquet upload -> auto-profiled schema, levers and option costs -> classes, policy -> live launch); a CSV became a streaming workspace in the browser
- [x] (local) Add the `/connect` image drop with 3 sample images and the "uploaded images are sent unredacted" notice; without a key it shows the API's 503 message
- [ ] (live, needs `NEBIUS_API_KEY`, O-1) `/connect` image path: a sample image becomes a draft, the visitor labels at least two rows and launches
- [x] Build `Nebius & GPU FinOps` (`/finops`) (Spot vs On-Demand calculator from the visitor's prices and measured time per row + `Simulate preemption` checkpoint recovery drill)
- [x] Wire global keyboard shortcuts (`Space`, `B`, `J`, `K`, `Enter`, `O`, `F`, `?`) and pass `npm run typecheck` + `npm run build`
- [x] Add ESLint footgun and boundary rules for `apps/web` (`docs/07-DECISION-LOG.md` §8)

## Phase 5: End-to-End Testing, Empirical Benchmarks & Submission Polish
- [x] Implement and pass the Playwright suite in `apps/web/e2e/` (`make test-e2e`): eight specs, 50 tests, real API and worker; 49 pass with no key
- [x] Guided tour, phone reading view, stored Arena runs (`GET /workspaces/{slug}/arena/runs`) and `make demo-seed`, shared over one public link (`docs/07-DECISION-LOG.md`, 2026-12-21T23:30Z)
- [ ] (live, needs `NEBIUS_API_KEY`) The connected forensic-brief test in `forensics.spec.ts` passes
- [x] Implement and run `scripts/run_reproducible_benchmarks.py` across all 6 industry templates on `cpu-dev-fallback` (`make bench`) and `kumo-tabular-small-cpu` (`make bench-kumo`), generating `docs/BENCHMARK_RESULTS.md`
- [ ] (live, needs `NEBIUS_API_KEY`) Benchmark rows for the CSV-in-prompt LLM lane and the forensic brief
- [ ] (live, needs Nebius GPU) Benchmark run on `kumo-tlp+kumo-tabular-large-cuda`
- [x] Verify `make dev` (compose up --build) boots cleanly from a fresh clone and serves zero-login judge mode on `http://localhost:3000` (clone of `6dba0f2`, plain `make dev`, end-to-end suite pointed at it: 40 pass, 1 skipped)
- [x] Final audit of `README.md`, architecture diagram, and Devpost compliance checklist in `docs/04-TESTING-EVALS-AND-SUBMISSION.md` (the Devpost boxes themselves stay open until submission)

---

The lists above are the first edition's plan, kept as they were ticked. Its screens (`/`, `/arena`, `/connect`, `/finops`) were replaced by the lists below.

## Platform build (2026-12-21 and 22, `docs/09`)
A tick means built and tested with stand-ins. On the joined commit `c396085` (2026-12-22), SQLite and Postgres each had 1,021 server tests pass and the same 2 fail, and the 8 speed tests passed. Web screens are ticked for being built with their unit tests; their browser tests are open.

- [x] Accounts, teams, roles, invites, sample teams
- [x] The record: activity, notifications, runs and steps, health, logs
- [x] Automations, rules, stop switch, approve and decline, practice order book, restore of a demo
- [x] Figures behind the charts, "why" for one order
- [x] Model workshop with NVIDIA KumoTabular on CPU among the contenders, go live, fix plan
- [x] Workflows run step by step and ask before acting (all but the end-to-end case below)
- [ ] "Keep my models fresh" from end to end (`test_workflows.py::test_the_models_are_kept_fresh_from_end_to_end` fails)
- [x] Ask for a screen: chart builder, ready-made screens, check of written screens (writing tested with a scripted model)
- [x] Train your own AI: examples, cost, simple way, referee, public page (language model and Nebius tested with stand-ins)
- [x] Outside apps through Composio, Tavily search, Nebius tracing export (stand-ins only)
- [x] Demo week, safety work, limits for a public link (all but the case below)
- [ ] No database connection held while a new business's table is worked on (`test_limits.py::test_the_table_work_of_a_new_business_holds_no_database_connection` fails)
- [x] Public site and the fourteen app pages

## Open
- [ ] Join `build/uptime` (the link stays up by itself) and `build/e2e` (Next.js 16, browser tests)
- [ ] A clean run of all server tests: `test_limits.py::test_the_table_work_of_a_new_business_holds_no_database_connection` and `test_workflows.py::test_the_models_are_kept_fresh_from_end_to_end` fail on `c396085`
- [ ] A complete passing run of the browser tests, desktop, phone, and the page-wide checks
- [ ] (needs a Token Factory key) Model list and Nemotron calls: order report, picture to table, written screens, own AI by instructions, the language-model lane, `make eval-llm`
- [ ] (needs Composio and Tavily keys) `make check-apps`: one real message to each app, one real search
- [ ] (needs a Nebius tracing key) Steps arriving in Nebius Tracing
- [ ] (needs a Nebius GPU) The demo's scoring on a Nebius GPU: `cuda` tests, Kumo-Labs TLP, benchmark
- [ ] (needs a Nebius project and a spending limit) A real training on Nebius: `make smoke-train TEAM=<id> SMOKE_ARGS='--approve-usd 3'`, then a run on each ready-made project
- [ ] Public host that stays up through judging (to 9 April 2027)
- [ ] Video under 3 minutes
- [ ] Submission on Devpost (`docs/04` section 6)
