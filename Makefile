.PHONY: verify-phase0 seed seed-check smoke-kumo infra-up infra-check infra-down api worker worker-kumo web dev gpu-up \
        test test-api test-api-pg test-gpu test-gpu-kumo test-scripts test-web test-e2e test-trainer allow-renting smoke-train check-apps bench bench-kumo lint lint-py lint-web podman-tune eval-llm measure-coverage gen-api-types demo-seed

UV := uv run --python 3.12
# Pinned: the worker leans on how a fit stores its context (ADR-008).
SDM := structured-data-models==0.4.0
BENCH_RUN = cd apps/api && PYTHONPATH=.:../../services/gpu_worker $(UV) --extra dev --with-requirements ../../services/gpu_worker/requirements.txt
COMPOSE ?= $(shell if podman compose version >/dev/null 2>&1; then echo "podman compose"; \
	elif command -v podman-compose >/dev/null 2>&1; then echo "podman-compose"; \
	else echo "docker compose"; fi)

verify-phase0:
	$(UV) --with $(SDM) scripts/verify_phase0.py

seed:
	$(UV) --with matplotlib datasets/templates/generate_all.py

seed-check:
	$(UV) --with matplotlib datasets/templates/generate_all.py --check

smoke-kumo:
	$(UV) --with $(SDM) --with pandas scripts/smoke_kumo_tabular_cpu.py

infra-up:
	$(COMPOSE) up -d postgres redis objectstore

infra-check:
	$(UV) --with boto3 scripts/check_infra.py

infra-down:
	$(COMPOSE) stop postgres redis objectstore

api:
	cd apps/api && $(UV) --extra dev uvicorn app.main:app --reload --port 8000 --timeout-keep-alive 3600

worker:
	cd services/gpu_worker && $(UV) --env-file ../../.env --with-requirements requirements.txt uvicorn server:app --port 8090 --timeout-keep-alive 3600

worker-kumo:
	cd services/gpu_worker && $(UV) --env-file ../../.env --with-requirements requirements.txt --with $(SDM) uvicorn server:app --port 8090 --timeout-keep-alive 3600

web:
	cd apps/web && npm run dev

dev: seed
	$(COMPOSE) up --build

gpu-up:
	$(COMPOSE) -f docker-compose.nebius-gpu.yml up --build -d

test-api:
	cd apps/api && $(UV) --extra dev pytest tests -v

test-api-pg:
	cd apps/api && TEST_DATABASE_URL=postgresql+asyncpg://rowzero:rowzero@localhost:5433/rowzero_test $(UV) --extra dev pytest tests -v

test-gpu:
	cd services/gpu_worker && $(UV) --with-requirements requirements.txt pytest tests -v

test-gpu-kumo:
	cd services/gpu_worker && $(UV) --with-requirements requirements.txt --with $(SDM) pytest tests -v

test-scripts:
	$(BENCH_RUN) pytest ../../scripts/tests -v

# The group `trainer` (torch, transformers, peft) is large and only these tests need it.
test-trainer:
	$(UV) --with-requirements services/trainer/requirements.txt pytest services/trainer/tests -v

# Lets one team spend the owner's GPU money: make allow-renting TEAM=<id>
allow-renting:
	cd apps/api && PYTHONPATH=. $(UV) python ../../scripts/allow_renting.py

# The first real run on Nebius. It costs money: make smoke-train TEAM=<id> SMOKE_ARGS='--approve-usd 3'
smoke-train:
	cd apps/api && PYTHONPATH=. $(UV) python ../../scripts/smoke_train.py $(SMOKE_ARGS)

# One real call to each outside part that is set up in .env: make check-apps CHECK_ARGS='--read-only'
check-apps:
	cd apps/api && PYTHONPATH=. $(UV) python ../../scripts/check_apps.py $(CHECK_ARGS)

eval-llm:
	cd apps/api && PYTHONPATH=.:../../services/gpu_worker $(UV) --extra dev python -m evals.run

measure-coverage:
	cd apps/api && PYTHONPATH=.:../../services/gpu_worker $(UV) --extra dev --with-requirements ../../services/gpu_worker/requirements.txt --with $(SDM) python ../../scripts/measure_delta_ev_coverage.py

gen-api-types:
	cd apps/api && UPDATE_OPENAPI=1 $(UV) --extra dev pytest tests/test_openapi_snapshot.py -q
	cd apps/web && npm run gen:api

# Fills a demo profile through a running API, then lays its orders over the past week in the API's database
# (DATABASE_URL). SEED_ARGS='--rows 60 --skip-arena' changes the first; DEMO_API names the API for both.
# Takes about 3 minutes (187 s with its comparisons, in one process on SQLite with the CPU fallback engine and no
# Token Factory key; not timed with the NVIDIA worker).
DEMO_API ?= http://localhost:8000/api/v1
demo-seed:
	$(UV) scripts/seed_demo.py $(SEED_ARGS) --api $(DEMO_API)
	cd apps/api && PYTHONPATH=. $(UV) python ../../scripts/spread_week.py --api $(DEMO_API)

test-e2e:
	cd apps/web && npx playwright test

# The build is a test: Next bundles its own React, and only the build notices a package that needs a newer one.
test-web:
	cd apps/web && npm test && npm run build

test: test-scripts test-gpu test-api test-web

bench: seed
	$(BENCH_RUN) python ../../scripts/run_reproducible_benchmarks.py --engine cpu-dev-fallback $(BENCH_ARGS)

bench-kumo: seed
	$(BENCH_RUN) python ../../scripts/run_reproducible_benchmarks.py --engine kumo-tabular-small-cpu $(BENCH_ARGS)

lint-py:
	uvx ruff check .
	uvx ruff format --check .
	cd apps/api && $(UV) --extra dev lint-imports

lint-web:
	cd apps/web && npm run typecheck && npm run lint

lint: lint-py lint-web

# Restarts the Podman machine, which stops EVERY container in it (other projects included).
podman-tune:
	@printf 'This stops all Podman containers, sets the machine to 2048 MB and restarts it. Continue? [y/N] ' && read ans && [ "$$ans" = y ]
	podman machine stop
	podman machine set --memory 2048
	podman machine start
