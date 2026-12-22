# Testing, Evaluation Harness, Deployment & Submission Guide: RowZero 3.0

---

## 1. Automated Verification & Test Suites

All suites run through `make` targets, which use `uv run --python 3.12` (never the system `python3`).

### 1.0 Script & Seed Checks
- `make test-scripts`: tests for `scripts/` (the `.env` parser, including a property test, the Phase 0 audit helpers, and the benchmark script and its renderer).
- `make verify-phase0`: licence, direct Nebius URL, `sdm` class signatures; the live `/models?verbose=true` probe runs when a key is present.
- `make seed-check`: `generate_all.py --check` regenerates the seed data in memory, compares JSON/CSV byte-for-byte with `datasets/templates/generated/`, checks the PNGs exist, and asserts the seed-data contract (`docs/02-TECHNICAL-SPEC.md` §5.1).
- `make infra-check`: after `make infra-up`, sends a real request from the host to Postgres, Redis and the S3 store (put/get/delete). An open port alone is not accepted as proof.
- `make lint-py`: `ruff` with the banned-API rules.

### 1.1 Backend Unit & Compliance Tests (`apps/api/tests/`)
Run with `make test-api` (SQLite file per test) and `make test-api-pg` (the same suite on Postgres 5433 in a database named `rowzero_test`; the fixture refuses any database whose name does not end in `_test`, because it drops every table afterwards). `make lint-py` also runs the import-linter contract `main -> routes -> services -> db -> models/schemas -> config`:
1. `test_compliance_nebius_direct.py`:
   - Verifies root `/LICENSE` exists, is non-empty, and contains `Apache License`.
   - Verifies `validate_nebius_base_url()` accepts official Nebius Token Factory hosts and raises `ValueError` on `openrouter.ai`, `together.xyz`, `fireworks.ai`, or arbitrary third-party routers.
2. `test_profiler_and_pii.py`:
   - Tests CSV/Parquet ingestion across all 6 industry schemas, asserting email/phone/card columns auto-flag `pii_masked=True` and redacted payloads never leak raw PII strings.
   - Property tests: generated emails, phones, SSNs and card numbers never survive `redact_row`, as a column or inside a note. Profiling 100,000 rows must finish in under 3 seconds (AC-1.1.1).
3. `test_seeder.py`:
   - Starts the app twice and asserts 6 workspaces, one active policy each and 32 seed anchors each, with no raw PII and no label inside a stored anchor payload.
4. `test_counterfactual_delta_ev.py`:
   - Verifies exact `Delta-EV` math; only actions with `Delta-EV > 0` are kept, best first, at most 3; two actions equal to the cent go to the lower total cost (not the lower direct cost); candidates are single-lever and two-lever changes, cheapest first, at most 64 scored; constraint pruning (e.g., never recommending `preemptible_spot` when `deadline_slack_hrs < 2.0` or `prod_realtime_inference`); every seed constraint parses and reads real columns; anything but comparisons and boolean logic is refused. A hypothesis property test checks the constraint evaluator against an oracle built from Python's `operator` functions (no `eval`).
5. `test_forensics_duckdb_sandbox.py`:
   - Verifies the parser-based SQL guard: anything that writes or reaches outside (`DROP`, `INSERT`, `COPY`, `ATTACH`, file reads, several statements) is refused and the locked configuration cannot be reopened; a query is recorded under the hash of its text; an unbounded result is cut at 200 rows and says so; a runaway query is stopped; cells come back as plain JSON values.
   - Verifies the numeric verification gate: a metric whose hash never ran is rejected, a value not in its query's rows is rejected, a grounded brief passes and is hydrated from the ledger, an unsupported figure in the prose is reported, and a figure is grounded exactly when a known number rounds to it at the digits shown.
6. `test_forensics_agent.py`:
   - With a scripted Token Factory: a brief is built from queries the model ran; invented figures are sent back once and then the narrative is withheld; a corrected brief is accepted on the second try; a refused query is explained to the model and never recorded; a reply that is not a brief is a gateway error.
7. `test_active_learning_loop.py`:
   - For each of the six workspaces, on the `cpu-dev-fallback` engine: posts an operator override on a mispredicted zero-day row and asserts `anchor_rows` count increments (33 anchors, source `override`), the worker was taught the row, and validation Macro-F1 after is equal to or higher than before; also confirming a prediction and bad feedback.
