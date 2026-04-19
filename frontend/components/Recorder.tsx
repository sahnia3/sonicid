'use client';

import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Loader2, MicOff, AlertCircle } from 'lucide-react';
import { motion } from 'framer-motion';
import { identify } from '@/lib/api';
import { pcmToWav } from '@/lib/wav';
import type { IdentifyResponse } from '@/lib/types';
import Visualizer from './Visualizer';

type State = 'idle' | 'requesting' | 'recording' | 'processing' | 'error';
type ErrorKind =
  | 'blocked'
  | 'no-device'
  | 'in-use'
  | 'insecure'
  | 'unsupported'
  | 'identify'
  | 'other';

const MAX_RECORD_MS = 6000;

function classifyMicError(err: unknown): { kind: ErrorKind; detail: string } {
  if (!(err instanceof Error)) return { kind: 'other', detail: String(err) };
  const name = err.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return { kind: 'blocked', detail: err.message };
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return { kind: 'no-device', detail: err.message };
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return { kind: 'in-use', detail: err.message };
  }
  return { kind: 'other', detail: err.message };
}

function isSecureContextOk(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.isSecureContext) return true;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

export default function Recorder({ onResult }: { onResult: (r: IdentifyResponse) => void }) {
  const [state, setState] = useState<State>('idle');
  const [errorKind, setErrorKind] = useState<ErrorKind | null>(null);
  const [errorDetail, setErrorDetail] = useState<string>('');
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0); // 0..1 live peak amplitude
  const [diag, setDiag] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(48000);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // cleanup reads ONLY from refs so it has stable identity. Do not convert to
  // useCallback with `stream` in deps — re-creating cleanup on every stream
  // change makes the unmount-cleanup useEffect fire mid-session and tear down
  // the audio graph immediately after start() finishes setting it up.
  const cleanup = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (stopTimeoutRef.current) {
      clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setStream(null);
  };

  // Only clean up on unmount. Empty deps is intentional.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => cleanup(), []);

  const setErr = (kind: ErrorKind, detail = '') => {
    setErrorKind(kind);
    setErrorDetail(detail);
    setState('error');
  };

  const dismissError = () => {
    setErrorKind(null);
    setErrorDetail('');
    setState('idle');
  };

  const start = async () => {
    setErrorKind(null);
    setErrorDetail('');
    setDiag(null);
    setLevel(0);

    if (!isSecureContextOk()) {
      setErr('insecure', window.location.origin);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErr('unsupported');
      return;
    }

    setState('requesting');
    try {
      // CRITICAL: disable echo cancellation, AGC, and noise suppression.
      // Chromium enables all three by default and they destroy music fidelity
      // — fingerprinting needs raw audio with intact spectral content.
      const s = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
      streamRef.current = s;
      setStream(s);

      // Capture raw PCM directly via Web Audio API. This avoids MediaRecorder
      // (which produces malformed streaming WebM in Chromium) and
      // decodeAudioData (which in some Chromium builds can't read its own
      // MediaRecorder output). ScriptProcessor is deprecated but universally
      // supported in all Chromium-based browsers including Opera GX.
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      sampleRateRef.current = ctx.sampleRate;

      const source = ctx.createMediaStreamSource(s);
      sourceRef.current = source;

      const processor = ctx.createScriptProcessor(4096, 1, 1);
      pcmChunksRef.current = [];
      let lastLevelUpdate = 0;
      processor.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        // Copy; the underlying buffer is reused by the next callback.
        pcmChunksRef.current.push(new Float32Array(input));

        // Throttled peak-level update so the user can see the mic is live.
        const now = performance.now();
        if (now - lastLevelUpdate > 60) {
          let peak = 0;
          for (let i = 0; i < input.length; i++) {
            const v = Math.abs(input[i]);
            if (v > peak) peak = v;
          }
          setLevel(peak);
          lastLevelUpdate = now;
        }
      };
      source.connect(processor);
      // ScriptProcessor only fires onaudioprocess when connected downstream.
      // Route through a muted GainNode to destination so we don't echo mic
      // audio back through the speakers and cause feedback.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      processor.connect(mute);
      mute.connect(ctx.destination);
      processorRef.current = processor;

      setState('recording');
      setElapsed(0);
      const startedAt = Date.now();
      timerRef.current = setInterval(() => setElapsed(Date.now() - startedAt), 50);
      stopTimeoutRef.current = setTimeout(() => stop(), MAX_RECORD_MS);
    } catch (err) {
      cleanup();
      const { kind, detail } = classifyMicError(err);
      setErr(kind, detail);
    }
  };

  const stop = async () => {
    // Guard against double-stop via the processor ref (reliable across closures;
    // `state` from a setTimeout closure would be stale).
    if (!processorRef.current) return;

    const chunks = pcmChunksRef.current;
    const sr = sampleRateRef.current;
    cleanup();
    setState('processing');
    setLevel(0);

    try {
      const total = chunks.reduce((n, c) => n + c.length, 0);
      if (total === 0) {
        setErr('identify', 'no audio samples captured');
        return;
      }
      const merged = new Float32Array(total);
      let off = 0;
      for (const c of chunks) {
        merged.set(c, off);
        off += c.length;
      }

      // Compute peak + RMS so we can report whether the mic actually heard anything.
      let peak = 0;
      let sumSq = 0;
      for (let i = 0; i < merged.length; i++) {
        const v = merged[i];
        const av = v < 0 ? -v : v;
        if (av > peak) peak = av;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / merged.length);
      const durSec = total / sr;
      const diagParts = [
        `${durSec.toFixed(1)}s @ ${sr}Hz`,
        `peak ${peak.toFixed(3)}`,
        `rms ${rms.toFixed(3)}`,
      ];

      if (peak < 0.01) {
        setDiag(diagParts.join(' · ') + ' — mic appears silent');
        setErr('identify', 'captured audio is silent; mic may be muted or the song is too quiet');
        return;
      }

      const wav = pcmToWav(merged, sr);
      const result = await identify(wav, 'audio/wav');
      setDiag(diagParts.join(' · ') + ` · fp=${result.fp_count} · ${result.query_ms}ms`);
      onResult(result);
      setState('idle');
      setElapsed(0);
    } catch (err) {
      setErr('identify', err instanceof Error ? err.message : 'identify failed');
    }
  };

  const isBusy = state === 'processing' || state === 'requesting';
  const isRecording = state === 'recording';
  const isErr = state === 'error';
  const pct = Math.min(100, (elapsed / MAX_RECORD_MS) * 100);

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="relative">
        {isRecording && (
          <span className="absolute inset-0 animate-pulse-ring rounded-full border-2 border-brand-400" />
        )}
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={isRecording ? stop : isErr ? dismissError : start}
          disabled={isBusy}
          aria-label={isRecording ? 'Stop recording' : 'Start recording'}
          className={`relative flex h-36 w-36 items-center justify-center rounded-full transition-all ${
            isRecording
              ? 'bg-gradient-to-br from-rose-500 to-rose-700 shadow-lg shadow-rose-500/30'
              : isErr
                ? 'bg-gradient-to-br from-neutral-700 to-neutral-900 shadow-lg'
                : 'bg-gradient-to-br from-brand-500 to-brand-700 shadow-lg shadow-brand-500/30'
          } ${isBusy ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:scale-[1.02]'}`}
        >
          {state === 'processing' || state === 'requesting' ? (
            <Loader2 className="h-14 w-14 animate-spin text-white" />
          ) : isRecording ? (
            <Square className="h-12 w-12 fill-white text-white" />
          ) : isErr ? (
            <MicOff className="h-14 w-14 text-neutral-400" />
          ) : (
            <Mic className="h-14 w-14 text-white" />
          )}
        </motion.button>
      </div>

      <div className="min-h-6 text-sm text-neutral-400">
        {state === 'idle' && 'Tap to record · up to 6 seconds'}
        {state === 'requesting' && 'Requesting microphone...'}
        {state === 'recording' && `Listening... ${(elapsed / 1000).toFixed(1)}s`}
        {state === 'processing' && 'Matching fingerprint...'}
        {isErr && <span className="text-neutral-500">Tap the button to try again</span>}
      </div>

      {isRecording && (
        <div className="w-full max-w-md space-y-3">
          <Visualizer stream={stream} />
          {/* Live peak-level meter: proves the mic is actually hearing audio.
              If this stays flat while a song plays, the mic is muted or too
              far from the speakers — not a server or code problem. */}
          <div className="flex items-center gap-3">
            <span className="w-16 shrink-0 font-mono text-[10px] uppercase tracking-wide text-neutral-500">
              mic level
            </span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/5">
              <div
                className={`h-full transition-[width,background-color] duration-75 ease-linear ${
                  level < 0.02 ? 'bg-neutral-600' : level < 0.1 ? 'bg-amber-400' : 'bg-brand-400'
                }`}
                style={{ width: `${Math.min(100, level * 140)}%` }}
              />
            </div>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-white/5">
            <div
              className="h-full bg-brand-400 transition-[width] duration-75 ease-linear"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {diag && !isRecording && (
        <div className="max-w-md text-center font-mono text-[11px] text-neutral-500">{diag}</div>
      )}

      {isErr && errorKind && (
        <ErrorCard kind={errorKind} detail={errorDetail} />
      )}
    </div>
  );
}

