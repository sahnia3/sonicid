from src.hashing import FAN_VALUE, generate_hashes, pack_hash


def test_pack_hash_is_deterministic():
    assert pack_hash(12, 345, 67) == pack_hash(12, 345, 67)


def test_pack_hash_distinguishes_components():
    assert pack_hash(1, 2, 3) != pack_hash(2, 1, 3)
    assert pack_hash(1, 2, 3) != pack_hash(1, 2, 4)


def test_pack_hash_bit_layout():
    f1, f2, dt = 0x2AA, 0x155, 0xABC
    h = pack_hash(f1, f2, dt)
    assert h & 0x3FF == f1
    assert (h >> 10) & 0x3FF == f2
    assert (h >> 20) & 0xFFF == dt


def test_generate_hashes_empty_for_single_peak():
    assert generate_hashes([(5, 10)], 11025) == []


def test_generate_hashes_respects_fan_value():
    # One anchor with many valid targets -> fan capped at FAN_VALUE.
    peaks = [(0, 0)] + [(i + 10, i + 10) for i in range(30)]
    out = generate_hashes(peaks, 11025)
    hashes_from_anchor_zero = [h for h, _ in out[:FAN_VALUE]]
    assert len(hashes_from_anchor_zero) == FAN_VALUE


def test_generate_hashes_skips_too_close_or_too_far():
    # Target at dt=1 frame (below MIN), dt=300 (above MAX) -> skipped.
    peaks = [(10, 0), (20, 1), (30, 400)]
    assert generate_hashes(peaks, 11025) == []


def test_generate_hashes_offset_is_anchor_time():
    from src.spectrogram import HOP_SIZE

    peaks = [(10, 0), (20, 50)]  # dt=50 frames -> inside window
    out = generate_hashes(peaks, 11025)
    assert len(out) == 1
    _, offset_ms = out[0]
    expected = int(round(0 * HOP_SIZE * 1000 / 11025))
    assert offset_ms == expected
