import numpy as np

from src.peaks import find_peaks


def test_find_peaks_returns_empty_for_empty_input():
    assert find_peaks(np.zeros((0, 0))) == []


def test_find_peaks_returns_empty_below_amp_floor():
    # Spectrogram entirely below AMP_FLOOR_DB -> no peaks.
    spec = np.full((100, 100), -80.0)
    assert find_peaks(spec) == []


def test_find_peaks_finds_single_spike():
    spec = np.full((200, 200), -80.0)
    spec[100, 100] = 0.0  # a single loud peak
    peaks = find_peaks(spec)
    assert (100, 100) in peaks


def test_find_peaks_returns_chronological_order():
    spec = np.full((200, 200), -80.0)
    spec[50, 10] = 0.0
    spec[60, 150] = 0.0
    spec[70, 80] = 0.0
    peaks = find_peaks(spec)
    times = [t for _, t in peaks]
    assert times == sorted(times)
