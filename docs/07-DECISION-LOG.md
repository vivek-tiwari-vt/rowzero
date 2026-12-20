# Decision Log: RowZero 3.0

Living engineering ledger. Newest entries go at the bottom of each section. All timestamps are UTC.

Status labels used below:
- **Verified** — checked against a primary source on the date given.
- **User-supplied** — stated by the project owner; not yet reproduced. Confirm in the phase named.
- **Open** — undecided or unknown.

---

## 1. Decisions (questionnaire of 2026-12-20, answered 2026-12-20T19:23Z)

| # | Question | Decision | Rationale |
|---|----------|----------|-----------|
| 1 | Is `NEBIUS_API_KEY` available now? | **Open — the answer was left as an unedited template.** Observed at 19:23Z: `.env` still holds the placeholder. Working assumption until told otherwise: key absent; build with graceful key-absent degradation in `/health` and deterministic local tests; live probe runs the moment a real key is pasted into `.env`. | Builder Program approval takes up to 2 business days. Nothing in Phases 1–2 needs the key. |
| 1a | How to discover models? | `GET ${NEBIUS_BASE_URL}/models?verbose=true`, falling back to `/models`. Match slugs case-insensitively and treat `.`, `_` and `-` as equivalent. | `verbose=true` returns modality and pricing. Live slugs mix punctuation. |
| 2 | Local first, GPU later? | Yes. macOS with `GPU_EXECUTION_BACKEND=auto` on CPython 3.12.11 via `uv`. One short Nebius CUDA session at the end of Phase 2, one in Phase 5 for benchmarks and the video. | GPU credits are scarce ($25); the Mac cannot run TLP. |
| 3 | Hosted demo through 9 April 2027 vs credits | **Dual-tier failover.** Primary: remote Nebius preemptible GPU worker (`KumoLabsTLP` + `KumoTabular` large). Secondary: always-on co-located `KumoTabular(size="small")` worker. `apps/api` fails over after a 3-second health/timeout. The active engine is always shown in `/health` and the top hardware badge. Ask for extra credits on the Nebius Discord. | The judge URL must stay up 24/7 even when Spot capacity pauses. See ADR-009. |
| 4 | Local dev loop | Podman, not Docker Desktop. Postgres on host port **5433**. API and GPU worker native via `uv` on Python 3.12; web native via npm/pnpm. Makefile auto-detects `podman compose` / `podman-compose` / `docker compose` and uses `uv run`. Provide `make podman-tune` (runs `podman machine set --memory 2048`) to cap the Podman machine at 2048 MB; Postgres + Redis + MinIO need under 300 MB. | 8 GB M2; port 5432 belongs to another project. See ADR-010. |
| 5 | Best Use of NVIDIA | `nvidia/Nemotron-3.5-Super-VL` is the primary reasoning/forensics model **and** gets two vision jobs: (b1) `/connect` image-to-schema/anchors/policy with 3 pre-loaded sample screenshots; (b2) deterministic synthetic Visual Evidence artifacts attached to flagged rows and inspected during Forensics alongside DuckDB SQL: cold-chain thermal logger strip / customs manifest image, checkout Slack alert / receipt card, CNC spindle vibration spectrogram, generated with matplotlib/Pillow in `generate_all.py`. | The official rules award this prize to submissions that "meaningfully use NVIDIA Nemotron 3.5 Super VL". See ADR-007. |
| 6 | `sdm` weights and fallback | PyPI `structured-data-models` (`import sdm`) with `transformers`, `accelerate`, `sentence-transformers`. `KumoTabular.fit(..., num_estimators=8)` + `.predict(...)` caching for counterfactual sweeps. Smoke-test `KumoTabular(size="small", device="cpu")` in Phase 0; if fast and stable in 8 GB, expose it as `kumo-tabular-small-cpu`. Keep `cpu-dev-fallback` for unit/CI tests. Strict CUDA with pinned HF revisions and `HF_HUB_OFFLINE=1` after warm-up when `GPU_EXECUTION_BACKEND=cuda`. | See ADR-008. |
| 7 | Default workspace | `fintech_checkout` on `/`, dark theme, auto-streaming at 900 ms. Other five one click away. | Matches the video script's opening and has the richest seed. |
| 8 | Build order and `/connect` scope | `/` → `/arena` → `/finops` → `/connect`. Public mode accepts CSV/Parquet and image uploads only. External DB URIs are gated behind `ALLOW_EXTERNAL_DB_URI=false`. | SSRF on a zero-login demo. See ADR-011. |
| 9 | Seed generator vs PRD | The PRD wins. Upgrade `generate_all.py`: full PRD schemas and class counts, per-option constraints, ≥32 labelled anchors per template covering every class, stochastic noise, a marked zero-day segment, ≥200 stream rows, generated visual-evidence PNGs. | The starter streams are trivially separable. See ADR-012. |
| 10 | Root `LICENSE` | Replace with the verbatim 202-line canonical Apache-2.0 text, copyright line preserved. | The rules require GitHub to detect the licence in the About header; the scaffold's file is abridged (139 lines). |
| 11 | Git and Phase 0 fixes | Baseline commit on `main`, one commit per phase, no push until told. Fix the `.env` inline-comment parser in `verify_phase0.py`; base image → `pytorch/pytorch:2.7.0-cuda12.6-cudnn9-runtime`; add `apps/api/Dockerfile` and `apps/web/Dockerfile`. **Remote: open — the answer was left as an unedited template.** Observed at 19:23Z: no git remote configured. | — |

