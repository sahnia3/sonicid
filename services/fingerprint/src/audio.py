"""Audio decoding and resampling.

All fingerprinting operates on mono 11,025 Hz PCM. Music information lives below
5.5 kHz; resampling there cuts STFT cost 4x vs 44.1 kHz with no accuracy loss.
"""
from __future__ import annotations

import io
import os
import subprocess
import tempfile
from dataclasses import dataclass

import numpy as np
import soundfile as sf

TARGET_SR = 11025


@dataclass
class Audio:
    samples: np.ndarray  # float32, shape (n,), mono
    sample_rate: int     # always TARGET_SR after load_audio


def load_audio(data: bytes, content_type: str | None = None) -> Audio:
    """Decode arbitrary audio bytes to mono float32 at TARGET_SR.

    Strategy:
      1. Try soundfile (fast path for WAV/FLAC/OGG).
      2. Fall back to calling ffmpeg directly with error-tolerant flags,
         which handles compressed formats AND the structurally-incomplete
         WebM streams produced by browser MediaRecorder (no Cues section,
         duration=-1). Output is raw PCM, already mono and at TARGET_SR.
    """
    samples, sr = _try_soundfile(data)
    if samples is not None:
        if samples.ndim == 2:
            samples = samples.mean(axis=1)
        samples = samples.astype(np.float32, copy=False)
        if sr != TARGET_SR:
            samples = _resample_linear(samples, sr, TARGET_SR)
            sr = TARGET_SR
    else:
        samples = _decode_via_ffmpeg(data, content_type)
        sr = TARGET_SR

    # Peak-normalize so peak-picking thresholds generalize across recordings.
    peak = float(np.max(np.abs(samples))) if samples.size else 0.0
    if peak > 0:
        samples = samples / peak

    return Audio(samples=samples, sample_rate=sr)


def _try_soundfile(data: bytes) -> tuple[np.ndarray | None, int]:
    try:
        samples, sr = sf.read(io.BytesIO(data), dtype="float32", always_2d=False)
        return samples, sr
    except Exception:
        return None, 0


def _decode_via_ffmpeg(data: bytes, content_type: str | None) -> np.ndarray:
    """Decode any ffmpeg-supported container to float32 mono at TARGET_SR.

    Writes to a tempfile (ffmpeg cannot seek stdin pipes), then invokes ffmpeg
    with permissive error-detect flags so it can parse the stripped-down WebM
    that browser MediaRecorder emits. Output is raw little-endian int16 PCM
    converted to float32 in [-1, 1].
    """
    fmt = _format_hint(content_type)
    suffix = f".{fmt}" if fmt else ".bin"

    tmp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tf:
            tf.write(data)
            tmp_path = tf.name

        cmd = [
            "ffmpeg",
            "-hide_banner",
            "-loglevel", "error",
            "-err_detect", "ignore_err",
            "-fflags", "+genpts+igndts+discardcorrupt",
            "-analyzeduration", "10M",
            "-probesize", "10M",
            "-i", tmp_path,
            "-vn",
            "-ac", "1",
            "-ar", str(TARGET_SR),
            "-f", "s16le",
            "-",
        ]
        proc = subprocess.run(cmd, capture_output=True, check=False)
        if proc.returncode != 0 and not proc.stdout:
            raise RuntimeError(
                f"ffmpeg failed (rc={proc.returncode}): {proc.stderr.decode('utf-8', errors='replace')[:500]}"
            )
        samples = np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768.0
        if samples.size == 0:
            raise RuntimeError("ffmpeg produced no audio samples")
        return samples
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def _format_hint(content_type: str | None) -> str | None:
    if not content_type:
        return None
    mapping = {
        "audio/mpeg": "mp3",
        "audio/mp3": "mp3",
        "audio/wav": "wav",
        "audio/x-wav": "wav",
        "audio/webm": "webm",
        "audio/ogg": "ogg",
        "audio/flac": "flac",
        "audio/x-flac": "flac",
        "audio/mp4": "m4a",
        "audio/aac": "aac",
    }
    base = content_type.split(";")[0].strip().lower()
    return mapping.get(base)


def _resample_linear(x: np.ndarray, sr_in: int, sr_out: int) -> np.ndarray:
    """Linear resampling. Good enough for peak-picking; avoids scipy's heavier
    resample_poly for this codepath. Quality is fine for fingerprinting."""
    if sr_in == sr_out:
        return x
    ratio = sr_out / sr_in
    n_out = int(round(len(x) * ratio))
    if n_out <= 1:
        return np.zeros(0, dtype=np.float32)
    src_idx = np.linspace(0, len(x) - 1, num=n_out, dtype=np.float64)
    lo = np.floor(src_idx).astype(np.int64)
    hi = np.clip(lo + 1, 0, len(x) - 1)
    frac = (src_idx - lo).astype(np.float32)
    return ((1.0 - frac) * x[lo] + frac * x[hi]).astype(np.float32)
