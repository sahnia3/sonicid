# SonicID — Claude Code Context

Shazam-style audio fingerprinting engine. Wang 2003 algorithm implemented from scratch.

## Stack

- **Go 1.22** + Chi router + pgx/v5 (match server, :8080)
- **Python 3.12** + FastAPI + numpy/scipy/librosa (DSP service, :8001)
- **Next.js 15** + React 19 + Tailwind 3 + Framer Motion (web UI, :3000)
- **PostgreSQL 16** (fingerprints + songs)
- Docker Compose for Postgres + Python service
- `migrate` CLI for schema migrations

## Commands

```bash
make setup           # one-time install + migrations
make dev             # runs python, go, next.js in parallel
make test            # python pytest + go test ./internal/...
make build           # go binary + next.js prod build
make migrate-up      # apply pending migrations
make ingest-local DIR=./data/mp3   # bulk ingest local mp3 directory
make bench           # latency benchmark
```

## Architecture map

- `cmd/api/main.go` — Go binary entry
- `internal/api/handlers.go` — HTTP handlers for `/identify`, `/songs`, `/stats`
- `internal/matcher/matcher.go` — histogram voting (core match logic; unit-tested)
- `internal/db/fingerprints.go` — batch lookup via `hash = ANY($1)` + `COPY` bulk insert
- `internal/fingerprint/client.go` — HTTP client to Python service
- `internal/ingestor/ingestor.go` — orchestrates fingerprint + song insert + fp bulk insert
- `services/fingerprint/src/peaks.py` — constellation map (PEAK_NEIGHBORHOOD_SIZE=20, AMP_FLOOR_DB=-40)
- `services/fingerprint/src/hashing.py` — 32-bit combinatorial hash (10+10+12 bit layout)
- `frontend/components/Recorder.tsx` — MediaRecorder state machine (idle/requesting/recording/processing)

## Gotchas

- **Go import collision**: `chi/v5` and `pgx/v5` both default to identifier `v5`. `internal/api/handlers.go` aliases pgx as `pgx5`.
- **Python type hints**: uses `str | None` PEP 604 syntax, requires Python 3.10+. The venv should be built with `python3.12`. The macOS system Python (3.9) won't run the service.
- **Hash layout is load-bearing**: `pack_hash(f1, f2, dt)` must produce the same hash at ingest and query time. Changing bit widths requires a re-index migration.
- **20 ms Δ quantization** in `matcher.Match` absorbs STFT frame misalignment between ingest/query. Don't remove without measuring match rate impact.
- **FMA audio archive is NOT committed**: 7.2 GB manual download. Only metadata is fetched automatically by `scripts/ingest_fma.py`.
- **pydub needs ffmpeg** installed on the host for local dev of the Python service. Docker image includes it.

## Testing guarantees

- `go test ./internal/matcher/...` — histogram voting: perfect alignment, noise rejection, confidence threshold, delta quantization.
- `pytest services/fingerprint/tests/` — determinism (same audio → same hashes), peak chronological ordering, hash bit-layout, hash fan-out cap, min/max Δ frame enforcement, full-pipeline synthetic chord progression.

## Tuning knobs

- `PEAK_NEIGHBORHOOD_SIZE` (peaks.py) — smaller = denser constellation = more hashes = more storage but better noise tolerance.
- `FAN_VALUE` (hashing.py) — targets per anchor. Raising it grows storage O(n) per track and matching robustness.
- `MATCH_MIN_CONFIDENCE` (env) — reject threshold. 0.04 is generous; tighten to 0.1+ for a production-like UX.

## Open work

- `/upload` currently posts directly to Go API — no auth. For a multi-tenant deploy, add auth middleware.
- No dedupe at ingest (uploading the same song twice creates two song rows). Hash the audio file and check before insert if this becomes a problem.
- No `migrations/000002_*` yet; first schema change goes there.
