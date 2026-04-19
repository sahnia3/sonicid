"""Constellation map peak picking.

Finds local maxima in the log-magnitude spectrogram using a 2D maximum filter.
A bin is kept as a peak if its value equals the local max AND exceeds an
amplitude floor (rejects silence/noise).

Target density: ~30 peaks/sec, which produces ~1500 peaks per 30-sec track.
"""
from __future__ import annotations

import numpy as np
from scipy.ndimage import maximum_filter, generate_binary_structure, iterate_structure, binary_erosion

PEAK_NEIGHBORHOOD_SIZE = 20
AMP_FLOOR_DB = -40.0  # log-mag floor, anything below this is noise


def find_peaks(spectrogram: np.ndarray) -> list[tuple[int, int]]:
    """Returns list of (freq_bin, time_bin) peak coordinates.

    Uses scipy.ndimage's maximum_filter trick: a bin equals the max of its
    neighborhood iff it is the local maximum. Combined with an amplitude floor
    this yields a sparse, roughly uniform constellation map.
    """
    if spectrogram.size == 0:
        return []

    struct = generate_binary_structure(2, 1)
    neighborhood = iterate_structure(struct, PEAK_NEIGHBORHOOD_SIZE)

    local_max = maximum_filter(spectrogram, footprint=neighborhood) == spectrogram

    # Mask out the background so 0-valued "peaks" in silent regions are not kept.
    background = spectrogram < AMP_FLOOR_DB
    eroded_background = binary_erosion(background, structure=neighborhood, border_value=1)
    detected_peaks = local_max & ~eroded_background

    freq_idx, time_idx = np.where(detected_peaks)
    # Return (freq, time) pairs sorted by time ascending so downstream hashing
    # can assume chronological order.
    order = np.argsort(time_idx)
    return list(zip(freq_idx[order].tolist(), time_idx[order].tolist()))
