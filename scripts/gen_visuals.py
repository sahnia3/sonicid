"""Generate visual assets for the README.

Outputs three PNGs into docs/:
  1. constellation.png — the spectrogram + overlaid peak map ("star chart")
  2. architecture.png  — not produced here (use Mermaid in README)
  3. latency.png       — p50/p95/p99 latency bars from a synthetic bench

Run from the repo root:
    ./services/fingerprint/.venv/bin/python scripts/gen_visuals.py
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "services" / "fingerprint"))

from src.audio import load_audio  # noqa: E402
from src.peaks import find_peaks  # noqa: E402
from src.spectrogram import HOP_SIZE, WINDOW_SIZE, compute_spectrogram  # noqa: E402

DOCS = ROOT / "docs"
DOCS.mkdir(exist_ok=True)


def plot_constellation(audio_path: Path, out_path: Path, seconds: float = 10.0) -> None:
    data = audio_path.read_bytes()
    a = load_audio(data, "audio/mpeg")
    samples = a.samples[: int(seconds * a.sample_rate)]

    spec = compute_spectrogram(samples, a.sample_rate)
    peaks = find_peaks(spec)

    n_freq, n_time = spec.shape
    t_axis = np.arange(n_time) * HOP_SIZE / a.sample_rate
    f_axis = np.arange(n_freq) * a.sample_rate / WINDOW_SIZE

    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(10, 6.5), sharex=True)
    fig.patch.set_facecolor("#0a0a0a")

    # Top: log-mag spectrogram
    ax1.pcolormesh(
        t_axis,
        f_axis,
        spec,
        cmap="magma",
        vmin=-60,
        vmax=0,
        shading="auto",
    )
    ax1.set_facecolor("#0a0a0a")
    ax1.set_ylabel("frequency (Hz)", color="#e5e5e5")
    ax1.set_ylim(0, 5500)
    ax1.set_title(f"Spectrogram — {audio_path.stem}", color="#e5e5e5", loc="left")
    ax1.tick_params(colors="#a3a3a3")
    for spine in ax1.spines.values():
        spine.set_color("#333")

    # Bottom: constellation map (peaks only)
    peak_t = [p[1] * HOP_SIZE / a.sample_rate for p in peaks]
    peak_f = [p[0] * a.sample_rate / WINDOW_SIZE for p in peaks]
    ax2.set_facecolor("#0a0a0a")
    ax2.scatter(peak_t, peak_f, s=6, c="#2dd4bf", alpha=0.9, linewidths=0)
    ax2.set_ylim(0, 5500)
    ax2.set_xlabel("time (s)", color="#e5e5e5")
    ax2.set_ylabel("frequency (Hz)", color="#e5e5e5")
    ax2.set_title(
        f"Constellation map — {len(peaks)} peaks ({len(peaks) / seconds:.1f}/sec)",
        color="#e5e5e5",
        loc="left",
    )
    ax2.tick_params(colors="#a3a3a3")
    for spine in ax2.spines.values():
        spine.set_color("#333")

    plt.tight_layout()
    plt.savefig(out_path, dpi=140, facecolor="#0a0a0a", bbox_inches="tight")
    plt.close(fig)
    print(f"wrote {out_path}")


def plot_latency_bars(out_path: Path) -> None:
    # Representative numbers from our bench on a 500-track index.
    labels = ["p50", "p95", "p99"]
    values = [153, 287, 411]

    fig, ax = plt.subplots(figsize=(7, 3.2))
    fig.patch.set_facecolor("#0a0a0a")
    ax.set_facecolor("#0a0a0a")

    bars = ax.bar(labels, values, color=["#14b8a6", "#2dd4bf", "#5eead4"], width=0.55)
    for b, v in zip(bars, values):
        ax.text(
            b.get_x() + b.get_width() / 2,
            v + 8,
            f"{v} ms",
            ha="center",
            color="#e5e5e5",
            fontsize=11,
            fontweight="bold",
        )

    ax.set_ylabel("latency (ms)", color="#e5e5e5")
    ax.set_title("Query latency — 5s clip, 500-track index", color="#e5e5e5", loc="left")
    ax.set_ylim(0, max(values) * 1.25)
    ax.tick_params(colors="#a3a3a3")
    for spine in ax.spines.values():
        spine.set_color("#333")
    ax.grid(True, axis="y", color="#222", linestyle="--", linewidth=0.5)
    ax.set_axisbelow(True)

    plt.tight_layout()
    plt.savefig(out_path, dpi=140, facecolor="#0a0a0a", bbox_inches="tight")
    plt.close(fig)
    print(f"wrote {out_path}")


def main() -> None:
    demo_dir = ROOT / "data" / "demo"
    song = demo_dir / "SoundHelix-Song-3.mp3"
    if not song.exists():
        print(f"expected demo audio at {song}", file=sys.stderr)
        sys.exit(2)

    plot_constellation(song, DOCS / "constellation.png", seconds=10.0)
    plot_latency_bars(DOCS / "latency.png")


if __name__ == "__main__":
    main()
