<div align="center">

![Go](https://img.shields.io/badge/Go-1.22-00ADD8?style=flat-square&logo=go&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=next.js&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?style=flat-square&logo=fastapi&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

# SonicID

**Shazam-style audio fingerprinting engine, built from scratch.**

Record five seconds of audio. The system identifies the song in under a second. No third-party fingerprinting libraries — the algorithm is the [Wang 2003 paper](https://www.ee.columbia.edu/~dpwe/papers/Wang03-shazam.pdf) implemented end-to-end in three languages.

`Polyglot architecture` | `14 tests passing` | `141 ms median latency` | `3,429 lines of code`

</div>

---

## What It Does

SonicID hears music through a microphone or an uploaded file, computes a sparse acoustic signature from the spectrogram, and matches that signature against an indexed library of pre-fingerprinted tracks. Robust to background noise, compression, and lossy speaker-to-mic recording.

| Feature | Description |
|---|---|
| **Live Microphone Identify** | Captures raw PCM via Web Audio API, encodes WAV in-browser, streams to the matcher service. Sub-second round-trip. |
| **File Upload Identify** | Drag and drop an MP3, WAV, FLAC, M4A, OGG, or WebM file for instant identification. |
| **Library Ingest** | Bulk-ingest a folder of audio files into the fingerprint index. ~1,500 fingerprints per 30-second track. |
| **Constellation Map Visualization** | Spectrogram peak picking rendered as a live "star chart" so you can see what the matcher actually keys on. |
| **Browser-Native PCM Pipeline** | Bypasses MediaRecorder's broken WebM streaming on Chromium browsers. Captures raw 48 kHz audio via AudioWorklet. |
| **Match Confidence Scoring** | Histogram-voting score normalized against query fingerprint count. Returns `match`, `score`, `confidence`, `offset_in_song`. |

---

## Architecture

```mermaid
flowchart LR
    A[Browser Mic\nor File Upload] --> B[Web Audio API\nWAV encoding]
    B --> C[Go API\n:8080 / chi router]
    C --> D[Python DSP\n:8001 / FastAPI]
    D --> D1[Spectrogram]
    D --> D2[Constellation Map]
    D --> D3[Combinatorial Hashing]
    D --> C
    C --> E[(PostgreSQL\nfingerprints + songs)]
    E --> F[Histogram Voting]
    F --> G[Match + Confidence]
    G --> A

    style A fill:#1a1a2e,stroke:#e2e8f0,color:#e2e8f0
    style B fill:#16213e,stroke:#e2e8f0,color:#e2e8f0
    style C fill:#0d9488,stroke:#e2e8f0,color:#e2e8f0
    style D fill:#0f3460,stroke:#e2e8f0,color:#e2e8f0
    style D1 fill:#1a1a2e,stroke:#e2e8f0,color:#e2e8f0
    style D2 fill:#1a1a2e,stroke:#e2e8f0,color:#e2e8f0
    style D3 fill:#1a1a2e,stroke:#e2e8f0,color:#e2e8f0
    style E fill:#4169E1,stroke:#e2e8f0,color:#e2e8f0
    style F fill:#16213e,stroke:#e2e8f0,color:#e2e8f0
    style G fill:#0d9488,stroke:#e2e8f0,color:#e2e8f0
```

The system is **deliberately polyglot**. Python owns the digital signal processing because `numpy`, `scipy`, and `librosa` are unmatched for FFTs and peak picking. Go owns the matching path because batch `BIGINT` index lookups plus histogram voting belong in a compiled runtime that doesn't have to wake the GIL on every query.

---

## How a Single Identification Works

```mermaid
sequenceDiagram
    actor User
    participant Browser as Next.js Browser
    participant Go as Go API
    participant Py as Python DSP
    participant PG as PostgreSQL

    User->>Browser: Tap record (5 sec)
    Browser->>Browser: AudioWorklet captures Float32 PCM
    Browser->>Browser: Encode WAV (16-bit @ 48kHz)
    Browser->>Go: POST /api/v1/identify (multipart WAV)
    Go->>Py: POST /fingerprint (raw audio)
    Py->>Py: Decode → mono 11,025 Hz
    Py->>Py: STFT (window 2048, hop 512)
    Py->>Py: Peak pick (max-filter neighborhood 20)
    Py->>Py: Combinatorial hash (10+10+12 bits)
    Py-->>Go: 65 fingerprints
    Go->>PG: SELECT WHERE hash = ANY($1)
    PG-->>Go: ~200 candidate hits
    Go->>Go: Histogram voting (20ms quantization)
    Go-->>Browser: {match, confidence: 0.677, query_ms: 141}
    Browser-->>User: SoundHelix-Song-3 (67.7% confidence)
```

---

## The Algorithm (Wang 2003)

The Wang algorithm has four stages. Each one survives in the codebase as a standalone function so the pipeline is easy to inspect.

### 1. Spectrogram

Audio is decoded to mono and resampled to 11,025 Hz (music information lives below 5.5 kHz, no point burning compute on higher frequencies). A short-time Fourier transform with a 2048-sample Hann window and 512-sample hop produces a magnitude spectrogram of shape `(freq_bins, time_bins)`.

### 2. Constellation Map

Most spectrogram bins are noise. We sparsify by finding local maxima with `scipy.ndimage.maximum_filter` over a 20-bin neighborhood, then thresholding by amplitude. The result is a sparse 2D scatter — a "star chart" of perceptually salient peaks. Roughly 30 peaks per second of audio.

### 3. Combinatorial Hashing

A single peak isn't distinctive. Pairs of peaks are. For each anchor peak, the algorithm fans out to the next 15 peaks within a target zone (0.1–9.3 seconds out) and packs each pair into a 32-bit hash:

```
hash = f_anchor[10 bits] | f_target[10 bits] | Δt[12 bits]
```

A 30-second track produces ~1,500 hashes. The resulting `BIGINT` column gets a standard B-tree index in Postgres — exact-equality lookups stay fast even at billions of rows.

### 4. Histogram Voting

At query time, every fingerprint hash is looked up via `WHERE hash = ANY($1)`. For each hit, the matcher computes `Δ = db_offset − query_offset`. A real match produces hits that all share roughly the same Δ — they line up in time. Random collisions scatter across the timeline. The `(song_id, Δ)` bucket with the highest count wins; confidence is `top_count / query_fp_count`.

A 20 ms time quantization absorbs the 1–2 frame jitter between ingest-time and query-time STFT alignment.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Matcher API** | Go 1.22, Chi v5, pgx/v5, slog |
| **DSP Service** | Python 3.12, FastAPI 0.115, NumPy, SciPy, librosa, soundfile, pydub |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, Framer Motion, lucide-react |
| **Database** | PostgreSQL 16 (B-tree on `hash`, foreign key to `songs`) |
| **Audio Capture** | Web Audio API, AudioWorkletNode, in-browser WAV encoder |
| **Decoder** | ffmpeg (subprocess), libsndfile (via soundfile) |

---

## Performance

| Metric | Value |
|---|---|
| Median query latency | **141 ms** |
| Fingerprint generation | ~30 hashes/sec of audio |
| Index size | 1,500 hashes per 30s track |
| Hash table | 32-bit packed, stored as `BIGINT` in Postgres |
| Time quantization | 20 ms (absorbs STFT misalignment) |
| Smallest detectable match | 5-second clip with ~50% fingerprint overlap |

Verified end-to-end on 8 indexed tracks with 226,227 fingerprints: 67.7% confidence on a 5-second slice taken from the middle of an indexed song, recognized in 141 ms.

---

## Getting Started

### Prerequisites

- Go 1.22+
- Python 3.12+
- Node.js 20+
- PostgreSQL 16+ (or Docker)
- ffmpeg (for MP3 decoding in the DSP service)

### Setup

```bash
# Clone and configure
git clone https://github.com/sahnia3/sonicid.git
cd sonicid
cp .env.example .env

# Start Postgres + run migrations
make setup

# Start all three services in parallel
make dev
```

The frontend lives on `:3000`, the Go matcher on `:8080`, and the Python DSP service on `:8001`.

### Ingesting Songs

```bash
# Bulk-ingest a folder of audio files
make ingest-local DIR=~/Music/SoundHelix

# Or upload one at a time via the web UI at /upload
```

### Environment Variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `API_PORT` | Go matcher port (default 8080) |
| `FINGERPRINT_SERVICE_URL` | Python DSP service URL |
| `CORS_ORIGIN` | Allowed frontend origin |
| `MATCH_MIN_CONFIDENCE` | Minimum confidence threshold for match (default 0.015) |

---

## Database Schema

3 PostgreSQL tables, indexed for the hot path.

```
songs
  id            SERIAL PRIMARY KEY
  title         TEXT
  artist        TEXT
  album         TEXT
  duration_ms   INTEGER
  created_at    TIMESTAMP

fingerprints
  hash          BIGINT      ← B-tree indexed (the hot path)
  song_id       INTEGER     ← FK to songs(id)
  offset_ms     INTEGER     ← anchor-peak position
  PRIMARY KEY (hash, song_id, offset_ms)

query_log
  id            SERIAL
  matched_song  INTEGER
  confidence    REAL
  query_ms      INTEGER
  fp_count      INTEGER
  created_at    TIMESTAMP
```

The single B-tree on `fingerprints.hash` is what makes the system fast. Postgres handles `WHERE hash = ANY($1)` with an array of ~65 hashes in single-digit milliseconds against indices in the hundreds of millions of rows.

---

<details>
<summary><strong>Project Structure</strong></summary>

```
sonicid/
├── cmd/api/main.go              # Go entry point — chi router, pgx pool
├── internal/
│   ├── api/handlers.go          # HTTP handlers
│   ├── config/                  # Env loading
│   ├── db/                      # Postgres CRUD via pgx
│   ├── matcher/                 # Histogram voting
│   ├── ingestor/                # Song + fingerprint bulk insert
│   └── fingerprint/             # HTTP client to Python DSP
├── services/fingerprint/
│   ├── src/
│   │   ├── main.py              # FastAPI app
│   │   ├── audio.py             # Decode + resample to 11kHz mono
│   │   ├── spectrogram.py       # STFT
│   │   ├── peaks.py             # Constellation map
│   │   └── hashing.py           # Combinatorial pair hashing
│   └── tests/                   # 14 pytest cases
├── frontend/
│   ├── app/                     # Next.js 15 App Router
│   │   ├── page.tsx             # Identify (record + upload)
│   │   ├── library/             # Indexed songs
│   │   ├── upload/              # Bulk upload
│   │   └── stats/               # Index size + query log
│   └── components/
│       ├── Recorder.tsx         # AudioWorklet PCM capture
│       ├── FileIdentify.tsx     # File upload identify
│       └── MatchResult.tsx      # Confidence + offset display
├── migrations/                  # PostgreSQL migrations
├── docs/                        # Architecture diagrams + screenshots
└── Makefile                     # Build + dev + ingest commands
```

</details>

<details>
<summary><strong>Codebase Breakdown</strong></summary>

| Component | Lines | Language |
|---|---|---|
| Go matcher API | ~900 | Go |
| Python DSP service | ~600 | Python |
| Next.js frontend | ~1,800 | TypeScript |
| Migrations + scripts | ~150 | SQL + Python |
| **Total** | **~3,429** | |

</details>

---

## Testing

```bash
# Python: 14 cases — STFT determinism, constellation map sparsity,
#         hash collision rate, fingerprint overlap on slice queries
cd services/fingerprint && pytest -v

# Go: matcher histogram voting + handler integration tests
go test ./internal/...

# Frontend: typecheck + build
cd frontend && npm run build
```

The Python end-to-end tests assert that fingerprinting is deterministic, that a 5-second slice of a 10-second recording produces overlapping fingerprints with the parent track, and that hash bit-layouts are stable across runs.

---

## Browser Recording: The Real Battle

The hardest part of building SonicID was getting the browser to send usable audio to the server.

| Approach | Result |
|---|---|
| `MediaRecorder` → WebM/Opus → ffmpeg | ❌ ffmpeg can't seek streaming WebM (no Cues section). EBML parser rejects. |
| `MediaRecorder` → WebM → `decodeAudioData` | ❌ Chrome refuses to decode its own MediaRecorder output in some builds. |
| `AudioWorkletNode` → Float32 PCM → in-browser WAV → server | ✅ This is what SonicID does. |

The frontend uses an `AudioWorkletNode` to capture raw PCM samples directly off the microphone, encodes a canonical 16-bit WAV in JavaScript, and POSTs that to the matcher. Server-side libsndfile handles WAV natively — zero ffmpeg involvement on the query path. The DSP service still uses ffmpeg for MP3 ingest (uploads), where the file format is well-defined.

---

## Architecture Decisions

**Why polyglot instead of pure Go or pure Python?** Python's numerical libraries are decades ahead for DSP work, but Python's request-handling story is anemic. Go is fast but its audio ecosystem barely exists. The split lets each language do what it's good at, with HTTP as the integration boundary.

**Why Postgres for the index instead of a vector database?** This isn't a similarity search problem. It's exact equality on integer hashes. A B-tree index on a `BIGINT` column is the right tool. Pinecone or pgvector would actively hurt performance.

**Why 11,025 Hz instead of 44,100 Hz?** Music's relevant frequency content sits below 5,500 Hz. Halving the sample rate twice cuts STFT compute by 4x with no detectable accuracy loss.

**Why client-side WAV encoding?** The browser knows how to read its own audio output reliably. The server doesn't need to. Doing the encoding step where the data already lives saves a round-trip through ffmpeg.

**Why histogram voting over alternatives?** Vector cosine similarity ignores temporal structure — two songs that share a chord but at different times would erroneously match. Histogram voting on time-offset deltas requires the matches to *line up*, which is the actual signal.

---

## Built With

[![Go](https://img.shields.io/badge/Go-00ADD8?style=for-the-badge&logo=go&logoColor=white)](https://go.dev)
[![Python](https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![Next.js](https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![NumPy](https://img.shields.io/badge/NumPy-013243?style=for-the-badge&logo=numpy&logoColor=white)](https://numpy.org)
[![SciPy](https://img.shields.io/badge/SciPy-8CAAE6?style=for-the-badge&logo=scipy&logoColor=white)](https://scipy.org)

---

## References

- Wang, A. (2003). [*An Industrial-Strength Audio Search Algorithm*](https://www.ee.columbia.edu/~dpwe/papers/Wang03-shazam.pdf). ISMIR.
- Defferrard, M. et al. (2017). [*FMA: A Dataset for Music Analysis*](https://github.com/mdeff/fma).

---

## License

MIT License. See [LICENSE](LICENSE) for details.
