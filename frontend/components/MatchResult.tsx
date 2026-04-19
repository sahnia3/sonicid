'use client';

import { motion } from 'framer-motion';
import { CheckCircle2, XCircle, Music2 } from 'lucide-react';
import type { IdentifyResponse } from '@/lib/types';

export default function MatchResult({ data }: { data: IdentifyResponse | null }) {
  if (!data) return null;

  if (!data.match) {
    const hasCandidates = data.candidates && data.candidates.length > 0;
    return (
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass mt-8 rounded-xl p-6"
      >
        <div className="flex items-start gap-4">
          <XCircle className="mt-0.5 h-6 w-6 text-neutral-400" />
          <div className="min-w-0 flex-1">
            <div className="font-medium">No confident match</div>
            <div className="text-sm text-neutral-400">
              Processed {data.fp_count} fingerprints in {data.query_ms} ms.
              {!hasCandidates && ' The query did not overlap any indexed song.'}
            </div>
            {hasCandidates && (
              <>
                <div className="mt-4 text-xs uppercase tracking-wide text-neutral-500">
                  Closest candidates
                </div>
                <ul className="mt-2 space-y-1.5">
                  {data.candidates!.map((c) => (
                    <li key={c.song_id} className="flex items-center gap-3 text-sm">
                      <span className="w-24 shrink-0 font-mono text-[11px] text-neutral-500">
                        {(c.confidence * 100).toFixed(2)}% · score {c.score}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-neutral-300">
                        {c.title}{c.artist && c.artist !== 'Unknown' ? ` — ${c.artist}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 text-[11px] text-neutral-500">
                  If the song you played IS in the library but confidence is very low, the mic
                  probably heard too much room noise. Try playing louder or closer to the mic, or
                  use the file-upload below.
                </div>
              </>
            )}
          </div>
        </div>
      </motion.div>
    );
  }

  const m = data.match;
  const pct = Math.min(100, Math.round(m.confidence * 100));
  const mins = Math.floor(m.offset_in_song_ms / 60000);
  const secs = Math.floor((m.offset_in_song_ms % 60000) / 1000);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      className="glass mt-8 overflow-hidden rounded-xl"
    >
      <div className="flex items-center gap-5 p-6">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700">
          <Music2 className="h-9 w-9 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm text-brand-300">
            <CheckCircle2 className="h-4 w-4" />
            Matched in {data.query_ms} ms
          </div>
          <div className="mt-1 truncate text-xl font-semibold">{m.title}</div>
          <div className="truncate text-neutral-400">{m.artist}</div>
          <div className="mt-1 text-xs text-neutral-500">
            {m.album ? `${m.album} · ` : ''}
            offset {mins}:{String(secs).padStart(2, '0')} · score {m.score}
          </div>
        </div>
      </div>
      <div className="border-t border-white/5 bg-neutral-900/40 px-6 py-3">
        <div className="mb-1 flex items-center justify-between text-xs text-neutral-400">
          <span>confidence</span>
          <span className="font-mono">{pct}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
            className="h-full bg-gradient-to-r from-brand-400 to-brand-600"
          />
        </div>
      </div>
    </motion.div>
  );
}
