from __future__ import annotations

from pydantic import BaseModel


class FingerprintResponse(BaseModel):
    fingerprints: list[tuple[int, int]]  # [(hash, offset_ms), ...]
    sample_rate: int
    peak_count: int
    fp_count: int
    duration_ms: int


class HealthResponse(BaseModel):
    status: str
    service: str = "sonicid-fingerprint"