8. `test_api_endpoints.py`:
   - The API through an in-process ASGI app in front of a real worker: health, workspace list and detail, the seeded splits stored masked and without outcomes, scoring with ranked rescue actions, rejected keys and oversized batches, what-if with an operator override, policy versioning reaching the worker, autonomous mode within the cost limit, approval executing once, per-address rate limiting, the LLM features saying what is missing without a key, the preemption drill, evidence images served and templates not, a table upload and JSON creation of a workspace, bad requests naming what is wrong, the stream in order, a stream that stops at its last row and reports a lost worker, and the arena leaving the live workspace alone.
9. `test_sse_over_http.py`:
   - The stream endpoint over a real local socket. httpx's `ASGITransport` buffers a whole response, so an endless SSE stream cannot be tested through it; the arena stream ends, so it is tested in process in `test_api_endpoints.py`.
10. `test_gpu_client.py`:
   - The API's copy of each worker contract has the same fields as the worker's; the bundle is sent before the first score only; a worker that lost its state, or holds another bundle, is sent the bundle again; more than 128 rows are refused before any call; the fallback answers when the primary does not; the score timeout is the configured 3 seconds; a refused request is not retried on the fallback.
11. `test_nebius_llm.py`:
   - Models are picked by priority from the listed ones whatever the punctuation and case; `<think>` blocks and content parts are handled; JSON is found inside fences and prose; without a key nothing is called; discovery asks for `verbose` and falls back; overrides win; structured calls switch thinking off and deep calls get room; a refused `json_schema` is retried as `json_object`; a failing call is reported as unavailable; an image travels as a base64 data URL.
12. `test_vision_connect.py`:
   - An image becomes a masked draft; a draft missing its fields or an oversized image is refused; images are recognised by their bytes, not their name.
13. `test_arena_runner.py`:
   - Calibration error is the weighted gap between confidence and accuracy (a property test keeps it in 0..1); a cost needs a configured price; the LLM lane is scored and priced from its token use.
14. `test_rate_limiter.py`:
   - The limit holds inside the window and frees up as it slides; a request for several units is all or nothing; a property test shows no window ever holds more than the limit.
15. `test_llm_evals.py` and `apps/api/evals/` (the LLM eval set, ADR rule 11):
   - `apps/api/evals/cases.json` holds the cases: 9 cases: 6 forensics cases (one per workspace) and 3 vision cases (`table_shipments.png`, `memo_policy.png`, `dashboard_churn.png` in `connect_samples`), each marked `dev` or `heldout`. `make eval-llm` runs them against the live Token Factory and writes a report to `apps/api/evals/reports/`; it exits with a message and does nothing without `NEBIUS_API_KEY`. `test_llm_evals.py` tests the harness without a key: the shipped cases validate and cover both splits, bad cases are refused, forensics and vision scoring, and per-split accuracy with token cost from a scripted Token Factory. The measured eval numbers need a key and are not in this file.
16. `scripts/measure_delta_ev_coverage.py` (`make measure-coverage`) counts how often the Delta-EV optimizer finds a worthwhile action per engine tier and writes `docs/measurements/delta_ev_coverage.json`. It reads numbers and never tunes a lever cost or threshold.

### 1.2 GPU Worker & Checkpoint Tests (`services/gpu_worker/tests/`)
Run locally with `make test-gpu` (the `cpu-dev-fallback` tier) and `make test-gpu-kumo` (the same tests on the real `KumoTabular` small model, tier `kumo-tabular-small-cpu`); the pytest header prints the engine under test. The two tests marked `s3` need `make infra-up` and are skipped when the local S3 store is not reachable. On the Nebius GPU VM, additionally run the tests marked `cuda` against real weights: `GPU_EXECUTION_BACKEND=cuda pytest tests -v -m cuda --log-cli-level=INFO`. They assert `engine_used == "kumo-tlp+kumo-tabular-large-cuda"` and log the measured what-if latency.
1. `test_tabular_adapter_contracts.py`:
   - Tests 2-class, 5-class, and 10-class payloads; asserts probabilities sum to `1.0 ± 1e-4`; asserts >10 classes raises structured validation error; asserts quantile monotonicity (`p10 <= p50 <= p90`).
   - An anchor without a regression value still teaches the classes, and a hybrid bundle needs two anchors with a number; a row scores the same alone, inside a batch, and inside a lever sweep of copies of itself; two workspaces with different classes can be interleaved; a class without anchors gets probability 0; outcome columns in a scored row are ignored; the six seed workspaces beat the majority class on held-out rows; a 64-row batch fits the 3-second failover budget; property test over messy rows.
