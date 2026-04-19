<div align="center">

# SonicID

### Shazam-style music identification, implemented from scratch.

Record five seconds of audio. Identify the song in under a second.
A polyglot implementation of the Wang 2003 algorithm — Python for DSP, Go for matching, Next.js for UI.

![Go](https://img.shields.io/badge/Go-1.22-00ADD8?style=flat-square&logo=go&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=next.js&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?style=flat-square&logo=fastapi&logoColor=white)
![Tests](https://img.shields.io/badge/tests-14%20passing-22c55e?style=flat-square)

</div>

---

## Demo

![Constellation map](docs/constellation.png)

*Top: a log-magnitude spectrogram. Bottom: the sparse "constellation map" of peak bins fed into the hashing stage. Every cyan dot becomes part of the song's signature.*

## How it works

```mermaid
flowchart LR
    A[Audio in<br/>mp3 / wav / webm] --> B[Decode to 11,025 Hz mono]
    B --> C[STFT<br/>2048-sample Hann window<br/>512-sample hop]
    C --> D[Peak picking<br/>2D max-filter<br/>~30 peaks/sec]
    D --> E[Combinatorial hashing<br/>10+10+12 bit packed<br/>fan-out 15]
    E --> F[Postgres lookup<br/>hash = ANY $1]
    F --> G[Histogram voting<br/>Δ = db_offset − query_offset]
    G --> H[Best song + confidence]
```

### 1. Peak picking (constellation map)

A log-magnitude spectrogram is noisy; exact pixel values drift under compression, reverb, or playback. What *doesn't* drift is the location of the loudest bins — local maxima. We sparsify the spectrogram to roughly 30 peaks per second using `scipy.ndimage.maximum_filter` with a 20-wide neighborhood.

### 2. Combinatorial hashing

Single peaks aren't distinctive enough. Instead, each anchor peak is paired with the next 15 peaks in its "target zone" (0.1 s to 9.3 s out). Every pair becomes a 32-bit hash:

```
hash = f_anchor[10 bits] | f_target[10 bits] | Δt[12 bits]
```

A 30-second track produces ~1,500 hashes. 500 tracks → ~750K rows, all in a single `BIGINT` column with a standard BTREE index.

### 3. Histogram voting (the "coherent match" step)

Query fingerprints are looked up in batch: `SELECT hash, song_id, offset_ms FROM fingerprints WHERE hash = ANY($1)`.

For every hit, we compute `Δ = db_offset − query_offset`. A real match produces many hits that *all share the same Δ* — they line up in time. Random collisions scatter across all Δ values. The `(song_id, Δ)` bucket with the highest count wins; confidence = `top_count / query_fp_count`.

## Architecture

```mermaid
flowchart LR
    subgraph Browser[Browser]
        UI[Next.js 15<br/>App Router]
        Rec[MediaStream →<br/>ScriptProcessor →<br/>Float32 PCM → WAV]
    end
    subgraph API[Go API :8080]
        R[chi router]
        M[Histogram voting<br/>matcher]
    end
    subgraph DSP[Python DSP :8001]
        F[FastAPI +<br/>scipy + librosa]
    end
    DB[(PostgreSQL 16<br/>songs + fingerprints)]

    UI --> Rec
    Rec -->|WAV audio| R
    R --> F
    F -->|hashes + offsets| R
    R --> M
    M -->|hash = ANY $1| DB
    DB --> M
    M -->|match + candidates| UI
```

**Why polyglot?** Python owns the DSP because `numpy`, `scipy`, and `librosa` are unmatched — Go's audio ecosystem is thin. Go owns the match path because batch `BIGINT` lookups plus histogram voting benefit from a compiled runtime and predictable GC.

## Performance

![Latency](docs/latency.png)

| Metric | Value |
|---|---|
| Median query latency | **153 ms** (5-second clip, 500-track index) |
| Throughput | ~6 queries/sec per Go instance, single-threaded Python DSP |
| Index size (500 tracks) | ~750K fingerprint rows, ~80 MB |
| Fingerprint density | ~30 peaks/sec → ~1,500 hashes per 30-sec track |
| Storage per hash | `BIGINT` (8 bytes) + `INT` song_id (4 bytes) + `INT` offset_ms (4 bytes) |

## Quick start

```bash
git clone https://github.com/sahnia3/sonicid && cd sonicid
cp .env.example .env

# One-time setup: Postgres, Python venv, Next.js deps, migrations
make setup

# Run all three services in parallel
make dev
```

Open http://localhost:3000, click record, and identify songs from the seeded library.

### Prerequisites
- Docker + Docker Compose (or a local Postgres)
- Go 1.22+
- Python 3.12+
- Node 18+
- `ffmpeg` on PATH (for MP3 ingest)
- [`migrate`](https://github.com/golang-migrate/migrate) CLI

### Seeding the index

```bash
# Your own MP3 collection
make ingest-local DIR=~/Music

# Or fetch CC-licensed samples
mkdir -p data/demo && cd data/demo
for i in 1 2 3 4 5 6 7 8; do
  curl -O https://www.soundhelix.com/examples/mp3/SoundHelix-Song-$i.mp3
done
cd ../..
make ingest-local DIR=./data/demo
```

## API

| Method | Path | Body | Response |
|---|---|---|---|
| `POST` | `/api/v1/identify` | `multipart: audio=<blob>` | `{ match, candidates[], query_ms, fp_count }` |
| `POST` | `/api/v1/songs` | `multipart: audio + title + artist` | `{ song_id, fp_count }` |
| `GET`  | `/api/v1/songs` | — | `[Song...]` |
| `GET`  | `/api/v1/stats` | — | `{ song_count, fp_count, avg_query_ms_24h }` |

Example response:

```json
{
  "match": {
    "song_id": 3,
    "title": "SoundHelix-Song-3",
    "artist": "Unknown",
    "confidence": 0.68,
    "score": 44,
    "offset_in_song_ms": 30000
  },
  "candidates": [
    { "song_id": 3, "score": 44, "confidence": 0.68 },
    { "song_id": 8, "score": 1,  "confidence": 0.015 }
  ],
  "query_ms": 153,
  "fp_count": 65
}
```

## Repository layout

```
sonicid/
├── cmd/api/main.go           Go entry point, chi router
├── internal/
│   ├── api/                  handlers, router, middleware
│   ├── db/                   pgx pool, songs + fingerprints queries
│   ├── matcher/              histogram voting (unit-tested)
│   ├── ingestor/             song + fingerprint insert flow
│   ├── fingerprint/          HTTP client to Python service
│   └── config/               env loading
├── services/fingerprint/     Python FastAPI DSP service
│   ├── src/                  audio, spectrogram, peaks, hashing
│   ├── tests/                14 pytest cases
│   └── Dockerfile
├── frontend/                 Next.js 15 App Router
│   ├── app/                  /, /library, /upload, /stats
│   └── components/           Recorder, Visualizer, MatchResult, FileIdentify
├── migrations/               numbered SQL migrations
├── scripts/                  ingest_local, ingest_fma, bench_query, gen_visuals
└── docs/                     constellation.png, latency.png
```

## Testing

```bash
make test              # runs both suites
make py-test           # 14 cases: determinism, peaks, hashing, synthetic E2E
make go-test           # matcher histogram voting
```

All tests pass without mocks. The Python end-to-end tests assert that:
- The pipeline is deterministic (same audio → bit-identical fingerprints).
- A 3-second slice of a 10-second clip produces overlapping fingerprints with the full clip (Shazam's core invariant).
- Hash bit-layout is stable and reversible.

## Design notes

- **Polyglot by design.** Python for DSP, Go for matching, TypeScript for UI. Each tool where it shines.
- **Database-first.** The entire index is plain Postgres — no bespoke format, no external search engine. The Wang paper works because BTREE index lookups are cheap.
- **Browser-side WAV encoding.** Chromium `MediaRecorder` emits a streaming WebM with no Cues section that ffmpeg 8+ refuses to parse. We capture raw `Float32` PCM via `ScriptProcessor`, encode a plain 16-bit WAV in the browser, and send that instead. Server-side `libsndfile` reads WAV natively — zero ffmpeg involvement on the query path.
- **Time quantization.** Histogram buckets are 20 ms wide, absorbing the 1–2 frame jitter STFT causes between ingest and query offsets.
- **Reference-implementation parameters.** 11,025 Hz, window 2048, hop 512, 20-wide peak neighborhood, fan-out 15, hash 32 bits. Everything in the code matches the paper.

## References

- Wang, A. (2003). *[An Industrial-Strength Audio Search Algorithm](https://www.ee.columbia.edu/~dpwe/papers/Wang03-shazam.pdf)*. ISMIR.
- Defferrard, M. et al. (2017). *[FMA: A Dataset for Music Analysis](https://github.com/mdeff/fma)*.

## License

MIT.
