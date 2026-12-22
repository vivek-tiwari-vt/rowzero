# Platform specification: Stage A

Approved 2026-12-21 UTC. What the product does beyond scoring orders, written before the code. The shapes are in `apps/api/app/schemas/`; the tables in `apps/api/app/models/entities.py`. Looks and words: `docs/03`. Order of work: `docs/08`.

## 1. Rules for everything here

1. **No sign-in is ever needed.** A visitor with no cookie can open every page of the six demo businesses and use every button on them. An end-to-end test proves it.
2. **Access is checked in one place, `services/access.py`:** `can_see(workspace, viewer)`. Three loaders use it and nothing else loads by address: `get_workspace(session, slug, viewer)`, `get_decision(session, id, viewer)` and `get_owned(session, Table, id, viewer)` for every other row with a `workspace_id` (rules, deliveries, models, data versions, workflow runs, screens). A business without an owner is a public demo. Any other is found only by its team or by the browser that added it; everyone else gets 404, never 403. One test walks every route that takes an id or a slug, as a second browser, and expects 404; it reads the routes from the app, so a new one cannot be forgotten.
   Lists without a business (`/activity`, `/notifications`, `/observability`, `/runs/{trace_id}`) cover the businesses the viewer can see, their own team's lines, and lines that belong to no business (health, request timings), which hold no row ids and no names.
3. **Permissions** are `PERMISSIONS` in `schemas/accounts.py`. A route that changes something names the permission it needs with one dependency, `needs("approve")`. A guest's permissions apply on public demos and on what their browser added.
4. **Every change writes one activity line** in the same transaction as the change.
5. **Nothing is sent or claimed that did not happen.** A missing key gives the state `needs_key`, never a fake success.
6. **Personal details never enter** activity lines, spans, messages to apps, logs, or what a model learns from. Rows are stored masked already; an error text is cut to its first 200 characters.
7. **Limits on a public link:** sign-in and sign-up 20 per 15 minutes per address; model and workflow runs 30; written screens 20. One workflow run at a time per business, one training at a time in the whole process.
8. New tables only through `create_all`; the demo database is rebuilt, not migrated.
9. **Shared demos stay usable.** Whatever a visitor does, no rule, limit or workflow starts a fix by itself that costs more than `AUTO_START_CEILING_USD` (500). `POST /workspaces/{slug}/restore` puts a demo business back as it was seeded: rules, limit, mode, stop switch, workflows, apps, live models, examples and added corrections (its orders and record stay). The heartbeat does the same when nobody has changed that business for 60 minutes.
10. **Time is an argument.** The heartbeat, schedules and expiry take a clock; tests run with the heartbeat off and call one beat with a chosen time.
11. An event is published only if it is listed in `STREAM_EVENTS`, added in the same change (`activity_added`, `workflow_step`, `decision_updated`).

## 2. Accounts