---

## 2. Deployment architecture

```text
Local macOS (M2, 8 GB)                      Nebius AI Cloud (judging, to 9 Apr 2027)
──────────────────────                      ─────────────────────────────────────────
Podman machine (cap 2048 MB)                Always-on CPU VM
  postgres:16   -> host 5433                  apps/api  (FastAPI)
  redis:7       -> host 6379                  gpu_worker secondary: KumoTabular small (CPU)
  minio         -> host 9000/9001             postgres, redis
Native, uv + Python 3.12.11                 Preemptible GPU VM (Spot)
  apps/api        :8000                       gpu_worker primary: KumoLabsTLP +
  gpu_worker      :8090  (auto)                 KumoTabular large, CUDA, SIGTERM -> S3
Native, Node 26                             Nebius Object Storage (S3): context checkpoints
  apps/web        :3000                     Token Factory (direct): Nemotron 3.5 Super VL
                                            Frontend: may be hosted elsewhere (rules allow)
```

Engine labels reported by `/health` and the hardware badge (never anything else):

| `engine_used` | Where | What runs |
|---|---|---|
| `kumo-tlp+kumo-tabular-large-cuda` | Nebius GPU VM | `KumoLabsTLP` for classification, `KumoTabular` large for quantiles |
| `kumo-tabular-small-cpu` | Mac (if the Phase 0 smoke test passes); Nebius CPU VM failover tier | `KumoTabular` small on CPU |
| `cpu-dev-fallback` | Unit tests, CI, or when `sdm` is not installed | Statistical similarity + policy predicates |

---

## 3. Resolved tooling and identifiers

