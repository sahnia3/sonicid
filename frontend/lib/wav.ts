/**
 * WAV encoding for audio captured via Web Audio API.
 *
 * We bypass MediaRecorder/ffmpeg entirely because:
 *   - Chromium MediaRecorder produces streaming WebM with no Cues section,
 *     which ffmpeg 8.1 cannot parse.
 *   - decodeAudioData on that same blob fails in some Chromium builds.
 *
 * Instead, we capture raw Float32 PCM via ScriptProcessorNode and encode WAV
 * client-side. Server-side libsndfile reads WAV natively with no ffmpeg.
 */

/**
 * Convert a concatenated Float32 PCM array (mono) to a WAV blob, optionally
 * resampling down to `targetSampleRate`.
 */
export function pcmToWav(samples: Float32Array, sourceSampleRate: number, targetSampleRate = 11025): Blob {
  const mono =
    sourceSampleRate === targetSampleRate
      ? samples
      : linearResample(samples, sourceSampleRate, targetSampleRate);
  return encodeWav(mono, targetSampleRate);
}

export async function blobToWav(blob: Blob, targetSampleRate = 11025): Promise<Blob> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  // An offline context is unnecessary for decode — a short live one works and
  // is immediately closed afterward.
  const ctx = new AudioCtx();
  try {
    const arrayBuf = await blob.arrayBuffer();
    const audio = await ctx.decodeAudioData(arrayBuf.slice(0));
    const mono = mixToMono(audio);
    const resampled =
      audio.sampleRate === targetSampleRate ? mono : linearResample(mono, audio.sampleRate, targetSampleRate);
    return encodeWav(resampled, targetSampleRate);
  } finally {
    if (ctx.state !== 'closed') await ctx.close();
  }
}

function mixToMono(buf: AudioBuffer): Float32Array {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const out = new Float32Array(buf.length);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < data.length; i++) out[i] += data[i];
  }
  const inv = 1 / buf.numberOfChannels;
  for (let i = 0; i < out.length; i++) out[i] *= inv;
  return out;
}

function linearResample(x: Float32Array, srIn: number, srOut: number): Float32Array {
  if (srIn === srOut) return x;
  const ratio = srOut / srIn;
  const nOut = Math.max(1, Math.round(x.length * ratio));
  const out = new Float32Array(nOut);
  for (let i = 0; i < nOut; i++) {
    const srcIdx = (i * (x.length - 1)) / (nOut - 1);
    const lo = Math.floor(srcIdx);
    const hi = Math.min(x.length - 1, lo + 1);
    const frac = srcIdx - lo;
    out[i] = x[lo] * (1 - frac) + x[hi] * frac;
  }
  return out;
}

function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const nSamples = samples.length;
  const blockAlign = 2; // mono, 16-bit
  const byteRate = sampleRate * blockAlign;
  const dataSize = nSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  // RIFF header
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');

  // fmt subchunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // format = PCM
  view.setUint16(22, 1, true); // channels = 1
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits per sample

  // data subchunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // PCM samples (clamp + quantize float32 -> int16)
  let offset = 44;
  for (let i = 0; i < nSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function writeString(view: DataView, offset: number, s: string) {
  for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
}
