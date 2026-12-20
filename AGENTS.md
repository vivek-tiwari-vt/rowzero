# AGENTS.md — Master Engineering Instructions for RowZero 3.0

## 1. Mission & Hackathon Objective
You are building **RowZero**, a horizontal **Operational Decision & Tabular Intelligence Platform** engineered for the **Nebius AI Builder Hackathon** (submission deadline: **March 11, 2027 @ 12:00 PM PST**), targeting:
- **Grand Prize ($20,000 Cash)**
- **Best Use of NVIDIA ($5,000 Cash)**

RowZero allows any organization to upload a CSV/Parquet dataset or post a live JSON stream (external Postgres URIs are off in public mode, ADR-011), tag **2 to 32 anchor example rows**, write **plain-English operational rules and exceptions**, and immediately execute:
1. **In-Context GPU Tabular-Language Inference on Nebius AI Cloud (NVIDIA GPUs):** Combines `NVIDIA Kumo-Labs TLP` (`sdm.models.KumoLabsTLP`; multi-class classification up to 10 classes natively fusing tabular structure + natural-language descriptions) and `NVIDIA KumoTabular` (continuous P10/P50/P90 quantile regression) alongside an Out-of-Distribution (OOD) Drift Sentinel.
2. **Constrained Expected-Value (`Delta-EV`) Batched GPU Counterfactuals:** Evaluates up to 64 valid perturbations across controllable action columns in a single batched GPU pass to recommend or auto-execute the highest-net-ROI rescue intervention.
3. **Code-Verified Deep Forensics on Nebius Token Factory:** Calls `NVIDIA Nemotron` models (`nvidia/Nemotron-3.5-Super-VL` first, for reasoning and vision) **directly** on the Nebius Token Factory API (`openai` SDK) paired with a read-only **DuckDB SQL & AST-checked Python sandbox** so every cohort count, ratio, and dollar exposure statistic is backed by executable code and a verifiable `query_hash`.
4. **Live Active-Learning Context Updates & 3-Way Benchmark Arena:** Lets operators confirm or override edge cases in one click (updating active GPU context immediately without offline retraining) and benchmarks RowZero live against **(A) Cold-Start XGBoost** and **(B) Naive Text-Serialized CSV-in-Prompt LLM**.

---

## 2. Mandatory Reading Order Before Writing Application Code
Read these documents in order and treat them as the source of truth:
1. `docs/01-PRD.md` — Product scope, 6 horizontal industry templates, user stories, and Given/When/Then acceptance criteria.
2. `docs/02-TECHNICAL-SPEC.md` — Topology, GPU adapter interfaces, `Delta-EV` math, direct Nebius Token Factory integration, DuckDB forensic guardrail, PostgreSQL DDL, and REST/SSE contracts.
3. `docs/03-DESIGN-SYSTEM-AND-FRONTEND.md` — Precision Operational Command UI tokens, 4-Zone Command Center layout, `/arena`, `/connect`, `/finops`, and keyboard shortcuts.
4. `docs/04-TESTING-EVALS-AND-SUBMISSION.md` — Unit, GPU, Playwright E2E tests, reproducible scarce-label benchmark harness, deployment runbook, and Devpost checklist.
5. `docs/05-ARCHITECTURE-DECISIONS-ADR.md` — Architectural rationale so you do not swap core libraries or violate constraints.
6. `docs/06-IMPLEMENTATION-TASK-CHECKLIST.md` — Granular phase-by-phase task list. **Update checkboxes (`[ ]` -> `[x]`) in this file after completing and testing each task.**
7. `docs/07-DECISION-LOG.md` — Owner decisions, resolved tooling and model IDs, phase gates, runtime discoveries. Where it and docs 01–04 differ, ADR-007+ and the decision log win.

---