2. `test_ood_sentinel.py`:
   - Verifies normal in-distribution rows score `< 0.55` while extreme 10-sigma corrupted rows score `>= 0.78`, on synthetic clusters scored with the engine's own probabilities. On the six seed workspaces: no validation row reaches `0.78`, the median is `< 0.55`, and every 10-sigma row is `>= 0.78`. Pins the known limit of spec §3.2 (a far row the model is certain about scores `0.65`).
3. `test_sigterm_checkpoint_sync.py`:
   - Writes active context bundles to an in-memory store, simulates worker restart, and verifies complete state restoration within 5 seconds.
   - `s3`: round trip through the real local S3 store; and a real `SIGTERM` sent to a `uvicorn` worker process after its checkpoint was deleted, asserting the checkpoint is written back before exit in under 5 seconds and that a new process serves the same scores.
4. `test_policy_predicates.py`:
   - The six default policies parse into the expected predicates; clauses with nothing checkable are reported; columns outside the bundle are never read; editing a threshold in the policy text changes scores; property test over arbitrary text.
5. `test_server.py`:
   - The four endpoints through the ASGI app: `404` for an unknown workspace, `409` for a score against an outdated bundle (`context_key`), `422` for >10 classes, 0 or 129 rows and unknown keys; a bundle synced with `persist=false` is served but never checkpointed; the preemption drill restores every bundle with identical scores.

### 1.3 End-to-End Browser Suite (`apps/web/e2e/` via Playwright)
Run with `make test-e2e` (`cd apps/web && npx playwright test`). Chromium only, one worker, `fullyParallel: false`, `reducedMotion: 'reduce'`, viewport 1440 x 900 unless a test sets its own, no retries, list reporter, traces and screenshots kept on failure. Nothing is stubbed or intercepted: no `page.route`, no fake server.

**Stack.** The `chromium` project starts three processes in order, none reused (`reuseExistingServer: false`), after `e2e/global-setup.ts` has deleted the old throwaway database:
1. The GPU worker on 8090, started as `make worker` starts it but without `--env-file`, with `S3_ENDPOINT_URL` emptied so `store_from_env` returns the in-memory checkpoint store and `GPU_EXECUTION_BACKEND=auto`. It never touches the `rowzero-checkpoints` bucket.
2. The API on 8000 (`uv run --python 3.12 --extra dev uvicorn app.main:app`) with `DATABASE_URL` set to a fresh SQLite file `rowzero-e2e.db` in the OS temp directory, `GPU_WORKER_URL=http://localhost:8090`, an empty `GPU_WORKER_FALLBACK_URL`, and `NEBIUS_API_KEY` and both model ids emptied, so the suite exercises the designed Token Factory-not-connected states. The API has no Redis; its rate limiter is in process.
3. The web app on 3000 as a production server (`npm run build && npm run start`, `NODE_ENV=production`) with `API_PROXY_TARGET=http://localhost:8000`, which `next build` writes into the rewrite of `/api/v1`.

With `E2E_BASE_URL` set the suite starts nothing and tests the stack at that address (how the compose stack is checked); `E2E_API_URL` (default `http://localhost:8000/api/v1`) tells the specs where the API is for their direct calls. The first run is slow: `uv` resolves the environments and `next build` runs.

**Rules every spec follows.** A spec starts from the API's own stream controls (`reset`, then one `inject_anomaly_burst`), so the stream is paused with scored rows on first paint and no spec depends on another except through the seeded workspaces. Specs that play the stream pause it afterwards. Selectors are roles and accessible names; the only `data-testid`s are `kpi-rows-scored`, `kpi-at-risk`, `kpi-executed`, `kpi-net-value-saved` (the four KPI tiles) and `anchor-count` (the "N of M on" line in the rail). Assertions check format and direction of change, never exact dollar figures or row counts. Each spec reads `/health` where Token Factory matters and asserts the live result when connected and the API's own "not connected" message when not; it never fakes a model answer. The red out-of-distribution state is not asserted anywhere (open point O-16). The API's limits are 300 score units and 30 forensics units per 15 minutes per address; the whole suite uses well under both (what-if sweeps, one teach and the approvals count as score units; the arena run, the preemption drill and a forensics run count as forensics units).

