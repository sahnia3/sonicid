import { Music2 } from 'lucide-react';
import type { Song } from '@/lib/types';

export default function SongCard({ song }: { song: Song }) {
  const dur = Math.floor(song.duration_sec);
  const m = Math.floor(dur / 60);
  const s = dur % 60;
  return (
    <div className="glass flex items-center gap-4 rounded-lg px-4 py-3 transition hover:border-white/15">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-brand-500 to-brand-700">
        <Music2 className="h-5 w-5 text-white" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{song.title}</div>
        <div className="truncate text-xs text-neutral-400">{song.artist}</div>
      </div>
      <div className="text-right text-xs text-neutral-500">
        <div className="font-mono">
          {m}:{String(s).padStart(2, '0')}
        </div>
        <div>{song.fp_count.toLocaleString()} fp</div>
      </div>
    </div>
  );
}
