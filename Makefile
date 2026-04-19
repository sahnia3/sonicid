.PHONY: help setup dev build test lint clean \
        docker-up docker-down docker-logs \
        migrate-up migrate-down migrate-create \
        py-install py-test py-dev \
        go-build go-test go-dev \
        web-install web-build web-dev \
        ingest-sample ingest-local bench

-include .env
export

help:
	@echo "SonicID — Shazam-style audio fingerprinting"
	@echo ""
	@echo "Quickstart:"
	@echo "  make setup         # docker up, install deps, run migrations"
	@echo "  make dev           # start python + go + next.js in parallel"
	@echo ""
	@echo "Targets:"
	@echo "  setup              one-time install + docker + migrations"
	@echo "  dev                run python, go, next.js dev servers"
	@echo "  build              build Go binary + Next.js static output"
	@echo "  test               run all unit tests (Python + Go)"
	@echo "  docker-up          start postgres + fingerprint service"
	@echo "  docker-down        stop containers"
	@echo "  migrate-up         apply pending migrations"
	@echo "  migrate-down       roll back one migration"
	@echo "  ingest-local DIR=./data/mp3   ingest local mp3 directory"
	@echo "  ingest-sample      ingest FMA subset (100 tracks)"
	@echo "  bench              latency benchmark (100 synthetic queries)"

setup: docker-up py-install web-install migrate-up
	@echo ""
	@echo "Setup complete. Run 'make dev' to start services."

dev:
	@echo "Starting fingerprint (8001), go api (8080), next.js (3000)..."
	@trap 'kill 0' EXIT; \
	  (cd services/fingerprint && ./.venv/bin/uvicorn src.main:app --host 0.0.0.0 --port 8001 --reload) & \
	  (go run ./cmd/api) & \
	  (cd frontend && npm run dev) & \
	  wait

build: go-build web-build
	@echo "Build complete."

test: py-test go-test
	@echo "All tests passed."

clean:
	rm -rf bin/ services/fingerprint/.venv frontend/node_modules frontend/.next

# ---------- Docker ----------

docker-up:
	docker compose up -d postgres
	@echo "Waiting for postgres to be ready..."
	@until docker compose exec -T postgres pg_isready -U $${POSTGRES_USER:-sonicid} > /dev/null 2>&1; do sleep 1; done
	@echo "Postgres ready."

docker-down:
	docker compose down

docker-logs:
	docker compose logs -f

# ---------- Migrations ----------
# Uses the migrate CLI: https://github.com/golang-migrate/migrate

migrate-up:
	migrate -path migrations -database "$(DATABASE_URL)" up

migrate-down:
	migrate -path migrations -database "$(DATABASE_URL)" down 1

migrate-create:
	@read -p "Migration name: " name; \
	migrate create -ext sql -dir migrations -seq $$name

# ---------- Python ----------

py-install:
	cd services/fingerprint && python3 -m venv .venv && \
	  ./.venv/bin/pip install --upgrade pip && \
	  ./.venv/bin/pip install -r requirements.txt

py-test:
	cd services/fingerprint && ./.venv/bin/pytest -q

py-dev:
	cd services/fingerprint && ./.venv/bin/uvicorn src.main:app --reload --host 0.0.0.0 --port 8001

# ---------- Go ----------

go-build:
	go build -o bin/api ./cmd/api

go-test:
	go test ./internal/...

go-dev:
	go run ./cmd/api

# ---------- Frontend ----------

web-install:
	cd frontend && npm install

web-build:
	cd frontend && npm run build

web-dev:
	cd frontend && npm run dev

# ---------- Data ----------

ingest-local:
	@if [ -z "$(DIR)" ]; then echo "Usage: make ingest-local DIR=./data/mp3"; exit 1; fi
	cd services/fingerprint && ./.venv/bin/python ../../scripts/ingest_local.py --dir=$(DIR)

ingest-sample:
	cd services/fingerprint && ./.venv/bin/python ../../scripts/ingest_fma.py --limit=100

bench:
	cd services/fingerprint && ./.venv/bin/python ../../scripts/bench_query.py --n=100
