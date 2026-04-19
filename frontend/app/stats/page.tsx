import { getStats } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function StatsPage() {
  let stats: Awaited<ReturnType<typeof getStats>> | null = null;
  let error: string | null = null;
  try {
    stats = await getStats();
  } catch (e) {
    error = e instanceof Error ? e.message : 'failed';
  }

  return (
    <div className="py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Stats</h1>
        <p className="mt-2 text-sm text-neutral-400">Index size and recent query performance.</p>
      </div>

      {error && <div className="glass rounded-lg p-4 text-sm text-rose-300">{error}</div>}

      {stats && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Stat label="Songs" value={stats.song_count.toLocaleString()} />
          <Stat label="Fingerprints" value={stats.fp_count.toLocaleString()} />
          <Stat
            label="Avg query latency (24h)"
            value={`${stats.avg_query_ms_24h.toFixed(0)} ms`}
          />
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass rounded-xl p-5">
      <div className="text-xs uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-2 text-3xl font-semibold tracking-tight text-brand-300">{value}</div>
    </div>
  );
}
