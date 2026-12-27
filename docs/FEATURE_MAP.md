# Feature map: RowZero 3.0

Every screen, what a person can do on it, what serves it and what tests it. A row changes in the same commit as its screen. Names and addresses come from `apps/web/src/lib/pages.ts` and `lib/site.ts`.

**Reading the test columns.** "Server" names files in `apps/api/tests/` without `test_` and `.py`. "Browser" names specs in `apps/web/e2e/` without `.spec.ts`. All of them passed on 2026-12-22, with stand-ins for outside services. The specs `axe`, `checks`, `density` and `finish` also load the pages listed in `e2e/support/pages.ts` (not Ask this AI or Join) for accessibility, console errors, how full it is and its finish. Nothing has been checked against a real Token Factory key, Nebius project or GPU.

Routes are under `/api/v1`. `{ws}` means `/workspaces/{slug}`.

## Public site

| Screen | What a person can do | Served by | Server | Browser |
|---|---|---|---|---|
| Front page `/` | See one sample order on its way, read what it does, go on | `GET {ws}`, `{ws}/stream`, `{ws}/insights`, `{ws}/apps`, `{ws}/arena/runs`, `{ws}/workflow-runs` | api_endpoints, insights, arena_runs, workflows, composio | watch |
| Watch it work `/watch` | Follow one order through five steps, approve its fix, start the orders again | `{ws}/stream`, `{ws}/stream/control`, `/decisions/{id}/approve` | api_endpoints, deciding | watch |
| Six businesses `/for/{business}` | Read what it watches for in one kind of business | `GET {ws}` | api_endpoints | checks |
| How it works `/how-it-works` | Read the five steps | no data needed | none | checks |
| Words explained `/help` | Look up a word, a problem or a chart | no data needed | none | checks |
| Is it running? `/status` | See which parts are up | `/parts` | health | checks |
| Your data `/privacy` | Read what is hidden and what is stored | no data needed | profiler_and_pii (the hiding itself) | checks |
| For developers `/developers` | Read how to run it and call it | no data needed | none | checks |
| What changed `/changes` | Read what was added | no data needed | none | checks |
| Ask this AI `/ai/{slug}` | Ask an AI that its owner opened, say whether the answer was good | `/own-ai/{slug}/card`, `/ask`, `/thumbs` | own_live, own_live_faults | own-ai |

## The app

