"""Ingest a subset of the Free Music Archive (FMA) dataset.

FMA Small is ~7.2 GB of Creative Commons tracks, 30 sec each. Downloading the
full set is impractical in a demo context, so this script:

  1. Downloads `fma_metadata.zip` (~370 MB) once, unpacks to data/fma_metadata.
  2. Reads tracks.csv, picks the first N track IDs with usable metadata.
  3. For each track, constructs the canonical FMA Small path
     (`data/fma_small/<prefix>/<track_id>.mp3`) and ingests if present.

If the audio archive hasn't been downloaded, it prints instructions and exits.
Manual step: `curl -O https://os.unil.cloud.switch.ch/fma/fma_small.zip`
then unzip into `data/fma_small/`.

Usage:
    python scripts/ingest_fma.py --limit 100
"""
from __future__ import annotations

import argparse
import csv
import os
import sys
import zipfile
from io import BytesIO
from pathlib import Path
from urllib.parse import urljoin

import httpx

METADATA_URL = "https://os.unil.cloud.switch.ch/fma/fma_metadata.zip"
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
META = DATA / "fma_metadata"
AUDIO = DATA / "fma_small"


def ensure_metadata() -> Path:
    tracks_csv = META / "tracks.csv"
    if tracks_csv.exists():
        return tracks_csv
    META.parent.mkdir(parents=True, exist_ok=True)
    print(f"downloading FMA metadata (~370 MB) from {METADATA_URL}")
    with httpx.Client(timeout=600) as c, c.stream("GET", METADATA_URL) as r:
        r.raise_for_status()
        buf = BytesIO()
        for chunk in r.iter_bytes(chunk_size=65536):
            buf.write(chunk)
    buf.seek(0)
    with zipfile.ZipFile(buf) as z:
        z.extractall(DATA)
    return tracks_csv


def iter_tracks(tracks_csv: Path):
    """Yields (track_id, title, artist) for FMA Small tracks with metadata."""
    with tracks_csv.open() as f:
        reader = csv.reader(f)
        header1 = next(reader)
        header2 = next(reader)
        _ = next(reader)  # sub-header

        fields = [f"{a}.{b}" for a, b in zip(header1, header2)]
        idx = {name: i for i, name in enumerate(fields)}

        title_i = idx.get("track.title", 6)
        artist_i = idx.get("artist.name", 26)
        set_i = idx.get("set.subset")

        for row in reader:
            if not row:
                continue
            track_id = row[0]
            title = (row[title_i] or "").strip()
            artist = (row[artist_i] or "").strip()
            if not title or not artist:
                continue
            if set_i is not None and row[set_i] and row[set_i] != "small":
                continue
            yield track_id, title, artist


def fma_audio_path(track_id: str) -> Path:
    # Canonical FMA layout: data/fma_small/<3-digit prefix>/<6-digit id>.mp3
    tid = int(track_id)
    prefix = f"{tid:06d}"[:3]
    return AUDIO / prefix / f"{tid:06d}.mp3"


def ingest(client: httpx.Client, api: str, path: Path, title: str, artist: str) -> dict | None:
    with path.open("rb") as f:
        files = {"audio": (path.name, f, "audio/mpeg")}
        data = {"title": title, "artist": artist, "source": "fma"}
        r = client.post(urljoin(api + "/", "api/v1/songs"), files=files, data=data, timeout=180)
    if r.status_code >= 300:
        print(f"  FAIL {r.status_code}: {r.text[:200]}", file=sys.stderr)
        return None
    return r.json()


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--limit", type=int, default=100)
    p.add_argument("--api", default=os.getenv("SONICID_API", "http://localhost:8080"))
    args = p.parse_args()

    tracks_csv = ensure_metadata()

    if not AUDIO.exists():
        print(
            "\nFMA Small audio archive not found at data/fma_small/.\n"
            "This 7.2 GB download is manual by design:\n"
            "  curl -O https://os.unil.cloud.switch.ch/fma/fma_small.zip\n"
            "  unzip fma_small.zip -d data/\n"
            "Then re-run this script.",
            file=sys.stderr,
        )
        return 2

    print(f"ingesting up to {args.limit} tracks from {AUDIO} -> {args.api}")
    ok = 0
    with httpx.Client() as c:
        for track_id, title, artist in iter_tracks(tracks_csv):
            if ok >= args.limit:
                break
            path = fma_audio_path(track_id)
            if not path.exists():
                continue
            print(f"[{ok + 1}/{args.limit}] {artist} - {title}")
            if ingest(c, args.api, path, title, artist):
                ok += 1

    print(f"done: {ok} tracks ingested")
    return 0


if __name__ == "__main__":
    sys.exit(main())