1. `command-center.spec.ts`: after a stream reset, `/` opens with no login, the page starts the stream by itself, rows arrive and `Rows scored` rises; `Pause` and `Play` stop and resume it; `Reset stream` asks once and empties the grid; the overview band shows the risk map and the value-at-risk chart with their values; selecting a `Needs review` row shows its Net ΔEV, the `Every option priced` grid with its measured sweep time, and the What if controls; the bell's unread count rises during a stream, `N` opens the panel (which marks it read), and `Show first row` selects a different row than the one selected before.
2. `what-if-and-teach.spec.ts`: changing a What if lever shows `Risk after`, the action cost, a signed Net ΔEV and the worker's `Scored in ... ms`; `Approve and execute` turns the row to `Approved` and raises `Executed` by one and `Net value saved` by zero or more; with the policy panel open, `Override and teach` with another class shows the holdout Macro-F1 line and raises the anchor count (both numbers of "N of M on") by one.
3. `forensics.spec.ts`: not connected: the Forensics tab shows "Token Factory is not connected, so forensics cannot run.", `Run forensics` is disabled, no `Findings` appear and the top-bar badge reads not connected. Connected (skipped otherwise): `Run forensics` returns `Findings`, and the first `Verified by SQL` pill opens to a `SELECT`.
4. `arena.spec.ts`: at anchor budget 4, `Run benchmark`; `Cold-start XGBoost` and `RowZero` reach `Done` with Macro-F1, net saved and P95; `CSV-in-prompt LLM` reaches `Done` when connected and `Skipped` with the API's "not connected" reason when not; the rolling Macro-F1 chart and the P95 latency bars carry figures, and each completed lane has a confusion matrix with counts. A second test runs two budgets, reloads, and expects the screen to reopen on the newest stored run and `Past runs` to list both, newest first.
5. `connect-custom-csv.spec.ts`: uploads `datasets/templates/generated/saas_churn_guard_stream.csv`; the file is read (12 columns), the target, value-at-risk column and both lever columns are chosen from `saas_churn_guard.json` and one unit cost typed; the three steps are walked, classes are described and the safe class marked, the template's policy is entered and a workspace named `Churn e2e <timestamp>` is launched; the browser lands on `/?ws=<slug>` with the workspace switcher showing the name and the decision grid filling. A sample image is not uploaded (it needs Token Factory).
6. `layout.spec.ts`: `/`, `/arena`, `/connect` and `/finops` at 900, 1280 and 1440 px wide, 900 px high, in both themes: the document scrolls neither sideways (`scrollWidth <= innerWidth`) nor down (`scrollHeight <= innerHeight`), the console logs no error, and a full-page screenshot is written to `apps/web/e2e/screenshots/<route>-<width>-<theme>.png` (git-ignored). At 900 px selecting a row opens the inspector as a sheet that `Close inspector` closes and so does `Esc`. The supported floor is 900 px (`docs/03` 2.3). At 375 px on `/`, every toolbar control, all four tabs and the reset dialog lie on screen and the overview band scrolls inside itself.
7. `finops.spec.ts`: after rows were scored, the latency histogram on `/finops` renders with its table of counts and the P50/P95 line; `Simulate preemption` reports `... ms to recover`, `Total recovery` and the checkpoint store.
8. `guide.spec.ts` (starts with empty browser storage; every other spec starts with the tour already ended): a first visit opens the guided tour with `Next` focused; `Next` walks all twelve steps and the screen follows; `Esc` ends it and a reload does not bring it back; `?guide=1` and the `Guide` button open it; at 375 px the card does not cover the screen, at 1280 px it sits bottom left and the step's target is outlined.

---

