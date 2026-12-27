# RowZero

RowZero watches a business's orders (or patients, jobs, shipments), says which ones are about to go wrong, prices each possible fix, and then starts the fix or asks you first. It is a web app with six made-up businesses in it, and you do not need to sign in to use them.

It learns from a small set of examples whose answer is known (each sample business starts with 32), plus rules written in plain words. The six businesses are online shop checkout, freight and customs, hospital discharge, software subscriptions, a cloud computing bill and precision machining.

**[Run the full stack on a Nebius GPU VM](./docs/11-NEBIUS.md)**. Start with `make nebius-dry-run` to check the deployment configuration without keys or charges. CPU scoring has been tested. Live CUDA scoring, Token Factory calls and cloud training still need verification. There is no active public demo URL yet.

**[Run RowZero locally](#run-it-yourself)** with the included sample data. No account or API key is needed for the walkthrough.

## What to look at first

No sign-in is needed for any of these. The orders are sample orders laid over the last seven days.

1. **Watch it work** (`/watch`): one order goes through five steps, from arriving to learning whether the fix was right.
2. **Home** (`/app`): what needs you, what happened, the money at stake, and what it did on its own.
3. **Needs your OK** (`/app/inbox`): fixes that wait for a person. Read why, then approve or decline one.
4. **Orders** (`/app/orders`): open an order. See why it was flagged, change a value, compare the fixes, and tell it what really happened.
5. **Train your own AI** (`/app/own-ai`) lets you [train and download a freight sorter](#train-and-download-a-freight-sorter) with the included examples. The [Nebius profile](docs/11-NEBIUS.md) includes a ready-made example at `/ai/sort-freight-messages`. The default development stack loads a separate customer-message demo at `/ai/sort-customer-messages` from Hugging Face.
6. **Behind the scenes** (`/app/record`): every run step by step, how fast it was, and which parts are running.

## What it does

| Page | What you can do |
|---|---|
| Home | See what waits, what happened and what is expected to be kept safe |
| Needs your OK | Approve or decline waiting fixes |
| Orders | Follow orders as they arrive, open one, try other values, correct a wrong answer |
| Results | See what the fixes are expected to keep safe and what keeps going wrong |
| Ask for a screen | Build a chart, open a ready-made screen, or have one written from a question (needs a key) |
| Automations | Choose how much it may do alone, write rules, stop everything, run three whole jobs step by step |
| Model workshop | Clean the data, train several kinds of model, compare them on an exam, put the winner to work |
| Train your own AI | Gather examples, see the cost, train, test, download an eligible text sorter or open a page for users |
| Connected apps | See where started fixes go and the exact text each app gets |
| Add your data | Try it on your own CSV or Parquet file (up to 9 MB) |
| Does it work? | Compare it with XGBoost, see where it loses, run the recovery drill |
| Behind the scenes | Runs, timings, costs, errors, and the health of each part |
| Team and roles, Your account | Invite people, give roles, manage sessions and notifications |

There is also a public site (front page, six businesses, how it works, words explained, status, your data, for developers, what changed). [`docs/FEATURE_MAP.md`](./docs/FEATURE_MAP.md) lists every screen.

## Train and download a freight sorter

This example uses 90 fictional messages. It needs no paid model calls. On the [Nebius deployment](./docs/11-NEBIUS.md), the API trains this classifier on the VM's CPU.

1. Open `/app/own-ai`. Name a new sorting job **Freight desk** and give it the goal “Sort a freight message by the team's next step.” Enter `paperwork`, `route` and `billing`, one answer per line.
2. Create it. Paste all lines of [freight-messages.txt](./datasets/freight-messages.txt) into **Type or paste examples**. Choose **Add 90 examples**.
3. Use **Word counting** with zero extra examples. Train, then read the exam and referee's checks. The messages reuse phrases across splits. The exam is small and cannot establish performance on real shipments.
4. Under **Who may use it?**, choose **Download sorter**. Unzip the archive. From the extracted directory run the following with Python 3.10 or newer.

```bash
python3 predict.py "The carrier has cancelled the lane"
```

The runner returns a label, scores and a `review` flag. Route uncertain cases to a person. Keep the file private because its vocabulary can contain words and phrases from training. Changing the online model cannot recall existing copies. The ZIP includes integration instructions, weights and a report.

If you choose to open a model to users, RowZero also gives it a page and an HTTP example. Anyone who knows the public page address can ask questions without a key. Use fictional data there. Downloads require training permission on the owning project. The ZIP supports eligible evaluated word-counting sorters only.

### When extra examples help

In **Model workshop → The data**, compare scores with and without generated rows. RowZero keeps real training rows alone if the improvement is small, inconsistent or costs recall on any class. The simple text sorter checks generated questions against real validation questions before using them. A paid request to write examples can still cost tokens when the sorter leaves them out. [Table checks](./docs/09-PLATFORM-SPEC.md#63-made-up-rows) · [Text checks](./docs/09-PLATFORM-SPEC.md#93-examples)

## How Nebius and NVIDIA are used

| Part | Model or service | Where in the code | State |
|---|---|---|---|
| Scoring orders and pricing fixes | NVIDIA KumoTabular, small | [`services/gpu_worker/adapters/tabular_foundation.py`](./services/gpu_worker/adapters/tabular_foundation.py) | Runs now, on CPU |
| One of the models compared in Model workshop | NVIDIA KumoTabular, small | [`services/gpu_worker/worker.py`](./services/gpu_worker/worker.py) | Runs now, on CPU |
| Scoring that reads the rules in words | NVIDIA Kumo-Labs TLP and KumoTabular, large | [`services/gpu_worker/Dockerfile.cuda`](./services/gpu_worker/Dockerfile.cuda) | Written, never run on a GPU |
| Web app, API, storage and scoring on one machine | Nebius AI Cloud GPU VM | [Full deployment](./docker-compose.nebius.yml) · [Checks](./scripts/check_nebius.py) | Compose configuration checked offline, pending a live run |
| "What happened here?" report, table from a picture, second AI that judges written answers | NVIDIA Nemotron 3.5 Super VL, on Nebius Token Factory | [`apps/api/app/services/forensics_agent.py`](./apps/api/app/services/forensics_agent.py) | Waits for a key, never run with one |
| Written screens, own AI by instructions, written examples, the language model in the comparison | NVIDIA Nemotron 3.5 Lightning, on Nebius Token Factory | [`apps/api/app/services/screens.py`](./apps/api/app/services/screens.py) | Waits for a key, never run with one |
| Calls to the language model | Nebius Token Factory through the `openai` SDK, no router | [`apps/api/app/services/nebius_llm.py`](./apps/api/app/services/nebius_llm.py) | Waits for a key, never run with one |
| Training and serving your own AI | Nebius AI Cloud jobs and endpoints; one suggested base model is `nvidia/Llama-3.1-Nemotron-Nano-8B-v1` | [`apps/api/app/services/own_ai/nebius_cloud.py`](./apps/api/app/services/own_ai/nebius_cloud.py) | Waits for a project and a spending limit, never run there |
| Saved state of the scoring worker, training files | S3-compatible object storage | [`services/gpu_worker/checkpoint_store.py`](./services/gpu_worker/checkpoint_store.py) | Checkpoints run now against a local store; never run on Nebius Object Storage |
| A copy of each step's timing | Nebius Tracing | [`apps/api/app/services/trace_export.py`](./apps/api/app/services/trace_export.py) | Waits for a key, never sent |
| A second opinion on fixes | NVIDIA Nemotron 3.5 Decision | not built | The app says "Not connected" |

The model names above are the first choice; the API picks from the list that Token Factory returns when it starts.

If `structured-data-models` is not installed (`make worker`), a simple stand-in model scores the orders and the app says so. `make worker-kumo` and `make dev` install NVIDIA's package. On a Mac, `make dev` runs the model inside a Linux container, where it is slower than started directly with `make worker-kumo`.

## How it was measured

[`docs/BENCHMARK_RESULTS.md`](./docs/BENCHMARK_RESULTS.md) records the `make bench` and `make bench-kumo` runs on 2026-12-21 UTC. Six made-up data sets have 150 test orders each. The last 35% follow a changed rule. [Some starting examples also come from the changed regime](./datasets/templates/generate_all.py#L133-L146). RowZero is compared with XGBoost. The score is out of 100, higher is better, averaged over the six (Macro-F1 times 100). These figures measure the scoring engines only.

| Labelled examples | XGBoost | RowZero, NVIDIA KumoTabular on CPU | RowZero, stand-in model | KumoTabular plus 4 corrections | Stand-in plus 4 corrections |
|---|---|---|---|---|---|
| 4 | 8.0 | 54.3 | 54.4 | 63.1 | 31.6 |
| 8 | 35.2 | 60.3 | 26.3 | 64.5 | 42.6 |
| 16 | 51.6 | 61.1 | 56.3 | 71.4 | 63.8 |
| 32 | 69.3 | 77.5 | 69.1 | 81.7 | 72.7 |

The first two RowZero columns use the same labelled rows as XGBoost, plus the business's rules. The "plus 4 corrections" columns have four more labelled rows than XGBoost.

- With the same rows, KumoTabular is ahead of XGBoost in 22 of 24 cases and behind in 2. The stand-in model is ahead in 11 and behind in 13.
- XGBoost is much cheaper to run. For 10,000 orders KumoTabular used 40.1 CPU-seconds to score them and 639.5 with the fixes priced as well. XGBoost used 0.06 to score them.
- How sure RowZero says it is stays further from how often it is right than XGBoost's figure, at every number of examples.
- The "unusual row" score does not pick out the orders under the new rule. It flagged 35 of 1,272 of them and 79 of 2,328 ordinary ones.
- 95th percentile on CPU with KumoTabular, each for its slowest data set: 167.1 ms to score one order, 292.9 ms to price its fixes.
- Not measured: the language model, anything on a GPU.

## Run it yourself

You need [`uv`](https://docs.astral.sh/uv/) and Podman or Docker. No key is needed.

```bash
cp .env.example .env
make verify-phase0     # licence, the Nebius address, NVIDIA's package
make seed-check        # the sample data is as generated
make dev               # builds and starts everything
```

Open [the walkthrough](http://localhost:3000/watch). The first start downloads images and NVIDIA's model weights, so it needs the internet. Check [the local API](http://localhost:3000/api/v1/health) for `status: ok` and the scoring engine name. Token Factory stays disconnected without a key.

To fill the businesses with a week of sample orders, run this in a second terminal:

```bash
make demo-seed         # about 3 minutes with the stand-in model; longer with NVIDIA's, not timed
```

Without containers for the app itself (Node is also needed):

```bash
make infra-up          # Postgres, Redis and an S3-compatible store
make api               # terminal 1
make worker-kumo       # terminal 2
cd apps/web && npm install && cd ../.. && make web   # terminal 3
```

Tests need the web packages on your machine (Node), also if you ran everything in containers:

```bash
cd apps/web && npm install && npx playwright install chromium && cd ../..   # the browser is only for test-e2e
make test
make lint
make test-e2e
```

[`docs/04`](./docs/04-TESTING-EVALS-AND-SUBMISSION.md) explains each.

## Connected apps

A started fix can change a line in a Google Sheet, open a GitHub to-do, add a calendar follow-up and post in a Slack channel, all through [Composio](https://composio.dev/). The four actions and their arguments are fixed in code; no model chooses them. Only the demo's own sample data is sent. Once a day [Tavily](https://tavily.com/) searches a short list of official sites and may offer a rule, which a person accepts or refuses. The hospital and subscription businesses are not searched.

Both have been tested against stand-ins only, never with a real key. [`docs/10`](./docs/10-KEYS.md) says how to connect them. Without keys the apps say "Not connected", each order still shows the message an app would get, and a practice order book inside the demo takes the fix.

## Limits and known weaknesses

- CPU only so far. No GPU run, no Token Factory call, no training on Nebius.
- The businesses and their orders are made up. Figures such as money at stake are expected values on that data, not money received. The two ready-made projects in Train your own AI use public text from Hugging Face.
- The stand-in model is behind XGBoost in 13 of 24 cases in the benchmark.
- The unusual-row score does not catch the new-rule orders.
- The model that runs now does not read the rules in words. A parser turns the parts it understands into yes/no columns. Reading the words needs the GPU model.
- Each business has 200 sample orders to replay. When they run out, the same ones come again under new numbers.
- Anyone on a public link can change a demo business. After an hour with no change, its rules, settings, apps, examples and models are put back, and the orders that waited for a yes wait again. Orders that visitors added stay for about a day, or until somebody presses “Clear and start again”.
- Rate limits and live replays live in one API process. Tables are created at start and there are no migrations.
- A picture you add is sent to the model as it is: personal details in it cannot be hidden first.
- All tests use stand-ins for outside services, so they do not show how a real language model, a real app or a Nebius GPU behaves.

## Documents

- [`docs/01-PRD.md`](./docs/01-PRD.md): the first product requirements
- [`docs/02-TECHNICAL-SPEC.md`](./docs/02-TECHNICAL-SPEC.md): architecture, tables, routes, settings
- [`docs/03-DESIGN-SYSTEM-AND-FRONTEND.md`](./docs/03-DESIGN-SYSTEM-AND-FRONTEND.md): how it looks, reads and moves
- [`docs/04-TESTING-EVALS-AND-SUBMISSION.md`](./docs/04-TESTING-EVALS-AND-SUBMISSION.md): tests and the submission checklist
- [`docs/05-ARCHITECTURE-DECISIONS-ADR.md`](./docs/05-ARCHITECTURE-DECISIONS-ADR.md): decision records
- [`docs/06-IMPLEMENTATION-TASK-CHECKLIST.md`](./docs/06-IMPLEMENTATION-TASK-CHECKLIST.md): done and open
- [`docs/07-DECISION-LOG.md`](./docs/07-DECISION-LOG.md): decisions and discoveries, by date
- [`docs/08-REDESIGN-PLAN.md`](./docs/08-REDESIGN-PLAN.md): the redesign plan of 2026-12-21
- [`docs/09-PLATFORM-SPEC.md`](./docs/09-PLATFORM-SPEC.md): accounts, record, automations, workshop, own AI, outside apps, limits
- [`docs/10-KEYS.md`](./docs/10-KEYS.md): which key switches on what, and where it comes from
- [`docs/11-NEBIUS.md`](./docs/11-NEBIUS.md) covers deployment, budget limits, NVIDIA verification and shutdown.
- [`docs/BENCHMARK_RESULTS.md`](./docs/BENCHMARK_RESULTS.md): measured results
- [`docs/FEATURE_MAP.md`](./docs/FEATURE_MAP.md): every screen and what tests it
- [`AGENTS.md`](./AGENTS.md): rules for coding agents
- [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)

## Licence

Apache License 2.0, see [`LICENSE`](./LICENSE).
