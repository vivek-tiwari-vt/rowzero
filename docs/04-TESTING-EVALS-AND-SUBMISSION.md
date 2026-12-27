# Testing, evals and submission: RowZero 3.0

Use the `Makefile` and `uv run --python 3.12` for the Python suites. They use stand-ins for external providers. [Nebius deployment checks](./11-NEBIUS.md) use a standard-library host probe and the interpreters inside the images. Only the live deployment and provider checks require credentials.

## 1. Server

| Command | What it runs |
|---|---|
| `make test-api` | `apps/api/tests`, one SQLite file per test |
| `make test-api-pg` | the same on Postgres, database `rowzero_test` (needs `make infra-up`; a database whose name does not end in `_test` is refused) |
| `make test-scripts` | `scripts/tests` |
| `make lint-py` | `ruff check`, `ruff format --check`, import-linter |
| `make verify-phase0` | licence, the Nebius address, NVIDIA's package |
| `make seed-check` | the sample data is as generated |
| `make gen-api-types` | rewrites the OpenAPI snapshot and the web types after a contract change |

A few tests measure speed and want the machine to themselves: `-k "quickly or under_three_seconds or test_split"`.

## 2. Scoring worker and trainer

| Command | What it runs |
|---|---|
| `make test-gpu` | `services/gpu_worker/tests` on the stand-in engine |
| `make test-gpu-kumo` | the same on NVIDIA KumoTabular small, on CPU |
| `make test-trainer` | `services/trainer/tests` (downloads torch and transformers) |

The tests marked `s3` need `make infra-up`. Use `make test-api-pg` for the PostgreSQL concurrency tests and `make test-gpu-kumo` for the cached versus fresh NVIDIA predictions. On a Nebius GPU machine with the model dependencies installed, run `GPU_EXECUTION_BACKEND=cuda pytest tests -v -m cuda` in `services/gpu_worker`. A missing device or a model that fails to load fails this command. With automatic selection a CPU worker skips the CUDA tests. A successful local CPU run does not establish GPU readiness.

## 3. Web

The web commands need Node and the packages on your machine, also if the app runs in containers: `cd apps/web && npm install`.

| Command | What it runs |
|---|---|
| `make test-web` | unit tests of `src/lib` (`npm test`), then a production build |
| `make lint-web` | `tsc --noEmit` and ESLint |

## 4. Browser tests

Install the browser once: `cd apps/web && npm install && npx playwright install chromium`. Only these tests need it.

`make test-e2e` (`cd apps/web && npx playwright test`). On 2026-12-22 all of it passed against a filled week of sample orders: 21 journeys on desktop, 19 on phone, 345 page checks and 26 chart tests (`charts.spec.ts`, which needs the development server).

- It starts its own worker (port 8190), API (8100, on a temporary SQLite file, with provider keys emptied) and production web build (3100). Setup runs the existing demo seeder with a target of 60 orders per business, including the workshop runs and a week of sample dates. The screen checks in [docs/03 §1.1](./03-DESIGN-SYSTEM-AND-FRONTEND.md#11-how-full-a-screen-is) depend on that filled state. Playwright and the Nebius profile use the bundled freight sorter. The default development stack loads the optional text projects from Hugging Face. Set `E2E_BASE_URL` to test an existing test stack instead. Setup leaves that stack unseeded and journeys can change its data.
- The production build deliberately omits the chart development page. Run `make web` locally, then `cd apps/web && E2E_BASE_URL=http://localhost:3000 npx playwright test charts.spec.ts --project=desktop` for those checks.
- Projects: `walk` loads each page once in both themes and sizes, `judge` checks what it collected (`checks`, `axe`, `finish`, `density`), `desktop` (1440 by 900) and `phone` (390 by 844) run the journeys.
- Run one project with `npx playwright test --project=desktop`.

What each screen is covered by: [`docs/FEATURE_MAP.md`](./FEATURE_MAP.md).

## 5. Evals and measurements

| Command | What it does |
|---|---|
| `make eval-llm` | Runs `apps/api/evals/cases.json` against Token Factory with `NEBIUS_API_KEY`. Writes accuracy, tokens and cost to `apps/api/evals/reports/`, prints group results and exits with status 1 if any case failed. The harness is tested without a key in `test_llm_evals.py`. |
| `make nebius-nvidia` | Billable, isolated evaluation. Requires the exact NVIDIA model in the list, selection and each reply, complete usage and every case passing. Each invocation has a fresh spending ledger. [Runbook](./11-NEBIUS.md) |
| `make bench`, `make bench-kumo` | rewrite [`docs/BENCHMARK_RESULTS.md`](./BENCHMARK_RESULTS.md): XGBoost against RowZero with 4 to 32 labelled rows, latency and cost. The language-model lane and the GPU tier have not been run |
| `make measure-coverage` | how often a worthwhile fix is found, into `docs/measurements/` |
| `make check-apps` | one real call to each outside part that is set up in `.env` |
| `make smoke-train TEAM=<id> SMOKE_ARGS='--approve-usd 3'` | the first real training run on Nebius, for a team with an admin. Needs the Nebius settings. It costs money and has not been run. Without `--approve-usd` it prints the estimate and starts nothing |

## 6. Submission

Checked against the [official rules](https://nebiusaibuilderhackathon.devpost.com/rules) on 2026-12-27. Check again before submitting.

**Deadline: Thursday 11 March 2027, 12:00 PT.** Judging runs to 9 April 2027.

**Four equally weighted criteria**

| Criterion | Where to show it |
|---|---|
| Technological Implementation | the worker, the record, the referee, the limits, the tests |
| Presentation and Documentation | the README's first screen, Watch it work, the video |
| Potential Impact | the six businesses, Results |
| Quality of the Idea | a fix priced and started before the order goes wrong |

**Prizes.** Section 8 allows one overall prize and at most one bonus per project. Overall prizes pay $20,000, $15,000 and $10,000. Grand Prize plus NVIDIA would be $25,000 cash. Enter a bonus category only after demonstrating the qualifying functionality in the submitted version.

| Bonus prize | What exists now | Open |
|---|---|---|
| Best Use of NVIDIA (needs meaningful use of Nemotron 3.5 Super VL) | the order report, picture to table and judging of written answers are built for it; KumoTabular runs on CPU | a real Nemotron call, with a Token Factory key |
| Tavily ($5,000 in credits) | a daily search of official sites that may offer a rule, tested against stand-ins | demonstrate a live search and its effect in the app |
| Composio (one year of Pro and $4,000 in credits) | four fixed actions, tested against stand-ins | demonstrate an authorized runtime action in a test destination |

- [ ] Each demonstrated bonus selected and explained on Devpost
- [ ] Submitted on Devpost before the deadline
- [ ] Public repository with `LICENSE` at the root; GitHub's About shows Apache-2.0
- [ ] Hosted inference calls Nebius Token Factory directly; the core AI compute runs on Nebius AI Cloud
- [ ] A run with a real Token Factory key, and Nemotron visible in the demo
- [ ] Public demo link that stays up to 9 April 2027
- [ ] Public YouTube video under 3 minutes whose audio says how Nebius AI Cloud and Token Factory are used. It claims only what was run
- [ ] Judges' account in Devpost's private testing notes, never in this repository. Nothing needs it: every demo business opens without signing in. A new host has a new database, so make it again there
- [ ] Write-up addresses the four criteria

## 7. References

- Hackathon rules: `https://nebiusaibuilderhackathon.devpost.com/`
- Nebius: `https://docs.nebius.com/`
- NVIDIA structured data models: `https://docs.nvidia.com/sdgm/structured-data-models/llms.txt`