## 2. Reproducible Empirical Benchmark Script (`scripts/run_reproducible_benchmarks.py`)
`scripts/run_reproducible_benchmarks.py` (`make bench`, `make bench-kumo`) runs all 6 industry datasets under scarce-label budgets $N \in \{4, 8, 16, 32\}$ (the first $N$ rows of each template's `anchors` split, evaluated on its 150-row `holdout` split, whose last 35% is the zero-day policy-exception regime; see the seed-data contract in `docs/02-TECHNICAL-SPEC.md` §5.1) and writes `docs/BENCHMARK_RESULTS.md`. The file is generated; it is not edited by hand. It holds, per engine tier:
- **Table 1:** Macro-F1 and Expected Calibration Error (ECE) at each $N$, five columns: `Cold-start XGBoost`, `Naive CSV-in-prompt LLM`, `RowZero (anchors only)`, `RowZero (anchors + policy), diagnostic` and `RowZero (anchors + policy + 4 active overrides)`. The "anchors + policy" column uses the same N labelled rows as XGBoost, so it is the equal-label comparison; the overrides column uses N+4 labelled rows. Each template has a row, followed by the mean over the six templates.
- **Table 2:** P50 and P95 latency in ms at N = 32 with the policy: single-row score (end to end and worker-reported), the batched what-if sweep (end to end and worker-reported), and the forensic brief. The sweep is capped at 64 candidates (`MAX_CANDIDATES`), not 32, and the real count per risky row varies with each lever constraint, so the table also lists the minimum, median and maximum candidates per row.
- **Table 3:** compute and Token Factory tokens per 10,000 decisions. Compute is measured (CPU-seconds on the CPU tiers). Dollars are computed only from prices that are configured (`WORKER_HOURLY_USD`, `API_HOURLY_USD`); where a price is not configured the cell says so. Spot against on-demand pricing is not compared, because the configuration holds a single worker price.
- Every number names the engine tier that produced it (`engine_used`, ADR-009). Cells that were not run say why: the CSV-in-prompt LLM lane and the forensic brief need a Token Factory key, and the CUDA tier needs the Nebius GPU session.
- **Key empirical findings:** generated from the data: the mean Macro-F1 per budget, the cells where RowZero is ahead, tied or behind XGBoost, the budget at which XGBoost catches up, the stationary and zero-day split at N = 32, the effect of the policy columns and of the four overrides, how many rows the drift score flagged in each regime, and the cells where net dollars saved and Macro-F1 disagree.
- **Reverts per phase**, counted from `git log`.
- **Where the worker runs:** `cpu-dev-fallback` runs the worker in the benchmark process (`make bench`). The two NVIDIA tiers (`make bench-kumo`) run it as a child process reached over loopback HTTP, as in the product, because PyTorch and XGBoost cannot share a process on macOS (their OpenMP runtimes collide). Each result file records `engine.transport`, and the rendered latency tables say which path the end-to-end times cover.

---

## 3. 3-Minute Demo Video Shot-by-Shot Script (Devpost Criterion 2)
*Rule reminder: Video must be public on YouTube, <= 3:00 minutes, and audio voiceover MUST explicitly explain how Nebius AI Cloud and Nebius Token Factory are used.*

- **0:00 – 0:22 (The Operational Crisis Hook):** Start live inside RowZero's `Command Center` on `Fintech Checkout` (or `Cold-Chain Supply Chain`). Inject a Zero-Day Gift-Card Triangulation attack burst where enterprise corporate buyers are mixed in. Point out why XGBoost with only a few labelled examples (the Arena's budgets are 4, 8, 16 and 32) and raw LLM CSV-prompting both stumble.
- **0:22 – 1:15 (Nebius AI Cloud NVIDIA GPU + Counterfactual Rescue):** Highlight the live hardware strip and name the engine and device it shows: *"Every incoming row is scored by NVIDIA's tabular foundation model in a single forward pass, combining the anchor rows on screen with our plain-English enterprise exception."* (Say "our NVIDIA GPU worker on Nebius AI Cloud running Kumo-Labs TLP and KumoTabular" only when the strip shows the CUDA tier; today it shows KumoTabular on CPU.) Click a flagged order, show the **priced counterfactual grid** (every lever combination priced in one batched call, up to 64) recommending `biometric_3ds` with positive `Net Delta-EV`, tweak a What-If lever live (say the measured latency shown on screen), and press `Enter` to execute.
- **1:15 – 1:55 (1-Click Active Learning + Direct Nebius Token Factory SQL Forensics):** Override one tricky edge-case row (`O`) to watch holdout F1 jump live without retraining. Then click `Forensics` (`F`): *"For high-exposure incidents, RowZero calls NVIDIA Nemotron 3.5 Super VL directly on the Nebius Token Factory API. It reads the row's visual evidence and runs read-only DuckDB SQL, so every dollar exposure number is verified by a query."* Show the Visual Evidence image, then click a Verified SQL Pill on screen.
- **1:55 – 2:35 (3-Way Live Benchmark Arena & Spot-GPU Preemption Drill):** Switch to `/arena` and run it at the 4-anchor budget: say the Macro-F1 each lane reaches, as shown on screen (with few labelled rows RowZero is ahead of Cold-Start XGBoost; in the results file the gap closes as the budget grows, and XGBoost is cheaper to run), then click `Simulate Spot VM Preemption` in `/finops` showing the measured S3 checkpoint recovery time on Nebius Preemptible GPUs.
- **2:35 – 2:55 (Horizontal Product Breadth & Call to Action):** Flip rapidly through `Hospital Readmission`, `Nebius GPU FinOps`, and `/connect` (drop a sample screenshot; Nemotron 3.5 Super VL drafts the schema and policy), flash the clean architecture diagram, and invite judges to test all 6 live streams immediately with zero login.

