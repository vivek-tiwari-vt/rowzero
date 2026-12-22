# Architecture Decision Records (ADRs): RowZero 3.0

Coding agents MUST respect these architectural decisions and refrain from substituting incompatible patterns.

---

## ADR-001: Direct `openai` SDK to Nebius Token Factory (No Proxy Routers)
- **Context:** Devpost rules state: *"If your project uses hosted model inference, it must call the Nebius Token Factory API directly, not through a third-party router or provider."*
- **Decision:** Instantiate `openai.AsyncOpenAI(api_key=NEBIUS_API_KEY, base_url=NEBIUS_BASE_URL)` directly inside `apps/api/app/services/nebius_llm.py`, validate the hostname at startup against a strict Nebius allowlist, and dynamically discover live `Nemotron` model IDs via `client.models.list()`.
- **Consequence:** Zero risk of accidental disqualification from proxy middlewares; resilient to minor model slug updates in Token Factory.

## ADR-002: Adapter Isolation for `NVIDIA/structured-data-models` (`Kumo-Labs TLP` & `KumoTabular`)
- **Context:** `NVIDIA Kumo-Labs TLP` and `KumoTabular` are newly released (December 2026). Additionally, developers and CI runners often execute unit/Playwright tests on CPU machines before deploying `Dockerfile.cuda` to Nebius AI Cloud GPUs.
- **Decision:** Encapsulate all model loading, tokenization, and batched forward passes inside `services/gpu_worker/adapters/tabular_foundation.py`. Support `GPU_EXECUTION_BACKEND=cuda` (strict CUDA + real NVIDIA weights required in production) and `GPU_EXECUTION_BACKEND=auto` (uses CUDA + real weights if available, else falls back to a deterministic statistical/predicate engine clearly labeled `cpu-dev-fallback` in `/health` and UI badges).
- **Consequence:** Full E2E testability on any machine, clean separation of upstream PyPI/HF signatures, and transparent hardware reporting on Nebius GPUs.

## ADR-003: Single-Batch Perturbation Tensor Sweep for Counterfactuals
- **Context:** Calling an inference endpoint 40 separate times sequentially for 40 candidate interventions would add 600–1,500ms of network overhead.
- **Decision:** Prune constraint-violating actions in Python AST first, pack row $x$ plus up to 64 feasible perturbed rows $\{x \oplus a_j\}$ into a single batch request to `gpu_worker`, score in one GPU pass against the cached `GPUContextBundle`, and compute `Delta-EV` vectorially.
- **Consequence:** Interactive `<100ms` counterfactual optimization and instant What-If slider responsiveness.

## ADR-004: Read-Only DuckDB Execution Gate for Forensic Arithmetic
- **Context:** Even frontier 120B–550B LLMs occasionally miscalculate sums or ratios when reasoning purely in text tokens over multi-row context.
- **Decision:** Prohibit prose arithmetic guessing in `forensics_agent.py`. Give Nemotron read-only DuckDB SQL tools (`enable_external_access = false`), tag every query output with a `sha256` `query_hash`, and enforce a server-side post-validation check requiring every reported metric to reference a valid `query_hash` from that investigation's tool ledger.
- **Consequence:** Every dollar exposure figure and cohort count in the UI is reproducible and click-to-inspect verifiable.

## ADR-005: Server-Sent Events (SSE) + Typed REST Over Bidirectional WebSockets
- **Context:** Live operational streams push high-frequency row decisions, active-learning accuracy lifts, and GPU telemetry from server to browser, while user actions (approve, override, what-if, policy deploy) are discrete request/response mutations.
- **Decision:** Use `EventSource` SSE (`GET /api/v1/workspaces/{slug}/stream`) for server-to-client streaming and standard typed REST endpoints for mutations.
- **Consequence:** Simpler reconnection handling behind reverse proxies/CDNs, cleaner HTTP status codes & rate limiting, and zero WebSocket state desync bugs.

