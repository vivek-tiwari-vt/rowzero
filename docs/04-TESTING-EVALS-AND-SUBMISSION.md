# Testing, Evaluation Harness, Deployment & Submission Guide: RowZero 3.0

---

## 1. Automated Verification & Test Suites

All suites run through `make` targets, which use `uv run --python 3.12` (never the system `python3`).

### 1.0 Script & Seed Checks
- `make test-scripts`: tests for `scripts/` (the `.env` parser, including a property test, and the Phase 0 audit helpers).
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
   - Verifies exact `Delta-EV` math, verifies declarative constraint pruning (e.g., never recommending `preemptible_spot` when `deadline_slack_hrs < 2.0` or `prod_realtime_inference`), and verifies tie-breaking by lowest direct cost.
5. `test_forensics_duckdb_sandbox.py`:
   - Verifies read-only DuckDB blocks `DROP`, `INSERT`, `COPY`, `ATTACH`, and external file reads.
   - Verifies the post-generation numeric verification gate rejects ungrounded metric objects lacking a valid session `query_hash`.
6. `test_active_learning_loop.py`:
   - Posts an operator override on a zero-day shift row and asserts `anchor_rows` count increments and validation holdout Macro-F1 improves or stays monotonic on the target slice.

### 1.2 GPU Worker & Checkpoint Tests (`services/gpu_worker/tests/`)
Run locally with `make test-gpu` (the `cpu-dev-fallback` tier) and `make test-gpu-kumo` (the same tests on the real `KumoTabular` small model, tier `kumo-tabular-small-cpu`); the pytest header prints the engine under test. The two tests marked `s3` need `make infra-up` and are skipped when the local S3 store is not reachable. On the Nebius GPU VM, additionally run the tests marked `cuda` against real weights: `GPU_EXECUTION_BACKEND=cuda pytest tests -v -m cuda --log-cli-level=INFO`. They assert `engine_used == "kumo-tlp+kumo-tabular-large-cuda"` and log the measured what-if latency.
1. `test_tabular_adapter_contracts.py`:
   - Tests 2-class, 5-class, and 10-class payloads; asserts probabilities sum to `1.0 ± 1e-4`; asserts >10 classes raises structured validation error; asserts quantile monotonicity (`p10 <= p50 <= p90`).
   - A row scores the same alone, inside a batch, and inside a lever sweep of copies of itself; two workspaces with different classes can be interleaved; a class without anchors gets probability 0; outcome columns in a scored row are ignored; the six seed workspaces beat the majority class on held-out rows; a 64-row batch fits the 3-second failover budget; property test over messy rows.
2. `test_ood_sentinel.py`:
   - Verifies normal in-distribution rows score `< 0.55` while extreme 10-sigma corrupted rows score `>= 0.78`, on synthetic clusters scored with the engine's own probabilities. On the six seed workspaces: no validation row reaches `0.78`, the median is `< 0.55`, and every 10-sigma row is `>= 0.78`. Pins the known limit of spec §3.2 (a far row the model is certain about scores `0.65`).
3. `test_sigterm_checkpoint_sync.py`:
   - Writes active context bundles to an in-memory store, simulates worker restart, and verifies complete state restoration within 5 seconds.
   - `s3`: round trip through the real local S3 store; and a real `SIGTERM` sent to a `uvicorn` worker process after its checkpoint was deleted, asserting the checkpoint is written back before exit in under 5 seconds and that a new process serves the same scores.
4. `test_policy_predicates.py`:
   - The six default policies parse into the expected predicates; clauses with nothing checkable are reported; columns outside the bundle are never read; editing a threshold in the policy text changes scores; property test over arbitrary text.
5. `test_server.py`:
   - The four endpoints through the ASGI app: `404` for an unknown workspace, `422` for >10 classes, 0 or 129 rows and unknown keys; the preemption drill restores every bundle with identical scores.

### 1.3 End-to-End Browser Suite (`apps/web/e2e/` via Playwright)
Run with `make test-e2e`:
1. `command-center.spec.ts`: Loads `/` without login -> switches between `fintech_checkout`, `supply_chain_tariff`, and `nebius_gpu_finops` -> triggers `Inject Zero-Day Shift Burst` -> clicks flagged row -> verifies Counterfactual `Delta-EV` card -> clicks `Approve & Execute Rescue`.
2. `what-if-and-active-learning.spec.ts`: Adjusts a What-If lever dropdown in Right Inspector -> asserts live risk delta updates -> submits an `Override Label & Teach GPU` -> asserts anchor count badge increments.
3. `forensics-sql-pill.spec.ts`: Triggers `Run Token Factory Cohort Forensics` -> clicks `[Verified SQL]` provenance pill -> asserts SQL query drawer shows `SELECT` query and execution time.
4. `benchmark-arena.spec.ts`: Opens `/arena` -> runs 3-Way Live Benchmark -> verifies all 3 lanes (`Cold-Start XGBoost`, `CSV-in-Prompt LLM`, `RowZero Hybrid GPU`) render completed metrics and charts.
5. `connect-custom-csv.spec.ts`: Uploads a custom CSV in `/connect`, tags 4 anchors + plain-English policy, launches workspace, and scores live rows.