## 3. Non-Negotiable Compliance Guardrails (Disqualification Prevention)
1. **Root `LICENSE` File:** Never delete or move `/LICENSE` (Apache-2.0). Devpost requires an OSI-approved license at the root of the repository.
2. **Direct Nebius Token Factory API Calls Only:** Hosted LLM calls MUST invoke `NEBIUS_BASE_URL` (`https://api.tokenfactory.nebius.com/v1`) directly via the official `openai` SDK. Never route hosted inference through OpenRouter, Together, Fireworks, or third-party proxy gateways. Enforce this check at startup.
3. **Core GPU Compute on Nebius AI Cloud:** `services/gpu_worker` must run cleanly inside `Dockerfile.cuda` on Nebius AI Cloud NVIDIA GPUs (Preemptible Spot GPU VMs or Serverless AI Endpoints) with `SIGTERM` checkpoint persistence to S3-compatible Nebius Object Storage.
4. **Zero-Login Judge Experience:** `/` must open directly into a live, playable workspace with all 6 pre-seeded industry streams ready in 1 click—no login wall, no forced API-key modal—while applying Redis/in-memory IP token-bucket rate limiting to protect hackathon credits.
5. **Dynamic Upstream Verification (Phase 0):**
   - Run `make verify-phase0` first. All Python runs through the Makefile (`uv run --python 3.12`, never system `python3`); containers run under Podman or Docker, auto-detected.
   - Query `GET ${NEBIUS_BASE_URL}/models?verbose=true` dynamically to resolve exact live NVIDIA Nemotron model slugs rather than assuming static string IDs.
   - Inspect exact package/class signatures of `NVIDIA/structured-data-models` (`import sdm`: `KumoLabsTLP` & `KumoTabular`) and isolate all framework-specific tensor calls inside `services/gpu_worker/adapters/tabular_foundation.py`. It reports one of three engines (ADR-008): `kumo-tlp+kumo-tabular-large-cuda` (required when `GPU_EXECUTION_BACKEND=cuda`), `kumo-tabular-small-cpu`, or `cpu-dev-fallback` (unit tests / CI only).
6. **Zero Fake / Hardcoded UI Responses:** Do not build static mock screens. Every row score, counterfactual delta, active-learning metric lift, DuckDB forensic query pill, and 3-Way Arena chart must come from real backend execution.

---

## 4. Target Monorepo Layout
```text
rowzero/
├── LICENSE
├── README.md
├── AGENTS.md
├── CLAUDE.md
├── .cursorrules
├── START_HERE_PROMPTS.md
├── .env.example
├── Makefile
├── ruff.toml
├── docker-compose.yml
├── docker-compose.nebius-gpu.yml
├── docs/
│   ├── 01-PRD.md
│   ├── 02-TECHNICAL-SPEC.md
│   ├── 03-DESIGN-SYSTEM-AND-FRONTEND.md
│   ├── 04-TESTING-EVALS-AND-SUBMISSION.md
│   ├── 05-ARCHITECTURE-DECISIONS-ADR.md
│   ├── 06-IMPLEMENTATION-TASK-CHECKLIST.md
│   ├── 07-DECISION-LOG.md
│   └── FEATURE_MAP.md
├── scripts/
│   ├── verify_phase0.py
│   ├── smoke_kumo_tabular_cpu.py
│   └── run_reproducible_benchmarks.py
├── datasets/
│   └── templates/
│       ├── generate_all.py
│       └── generated/
├── services/
│   └── gpu_worker/
│       ├── Dockerfile.cuda
│       ├── Dockerfile.cpu
│       ├── requirements.txt
│       ├── requirements-models.txt
│       ├── server.py
│       ├── adapters/
│       │   ├── tabular_foundation.py
│       │   └── ood_sentinel.py
│       └── tests/
├── apps/
│   ├── api/
│   │   ├── pyproject.toml
│   │   ├── Dockerfile
│   │   ├── app/
│   │   │   ├── main.py
│   │   │   ├── config.py
│   │   │   ├── db.py
│   │   │   ├── models/
│   │   │   ├── schemas/
│   │   │   └── services/
│   │   └── tests/
│   └── web/
│       ├── package.json
│       ├── Dockerfile
│       ├── playwright.config.ts
│       ├── src/
│       │   ├── app/
│       │   ├── components/
│       │   ├── hooks/
│       │   └── lib/
│       └── e2e/
```