| Screen | What a person can do | Served by | Server | Browser |
|---|---|---|---|---|
| Frame around every page | Switch business, search and jump, read notifications, stop everything's strip, light or dark, sign in | `GET /workspaces`, `/notifications`, `/notifications/seen`, `/me` | access, record, accounts | behaviour, notifications |
| Home `/app` | See what waits, money at stake, what happened, what it did alone, the latest orders | `{ws}/insights`, `{ws}/stream`, `/activity` | insights, record, endless | inbox, behaviour |
| Needs your OK `/app/inbox` | See each waiting fix, why, and the exact messages; approve or decline; say what it really was; have a report written (needs a key) | `{ws}/decisions`, `/decisions/{id}/approve`, `/decline`, `/messages`, `/feedback`, `/forensics`, `{ws}/why` | deciding, decision_pages, why, forensics_agent, forensics_duckdb_sandbox | inbox, behaviour, stop |
| Orders `/app/orders` | Compare problem counts and dollars at stake, filter by a chart and see counts for the loaded selection. Open one for reasons, reports, changes, fixes, steps and values. Official page lookup needs Tavily. Reports need Token Factory. | `{ws}/decisions`, `/decisions/{id}`, `{ws}/what-if`, `{ws}/why`, `/decisions/{id}/run`, `/forensics`, `/lookup`, `/feedback` | decision_pages, why, ui_api_additions, counterfactual_delta_ev, active_learning_loop, web_research, sse_over_http | orders, privacy, filter.test.ts |
| Results `/app/results` | See expected savings, what became of orders, problems, fixes, values and how honest the certainty was; pick a stretch of time | `{ws}/insights`, `{ws}/query/{tool}` | insights, query_tools | behaviour |
| Ask for a screen `/app/ask` | Build a chart, open a ready-made screen, save and delete screens; write one from a question (needs a key) | `{ws}/query/{tool}`, `{ws}/screens`, `{ws}/screens/write`, `/screens/{id}` | screens, query_tools | screen, behaviour |
| Automations `/app/automations` | Choose how much it may do alone, write rules and try them on past orders, stop everything, run three whole jobs, see whether the chosen model used extra rows and answer questions | `{ws}/automations`, `/automations/{id}`, `{ws}/policy`, `{ws}/stop`, `{ws}/workflows`, `{ws}/workflow-runs`, `/workflow-runs/{id}` | deciding, workflows, demo_seed | rules, stop |
| Model workshop `/app/models` | See the data and what was cleaned, run the contest, compare the chosen model with and without made-up rows, read the exam, try a model, put it to work or back, plan fixes within a budget | `{ws}/data`, `/data-versions/{id}.csv`, `{ws}/models`, `{ws}/models/live`, `/models/{id}/predict`, `{ws}/fix-plan`, `{ws}/workflows/improve_models/run` | workshop_rows, workshop_train, workshop_live, workshop_fix_plan (the calculation, not the route), access (who may call `fix-plan`), workflows | models |
| Train your own AI `/app/own-ai` | Start or copy a project, add examples (typed, CSV, past orders, Hugging Face), request paid extra examples for word counting only, see which passed, see the cost, train, take the exam, read the referee, claim a score, see training and exam sizes and tied scores, try the bundled Nebius example at `/ai/sort-freight-messages`, download an eligible word-counting sorter and Python instructions as a private ZIP, open it to users, connect Hugging Face, see spending and stop it all | `{ws}/own-ai`, `/own-ai/{id}/*`, `/own-examples/{id}`, `/own-models/{id}/claim`, `/own-models/{id}/download`, `/hub/*`, `/team/hugging-face`, `/spending`, `/spending/stop-all` | own_examples, own_hub (the Hugging Face client only, not the `/hub` routes), own_costs, own_goals, own_ways, own_scoring, own_referee, own_download, own_live, own_live_faults, own_live_rules, ready_made, rentals, nebius_cloud (stand-in cloud), small_jobs (`/team/hugging-face`) | own-ai |
| Connected apps `/app/apps` | Switch apps on and off, see the last message and what was sent, retry, use the practice order book, accept or refuse a rule offered by a found page | `{ws}/apps`, `{ws}/deliveries`, `/deliveries/{id}/retry`, `{ws}/practice-orders`, `{ws}/news` | composio, deciding, web_research, small_jobs | practice-book |
| Add your data `/app/add` | Take a sample table or drop a CSV, Parquet or picture (picture needs a key), say what matters, and watch it score | `{ws}/ingest`, `POST /workspaces` | api_endpoints, profiler_and_pii, vision_connect, limits | account |
| Does it work? `/app/proof` | Compare with XGBoost and the language model (needs a key), see where it loses, mix-ups and past runs, run the recovery drill | `{ws}/arena/run`, `{ws}/arena/runs`, `/finops/simulate-preemption` | arena_runner, arena_runs, api_endpoints | none |
| Behind the scenes `/app/record` | Search what it did, open one run step by step, see timings, cost, errors and each part; download the record | `/activity`, `/activity.csv`, `/observability`, `/runs/{trace_id}`, `/parts` | record, tracing, health, trace_export | behaviour |
| Team and roles `/app/team` | Invite by link, change roles, remove people, rename the team | `/team`, `/team/invites`, `/team/members/{id}` | accounts, access | account |
| Your account `/app/account` | Change name and password, end sessions, mute kinds of notification, delete the account | `/me`, `/me/password`, `/me/sessions` | accounts | account |
| Sign in, sign up, join `/signin`, `/signup`, `/join/{token}` | Make an account, sign in, take an invite, try a ready-made team | `/auth/*`, `/invites/{token}` | accounts | account |

`/kit` is a gallery of the chart pieces for development; the production build answers 404 there on Next.js 16. Old addresses redirect: `/arena` and `/finops` to Does it work?, `/connect` to Add your data.

## Behind every screen

| What | Served by | Server |
|---|---|---|
| Who may see and change what | `services/access.py` | access, accounts, removal |
| Limits on a public link | [docs/09, section 12](./09-PLATFORM-SPEC.md#12-limits) | limits, rate_limiter |
| Demo week and putting a demo back | `make demo-seed`, `services/restore.py`, `POST {ws}/restore` (no button) | sample_week, demo_seed, endless |
| Settings reach the containers | `docker-compose.yml` | settings_reach_containers |