function ErrorCard({ kind, detail }: { kind: ErrorKind; detail: string }) {
  const { title, body, steps } = errorCopy(kind, detail);
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-md rounded-xl border border-rose-500/20 bg-rose-500/5 p-5"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
        <div className="min-w-0 flex-1">
          <div className="font-medium text-rose-200">{title}</div>
          <p className="mt-1 text-sm text-neutral-300">{body}</p>
          {steps.length > 0 && (
            <ol className="mt-3 list-inside list-decimal space-y-1 text-sm text-neutral-400">
              {steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          )}
          {detail && (
            <p className="mt-3 font-mono text-xs text-neutral-500">
              {kind}: {detail}
            </p>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function errorCopy(
  kind: ErrorKind,
  detail: string,
): { title: string; body: string; steps: string[] } {
  switch (kind) {
    case 'blocked':
      return {
        title: 'Microphone access is blocked',
        body: 'The browser denied this site permission to use your microphone. Re-enable it from the address bar:',
        steps: [
          'Click the padlock or "Not secure" icon to the left of the URL.',
          'Find "Microphone" and change it from Block to Allow (or Ask).',
          'Reload the page, then tap the record button again.',
        ],
      };
    case 'no-device':
      return {
        title: 'No microphone found',
        body: 'The browser could not find a connected microphone.',
        steps: [
          'Confirm a mic is plugged in or your laptop\'s built-in mic is enabled.',
          'Check macOS System Settings → Privacy & Security → Microphone and allow your browser.',
        ],
      };
    case 'in-use':
      return {
        title: 'Microphone is in use',
        body: 'Another app (Zoom, Discord, an open tab) has exclusive access to the mic.',
        steps: [
          'Close other apps that might be using the microphone.',
          'Reload this page and tap record again.',
        ],
      };
    case 'insecure':
      return {
        title: 'Insecure context',
        body: `Browsers only allow microphone access on HTTPS or localhost. You're on ${detail || 'this origin'}, which isn't trusted.`,
        steps: [
          'Open the app at http://localhost:3000 instead of an IP/LAN address.',
          'Or deploy behind HTTPS.',
        ],
      };
    case 'unsupported':
      return {
        title: 'Recording is unsupported here',
        body: 'This browser does not expose the MediaDevices API. Try Chrome, Safari, Firefox, or Edge.',
        steps: [],
      };
    case 'identify':
      return {
        title: 'Identify request failed',
        body: 'The recording reached the server but could not be processed. See detail line below.',
        steps: [],
      };
    default:
      return {
        title: 'Something went wrong',
        body: 'The microphone request failed for an unknown reason.',
        steps: ['Reload the page and try again.'],
      };
  }
}
