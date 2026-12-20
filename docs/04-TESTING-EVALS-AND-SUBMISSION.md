# Testing, Evaluation Harness, Deployment & Submission Guide: RowZero 3.0

---

## 1. Automated Verification & Test Suites

### 1.1 Backend Unit & Compliance Tests (`apps/api/tests/`)
Run with `pytest apps/api/tests -v`:
1. `test_compliance_nebius_direct.py`:
   - Verifies root `/LICENSE` exists, is non-empty, and contains `Apache License`.
   - Verifies `validate_nebius_base_url()` accepts official Nebius Token Factory hosts and raises `ValueError` on `openrouter.ai`, `together.xyz`, `fireworks.ai`, or arbitrary third-party routers.
2. `test_profiler_and_pii.py`:
   - Tests CSV/Parquet ingestion across all 6 industry schemas, asserting email/phone/card columns auto-flag `pii_masked=True` and redacted payloads never leak raw PII strings.
3. `test_counterfactual_delta_ev.py`:
   - Verifies exact `Delta-EV` math, verifies declarative constraint pruning (e.g., never recommending `preemptible_spot` when `deadline_slack_hrs < 2.0` or `prod_realtime_inference`), and verifies tie-breaking by lowest direct cost.
4. `test_forensics_duckdb_sandbox.py`:
   - Verifies read-only DuckDB blocks `DROP`, `INSERT`, `COPY`, `ATTACH`, and external file reads.
   - Verifies the post-generation numeric verification gate rejects ungrounded metric objects lacking a valid session `query_hash`.
5. `test_active_learning_loop.py`:
   - Posts an operator override on a zero-day shift row and asserts `anchor_rows` count increments and validation holdout Macro-F1 improves or stays monotonic on the target slice.

### 1.2 GPU Worker & Checkpoint Tests (`services/gpu_worker/tests/`)
Run with `pytest services/gpu_worker/tests -v`:
1. `test_tabular_adapter_contracts.py`:
   - Tests 2-class, 5-class, and 10-class payloads; asserts probabilities sum to `1.0 ± 1e-4`; asserts >10 classes raises structured validation error; asserts quantile monotonicity (`p10 <= p50 <= p90`).
2. `test_ood_sentinel.py`:
   - Verifies normal in-distribution rows score `< 0.55` while extreme 10-sigma corrupted rows score `>= 0.78`.
3. `test_sigterm_checkpoint_sync.py`:
   - Writes active context bundle to S3/MinIO mock, simulates worker restart, and verifies complete state restoration within 5 seconds.

### 1.3 End-to-End Browser Suite (`apps/web/e2e/` via Playwright)
Run with `npx playwright test`:
1. `command-center.spec.ts`: Loads `/` without login -> switches between `fintech_checkout`, `supply_chain_tariff`, and `nebius_gpu_finops` -> triggers `Inject Zero-Day Shift Burst` -> clicks flagged row -> verifies Counterfactual `Delta-EV` card -> clicks `Approve & Execute Rescue`.
2. `what-if-and-active-learning.spec.ts`: Adjusts a What-If lever dropdown in Right Inspector -> asserts live risk delta updates -> submits an `Override Label & Teach GPU` -> asserts anchor count badge increments.
3. `forensics-sql-pill.spec.ts`: Triggers `Run Token Factory Cohort Forensics` -> clicks `[Verified SQL]` provenance pill -> asserts SQL query drawer shows `SELECT` query and execution time.
4. `benchmark-arena.spec.ts`: Opens `/arena` -> runs 3-Way Live Benchmark -> verifies all 3 lanes (`Cold-Start XGBoost`, `CSV-in-Prompt LLM`, `RowZero Hybrid GPU`) render completed metrics and charts.
5. `connect-custom-csv.spec.ts`: Uploads a custom CSV in `/connect`, tags 4 anchors + plain-English policy, launches workspace, and scores live rows.

---

## 2. Reproducible Empirical Benchmark Script (`scripts/run_reproducible_benchmarks.py`)
Past top Nebius hackathon winners distinguished themselves by reporting honest, reproducible experimental findings and actual dollar bills.