*Shots that cannot be recorded until the Token Factory key or the Nebius GPU exists: Forensics with Nemotron (with its Visual Evidence and Verified SQL pills), `/connect` image upload, the CSV-in-prompt LLM lane in the Arena, and the GPU hardware strip (the engine and device shown today are a CPU tier).*

---

## 4. Primary Technical References for Phase 0 Verification
1. **Nebius AI Builder Hackathon Rules & Judging Criteria:** `https://nebiusaibuilderhackathon.devpost.com/`
2. **Nebius AI Cloud Documentation (GPU VMs, Preemptible Spot VMs, Serverless AI Endpoints, Object Storage):** `https://docs.nebius.com/`
3. **Nebius Spot & Serverless Engineering Benchmarks:** `https://nebius.com/blog/posts/live-pricing-is-all-you-need` and `https://nebius.com/blog/posts/serverless-ai-builders-challenge-winners`
4. **Nebius Token Factory API (Direct OpenAI-Compatible Endpoint & Live Model Catalog):** Verify via `GET https://api.tokenfactory.nebius.com/v1/models?verbose=true` using `NEBIUS_API_KEY`.
5. **NVIDIA Structured Data Models (`Kumo-Labs TLP` & `KumoTabular`):** Official `NVIDIA/structured-data-models` GitHub repository (PyPI `structured-data-models`, `import sdm`), docs index `https://docs.nvidia.com/sdgm/structured-data-models/llms.txt`, and Hugging Face `nvidia/Kumo-Tabular` and `nvidia/Kumo-Labs-Tabular-Language-Predictor` (Python 3.11+, PyTorch 2.7+, 10-class TLP limit, OpenMDW-1.1 weights; TLP's language model is under the NVIDIA Nemotron Open Model License).
6. **DuckDB Security & Read-Only Sandboxing:** `https://duckdb.org/docs/configuration/overview`

---

## 5. Devpost Compliance Checklist
Facts checked against the official rules on 2026-12-20 (sources in `docs/07-DECISION-LOG.md` §3). Tick each at submission.
- [ ] Submitted before Thursday 11 March 2027, 12:00 PT. The hosted demo stays reachable through judging (to 9 April 2027).
- [ ] Public GitHub repository with an OSI licence at the root; GitHub's About section shows `Apache-2.0`.
- [ ] Hosted inference calls Nebius Token Factory directly (no third-party router). Core AI compute runs on Nebius AI Cloud. The frontend may be hosted elsewhere.
- [ ] Best Use of NVIDIA: the submission meaningfully uses NVIDIA Nemotron 3.5 Super VL (reasoning/forensics plus the two vision features, ADR-007).
- [ ] Public YouTube video under 3 minutes whose audio explains how Nebius AI Cloud and Token Factory are used.
- [ ] Write-up addresses the four equally weighted criteria: Technological Implementation, Presentation & Documentation, Potential Impact, Quality of the Idea.
