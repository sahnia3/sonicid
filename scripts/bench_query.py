"""Latency benchmark for the /api/v1/identify endpoint.

Generates a synthetic query clip (or takes --clip from disk), submits it N
times, and reports p50 / p95 / p99 response times.

Usage:
    python scripts/bench_query.py --n 100
    python scripts/bench_query.py --n 50 --clip ./data/query.wav
"""
from __future__ import annotations

import argparse
import io
import os
import statistics
import sys
import time
from pathlib import Path
from urllib.parse import urljoin

import httpx
import numpy as np
import soundfile as sf


def synthetic_clip(duration: float, sr: int = 22050) -> bytes:
    t = np.linspace(0, duration, int(sr * duration), endpoint=False)
    sig = (
        0.5 * np.sin(2 * np.pi * 440 * t)
        + 0.4 * np.sin(2 * np.pi * 880 * t)
        + 0.3 * np.sin(2 * np.pi * 1320 * t)
    )
    sig += 0.05 * np.random.default_rng(0).standard_normal(len(t))
    sig = (sig / np.max(np.abs(sig))).astype(np.float32)
    buf = io.BytesIO()
    sf.write(buf, sig, sr, format="WAV")
    return buf.getvalue()


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--n", type=int, default=100)
    p.add_argument("--api", default=os.getenv("SONICID_API", "http://localhost:8080"))
    p.add_argument("--clip", help="Path to audio file to replay (default: synthetic)")
    p.add_argument("--duration", type=float, default=5.0)
    args = p.parse_args()

    if args.clip:
        audio = Path(args.clip).read_bytes()
        filename = Path(args.clip).name
    else:
        audio = synthetic_clip(args.duration)
        filename = "synthetic.wav"

    url = urljoin(args.api + "/", "api/v1/identify")
    print(f"POST {url}  n={args.n}  payload={len(audio) / 1024:.1f} KB")

    times: list[float] = []
    matches = 0
    with httpx.Client(timeout=60) as c:
        for i in range(args.n):
            t0 = time.perf_counter()
            r = c.post(url, files={"audio": (filename, audio, "audio/wav")})
            dt = (time.perf_counter() - t0) * 1000
            times.append(dt)
            if r.status_code == 200 and r.json().get("match"):
                matches += 1
            if (i + 1) % 10 == 0:
                print(f"  [{i + 1}/{args.n}] last={dt:.1f}ms", file=sys.stderr)

    times.sort()
    p50 = times[len(times) // 2]
    p95 = times[int(len(times) * 0.95)]
    p99 = times[int(len(times) * 0.99)]
    mean = statistics.fmean(times)

    print("\n=== results ===")
    print(f"requests:   {args.n}")
    print(f"matched:    {matches}/{args.n}")
    print(f"mean (ms):  {mean:.1f}")
    print(f"p50 (ms):   {p50:.1f}")
    print(f"p95 (ms):   {p95:.1f}")
    print(f"p99 (ms):   {p99:.1f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
