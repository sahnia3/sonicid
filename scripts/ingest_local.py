"""Ingest a directory of audio files into SonicID.

Walks a directory for .mp3/.wav/.flac/.m4a, infers title/artist from filename
(or ID3 tags if mutagen is installed), and POSTs each file to the Go API's
/api/v1/songs endpoint.

Usage:
    python scripts/ingest_local.py --dir ./data/mp3 --api http://localhost:8080
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path
from urllib.parse import urljoin

import httpx

SUPPORTED = {".mp3", ".wav", ".flac", ".m4a", ".ogg"}


def infer_metadata(path: Path) -> tuple[str, str]:
    """Best-effort title/artist extraction.

    Tries ID3 via mutagen if available; falls back to filename parsing
    (expected format: 'Artist - Title.mp3').
    """
    try:
        from mutagen import File as MutagenFile  # type: ignore

        meta = MutagenFile(path, easy=True)
        if meta:
            title = (meta.get("title") or [path.stem])[0]
            artist = (meta.get("artist") or ["Unknown"])[0]
            return str(title), str(artist)
    except Exception:
        pass

    stem = path.stem
    if " - " in stem:
        artist, title = stem.split(" - ", 1)
        return title.strip(), artist.strip()
    return stem, "Unknown"


def ingest_file(client: httpx.Client, api: str, path: Path) -> dict | None:
    title, artist = infer_metadata(path)
    content_type = {
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
        ".flac": "audio/flac",
        ".m4a": "audio/mp4",
        ".ogg": "audio/ogg",
    }.get(path.suffix.lower(), "application/octet-stream")

    with path.open("rb") as f:
        files = {"audio": (path.name, f, content_type)}
        data = {"title": title, "artist": artist}
        r = client.post(urljoin(api + "/", "api/v1/songs"), files=files, data=data, timeout=180)

    if r.status_code >= 300:
        print(f"  FAIL {r.status_code}: {r.text[:200]}", file=sys.stderr)
        return None

    return r.json()


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--dir", required=True, help="Directory to walk for audio files")
    p.add_argument("--api", default=os.getenv("SONICID_API", "http://localhost:8080"))
    p.add_argument("--limit", type=int, default=0, help="Max tracks (0 = all)")
    args = p.parse_args()

    root = Path(args.dir).resolve()
    if not root.is_dir():
        print(f"not a directory: {root}", file=sys.stderr)
        return 2

    files = sorted(
        [p for p in root.rglob("*") if p.is_file() and p.suffix.lower() in SUPPORTED]
    )
    if args.limit > 0:
        files = files[: args.limit]

    print(f"ingesting {len(files)} files from {root} -> {args.api}")

    ok = 0
    t0 = time.time()
    with httpx.Client() as client:
        for i, path in enumerate(files, start=1):
            print(f"[{i}/{len(files)}] {path.name}")
            res = ingest_file(client, args.api, path)
            if res:
                ok += 1
                print(f"  OK song_id={res['song_id']} fp_count={res['fp_count']}")

    dt = time.time() - t0
    print(f"done: {ok}/{len(files)} in {dt:.1f}s ({dt/max(1, ok):.2f}s/track)")
    return 0 if ok == len(files) else 1


if __name__ == "__main__":
    sys.exit(main())
