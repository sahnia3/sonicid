import type { IdentifyResponse, Song, Stats } from './types';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';

async function json<T>(r: Response): Promise<T> {
  if (!r.ok) {
    const text = await r.text();
    throw new Error(`${r.status}: ${text.slice(0, 200)}`);
  }
  return r.json();
}

export async function identify(blob: Blob, contentType: string): Promise<IdentifyResponse> {
  const fd = new FormData();
  fd.append('audio', blob, `query.${extFor(contentType)}`);
  const r = await fetch(`${API}/api/v1/identify`, {
    method: 'POST',
    body: fd,
    headers: { 'X-Audio-Content-Type': contentType },
  });
  return json<IdentifyResponse>(r);
}

export async function uploadSong(args: {
  file: File;
  title: string;
  artist: string;
  album?: string;
}): Promise<{ song_id: number; fp_count: number; duration_sec: number }> {
  const fd = new FormData();
  fd.append('audio', args.file);
  fd.append('title', args.title);
  fd.append('artist', args.artist);
  if (args.album) fd.append('album', args.album);
  const r = await fetch(`${API}/api/v1/songs`, { method: 'POST', body: fd });
  return json(r);
}

export async function listSongs(limit = 100): Promise<Song[]> {
  const r = await fetch(`${API}/api/v1/songs?limit=${limit}`, { cache: 'no-store' });
  return json<Song[]>(r);
}

export async function getStats(): Promise<Stats> {
  const r = await fetch(`${API}/api/v1/stats`, { cache: 'no-store' });
  return json<Stats>(r);
}

function extFor(contentType: string): string {
  if (contentType.includes('webm')) return 'webm';
  if (contentType.includes('ogg')) return 'ogg';
  if (contentType.includes('mp4')) return 'm4a';
  if (contentType.includes('wav')) return 'wav';
  if (contentType.includes('mpeg')) return 'mp3';
  return 'bin';
}
