# AGENTS.md: working on RowZero 3.0

RowZero flags orders that are about to go wrong, prices each fix, and starts it or asks first. Entry for the Nebius AI Builder Hackathon (deadline 11 March 2027, 12:00 PT).

## Read first
`docs/09` (what it does), `docs/02` (how it is built), `docs/03` (looks and words), `docs/05` (decisions), `docs/06` (open items). `docs/07` is the decision log: add entries, never rewrite old ones.

## Folders

| Folder | Holds |
|---|---|
| `apps/web` | Next.js 16 web app; browser tests in `e2e/` |
| `apps/api` | FastAPI: `routes` → `services` → `db` → `models`, `schemas`; tests; `evals/` |
| `services/gpu_worker` | scoring worker |
| `services/trainer` | the training script run on Nebius |
| `datasets/templates` | the six made-up businesses |
| `scripts` | checks, seed, benchmark |

## Commands
`make dev` (everything in containers), `make infra-up` then `make api`, `make worker` or `make worker-kumo`, `make web`. Before you call something done: `make test`, `make lint`, and `make test-e2e` for a screen (`docs/04`).

## Rules
1. Keep `/LICENSE` (Apache-2.0) at the root.
2. Language models: Nebius only, through the official `openai` SDK, never a router. Token Factory calls stay in `nebius_llm.py`.
3. `sdm` and `torch` only in `services/gpu_worker/adapters/tabular_foundation.py`; `duckdb` only in `forensics_sandbox.py` (`ruff.toml` checks).
4. Every number a model states is verified by a query or not shown.
5. No sign-in is needed to use a demo. Only renting a GPU asks for it.
6. Nothing is claimed that did not happen: a missing key says "Not connected", what was not measured says "Not measured".
7. All times in UTC. Never commit `.env` or a key.
8. A screen change updates `docs/FEATURE_MAP.md` in the same commit; a box in `docs/06` is ticked only after its tests pass.
9. Containers: Podman or Docker. Postgres is on host port 5433. Never restart the Podman machine without asking.

## Current Status

2026-12-27 UTC. Signed query figures are checked in reports. Workshop and the text sorter now compare generated examples against real-only training before using them. Orders shows counts and dollars at stake for each problem. Its table summary follows chart filters. Browser setup fills all six demo businesses in its own database.

- Verified CPU scoring and separate checks for PostgreSQL concurrency, S3-compatible recovery and cached Kumo CPU predictions. The temporary laptop preview is retired. There is no active public URL.
- The [Nebius runbook](docs/11-NEBIUS.md) uses an isolated single-VM stack. The Compose dry run and offline provider tests passed. The app cannot rent additional machines in this profile.
- Owners with training permission can download an eligible evaluated word-counting sorter. A guest trained the [freight example](datasets/freight-messages.txt) and downloaded it in a temporary test stack. A second visitor could not download it. Five test predictions matched after opening the question page and running the ZIP offline. The question page is public once opened. Keep model downloads private.
- The Nebius profile and browser tests now train the bundled fictional freight sorter before the first visit. In a signed-out browser it returned `route` for a cancelled lane. This classifier runs on CPU, independently of CUDA and Token Factory.
- Next, verify balance, expiry, quota and a provider-side stop plan before starting any resource. On an authorized Nebius VM verify all eight CUDA cases, all six businesses and the strict Super VL evaluation. Real training, inference, charges and continuous public availability remain unverified. See [testing and submission](docs/04-TESTING-EVALS-AND-SUBMISSION.md).
