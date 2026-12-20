# RowZero 3.0
**Operational Decision & Tabular Intelligence Platform — Powered by Nebius AI Cloud (NVIDIA GPUs), NVIDIA Structured Data Models (`Kumo-Labs TLP` & `KumoTabular`), and Nebius Token Factory (`NVIDIA Nemotron`).**

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Nebius AI Cloud](https://img.shields.io/badge/Compute-Nebius_AI_Cloud_NVIDIA_GPU-38BDF8)](https://nebius.com/)
[![Nebius Token Factory](https://img.shields.io/badge/Inference-Nebius_Token_Factory_Direct-76B900)](https://nebius.com/)

## Why RowZero Exists
High-stakes operational data lives in relational tables and live event streams (checkout transactions, cold-chain shipments, hospital discharges, SaaS usage telemetry, GPU cluster queues, CNC sensor batches), while emerging rules and incident exceptions arrive in plain English (Slack alerts, customs bulletins, clinical notes).

- **Classical Tabular ML (XGBoost / LightGBM)** typically needs thousands of labeled historical rows and struggles during zero-day shifts when a team only has 4 confirmed examples plus a written exception memo.
- **Text-Serialized CSV-in-Prompt LLMs** burn large token budgets, add multi-second latency, lose numeric probability calibration, and frequently miscount cohort aggregates.
- **Score-Only Dashboards** output a risk percentage without telling operators *which controllable lever* flips the outcome at the lowest dollar cost.

**RowZero closes the loop:** connect any table or stream, tag **2 to 32 anchor rows**, write **plain-English operational rules**, and run native GPU tabular-language predictions, constrained **Expected-Value (`Delta-EV`) counterfactual optimization**, **1-click active learning**, and **DuckDB SQL-verified deep forensics**.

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
       Batched Tensor RPC   │                   │  Direct OpenAI SDK (No Routers)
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

## 6 Built-In Horizontal Industry Workspaces
1. **Fintech & E-Commerce Checkout Shield** — Zero-day gift-card triangulation & ATO interception with enterprise tier exceptions.
2. **Global Supply Chain & Cold-Chain Tariff Rescue** — Customs bulletin holds (`HS-3002*`) & spoilage prevention across entry hubs.
3. **Healthcare Care-Transition & 30-Day Readmission Triage** — Post-discharge clinical vitals + nurse transit/dosing note synthesis.
4. **B2B SaaS Revenue & Silent-Churn Interceptor** — Separating seasonal seat dips from API-friction and competitor migration flight.
5. **Cloud & AI GPU Cluster FinOps Autopilot** — Optimizing interruptible AI training/eval jobs across Nebius Preemptible Spot GPUs.
6. **Semiconductor & Precision CNC Yield Guard** — Alloy-lot harmonic vibration anomalies & feed-rate scrap prevention.

---

## Quickstart

### 1. Configure Environment
```bash
cp .env.example .env
# Add your NEBIUS_API_KEY from the Nebius Builder Program
```

### 2. Verify Phase 0 & Check the Deterministic Industry Datasets
Needs [`uv`](https://docs.astral.sh/uv/) (it provides Python 3.12) and Podman or Docker; the Makefile detects which.
```bash
make verify-phase0
make seed-check
```

### 3. Launch Full Stack Locally
```bash
make dev
```
- **Web Command Center:** `http://localhost:3000`
- **API & Health Telemetry:** `http://localhost:8000/api/v1/health`
- Postgres is published on host port `5433`. For native development: `make infra-up`, `make infra-check`, then `make api`, `make worker`, `make web`.

### 4. Deploy GPU Worker on Nebius AI Cloud
```bash
make gpu-up
```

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
