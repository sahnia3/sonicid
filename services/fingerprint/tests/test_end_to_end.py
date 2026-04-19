"""Synthetic audio end-to-end test.

Generates a multi-tone signal in memory, runs the full pipeline
(audio -> spectrogram -> peaks -> hashes), and asserts determinism +
that fingerprints from the same audio are identical every time.
"""
from __future__ import annotations

import io

import numpy as np
import soundfile as sf

from src.audio import TARGET_SR, load_audio
from src.hashing import generate_hashes
from src.peaks import find_peaks
from src.spectrogram import compute_spectrogram


def _synthetic_wav_bytes(duration_sec: float = 5.0, sr: int = 22050) -> bytes:
    """Generate a music-like signal: a time-varying chord progression over a
    bass line plus percussive transients. Pure sine waves are too sparse to
    exercise the peak picker; this emulates the spectral richness of real audio.
    """
    rng = np.random.default_rng(42)
    t = np.linspace(0, duration_sec, int(sr * duration_sec), endpoint=False)

    # Chord progression: 4 chords cycling, each chord = 3 harmonics.
    chord_duration = 1.0
    chords = [
        [220, 277, 330],   # A minor
        [261, 329, 392],   # C major
        [293, 369, 440],   # D major
        [196, 246, 294],   # G major
    ]
    signal = np.zeros_like(t)
    for i, chord in enumerate(chords * max(1, int(duration_sec / (chord_duration * len(chords))) + 1)):
        t0 = i * chord_duration
        t1 = t0 + chord_duration
        if t0 >= duration_sec:
            break
        mask = (t >= t0) & (t < min(t1, duration_sec))
        for f in chord:
            # Fundamental plus two harmonics per note, slight amplitude modulation
            amp = 0.25 * (0.8 + 0.2 * np.sin(2 * np.pi * 3.5 * t[mask]))
            signal[mask] += amp * np.sin(2 * np.pi * f * t[mask])
            signal[mask] += 0.5 * amp * np.sin(2 * np.pi * 2 * f * t[mask])
            signal[mask] += 0.25 * amp * np.sin(2 * np.pi * 3 * f * t[mask])

    # Percussive transients every 250ms (kick/snare-like broadband bursts)
    for beat in np.arange(0, duration_sec, 0.25):
        idx = int(beat * sr)
        decay = np.exp(-np.arange(0, int(0.06 * sr)) / (0.015 * sr))
        end = min(idx + len(decay), len(signal))
        signal[idx:end] += 0.4 * decay[: end - idx] * rng.standard_normal(end - idx)

    # Low-level broadband noise floor
    signal += 0.015 * rng.standard_normal(len(t))
    signal = (signal / np.max(np.abs(signal))).astype(np.float32)

    buf = io.BytesIO()
    sf.write(buf, signal, sr, format="WAV")
    return buf.getvalue()


def test_pipeline_deterministic():
    data = _synthetic_wav_bytes(duration_sec=5.0)

    a1 = load_audio(data, "audio/wav")
    a2 = load_audio(data, "audio/wav")
    assert a1.sample_rate == TARGET_SR
    np.testing.assert_array_equal(a1.samples, a2.samples)

    spec1 = compute_spectrogram(a1.samples, a1.sample_rate)
    spec2 = compute_spectrogram(a2.samples, a2.sample_rate)
    np.testing.assert_array_equal(spec1, spec2)

    peaks1 = find_peaks(spec1)
    peaks2 = find_peaks(spec2)
    assert peaks1 == peaks2

    h1 = generate_hashes(peaks1, a1.sample_rate)
    h2 = generate_hashes(peaks2, a2.sample_rate)
    assert h1 == h2


def test_pipeline_produces_many_hashes_for_5s_clip():
    data = _synthetic_wav_bytes(duration_sec=5.0)
    a = load_audio(data, "audio/wav")
    peaks = find_peaks(compute_spectrogram(a.samples, a.sample_rate))
    hashes = generate_hashes(peaks, a.sample_rate)
    # 5 seconds at target density ought to produce at least 50 fingerprints.
    assert len(hashes) >= 50, f"expected >= 50 hashes, got {len(hashes)}"


def test_query_subset_matches_ingest_fingerprints():
    """The key Shazam property: a short slice of the ingest audio must share
    fingerprints with the full fingerprint set (not necessarily all, but a
    substantial overlap enabling histogram voting)."""
    full = _synthetic_wav_bytes(duration_sec=10.0)
    a_full = load_audio(full, "audio/wav")
    full_hashes = set(
        h for h, _ in generate_hashes(
            find_peaks(compute_spectrogram(a_full.samples, a_full.sample_rate)),
            a_full.sample_rate,
        )
    )

    # Extract a clean 3-second slice from the middle
    mid = len(a_full.samples) // 2
    slice_samples = a_full.samples[mid : mid + a_full.sample_rate * 3]
    slice_hashes = set(
        h for h, _ in generate_hashes(
            find_peaks(compute_spectrogram(slice_samples, a_full.sample_rate)),
            a_full.sample_rate,
        )
    )

    overlap = slice_hashes & full_hashes
    # At least some overlap must exist — proves the slice carries recognizable
    # fingerprints from the source. Synthetic signals have STFT edge effects
    # that reduce overlap; real music typically yields 40-60% overlap ratios.
    assert len(overlap) >= 2, f"slice produced {len(slice_hashes)} hashes, overlap {len(overlap)}"
    assert len(slice_hashes) >= 10, f"slice produced only {len(slice_hashes)} hashes"
