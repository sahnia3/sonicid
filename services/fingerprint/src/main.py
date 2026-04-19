"""FastAPI service exposing the fingerprint pipeline.

Single endpoint: POST /fingerprint accepts audio bytes, returns hash list.
Called by the Go API at ingest time and at query time.
"""
from __future__ import annotations

import logging
import os

from fastapi import FastAPI, File, Header, HTTPException, UploadFile

from .audio import load_audio
from .hashing import generate_hashes
from .peaks import find_peaks
from .schema import FingerprintResponse, HealthResponse
from .spectrogram import compute_spectrogram

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("sonicid.fingerprint")

app = FastAPI(title="SonicID Fingerprint Service", version="0.1.0")


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok")


@app.post("/fingerprint", response_model=FingerprintResponse)
async def fingerprint(
    audio: UploadFile = File(...),
    content_type: str | None = Header(default=None, alias="X-Audio-Content-Type"),
) -> FingerprintResponse:
    data = await audio.read()
    if not data:
        raise HTTPException(status_code=400, detail="empty audio payload")

    try:
        a = load_audio(data, content_type or audio.content_type)
    except Exception as e:
        log.exception("decode failed")
        raise HTTPException(status_code=400, detail=f"decode failed: {e}") from e

    spec = compute_spectrogram(a.samples, a.sample_rate)
    peaks = find_peaks(spec)
    hashes = generate_hashes(peaks, a.sample_rate)

    duration_ms = int(len(a.samples) * 1000 / a.sample_rate)

    return FingerprintResponse(
        fingerprints=hashes,
        sample_rate=a.sample_rate,
        peak_count=len(peaks),
        fp_count=len(hashes),
        duration_ms=duration_ms,
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "src.main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", "8001")),
        reload=False,
    )
