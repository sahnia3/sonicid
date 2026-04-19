import SongCard from '@/components/SongCard';
import { listSongs } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function LibraryPage() {
  let songs = [] as Awaited<ReturnType<typeof listSongs>>;
  let error: string | null = null;
  try {
    songs = await listSongs(200);
  } catch (e) {
    error = e instanceof Error ? e.message : 'failed to load';
  }

  return (
    <div className="py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Library</h1>
        <p className="mt-2 text-sm text-neutral-400">
          Every track currently indexed in the fingerprint database.
        </p>
      </div>

      {error && (
        <div className="glass rounded-lg p-4 text-sm text-rose-300">
          Could not reach API: {error}
        </div>
      )}

      {!error && songs.length === 0 && (
        <div className="glass rounded-lg p-6 text-center text-sm text-neutral-400">
          No songs yet. Head to the <a className="underline" href="/upload">Upload</a> page or run{' '}
          <code className="text-brand-300">make ingest-local DIR=./data/mp3</code>.
        </div>
      )}

      {songs.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {songs.map((s) => (
            <SongCard key={s.id} song={s} />
          ))}
        </div>
      )}
    </div>
  );
}
