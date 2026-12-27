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

# Full stack on a single Nebius GPU VM. Keep this separate from the development .env and volumes.
NEBIUS_ENV ?= .env.nebius.local
DOCKER_COMPOSE ?= docker compose
NEBIUS_PROJECT = --project-name rowzero-nebius -f docker-compose.yml -f docker-compose.nebius.yml
NEBIUS_STACK = $(DOCKER_COMPOSE) $(NEBIUS_PROJECT) --env-file "$(NEBIUS_ENV)"
# Standalone CUDA tests use in-memory objects. They never need the API service or any credentials.
NEBIUS_TEST_STACK = env -i PATH="$$PATH" HOME="$$HOME" SITE_URL=https://example.invalid NEBIUS_API_KEY=offline \
	POSTGRES_PASSWORD=offline-password-fixture S3_ACCESS_KEY_ID=offline-store \
	S3_SECRET_ACCESS_KEY=offline-storage-fixture WORKER_TOKEN=offline-only-worker-token-fixture \
	PII_HASH_SECRET=offline-only-pii-hash-secret-fixture $(DOCKER_COMPOSE) $(NEBIUS_PROJECT) --env-file /dev/null
.PHONY: nebius-dry-run nebius-init nebius-config nebius-cuda nebius-up nebius-seed nebius-check nebius-nvidia nebius-stop

# Validate the actual Compose merge without loading a user's environment or contacting a daemon.
nebius-dry-run:
	@$(NEBIUS_TEST_STACK) config --format json | python3 scripts/check_nebius.py --config

nebius-init: nebius-dry-run
	@python3 scripts/check_nebius.py --init

nebius-config:
	@$(NEBIUS_STACK) config --format json | python3 scripts/check_nebius.py --config

# Run before starting the persistent worker so that only one copy of the weights occupies VRAM.
nebius-cuda: nebius-dry-run
	@running="$$($(NEBIUS_TEST_STACK) ps --status running -q gpu_worker)" && test -z "$$running" || { echo "Could not confirm an idle worker. Run this check on a fresh VM."; exit 1; }
	@$(NEBIUS_TEST_STACK) build gpu_worker
	@$(NEBIUS_TEST_STACK) run --rm --no-deps -T gpu_worker python -m pytest tests -v -m cuda --log-cli-level=INFO

nebius-up: nebius-config
	$(NEBIUS_STACK) up --build -d --wait --wait-timeout 1800

nebius-seed: nebius-config
	$(NEBIUS_STACK) exec -T api python /workspace/scripts/seed_demo.py --api http://127.0.0.1:8000/api/v1 --rows 60 --skip-arena --skip-workshop
	$(NEBIUS_STACK) exec -T api python /workspace/scripts/spread_week.py --api http://127.0.0.1:8000/api/v1

nebius-check: nebius-config
	python3 scripts/check_nebius.py

# Billable Token Factory evaluation on the VM. Keep its temporary database separate from the demo.
nebius-nvidia: nebius-config
	$(NEBIUS_STACK) run --rm --no-deps -T -e WORKER_TOKEN= -e PYTHONPATH=/app:/worker \
	  -v "$(CURDIR)/datasets:/datasets:ro" -v "$(CURDIR)/services/gpu_worker:/worker:ro" \
	  -v "$(CURDIR)/apps/api/evals:/app/evals:ro" -v "$(CURDIR)/apps/api/evals/reports:/app/evals/reports:rw" \
	  api python -m evals.run --require-nvidia

# Stops only containers. Compute and storage are billed separately by Nebius.
nebius-stop:
	$(NEBIUS_STACK) stop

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
