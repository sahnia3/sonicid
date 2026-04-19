"""Combinatorial hashing over constellation peaks.

For each anchor peak, fan out to the next FAN_VALUE peaks falling within the
target zone, and emit a hash derived from (f_anchor, f_target, delta_time).

Hash layout (64-bit to leave headroom; Postgres BIGINT column):
  bits [0..9]   f_anchor  (10 bits, 0..1023 — enough for 1025 frequency bins from 2048-pt FFT)
  bits [10..19] f_target  (10 bits)
  bits [20..31] delta_t   (12 bits, 0..4095 — in FFT frames, up to ~190 s with our hop)
  bits [32..63] zero      (reserved)

The same hash function MUST run at both ingest and query time; do not change
layout without a database migration.
"""
from __future__ import annotations

from .spectrogram import HOP_SIZE

FAN_VALUE = 15
MIN_DELTA_FRAMES = 2   # at least ~93 ms apart (prevents anchor pairing with itself)
MAX_DELTA_FRAMES = 200  # roughly 9.3 s; Wang uses a 3-5 sec target zone


def generate_hashes(
    peaks: list[tuple[int, int]],
    sample_rate: int,
) -> list[tuple[int, int]]:
    """Returns list of (hash, anchor_offset_ms) pairs."""
    out: list[tuple[int, int]] = []
    n = len(peaks)
    for i in range(n):
        f1, t1 = peaks[i]
        fanned = 0
        for j in range(i + 1, n):
            f2, t2 = peaks[j]
            dt = t2 - t1
            if dt < MIN_DELTA_FRAMES:
                continue
            if dt > MAX_DELTA_FRAMES:
                break  # peaks sorted by time; further pairs only get farther
            h = pack_hash(f1, f2, dt)
            anchor_ms = int(round(t1 * HOP_SIZE * 1000 / sample_rate))
            out.append((h, anchor_ms))
            fanned += 1
            if fanned >= FAN_VALUE:
                break
    return out


def pack_hash(f1: int, f2: int, delta_t: int) -> int:
    f1 &= 0x3FF
    f2 &= 0x3FF
    delta_t &= 0xFFF
    return f1 | (f2 << 10) | (delta_t << 20)