---

## 2. Reproducible Empirical Benchmark Script (`scripts/run_reproducible_benchmarks.py`)
Past top Nebius hackathon winners distinguished themselves by reporting honest, reproducible experimental findings and actual dollar bills.

Implement `scripts/run_reproducible_benchmarks.py` so `make bench` runs across all 6 industry datasets under scarce-label budgets $N \in \{4, 8, 16, 32\}$ (the first $N$ rows of each template's `anchors` split, evaluated on its 150-row `holdout` split, whose last 35% is the zero-day policy-exception regime; see the seed-data contract in `docs/02-TECHNICAL-SPEC.md` §5.1) and outputs `docs/BENCHMARK_RESULTS.md` containing:
- **Table 1:** Macro-F1 & Expected Calibration Error (ECE) across $N \in \{4, 8, 16, 32\}$ for `Cold-Start XGBoost`, `Naive CSV-in-Prompt LLM`, `RowZero (Anchors Only)`, and `RowZero (Anchors + Plain-English Policy + 4 Active Overrides)`.
- **Table 2:** P50 / P95 Latency (ms) for single-row score, 32-candidate batched GPU counterfactual sweep, and DuckDB-verified Token Factory forensic brief.
- **Table 3:** Measured Nebius AI Cloud GPU-seconds + Nebius Token Factory token spend per 10,000 operational decisions (comparing Preemptible Spot GPU pricing vs. On-Demand vs. CSV-Prompt LLM cost).
- Every number states which engine tier produced it (`engine_used`, ADR-009). GPU rows come from the Nebius session; LLM rows need a Token Factory key.
- **Key Empirical Findings Section:** Automatically summarizes notable nuances (for instance, at what anchor count $N$ classical XGBoost begins catching up on stationary numeric features vs. where plain-English exceptions still keep tabular-language inference ahead).

---

## 3. 3-Minute Demo Video Shot-by-Shot Script (Devpost Criterion 2)
*Rule reminder: Video must be public on YouTube, <= 3:00 minutes, and audio voiceover MUST explicitly explain how Nebius AI Cloud and Nebius Token Factory are used.*

- **0:00 – 0:22 (The Operational Crisis Hook):** Start live inside RowZero's `Command Center` on `Fintech Checkout` (or `Cold-Chain Supply Chain`). Inject a Zero-Day Gift-Card Triangulation attack burst where enterprise corporate buyers are mixed in. Point out why XGBoost (only 6 examples) and raw LLM CSV-prompting both stumble.
- **0:22 – 1:15 (Nebius AI Cloud NVIDIA GPU + Counterfactual Rescue):** Highlight the live hardware strip: *"Every incoming row hits our NVIDIA GPU worker on Nebius AI Cloud running NVIDIA's Kumo-Labs Tabular Language Predictor and KumoTabular in a single forward pass—combining 6 anchor rows with our plain-English enterprise exception."* Click a flagged $240 order, show the **64-action batched GPU counterfactual card** recommending `biometric_3ds` with positive `Net Delta-EV`, tweak a What-If lever live (say the measured latency shown on screen), and press `Enter` to execute.
- **1:15 – 1:55 (1-Click Active Learning + Direct Nebius Token Factory SQL Forensics):** Override one tricky edge-case row (`O`) to watch holdout F1 jump live without retraining. Then click `Forensics` (`F`): *"For high-exposure incidents, RowZero calls NVIDIA Nemotron 3.5 Super VL directly on the Nebius Token Factory API. It reads the row's visual evidence and runs read-only DuckDB SQL, so every dollar exposure number is verified by a query."* Show the Visual Evidence image, then click a Verified SQL Pill on screen.
- **1:55 – 2:35 (3-Way Live Benchmark Arena & Spot-GPU Preemption Drill):** Switch to `/arena` showing RowZero beating Cold-Start XGBoost and CSV-Prompt LLM on accuracy, latency, and cost, then click `Simulate Spot VM Preemption` in `/finops` showing the measured S3 checkpoint recovery time on Nebius Preemptible GPUs.
- **2:35 – 2:55 (Horizontal Product Breadth & Call to Action):** Flip rapidly through `Hospital Readmission`, `Nebius GPU FinOps`, and `/connect` (drop a sample screenshot; Nemotron 3.5 Super VL drafts the schema and policy), flash the clean architecture diagram, and invite judges to test all 6 live streams immediately with zero login.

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