| Item | Value | Status |
|---|---|---|
| Host | Apple M2 arm64, macOS 27.2.1, 8 GB RAM | Verified 2026-12-20 |
| Python | CPython 3.12.11 via `uv` 0.11.3 (system `python3` is 3.14.6 — do not use) | Verified 2026-12-20 |
| Node | 26.12.1; npm 11.20.0; pnpm 10.29.3 | Verified 2026-12-20 |
| Containers | Podman 6.2.0 + `podman-compose`; no Docker | Verified 2026-12-20 |
| Token Factory base URL | `https://api.tokenfactory.nebius.com/v1` | From `.env.example`; live check needs a key |
| Model listing | `GET /v1/models?verbose=true` | Verified in Token Factory docs 2026-12-20 |
| Reasoning + vision model | `nvidia/Nemotron-3.5-Super-VL` (text, image, video in; 1 M context; about $0.30 / $0.90 per M tokens) | Slug and price from third-party listings; confirm via `/models` |
| Other Nemotron slugs | e.g. `nvidia/Nemotron-3_5-Lightning`, Nemotron-3-Ultra | User-supplied; confirm via `/models` |
| NVIDIA package | `structured-data-models` 0.4.0 on PyPI, `import sdm`; Python ≥3.11, PyTorch ≥2.7 | Verified (NVIDIA README and install guide) 2026-12-20 |
| Tabular model | `sdm.models.KumoTabular(task=, size=, device=)`; sizes `small` 27 M / `medium` 61 M / `large` 214 M params; default `large`; regression emits 999 quantiles; forward/fit take `num_estimators`, `estimator_batch_size`, `recipe`, `generator` | Verified (NVIDIA docs) 2026-12-20 |
| Tabular-language model | `sdm.models.KumoLabsTLP(device=)`; 4.21 B params (KumoTabular + Nemotron 3 Nano 4B); ≤10 classes; kwargs `description`, `column_descriptions`, `class_descriptions`, `generator`; text columns act as per-query-row notes; `fit` then `predict` in batches | Verified (NVIDIA docs, HF) 2026-12-20 |
| Weights | `nvidia/Kumo-Tabular` rev `v1.0.1`; `nvidia/Kumo-Labs-Tabular-Language-Predictor` rev `v1`; public, no token | Verified 2026-12-20 |
| Weight licences | OpenMDW-1.1 (tabular checkpoints); NVIDIA Nemotron Open Model License (TLP's language model) | Verified 2026-12-20 |
| TLP extras | `transformers>=5.15,<5.16`, `accelerate>=0.30`, optional `kernels>=0.16.0,<0.17`; `sentence-transformers` for text columns | Verified (NVIDIA TLP guide) 2026-12-20 |
| Quantile mapping | `q100`→`p10`, `q500`→`p50`, `q900`→`p90` | User-supplied; confirm output naming in the Phase 0 smoke test |
| GPU base image | `pytorch/pytorch:2.7.0-cuda12.6-cudnn9-runtime` (amd64 only, 3.4 GB) | Verified on Docker Hub 2026-12-20. The scaffold's `cuda12.4` tag returned 404. |
| Wrong scaffold IDs | `nvidia/kumo-tlp-4b`, `nvidia/kumo-tabular-base` do not exist on Hugging Face | Verified 2026-12-20 |
| NVIDIA docs index | `https://docs.nvidia.com/sdgm/structured-data-models/llms.txt` | User-supplied pointer |

Hackathon facts checked against the official rules on 2026-12-20:
- Submission closes Thursday 11 March 2027, 12:00 PT. Judging runs to 9 April 2027.
- Four equally weighted criteria: Technological Implementation, Presentation & Documentation, Potential Impact, Quality of the Idea.
- Hosted inference must call Token Factory directly. Cloud compute for the core AI workload must be Nebius AI Cloud. Frontend hosting may be elsewhere.
- Public repo with an OSI licence at the root, detectable in the About section. Public YouTube video under 3 minutes with audio explaining the Nebius usage.
- Credits: $25 Token Factory + $25 AI Cloud via the Builder Program; more by request on Discord.

---

## 4. Token Factory guardrails for `Nemotron-3.5-Super-VL` (user-supplied; confirm in Phase 3)

1. Normalise `message.content` whether it arrives as a `str` or a `list` of content parts.
2. Strip `<think>...</think>` blocks before JSON parsing.
3. Pass `extra_body={"chat_template_kwargs": {"enable_thinking": False}}` on latency-sensitive structured vision and policy extraction calls.
4. Use `max_tokens >= 4096` when thinking is enabled on deep forensics.

---

## 5. Open items

| # | Item | Needed by |
|---|------|-----------|
| O-1 | `NEBIUS_API_KEY` status (question 1 unanswered). | Phase 3 live checks |
| O-2 | Public GitHub repo / remote URL (question 11 unanswered). | Phase 5 |
| O-3 | How plain-English policy text influences the two non-TLP tiers. `KumoTabular` does not read free text. Proposed: the same policy-predicate layer feeds both `kumo-tabular-small-cpu` and `cpu-dev-fallback`, and the badge marks the tier as degraded. | Start of Phase 2 |
| O-4 | `make podman-tune` restarts the Podman machine, which stops every container in it, including another project's. The helper will be provided but never run automatically. Whether 2048 MB is enough for those other containers is unknown. | Phase 0 |
| O-5 | Cost of an always-on Nebius CPU VM for ~4 weeks against $25 of credits. Not priced yet. | Phase 5 deploy |
| O-6 | Whether `sdm` installs and runs on macOS arm64 / Python 3.12, and whether it exposes a `bfloat16` option. | Phase 0 smoke test; Phase 2 GPU session |
| O-7 | Token Factory removes some serverless models on 21 December 2026; the affected list did not render. | First live `/models` probe |
| O-8 | Image limits (size, format, count) for vision input on Token Factory. | Phase 3 |
| O-9 | An untracked `analysis/forensic_audit.log` appears in the repo, written by a local hook outside this project. Left untracked; proposed `.gitignore` entry. | Phase 0 |
| O-10 | The default `docker-compose.yml` builds the 3.4 GB amd64 CUDA image for `gpu_worker`, which is impractical on Apple silicon. Proposed: add a multi-arch `Dockerfile.cpu` for the default compose and keep `Dockerfile.cuda` for `docker-compose.nebius-gpu.yml`. | Phase 0 |
| O-11 | **Unseen classes.** TLP outputs one probability per class *observed in the context rows*. An arena budget of 4 against fintech's 5 classes, the PRD's 2-anchor minimum, and anchor toggling can each leave a class unpredictable. Proposed: stratified anchor sampling (one per class first, when the budget allows); a class with no enabled anchor is returned with probability 0 and listed in an `unobserved_classes` field that the UI shows as a warning; all three arena lanes receive the same anchors. | Start of Phase 2 |
| O-12 | **Which model scores `P_safe` in the Delta-EV sweep.** Baseline and perturbed rows must be scored by the same classifier in the same batch or `ΔP_safe` is meaningless. Proposed: within a tier, one classifier does both — `KumoLabsTLP` (`fit` once per bundle, `predict` per batch) on the GPU tier, `KumoTabular` classification on the CPU tier. `KumoTabular` regression is used only for quantiles. | Start of Phase 2 |
| O-13 | **The `<100 ms` what-if target** is unmeasured for a 4.21 B-parameter model and for the CPU tier. It becomes a measured number at the Phase 2 gates, reported as measured, not assumed to pass. | Phase 2 gates |
| O-14 | **PII vs vision.** AC-1.1.2 requires redaction before any Token Factory call. Visual Evidence PNGs must be rendered from masked payloads. A screenshot uploaded in `/connect` cannot be redacted before the model sees it; the UI must say so before upload. | Phase 0 (generator), Phase 3, Phase 4 |
| O-15 | Python version inside `pytorch/pytorch:2.7.0-cuda12.6-cudnn9-runtime`. The spec says 3.12; `sdm` needs ≥3.11. Check during the GPU session. | Phase 2 GPU session |

---

## 6. Execution plan and phase gates

Commands assume the repo root. `UV = uv run --python 3.12`. A phase is closed only when its gate passes; checklist boxes in `docs/06` are ticked at that point and a commit is made.

### Phase 0 — bootstrap and upstream verification
Closes checklist Phase 0 lines 3–4. New lines to add to `docs/06` are marked (new).
1. Canonical `LICENSE` (new).
2. `Makefile`: compose auto-detect, `uv run --python 3.12`, `infra-up`, `podman-tune` (new). Postgres on 5433; `.env.example` gains localhost values, real model IDs, `ALLOW_EXTERNAL_DB_URI=false`.
3. `verify_phase0.py`: inline-comment parser, probe `sdm`, `/models?verbose=true` with fallback, key-absent INFO path.
4. `Dockerfile.cuda` base image; `requirements.txt` gains `structured-data-models` and TLP extras; `apps/api/Dockerfile`, `apps/web/Dockerfile`, `Dockerfile.cpu` (new, see O-10).
5. `generate_all.py` upgraded to the PRD (ADR-012) with a built-in `--check`.
6. `scripts/smoke_kumo_tabular_cpu.py` (new): load `KumoTabular(size="small", device="cpu")`, fit 32 anchors, predict 65 rows, print load time, latency, peak RSS and quantile key names.
7. Sync `docs/01`–`04`, `AGENTS.md` and `docs/06` with ADR-007 to ADR-012.

Gate:
```bash
uv run --python 3.12 scripts/verify_phase0.py
uv run --python 3.12 --with matplotlib --with pillow datasets/templates/generate_all.py --check
uv run --python 3.12 --with structured-data-models --with pandas scripts/smoke_kumo_tabular_cpu.py
wc -l LICENSE
make -n dev
make infra-up
```
Pass means: audit prints PASSED; generator check passes for all 6 templates; `LICENSE` is 202 lines; Postgres answers on 5433. The smoke test's proposed pass bar is peak RSS ≤ 2.5 GB and ≤ 1.5 s for a 65-row predict after fit; a miss is not a failure, it only means the Mac stays on `cpu-dev-fallback`.

### Phase 1 — storage, seeders, profiler
Closes all checklist Phase 1 lines.

Gate:
```bash
cd apps/api && uv run --python 3.12 --extra dev pytest tests/test_compliance_nebius_direct.py tests/test_profiler_and_pii.py -v
uv run --python 3.12 --with ruff ruff check apps/api scripts datasets
```

### Phase 2 — GPU worker
Closes all checklist Phase 2 lines, plus (new) the `kumo-tabular-small-cpu` tier and the policy-predicate layer (O-3).

Gate, local:
```bash
cd services/gpu_worker && uv run --python 3.12 pytest tests -v
```
Gate, Nebius GPU session (needs credits; if they have not arrived, Phase 3 starts and this gate stays open and is recorded here):
```bash
docker compose -f docker-compose.nebius-gpu.yml up --build -d
GPU_EXECUTION_BACKEND=cuda pytest tests -v -m cuda
```
Pass means: `/health` reports `kumo-tlp+kumo-tabular-large-cuda`, probabilities sum to 1 ± 1e-4, `p10 ≤ p50 ≤ p90`, SIGTERM restore under 5 s, and measured what-if latency is recorded (O-13).

Until the GPU session passes, these `docs/06` boxes stay unticked even though later phases proceed: the `tabular_foundation.py` line and "Pass Phase 2 pytest suite".

### Phase 3 — control plane, forensics, arena
Closes all checklist Phase 3 lines, plus (new) dual-tier failover client (ADR-009), Nemotron content normalisation and vision calls (ADR-007), `ALLOW_EXTERNAL_DB_URI` guard (ADR-011).

Gate:
```bash
cd apps/api && uv run --python 3.12 --extra dev pytest tests -v
uv run --python 3.12 --with ruff ruff check apps/api services/gpu_worker scripts datasets
```
With a key present, additionally: `/api/v1/health` shows `connected: true` and the resolved slugs, and one forensics run returns only metrics whose `query_hash` is in the ledger. Without a key these two live checks stay open under O-1, and these `docs/06` boxes stay unticked: the `nebius_llm.py` line, the `forensics_agent.py` line, the `arena_runner.py` line (its CSV-in-prompt lane is a live LLM call), and "pass full Phase 3 pytest suite".

### Phase 4 — frontend
Closes all checklist Phase 4 lines, plus (new) Visual Evidence panel in the Inspector and image drop + 3 sample screenshots in `/connect`.

Gate:
```bash
cd apps/web && npm run typecheck && npm run build
```
Plus a manual pass in the browser against the running stack: all four routes render live data, shortcuts work, badge shows the true engine.

### Phase 5 — E2E, benchmarks, submission
Closes all checklist Phase 5 lines.

Gate:
```bash
cd apps/web && npx playwright test
make bench
make dev
```
Pass means: 5 Playwright specs green; `docs/BENCHMARK_RESULTS.md` generated from real runs (GPU rows from the Nebius session); the compose stack serves zero-login mode on `http://localhost:3000`; README and Devpost checklist audited; once a remote exists, GitHub's About header shows Apache-2.0.

---

## 7. Runtime discoveries

Append dated entries here during execution: upstream API quirks, measured numbers, design trade-offs.

_(none yet)_

---

## Appendix A. Owner's answers, verbatim (received 2026-12-20T19:23Z)

The two `[EDIT THIS: ...]` blocks were received unedited, so items 1 and 11 (remote) are unanswered; see O-1 and O-2.

```text
### Credentials & Cloud Timing
1. **NEBIUS_API_KEY Status:** [EDIT THIS: "I am applying today / waiting on 2-day approval — build with graceful key-absent degradation in /health and deterministic local testing until I paste NEBIUS_API_KEY into .env" OR "I already pasted my real NEBIUS_API_KEY into .env — probe live /v1/models?verbose=true in Phase 0"].
   - **Token Factory tip:** Query `GET ${NEBIUS_BASE_URL}/models?verbose=true` (falling back to `/models`) to capture modality and pricing metadata. Watch out for mixed punctuation in live slugs (e.g., `nvidia/Nemotron-3.5-Super-VL` with a dot vs. `nvidia/Nemotron-3_5-Lightning` with an underscore).
2. **Local-First Workflow:** Approved. Develop locally on macOS (`GPU_EXECUTION_BACKEND=auto` on CPython 3.12.11 via `uv`), with a short Nebius CUDA GPU session at the end of Phase 2 to verify real `KumoLabsTLP` + `KumoTabular` GPU execution and another in Phase 5 for final benchmarks and the demo video.
3. **Hosted Demo vs. Credits (Through April 9):** Approved **(a) + (b) with Dual-Tier Failover**:
   - Architect `apps/api` to support a primary remote Nebius GPU worker (`KumoLabsTLP` + `KumoTabular` large on a Nebius Preemptible Spot GPU VM funded via Builder Program + Nebius Discord credit grant) with an automatic 3-second health/timeout failover to an always-on co-located `KumoTabular(size="small")` worker so the judge URL stays up 24/7 through April 9 even if Spot capacity pauses. Always surface the exact active engine honestly in `/health` and the top hardware badge.

### Local macOS Dev Loop (8 GB M2 Optimization)
4. **Podman + Port 5433 + Memory Cap:** Keep **Podman** (do not install Docker Desktop).
   - Map RowZero Postgres to host port **`5433`** so my existing `5432` container is untouched.
   - Because this M2 Mac has **8 GB RAM** and Podman is currently taking 5 GiB, include a `make podman-tune` helper (or note in Phase 0) to cap the Podman machine at **2048 MB RAM** (`podman machine set --memory 2048`) since Postgres + Redis + MinIO need <300 MB.
   - Run `apps/api` and `services/gpu_worker` natively via `uv` pinned strictly to **Python 3.12** (`3.12.11`, NOT system `python3` 3.14.6), and `apps/web` natively via `pnpm` or `npm`. Update `Makefile` to auto-detect `podman compose` / `podman-compose` / `docker compose` and `uv run`.

### NVIDIA & Nebius Models
5. **Best Use of NVIDIA (`nvidia/Nemotron-3.5-Super-VL`):** Approved **(a) + (b) expanded** so Vision-Language usage is undeniably meaningful:
   - **(a) Reasoning & Forensics:** Use `nvidia/Nemotron-3.5-Super-VL` as primary reasoning/forensics model (with `Nemotron-3-Ultra` / `Super` / `Lightning` discoverable via `/v1/models?verbose=true`).
   - **(b1) Vision in `/connect`:** Let users drop a screenshot/photo of a table, dashboard, or policy/Slack memo to auto-extract a draft schema, sample anchors, and plain-English policy—and ship **3 pre-loaded sample incident screenshots** in the UI so judges can test Vision in 1 click without hunting for an image file.
   - **(b2) Vision in `/` Command Center Inspector:** Attach deterministic synthetic **Visual Evidence artifacts** (e.g., cold-chain thermal logger strip / customs manifest image, checkout Slack alert / receipt card, CNC spindle vibration spectrogram PNG generated by matplotlib/Pillow in `generate_all.py`) to flagged anomaly rows so clicking Forensics lets `Nemotron-3.5-Super-VL` inspect the visual evidence *alongside* read-only DuckDB SQL cohort verification.
   - **Critical Token Factory `Nemotron-3.5-Super-VL` implementation guardrails:**
     1. Normalize `message.content` whether returned as `str` or `list` of content parts, and always strip `<think>...</think>` blocks before JSON parsing.
     2. Pass `extra_body={"chat_template_kwargs": {"enable_thinking": False}}` on latency-sensitive structured vision/policy extraction calls so hidden thinking never starves `max_tokens`, and use `max_tokens >= 4096` when thinking is enabled on deep forensics.
6. **`structured-data-models` (`sdm`) Weights & Adapter Strategy:** Approved.
   - Use PyPI `structured-data-models` (`import sdm`), plus `transformers`, `accelerate`, and `sentence-transformers` for TLP / text-column support. Reference NVIDIA's official docs index (`https://docs.nvidia.com/sdgm/structured-data-models/llms.txt`) if checking exact `KumoLabsTLP` / `KumoTabular` kwargs.
   - Leverage `KumoTabular`'s `.fit(x=..., y=..., num_estimators=8)` + `.predict(...)` KV-caching for fast 64-candidate counterfactual sweeps, and map regression quantiles `q100`, `q500`, `q900` to `p10`, `p50`, `p90`.
   - Smoke-test real `sdm.models.KumoTabular(size="small", device="cpu")` locally in Phase 0: if fast and stable inside 8 GB RAM, expose it as `kumo-tabular-small-cpu` locally while keeping lightweight `cpu-dev-fallback` for fast unit/CI tests, and enforce strict CUDA (`KumoLabsTLP` + `KumoTabular` large, pinned HF revisions, `HF_HUB_OFFLINE=1` after cache warmup) when `GPU_EXECUTION_BACKEND=cuda`.

### Product, Security & Audit Fixes
7. **Default Workspace on `/`:** Approved — `fintech_checkout` loads by default in Obsidian Dark mode, auto-streaming at 900 ms, with `nebius_gpu_finops` and the other 4 templates one click away in the top switcher.
8. **Build Priority & `/connect` SSRF Protection:** Approved — build `/` first, then `/arena`, `/finops`, `/connect`. Cut arbitrary public Postgres URI connections on the zero-login demo to prevent SSRF (support CSV/Parquet + image screenshot upload in public mode; gate any external DB URI feature behind `ALLOW_EXTERNAL_DB_URI=false` by default).
9. **PRD Wins Over Starter Seed Generator:** Approved — upgrade `datasets/templates/generate_all.py` to match the full PRD schemas, class counts, per-option constraints, `>= 32` labeled anchor pool per template covering every class, realistic stochastic noise + a clearly marked zero-day shift segment (`>= 200` stream rows so 150 held-out test rows + 32 anchors never overlap), plus generated visual-evidence PNG thumbnails for the `Nemotron-3.5-Super-VL` workflow.
10. **Canonical Root `LICENSE`:** Yes — replace `/LICENSE` with the verbatim 202-line canonical Apache-2.0 license text (preserving the copyright line) so GitHub's licensee parser detects `Apache-2.0` in the repository About header.
11. **Git Workflow & Phase 0 Fixes:** Yes — fix the `.env` inline-comment parser in `verify_phase0.py`, update `Dockerfile.cuda` base image to `pytorch/pytorch:2.7.0-cuda12.6-cudnn9-runtime`, add missing `apps/api/Dockerfile` and `apps/web/Dockerfile`, record everything in `docs/07-DECISION-LOG.md` + `docs/05-ARCHITECTURE-DECISIONS-ADR.md`, make the baseline commit on `main`, and commit cleanly per phase with no remote push until I tell you. ([EDIT THIS: "No public GitHub repo created yet" OR "Remote URL is https://github.com/..."]).
```
