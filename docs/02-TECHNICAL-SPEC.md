# Technical specification: RowZero 3.0

How the system is built now. What each feature does, its rules and its limits are in [`docs/09-PLATFORM-SPEC.md`](./09-PLATFORM-SPEC.md), linked by section below and not repeated here. Looks and words are in `docs/03`.

Older documents cite the first edition's subsection numbers: 2.x is now section 2, 3.x section 3, 4.x section 4, 5.1 and 5.2 section 8.

## 1. Architecture

```text
browser ──> apps/web (Next.js 16) ──/api/v1──> apps/api (FastAPI) ──> services/gpu_worker ──> object storage
                                                     │
                                                     ├──> Postgres
                                                     ├──> Hugging Face (public data and model lists, no account)
                                                     └──> Nebius Token Factory, Nebius AI Cloud,
                                                          Composio, Tavily, Nebius Tracing (each only when set up)
```

- **`apps/web`**: Next.js 16 App Router, React 19, TypeScript. It serves the public site and the app, and passes `/api/v1/*` on to the API (a rewrite in `next.config.ts`). The browser talks only to this server, so cookies are first-party ([docs/09, section 2](./09-PLATFORM-SPEC.md#2-accounts)). Live updates are Server-Sent Events. Charts are our own components (ADR-016).
- **`apps/api`**: Python 3.12, FastAPI, SQLAlchemy 2.0 async. Layers: `main` → `routes` → `services` → `db` → `models`/`schemas` → `config`, checked by import-linter. A heartbeat every 60 s checks the parts, starts due workflows, puts idle demos back as they were set up and removes old records.
- **`services/gpu_worker`**: a separate process that scores rows. PyTorch and XGBoost (used by the API) cannot share a process on macOS.
- **`services/trainer`**: `train.py`, the script a rented Nebius machine runs for "Train your own AI".
- **Stores**: Postgres 16 (host port 5433); SQLite in most tests. An S3-compatible store (RustFS locally). Redis is started by the compose file and not used. Rate limits are counted in the API process.

Boundaries enforced by lint (`ruff.toml`): `openai` is imported only in `services/nebius_llm.py`, `duckdb` only in `services/forensics_sandbox.py`, `sdm` and `torch` only in `services/gpu_worker/adapters/tabular_foundation.py` (the trainer is its own program). `nebius_llm.py`, `own_ai/nebius_cloud.py`, `own_ai/bucket.py` (training files to Object Storage), `own_ai/hub.py`, `connectors/composio.py`, `web_research.py` and `trace_export.py` under `apps/api/app/services/` hold the outside calls.

## 2. Scoring worker

`tabular_foundation.py` picks one of three engines, and every answer names the one that gave it (`engine_used`, ADR-008):

| Engine | When | Reads the rules in words |
|---|---|---|
| `kumo-tlp+kumo-tabular-large-cuda` | `GPU_EXECUTION_BACKEND=cuda`, or `auto` on a machine with CUDA and the package; `cuda` fails at start without them. Never run | yes |
| `kumo-tabular-small-cpu` | `auto` with `structured-data-models` installed and no CUDA | no |
| `cpu-dev-fallback` | `auto` without it (tests, `make worker`) | no |

On the two CPU engines a parser turns thresholds, named category values and "mentions" phrases of the rules into 0/1 columns (`adapters/policy_predicates.py`); a sync reports the clauses it could not apply.

`kumo-tabular-small-cpu` keeps the last eight fitted businesses; the other two engines keep one (ADR-008). A request says in `X-Wait-S` how many seconds its caller waits; if scoring, a sync or `fit-predict` has not had its turn by then, nothing is done and the answer is 503. A removal always happens.

The contract is `services/gpu_worker/contracts.py`, with the API's copy in `apps/api/app/schemas/gpu.py` (a test compares them). Unknown keys are rejected.

| Route | Does |
|---|---|
| `GET /health` | engine, device, stored workspaces, checkpoint store |
| `POST /context/sync` | takes a bundle (rules, examples, classes, column kinds); `?persist=false` keeps it in memory only |
| `GET /context`, `DELETE /context/{id}` | list and drop held bundles |
| `POST /score` | 1 to 128 rows; 404 without a bundle, 409 for a stale one (the API syncs and retries once) |
| `POST /fit-predict` | used by the Model workshop: fits on the rows sent, keeps nothing |
| `POST /preemption/simulate` | flushes, forgets and reloads every bundle, and reports the time |

Bundles are saved as `contexts/<workspace_id>.json` in the object store and written again on `SIGTERM`. Every route but `/health` needs `Authorization: Bearer $WORKER_TOKEN` when that setting is set.

The API can hold a second worker (`GPU_WORKER_FALLBACK_URL`). It is tried when the first fails by transport or 5xx, and the first is tried again after 30 s (`services/gpu_client.py`, ADR-009).

## 3. Scores and prices

**Fixes.** For a risky order the API builds every allowed change of one or two levers, drops those whose constraint fails, keeps the 64 cheapest, and scores them with the unchanged row in one batch (`services/counterfactual.py`, `scoring.py`). For a change `a`:

```text
gain(a) = (P_safe(row with a) - P_safe(row)) * value_at_risk - direct_cost(a) - friction_rate(a) * value_at_risk
```

The best three with a gain above zero are kept, ties to the cent going to the lower total cost. Constraints are read by a small `ast` evaluator, never `eval`.

**Unusual rows** (`adapters/ood_sentinel.py`): `0.65 * distance + 0.35 * entropy`, where distance is a median/IQR z-score against the enabled examples. A far row that the model is certain about scores at most 0.65, under the default line of 0.78. This score does not pick out the seeded new-rule rows (decision log O-16).

**Who decides** (stop switch, then rules, then mode and limit): [docs/09, section 4](./09-PLATFORM-SPEC.md#4-deciding-and-doing).

## 4. Language models

`nebius_llm.py` checks that `NEBIUS_BASE_URL` is an https address on `nebius.com` or `nebius.cloud`, asks Token Factory for its model list and picks:

- **fast**: `NEBIUS_FAST_MODEL_ID`, else Nemotron 3.5 Lightning, then other Nemotron models. Written screens, instructions and written examples of an own AI, its goal check, the comparison's language-model lane.
- **reasoning**: `NEBIUS_REASONING_MODEL_ID`, else Nemotron 3.5 Super VL, then other Nemotron models. The order report, a table from a picture, the second AI that judges written answers.

Without a key `/health` says not connected and these features say why. Every call is counted against a daily dollar limit ([docs/09, section 12](./09-PLATFORM-SPEC.md#12-limits)).

**The order report** (`forensics_agent.py`, `forensics_sandbox.py`). Recent orders and examples are copied, masked, into an in-memory DuckDB with outside access off and settings locked. Each query runs a single `SELECT` statement with limits of 200 rows, 5 s and 12 queries per report. Each reported metric must name a query that ran and match its result at the displayed precision, including its sign. In prose, figures can also come from the decision facts. A result of −200 supports `-$200` and `($200)`, never `+$200`. Unsupported prose gets one retry before it is withheld. This check establishes numeric support only. It cannot verify the meaning of a sentence, and misses numbers written as words or with a suffix (`3.1k`). For written screens see [docs/09, section 8](./09-PLATFORM-SPEC.md#8-screens-written-by-ai).

## 5. Tables

`apps/api/app/models/entities.py`. Tables are created at start (`create_all`); there are no migrations.

| Area | Tables |
|---|---|
| Accounts | `teams`, `users`, `sign_in_sessions`, `invites`, `guest_visits` |
| Businesses and their data | `workspaces`, `policies` (versioned), `anchor_rows` (labelled examples), `workspace_rows` (other rows, masked) |
| Orders and actions | `stream_decisions`, `automation_rules`, `connected_apps`, `deliveries`, `practice_orders`, `outside_calls` |
| Record and health | `activities`, `spans`, `health_samples` |
| Comparisons and demo | `arena_runs`, `demo_seeds` |
| Screens, workshop, workflows | `saved_screens`, `data_versions`, `trained_models`, `workflows`, `workflow_runs` |
| Own AI | `own_ais`, `own_examples`, `own_models`, `rentals`, `hub_accounts` |
| Web search | `web_finds`, `web_answers` |

## 6. Routes

All under `/api/v1`, one module each in `apps/api/app/routes/`. Request and response shapes are in `apps/api/app/schemas/` and in the snapshot `apps/web/src/lib/api/openapi.json` (`make gen-api-types`; a test fails when it is stale). Who may see what: [docs/09, section 1](./09-PLATFORM-SPEC.md#1-rules-for-everything-here).

| Area | Routes | Described in |
|---|---|---|
| Health, recovery drill | `GET /health`, `POST /finops/simulate-preemption` | section 2 |
| Accounts and team | `/me`, `/auth/*`, `/team*`, `/invites/{token}` | [docs/09 §2](./09-PLATFORM-SPEC.md#2-accounts) |
| Businesses | `GET/POST /workspaces`, `GET/DELETE /workspaces/{slug}`, `GET …/decisions`, `POST …/ingest`, `PUT …/policy`, `PATCH …/anchors/{id}`, `POST …/score`, `…/what-if`, `…/stream/control`, `GET …/stream`, `POST …/arena/run`, `GET …/arena/runs` | section 7 |
| Orders | `GET /decisions/{id}`, `POST …/approve`, `…/decline`, `…/feedback`, `…/forensics`, `…/lookup`, `GET …/messages`, `…/run` | [docs/09 §4](./09-PLATFORM-SPEC.md#4-deciding-and-doing), [§10](./09-PLATFORM-SPEC.md#10-outside-apps-web-search-and-nebius-tracing) |
| Figures | `GET …/insights`, `POST …/why`, `GET …/query/{tool}` | [docs/09 §5](./09-PLATFORM-SPEC.md#5-figures-behind-the-charts) |
| Automations | `…/automations*`, `…/stop`, `…/restore` | [docs/09 §4](./09-PLATFORM-SPEC.md#4-deciding-and-doing) |
| Connected apps, found pages | `…/apps*`, `…/deliveries`, `/deliveries/{id}/retry`, `…/practice-orders`, `…/news*` | [docs/09 §10](./09-PLATFORM-SPEC.md#10-outside-apps-web-search-and-nebius-tracing) |
| Record | `/activity`, `/activity.csv`, `/notifications*`, `/runs/{trace_id}`, `/observability`, `/parts` | [docs/09 §3](./09-PLATFORM-SPEC.md#3-the-record) |
| Model workshop | `…/data`, `/data-versions/{id}.csv`, `…/models*`, `/models/{id}/predict`, `…/fix-plan` | [docs/09 §6](./09-PLATFORM-SPEC.md#6-the-model-workshop) |
| Workflows | `…/workflows*`, `…/workflow-runs`, `/workflow-runs/{id}*` | [docs/09 §7](./09-PLATFORM-SPEC.md#7-workflows) |
| Screens | `…/screens*`, `/screens/{id}` | [docs/09 §8](./09-PLATFORM-SPEC.md#8-screens-written-by-ai) |
| Own AI, Hugging Face, spending | `…/own-ai`, `/own-ai/*`, `/own-examples/{id}`, `/own-models/{id}/claim`, `/hub/*`, `/team/hugging-face`, `/spending*` | [docs/09 §9](./09-PLATFORM-SPEC.md#9-train-your-own-ai) |
| Pictures | `/assets/evidence/*`, `/assets/connect_samples/*` | section 8 |

(`…` stands for `/workspaces/{slug}` or the resource before it.)

## 7. Behaviour shared by routes

- Status codes: 401 wrong sign-in, 403 not allowed or a foreign `Origin`, 404 unknown or not yours, 409 conflict, 413 body too large, 422 refused input, 429 with `Retry-After`, 502 an unusable answer from the worker or model, 503 a part is not there.
- Streams: `GET /workspaces/{slug}/stream` sends the events listed in `STREAM_EVENTS` (`schemas/api.py`); one replay per business is shared by every viewer. Comparisons and written screens stream their own events.
- **Upload limit: 9 MB** for a file and 4 MB for a picture. Request bodies over 10 MB (multipart) or 1 MB (other) get 413. All limits: [docs/09, section 12](./09-PLATFORM-SPEC.md#12-limits).
- The client address for rate limits is the socket's, unless `TRUSTED_PROXY_HOPS` says how many proxies stand before the web server.

## 8. Data

**Replay.** When a demo's 200 replay rows run out, the same rows come again under new order numbers (`services/replay_rows.py`).

**Uploads** (`services/profiler.py`): CSV or Parquet, at most 100,000 rows and 200 columns. Columns are typed as id, timestamp, free text, categorical or numeric. A column where half the values are an email, phone, US social security or card number is masked, and the same patterns are replaced inside other text cells. A masked value is a keyed hash (`PII_HASH_SECRET`), so equal values stay equal. A picture cannot be masked before the model reads it, and the page says so.

**Seed data** (`datasets/templates/`): six made-up businesses, fixed seed 20270311, each with 32 examples, 40 validation, 200 replay and 150 test rows, the last part of the last two under a new rule. `make seed-check` regenerates and compares them. At start the API loads them when the database is empty.

**Seed file** (`datasets/templates/generated/<slug>.json`, contract `apps/api/app/schemas/seed.py`, unknown keys rejected):

- `slug`, `name`, `id_column`, `target_column`, `regression_column` (may be null), `value_at_risk_column`, `free_text_column`, `pii_columns`
- `classes`, `safe_classes`, `class_descriptions`, `column_descriptions`, `natural_language_policy`
- `controllable_levers`: per column, the options with `value`, `direct_cost_usd`, `friction_rate`, `constraint_expr`
- four separate splits: `anchors` (32), `validation` (40), `stream` (200), `holdout` (150)
- `zero_day`: `description`, and where the new rule starts in the replay (`stream_start`) and the test rows (`holdout_start`)
- `evidence`: the pictures tied to flagged replay rows

**Demo week** (`make demo-seed`): [docs/09, section 11](./09-PLATFORM-SPEC.md#11-the-demos-week).

## 9. Settings

Read from the environment and the repository's `.env` (`apps/api/app/config.py`). `.env.example` explains each. Every outside part that needs a key or an account is off while its settings are empty. Hugging Face is not one of them: public data sets and model lists are read without an account, the two ready-made projects are fetched at start, and a connected account is needed only for private or gated things.

| Group | Settings |
|---|---|
| Token Factory | `NEBIUS_API_KEY`, `NEBIUS_BASE_URL`, `NEBIUS_FAST_MODEL_ID`, `NEBIUS_REASONING_MODEL_ID`, `LLM_SPEND_LIMIT_USD_PER_DAY`, `ARENA_SPEND_LIMIT_USD_PER_DAY`, `LLM_INPUT_USD_PER_MTOK`, `LLM_OUTPUT_USD_PER_MTOK` |
| Nebius AI Cloud (own AI) | `NEBIUS_PROJECT_ID`, `NEBIUS_REGION`, `NEBIUS_INSTALLATION`, a service account (`NEBIUS_SERVICE_ACCOUNT_ID`, `NEBIUS_PUBLIC_KEY_ID`, `NEBIUS_PRIVATE_KEY_PATH`) or `NEBIUS_IAM_TOKEN`, `NEBIUS_BUCKET_ID`, `NEBIUS_BUCKET_NAME`, `NEBIUS_S3_KEY_ID`, `NEBIUS_S3_SECRET`, `GPU_SPEND_LIMIT_USD`, `TOKEN_SPEND_LIMIT_USD_PER_DAY`, `SECRETS_KEY` |
| Outside apps | `COMPOSIO_API_KEY`, `ORDER_SHEET_ID`, `TODO_REPO`, `CALENDAR_ID`, `CHAT_CHANNEL`, `OUTSIDE_SENDS_PER_HOUR`, `OUTSIDE_SENDS_PER_DAY`, `TAVILY_API_KEY`, `NEBIUS_TRACING_KEY` |
| Scoring worker | `GPU_WORKER_URL`, `GPU_WORKER_FALLBACK_URL`, `WORKER_TOKEN`, `GPU_TIMEOUT_S`; in the worker `GPU_EXECUTION_BACKEND`, `S3_*` |
| Database and data | `DATABASE_URL`, `POSTGRES_PASSWORD`, `DATASETS_DIR`, `PII_HASH_SECRET` |
| Public link | `PUBLIC_DEMO_MODE`, `RATE_LIMIT_*`, `TRUSTED_PROXY_HOPS`, `CORS_ORIGINS`, `AUTO_START_CEILING_USD`, `ALLOW_EXTERNAL_DB_URI`, `HEARTBEAT_S` |
| Cost figures (0 = not priced) | `WORKER_HOURLY_USD`, `API_HOURLY_USD` |
| Web build | `API_PROXY_TARGET`, `SITE_URL`: both are read when the web app is built |

## 10. Running it

`docker-compose.yml` runs web, API, worker (CPU image), Postgres, Redis and the object store, and opens only the web port (3000) to other machines. `docker-compose.nebius-gpu.yml` runs the worker alone on a GPU machine and requires `WORKER_TOKEN`; it has not been run there. Commands: the `Makefile` and `docs/04`.
