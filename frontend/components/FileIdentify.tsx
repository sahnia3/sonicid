'use client';

import { useRef, useState } from 'react';
import { FileAudio, Loader2 } from 'lucide-react';
import { identify } from '@/lib/api';
import type { IdentifyResponse } from '@/lib/types';

/**
 * File-based identify. Uploads an audio file directly to /api/v1/identify.
 * Bypasses the mic entirely — useful to prove the server-side pipeline works
 * and when acoustic recording quality is the bottleneck.
 */
export default function FileIdentify({ onResult }: { onResult: (r: IdentifyResponse) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setErr(null);
    try {
      const ct = file.type || 'audio/mpeg';
      const result = await identify(file, ct);
      onResult(result);
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'identify failed');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="mx-auto mt-10 w-full max-w-md">
      <div className="mb-2 text-center text-xs uppercase tracking-wide text-neutral-500">
        or identify a file directly
      </div>
      <button
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-neutral-300 transition hover:border-brand-500/40 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileAudio className="h-4 w-4" />}
        {busy ? 'Identifying...' : 'Choose an audio file'}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.webm"
        onChange={onPick}
        className="hidden"
      />
      {err && (
        <div className="mt-2 rounded-md bg-rose-500/10 p-2 text-xs text-rose-300">{err}</div>
      )}
      <div className="mt-2 text-center text-[11px] text-neutral-500">
        Tip: download a SoundHelix MP3 and drop it here to prove end-to-end works.
      </div>
    </div>
  );
}