## ADR-006: `SIGTERM` Spot-VM Checkpoint Sync to Nebius Object Storage
- **Context:** Nebius AI Cloud Preemptible Spot GPU VMs save roughly 60%–80% on compute billing (and Nebius judges consistently reward smart Spot/Serverless economics and crash recovery, as seen in past Serverless AI Challenge winners).
- **Decision:** Persist every `GPUContextBundle` update (policy edits + active-learning anchor overrides) to S3-compatible Nebius Object Storage (RustFS locally) and register a `SIGTERM` handler in `gpu_worker` that flushes in-memory state in `<5s`, paired with `/finops` live preemption recovery simulation.
- **Consequence:** Production-grade preemption resilience and an unforgettable infrastructure demo point for Nebius judges.

---

ADR-007 onward were accepted on 2026-12-20 after the Phase 0 audit. Details and sources are in `docs/07-DECISION-LOG.md`.

## ADR-007: `Nemotron-3.5-Super-VL` Is the Primary Reasoning and Vision Model (refines ADR-001)
- **Context:** The official rules award Best Use of NVIDIA to submissions that "meaningfully use NVIDIA Nemotron 3.5 Super VL". The original resolver priority (`ultra` first for reasoning, list ending at `*super` for fast) could skip it, and nothing in the product used vision input.
- **Decision:**
  - The reasoning/forensics resolver tries `Nemotron-3.5-Super-VL` first, then other Nemotron models. This supersedes the reasoning priority in `docs/02-TECHNICAL-SPEC.md` §4.1. Discovery uses `GET /models?verbose=true`, falling back to `/models`, and matches slugs case-insensitively with `.`, `_` and `-` treated as equal.
  - Two vision uses ship: `/connect` turns a dropped screenshot or photo into a draft schema, sample anchors and policy (with 3 pre-loaded sample images); the Inspector's Forensics run sends a flagged row's Visual Evidence image to the model alongside the DuckDB tool loop.
  - Every call normalises `message.content` (`str` or list of parts) and strips `<think>...</think>` before JSON parsing. Structured extraction calls pass `extra_body={"chat_template_kwargs": {"enable_thinking": False}}`; deep forensics with thinking on uses `max_tokens >= 4096`.
  - ADR-004 still holds: numbers come only from the DuckDB ledger. The model may describe an image; it may not introduce a figure from one.
- **Consequence:** Eligible for the NVIDIA prize with a use of the model that vision actually changes. One more input type to rate-limit and size-check on a public demo. Visual Evidence images are rendered from PII-masked payloads; an image a visitor uploads in `/connect` cannot be redacted before the model sees it, so the UI states that before upload.

## ADR-008: Bind to `sdm` and Report One of Three Engine Tiers (refines ADR-002)
- **Context:** Phase 0 found the real upstream surface: PyPI `structured-data-models`, `import sdm`, `sdm.models.KumoTabular` and `sdm.models.KumoLabsTLP`, weights at `nvidia/Kumo-Tabular` and `nvidia/Kumo-Labs-Tabular-Language-Predictor`. The scaffold's model IDs do not exist. TLP is 4.21 B parameters and cannot run on the 8 GB development Mac; `KumoTabular` small can run on CPU.
- **Decision:** `tabular_foundation.py` remains the only file that imports `sdm`. It reports exactly one of three engines:
  - `kumo-tlp+kumo-tabular-large-cuda` — required when `GPU_EXECUTION_BACKEND=cuda`; hard startup error without CUDA or weights. HF revisions are pinned and `HF_HUB_OFFLINE=1` is set after cache warm-up.
  - `kumo-tabular-small-cpu` — real `KumoTabular(size="small", device="cpu")`, used under `auto` when `sdm` is installed and no GPU is present.
  - `cpu-dev-fallback` — the statistical/predicate engine, used for unit tests and CI or when `sdm` is absent.
  - Counterfactual sweeps use `fit(...)` once per context bundle and `predict(...)` per batch. Regression quantiles map to `p10`/`p50`/`p90`.
  - The CPU tier keeps the last eight fitted businesses (one on CUDA), found by the context's key (a business's comparison runs share one more place, and large fits push older ones out past 800 MB of cache, about 1.2 GB held), so businesses that play at once are not fitted again at every turn: on 2026-12-22 (Apple M2, 8 GB, 20 s each) eight at once went from 41 orders a minute and a median call of 4251 ms to 130 and 1089 ms. A kept fit is a shallow copy of the fitted model; NVIDIA documents one context per model and nothing about copies, so `structured-data-models` is pinned to 0.4.0 and `services/gpu_worker/tests/test_kept_fits.py` (`make test-gpu-kumo`) checks that kept answers equal fresh ones. The price is memory: the worker process's footprint was 427 MB idle and reached a peak of 1715 MB after eight businesses had played at once.
