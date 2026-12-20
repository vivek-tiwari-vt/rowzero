.PHONY: verify-phase0 seed dev gpu-up test test-api test-gpu test-e2e bench lint clean

verify-phase0:
	python3 scripts/verify_phase0.py

seed:
	python3 datasets/templates/generate_all.py

dev: seed
	docker compose up --build

gpu-up:
	docker compose -f docker-compose.nebius-gpu.yml up --build -d

test-api:
	cd apps/api && pytest tests -v

test-gpu:
	cd services/gpu_worker && pytest tests -v

test-e2e:
	cd apps/web && npx playwright test

test: test-gpu test-api

bench: seed
	python3 scripts/run_reproducible_benchmarks.py

lint:
	ruff check apps/api services/gpu_worker scripts datasets
	cd apps/web && npm run typecheck
