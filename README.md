# RowZero 3.0
**Operational Decision & Tabular Intelligence Platform — Powered by Nebius AI Cloud (NVIDIA GPUs), NVIDIA Structured Data Models (`Kumo-Labs TLP` & `KumoTabular`), and Nebius Token Factory (`NVIDIA Nemotron`).**

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Nebius AI Cloud](https://img.shields.io/badge/Compute-Nebius_AI_Cloud_NVIDIA_GPU-38BDF8)](https://nebius.com/)
[![Nebius Token Factory](https://img.shields.io/badge/Inference-Nebius_Token_Factory_Direct-76B900)](https://nebius.com/)

## Why RowZero exists
High-stakes operational data lives in relational tables and live event streams (checkout transactions, cold-chain shipments, hospital discharges, SaaS usage telemetry, GPU cluster queues, CNC sensor batches). New rules and incident exceptions arrive in plain English (Slack alerts, customs bulletins, clinical notes).

- **Classical tabular ML (XGBoost)** needs labelled history. In our benchmark, XGBoost fitted on 4 labelled rows scores a mean Macro-F1 of 0.080 over six templates, and 0.693 at 32 rows.
- **CSV-in-prompt LLMs** are a design concern, not a measured one: the benchmark's LLM lane needs a Nebius Token Factory key and has not been run.
- **Score-only dashboards** show a risk percentage without saying which lever changes the outcome at the lowest cost. RowZero prices each lever change (`Delta-EV`).

RowZero lets you connect a table or a stream, tag 2 to 32 anchor rows, write the operating rules in plain English, and get predictions, priced what-if changes, one-click correction of a wrong prediction (override and teach), and DuckDB SQL-verified forensics. Predictions run today on two CPU engines (`cpu-dev-fallback`, `kumo-tabular-small-cpu`). The Nebius GPU tier has not been run. Forensics needs a Token Factory key. Measured results, and where they do not favour RowZero, are in [Measured results](#measured-results).

---

## Architecture Overview

```text
Incoming CSV/Parquet / Webhook Stream + Plain-English Operational Policy
                                   │
                                   ▼
         ┌───────────────────────────────────────────────────┐
         │      FastAPI Control Plane & Schema Profiler      │
         │    (PII Redaction, Rate Limiter, SSE Streamer)    │
         └──────────────────┬───────────────────┬────────────┘
                            │                   │
       Batched HTTP/JSON    │                   │  Direct OpenAI SDK (No Routers)
                            ▼                   ▼
┌─────────────────────────────────────┐ ┌──────────────────────────────────────┐
│   Nebius AI Cloud (NVIDIA GPU VM)   │ │     Nebius Token Factory (Direct)    │
│ • NVIDIA Kumo-Labs TLP (<=10 class) │ │ • Nemotron 3.5 Super VL: Forensics   │
│ • NVIDIA KumoTabular (P10/P50/P90)  │ │   + vision (evidence, /connect)      │
│ • 64-Action Delta-EV Counterfactual │ │ • Read-Only DuckDB SQL Verification  │
│ • Median-IQR/Entropy OOD Sentinel   │ │   (Every metric has a query_hash)    │
│ • Spot SIGTERM -> Nebius S3 Sync    │ └──────────────────────────────────────┘
└─────────────────────────────────────┘
```

---

## Quickstart

### 1. Configure environment
```bash
cp .env.example .env
# Optional: set NEBIUS_API_KEY (Nebius Token Factory). It is a placeholder in .env.example.
```

### 2. Verify Phase 0 and check the deterministic industry datasets
Needs [`uv`](https://docs.astral.sh/uv/) (it provides Python 3.12) and Podman or Docker; the Makefile detects which.
```bash
make verify-phase0
make seed-check
```

### 3. Launch the full stack locally
```bash
make dev
```
- **Web command center:** `http://localhost:3000`
- **API and health:** `http://localhost:8000/api/v1/health`
- The first `make dev` builds three images, and the worker downloads the NVIDIA KumoTabular weights from Hugging Face, so it needs internet access. No Hugging Face account or token is needed.
- `make dev` needs these host ports free: 3000 (web), 8000 (API), 8090 (GPU worker), 5433 (Postgres), 6379 (Redis), 9000 and 9001 (S3 store and its console).
- For native development: `make infra-up`, `make infra-check`, then `make api`, `make worker`, `make web`.

**What works with no key.** All four screens open with no login. The stream plays and scores rows, the what-if levers are priced, approve works, override and teach adds an anchor, the Arena runs its XGBoost and RowZero lanes, the FinOps drill runs, and a CSV upload on Connect creates a workspace. Each of these is covered by the Playwright suite (`make test-e2e`), which runs with no key.

**What shows "Token Factory is not connected" until `NEBIUS_API_KEY` is set.** Forensics (the tab's `Run forensics` is disabled), the CSV-in-prompt LLM lane in the Arena (it reads `Skipped`), and image upload on Connect. No part of these has been run against a live key.

### 4. Deploy the GPU worker on Nebius AI Cloud
```bash
make gpu-up
```
This starts `docker-compose.nebius-gpu.yml`. It has not been run on a Nebius GPU, so the `kumo-tlp+kumo-tabular-large-cuda` tier has no results.

---

## Tests and benchmarks
| Command | What it does |
|---|---|
| `make test-api` | API tests (`apps/api/tests`), one SQLite file per test |
| `make test-gpu` | GPU worker tests on the `cpu-dev-fallback` engine |
| `make test-gpu-kumo` | The same worker tests on the real KumoTabular small model (`kumo-tabular-small-cpu`) |
| `make test-scripts` | Tests for `scripts/` (the `.env` parser, Phase 0 audit helpers, benchmark script) |
| `make lint-py` | `ruff check`, `ruff format --check` and the import-linter contract |
| `cd apps/web && npm run typecheck` | `tsc --noEmit` |
| `cd apps/web && npm run lint` | ESLint, no warnings allowed |
| `cd apps/web && npm test` | Node tests for `apps/web/src/lib` |
| `make test-e2e` | Playwright against the real API and worker, nothing mocked: 50 tests. With no key, 49 pass and 1 (the live forensic brief) is skipped |
| `make bench` | Regenerates the seed data, then runs `scripts/run_reproducible_benchmarks.py` on `cpu-dev-fallback` and writes `docs/BENCHMARK_RESULTS.md` |
| `make bench-kumo` | The same on `kumo-tabular-small-cpu`, with the worker as a child process |

Details are in [`docs/04-TESTING-EVALS-AND-SUBMISSION.md`](./docs/04-TESTING-EVALS-AND-SUBMISSION.md).

---

## Demo profile and a public link

To show RowZero to someone on another device, fill a demo profile and share one link.

1. `make infra-up`
2. Start the API (`make api`) and the worker (`make worker-kumo`).
3. Build the web app and start it. In `apps/web`, run `NEXT_PUBLIC_API_BASE_URL=/api/v1 API_PROXY_TARGET=http://localhost:8000 npm run build`, then `API_PROXY_TARGET=http://localhost:8000 npm run start`. The web server now serves the API under its own address, so one public link is enough.
4. `make demo-seed`. It drives the real API: it streams rows, approves some actions and stores Arena runs at 4, 8, 16 and 32 anchors for every workspace. A second run only tops up. It takes a few minutes, mostly the Arena runs. `SEED_ARGS` passes options, for example `make demo-seed SEED_ARGS="--rows 60 --skip-arena"`.
5. `ngrok http 3000`

Use ngrok, not a Cloudflare quick tunnel. Through `cloudflared tunnel --url` no stream event arrived in 12 seconds. Through ngrok the events arrived one a second, the same as locally.

Behind the one address every visitor shares the API's rate limits. Anyone with the link can use the demo, so stop the tunnel when you are finished.

---

## Measured results
Source: [`docs/BENCHMARK_RESULTS.md`](./docs/BENCHMARK_RESULTS.md), generated by `make bench` and `make bench-kumo` on one Apple Silicon Mac on 2026-12-21. Six seeded synthetic templates, 150 holdout rows each, the last 35% in the zero-day regime. Values are Macro-F1 averaged over the six templates (the "mean over 6 templates" rows of Table 1).

| Anchors (N) | XGBoost, N labels | RowZero anchors + policy, N labels, `cpu-dev-fallback` | RowZero anchors + policy, N labels, `kumo-tabular-small-cpu` | RowZero + 4 overrides, N+4 labels, `cpu-dev-fallback` | RowZero + 4 overrides, N+4 labels, `kumo-tabular-small-cpu` |
|---|---|---|---|---|---|
| 4 | 0.080 | 0.544 | 0.543 | 0.316 | 0.631 |
| 8 | 0.352 | 0.263 | 0.603 | 0.426 | 0.645 |
| 16 | 0.516 | 0.563 | 0.611 | 0.638 | 0.714 |
| 32 | 0.693 | 0.691 | 0.775 | 0.727 | 0.817 |

The fair comparison with XGBoost is the "anchors + policy" columns: the same N labelled rows. The "+ 4 overrides" columns use N+4 labelled rows, because the four overrides are corrections picked from that model's own errors, so XGBoost is given fewer labels there.

| Tier | Worst-template P95, single-row score (end to end) |
|---|---|
| `cpu-dev-fallback` (worker in process) | 4.3 ms |
| `kumo-tabular-small-cpu` (worker over loopback HTTP) | 167.1 ms |

**Limits, as the results file states them.**
- At equal labels (anchors + policy), `cpu-dev-fallback` is below XGBoost at N = 8 (0.263 against 0.352) and level at N = 32 (0.691 against 0.693); `kumo-tabular-small-cpu` is above it at every budget in the means. Cell by cell at equal labels, `kumo-tabular-small-cpu` is ahead of XGBoost in 22 of 24 and behind in 2; `cpu-dev-fallback` is ahead in 11 and behind in 13. With the four overrides (N+4 labels), `kumo-tabular-small-cpu` is ahead of XGBoost in 23 of 24 template-and-budget cells and tied in 1; `cpu-dev-fallback` is ahead in 18, tied in 2 and behind in 4. Per-template cells are in the results file.
- XGBoost is cheaper to run. For 10,000 score-only decisions the file measures 40.1 CPU-seconds for `kumo-tabular-small-cpu` (a what-if sweep of the risky rows raises that to 639.5) and 0.4 for `cpu-dev-fallback`. XGBoost's own figure, the same model timed in each of the two runs, came out at 0.06 and 0.53 CPU-seconds, so treat it as tens of microseconds a row and no finer. The file has no single-row latency for XGBoost.
- Calibration error (ECE) is higher for RowZero than for XGBoost at every budget on both tiers.
- The drift (OOD) score does not separate zero-day rows from normal ones. On `kumo-tabular-small-cpu` it flagged 35 of 1272 zero-day rows and 79 of 2328 stationary rows (37 and 92 on `cpu-dev-fallback`). The drift ring in the UI has never been seen firing (decision log O-16).
- Net dollars saved and Macro-F1 disagree about which of XGBoost and RowZero (with 4 overrides) is better in 7 of 24 cells on each tier, because a false alarm costs only the cheapest lever action (O-18).
- Not run: the CSV-in-prompt LLM lane and the forensic brief latency (no Token Factory key), and the CUDA tier `kumo-tlp+kumo-tabular-large-cuda` (needs the Nebius GPU).
- Neither engine reads the policy text. It reaches them as 0/1 columns pulled out by a text parser, so the "policy" effect here is the effect of those columns.

---

## 6 built-in industry workspaces
1. **Fintech and e-commerce checkout shield:** zero-day gift-card triangulation and account takeover, with enterprise-tier exceptions.
2. **Global supply chain and cold-chain tariff rescue:** customs bulletin holds (`HS-3002*`) and spoilage prevention across entry hubs.
3. **Healthcare care-transition and 30-day readmission triage:** post-discharge vitals and nurse transit and dosing notes.
4. **B2B SaaS revenue and silent-churn interceptor:** seasonal seat dips against API friction and competitor migration.
5. **Cloud and AI GPU cluster FinOps:** interruptible AI training and eval jobs on Nebius preemptible Spot GPUs.
6. **Semiconductor and precision CNC yield guard:** alloy-lot vibration anomalies and feed-rate scrap.

---

## Engineering Documentation
- [`AGENTS.md`](./AGENTS.md) — Coding agent operating manual & compliance rules
- [`docs/01-PRD.md`](./docs/01-PRD.md) — Full Product Requirements, 6 Industry Schemas & User Stories
- [`docs/02-TECHNICAL-SPEC.md`](./docs/02-TECHNICAL-SPEC.md) — GPU Adapters, `Delta-EV` Math, DDL & API Contracts
- [`docs/03-DESIGN-SYSTEM-AND-FRONTEND.md`](./docs/03-DESIGN-SYSTEM-AND-FRONTEND.md) — Obsidian Precision UI System & Workflows
- [`docs/04-TESTING-EVALS-AND-SUBMISSION.md`](./docs/04-TESTING-EVALS-AND-SUBMISSION.md) — Test Suites, Scarce-Label Benchmarks & Devpost Checklist
- [`docs/05-ARCHITECTURE-DECISIONS-ADR.md`](./docs/05-ARCHITECTURE-DECISIONS-ADR.md) — Architecture Decision Records
- [`docs/06-IMPLEMENTATION-TASK-CHECKLIST.md`](./docs/06-IMPLEMENTATION-TASK-CHECKLIST.md) — Phase 0–5 Build Checklist
- [`docs/07-DECISION-LOG.md`](./docs/07-DECISION-LOG.md) — Decisions, resolved model IDs, phase gates
- [`docs/FEATURE_MAP.md`](./docs/FEATURE_MAP.md) — User-facing features and their status

## License
Licensed under the **Apache License, Version 2.0** — see [`LICENSE`](./LICENSE).