Implement `scripts/run_reproducible_benchmarks.py` so `make bench` runs across all 6 industry datasets under scarce-label budgets $N \in \{4, 8, 16, 32\}$ (each evaluated on 150 held-out test rows containing a 35% zero-day policy-exception regime) and outputs `docs/BENCHMARK_RESULTS.md` containing:
- **Table 1:** Macro-F1 & Expected Calibration Error (ECE) across $N \in \{4, 8, 16, 32\}$ for `Cold-Start XGBoost`, `Naive CSV-in-Prompt LLM`, `RowZero (Anchors Only)`, and `RowZero (Anchors + Plain-English Policy + 4 Active Overrides)`.
- **Table 2:** P50 / P95 Latency (ms) for single-row score, 32-candidate batched GPU counterfactual sweep, and DuckDB-verified Token Factory forensic brief.
- **Table 3:** Measured Nebius AI Cloud GPU-seconds + Nebius Token Factory token spend per 10,000 operational decisions (comparing Preemptible Spot GPU pricing vs. On-Demand vs. CSV-Prompt LLM cost).
- **Key Empirical Findings Section:** Automatically summarizes notable nuances (for instance, at what anchor count $N$ classical XGBoost begins catching up on stationary numeric features vs. where plain-English exceptions still keep tabular-language inference ahead).

---

## 3. 3-Minute Demo Video Shot-by-Shot Script (Devpost Criterion 2)
*Rule reminder: Video must be public on YouTube, <= 3:00 minutes, and audio voiceover MUST explicitly explain how Nebius AI Cloud and Nebius Token Factory are used.*

- **0:00 – 0:22 (The Operational Crisis Hook):** Start live inside RowZero's `Command Center` on `Fintech Checkout` (or `Cold-Chain Supply Chain`). Inject a Zero-Day Gift-Card Triangulation attack burst where enterprise corporate buyers are mixed in. Point out why XGBoost (only 6 examples) and raw LLM CSV-prompting both stumble.
- **0:22 – 1:15 (Nebius AI Cloud NVIDIA GPU + Counterfactual Rescue):** Highlight the live hardware strip: *"Every incoming row hits our NVIDIA GPU worker on Nebius AI Cloud running NVIDIA's Kumo-Labs Tabular Language Predictor and KumoTabular in a single forward pass—combining 6 anchor rows with our plain-English enterprise exception."* Click a flagged $240 order, show the **64-action batched GPU counterfactual card** recommending `biometric_3ds` with positive `Net Delta-EV`, tweak a What-If slider live in `<100ms`, and press `Enter` to execute.
- **1:15 – 1:55 (1-Click Active Learning + Direct Nebius Token Factory SQL Forensics):** Override one tricky edge-case row (`O`) to watch holdout F1 jump live without retraining. Then click `Forensics` (`F`): *"For high-exposure incidents, RowZero calls NVIDIA Nemotron directly on the Nebius Token Factory API, executing read-only DuckDB SQL queries so every dollar exposure number is mathematically verified."* Click a Verified SQL Pill on screen.
- **1:55 – 2:35 (3-Way Live Benchmark Arena & Spot-GPU Preemption Drill):** Switch to `/arena` showing RowZero beating Cold-Start XGBoost and CSV-Prompt LLM on accuracy, latency, and cost, then click `Simulate Spot VM Preemption` in `/finops` showing 1.4-second S3 checkpoint recovery on Nebius Preemptible GPUs.
- **2:35 – 2:55 (Horizontal Product Breadth & Call to Action):** Flip rapidly through `Hospital Readmission`, `Nebius GPU FinOps`, and `Connect Custom CSV`, flash the clean architecture diagram, and invite judges to test all 6 live streams immediately with zero login.

---

## 4. Primary Technical References for Phase 0 Verification
1. **Nebius AI Builder Hackathon Rules & Judging Criteria:** `https://nebiusaibuilderhackathon.devpost.com/`
2. **Nebius AI Cloud Documentation (GPU VMs, Preemptible Spot VMs, Serverless AI Endpoints, Object Storage):** `https://docs.nebius.com/`
3. **Nebius Spot & Serverless Engineering Benchmarks:** `https://nebius.com/blog/posts/live-pricing-is-all-you-need` and `https://nebius.com/blog/posts/serverless-ai-builders-challenge-winners`
4. **Nebius Token Factory API (Direct OpenAI-Compatible Endpoint & Live Model Catalog):** Verify via `GET https://api.tokenfactory.nebius.com/v1/models` using `NEBIUS_API_KEY`.
5. **NVIDIA Structured Data Models (`Kumo-Labs TLP` & `KumoTabular`):** Official `NVIDIA/structured-data-models` GitHub repository and `nvidia` Hugging Face organization (verify Python 3.11+, PyTorch 2.7+, 10-class TLP limit, and OpenMDW-1.1 / Apache-2.0 licensing).
6. **DuckDB Security & Read-Only Sandboxing:** `https://duckdb.org/docs/configuration/overview`
