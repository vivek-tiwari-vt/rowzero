# Platform specification: Stage A

Approved 2026-12-21 UTC. What the product does beyond scoring orders, written before the code. The shapes are in `apps/api/app/schemas/`; the tables in `apps/api/app/models/entities.py`. Looks and words: `docs/03`. Order of work: `docs/08`.

## 1. Rules for everything here

1. **No sign-in is ever needed.** A visitor with no cookie can open every page of the six demo businesses and use every button on them, with one exception: buttons that rent a GPU (section 9) are shown, switched off, with the reason beside them, because they spend the owner's money. An end-to-end test proves both.
2. **Access is checked in one place, `services/access.py`:** `can_see(workspace, viewer)`. Three loaders use it and nothing else loads by address: `get_workspace(session, slug, viewer)`, `get_decision(session, id, viewer)` and `get_owned(session, Table, id, viewer)` for every other row with a `workspace_id` (rules, deliveries, models, data versions, workflow runs, screens, own AIs). A row with owner fields of its own (screens, own AIs) must also pass on those: a copy a visitor makes inside a public demo is seen by that visitor only. A business without an owner is a public demo. Any other is found only by its team or by the browser that added it; everyone else gets 404, never 403. One test walks every route that takes an id or a slug, as a second browser, and expects 404; it reads the routes from the app, so a new one cannot be forgotten. Its only exceptions are the three addresses of an AI that was opened to users (`/own-ai/{slug}/card`, `/ask`, `/thumbs`), and those answer 404 while it is closed.
   Lists without a business (`/activity`, `/notifications`, `/observability`, `/runs/{trace_id}`) cover the businesses the viewer can see, their own team's lines, and lines that belong to no business (health, request timings), which hold no row ids and no names.
3. **Permissions** are `PERMISSIONS` in `schemas/accounts.py`. A route that changes something names the permission it needs with one dependency, `needs("approve")`. A guest's permissions apply on public demos and on what their browser added.
4. **Every change writes one activity line** in the same transaction as the change.
5. **Nothing is sent or claimed that did not happen.** A missing key gives the state `needs_key`, never a fake success.
6. **Personal details never enter** activity lines, spans, messages to apps, logs, or what a model learns from. Rows are stored masked already; an error text is cut to its first 200 characters.
7. **Limits on a public link:** sign-in and sign-up 20 per 15 minutes per address; model and workflow runs 30; written screens 20. One workflow run at a time per business (`train_own_ai`: one per own AI, so one visitor cannot hold up a demo), one training at a time in the whole process.
8. New tables only through `create_all`; the demo database is rebuilt, not migrated.
9. **Shared demos stay usable.** Whatever a visitor does, no rule, limit or workflow starts a fix by itself that costs more than `AUTO_START_CEILING_USD` (500). `POST /workspaces/{slug}/restore` puts a demo business back as it was seeded: rules, limit, mode, stop switch, workflows, apps, live models, examples and added corrections. The orders that waited for a person at the seed wait again, and what answering them made goes: their messages, their practice orders and their new record lines. Orders whose name is none of the business's own rows are taken out. Its other orders and its record stay; when a seeded demo's orders go back to the seed is under "What happens when something is down". The heartbeat does the same when nobody has changed that business for 60 minutes.
10. **Time is an argument.** The heartbeat, schedules and expiry take a clock; tests run with the heartbeat off and call one beat with a chosen time.
11. An event is published only if it is listed in `STREAM_EVENTS`, added in the same change (`activity_added`, `workflow_step`, `decision_updated`).

## 2. Accounts