- **Consequence:** The local and failover tiers run a real NVIDIA model instead of a stand-in, and the badge never overstates the hardware. The two non-TLP tiers do not read policy text natively; how policy reaches them is settled at the start of Phase 2 (decision log O-3).

## ADR-009: Dual-Tier GPU Worker with 3-Second Failover
- **Context:** The hosted demo must stay reachable through 9 April 2027. A preemptible GPU VM can be reclaimed at any time, and the credit budget does not cover an on-demand GPU for four weeks.
- **Decision:** `apps/api` holds two worker URLs: a primary remote GPU worker and a secondary always-on `KumoTabular` small worker co-located with the API. `gpu_client.py` sends to the primary and switches to the secondary when a health check or request exceeds 3 seconds, then probes the primary and switches back when it recovers. Context bundles are pushed to both. `/health`, every scored decision's `engine_used`, and the top hardware badge show the engine that actually answered.
- **Consequence:** The judge URL keeps scoring when Spot capacity pauses, at visibly lower capability rather than an error page. Benchmarks and the video must state which tier produced each number.

## ADR-010: Local Development Topology on an 8 GB Apple-Silicon Mac
- **Context:** The development machine has 8 GB RAM, Podman instead of Docker, host port 5432 held by another project, and a system `python3` of 3.14.
- **Decision:** Only Postgres (host port 5433), Redis and an S3-compatible object store (RustFS; MinIO's public images can no longer be pulled) run in containers. `apps/api` and `services/gpu_worker` run natively through `uv` pinned to Python 3.12; `apps/web` runs natively. The Makefile detects `podman compose`, `podman-compose` or `docker compose`. Full-stack compose is a Phase 5 verification, not the daily loop. `make podman-tune` is provided but never run automatically, because it restarts the Podman machine and every container in it.
- **Consequence:** Fast hot reload inside the memory budget, and the other project's containers are left alone. Local topology differs from production, so the compose path needs its own check before submission.

## ADR-011: No Server-Side Connections to Visitor-Supplied Hosts in Public Mode
- **Context:** `/connect` was specified to accept a Postgres connection string. On a zero-login public demo that lets any visitor make the server open connections to arbitrary hosts (SSRF).
- **Decision:** Public mode accepts CSV/Parquet and image uploads only. Any external database URI feature is gated behind `ALLOW_EXTERNAL_DB_URI`, default `false`, and the API rejects such requests with a clear error when the flag is off.
- **Consequence:** The demo cannot be used to probe internal networks. The "connect a live Postgres table" story is shown only in self-hosted deployments.

## ADR-012: The PRD Is the Source of Truth for Seed Data
- **Context:** The starter `generate_all.py` had fewer classes, columns and levers than `docs/01-PRD.md`, five of six streams emitted two labels on a fixed pattern, and seeds had 3–6 anchors against arena budgets of up to 32. Benchmarks on that data would be trivially separable.
- **Decision:** The generator is upgraded to the PRD: full schemas and class lists, per-option lever constraints, at least 32 labelled anchors per template covering every class, stochastic noise with overlapping classes, a marked zero-day segment, at least 200 stream rows so 150 held-out rows and 32 anchors never overlap, and deterministic visual-evidence PNGs. It keeps a fixed seed and gains a `--check` mode that asserts these properties.
- **Consequence:** Arena and benchmark results mean something. Rendering a missing evidence image needs `matplotlib`; the data itself is still generated with the standard library only.

---

ADR-013 to ADR-019 record decisions taken on 2026-12-21 and 2026-12-22 UTC. Where ADR-001 to ADR-012 describe the first edition's screens, these and `docs/09` describe what is built now.

## ADR-013: One address, through the web server
- **Context:** The app has sign-in cookies and a public link. A browser that calls a second address needs cross-site cookies and two tunnels.
- **Decision:** The browser talks only to the web server, which passes `/api/v1` on to the API (a Next rewrite), in development, tests and on the public link.
- **Why:** Cookies are first-party, one tunnel is enough, and a foreign `Origin` can be refused.
- **Given up:** The web server is in the path of every call and stream, with its limits (10 MB a body). The number of proxies in front has to be set (`TRUSTED_PROXY_HOPS`), or visitors share one rate limit.

## ADR-014: Our own small LoRA trainer on Nebius AI Cloud
- **Context:** "Train your own AI" lets a visitor pick any suitable Hugging Face model. Token Factory's fine-tuning offers a fixed list of base models, and serving the result is a beta by request.
- **Decision:** `services/trainer/train.py` runs as a Nebius job in a pinned Axolotl image and the result is served by vLLM on a Nebius endpoint (`docs/09` section 9.6).
- **Why:** Any model on the list of families can be chosen, the cost is shown before spending, and the exam's answers stay with us, so code can recompute every score.
- **Given up:** We keep the script, the image versions, the watch over money and the clean-up of machines ourselves. None of it has run against the real service yet.

## ADR-015: OpenUI Lang for written screens, with our own pieces
- **Context:** "Ask for a screen" has a language model lay out a screen. A model that writes HTML or figures can write anything.
- **Decision:** The model writes OpenUI Lang using only our pieces, which wrap our charts. Every figure comes from a fixed query. A check refuses other pieces and any figure written by the model, line by line (`docs/09` section 8).
- **Why:** An old screen shows today's figures, a half-written screen can be shown safely, and no figure can be made up.
- **Given up:** The model can draw only what the pieces draw. We keep the piece library and the prompt in step (a test does), and stub two outside calls in OpenUI's packages (`apps/web/next.config.ts`).

## ADR-016: Hand-built charts instead of a chart library
- **Context:** The design requires every chart to explain itself, to be readable as a table, to move when data changes and to answer the pointer and keys (`docs/03` sections 5 and 6). The first redesign used Recharts and plain SVG together.
- **Decision:** The forms are built once in `apps/web/src/components/charts/` on SVG and CSS. Recharts was removed when nothing used it. One curve-morph file is adapted from Bklit UI (MIT, `THIRD_PARTY_NOTICES.md`).
- **Why:** One component set carries the explanation, the table, the colours and the motion rules.
- **Given up:** Every mark, scale and interaction is ours to write and test.

## ADR-017: Composio through a fixed table of four tools
- **Context:** Started fixes should reach the tools a business uses. An agent that picks tools could be steered by the text of an order.
- **Decision:** Four tools and every argument stand in one table (`services/connectors/composio.py`), called directly with `httpx`. No model chooses a tool or writes an argument. Only a public demo's own rows go out.
- **Why:** Visitor input never leaves the building, and each send can be shown in advance, word for word.
- **Given up:** Four fixed messages and no more. Composio does not enforce such a list on direct calls, so the table is the only guard; the accounts behind the key must hold nothing of value. Never run with a real key.

## ADR-018: A daily budget for language models
- **Context:** The demo needs no sign-in, and each language-model call spends the owner's credit.
- **Decision:** Each call reserves its dearest cost before it is made. Limits per UTC day: $1.00 for all calls except "Train your own AI", of which the comparison's lane may use $0.25; $2 for "Train your own AI". GPUs have a total limit that starts at $0 (`docs/09` section 12).
- **Why:** A public link cannot spend more than the owner set.
- **Given up:** After the limit these features are unavailable to everyone until 00:00 UTC, and one visitor can use it up.

## ADR-019: Next.js 16
- **Context:** React inside Next.js 15.5 can lose a page change (react/react issue 37830, vercel/next.js issue 98305). Seen on 2026-12-22 on the production build: the page change from the sign-up page to the app hung every time it was tried on 15.5.31, and did not hang on 16.5.3.
- **Decision:** `apps/web` uses Next.js 16.5.3, building with `--webpack` because our configuration is a webpack one.
- **Why:** No 15.x release had the fix.
- **Given up:** A major upgrade late in the build, with its lint configuration changes. Version 16 also keeps its connections to the API open without an idle limit, while uvicorn hangs up after 5 s: with the API busy, 4 of 750 questions on a kept connection were lost. Every server now starts with `--timeout-keep-alive 3600` (0 of 750 lost), and `test_start_commands.py` checks each start command.
