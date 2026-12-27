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
| 1 | Is `NEBIUS_API_KEY` available now? | **Not yet.** The owner answered on 2026-12-20 (≈19:33Z): "have applied for the credits will get in 2 days". `.env` keeps the placeholder until then (expected ≈2026-12-22). Build with graceful key-absent degradation in `/health` and deterministic local tests; the live probe runs the moment a real key is pasted into `.env`. | Builder Program approval takes up to 2 business days. Nothing in Phases 1–2 needs the key. |
| 1a | How to discover models? | `GET ${NEBIUS_BASE_URL}/models?verbose=true`, falling back to `/models`. Match slugs case-insensitively and treat `.`, `_` and `-` as equivalent. | `verbose=true` returns modality and pricing. Live slugs mix punctuation. |
| 2 | Local first, GPU later? | Yes. macOS with `GPU_EXECUTION_BACKEND=auto` on CPython 3.12.11 via `uv`. One short Nebius CUDA session at the end of Phase 2, one in Phase 5 for benchmarks and the video. | GPU credits are scarce ($25); the Mac cannot run TLP. |
| 3 | Hosted demo through 9 April 2027 vs credits | **Dual-tier failover.** Primary: remote Nebius preemptible GPU worker (`KumoLabsTLP` + `KumoTabular` large). Secondary: always-on co-located `KumoTabular(size="small")` worker. `apps/api` fails over after a 3-second health/timeout. The active engine is always shown in `/health` and the top hardware badge. Ask for extra credits on the Nebius Discord. | The judge URL must stay up 24/7 even when Spot capacity pauses. See ADR-009. |
| 4 | Local dev loop | Podman, not Docker Desktop. Postgres on host port **5433**. API and GPU worker native via `uv` on Python 3.12; web native via npm/pnpm. Makefile auto-detects `podman compose` / `podman-compose` / `docker compose` and uses `uv run`. Provide `make podman-tune` (runs `podman machine set --memory 2048`) to cap the Podman machine at 2048 MB; Postgres + Redis + MinIO need under 300 MB. | 8 GB M2; port 5432 belongs to another project. See ADR-010. |
| 5 | Best Use of NVIDIA | `nvidia/Nemotron-3.5-Super-VL` is the primary reasoning/forensics model **and** gets two vision jobs: (b1) `/connect` image-to-schema/anchors/policy with 3 pre-loaded sample screenshots; (b2) deterministic synthetic Visual Evidence artifacts attached to flagged rows and inspected during Forensics alongside DuckDB SQL: cold-chain thermal logger strip / customs manifest image, checkout Slack alert / receipt card, CNC spindle vibration spectrogram, generated with matplotlib in `generate_all.py`. | The official rules award this prize to submissions that "meaningfully use NVIDIA Nemotron 3.5 Super VL". See ADR-007. |
| 6 | `sdm` weights and fallback | PyPI `structured-data-models` (`import sdm`) with `transformers`, `accelerate`, `sentence-transformers`. `KumoTabular.fit(..., num_estimators=8)` + `.predict(...)` caching for counterfactual sweeps. Smoke-test `KumoTabular(size="small", device="cpu")` in Phase 0; if fast and stable in 8 GB, expose it as `kumo-tabular-small-cpu`. Keep `cpu-dev-fallback` for unit/CI tests. Strict CUDA with pinned HF revisions and `HF_HUB_OFFLINE=1` after warm-up when `GPU_EXECUTION_BACKEND=cuda`. | See ADR-008. |
| 7 | Default workspace | `fintech_checkout` on `/`, dark theme, auto-streaming at 900 ms. Other five one click away. | Matches the video script's opening and has the richest seed. |
| 8 | Build order and `/connect` scope | `/` → `/arena` → `/finops` → `/connect`. Public mode accepts CSV/Parquet and image uploads only. External DB URIs are gated behind `ALLOW_EXTERNAL_DB_URI=false`. | SSRF on a zero-login demo. See ADR-011. |
| 9 | Seed generator vs PRD | The PRD wins. Upgrade `generate_all.py`: full PRD schemas and class counts, per-option constraints, ≥32 labelled anchors per template covering every class, stochastic noise, a marked zero-day segment, ≥200 stream rows, generated visual-evidence PNGs. | The starter streams are trivially separable. See ADR-012. |
| 10 | Root `LICENSE` | Replace with the verbatim 202-line canonical Apache-2.0 text, copyright line preserved. | The rules require GitHub to detect the licence in the About header; the scaffold's file is abridged (139 lines). |
| 11 | Git and Phase 0 fixes | Baseline commit on `main`, one commit per phase, no push until told. Fix the `.env` inline-comment parser in `verify_phase0.py`; base image → `pytorch/pytorch:2.7.0-cuda12.6-cudnn9-runtime`; add `apps/api/Dockerfile` and `apps/web/Dockerfile`. **Remote:** `https://github.com/vivek-tiwari-vt/rowzero.git` (owner, 2026-12-20 ≈19:33Z), registered locally as `origin` at 2026-12-20T19:34:03Z. Nothing pushed. | The owner's rule: no push until told. |
| 12 | Final "GO" (owner, 2026-12-20 ≈19:33Z) | The owner replied "GO" to the Step 3 message. That accepts the proposed defaults for O-3, O-10, O-11, O-12, O-13 and O-14; the policy that live-gated checklist boxes stay unticked while later phases proceed; the smoke-test bar (peak RSS ≤ 2.5 GB, ≤ 1.5 s for a 65-row predict); and `make podman-tune` staying manual. | Step 3 asked for one GO covering these defaults. |

---

## 2. Deployment architecture

```text
Local macOS (M2, 8 GB)                      Nebius AI Cloud (judging, to 9 Apr 2027)
──────────────────────                      ─────────────────────────────────────────
Podman machine (cap 2048 MB)                Always-on CPU VM
  postgres:16   -> host 5433                  apps/api  (FastAPI)
  redis:7       -> host 6379                  gpu_worker secondary: KumoTabular small (CPU)
  objectstore   -> host 9000/9001             postgres, redis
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
| O-1 | `NEBIUS_API_KEY` not available yet. Credits applied for on 2026-12-20; expected ≈2026-12-22. The live `/models` probe and the Phase 3 live checks wait for it. | Phase 3 live checks |
| O-2 | **Closed 2026-12-20.** Remote is `https://github.com/vivek-tiwari-vt/rowzero.git` (`origin`); not pushed. | — |
| O-3 | **Accepted default (GO, 2026-12-20).** How plain-English policy text influences the two non-TLP tiers. `KumoTabular` does not read free text. The same policy-predicate layer feeds both `kumo-tabular-small-cpu` and `cpu-dev-fallback`, and the badge marks the tier as degraded. **Built 2026-12-20** (§7, Phase 2): the layer adds 0/1 columns; measured effect on held-out accuracy is small and mostly positive. | — |
| O-4 | **Closed 2026-12-20: target provided, never run automatically.** `make podman-tune` restarts the Podman machine, which stops every container in it, including another project's. Whether 2048 MB is enough for those other containers is unknown. | — |
| O-5 | Cost of an always-on Nebius CPU VM for ~4 weeks against $25 of credits. Not priced yet. | Phase 5 deploy |
| O-6 | macOS arm64 / Python 3.12: **answered, it runs** (see §7). Still open: whether `sdm` exposes a `bfloat16` option. | Phase 2 GPU session |
| O-7 | **Closed 2026-12-20; the live `/models` check stays open under O-1.** Token Factory removes some serverless models on 21 December 2026. The list was read on 2026-12-20 (§7, Phase 3): `nvidia/nemotron-3-super-120b-a12b` and `nvidia/Nemotron-3-Ultra-550b-a55b` go to `nvidia/Nemotron-3.5-Super-VL`; `nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B` goes to `nvidia/Nemotron-3_5-Lightning`. The resolver priorities in `nebius_llm.py` already put the replacements first. | — |
| O-8 | Image limits (size, format, count) for vision input on Token Factory. **Own limit in place 2026-12-20; live confirmation still open.** The documentation states no limits, so the API applies its own (4 MB, PNG, JPEG or WebP by first bytes, one image per request; §7, Phase 3). Whether Token Factory accepts those, and refuses anything else, is unchecked without a key. | Phase 3 live checks |
| O-9 | **Closed 2026-12-20.** `analysis/` (a local hook outside this project writes `analysis/forensic_audit.log`) is in `.gitignore`. | — |
| O-10 | **Accepted default (GO, 2026-12-20).** The default `docker-compose.yml` would build the 3.4 GB amd64 CUDA image for `gpu_worker`, which is impractical on Apple silicon. A multi-arch `Dockerfile.cpu` serves the default compose; `Dockerfile.cuda` stays for `docker-compose.nebius-gpu.yml`. | Phase 0 |
| O-11 | **Accepted default (GO, 2026-12-20). Unseen classes.** TLP outputs one probability per class *observed in the context rows*. An arena budget of 4 against fintech's 5 classes, the PRD's 2-anchor minimum, and anchor toggling can each leave a class unpredictable. Default: stratified anchor sampling (one per class first, when the budget allows); a class with no enabled anchor is returned with probability 0 and listed in an `unobserved_classes` field that the UI shows as a warning; all three arena lanes receive the same anchors. | Start of Phase 2 |
| O-12 | **Accepted default (GO, 2026-12-20). Which model scores `P_safe` in the Delta-EV sweep.** Baseline and perturbed rows must be scored by the same classifier in the same batch or `ΔP_safe` is meaningless. Default: within a tier, one classifier does both — `KumoLabsTLP` (`fit` once per bundle, `predict` per batch) on the GPU tier, `KumoTabular` classification on the CPU tier. `KumoTabular` regression is used only for quantiles. | Start of Phase 2 |
| O-13 | **Accepted default (GO, 2026-12-20). The `<100 ms` what-if target** is unmeasured for a 4.21 B-parameter model and for the CPU tier. It becomes a measured number at the Phase 2 gates, reported as measured, not assumed to pass. **CPU tier measured 2026-12-20** (§7): one row 66–150 ms, 64 rows 160–400 ms; the target is not met for a sweep. GPU tier still unmeasured. | Phase 2 GPU session |
| O-14 | **Accepted default (GO, 2026-12-20). PII vs vision.** AC-1.1.2 requires redaction before any Token Factory call. Visual Evidence PNGs must be rendered from masked payloads. A screenshot uploaded in `/connect` cannot be redacted before the model sees it; the UI must say so before upload. | Phase 0 (generator), Phase 3, Phase 4 |
| O-15 | Python version inside `pytorch/pytorch:2.7.0-cuda12.6-cudnn9-runtime` (the spec says 3.12; `sdm` needs ≥3.11), and whether `pip` keeps the image's torch 2.7.0 or pulls 2.16.0 (see §7). Check during the GPU session. | Phase 2 GPU session |
| O-16 | **Owner's call. The drift (OOD) score does not react to the seeded zero-day rows.** On both CPU tiers 0 of 80 zero-day rows per workspace reach the 0.78 threshold, and their mean score equals that of the rows before them (§7, Phase 2). They are new combinations of ordinary values, not numeric outliers, and the formula of spec §3.2 measures numeric distance and model uncertainty. Also by that formula a far-out row the model is certain about tops out at 0.65. If the demo should show a drift alarm during the zero-day burst, either the seed data or the formula has to change. Nothing was changed. **Re-measured on the control-plane path (§7, Phase 3):** 0 of 480 zero-day stream rows are flagged on each CPU engine; median zero-day `ood_score` 0.24 to 0.53. Still the owner's call. | Before Phase 3 stream work |
| O-17 | **Owner's call. The test bar for normal rows was narrowed.** `docs/04` asked that in-distribution rows score `< 0.55`. That holds for synthetic clusters. On the seed data single validation rows reach 0.77 (fallback engine) and 0.64 (KumoTabular), so the seed-data test asserts: median `< 0.55`, no row at or above 0.78, every 10-sigma row at or above 0.78. | Review |
| O-18 | **Owner's call. The arena's dollar figure barely separates a good model from a bad one.** `net_saved_usd` is the value at risk of unsafe rows that were flagged, minus the cheapest lever action's cost for every flagged row. A false alarm therefore costs only a few dollars, so a lane that flags almost everything scores as well as a precise one. Seen in the browser on `fintech_checkout`, 100 held-out rows, fallback engine, 2026-12-21: at 4 anchors XGBoost has Macro-F1 0.03 and 59 false alarms yet $11,940 net saved, against RowZero's 0.48, 53 and $11,955. Changing the formula (for example charging customer friction for each false alarm) changes a business metric, so it is left as built. | Review |
| O-19 | **Owner's call. After an anchor is taught or the policy changes, an older row's headline and its priced grid can disagree.** The inspector's headline (`Net ΔEV of the recommended action`) is the decision as stored when the row was scored; the grid under it is priced again on every open with today's anchors and policy. Seen on the compose stack on 2026-12-21: stored +$5, live +$2 for the same action on a row scored before a teach; a row scored after it agreed. The two sources are confirmed in the code (`RescueTab` reads the decision, `PricedOptions` calls the sweep); that the teach caused this instance is inferred. Options: leave it and say so in the UI, re-price the headline from the sweep, or mark rows scored under an older anchor set. Nothing changed. |