- `scrypt` from the standard library (n=2^14, r=8, p=1, 16-byte salt), stored as `scrypt$n$r$p$salt$hash`, compared in constant time, computed in a thread. An unknown email takes the same time and gives the same message as a wrong password.
- Session cookie `rz_session`: 32 random bytes, only the SHA-256 stored; `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when the request came over https; 14 days. Guest cookie `rz_guest`: same form, one year, set when a guest first stores something of their own (a business, a saved screen; dependency `Keeper`), by no other route, so one reply cannot replace the cookie that owns a business.
- `Viewer(kind, user, team, guest_hash)` comes from one dependency and never raises.
- State-changing requests whose `Origin` is foreign are refused (403). Own means: the host in `X-Forwarded-Host` (set by the web server's proxy), else `Host`, or one of `CORS_ORIGINS`. No `Origin` header is allowed (scripts, tests). Lax cookies plus this check are the cross-site defence.
- Browsers reach the API only through the web server's address (`/api/v1`, a Next rewrite), in development, tests and on the public link, so cookies are first-party. "Over https" is the first value of `X-Forwarded-Proto`, else the request's own scheme.
- `TRUSTED_PROXY_HOPS` is the number of proxies in front of the web server: 0 with none, 1 behind ngrok or one front proxy that overwrites `X-Forwarded-For`. The web server adds no address of its own, so it is not counted. Never publish the API's or the web server's own port beside the proxy. The end-to-end tests sign in through the web server.
- Sign-up creates a team with the user as admin. Signing up or in moves the businesses and screens this browser added into the team.
- Try a ready-made team: creates a demo team with three members (admin, approver, viewer; no passwords, addresses under `example.com`), signs in as the admin. `switch` works only inside a demo team. Demo teams older than 24 hours are removed with what they own by the heartbeat.
- An invite is a link shown once, valid 7 days, single use. The last admin cannot leave, be removed or be given another role. Removing a member or changing a password ends their other sessions.
- Account deletion asks for the password, removes the user and sessions; the last member's team goes with its businesses. Activity lines stay with no name.

| Method and address | Body → answer |
|---|---|
| `GET /me` | → `Me` |
| `POST /auth/sign-up`, `/auth/sign-in`, `/auth/join`, `/auth/try-team`, `/auth/switch` | → `Me` |
| `POST /auth/sign-out` | → `Me` (guest) |
| `PATCH /me` `ProfileUpdate`, `POST /me/password` `PasswordChange`, `DELETE /me` `AccountDelete` (the password) | → `Me` |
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
| `order_sheet`, `todo_list`, `calendar`, `chat` | `needs_key`; `GET /decisions/{id}/messages` shows the exact text each would get | through Composio; built, needs a key (section 10) |
| `nvidia_tabular` (worker), `token_factory`, `object_store` | real state from health | |
| `decision_model` | `needs_key`: needs an NVIDIA GPU | NVIDIA Nemotron 3.5 Decision on a Nebius GPU, if the owner allows it |
| `web_research` | `needs_key` | Tavily; built, needs a key (section 10) |
| `tracing_export` | `needs_key` | Nebius Tracing; built, needs a key (section 10) |

`decision_model` is a row that says "Not connected" and why; no client is built yet. NVIDIA Nemotron 3.5 Decision 8B (released 2026-12-15) picks between options and answers yes or no with a score. It needs an NVIDIA GPU with about 17 GB free, was not found on Token Factory, and would be a language model outside Token Factory, which rule 2 of `CLAUDE.md` reserves for the owner to allow. If allowed: served by vLLM on the Nebius GPU at `/v1/systemone`, as a second opinion beside our recommendation, never able to start a fix, its confidence labelled as not a calibrated chance (its model card says so).

| Method and address | |
|---|---|
| `GET/POST /workspaces/{slug}/automations`, `PUT …/automations/order`, `POST …/automations/try` | rules, `AutomationPreview` |
| `PATCH/DELETE /automations/{id}` | |
| `PUT /workspaces/{slug}/stop` `StopSwitch` | → `WorkspaceSummary` |
| `POST /decisions/{id}/approve`, `/decline`; `GET /decisions/{id}/messages` | |
| `GET /workspaces/{slug}/apps`, `PUT …/apps/{app}` `AppSwitch`, `GET …/deliveries`, `POST /deliveries/{id}/retry`, `GET …/practice-orders` | |

## 5. Figures behind the charts

`GET /workspaces/{slug}/insights` → `Insights`, over every stored decision. `usual` holds, for each value the model may read, the range (10th to 90th percentile) or the commonest entry among examples and checked rows whose answer is a fine one; a test keeps corrected and unlabelled rows out of it.

`POST /workspaces/{slug}/why` `{row}` → `Why`: scores the row once as it is and once per value with that value set to its usual one (the middle of the range), in one batch, and returns the change in the chance of trouble, largest first. It stores nothing, uses the same masking and rate limit as `/what-if`, and reports each value alone: two values that only matter together are not found, and the page says so.

 Computed in Python from one query so SQLite and Postgres agree. Checked by property tests: flow totals equal orders at every stage; shares add up to one; `worth_so_far_usd` ends at the KPI total.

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

Not built: a second method in which Nemotron, with a Token Factory key, writes rows from a sentence ("a new kind of fraud where…"); each would be checked against the table's columns, kinds and ranges, and a person would look before it is used.

The report compares column shapes, pairs of columns, how easily a model can distinguish the rows (AUROC when there are enough), exact copies and scores with and without the extra rows. Inside each fold the generator sees only training rows. New fits discard repeated inputs and copies of real training inputs, ignoring free text. Old saved recipes keep their previous generation method when refitted.

**Keep real rows by default.** In each round, check the same real rows with and without generated rows. Require at least 25 real rows, five folds, a gain of at least two points on average and a win in at least three folds. Classification also requires five real examples per class and no decrease in any class's recall across that round. For numbers the total absolute error must fall. Each round must pass, including for a blend. These are conservative selection rules. Future results can differ.

### 6.4 Training, picking, exam

- Repeated stratified five-fold checks, two rounds, fixed seed; fewer folds when a problem is rare. Everything that learns from data (filling, scaling, encoding, making rows) happens inside the fold.
- Pick the highest average, preferring the simpler family within one point. A model using made-up rows must still beat the best real-only score.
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
| Nemotron on Token Factory | screens, explanations: needs a key | same |
| Nemotron 3.5 Decision | not connected (needs an NVIDIA GPU) | second opinion on fixes, if the owner allows a language model outside Token Factory |

Looked at and left out: NeMo Curator (text, image and video only, no tables), NeMo Safe Synthesizer (needs 1,000 or more rows and an A100), Data Designer (its AI columns use its own client, not the OpenAI SDK; sends usage data by default), SDV, CTGAN and copulas (Business Source License), TabFM, TimesFM 3 and Causilo (non-commercial weights), Token Factory fine-tuning for tables (it trains language models; section 9 says why those are trained elsewhere on Nebius).

## 7. Workflows

`services/workflows/`: `engine.py` runs an ordered list of steps; each step is one async function `step(context) -> facts`. The run row is saved after every step and published as `workflow_step`, so a page opened halfway shows the truth. A restart marks unfinished runs `failed` with the reason, except a run waiting for a rented GPU: that one finds its machine again by the stored id and carries on, because the machine keeps costing money either way.

| Workflow | Steps | Default |
|---|---|---|
| `improve_models` "Keep my models fresh" | collect → clean → make rows → train → compare → final exam → trial on past orders → go live → report | on; asks before going live; starts after 10 corrections |
| `clear_queue` "Work through the waiting list" | find waiting → plan within a budget → start the fixes → report | on; asks |
| `health_round` "Check that everything works" | parts → score on the checking rows against last time → recovery drill → report | on; every 6 hours, demo businesses only by button |
| `train_own_ai` "Train my own AI" (section 9) | gather → check → set the exam aside → write examples → score before → cost → train → pick → final exam → referee → open to users → report | by button only; the cost is approved before it starts, opening is asked |

- Started by a button, a number of corrections or orders, a schedule, or another workflow (`health_round` starts `improve_models` when the score fell by 5 points or more).
- The last acting step asks (`needs_you`) unless `finish_alone`. In `train_own_ai` opening to users always asks, and the cost asks again only when it has grown past what was approved; `finish_alone` changes neither. `train_own_ai` starts only through `POST /own-ai/{id}/train`; the general run address refuses it. `POST /workflow-runs/{id}/answer` continues or stops it.
- The stop switch: no workflow starts fixes or puts a model live while stopped; it ends as `needs_you`.
- `clear_queue` maximises the summed worth under the budget, one fix per order (a small integer program). It never picks a fix that costs more than it is worth. Property tests: within budget, never worse than taking orders as they came, never worse with a larger budget.

| Method and address | |
|---|---|
| `GET /workspaces/{slug}/workflows`, `PUT …/workflows/{kind}` `WorkflowUpdate`, `POST …/workflows/{kind}/run` `WorkflowStart` | |
| `GET /workspaces/{slug}/workflow-runs`, `GET /workflow-runs/{id}`, `POST /workflow-runs/{id}/answer` | `WorkflowRunOut` |

**Facts each step reports** (the web relies on these keys):
`collect_rows` {example, correction, known_outcome, exam} · `clean_rows` {kept, removed, flagged, by_check} · `make_rows` {rows, method, told_apart, used} · `train_models` {jobs, families, fits, done, total} · `compare_models` {picked: [{job, target, family, score, runner_up, runner_up_score, families: [{family, score, low, high, used_made_up}]}]} (every contestant, best first) · `final_exam` {results: [{job, target, new, live, outcome, chance_better}]} · `trial_run` {orders, same, changed, right_before, right_after} · `go_live` {live: [{job, target, model_id, family, number}], kept: [{job, target, reason}]} · `find_waiting` {waiting, at_stake_usd} · `plan_fixes` {`FixPlan`} · `start_fixes` {started, skipped, cost_usd, worth_usd} · `check_parts` {parts: {part: state}} · `check_score` {score, last_score, change} · `test_recovery` {recovery_ms, zero_loss} · `report` {ms, summary: kind-specific figures}.

## 8. Screens written by AI

**What it is for.** "Show me which problems cost the most this week": a screen nobody designed, with figures nobody made up. The model writes a layout in OpenUI Lang; every figure is fetched by `query/{tool}` when the screen is shown, so an old screen shows today's figures.

- **Pieces a layout may use:** `Screen, Section, Row, Figure, Bars, Ring, Trend, HeatGrid, Dots, Spread, Table, OrderList, Note, Choice`. They wrap our own chart kit in `src/components/ask/openui/`. A chart's headline is worked out from its rows by our code, not by the model.
- **The check** (`services/screens.py`, line by line, because a statement is one line): only those pieces; `Query` only with the tools of section 5; no `Mutation`; no action that leaves the page or talks to a model; at most 8,000 characters; and **no figure from the model**: a number may stand only inside a `Query`'s arguments or a built-in function (`@Round(x, 1)`), and a text may hold no digit at all. The rows of `orders` and `trend` may not be counted, because the model chose how many it asked for. Pieces may not contain each other, and one screen draws at most 2,000 statements. Every program is checked before it is sent on, and again before it is stored.
- `POST /workspaces/{slug}/screens/write` `{question, program?}` streams `SCREEN_EVENTS` (`program` is the screen to change). `screen_delta` carries only whole lines that passed the check. When a line fails, the model is told why and writes once more; `screen_done` carries the complete checked program. If that fails too, `screen_error` says so in one fixed sentence that never quotes the model, and the page keeps the lines that passed. Without a Token Factory key it answers 503 with the reason, and the page offers the prepared screens and the chart builder, which need no key.
- The names above and the prompt are generated from the web's library by a script into `apps/api/app/prompts/screen_words.json` and `screen_writer.txt`; a test fails when they differ from the library.
- `GET/POST /workspaces/{slug}/screens`, `DELETE /screens/{id}`: at most 30 kept per owner in one business; seen only by the team or browser that saved them. Each written, saved and deleted screen is a line in the record.

## 9. Train your own AI

**What it is for.** One small language model for one job, in the visitor's own words: "sort customer messages into these eight topics", "answer in our tone". Gather examples, clean them, make more, train, test, and open it to users, without code. The idea of an agent that builds small custom models was shown by Google in December 2026 (arXiv 2612.25603, a research system, not a released product). What is ours: any Hugging Face model, training on Nebius, the cost shown before anything is spent, and scores that cannot be made up because code recomputes them from stored answers.

Two kinds of job: `sort` (one of 2 to 20 answers) and `write` (a short text). Left out for now: filling in fields, pictures, more than one turn.

### 9.1 Rules

1. **Money.** Renting a GPU is the one thing in the product a guest cannot do, because it spends the owner's money. `services/own_ai/rentals.py` is the only code that starts a machine. It refuses unless all hold: the Nebius project is connected; the person is signed in, with `spend_money`, in a team the owner has allowed to rent; the person approved this estimate; the approved limit fits in what is left of `GPU_SPEND_LIMIT_USD` (0 until the owner sets it, so nothing can be rented by accident); no other training job runs. `may_rent(...)` is a pure function with property tests: no order of calls gets past the limit.
   **Signing up is not enough.** Anyone can sign up on a public link and be the admin of their own team, so `teams.can_rent` starts false and no page or address changes it. The owner sets it on the server with `make allow-renting TEAM=<id>` (the id is on the team page). Sample teams are refused by that command.
2. **Everything else is open to guests:** gathering, cleaning, the cost estimate, the two ways that need no GPU, the exam, the referee and the page for users. Token Factory calls made by this feature count against `TOKEN_SPEND_LIMIT_USD_PER_DAY` (2); it does not touch the calls of other pages, so nobody can switch those off from here.
3. **The exam is never sent out with its answers.** The GPU job gets the questions only. The answers stay in our database and scoring happens here.
4. **Every number shown comes from a stored row.** No sentence with a figure is written by a language model.
5. **Not said:** "never used for training" (Nebius's terms allow some uses of inputs), "built by Google's method", any time or price as a promise. The estimate is a range and says what it rests on.
6. **Refused as a goal:** imitating a named living person, deciding about hiring, credit, housing or medical care, anything about children, collecting personal data. A short list of words and, with a key, a question to Nemotron; the person sees the reason.
7. Personal details are replaced (`profiler.scrub_text`) before an example is stored.

### 9.2 Three ways to build it

They all sit the same exam, so the page can say which one is worth it.

| Way | What it is | Needs | Cost |
|---|---|---|---|
| `simple` | counts words, learns which go with which answer (TF-IDF and logistic regression); `sort` only | nothing | none |
| `instructions` | Nemotron 3.5 Lightning on Token Factory, with instructions rewritten and tested over a few rounds and the best examples shown to it | Token Factory key | cents |
| `trained` | a Hugging Face model of the visitor's choice, trained with LoRA on a rented NVIDIA GPU at Nebius | Nebius project, spending limit | shown before |

Language models are served from Nebius only, through the OpenAI SDK, with no router in between: Token Factory, and an endpoint of our own on Nebius AI Cloud for trained models. The owner asked for this on 2026-12-21, which settles rule 2 of `CLAUDE.md` for this feature.

Token Factory's own fine-tuning is not used: it offers a fixed list of base models, and serving the result is a beta by request.

### 9.3 Examples

- **From:** typed or pasted, a CSV, the business's own orders (the note and its outcome), a Hugging Face dataset (rows read through the public dataset API), corrections from users, examples written by Nemotron. The web through Tavily is a `needs_key` row until a key is set.
- Each example keeps its source, address and licence. A source with no stated licence can be tried, and the page says it may not be opened to users until the person confirms they may use it.
- Up to 2,000 per project, 4,000 characters each.
- **Checks:** exact copy, near copy (character patterns, cosine 0.9 or more), no answer, too long, an answer outside the list, the same question with two answers. Copies are removed, the rest flagged and kept.
- **Order matters, and is enforced:** clean → group near copies → split → only then write new examples, and only from the learning part.
- **Split:** 70 learn, 10 tune, 20 exam; groups stay together; each answer keeps its share; fixed seed. The exam holds at most 240 and is sealed with a SHA-256 over its ids, questions and answers. Changing it makes a new exam, and older scores are marked as from another exam.
- Under 10 examples nothing trains. Under 100 exam rows, or 30 of the rarest answer, the page says the score is rough and shows the range.
- **Written by Nemotron.** Only the simple text sorter tries extra examples. It needs two distinct models, 20 real validation examples overall and, per answer, ten real learning and five real validation examples. The second model answers without seeing the proposed answer. Disagreements and near copies are discarded. Generation can cost tokens even when no examples are used.
- Compare the sorter with and without those examples on the same real validation questions. Require at least one point of macro-F1 improvement, a positive lower bound on the 95% paired bootstrap interval of the difference, and no decrease in F1 for any answer. Only the current run's sorter can use the accepted examples. Prompts, GPU training, later splits and the exam use real examples.

**Bundled freight sorter.** The Nebius profile and Playwright set `BUNDLED_DEMO_SORTER=true`. On a fresh database, start-up fits the CPU sorter with [90 fictional messages](../datasets/freight-messages.txt) split into 63 learning, 9 tuning and 18 exam examples. Anyone can try it at `/ai/sort-freight-messages`. Repeated phrases make this a practice score. This setting skips the two external imports below.

**Default development projects** in two demo businesses use real text brought in through the product's own Hugging Face import at the first start with internet: "Sort customer messages" (`PolyAI/banking77`, CC BY 4.0, six topics with at least 160 messages each, so the exam has 30 or more of every topic) and "Answer customers in our tone" (`bitext/Bitext-customer-support-llm-chatbot-training-dataset`, CDLA-Sharing-1.0). Credits are on the page. Seeding without internet leaves them out and says so. A visitor makes a copy to work on. The sorting one is open with the simple way, which needs no key and no GPU, so one finished page always works. The writing one needs Token Factory: without its key it stays closed, and its page says what is missing. Once a run on Nebius has passed, each carries that one run as a dated record: loss, cost beside estimate, both sets of scores, the referee's report. A judge without an account sees the whole path that way.

### 9.4 Hugging Face

`services/own_ai/hub.py` talks to two fixed hosts, `huggingface.co/api` and `datasets-server.huggingface.co`, with names checked against `owner/name`; answers are kept for ten minutes. A dataset column of numbered classes is turned into its names, and `only_answers` brings in just the chosen ones (the dataset API's filter, values escaped). Searching and reading open models needs no account.

**Connecting an account** (admin of a real team) stores a read token for private and gated models. It is checked once with `whoami-v2`, encrypted with `SECRETS_KEY` (Fernet, from the `cryptography` package that the Nebius library already needs), never shown again, never logged, and reaches the training machine only as a secret in Nebius SecretStash that is deleted after the job. Without `SECRETS_KEY` the button explains what is missing.

**Can this model be used?** `judge_model(facts) -> HubModel`, a pure function:

| Result | When |
|---|---|
| `ready` | open, stored as safetensors, a plain text model whose family is on our list |
| `untried` | the same, but a family we have not listed: it may stop in the first minutes, and the estimate says what that costs |
| `needs_account` | gated or private: connect Hugging Face and accept its terms there |
| `cannot` | needs its author's code to run (never allowed), reads pictures or sound, is already compressed, has no safetensors, or is too large for one GPU |

**Licence:** `open` (Apache-2.0, MIT, BSD, OpenMDW-1.1), `read_first` (any other: the person confirms they have read it), `not_for_business` (non-commercial: can be trained and tested, never opened to users). Models built on Llama carry "Llama" at the start of their name.

Suggested to start with: `HuggingFaceTB/SmolLM2-360M-Instruct`, `Qwen/Qwen3-1.7B`, `Qwen/Qwen3-4B`, and from NVIDIA `nvidia/Llama-3.1-Nemotron-Nano-8B-v1`.

### 9.5 What it will cost

`services/own_ai/costs.py: estimate(model, examples, choices, prices, speeds) -> Estimate` is pure. Prices are in one table with the date they were read and their page; a test fails when a price has neither.

| Part | How it is worked out |
|---|---|
| Which GPU | the cheapest in the project's region with `2.2 bytes × weights + 4 GB` under 90% of its memory |
| Getting ready | 5 to 20 minutes, plus the model's file size at 100 to 1,000 MB/s |
| Training | `6 × weights × tokens × rounds ÷ (peak speed × 10% to 40%)` |
| Taking the exam, before and after | tokens to write at 20 to 400 a second |
| Disk | GiB × hours × $0.071 ÷ 730 (network SSD, only while the machine runs) |
| Writing and judging examples | tokens × Token Factory price |

| GPU | Memory | Peak (BF16) | Per hour | Regions |
|---|---|---|---|---|
| L40S Intel (8 vCPU, 32 GiB) | 48 GB | 366 TFLOPS | $1.549 (rounded up from $1.5484) | eu-north1 |
| RTX PRO 6000 | 96 GB | 500 | $1.80 | us-central1, uk-south2, eu-south1 |
| H100 | 80 GB | 990 | $4.50 | eu-north1 |
| H200 | 141 GB | 990 | $5.40 | eu-north1, eu-north2, eu-west1, us-central1 |
| B200 | 180 GB | 2,250 | $8.50 | us-central1, me-west1 |

Prices: docs.nebius.com, read 2026-12-21, without tax. Peaks: NVIDIA's pages, halved where NVIDIA states them with sparsity. For the RTX PRO 6000 NVIDIA gives 1,000 and does not say which it is; we take half, so the estimate errs on the dear side. Token Factory: Lightning $0.06 in and $0.24 out, Super VL $0.30 and $0.90 per million tokens.

What is billed when (docs.nebius.com/serverless/resources/pricing, read 2026-12-21): a running job or endpoint pays for the machine and its disk by the second; a stopped endpoint, a cancelled or a finished job pays for neither. So asleep costs nothing but the files kept in the bucket ($0.0147 per GiB and month; one trained model is well under a GiB). Stopping also empties the machine's disk, so waking fetches the model again: minutes, and the machine is paid for while it loads.

The page shows: low and high for each part, the total, the limit being approved, minutes, cheaper and faster GPUs beside it, **what it costs to keep it open to users** per hour and per day if nobody turns it off, and **the worst case**: if our own server stops, Nebius ends the job at its time limit, one hour at the least.

Until the first real run the speed says "worked out, not yet measured". Each finished job stores its seconds, tokens and peak memory; from then on the estimate uses the measured share of peak speed for that GPU, and the page shows estimated beside actual. Property tests: more examples, more rounds or a larger model never cost less; low is never over high; the approved limit is never under high.

### 9.6 Training on Nebius

`services/own_ai/nebius_cloud.py` holds the only client of Nebius AI Cloud (`nebius` Python SDK) behind a small interface: `start_job`, `job_state`, `stop_job`, `start_endpoint`, `endpoint_state`, `stop_endpoint`, `list_ours`. Tests use a fake with the same states.

1. A row in `rentals` with a unique name (`rowzero-<installation>-…`; `NEBIUS_INSTALLATION` differs per server, so two servers in one Nebius project never stop each other's machines) is written before Nebius is asked, and the remote id as soon as it is known. If the answer is lost, the name finds the machine.
2. `recipe.json`, `learn.jsonl`, `tune.jsonl` (with answers), `questions.jsonl` (tune and exam, without answers) and `train.py` go to the bucket.
3. The job runs our `services/trainer/train.py` in the pinned Axolotl image that Nebius's tutorial uses. It loads the model without its author's code, answers the questions untrained, trains a LoRA (`all-linear`, rank 16), saves the weights that did best on the tune part, answers the questions again, and writes whole new files to the bucket (a mounted bucket cannot be appended to): progress, both sets of answers, the LoRA, and what it used.
4. **Same conditions before, after and in use.** The recipe fixes the instructions (for `sort` they list the allowed answers), the chat format (the model's own, else a plain question and answer), thinking switched off, temperature 0 and the longest answer. Without this an untrained model fails on form alone and the gain looks larger than it is. For `sort` the page shows, before and after, how many answers were not on the list.
5. The page follows progress from the bucket: steps, loss, minutes, money so far.

**Nothing is deleted from under a running machine.** Removing an own AI, its business, its team or the account first stops its machines and is refused while Nebius has not confirmed; the rental's row stays, because the money was spent. Examples and models go with their own AI, own AIs with their business.

**Money is watched by us.** Every heartbeat updates each rental's cost and stops it when it passes the approved limit. A job left alone ends at Nebius's time limit. After a restart, `list_ours` is compared with `rentals`, and anything of ours that should not be running is stopped. "Stop everything I pay for" is on the page and in the record.

### 9.7 The referee

A made-up score must be impossible, not unlikely. `services/own_ai/referee.py` shares no code with the scorer (import-linter forbids it). It reads the sealed exam, the stored answers and the reported score, and recomputes.

| Check | Blocks when |
|---|---|
| `same_exam` | the exam's seal differs from the one set before training |
| `not_seen` | an exam question, or a near copy, is among the learning examples |
| `all_answered` | an exam row has no stored answer or two |
| `score_matches` | the recomputed score differs from the reported one |
| `second_ai` (`write` only) | the judge failed its own test, or fewer than nine in ten pairs were judged |
| `enough_rows` | never blocks: caution under 100 rows or 30 of the rarest answer |
| `beats_start` | never blocks: caution when it is not better than before training |

Blocked means it cannot be opened to users, by anyone. The report is stored with the model and shown in full.

- **Scores.** `sort`: macro-F1 × 100; an answer that is not on the list is wrong, never guessed. `write`: how often the second AI prefers it to the untrained model's answer.
- **The second AI** is Nemotron 3.5 Super VL, never the model that wrote the examples. It sees two answers without names, in both orders; a win counts only if both orders agree. Ten pairs with a known worse answer are mixed in, and it must get nine right.
- **Range:** 95%, 2,000 resamples of the exam rows. The words are "better", "worse" or "too close to tell" against the untrained model on the same rows.
- The choice between recipes uses the tune part. The exam is sat once per model, and the change is shown with its sign, losses included.
- **"Try to fool it":** anyone can type a claim ("this AI scores 97"). The figures in it are compared with the recomputed ones and it is passed or blocked with the real figure. It needs no key.

### 9.8 Open to users

- One click, `spend_money` for a trained model, `train_models` for the others. Then there is a page, `/ai/{slug}`, with a box to ask and thumbs up and down, and an address for programs, `POST /own-ai/{slug}/ask`, with an access key shown once.
- 60 questions an hour per visitor, 1,000 characters each. Questions are not stored, except one given a thumbs down, which becomes a flagged example for the next training.
- **Trained models sleep.** Nebius keeps an endpoint running until told to stop. Ours stops after 15 minutes without a question and after 2 hours at most. Asleep, the page says so; only its owner can wake it, which takes minutes and costs money. Waking checks the same limit as training.
- The endpoint runs vLLM with the LoRA from the bucket, behind a token only our server has. Scores come from the training job and users meet the endpoint, so before opening it answers 20 exam questions again: `sort` needs 19 the same as stored, `write` 18 that are nearly the same text (character patterns, cosine 0.8). Otherwise it stays closed and says why.
- Earlier versions can be put back.

The owner of a checked word-counting sorter can also take a private copy before opening it to users. Download requires `train_models`, known permitted sources and a passing or cautionary referee report. RowZero repeats the exam checks and compares predictions to the recorded answers before packaging. The ZIP contains a standard-library Python runner, model JSON, an aggregate report with source credits and instructions. It omits the training recipe, individual exam rows and endpoint credentials. The vocabulary itself can contain private phrases. Offline copies cannot be revoked. [Try the freight example](../README.md#train-and-download-a-freight-sorter)

### 9.9 Addresses

| Method and address | |
|---|---|
| `GET/POST /workspaces/{slug}/own-ai`, `POST /own-ai/{id}/copy`, `GET/DELETE /own-ai/{id}` | `OwnAiSummary`, `OwnAiOut` |
| `GET /own-ai/{id}/examples`, `POST …/examples` `ExamplesIn`, `POST …/gather` `Gather`, `PATCH/DELETE /own-examples/{id}` | `ExamplePage` |
| `POST /own-ai/{id}/estimate` `TrainChoices` | `Estimate` |
| `POST /own-ai/{id}/train` `TrainStart` (the cost was approved here; refused with the new estimate when it no longer matches) | `WorkflowRunOut` |
| `POST /own-ai/{id}/live` `OwnGoLive`, `POST …/sleep`, `POST …/wake` | `OwnAiOut` |
| `POST /own-models/{id}/claim` `Claim` | `ClaimVerdict` |
| `GET /own-models/{id}/download` | `application/zip` when eligible. The model response includes `can_download`. |
| `POST /own-ai/{slug}/ask` `Ask`, `POST …/thumbs` `Thumbs`, `GET /own-ai/{slug}/card` | `AskOut`, `OwnAiCard` |
| `GET /hub/models?search&owner`, `GET /hub/models/{owner}/{name}`, `GET /hub/datasets?search`, `GET /hub/datasets/{owner}/{name}` | `HubModel`, `HubDataset` |
| `GET /spending`, `POST /spending/stop-all`; `GET/PUT/DELETE /team/hugging-face` | `Spending`, `HubAccountOut` |

**Facts each step reports:** `gather_examples` {by_source} · `check_examples` {kept, removed, flagged, by_check} · `set_exam_aside` {learn, tune, exam, seal, by_answer} · `write_examples` {asked, written, dropped, by_reason, disagreed, used} · `score_before` {way: score} · `agree_cost` {`Estimate`, approved_usd}: the cost worked out again on the final examples; goes on by itself within what was approved, else asks, and the answer must name the new limit · `train_on_gpu` {state, step, steps, loss: [[step, learn, tune]], minutes, spent_usd} · `pick_best` {picked, tune: {way: score}} · `sit_exam` {scores: [{way, before, after, low, high, outcome}]} · `referee` {`RefereeReport`} · `open_to_users` {model_id, address, replayed, agreed} · `report` {ms, spent_usd, estimated_low_usd, estimated_high_usd}.

A run that cannot rent (no key, no limit, a guest) still finishes with the other ways: `agree_cost` and `train_on_gpu` are `skipped`, with the reason.

### 9.10 Before it is called working

`make smoke-train` runs a 30-step job on the smallest model as soon as there is GPU credit (at most $1.57 for the job and $0.75 for the endpoint, by the estimate), and answers what no page could: is getting ready billed, does the image read each family on our list, does the endpoint load the LoRA and answer as the training job did, how far off was the estimate. One question it cannot answer, because nothing outside can end a container: whether an endpoint whose container has ended stops costing. Until someone has seen that on a bill it is counted as costing, and such an endpoint is stopped at once. Until it has passed, the page says "not run on Nebius yet", and shows no trained model.

## 10. Outside apps, web search and Nebius tracing

Built and tested against stand-ins; nothing here has run against a real key. `make check-apps` makes one real call to each part that is set up. All of it is off until its keys are in `.env`, and the page then says "Not connected", with the reason.

### 10.1 Sending through Composio

- **Four fixed messages, no agent.** An approved fix can change the order's line in a Google Sheet, open a GitHub to-do, put a follow-up in a calendar and post in a Slack channel. The four tools and every argument stand in one table (`services/connectors/composio.py`); no model chooses a tool or writes an argument. Calls go straight to Composio's address with `httpx`.
- **Visitor input never leaves.** Only a public demo's own rows may go out, and their text is filled from our templates. An uploaded table, a typed order and a changed row are withheld and stored as `not_sent`, with the reason.
- **Once, or not at all.** One order goes to one app once. An answer that leaves doubt is `unsure` and is never sent again by itself; only an answer that proves nothing happened may be tried again.
- **Limits.** `OUTSIDE_SENDS_PER_HOUR` (20) and `OUTSIDE_SENDS_PER_DAY` (75), counted over tries; automatic starts may use half of each, so that a person's click still works. Stop and each app's switch hold everything.
- **Apps are off** in a demo until someone switches one on; an hour without use puts the demo back.

### 10.2 The web search through Tavily

- Once a day one fixed question per topic, on a short list of official sites. The question holds nothing of the business. Two demos have no topic and are never searched: subscriptions and the hospital.
- A page that was found is a quote with its site, date and link. It may only **offer** one rule, "ask a person about every <problem>". A person adds it or refuses it. No model reads a found page, and no search result reaches a score, a message or a rule by itself; the dependency checker enforces both.
- `POST /decisions/{id}/lookup` answers with what is stored, or searches when the topic was not searched that day.

### 10.3 A copy of the steps for Nebius

Every stored step is also sent to Nebius Tracing over gRPC when `NEBIUS_TRACING_KEY` is set: name, time, length, model, tokens and cost, never a prompt, an answer or a row. Our own record stays complete without it.

### 10.4 Addresses

| Address | Answer |
|---|---|
| `GET /workspaces/{slug}/apps`, `PUT /workspaces/{slug}/apps/{app}` | `ConnectedApp`; state `on`, `off`, `needs_key`, `failing` or `stand_in` (a simple model answers in place of the NVIDIA one) |
| `GET /decisions/{id}/messages` | the exact text each app would get, and `why` when it would get none |
| `GET /workspaces/{slug}/news`, `POST …/news/{find_id}/accept`, `POST …/news/{find_id}/refuse` | the found pages; the last two need `change_rules` |
| `POST /decisions/{id}/lookup` | `state`: `searched`, `stored`, `no_topic`, `needs_key` or `failed` |

## 11. The demo's week

`make demo-seed` scores each demo business's orders, answers part of them as a person would, runs the workflows and comparisons, and lays the orders over the seven days before. **Only times are moved; no duration, score, answer time or uptime is.** The screens say that these are sample orders. Each business has its own rhythm, limit and rules. What the seed left is stored, and an hour without use puts the demo back to it. That includes the orders it left waiting: whatever a visitor answered, they wait again. How an order truly ended counts once the order is a day old, or as soon as a person says so.

## 12. Limits

What a visitor of the public link cannot go past. "Code" means a constant: change it where it is defined.

| Limit | Default | Set in |
|---|---|---|
| Request body: a file upload (multipart); everything else. Over it: 413 | 10 MB; 1 MB | code, `routes/deps.py` (Next.js passes on no more than 10 MB) |
| Uploaded file; picture | 9 MB; 4 MB | `routes/deps.py`; `services/vision.py`; the page's words: `apps/web/src/lib/connectDraft.ts` |
| Table: rows; columns; one text; unpacked size | 100,000; 200; 10,000 characters; 200 MB | code, `services/parquet_check.py` |
| Checking one Parquet file, in a process of its own: memory; time | 600 MB on top of the process; 30 s | code, `services/profiler.py` |
| One cell of a row sent as JSON | a text of 10,000 characters, a number, a yes or no, or empty | code, `schemas/profile.py` |
| Tables read or profiled at once; waiting beyond that before 503 | 2; 4 | code, `services/profiler.py` |
| Rules in words; possible fixes; answers to one fix; a name, value or condition | 4,000 characters; 8; 8; 200 characters | code, `schemas/api.py`, `schemas/profile.py`; every request field has a maximum, and a test proves it |
| One order of one's own, sent or stored from an upload; a demo | 20 KB, the business's columns only; only the demo's own orders, by id | code, `services/profiler.py`, `services/scoring.py` |
| Rows and column figures stored for one uploaded business | 5 MB | code, `services/workspace_builder.py` |
| New businesses, per address and day | 30 | `NEW_BUSINESSES_PER_DAY` |
| Memory of the API's container | 3 GB | `docker-compose.yml` |
| Businesses; own AIs, for each guest or team | 10; 10 | code, `services/workspace_builder.py`, `services/own_ai/store.py` |
| Orders in one score request; in a table a business is made from | 64; 100,000 | code, `schemas/api.py` |
| Orders in one "answer them all"; rules of a business; a description | 1,000; 50; 1,000 characters | code, `schemas/automations.py`, `services/automations.py`, `schemas/api.py` |
| Examples of an own AI, in all; in one request | 2,000; 500 | code, `services/own_ai/store.py`, `schemas/own_ai.py` |
| Saved screens of a business; comparisons listed for each number of examples | 30; 5 | code, `services/screens.py`, `services/workspaces.py` |
| Questions to an own AI, per address and hour | 60 | code, `main.py` |
| Stored versions of a business's rules | the newest 50, the first, and each one an order or the demo's seed names | code, `services/workspaces.py` |
| A guest's own business that nobody opens, changes or asks through its open AIs | removed after 14 days; one from before visits were stored gets 14 days from the first round | code, `services/idle_businesses.py` |
| Per address and 15 minutes: scores, table uploads and writes; model runs and new businesses; sign-in; written screens | 300; 30; 20; 20 | `RATE_LIMIT_SCORES_PER_15M`, `RATE_LIMIT_FORENSICS_PER_15M`, `RATE_LIMIT_AUTH_PER_15M`; `main.py` |
| Language model calls a day, not counting "Train your own AI" | $1.00 | `LLM_SPEND_LIMIT_USD_PER_DAY` |
| Inside it, the Arena's language-model lane a day | $0.25 | `ARENA_SPEND_LIMIT_USD_PER_DAY` |
| "Train your own AI": Token Factory a day; rented GPUs in all | $2; $0 | `TOKEN_SPEND_LIMIT_USD_PER_DAY`, `GPU_SPEND_LIMIT_USD` |
| Messages to outside apps, an hour; a day | 20; 75 | `OUTSIDE_SENDS_PER_HOUR`, `OUTSIDE_SENDS_PER_DAY` |

The daily dollar limits start again at 00:00 UTC. A call reserves its dearest cost before it is made; a model with no known price counts as the dearer listed one. `GET /spending` shows each limit and what is used.

**Who can reach what.** `docker-compose.yml` opens only the web server to other machines; every other port is bound to `127.0.0.1`. The Postgres password is `POSTGRES_PASSWORD` (the development default without it). The model worker answers every route but `/health` with 401 unless the request carries `WORKER_TOKEN` as a bearer token; without the setting it checks nothing, so `docker-compose.nebius-gpu.yml`, whose worker is on another machine, requires it on both sides.

## What happens when something is down

No request or job holds a database connection while it waits for something outside, so a slow service slows only what needs it.

- **Database.** Pages answer with an error until it is back. A running replay tries the failed order again after 1, 2, 4, 8 and 15 s, then stops and says so. Steps that cannot be written are dropped after a second try.
- **Scoring engine.** Checking an order fails and says so; a replay tries again as above. Stop and "start again" work during a pause. A call still queued in the engine when its caller has given up is dropped there, so the queue empties. `GPU_TIMEOUT_S` is 15 where there is no fallback worker.
- **File store.** A running engine still checks orders: it keeps the examples in memory, answers `persisted: false` and logs the failure. An engine that restarts while the store is away comes back only when the store answers; the API then sends the examples again.
- **Token Factory.** The site starts without it after at most 15 s. While it has not connected and a key is set, it is tried every minute. What needs a language model says it cannot run; everything else works.
- **Hugging Face.** With external imports enabled the ready-made AIs arrive later, tried again after 1, 3 and 10 minutes and then hourly. Examples that a person adds from it are refused with what to do.
- **Composio.** Fixes are still decided and stored. A message that was refused is tried again; one that may have arrived is marked as not certain and is not sent twice.

A replay that is paused in the middle of an order is not an error. A public demo keeps at most 1,000 orders beside its seed (a team's own copy 10,000). A seeded demo that nobody has changed for an hour, that nobody watches, and whose newest seeded order is more than a day old loses what was added since the seed, and its week moves forward by whole days. "Start again" on a seeded public demo removes what was added and keeps the seeded week. What a visitor answered on a seeded order that waited stays until the demo is put back (rule 9). An order trimmed by the ceiling keeps its record lines.