- `scrypt` from the standard library (n=2^14, r=8, p=1, 16-byte salt), stored as `scrypt$n$r$p$salt$hash`, compared in constant time, computed in a thread. An unknown email takes the same time and gives the same message as a wrong password.
- Session cookie `rz_session`: 32 random bytes, only the SHA-256 stored; `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when the request came over https; 14 days. Guest cookie `rz_guest`: same form, one year, set on a guest's first change, not on reading.
- `Viewer(kind, user, team, guest_hash)` comes from one dependency and never raises.
- State-changing requests whose `Origin` is foreign are refused (403). Own means: the host in `X-Forwarded-Host` (set by the web server's proxy), else `Host`, or one of `CORS_ORIGINS`. No `Origin` header is allowed (scripts, tests). Lax cookies plus this check are the cross-site defence.
- Browsers reach the API only through the web server's address (`/api/v1`, a Next rewrite), in development, tests and on the public link, so cookies are first-party. "Over https" is the first value of `X-Forwarded-Proto`, else the request's own scheme.
- `TRUSTED_PROXY_HOPS` is 1 behind the web server and 2 behind ngrok and the web server; otherwise all visitors would share one address and one limit. The end-to-end tests sign in through the web server.
- Sign-up creates a team with the user as admin. Signing up or in moves the businesses and screens this browser added into the team.
- Try a ready-made team: creates a demo team with three members (admin, approver, viewer; no passwords, addresses under `example.com`), signs in as the admin. `switch` works only inside a demo team. Demo teams older than 24 hours are removed with what they own by the heartbeat.
- An invite is a link shown once, valid 7 days, single use. The last admin cannot leave, be removed or be given another role. Removing a member or changing a password ends their other sessions.
- Account deletion asks for the password, removes the user and sessions; the last member's team goes with its businesses. Activity lines stay with no name.

| Method and address | Body → answer |
|---|---|
| `GET /me` | → `Me` |
| `POST /auth/sign-up`, `/auth/sign-in`, `/auth/join`, `/auth/try-team`, `/auth/switch` | → `Me` |
| `POST /auth/sign-out` | → `Me` (guest) |
| `PATCH /me` `ProfileUpdate`, `POST /me/password` `PasswordChange`, `DELETE /me` | → `Me` |
| `GET /me/sessions`, `DELETE /me/sessions/{id}`, `DELETE /me/sessions` (all others) | → list of `SessionOut` |
| `GET /team`, `PATCH /team`, `POST /team/invites`, `DELETE /team/invites/{id}` | → `TeamOut` / `InviteCreated` |
| `PATCH /team/members/{id}` `RoleChange`, `DELETE /team/members/{id}` | → `TeamOut` |
| `GET /invites/{token}` | → `InvitePreview` |

## 3. The record

**Activity.** `services/activity.py: record(session, kind, actor, workspace=None, decision=None, trace_id=None, **details)`. Details hold figures and stored names, never sentences; the web turns a kind and its details into words. After commit the line is published as `activity_added`.

**Notifications** are the activity lines whose kind is in `NOTIFY_KINDS`, that the viewer may see, without their muted kinds. Unread: newer than `notifications_seen_at`; a guest sends `since` from the browser's storage.

**Runs and steps.** `services/tracing.py` holds a recorder: `with recorder.run("check_order", part="api", ...)` opens a run, `with recorder.step("ask_model", part="model") as step: step.set(rows=1)` times a step inside it, using a context variable so nested code needs no extra argument. Steps are kept in memory and written in batches every second and on shutdown, and before any read of runs. An error is recorded and raised again. The id is sent to the worker as `X-Trace-Id` and is on every log line. Kept: 7 days, at most 50,000 steps.

One order records: `check_order` › `hide_details`, `load_rules`, `ask_model` (with `model_compute` from the worker's own time), `price_fixes`, `check_limits`, `save`, `send_to_app`.
Every call to a language model records `ai_call`: model, role, tokens, milliseconds, cost when a price is set, finish reason. Prompts and answers are not stored.
Every API request records `api_request` (route pattern, method, status), except streams and assets.

**Health.** A heartbeat every 60 s asks each part (database, model worker, Token Factory when a key is set, object store through the worker) and stores a sample; a change of state writes `part_down` or `part_up`. "Slow" is over 1 s. The heartbeat also starts due workflows and removes old records.

**Logs.** One JSON object per line on standard output: time in UTC, level, message, trace id, route, status, ms.

| `GET` | → |
|---|---|
| `/activity?workspace&kind&before&limit` , `/activity.csv` (same filters) | `ActivityPage` |
| `/notifications?since`, `POST /notifications/seen` | `NotificationList` |
| `/decisions/{id}/run`, `/runs/{trace_id}` | `RunOut` |
| `/observability?hours&workspace`, `/parts` | `ObservabilityOverview`, list of `PartOut` |

## 4. Deciding and doing

**Order of authority** for a risky order that has a fix: the stop switch → the first enabled automation rule whose conditions all hold → the mode and the limit. `decided_by` says which. A rule can start a fix above the limit, because a person wrote it; it can never start one while stopped or while the mode is "only watches".

`services/automations.py: decide(evaluation, rules, policy, is_stopped)` is a pure function with property tests: first match wins; a disabled rule never matters; stopped never starts; adding a rule at the end never changes orders an earlier rule matched.

**Approving** is a conditional update (`WHERE execution_status IN (...)`) so two clicks act once; the second gets 409. Declining is the same with `declined`.

**Doing.** A started fix writes one `Delivery` per app that is on, in the same transaction, then sends after commit. The unique key (decision, app) makes a repeat harmless. A send that timed out is `unsure` and is never retried by itself. Failed: 3 tries, 1, 4 and 16 s apart, then a person's button.

**Apps** (`services/connectors/`, one module each, one registry):

| App | Now | Later |
|---|---|---|
| `practice_orders` | on by default, writes `PracticeOrder` | |
| `order_sheet`, `todo_list`, `calendar`, `chat` | `needs_key`; `GET /decisions/{id}/messages` shows the exact text each would get | through Composio (stage C) |
| `nvidia_tabular` (worker), `token_factory`, `object_store` | real state from health | |
| `decision_model` | `needs_key`: needs an NVIDIA GPU | NVIDIA Nemotron 3.5 Decision on a Nebius GPU, if the owner allows it |
| `web_research` | `needs_key` | Tavily (stage C) |
| `tracing_export` | `needs_key` | Nebius Tracing (stage C) |

`decision_model` is a row that says "Not connected" and why; no client is built yet. NVIDIA Nemotron 3.5 Decision 8B (released 2026-12-15) picks between options and answers yes or no with a score. It needs an NVIDIA GPU with about 17 GB free, was not found on Token Factory, and would be a language model outside Token Factory, which rule 2 of `CLAUDE.md` reserves for the owner to allow. If allowed: served by vLLM on the Nebius GPU at `/v1/systemone`, as a second opinion beside our recommendation, never able to start a fix, its confidence labelled as not a calibrated chance (its model card says so).

| Method and address | |
|---|---|
| `GET/POST /workspaces/{slug}/automations`, `PUT …/automations/order`, `POST …/automations/try` | rules, `AutomationPreview` |
| `PATCH/DELETE /automations/{id}` | |
| `PUT /workspaces/{slug}/stop` `StopSwitch` | → `WorkspaceSummary` |
| `POST /decisions/{id}/approve`, `/decline`; `GET /decisions/{id}/messages` | |
| `GET /workspaces/{slug}/apps`, `PUT …/apps/{app}` `AppSwitch`, `GET …/deliveries`, `POST /deliveries/{id}/retry`, `GET …/practice-orders` | |

## 5. Figures behind the charts

`GET /workspaces/{slug}/insights` → `Insights`, over every stored decision. Computed in Python from one query so SQLite and Postgres agree. Checked by property tests: flow totals equal orders at every stage; shares add up to one; `worth_so_far_usd` ends at the KPI total.

`GET /workspaces/{slug}/query/{tool}` with the tool's own validated parameters → `QueryResult`. Read only. These are the only sources of figures for written screens.

## 6. The model workshop

**What it is for.** Turn the orders a business already has into better models, by itself, and put the winner to work with one click.

**Why it is worth it,** measured on an 8 GB Apple M2, CPU only, 2026-12-21, macro-F1 on 150 exam rows. The NVIDIA model needs no training, only more examples to read:

| Examples | Hospital, NVIDIA KumoTabular small | Shipping, same | Shipping delay, average miss in hours |
|---|---|---|---|
| 32 | 56 | 57 | 4.1 |
| 72 | 71 | 76 | 3.9 |
| 132 | 75 | 79 | 3.7 |
| 192 | 76 | 79 | 3.5 |

With 132 examples the best other family reached 76 and 83, and a random forest missed the delay by 4.2 hours. Neither side always wins, so the product tests instead of assuming. Reading 192 examples takes 0.5 to 0.9 s, one answer 70 to 150 ms.

### 6.1 Jobs

| Job | Question | Contenders | Score (0 to 100) |
|---|---|---|---|
| `problem` | Which problem is it? | NVIDIA KumoTabular, logistic regression, random forest, extra trees, XGBoost, nearest neighbours, a blend of the best three | macro-F1 |
| `amount` | How much will it be? (tables with an amount) | NVIDIA KumoTabular, ridge, random forest, XGBoost | 100 × (1 − average miss ÷ average miss of always saying the middle), not under 0 |
| `new_kind` | Is this unlike anything seen before? | nearest rows, local density, isolation forest | hide one problem at a time; how often its rows look odder than known ones (AUROC × 100) |
| `column` | Any column the visitor picks | as `problem` for names, as `amount` for numbers | same |

Not built, because measured: a model that predicts the live model's mistakes. On the six datasets it did no better than the certainty already shown (AUROC of a logistic model against plain certainty: 0.73/0.69, 0.72/0.75, 0.84/0.94, 0.79/0.75, 0.70/0.74, 0.77/0.83; one run, 132 learning rows, 150 exam rows).

### 6.2 Rows

- **Learn from:** examples that are switched on, corrections, and earlier orders whose outcome is now known (replayed stream rows with a known label), plus the checking rows when a separate exam exists.
- **Exam:** the holdout rows, or the checking rows of an uploaded table. Never used to fit, clean, make rows, choose a family or tune. Only the winner and the live model sit it.
- **Columns:** the policy's feature columns, as the live model gets them. The free-text note is left out for trained models; the NVIDIA model reads what it reads today. For a `column` job the picked column is removed from the inputs, and so are the outcome columns.
- **Checks:** exact copies (removed), copies of an exam row (removed), missing answers (removed), near copies, numbers far outside the rest, doubtful answers, rare problems (all flagged and kept). A doubtful answer is one where out-of-fold chances for the given answer are under that answer's average and another answer is over its own (confident learning). Doubtful rows are never removed by themselves.

### 6.3 Made-up rows

Per problem: ranks of the number columns joined by a shrunk Gaussian copula, values read back from the real column's own range; other columns copied from a random real row of the same problem. No value outside the problem's own range, no unseen category. Fixed seed.

With a Token Factory key there is a second method: Nemotron writes rows from a sentence ("a new kind of fraud where…"); each is checked against the table's columns, kinds and ranges, and a person looks before it is used.

Every batch is judged: column shape (1 − KS distance, or 1 − total variation), pairs of columns, whether a model can tell real from made-up (AUROC), exact copies, and the score with and without. Inside a check fold, rows are made up only from that fold's training part. **Made-up rows are used only where they raised the score.** In a first measurement on five of the six datasets (five families, 72 to 192 real rows) they raised the exam score in about two out of three cases and lowered or left it in the rest.

### 6.4 Training, picking, exam

- Repeated stratified five-fold checks, two rounds, fixed seed; fewer folds when a problem is rare. Everything that learns from data (filling, scaling, encoding, making rows) happens inside the fold.
- Pick: highest average; within one point the simpler and faster family wins (order of the table above, after NVIDIA).
- The exam uses the same `lane_metrics` as "Does it work?". `amount` and quantiles: the low and high ends are the 10th and 90th percentile of out-of-fold misses around the answer.
- Verdict against the live model on the same exam rows: 2,000 paired resamples; `better` when the chance of a higher score is at least 80%, `worse` at 20% or under, else `same`. A problem the live model finds at least 30% of and the new one never finds is listed in `lost_problems`.
- `finish_alone` (the visitor's choice, off by default) puts a model live only when the verdict is `better` and `lost_problems` is empty. Otherwise the run asks, with the reasons.
- The same exam rows are used by every run, so many runs would slowly overfit to them. The page says how many models have sat it.

**The NVIDIA model as a contender** runs in the worker, never in the API (`CLAUDE.md` rule 3; PyTorch and XGBoost cannot share a process on macOS). One new worker address, `POST /fit-predict`: `{task: "classification" | "regression", column_kinds, rows, answers, ask, natural_language_policy}` → `{classes, chances}` or `{p10, p50, p90}`, and `ms`, `engine_used`. It keeps nothing, uses a second engine of its own made on first use, and its own lock, so checks never disturb the model that is answering live orders. At most 400 rows to read and 200 to answer; its own 60 s limit. The CUDA tier passes the policy text and descriptions as the live path does. The fallback engine answers it too, so tests need no `sdm`. NVIDIA gets one round of five checks where the others get two, and the page says so.

### 6.5 Going live

- `POST /workspaces/{slug}/models/live` `GoLive` → `ModelsOut`: one transaction; the old one becomes `past`; writes `model_went_live`. Putting a past model back is the same call.
- `services/workshop/live.py: LiveScorer` has `score(bundle, rows, persist)` like `GpuClient` and replaces it only where an order, a what-if or a sweep is scored. Syncing, health and the recovery drill keep talking to `GpuClient`. It is made once per request from the live models at that moment, so an order and its what-if copies are always answered by the same models.
- It answers the jobs that have a live trained model itself and asks the NVIDIA worker for the rest. When none is needed from the worker, the worker is not called and orders are scored even while it is down. `engine_used` names what answered "which problem" (`trained:random_forest:v3`); the time is the wall time of all parts together; steps name each part.
- **The NVIDIA model reads one set of rows.** Its live rows are those of its live data version, else the examples that are switched on, plus corrections made since. It answers "which problem" and "how much" from that one set, so putting an NVIDIA model live for one job sends any NVIDIA model of another data version, live for the other job, back to `past`.
- A live trained model whose problems are no longer all in the policy steps down to the NVIDIA model, with a line in the record.
- The odd-order score of a trained `new_kind` model is scaled so that the policy's own line means "odder than 95% of known orders".
- A model is fitted from its data version and its recipe, with a fixed seed, and kept in memory; there is no model file to unpickle. The fingerprint (hash of rounded exam answers) is checked after a refit; a difference is written to the record.
- **A correction** is stored as an example at once. The NVIDIA model reads its rows when it answers, so it uses the correction from the next order on, and the reply shows the score before and after, as today. A trained model never changes after its exam: the correction waits for the next run, and the reply says so (`FeedbackResponse.applies`: `now` or `next_run`).
- The Arena keeps its own fixed lanes and is not affected.
- `POST /models/{id}/predict` answers one row with any tested model: the "Try it" form, and a small API of its own for a `column` job.

| Method and address | |
|---|---|
| `GET /workspaces/{slug}/data`, `GET /data-versions/{id}.csv` | `DataOut` |
| `GET /workspaces/{slug}/models`, `POST …/models/live`, `POST /models/{id}/predict` | |
| `POST /workspaces/{slug}/fix-plan` `{budget_usd}` | `FixPlan` |

### 6.6 NVIDIA and Nebius, today and with a GPU

| Part | On this laptop | On a Nebius GPU |
|---|---|---|
| KumoTabular (`structured-data-models`) | small, on CPU, always a contender | large, plus Kumo-Labs TLP reading the policy |
| Best set of fixes within a budget | SciPy's HiGHS solver | the same problem given to NVIDIA cuOpt (needs a GPU; not built until there is one) |
| Nemotron on Token Factory | rows from a sentence, screens, explanations: needs a key | same |
| Nemotron 3.5 Decision | not connected (needs an NVIDIA GPU) | second opinion on fixes, if the owner allows a language model outside Token Factory |

Looked at and left out: NeMo Curator (text, image and video only, no tables), NeMo Safe Synthesizer (needs 1,000 or more rows and an A100), Data Designer (its AI columns use its own client, not the OpenAI SDK; sends usage data by default), SDV, CTGAN and copulas (Business Source License), TabFM, TimesFM 3 and Causilo (non-commercial weights), Token Factory fine-tuning (no Nemotron base model on offer).

## 7. Workflows

`services/workflows/`: `engine.py` runs an ordered list of steps; each step is one async function `step(context) -> facts`. The run row is saved after every step and published as `workflow_step`, so a page opened halfway shows the truth. A restart marks unfinished runs `failed` with the reason.

| Workflow | Steps | Default |
|---|---|---|
| `improve_models` "Keep my models fresh" | collect → clean → make rows → train → compare → final exam → trial on past orders → go live → report | on; asks before going live; starts after 10 corrections |
| `clear_queue` "Work through the waiting list" | find waiting → plan within a budget → start the fixes → report | on; asks |
| `health_round` "Check that everything works" | parts → score on the checking rows against last time → recovery drill → report | on; every 6 hours, demo businesses only by button |

- Started by a button, a number of corrections or orders, a schedule, or another workflow (`health_round` starts `improve_models` when the score fell by 5 points or more).
- The last acting step asks (`needs_you`) unless `finish_alone`. `POST /workflow-runs/{id}/answer` continues or stops it.
- The stop switch: no workflow starts fixes or puts a model live while stopped; it ends as `needs_you`.
- `clear_queue` maximises the summed worth under the budget, one fix per order (a small integer program). It never picks a fix that costs more than it is worth. Property tests: within budget, never worse than taking orders as they came, never worse with a larger budget.

| Method and address | |
|---|---|
| `GET /workspaces/{slug}/workflows`, `PUT …/workflows/{kind}` `WorkflowUpdate`, `POST …/workflows/{kind}/run` `WorkflowStart` | |
| `GET /workspaces/{slug}/workflow-runs`, `GET /workflow-runs/{id}`, `POST /workflow-runs/{id}/answer` | `WorkflowRunOut` |

**Facts each step reports** (the web relies on these keys):
`collect_rows` {example, correction, known_outcome, exam} · `clean_rows` {kept, removed, flagged, by_check} · `make_rows` {rows, method, told_apart, used} · `train_models` {jobs, families, fits, done, total} · `compare_models` {picked: [{job, target, family, score, runner_up, runner_up_score}]} · `final_exam` {results: [{job, target, new, live, outcome, chance_better}]} · `trial_run` {orders, same, changed, right_before, right_after} · `go_live` {live: [{job, target, model_id, family, number}], kept: [{job, target, reason}]} · `find_waiting` {waiting, at_stake_usd} · `plan_fixes` {`FixPlan`} · `start_fixes` {started, skipped, cost_usd, worth_usd} · `check_parts` {parts: {part: state}} · `check_score` {score, last_score, change} · `test_recovery` {recovery_ms, zero_loss} · `report` {ms, summary: kind-specific figures}.

## 8. Screens written by AI

- The model writes OpenUI Lang, a layout; every figure comes from `query/{tool}`. A program is checked before it is shown or stored: only known components, only the listed tools, no `Mutation`, at most 8,000 characters.
- `POST /workspaces/{slug}/screens/write` streams `SCREEN_EVENTS`. Without a Token Factory key it answers 503 with the reason, and the page offers the prepared examples and the chart builder, which need no key.
- The component list is built from the chart kit in `src/components/ask/openui/`. Its prompt is generated by a script into `apps/api/app/prompts/screen_writer.txt`; a test fails when the two differ.
- `GET/POST /workspaces/{slug}/screens`, `DELETE /screens/{id}`.