---

## 6. Execution plan and phase gates

Commands assume the repo root. Gates are `make` targets; the Makefile runs Python through `uv run --python 3.12`. A phase is closed only when its gate passes; checklist boxes in `docs/06` are ticked at that point and a commit is made.

### Phase 0 — bootstrap and upstream verification
Closes the checklist's Phase 0 lines.
1. Canonical `LICENSE`.
2. `Makefile`: compose auto-detect, `uv run --python 3.12`, `infra-up`, `podman-tune`. Postgres on 5433; `.env.example` gains localhost values, real model IDs, `ALLOW_EXTERNAL_DB_URI=false`.
3. `verify_phase0.py`: inline-comment parser, `sdm` signature check, `/models?verbose=true` with fallback, key-absent INFO path.
4. `Dockerfile.cuda` base image; `requirements-models.txt` holds `structured-data-models` and the TLP extras; `apps/api/Dockerfile`, `apps/web/Dockerfile`, `Dockerfile.cpu` (see O-10).
5. `generate_all.py` upgraded to the PRD (ADR-012) with a built-in `--check`.
6. `scripts/smoke_kumo_tabular_cpu.py`: load `KumoTabular(size="small", device="cpu")`, fit 32 anchors, predict 65 rows, print load time, latency, peak RSS and quantile key names.
7. Sync `docs/01`–`04`, `AGENTS.md` and `docs/06` with ADR-007 to ADR-012; create `docs/FEATURE_MAP.md`.
8. `ruff.toml` with the banned-API rules of §8.

Gate:
```bash
make test-scripts
make verify-phase0
make seed-check
make smoke-kumo
wc -l LICENSE
make -n dev
make infra-up
make infra-check
uvx ruff check .
```
Pass means: script tests green; audit prints PASSED (the live `/models` part stays open under O-1); generator check passes for all 6 templates; `LICENSE` is 202 lines; `make infra-check` gets a protocol-level answer from Postgres (5433), Redis and the S3 store, including an S3 put/get/delete; lint clean. The smoke test's pass bar is peak RSS ≤ 2.5 GB and ≤ 1.5 s for a 65-row predict after fit; a miss is not a failure, it only means the Mac stays on `cpu-dev-fallback`.

#### Deviations from the approved Phase 0 plan (2026-12-20)
- **(a) Split requirements.** The TLP/`sdm` dependencies live in `services/gpu_worker/requirements-models.txt`, separate from `requirements.txt`, so the multi-arch CPU image and local tests do not pull the TLP stack.
- **(b) `forensics_sandbox.py`.** DuckDB execution is isolated in a new `apps/api/app/services/forensics_sandbox.py`, the only module allowed to import `duckdb`. `forensics_agent.py` calls it. Project rule 4 is then enforced by lint, not by convention.
- **(c) No direct Pillow dependency.** matplotlib alone renders the evidence PNGs.
- **(d) Generated seed data is tracked in git** so a fresh clone can seed and start. `generate_all.py --check` compares the JSON/CSV byte-for-byte with what is on disk and checks that the PNGs exist.
- **(e) Compose uses `${VAR:-default}` interpolation, no `env_file`,** so a clone without `.env` still starts.
- **(f) PRD naming fixed.** The lever column is `gpu_sku` (the PRD wrote `target_gpu_sku` for the lever and `gpu_sku` for the column), and `device_velocity_1h` (the PRD had a stray space).
- **(g) Generator split in two files.** `datasets/templates/template_specs.py` holds the six data specs; `generate_all.py` holds the domain-agnostic machinery, the property checks and the image renderer.
- **(h) Where the PRD is silent, the starter values stay.** Friction rates for `fulfillment_hold_mins` (0.01, 0.04) and `seat_flex_60d` (0.02) come from the starter generator. `preventable_readmission_cost_usd` is a column because it is the clinical value-at-risk column. `RTX_PRO_6000` has no constraint, as in the PRD.
- **(i) Evidence images are named by a hash of their row** (`evidence/<slug>_<row id>_<hash>.png`) and written only when missing, because PNG bytes differ across machines. `make seed` deletes PNGs no template references; `make seed-check` fails on a missing or unreferenced PNG.
- **(k) Local object store is RustFS, not MinIO,** and the compose service is named `objectstore`. MinIO's public images no longer exist (§7). `make infra-check` (`scripts/check_infra.py`) was added to the gate.
- **(l) Image builds are not part of the Phase 0 gate.** `services/gpu_worker/Dockerfile.cpu`, `apps/api/Dockerfile` and `apps/web/Dockerfile` have not been built yet; there is no application code to build. The Phase 0 checklist line was narrowed to the infra services, and the builds are checked by the Phase 5 line "`make dev` boots from a fresh clone".
- **(j) `.env` re-synced.** The local `.env` was byte-identical to the old template (checked with `cmp`), so it was replaced by the new `.env.example`. No secret was in it.

### Phase 1 — storage, seeders, profiler
Closes all checklist Phase 1 lines.

Gate:
```bash
make test-api    # at this phase: tests/test_compliance_nebius_direct.py, tests/test_profiler_and_pii.py, tests/test_seeder.py
make test-api-pg # the same suite on Postgres 5433, database rowzero_test (needs make infra-up)
make lint-py     # ruff, then the import-linter contract
```

#### Deviations from the approved Phase 1 plan (2026-12-20)
- **(a) Only the anchors are stored in Postgres.** Spec §5 has no table for the `validation`, `stream` and `holdout` splits, so they are read from the generated JSON through `load_templates()`. Where rows of a custom upload are kept is decided in Phase 3.
- **(b) PII is masked before storage,** not only before a prompt (AC-1.1.2 asks for the latter). Raw PII never reaches the database. Tokens are keyed with `PII_HASH_SECRET`; the value in `.env.example` is a local default and must be replaced in a shared deployment.
- **(c) Contracts are added with their callers.** `app/schemas/` holds the profile, lever and seed-file contracts. The worker contracts of spec §2.2 and the endpoint contracts arrive in Phases 2 and 3; the checklist line was narrowed to say so.
- **(d) No route yet.** `app/main.py` creates the tables and seeds on startup. The `routes` layer is declared optional in the import contract until Phase 3 adds it.
- **(e) Tests run on two databases.** `make test-api` uses a SQLite file per test; `make test-api-pg` runs the same tests on Postgres.

### Phase 2 — GPU worker
Closes all checklist Phase 2 lines, including the `kumo-tabular-small-cpu` tier and the policy-predicate layer (O-3).

Gate, local:
```bash
make infra-up        # the two tests marked s3 need the local S3 store
make test-gpu        # cpu-dev-fallback tier
make test-gpu-kumo   # the same tests on the real KumoTabular small model (kumo-tabular-small-cpu)
make lint-py
```
Gate, Nebius GPU session (needs credits; if they have not arrived, Phase 3 starts and this gate stays open and is recorded here):
```bash
docker compose -f docker-compose.nebius-gpu.yml up --build -d
GPU_EXECUTION_BACKEND=cuda pytest tests -v -m cuda --log-cli-level=INFO
```
Pass means: `/health` reports `kumo-tlp+kumo-tabular-large-cuda`, probabilities sum to 1 ± 1e-4, `p10 ≤ p50 ≤ p90`, SIGTERM restore under 5 s, and measured what-if latency is recorded (O-13).

Until the GPU session passes, these `docs/06` boxes stay unticked even though later phases proceed: the `tabular_foundation.py` line and the live `-m cuda` line. The local suite has its own line, ticked on 2026-12-20.

#### Deviations from the approved Phase 2 plan (2026-12-20)
- **(a) `GPUContextBundle` gained `column_kinds`** (feature column → `numeric` / `categorical` / `free_text`, from the Phase 1 profiler). Without it the worker would infer types per request, and a what-if batch of copies of one row is typed differently from the 32 anchors.
- **(b) `task_type` is `classification` or `hybrid`; `regression` alone was dropped,** and `AnchorRowSpec.label` is a class name only. `P_safe` needs classes, and all six templates have them. The regression value is read from `row_data[regression_column]`.
- **(c) The GPU tier is written but has never run.** `KumoLabsTLP` was not loaded on the 8 GB Mac. Its call shape (`description`, `column_descriptions`, `class_descriptions` as `fit` keywords; free text typed `text`) comes from the library's docstring and source, and `verify_phase0.py` now checks those parameter names. The `-m cuda` tests are written and skip locally.
- **(d) OOD scale.** Spec §3.2 says median/IQR. The scale used is the larger of `IQR / 1.349` and the standard deviation (see §7); spec §3.2 now says so.
- **(e) What "restore within 5 s" covers.** Measured separately in §7: the flush on SIGTERM, and reading the checkpoints back plus refitting. Loading model weights in a new process is outside the 5 s and is reported on its own.
- **(f) The SIGTERM flush runs in the FastAPI shutdown step,** not in a hand-written signal handler: uvicorn owns the signal handlers and turns SIGTERM into that step.
- **(g) Bundles are checkpointed on every `/context/sync`,** so the SIGTERM flush is a second write of the same data. The test deletes the checkpoint first, to prove the flush itself writes.
- **(h) No worker-side import-linter contract.** The only boundary in the worker (who may import `sdm` and `torch`) is already enforced by the banned-import rule in `ruff.toml`.

### Phase 3 — control plane, forensics, arena
Closes all checklist Phase 3 lines, including the dual-tier failover client (ADR-009), Nemotron content normalisation and vision calls (ADR-007), `ALLOW_EXTERNAL_DB_URI` guard (ADR-011).

Gate:
```bash
make test-api
make lint-py
```
With a key present, additionally: `/api/v1/health` shows `connected: true` and the resolved slugs, and one forensics run returns only metrics whose `query_hash` is in the ledger. Without a key these two live checks stay open under O-1, and these `docs/06` boxes stay unticked: the `nebius_llm.py` line, the `forensics_agent.py` line, the `arena_runner.py` line (its CSV-in-prompt lane is a live LLM call), and "pass full Phase 3 pytest suite".

### Phase 4 — frontend
Closes all checklist Phase 4 lines, including the Visual Evidence panel in the Inspector and image drop + 3 sample screenshots in `/connect`.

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

