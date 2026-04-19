'use client';

import { useState } from 'react';
import Recorder from '@/components/Recorder';
import MatchResult from '@/components/MatchResult';
import FileIdentify from '@/components/FileIdentify';
import type { IdentifyResponse } from '@/lib/types';

export default function Home() {
  const [result, setResult] = useState<IdentifyResponse | null>(null);

  return (
    <div className="flex flex-col items-center">
      <section className="w-full max-w-2xl pt-8 text-center">
        <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
          What is that <span className="text-brand-400">song?</span>
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm text-neutral-400">
          Tap to record. We fingerprint your audio against the index using combinatorial hashing,
          then identify the track.
        </p>
      </section>

      <section className="mt-14 w-full max-w-2xl">
        <Recorder onResult={setResult} />
        <MatchResult data={result} />
        <FileIdentify onResult={setResult} />
      </section>

      <section className="mt-24 grid w-full max-w-3xl grid-cols-1 gap-4 text-sm sm:grid-cols-3">
        <InfoCard title="Constellation map" body="Spectrogram peaks form a compact, noise-robust signature." />
        <InfoCard title="Combinatorial hashing" body="Anchor-target hash pairs yield billions of unique tokens." />
        <InfoCard title="Histogram voting" body="Coherent time deltas separate real matches from noise." />
      </section>
    </div>
  );
}

function InfoCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="glass rounded-lg px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-brand-400">{title}</div>
      <div className="mt-1 text-sm text-neutral-300">{body}</div>
    </div>
  );
}
