"""STFT magnitude spectrogram.

Window 2048 samples (~185 ms), hop 512 (~46 ms) at 11025 Hz. Values tuned to
match the Wang 2003 paper's recommended parameters adapted for our sample rate.
"""
from __future__ import annotations

import numpy as np
from scipy.signal import stft

WINDOW_SIZE = 2048
HOP_SIZE = 512


def compute_spectrogram(samples: np.ndarray, sample_rate: int) -> np.ndarray:
    """Returns a (freq_bins, time_bins) magnitude spectrogram in log scale.

    Log scaling tames wide dynamic range so peak-picking thresholds generalize
    across quiet and loud clips.
    """
    if samples.size < WINDOW_SIZE:
        samples = np.pad(samples, (0, WINDOW_SIZE - samples.size))

    _, _, Zxx = stft(
        samples,
        fs=sample_rate,
        window="hann",
        nperseg=WINDOW_SIZE,
        noverlap=WINDOW_SIZE - HOP_SIZE,
        boundary=None,
        padded=False,
    )
    mag = np.abs(Zxx)
    # log(1 + x) avoids -inf for silent bins
    return 20.0 * np.log10(mag + 1e-6)


def bin_to_ms(bin_idx: int, sample_rate: int) -> int:
    return int(round(bin_idx * HOP_SIZE * 1000 / sample_rate))


def ms_to_bin(ms: int, sample_rate: int) -> int:
    return int(round(ms * sample_rate / (HOP_SIZE * 1000)))