### 2026-12-20T19:55Z — Phase 0: `sdm` 0.4.0 on macOS arm64, Python 3.12.11, torch 2.16.0 (CPU)
Source: `make verify-phase0` and `make smoke-kumo` (`scripts/smoke_kumo_tabular_cpu.py`), run on the M2 / 8 GB Mac against the seeded `fintech_checkout` and `supply_chain_tariff` workspaces. Closes the macOS half of O-6.

| Question | Measured answer |
|---|---|
| Does `sdm` install and run here? | Yes. `pip` resolves `structured-data-models` 0.4.0 with torch 2.16.0; no GPU, no Hugging Face token. |
| `KumoTabular.__init__` | `(task=None, size='large', pretrained=True, attention_backend='torch', device=None)`. `attention_backend` is not in the public docs. |
| `KumoLabsTLP.__init__` | `(pretrained=True, device=None)`. The class imports without the `transformers` extras; the extras are needed only to load it. |
| `fit` | `fit(x, y, related_tables=None, *, recipe, num_estimators, context_only_columns, estimator_batch_size=1, callbacks, generator, offload)`. |
| `predict` | `predict(x, related_tables=None, *, callbacks)`; no `generator`, so randomness is fixed at `fit`. |
| Load time, `size="small"` | 11.4 s classification, 10.9 s regression (weights already cached for the second). |
| `fit` on 32 anchors, 8 estimators | 0.32 s. |
| `predict` | 65 rows: 1.45 s on the first call. 1 row: 0.07 s. Regression, 65 rows: 0.23 s. |
| Peak memory (RSS) | 0.44 GB with both models loaded. |
| Proposed bar (≤ 2.5 GB, ≤ 1.5 s for 65 rows) | Met, so the Mac can run the `kumo-tabular-small-cpu` tier. The 65-row figure is within 4% of the limit and includes first-call warm-up. |
| Are predictions repeatable after `fit`? | Yes: max difference 0.0 between two `predict` calls, so `ΔP_safe` carries no estimator noise. |
| May query rows be converted to a `TableTensor` apart from the anchors? | Yes for this data: max difference 0.0 against the jointly converted table. NVIDIA's best-practices page warns that separate conversion can renumber categories, so the adapter keeps a regression test for it. |
| A category value no anchor has | Predicts normally; probabilities sum to 1. |
| Probability columns | One per class observed in the context, named by class value, in no fixed order. Select by name. |
| Do lever changes move `P_safe`? | Yes. For 8 risky holdout rows, switching `auth_challenge` from `none` to `biometric_3ds` raised `P_safe` on every row (for example 0.485 → 0.641, 0.268 → 0.406), with only two `biometric_3ds` rows among the 32 anchors. |
| Accuracy | 0.938 on the first 65 holdout rows (majority class share 0.815; these rows are all pre-shift). Not a benchmark. |
| Quantile columns | 999 columns, `q001` … `q999`. `q100`, `q500`, `q900` exist and are ordered on every row. Median absolute error of `q500` on `expected_delay_hrs`: 1.31 h. |

Not measured: anything on CUDA, `KumoLabsTLP` itself, `bfloat16`, and the `medium`/`large` sizes.

### 2026-12-20T19:55Z — Phase 0: dependency resolution for the CUDA image
`uv pip compile` over `requirements.txt` + `requirements-models.txt` for Linux x86-64 resolves on Python 3.11 and 3.12 (109 packages): torch 2.16.0, transformers 5.15.1, kernels 0.16.2, accelerate 1.16.0, structured-data-models 0.4.0. A fresh resolve picks torch 2.16.0, while the chosen base image ships torch 2.7.0. `pip` should keep 2.7.0 because it satisfies `sdm`'s `>=2.7`, but if another package forces an upgrade the image would download a second multi-GB torch build. Check `pip list | grep torch` in the first Nebius build (added to O-15).

### 2026-12-20T19:55Z — Phase 0: seed data
`make seed-check` output: all six templates have 32 / 40 / 200 / 150 rows (anchors / validation / stream / holdout). The holdout majority class is 61–64% of rows. A classifier that sees only the free-text note scores 75–79% on holdout, so notes carry signal but do not give the label away. The starter generator's notes mapped one-to-one to labels.

