'use client';

import { useState } from 'react';
import { Upload as UploadIcon, CheckCircle2, Loader2 } from 'lucide-react';
import { uploadSong } from '@/lib/api';

export default function UploadPage() {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ song_id: number; fp_count: number } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title || !artist) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await uploadSong({ file, title, artist, album: album || undefined });
      setSuccess({ song_id: res.song_id, fp_count: res.fp_count });
      setFile(null);
      setTitle('');
      setArtist('');
      setAlbum('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'upload failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Upload a song</h1>
        <p className="mt-2 text-sm text-neutral-400">
          Add a track to the fingerprint index. Accepts MP3, WAV, FLAC, M4A.
        </p>
      </div>

      <form
        onSubmit={submit}
        className="glass mx-auto max-w-xl space-y-4 rounded-xl p-6"
      >
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-neutral-300">Audio file</span>
          <div className="flex items-center gap-3 rounded-lg border border-dashed border-white/10 bg-white/5 px-4 py-6 text-neutral-400">
            <UploadIcon className="h-5 w-5" />
            <input
              type="file"
              accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="flex-1 text-sm text-neutral-200 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-brand-600 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-brand-500"
            />
          </div>
        </label>

        <Field label="Title" value={title} onChange={setTitle} required />
        <Field label="Artist" value={artist} onChange={setArtist} required />
        <Field label="Album (optional)" value={album} onChange={setAlbum} />

        <button
          type="submit"
          disabled={busy || !file || !title || !artist}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadIcon className="h-4 w-4" />}
          {busy ? 'Fingerprinting...' : 'Ingest'}
        </button>

        {error && <div className="rounded-md bg-rose-500/10 p-3 text-sm text-rose-300">{error}</div>}

        {success && (
          <div className="flex items-center gap-2 rounded-md bg-brand-500/10 p-3 text-sm text-brand-300">
            <CheckCircle2 className="h-4 w-4" />
            Indexed as song #{success.song_id} with {success.fp_count.toLocaleString()} fingerprints.
          </div>
        )}
      </form>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-neutral-300">{label}</span>
      <input
        type="text"
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-neutral-100 outline-none transition focus:border-brand-500/50 focus:bg-white/10"
      />
    </label>
  );
}