### 2026-12-20T19:57Z — Phase 0: MinIO images no longer exist; local object store is RustFS
`make infra-up` failed on `docker.io/minio/minio:latest` with "requested access to the resource is denied"; `quay.io/minio/minio` answers "unauthorized". MinIO archived its open-source server on 25 April 2026 and now ships it as source only; its images cannot be pulled (sources: the RustFS/SeaweedFS comparison on dev.to dated 2026-12-14 and exe.dev's MinIO status page dated 2026-11-19). Several search results date the Docker Hub removal to September 2026; that date was not checked against a primary source. The owner's decision 4 named MinIO; that is no longer possible without building it from unmaintained source.

Change: the compose service is now `objectstore`, image `docker.io/rustfs/rustfs:1.0.7` (Apache-2.0, S3 API on 9000, console on 9001, keys from `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`). Application code only ever sees `S3_ENDPOINT_URL`, so nothing else depends on the choice. Production still uses Nebius Object Storage. The local default keys were renamed `rowzero_local` / `rowzero_local_secret`.

### 2026-12-20T20:04Z — Phase 0: an open host port is not proof a container is reachable
After the failed first `make infra-up`, ports 5433, 6379 and 9000 accepted TCP connections from the Mac but every request timed out or was reset. Podman's forwarder (`gvproxy`) accepts the connection on the Mac side whether or not anything answers behind it. Measured: a container on the compose network `rowzero_default` could not be reached from the host, the same image on Podman's default network and on a freshly created network could, and containers on `rowzero_default` could reach each other. `podman compose down` (volumes kept), `podman network rm rowzero_default` if the network is still there, then `make infra-up` recreated the network and all three services answered. The cause inside the Podman VM was not established (Podman client 6.2.0, server 6.2.1, applehv); the network had been created by the run in which the MinIO pull failed.

Consequence: `make infra-check` sends a real request to each service (Postgres SSL negotiation, Redis `PING`, S3 put/get/delete) and prints the recovery command when one fails. Result on 2026-12-20: all three pass; RustFS uses about 20 MB, Postgres 18 MB, Redis 3.5 MB. The other project's Postgres on 5432 answered before and after and was not restarted.

### 2026-12-20T20:19Z — Phase 1: storage, seeder, profiler
- **Results.** `make test-api`: 58 passed on SQLite. `make test-api-pg`: 58 passed on Postgres 16. `make lint-py`: ruff clean, import contract kept. With a deliberate `models -> services` import, `lint-imports` reported "Broken contracts" and exited 1 (ruff also failed on it first, so `make lint-py` exited 2); the import was then removed. Starting the app twice against the development database gave 6 workspaces, 6 policies and 192 anchors both times, with `uuid`, `jsonb` and `timestamp with time zone` columns.
- **Profiling speed.** 100,000 rows by 13 columns (the fintech stream repeated 500 times) profile in 0.66 to 0.72 s on the M2, against the 3-second criterion.
- **Found by the property tests.** (1) The first email pattern missed legal local-part characters such as `*` and `!`, so such an address written inside a note was not scrubbed; the pattern now covers the full set. (2) A numeric column whose few values were all different was suggested as a lever; a candidate must now have values that repeat. Found by review and then pinned with tests: (3) one blank cell turns an integer column into floats, so a card number read as `4111111111111111.0` and matched nothing; integral floats are now read as integers. (4) A blank cell in a PII column arrived as NaN and was turned into a token; blanks now stay empty (`None`), which also keeps NaN out of JSONB.
- **ruff needs `src`.** Run from the repository root, ruff sorted `app.*` imports as third-party until `src = ["apps/api", "services/gpu_worker"]` was added to `ruff.toml`.
- **`uv run` in `apps/api` writes `uv.lock`,** which is committed so the API's dependency versions are pinned.
- **Known limits.** Phone and SSN values stored as bare integers are recognised only by column name. A column in which fewer than half the values are PII is not masked as a column; PII patterns inside its text cells are still replaced. Names and street addresses are not detected. Two API processes starting at the same moment on an empty database would both try to seed; the unique `slug` makes the second one fail at startup. Card numbers of 17 or more digits lose precision if a file stores them as numbers with a blank cell.
- **To carry into Phase 2 and 3.** Stream, validation and holdout rows hold `ground_truth_label` and, where there is one, the regression column; both are outcomes and must be removed from the features in every arena lane and in scoring. Rows read from the generated JSON are not redacted; they must go through `redact_row` with the same key as the anchors before they reach the worker, the database or a prompt. A boolean column read from CSV holds `True`/`False`, while seeded lever options are the strings `'true'`/`'false'`.

### 2026-12-20T20:50Z — Phase 2: GPU worker on the two CPU tiers
- **Results.** `make test-gpu`: 70 passed, 8 skipped (the `cuda` tests), engine `cpu-dev-fallback`, 6 s. `make test-gpu-kumo`: 70 passed, 8 skipped, engine `kumo-tabular-small-cpu`, 50 s. Both runs include the two `s3` tests against RustFS. `make lint-py` clean. `make verify-phase0` passes with the new parameter checks against `sdm` 0.4.0.
- **`sdm` behaviour found while building.**
  - A model keeps one fitted context in private state (`fit` calls `clear()` first), so one model cannot hold two workspaces. The worker refits on a workspace switch.
  - Results differ between two fits of the same data unless `generator=` is seeded; the order of the probability columns also changes between fits. The adapter seeds every fit and reads probabilities by class name.
  - `KumoLabsTLP` takes `description`, `column_descriptions` and `class_descriptions` as extra `fit` keywords (they are parameters of its `_forward`); `predict` takes none. It runs its estimators one at a time, each through the language model. The library source shows no class limit, so the 10-class limit is enforced by the worker contract.
  - Speed scales with `num_estimators`: for 8 fintech rows, 1 estimator fits in 36 ms and predicts in 18 ms; 8 estimators fit in 246 ms and predict in 120 ms. The adapter uses 8, as the Phase 0 smoke test did. This is the latency knob if the CPU tier must be faster.
- **Measured what-if latency (O-13), M2 CPU, 32 anchors.** `cpu-dev-fallback`: 2–4 ms for 64 rows. `kumo-tabular-small-cpu`: one row 66–90 ms on classification workspaces and about 150 ms on the two hybrid ones (the regressor is a second model); 64 rows 160–270 ms and 350–400 ms; a fit takes 220–680 ms. So on the CPU tier a single what-if row meets the 100 ms target only on classification workspaces, and a 64-candidate Delta-EV sweep does not meet it on any. The GPU tier is unmeasured.
- **Accuracy on 150 held-out rows per workspace** (majority class 0.61–0.64): `cpu-dev-fallback` 0.907, 0.753, 0.727, 0.933, 0.747, 0.827; `kumo-tabular-small-cpu` 0.907, 0.787, 0.773, 0.907, 0.793, 0.900 (fintech, supply chain, clinical, SaaS, FinOps, CNC). On the 40 validation rows FinOps on KumoTabular is 0.675, below its majority class of 0.750.
- **Does the policy-predicate layer help (O-3)?** Held-out accuracy with the policy columns against without. Fallback engine: better on 5 of 6 (largest: SaaS 0.813 → 0.933), worse on FinOps (0.773 → 0.747). KumoTabular: better on 4, equal on 1, worse on fintech (0.933 → 0.907); the gains are 0.01–0.04. The layer is kept on both tiers. The six default policies yield 3 to 7 predicates each. Two things in them are not read: "between $170 and $320" and "within 35 minutes of signup" name no column. `policy_clauses_not_applied` lists only clauses where nothing at all was found, so those two are not reported either.
- **OOD sentinel.**
  - With the scale taken from the IQR alone, 25% of the SaaS validation rows and 5% of the fintech ones were flagged as drift (count columns have an IQR near 0 among 32 anchors). With the larger of IQR-sigma and standard deviation, no validation row of any workspace is flagged and every 10-sigma row is (lowest score 0.81).
  - The spec's bar "in-distribution rows `< 0.55`" holds for synthetic clusters. On the seed data it holds for the median, not for every row: the highest validation score is 0.77 on the fallback engine and 0.64 on KumoTabular.
  - **Limit of the formula:** distance is worth at most 0.65, so a far-out row the model is certain about is not flagged at 0.78. A test pins this.
  - **The seeded zero-day rows are not flagged as drift on either CPU tier** (0 of 80 in every workspace; their mean score equals that of the rows before them). They are new combinations of ordinary values, not numeric outliers. If the demo is meant to show a drift alarm on the zero-day burst, this formula will not produce it. To settle in Phase 3.
- **Checkpoints, measured on RustFS with all six workspaces.** Writing one bundle: 3–32 ms. SIGTERM to process exit, including the flush: 0.21 s (fallback), 0.29 s (KumoTabular). In-process drill on KumoTabular: flush 25 ms, reload 36 ms, refit 341 ms, 403 ms in all. After a restart the six bundles are read back in 60–73 ms and the first score takes 17 ms (fallback) or 453 ms (KumoTabular, includes the refit). A new process is healthy after 1.5 s (fallback) or 5.7–5.9 s (KumoTabular: loading the weights), so a cold restart of the model tier takes longer than 5 s on this Mac even though flush and restore are well under it.
- **uvicorn exits with status `-15` after a clean SIGTERM shutdown:** it finishes the shutdown step and then re-raises the signal. The flush is proven by the checkpoint reappearing in S3, not by the exit status.
- **Booleans.** The worker writes `True`/`False` cells as `true`/`false`, the form the seeded lever options use (carried over from Phase 1).
- **ruff `src`** now also lists `services/gpu_worker/tests`, so the tests' shared helpers sort as first-party.
- **`make worker` and `make worker-kumo` read `.env`** (`uv run --env-file`), so the local worker uses the S3 settings; without them it would keep checkpoints in memory.
- **The test helper's column kinds match the real profiler.** `profile_frame` over all four splits of each template gives the same kind for every feature column the tests send. The profiler also has the kinds `id` and `timestamp`, which the worker contract does not accept: the API must leave such columns out of `column_kinds` (as it must for PII, target and regression columns), otherwise the sync is a 422. The policy's numeric columns (`cards_attempted_24h`, `med_added_count`, ...) are profiled `numeric`, so their comparisons are read.
- **Levers move the score.** On 112–128 risky rows per workspace (fallback engine), setting a protective lever option raises `P_safe` on most rows: fintech `biometric_3ds` on 91% (mean +0.09), CNC tool swap on 71% (+0.09), FinOps `L40S_48GB` on 51% (+0.10). Weak or mixed: clinical levers (+0.01 or less) and SaaS (+0.02 or less). A test asserts the fintech case on both tiers.
- **Seeded generator and CUDA.** The library's random draws during fit are in-place on tensors of the data device, and its docstring asks for a generator "on `x.device`", so the adapter creates the generator on the model's device. Checked by reading `sdm` 0.4.0, not by running on CUDA.
- **Not checked.** Anything on CUDA; `KumoLabsTLP`; the worker Docker images; the worker under concurrent requests (the lock is there, no load test); pure-regression workspaces (dropped, deviation b); a bucket with more than six checkpoints.
- **To carry into Phase 3.** `gpu_client.py` must send `column_kinds` from the stored profile and must not list PII-masked, id, timestamp or outcome columns in it; the 3-second failover budget holds for 64 rows on the CPU tier (under 0.4 s) but a refit after a workspace switch adds up to 0.7 s; the Delta-EV latency shown in the UI must be the measured `gpu_inference_ms`.

### 2026-12-20 — Phase 3: control plane, forensics, arena
- **Results.** At the time of writing, `uv run --python 3.12 --extra dev pytest tests -q` in `apps/api` gave 204 passed.
- **Delta-EV coverage** (`make measure-coverage`, `scripts/measure_delta_ev_coverage.py`, output `docs/measurements/delta_ev_coverage.json`). All 1,200 seeded stream rows (200 per workspace), scored through the real API and worker on each CPU engine. A row is risky when `1 - P_safe` reaches the policy's risk threshold; "with a recommended action" means at least one action has Delta-EV > 0. Mean ms is `gpu_latency_ms` per decision and includes the lever sweep. `cpu-dev-fallback` was measured at 2026-12-20T21:29:36+00:00, `kumo-tabular-small-cpu` at 2026-12-21T00:35:17+00:00. No cost or threshold was tuned.

  `cpu-dev-fallback`:

| Workspace | Risky rows | With a recommended action | Share | Mean ms per decision |
|---|---|---|---|---|
| `clinical_readmission` | 80 | 75 | 93.8% | 1.21 |
| `cnc_yield_guard` | 42 | 41 | 97.6% | 0.48 |
| `fintech_checkout` | 80 | 67 | 83.8% | 0.97 |
| `nebius_gpu_finops` | 161 | 155 | 96.3% | 2.33 |
| `saas_churn_guard` | 132 | 85 | 64.4% | 1.39 |
| `supply_chain_tariff` | 188 | 181 | 96.3% | 2.73 |

  `kumo-tabular-small-cpu`:

| Workspace | Risky rows | With a recommended action | Share | Mean ms per decision |
|---|---|---|---|---|
| `clinical_readmission` | 64 | 60 | 93.8% | 43.83 |
| `cnc_yield_guard` | 42 | 40 | 95.2% | 28.38 |
| `fintech_checkout` | 67 | 61 | 91.0% | 41.13 |
| `nebius_gpu_finops` | 121 | 121 | 100.0% | 172.1 |
| `saas_churn_guard` | 96 | 62 | 64.6% | 57.5 |
| `supply_chain_tariff` | 106 | 103 | 97.2% | 145.69 |

  - Share of risky rows with an action: 64.4% to 97.6% across workspaces on `cpu-dev-fallback`, 64.6% to 100.0% on `kumo-tabular-small-cpu`.
  - `saas_churn_guard` has the lowest share on both engines (64.4% and 64.6%) and the most `no_viable_action` rows (47 and 34).
  - No zero-day row is flagged out-of-distribution in any workspace on either engine: 0 of 480 per engine (80 per workspace). The median zero-day `ood_score` is 0.38 to 0.53 on `cpu-dev-fallback` (0.3803 to 0.5261) and 0.24 to 0.48 on `kumo-tabular-small-cpu` (0.2353 to 0.4767), all below the 0.78 threshold. This re-confirms O-16 on the control-plane path.
  - The two engines flag different numbers of risky rows: 683 of 1,200 on `cpu-dev-fallback` and 496 of 1,200 on `kumo-tabular-small-cpu`.
  - Mean latency per decision: 0.48 to 2.73 ms on `cpu-dev-fallback`, 28.38 to 172.1 ms on `kumo-tabular-small-cpu` (172.1 ms is `nebius_gpu_finops`).
- **LLM eval set** (`apps/api/evals/`: `cases.json`, `harness.py`, `run.py`; `make eval-llm`). 9 cases, each marked `dev` or `heldout`: forensics 3 dev and 3 heldout (one per workspace), vision 1 dev and 2 heldout (`table_shipments.png` dev; `memo_policy.png` and `dashboard_churn.png` heldout). A forensics case takes the first zero-day decision with a Visual Evidence image from up to 6 anomaly bursts and runs forensics on it. It passes when the narrative is not withheld, there are no ungrounded numbers and no rejected metrics, and the brief has at least one verified metric and at least one ledger query. A vision case posts the sample image to the ingest endpoint. It passes when every expected column appears in the draft (names compared with punctuation and case ignored), the target column matches when the case names one, and the policy text is not empty when the case expects one. A non-200 answer fails the case. The report gives accuracy overall, per kind and per kind and split, with prompt and completion tokens and a `cost_usd` that is `None` unless the Token Factory prices are configured. The harness is tested offline against the scripted Token Factory stand-in (`tests/test_llm_evals.py`). The live run has not happened (no key), so there is no accuracy number yet.
- **Token Factory documentation findings** (docs.tokenfactory.nebius.com, read by the build session on 2026-12-20; not re-fetched when this entry was written).
  - Function calling is OpenAI-compatible. `response_format` supports `json_schema` and `json_object`. `nebius_llm.py` asks for `json_schema` and, when the call is refused with a 400, repeats it once as `json_object` (`test_a_refused_json_schema_is_retried_as_a_json_object`).
  - Vision input is an `image_url` content part holding a URL or a base64 data URL; the API sends a data URL.
  - **No image size or format limits are documented** (O-8). `vision.py` sets its own: at most 4 MB, PNG, JPEG or WebP recognised by the first bytes (not the file name), one image per request. Uploads of any kind are capped at 25 MB.
- **Model deprecations dated 21 December 2026** on the Token Factory model list: `nvidia/nemotron-3-super-120b-a12b` and `nvidia/Nemotron-3-Ultra-550b-a55b` are replaced by `nvidia/Nemotron-3.5-Super-VL`; `nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B` by `nvidia/Nemotron-3_5-Lightning`. The resolver puts the new slugs first (fast: `nemotron-3-5-lightning`, then `nemotron*nano`, `nemotron*flash`, `nemotron*super`; reasoning: `nemotron-3-5-super-vl`, then `nemotron-3-ultra`, `nemotron*ultra`, `nemotron*super`, `nemotron*`), after `.` and `_` are read as `-`. This answers O-7. The live `/models` check with a real key stays open under O-1.
- **SQL guard: DuckDB's parser, not the spec's keyword list.** Spec §4.2 asked for a keyword block list. `forensics_sandbox.py` asks DuckDB to parse the text and runs it only if it is exactly one statement of type `SELECT`. Why: a keyword list can refuse harmless text that merely contains a keyword, and it misses statement forms it does not name (the spec's list has no `PRAGMA` or `SET`; the tests refuse both). File and network reads inside a `SELECT` are stopped by the connection settings below, not by the guard. Two more differences from the spec: no `LIMIT 200` is appended; at most 200 rows are fetched and `truncated` says when there were more. The connection also runs with a 256 MB memory limit, external access off, extension autoload off and the configuration locked, and a query is interrupted after 5 seconds.
- **Verification gate known limits.** Numbers written as words or with a `k` or `M` suffix are not read, so they are not checked; neither are digits attached to letters, `:`, `/` or `-`. The system prompt forbids such forms. After one retry, ungrounded figures in the prose withhold the narrative; a rejected metric is only listed. Not tested against a real model.
- **Delta-EV, as built (spec §3.1 updated).** Candidates are single-lever changes plus two-lever combinations of different levers; an option equal to the current value is skipped; constraints are evaluated on the changed row. **Deviation:** the spec capped at 64 and then pruned; the code prunes by constraints first and then keeps the 64 cheapest by direct cost, so all 64 scored candidates are allowed ones. The baseline row is scored in the same batch as its changed copies, so each delta is against one forward pass. A combination's friction is `min(1, sum)`. Ranking keeps Delta-EV > 0, the top 3, and sends ties equal to the cent to the lower total cost.
- **Rate limiter is in memory, in one process (deviation).** The spec said Redis with an in-memory fallback. Redis is provisioned (`make infra-up`) and the `redis` package is a dependency, but nothing uses it. Consequence: counts reset when the API restarts and each API process counts on its own, so two processes allow twice the limit. The code carries a `shortcut:` note; move the counts to Redis if the API ever runs as more than one process.
- **Stream positions live in memory.** A restart starts each stream at row 0. Stored decisions stay in the database; `stream/control` with `reset` deletes them.
- **Cost fields are empty unless a price is set.** `cost_per_10k_usd` in the arena is `None` unless the lane's price is configured: `WORKER_HOURLY_USD` (RowZero lane), `API_HOURLY_USD` (XGBoost lane), `LLM_INPUT_USD_PER_MTOK` and `LLM_OUTPUT_USD_PER_MTOK` (CSV-in-prompt lane); all default to 0. No price is invented. The telemetry the API returns (`gpu_inference_ms`, device, VRAM, engine, tier, rows scored) has no cost field.
- **Schema change: one new table and new columns.** New: table `workspace_rows` (the validation, stream and holdout splits, which Phase 1 deviation (a) read from the generated JSON), `stream_decisions.executed_action`, `stream_decisions.evidence_image`, and the anchor source `upload`. `Base.metadata.create_all` adds a missing table but does not add columns to a table that exists. **A development database seeded before Phase 3 must be recreated** (drop the `rowzero` database or its volume) before `make api` works; the test databases are created fresh.
- **Worker contract changes made for the control plane.** `context_key` on score requests and on score and sync responses (a mismatch is a `409`, and the API syncs again and retries once); `POST /context/sync?persist=false` for arena contexts, which are served from memory, never checkpointed and skipped by the shutdown flush and the preemption drill; the regression value is optional per anchor (at least 2 anchors need one; the others teach the classes only), because an uploaded dataset can have blanks in that column and the workspace builder only requires 2 anchors with a number. `tests/test_gpu_client.py` fails when the API's copy of a contract and the worker's differ.
- **Found by the tests during the phase.** (a) Two actions whose Delta-EV differed only by floating-point noise were not treated as a tie, so `rank` compares Delta-EV rounded to the cent. (b) The rate-limiter property test found a crash (`IndexError`) when one request asked for more units than the limit; fixed, and a test pins the all-or-nothing rule. (c) The property-based oracle for the constraint evaluator is built from Python's `operator` functions, not `eval`, so the test does not use what the evaluator is forbidden to use.
- **Active learning, measured on the CPU fallback engine only.** For each of the six workspaces, adding one override on a mispredicted zero-day row leaves validation Macro-F1 equal or higher (`tests/test_active_learning_loop.py`). It is not measured on `kumo-tabular-small-cpu` or the CUDA tier, and it is a check on one row per workspace, not a general claim.
- **SSE and httpx.** `httpx.ASGITransport` buffers a whole response, so an endless SSE stream cannot be read through it. The stream endpoint is tested over a real local socket (`tests/test_sse_over_http.py`); the arena stream ends, so it is tested in process.
- **`ruff format` rewrites Python blocks inside Markdown.** Markdown is excluded from `ruff format` (`[format] exclude = ["*.md"]` in `ruff.toml`), so the docs are not reformatted.
- **Other behaviour worth knowing.** `database_uri` is always rejected with a 422 (with `ALLOW_EXTERNAL_DB_URI=true` too, because this build has no database connector). A policy change makes a new version; a lever change alone does not. The arena benchmarks on the last labelled holdout rows with its own worker context and stores each run in `arena_runs`. The CSV-in-prompt lane is skipped, with a reason, when Token Factory is not connected.
- **Boot check with real processes (2026-12-21 00:42 UTC).** `make worker` and the API (`uvicorn app.main:app`, a throwaway SQLite database) ran as two separate processes. `GET /api/v1/health` reported the worker connected (tier `primary`, engine `cpu-dev-fallback`, checkpoint store `s3://rowzero-checkpoints`) and Token Factory not connected (placeholder key). An anomaly burst on `fintech_checkout` scored 5 rows over HTTP and `last_checkpoint_at` was set, so the sync, score and checkpoint path works outside the test harness. The tests and both scripts inject the worker client; this was the first run that built it from `GPU_WORKER_URL`.
- **Still not verified live.** Everything that needs a real Token Factory key: the model list and resolver result, tool calling, `json_schema` support per model, vision input and the image limits, the forensics and arena LLM lane, and the eval set run (`make eval-llm` exits without a key). The CUDA tier (Phase 2 session) is also still open.
- **To carry into Phase 4.** The stream event names are `stream_status`, `decision_created`, `finops_telemetry`, `active_learning_lift`, `spot_failover_recovered`, `stream_error`; the arena's are `arena_progress`, `arena_summary`, `arena_error`. The UI must show `unobserved_classes` and the engine badge from `engine_used`, and must say before an image upload that the image cannot be redacted (O-14).

### 2026-12-21 — Phase 4: API additions for the UI
The UI shows no number that did not come from an API response, so the API gained what docs/03 asks for. Contracts are in `schemas/api.py`; spec §6 is updated.
- **`Telemetry.unobserved_classes`** (score, what-if, `finops_telemetry`): the classes with no enabled anchor, as the worker's score response reports them, so the UI can say which classes the model cannot predict.
- **Anchor toggle** `PATCH /workspaces/{slug}/anchors/{anchor_id}`. The worker gets the bundle with the change first; the change is stored only if the sync worked. A bundle the contract refuses locally (fewer than 2 anchors or fewer than 2 regression values; `build_bundle` raises a validation error) or the worker refuses is a `409` with the reason. `GET /workspaces/{slug}` now lists all anchors, disabled ones too, so one can be switched back on; `anchor_count` in summaries and scoring still use enabled anchors only. CORS already allowed every method; a test pins the PATCH preflight.
- **Arena for live charts.** `include_zero_day` (false: the last `test_rows` labelled holdout rows that are not zero-day), `ArenaSummary.zero_day_start`, and `arena_progress` as `ArenaProgress` with the lane's running `macro_f1` and `net_saved_usd`, computed by calling `lane_metrics` on the rows done so far, so the last progress event of a lane equals its summary figures.
- **Toolbar KPIs** `WorkspaceKpis` in `WorkspaceDetail.kpis` and as the SSE event `workspace_kpis` after a stored decision (stream step, burst, `/score`), an approve and a reset. Computed in one function (`workspace_kpis` in `services/workspaces.py`), summed in Python over the status and executed action of every stored decision.
- **Typed events.** `stream_error`, `active_learning_lift` (`FeedbackResponse` plus `decision_id`), `arena_progress` and `arena_error` were ad-hoc dicts and now have contracts; `StreamManager.publish` takes a contract. `STREAM_EVENTS` and `ARENA_EVENTS` map event names to contracts.
- **OpenAPI snapshot** `apps/web/src/lib/api/openapi.json`, written by `tests/test_openapi_snapshot.py` with `UPDATE_OPENAPI=1` (`make gen-api-types`). It holds the routes' document, the schemas of the models only the streams carry, and `x-sse-events` (event name to schema name). The test fails when the file is stale, and when the code publishes an event that is not listed (found by reading the source, not by running the app).
- **Deviations from docs/03, stated plainly.**
  - The three arena lanes run one after another, not in sync, so the charts fill lane by lane.
  - The forensics tool trace is built from the returned ledger after the call completes, because the endpoint is a single POST.
  - "Net Value Saved" is the expected value (Delta-EV) of the actions marked executed (auto or approved). Nothing is sent to an outside system, so it is not money recovered.
- **Changed existing test.** `tests/test_sse_over_http.py` now expects 16 events after a burst (5 each of `decision_created`, `finops_telemetry` and the new `workspace_kpis`, then `stream_status`); it was 11.
- **Not tested.** The regression-values refusal is the same contract check as the anchor minimum and is covered through the anchor minimum only.

---

### 2026-12-21 — Phase 4: design system rewritten from first principles (owner request)
- **Why:** the owner asked for a UI that is "premium and polished and minimalistic", does not read as generated, starts from first principles of UI/UX, and uses the frontend notes in their second brain. `docs/03` is rewritten in full; its feature list is unchanged.
- **What changed against the earlier `docs/03`:**
  - Palette: the six default-palette hues (indigo, sky, emerald, amber, rose, lime) are replaced by graphite surfaces in OKLCH with one rule, "hue means risk". Interaction is luminance (`--accent` is the primary text colour). `--accent-primary` (indigo) is removed. `--accent-nvidia` and `--accent-nebius` remain only as 6 px provenance dots.
  - Type: IBM Plex Sans for all text and numbers, IBM Plex Mono only for text quoted from a machine (SQL, ids, hashes, column names). JetBrains Mono is dropped. `tabular-nums` stays binding; checked with fontTools that the Plex Sans variable file has ten digits of one width (600 units) and a 100–700 weight axis.
  - The common state has no hue: a nominal row and an OOD score below 0.55 are neutral, not green. Green now means an action completed.
  - Motion: five CSS-only interactions, none on the stream grid, none looping. The "pulsing" OOD badge and the "animated" risk bar are gone.
  - Copy: sentence case, verb buttons, no emoji, no bullet separators; tab and button labels shortened.
  - Arena charts: RowZero is the one bright line, baselines are muted and told apart by dash and direct label.
- **Second-brain notes used:** "CSS polish rules for AI-built UIs" (verified): OKLCH, alpha borders, concentric radii, depth by lighter surfaces in dark mode, layered shadows in light mode, tabular numbers, balanced headings, icon stroke matched to text, origin-aware menus, strong ease-out, blurred icon swap, masked scroll edges, tactile press, `dvh`, 60-30-10. "UX laws and animation principles" (verified): Fitts, Hick, Miller, Doherty, Postel, Jakob, frequency of use, staging. "UI micro-interactions to ask AI for" (plausible): check draw and in-place expand only.
- **Not taken from the notes:** no skill, component kit or shader library named there was installed (Hallmark, Astryx, Unslop, 21st Magic, the component sites); the theme wipe and number odometer were left out because both would animate things that change often or do not serve the task.
- **Enforcement:** the look is carried by tokens and primitives, and ESLint bans default-palette classes, gradients, blur, default shadows and radii, `animate-*`, uppercase and arbitrary colour, radius and font-size values (rule 4). `docs/03` §6 is the screenshot checklist used at review.
- **Build order changed:** the Command Center is built alone as the reference screen and reviewed in the browser before the other three screens start, so a flaw in the spec is fixed once.

### 2026-12-21 — Phase 4: four screens built and reviewed in the browser

Each screen was built by a subagent and then reviewed by the main session in the Browser pane against `docs/03` §6, at 1280 and 1440 px in both themes, with the API and the worker running on a throwaway SQLite database and no Token Factory key.

**Review decisions now in `docs/03`.** Left rail 288 px and inspector 400 px; the rail starts closed below 1440 px; anchors are 40 px hairline rows, not cards; Signals is the only grid column that gives up width and shows `value key` pairs, preferring columns the policy text names; action cards say `Expected loss`; FinOps is three settings-style rows; Arena shows its lane rows before the first run, bars (not lines) for the one-figure-per-lane charts and a dot at each measured point.

**Bug found by the review, fixed with a test.** `POST /preemption/simulate` on the worker raised `KeyError` when the last fitted context was an unpersisted arena bundle, because that bundle is not restored. The drill now refits only a context that survived the restore (`services/gpu_worker/worker.py`); `test_drill_survives_an_unpersisted_bundle_being_the_last_one_fitted` covers it.

**What the arena shows on the fallback engine** (`fintech_checkout`, 100 held-out rows, zero-day rows included, one run each):

| Anchors | XGBoost Macro-F1 | RowZero Macro-F1 | XGBoost false alarms | RowZero false alarms |
|---|---|---|---|---|
| 4 | 0.03 | 0.48 | 59 | 53 |
| 8 | 0.57 | 0.51 | 5 | 40 |
| 32 | 0.89 | 0.87 | 4 | 8 |

RowZero wins clearly only at 4 anchors. At 8 and 32 it is level or behind on Macro-F1 and raises more false alarms. These are the CPU fallback engine's numbers; the KumoTabular and CUDA tiers were not run in the browser. See O-18 for the dollar figure.

**Where the screens show less than the first spec asked, because the API does not offer it.**
- Connect: anchors of a table come from the file's own target column, so tagging rows by hand exists only on the image path; the minimum is two labelled rows (the worker's `MIN_ANCHORS`), not three; personal-data masking cannot be switched off; costs are per lever option, as the API prices them. `ColumnProfile.values` was added so lever options and class names come from the file instead of being typed.
- FinOps: the drill returns anchors restored, bundles restored and a zero-loss flag, not before and after counts; there is no throughput or session-spend figure; CSV-in-prompt cost needs tokens per decision, which only an arena run with a key measures, so it reads "Not measured".
- Arena: progress arrives every 25 rows (`BATCH`), so each line has four measured points; latency and cost exist only in the final summary.

**Not checked.** Anything that needs a Token Factory key (forensics brief, vision draft, the LLM lane, costs), the CUDA tier, the inspector as an overlay below 1024 px, SSE reconnect, and `Esc` closing the shortcuts dialog with a real keypress (the browser tool's synthetic key does not trigger a native `<dialog>` close; the Close button works). All eight shortcuts in `docs/03` §5 were pressed in the browser and did what they say; none fired while a field had focus. Tab order was not walked.

**Second review pass, same day (after an outside review of the first).**
- **Skeletons on load were the hidden browser pane, not the app.** With the pane hidden, the page's first API request started 8 to 10 seconds after navigation while the dev server answered each page in under 100 ms. With the pane in front the first request starts at about 1 second and the page paints. The earlier "dev-mode compile" explanation was wrong. Still to be timed on the production build in Phase 5.
- **Left-rail writes, clicked once each, all `200`:** anchor off and on (33, 32, 33 on; `PATCH`), policy edit ("Policy version 2 deployed in 94 ms"; `PUT`), a lever cost saved, mode switched to Autonomous and to Shadow (rows then read "Logged"), stream reset through its confirmation (0 rows) and started again.
- **FinOps calculator with a measured time:** at 7.6 ms per row, $1.20 per hour gives $0.0252 per 10,000 decisions and $3.00 gives $0.0629. The drill ran on the settings-style layout (34 ms flush, 22 ms restore, 1.3 ms refit).
- **All six seeded workspaces opened at 1440 px; two defects found on the two regression workspaces and fixed.** (1) At 1440 px with the rail open the Signals column got 32 px: header "S.", empty cells. The grid now gives up columns in a fixed order, decided by `lib/gridLayout.ts` (tested, including a loop over every width from 400 to 2000 px): Signals is left out when its track is under 120 px and Rescue takes the spare width; P50 / P90 goes next. This also stops the State column being cut off at 1280 px with the rail open. (2) P50 / P90 figures such as "123.69 / 172.86" wrapped onto two lines; they are now three significant digits (`compact()` in `lib/format.ts`), one line, in a 112 px column.
- **1024 px:** the theme and help buttons were pushed off the top bar. Below 1280 px the Token Factory status and the three secondary totals are hidden; seen at 1024 px on `/` and `/arena`.
- **Arena on a regression workspace** (`supply_chain_tariff`, 8 anchors, fallback engine): XGBoost 0.30 and RowZero 0.31 Macro-F1, 53 and 56 false alarms in 100 rows. Both lanes are weak there; this belongs with O-18.
- **`cn()`** now also knows the custom height, max-width and size keys (same latent clash as the width keys).
- **Rows out of sequence after a reload (API bug, fixed).** `recent_decisions` ordered by `created_at`, which came from the database default: one-second resolution on SQLite and the transaction start time on Postgres, so rows of one batch tied and fell back to the random id. `to_decision()` now stamps each decision from a strictly increasing clock in the API process (`next_decided_at()` in `services/scoring.py`). Test `test_recent_decisions_list_rows_in_exact_reverse_scoring_order` passes on SQLite and Postgres and fails without the stamp. Limit: the clock is per process, so the order is exact only while one API process writes a workspace's stream, which is how the stream manager runs. Not re-seen in the browser after the fix.
- **Review residue in the real checkpoint store.** The review ran the API on a throwaway SQLite file but the worker wrote to `s3://rowzero-checkpoints`, so the bucket holds bundles Postgres knows nothing about (`review_churn_guard`, a 33-anchor `fintech_checkout`, edited policy and costs). The worker restores every bundle at startup. Not cleaned; the API re-syncs a workspace's bundle when it next scores it. To be cleared before the Phase 5 benchmarks.
- **Seen at:** `/` at 1280 and 1440 in both themes and at 1024 in dark; `/arena`, `/finops`, `/connect` at 1280 and 1440 in both themes (Connect steps 2 and 3 at 1280 dark only). No sideways scroll on any route at 1280 px.

### 2026-12-21T03:10Z — Phase 5: first fresh-clone `make dev` (compose) run
- **How.** `git clone` of `3d7099c` into a scratch folder, `cp .env.example .env` (no key), this project's three infra containers stopped to free the ports, then `make dev COMPOSE="podman compose -p rowzero_fresh"` so the run had its own project name and volumes. Podman VM: 4 CPUs, 5 GiB.
- **Builds.** All three images built on the first try (web `node:22-alpine`, api `python:3.12-slim` with `uv`, worker `python:3.12-slim` with `structured-data-models` from the PyTorch CPU index). The worker image therefore runs the NVIDIA engine: `/health` reported `engine_used: kumo-tabular-small-cpu`, tier `primary`.
- **Defect found and fixed.** The API container exited at startup: compose set `DATASETS_DIR=/workspace/datasets/templates/generated`, and the seeder appends `templates/generated` to it. Fixed to `/workspace/datasets` in `docker-compose.yml`. No test covered it because only compose sets that variable.
- **Port 3000.** The web container could not bind while a `next dev` preview was running on the host. `make dev` needs ports 3000, 8000, 8090, 5433, 6379, 9000 and 9001 free.
- **Result after the fix** (compose file patched in the clone, `up -d`): six containers up; `/`, `/arena`, `/finops` and `/connect` load with no login; rows stream and score on `/`; Token Factory shows as not connected. The host could reach every published port this time (the Phase 0 network fault did not recur).
- **Not yet a pass.** The clone was patched in place rather than cloned again after the fix, and the web image will change with the redesign. The checklist line stays unticked until a new clone of the final commit comes up with plain `make dev`.
- **Seen and to fix.** With `kumo-tabular-small-cpu` at tier `primary` the top bar reads "CPU failover, degraded". The label is keyed on the engine name alone; it should say failover only when the worker's tier is not `primary`.
- The stack and its volumes were removed afterwards (`podman compose -p rowzero_fresh down -v`).

### 2026-12-21T15:50Z — Phase 5: UI redesigned to a second-edition spec (owner rejected the first)
- **Why.** The owner's words on the first UI: "this is just the most generic frontend u have designed. that looks bad and cluttered", asking for "many graphs, heatmaps with good color variations and also a notification ystem, animations, some good color system", and to use the repos their second-brain notes name. The first edition had over-corrected into monochrome and removed things the owner's original spec asked for (indigo, cyan, JetBrains Mono, charts, a pulsing drift badge). `docs/03` is rewritten as a second edition; the first-edition entry above is superseded.
- **Colour system.** Four jobs, each with its own tokens: interaction (indigo `--accent`), provenance (NVIDIA green, Nebius cyan), status (safe, warn, critical), and data (six series hues plus three ramps: `heat` for magnitude, `cool` for shares, `div` for signed dollars). The six series hues were checked with the dataviz skill's `validate_palette.js`: dark `#808aff, #b79909, #e652a3, #e57c20, #0fadc9, #7cae20` on `#10141D` pass every check (worst adjacent colour-blind ΔE 16.0, normal vision 19.8); light `#5252d8, #c49800, #c62685, #da6600, #0087ad, #599305` on white pass at 17.7 / 20.7, with the yellow under 3:1 contrast, so it always carries a visible label. The three Arena lanes (orange, cyan, indigo) pass the all-pairs check (10.2 dark, 12.5 light). A first palette failed (lightness band, and a cyan-to-magenta deutan ΔE of 6.5) and was re-stepped by script.
- **Libraries taken from the notes.** `motion` 15.0.3 (MIT) for presence, sliding indicators, the odometer and sheets; `@paper-design/shaders-react` 0.0.84 (Apache-2.0) for one dither field behind the Connect drop area; `@fontsource-variable/jetbrains-mono` for figures. `@fontsource/ibm-plex-mono` is removed.
- **Named in the notes, not installed, and why.** `@animate-ui/react` (non-standard licence, pulls in shadcn and Radix); Evil Charts (copy-in components for a different stack: its techniques, a gradient area fill, dotted grid and rounded bar ends, were written fresh on Recharts); Hallmark and Unslop (global agent plugins: their lists are used as the review checklist in `docs/03` section 6); Astryx (needs StyleX); 21st Magic MCP (needs an account key); sonner (the notification centre covers it).
- **What was built.** A notification centre (bell with unread count, panel with a filter, toast stack) replacing the toast region; a chart kit of twelve forms on Recharts and plain SVG or CSS grid; on `/` an overview band (KPI tiles with sparklines, risk map, class ribbon, value at risk) and a priced lever grid in the inspector; on `/arena` lane tiles, exposure bars and one confusion matrix per lane; on `/finops` a latency histogram and a drill timeline; on `/connect` the dither drop field, column-quality bars and a class-balance bar. Every mark is drawn from an API field; the API gained `LaneMetrics.confusion` and `WhatIfResponse.sweep` for this (commit `cfd2124`).
- **Decisions made at review, now in `docs/03`.** The overview band is 216 px, not 184 (the risk map's rows were 9 px tall). The left rail is closed by default below 1680 px, so at 1440 px the band and the grid get the width. The band chooses its tiles from the measured centre width, not the window. Stream notifications merge by kind while unread, because the stream sends one row per event and a time window produced one item per rescue. Supported widths start at 900 px (the app's own preview pane).
- **Defects found in the browser and fixed.** The charts' screen-reader tables stretched the document so the page could scroll into blank space (a `table` ignores the 1 px clip; it is now inside a clipped box in a positioned figure). A chart's value formatter received the tick index as a second argument and widened an axis to 376 px. Heatmap row names were clipped at their start. Zero-value and narrow segments lost their labels in stacked bars.
- **Seen in the browser** (live API and worker, `cpu-dev-fallback`, no Token Factory key): `/` at 900, 1280 and 1440 px in both themes with the stream running in Autonomous mode, approve and execute, the notification panel and `Show first row`, the inspector sheet at 900 px; `/arena` after a run at 900 and 1280 px (dark); `/finops` with a drill at 1280 px (dark); `/connect` steps 1 and 2 with a real CSV upload at 1280 px (dark). `next build` passes.
- **Not seen.** The pulsing drift ring: after a drift burst the highest score was 0.56 against a 0.78 threshold, so no row crossed it (O-16 again). `/connect` step 3, `/arena`, `/finops` and `/connect` in the light theme, and the theme-change reveal, by eye. `Enter` to approve did not fire while focus was on a tab button; not re-tested with focus on the grid.
- **A dev-server trap.** After `tailwind.config.ts` gained a colour, `next dev` kept serving CSS without the new class until the stylesheet was touched, even across a restart. The production build was correct. Worth knowing before judging a missing style in dev.

### 2026-12-21T16:30Z — Phase 5: the benchmark cannot hold XGBoost and PyTorch in one process (macOS arm64)
- **What happened.** `make bench` (`cpu-dev-fallback`) ran clean in about 3 minutes. `make bench-kumo` died at once with exit 139 (segmentation fault), before the first cell.
- **Cause, verified.** The benchmark ran the Arena's XGBoost lane and the worker's engine in one Python process. With `structured-data-models` that process loads three OpenMP runtimes: scikit-learn's bundled `libomp.dylib`, PyTorch's bundled one, and Homebrew's, which XGBoost links. A two-line probe reproduced it: `import torch, xgboost` then one XGBoost fit and one matrix product crashes; `import xgboost, torch` passed the probe but the real run then hung at 0 % CPU. A stack sample of the hung process showed PyTorch's `repeat_interleave` waiting in `__kmp_join_barrier` and calling into the Homebrew copy's `__kmp_suspend_64`: the copies' weak symbols are merged across libraries.
- **Rejected.** Import order (it only turns the crash into a hang) and thread-count environment variables (a workaround that would also change the latency numbers).
- **Decision.** The product never had this problem, because the API (XGBoost) and the worker (PyTorch) are separate processes. The benchmark now keeps the same boundary: for the NVIDIA tiers it starts the worker as a child process and reaches it over loopback HTTP; the parent has no PyTorch installed and refuses to run these tiers if `torch` is loaded. The fallback tier still runs in process. The results file says, per tier, how the worker was reached, because end-to-end latency on a child-process tier includes one loopback hop.
- **Rule this adds.** Nothing in this repo may fit or run XGBoost in a process that has the NVIDIA engine loaded. `make test-api` and the evals use the fallback engine in process, which involves no PyTorch. One known exception: `make measure-coverage` runs the NVIDIA engine in process and imports the API, which imports XGBoost, but it never fits or calls it. It was re-run on the Kumo CPU tier after this finding and completed (1,200 rows, exit 0). If that script ever calls the Arena it needs the same child-process treatment.

### 2026-12-21T16:43Z — Phase 5: end-to-end suite (Playwright)
- **What.** Seven specs, 39 tests, in `apps/web/e2e/`; `make test-e2e`. The config starts the worker (in-memory checkpoint store), the API on a throwaway SQLite file with no Token Factory key, and a production web build. Nothing is mocked or intercepted. `E2E_BASE_URL` points the suite at a running stack instead.
- **Result.** 38 passed, 1 skipped (the live forensic brief, which needs a key), in about 40 s after the build. The full suite ran three times; the third run is the green one, after the test fixes below.
- **What the first runs found, all in the tests.** Two selectors matched two elements (`Review schema` is both a step and a button; `Checkpoint store` appears in two tiles). The Connect radios and checkboxes are visually hidden inputs inside their labels, so the test clicks the label, as a person does. One assertion expected the bell's unread count to rise with every burst; the app merges same-kind notifications while unread, so the count is of items, and the assertion was removed. No product defect was found.
- **What it adds to the manual review.** The layout spec loads `/`, `/arena`, `/connect` and `/finops` at 900, 1280 and 1440 px in both themes and fails on sideways scroll, a document taller than the window, or a console error. It writes 24 screenshots, of which five were read by eye (`/` at 900 px light, `/finops` at 900 px dark and 1440 px light, `/arena` at 1440 px light, `/connect` at 1280 px light): all clean, but the Arena shot is the state before a run, so the Arena's charts in the light theme are still unseen by eye. `/connect` step 3 and launch are covered by the Connect spec.
- **Not covered.** Anything that needs a key (the forensic brief, the LLM lane, image upload), a drift score over its threshold (never asserted, O-16), and the theme-change animation (the suite runs with reduced motion).

### 2026-12-21T16:43Z — Phase 5: benchmark results, two engine tiers
- **Runs.** `make bench` (`cpu-dev-fallback`, in process) at `fd73fd9` and `make bench-kumo` (`kumo-tabular-small-cpu`, worker as a child process) at `ee58c5f`, both from a clean tree, each about 4 minutes on this Mac. Six templates, budgets 4, 8, 16, 32, 150 holdout rows. The fallback run was repeated after the script change and gave identical Macro-F1 to the run before it.
- **Mean Macro-F1 over templates, XGBoost against RowZero with policy and four overrides.** NVIDIA KumoTabular small on CPU: 0.080 / 0.631 at N=4, 0.352 / 0.645 at N=8, 0.516 / 0.714 at N=16, 0.693 / 0.817 at N=32; ahead in 23 of 24 cells, tied in one. Dev fallback: 0.316, 0.426, 0.638, 0.727; ahead in 18, tied in 2, behind in 4.
- **Equal labels.** The overrides column has N+4 labelled rows against XGBoost's N, and the four are picked from the model's own validation errors, so it is not the fair comparison. With the same N rows (anchors + policy), the Kumo tier is ahead of XGBoost in 22 of 24 cells and behind in 2 (means 0.543, 0.603, 0.611, 0.775); the dev fallback is ahead in 11 and behind in 13. The results file and the README now state both comparisons.
- **What does not favour RowZero, and is in the results file.** XGBoost predicts in tens of microseconds per row (Table 3: 0.06 and 0.53 CPU-seconds per 10,000 rows in the two runs, the same model timed twice); the Kumo CPU tier takes 70 to 167 ms P95 for one row and 101 to 293 ms P95 for a what-if sweep, depending on the template, so the 100 ms target is missed on CPU for sweeps (O-13 still needs the GPU). Calibration error is higher for RowZero than for XGBoost at every budget on both tiers.
- **O-16, now with numbers.** The drift score flagged 35 of 1,272 zero-day rows and 79 of 2,328 stationary rows on the Kumo tier (37 and 92 on the fallback). It does not separate the regimes. The UI's drift ring was never seen for the same reason.
- **O-18, now with numbers.** Net dollars saved and Macro-F1 disagree about the better model in 7 of 24 cells on each tier.
- **Fallback engine only.** Anchors-only Macro-F1 falls from 0.543 at N=4 to 0.223 at N=8. Likely cause, not confirmed: the engine picks its vote sharpness by leave-one-out loss, and at N=8 most classes have one anchor, so the flattest setting wins and predictions collapse to the majority class. The Kumo tier shows no such fall. The fallback is a stand-in for machines without the NVIDIA library; it is not tuned further.
- **Not run.** The CSV-in-prompt LLM lane and forensic-brief latency (no key); the `kumo-tlp+kumo-tabular-large-cuda` tier (no GPU session); dollar prices (none configured).

### 2026-12-21T17:05Z — Phase 5: fresh-clone `make dev` passes, after it found two defects
- **How.** Two runs, each a new `git clone` into a scratch folder, `cp .env.example .env` (no key), `make verify-phase0`, `make seed-check`, then plain `make dev` with no overrides and nothing patched. This project's three infra containers were stopped first to free the ports and restarted afterwards. Each stack and its volumes were removed with `podman compose down -v`.
- **Both runs.** Three images built, six containers up, the host reached every published port, `/health` reported `kumo-tabular-small-cpu` at tier `primary` and Token Factory not connected. The worker fetches the NVIDIA KumoTabular weights from Hugging Face at first start, with no token; the README now says the first start needs internet access.
- **Run 1, clone of `f9e2d70`.** End-to-end suite with `E2E_BASE_URL`: 38 passed, 1 failed, 1 skipped. The failure was real and had two parts.
  - The toast list kept a 64 px box at the bottom right that took pointer events with no toast in it. It covered the inspector's Teach button when the inspector was full. Fixed in `6dba0f2`; a layout test checks that corner.
  - The failure screenshot showed nine rows after a reset and one burst, with `CHK-S127` twice. A reset did not take the stream lock, so it could run in the middle of a burst that was waiting on the worker: the decisions were deleted and the burst then committed rows after it. It needs a slow engine (70 to 170 ms a row here), which is why the fallback engine in the tests never showed it. Fixed in `c68bcc2`: a burst holds the lock for its position move and all its rows, and a reset takes the same lock. Two API tests; the helper that wrote the fix showed the reset test failing on the old code. Two more cover a pause and a reset issued while the background stream is inside a score: the lock is free afterwards, decisions equal the position, and a following burst completes (226 API tests in all).
  - Left as is: a pause that cancels the background stream at the instant its commit is awaited could leave a stored decision with the position not advanced, so that row would be scored again. Not seen, and not tested: the test gate can only stall a row before its commit.
- **Run 2, clone of `6dba0f2`.** 39 passed, 1 failed, 1 skipped. This failure was the test: `injectBurst` returned after the first row of a burst, the test opened the notification panel mid-burst, opening the panel marks everything read, and the later rows correctly started a new notification. The helper now waits for the burst request to finish. Same stack, suite re-run: 40 passed, 1 skipped, 2.0 minutes. Locally on the fallback engine: 40 passed, 1 skipped, 46 s. The suite is now 41 tests.
- **Seen by eye on the compose stack.** The top bar reads "Kumo Tabular, CPU" with no failover wording (the mislabel from the first fresh-clone run is gone). The Arena after a run in the light theme at 1280 px: both trend charts, latency bars, exposure bars and both confusion matrices are legible. The priced lever grid's column labels after the heatmap change. One Arena run there (fintech, 8 anchors, 100 test rows): Macro-F1 0.80 for RowZero, 0.54 for XGBoost.
- **Also seen, not changed.** The inspector reported a what-if sweep of 8 options in 516 ms and 1,036 ms inside the Podman VM (O-13). For a row scored before a test taught an anchor, the stored headline said +$5 and the live grid priced the same action at +$2; a row scored after it agreed (+$7 and +$7). The headline is the decision as stored and the grid is priced again with today's anchors; recorded as O-19.
- **Arena latency is per row of a batch.** On that stack the Arena showed 13 ms P95 for RowZero, against 70 to 167 ms P95 for one row in the benchmark. Both are right: the Arena sends test rows in batches of 25 and divides each call's time by its rows, for the XGBoost lane too. The tile and chart now say "P95 per row" and "batches of 25". The single-row and sweep figures are the ones in `docs/BENCHMARK_RESULTS.md`.
- **Manual limit.** The by-hand reset on that stack only opened the confirm popover, so reset-then-burst on the slow engine was exercised by the suite, not by hand.
- **Stamps.** The three entries before this one (benchmark process boundary, end-to-end suite, benchmark results) carried times about an hour ahead of the clock; they now carry the UTC times of the commits that hold them.

### 2026-12-21T23:30Z — Phase 5: demo profile, guided tour and one public link (owner's request)
- **Asked for.** A live link that opens on a phone or another laptop, a filled demo profile with finished jobs and graphs, and a walkthrough that explains each part.
- **One origin, one link.** `apps/web/next.config.ts` proxies `/api/v1` when `API_PROXY_TARGET` is set, and the web build takes `NEXT_PUBLIC_API_BASE_URL=/api/v1`. Without the variable nothing changes. Only port 3000 is shared.
- **ngrok, not a Cloudflare quick tunnel.** Through `cloudflared tunnel --url` ordinary requests worked and no stream event arrived in 12 seconds; the same check against the API, through the Next proxy and through ngrok gave one row a second. A saved `~/.cloudflared/config.yml` also makes a quick tunnel answer 404 unless `--config` points at an empty file. ngrok's free warning page shows the host's public IP address to each visitor.
- **"Profile" means filled workspaces.** The app has no accounts, so there is no named person. `make demo-seed` drives the real API: 100 or more rows per workspace, four to six approved actions each, Arena runs at 4, 8, 16 and 32 anchors for all six, every figure an output of `kumo-tabular-small-cpu` on the synthetic data. It uses its own database (`rowzero_demo`).
- **The seed teaches nothing.** A decision's `ground_truth_label` is only ever set by feedback, so a script cannot know a correction without reading the holdout. It injects no burst either: a burst jumps to the first zero-day row and would leave little stream for the visitor.
- **Defect found by the first seed run.** A stream's position lived only in memory, so after an API restart it began at row 0 and scored stored rows again. `StreamManager.restore` now rebuilds it from the stored decisions on first use, under the stream lock. Consequence: rows scored through `/score` that carry stream row ids count as done after a restart. Four tests; also seen live, where the position read 113 after a restart with 113 rows stored.
- **Arena runs were stored and never read.** `GET /workspaces/{slug}/arena/runs` returns the newest 20. The screen opens on the newest one. It has no progress events, so the two rolling charts are left out and `Past runs` leads the grid.
- **Defects the end-to-end suite caught before release.** `Esc` did not end the tour, because the command center also binds it: `useShortcuts` can now run first. The runs table's screen-reader caption was positioned against the page and made `/arena` scroll: the table frame is now `relative`.
- **Seen by eye.** The tour at 375 px and 1280 px, the second look on the phone through the public link. The first look at 375 px found a clipped ribbon, a toolbar whose right half could not be reached, a risk map squeezed to 95 px and `FinOps` off the edge; all four are fixed and covered by a 375 px test. The ribbon also said "the GPU scores them" on a CPU engine; it now says "the model".
- **Limits.** The link works while this Mac is awake and the four processes run. Everyone behind it shares one rate limit and one stream, and anyone can reset that stream, which empties a workspace's rows until `make demo-seed` is run again. Emulated phone sizes only; no physical phone was used.
- **Checks.** 236 API, 35 script, 171 web unit, 50 end-to-end (49 pass, 1 skipped without a key); typecheck, ESLint, ruff and the import contract clean.

### 2026-12-21 and 22: decisions added later, from the specs and the commit history
Each line is dated in UTC. The specs named hold the detail.

- **2026-12-21, redesign approved: Stage A** (`docs/08`, `docs/09`). Accounts, teams, notifications, a full record, automations, written screens, a model workshop and "Train your own AI". Reason: the owner asked for whole-company automation, each on a screen that explains itself. No sign-in is ever needed.
- **2026-12-21, design third edition** (`docs/03`). Plain names, one question a screen, several explained charts on overview screens, navy for structure and amber only for the next step. Reason: the first edition was rejected as generic and cluttered, the second as far too much (`docs/03`).
- **2026-12-21, language models may be served from Nebius AI Cloud** (`docs/09` section 9.2), for own trained models beside Token Factory. The owner asked; no router in between.
- **2026-12-22, one address through the web server** (ADR-013). Reason: the sign-in cookie belongs to one address.
- **2026-12-21, what the model workshop does not build** (`docs/09` section 6): no model that predicts the live model's mistakes (measured: no better than the certainty already shown), no NeMo Curator, Safe Synthesizer or Data Designer, and made-up rows only where they raised the score.
- **2026-12-22, own AI: renting needs a team the owner allowed** (`docs/09` section 9.1). Reason: anyone can sign up on a public link and be the admin of their own team.
- **2026-12-22, a referee recomputes every score** (`docs/09` section 9.7). Reason: a made-up score must be impossible.
- **2026-12-22, outside apps** (ADR-017). Composio's four tools are a fixed table, only a demo's own data goes out, a send that may have happened is never repeated. Tavily may only offer a rule a person accepts.
- **2026-12-22, NVIDIA is shown as connected only when an NVIDIA engine answered.** Reason: the stand-in must never be reported as NVIDIA's model.
- **2026-12-22, the demo's week** (`docs/09` section 11). Only times are moved, never a duration, score or uptime; the screens say the orders are samples. Reason: a week of orders to look at, and nothing claimed that did not happen (`docs/09` section 1).
- **2026-12-22, written screens** (ADR-015). A model may arrange figures and never write one.
- **2026-12-22, money is called expected.** A fix's figure is what it is expected to keep safe; "worth" means that expected gain, never money received. Reason: nothing has been received.
- **2026-12-22, one name per problem, and no command, address, setting name or class key in a sentence a visitor reads.** Reason: technical names live behind "For engineers" (`docs/03` 1.2).
- **2026-12-22, limits for a public link** (`docs/09` section 12): body and upload sizes, ten businesses and ten own AIs each, limits on every write, idle guest businesses removed after 14 days. Reason: nobody signs in on the public link, so one visitor must not be able to fill it or spend without end.
- **2026-12-22, a daily budget for language models** (ADR-018).
- **2026-12-22, every control for everybody.** No single key approves; what is open is in the address; failures are spoken; colours are tested for contrast. Reason: a key pressed by accident must not start a fix, and people who use keys or a screen reader, or see colour poorly, must be able to use every page.
- **2026-12-22, hand-built charts only** (ADR-016). Recharts removed: nothing used it.
- **2026-12-22, the link stays up by itself**: no connection is held while waiting for a model or a service, a failed replay step is tried again, an idle demo that is put back also gets this week's dates, and `GPU_TIMEOUT_S` is 15 where there is no fallback worker.
- **2026-12-22, our own trainer on Nebius AI Cloud** (ADR-014). Reason: Token Factory's fine-tuning offers a fixed list of base models and serving the result is a beta by request (`docs/09` section 9.2).
- **2026-12-22, only the web port is open to other machines, and the worker can ask for a token** (`docker-compose.yml`, `WORKER_TOKEN`). Reason: otherwise anyone on the network could reach the worker and the database.
- **2026-12-22, an uploaded Parquet file is looked through in a process of its own** before the API reads it (`services/parquet_check.py`). Reason: a few hundred bytes can unpack to gigabytes and fill the API's memory.
- **2026-12-21, Nemotron 3.5 Decision is not connected** (`docs/09` sections 4 and 6). Reason: it needs an NVIDIA GPU.
- **2026-12-22, a demo's replay goes round again** under new order numbers. Reason: a shared demo must stay usable for weeks.
- **2026-12-22, Next.js 16** (ADR-019). Reason: on the production build, the page change after sign-up hung every time it was tried on 15.5.31 and did not hang on 16.5.3. The counts and the script are not kept in the repository.
- **2026-12-22, how full a screen is** (docs/03 1.1). Reading pages got a row of their own, because a chart on Your data or What changed explains nothing. Model workshop moved to the row of screens where something is built, and Watch it work to the public pages. The marks of one chart count as one clickable thing. App pages are judged on a filled week.

## 8. Code-quality rules (owner, 2026-12-20)

The owner gave 14 standing rules (source: their wiki note "Code quality practices for agent-written code"). They are not copied here or into `CLAUDE.md` / `AGENTS.md`. This table records only how this repo adapts them and where each is enforced.

| Rule | This repo |
|---|---|
| 1, 2, 14 | A correction becomes a lint or a test. `ruff.toml` messages say what to use instead. Agent instruction files stay small. |
| 4 (footguns), Python | Enforced now in `ruff.toml` (`TID251` banned-api, `S102`/`S307`, `BLE`, `T20`, `ASYNC`): `openai` only in `apps/api/app/services/nebius_llm.py`; `sdm` and `torch` only in `services/gpu_worker/adapters/tabular_foundation.py`; `duckdb` only in `apps/api/app/services/forensics_sandbox.py`; no `requests`, no `time.sleep`, no `eval`/`exec`, no blind `except`, no `print` in app code. |
| 4 (footguns), web | ESLint, from Phase 4 when `apps/web` is configured: no `useEffect` for data fetching outside the typed hooks folder; no `setTimeout`/`setInterval` outside the stream hook; no raw `fetch` outside the API client; no colour literals (`#hex`, `oklch(`, `rgb(`, `hsl(`) outside the token files. As built (`apps/web/eslint.config.mjs`): `useEffect` is banned in all of `src/components` and `src/app` (effects live in `src/hooks`); the API client is importable only from `src/hooks` and `src/state`; class names may not use default-palette colours, gradients, blur, default shadows, radii above `lg`, `animate-*`, `uppercase`, `tracking-*`, `italic`, default text sizes or arbitrary colour, radius and font-size values (`docs/03` §2.7); `noInlineConfig` makes `eslint-disable` comments inert. Layering: `lib` → `hooks`/`state` → `components/ui` → shell and screens, and screens never import each other. |
| 5 (boundaries) | `apps/web`, `apps/api` and `services/gpu_worker` are the physical layers and never import each other (HTTP only). Inside `apps/api`: routes → services → models/schemas, enforced with import-linter from Phase 1, when the package exists. Web layering with ESLint import rules in Phase 4. |
| 6 | No comments that justify a workaround. Fix the root cause, or log it in §7 and tell the owner. |
| 7 | Each phase gate's output is pasted into the phase report; UI phases add screenshots. |
| 8 | `docs/FEATURE_MAP.md`. |
| 9 | Hypothesis property tests for the dotenv parser, the constraint evaluator, Delta-EV maths, the OOD score, the SQL guard and the PII masker. |
| 10 | Docs 01–07 are the spec. New non-trivial work gets a decision-log entry before code. |
| 11 | Forensics and vision prompts get a fixed eval set with a held-out split and token cost (Phase 3). |
| 12 | No auto-merge, triggers or background agents in this repo. |
| 13 | Tracked numbers: reverts per phase, P95 score latency, what-if latency, cold-start time — reported in `docs/BENCHMARK_RESULTS.md`. |

---

## Appendix A. Owner's answers, verbatim (received 2026-12-20T19:23Z)

The two `[EDIT THIS: ...]` blocks were received unedited. Both were answered at ≈19:33Z; see decisions 1, 11 and 12.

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

### 2026-12-22 — Contrast: three colour tokens moved
- Light `--series-2` `#c49800` to `#ae8700`, so dots, keys and bars in it reach 3:1 on white. `validate_palette.js` passes all checks in number order; own-AI charts now use that order, because the darker yellow is hard to tell from `series-4`.
- Light `--text-muted` lightness 0.52 to 0.51 (muted words on a chosen row, 4.5:1). Dark `--accent` 0.50 to 0.52 (ticked box, switch and focus ring in a popover, 3:1).

### 2026-12-27 — Evidence for reports and generated examples
- Preserve the sign of query results and of money, percentages and other numbers in claims. A report that reverses a loss into a gain must fail verification. Make a failed evaluation visible to the calling process.
- Keep generated data only after a paired comparison on real rows. A mean increase can hide worse performance on a rare class. Use the checks in [the platform spec](./09-PLATFORM-SPEC.md#63-made-up-rows) for each table model and blend. For text, approval belongs only to the word-counting model that was tested in this run. Keep generated examples out of prompt and GPU training.
- A required CUDA run must fail on a missing or broken GPU setup. Automatic CPU selection can still skip CUDA-only tests.

### 2026-12-27 — Single-VM Nebius rehearsal
- Retire the laptop tunnel. Keep the complete application and scorer on one Nebius AI Cloud VM. Check Compose offline and verify CUDA separately before installing a Token Factory key. The [runbook](./11-NEBIUS.md) separates each of these checks from public availability and provider billing.
- Seeding may replace the primary worker with a Workshop winner. Skip Workshop and Arena during this rehearsal and verify all six businesses before and after loading orders. Reject more than eight observed labels on the CUDA classifier before fitting.
- Require the exact Super VL model on each reply in a strict evaluation. Isolate the temporary database from live resources and report incomplete usage as unknown. Disable extra rentals in the VM profile. In the optional training service, look up current hardware selectors and refuse an L40S shape outside the quoted configuration. Use managed HTTPS endpoints for inference.

### 2026-12-27 — A portable text sorter
- Allow an owner with training permission to download an evaluated word-counting model without publishing its question page. Capture the source licences with the model and recheck the saved results. Only package fixed file names and the fields needed to run and interpret the model.
- Compare the gap between the two best scores with the same small floating-point tolerance in the API and the standalone runner. Otherwise rounding at the learned cutoff changes whether a person is asked to review a message.

### 2026-12-27 — A first visit without external sample downloads
- The customer-message import timed out during a browser run. Use the 90 bundled fictional freight messages for Playwright and the Nebius profile. Fit and examine the sample before the first request. Keep the original import path for development.
- Display the training and exam sizes and the referee's caution. Show tied scores without naming a worst category. Check that the public example has an exam as part of the VM probe.
