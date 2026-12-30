/**
 * Renderer-side vocal separation pipeline:
 *   fetch audio (CORS proxy) -> decode at 44.1k -> disk cache lookup -> MDX worker -> stems.
 * The worker returns the vocal stem; the instrumental stem is mix - vocal (exact reconstruction).
 */
export type VocalJobStage = 'fetch' | 'decode' | 'cache' | 'model' | 'separate';

export interface VocalJobProgress {
  stage: VocalJobStage;
  progress: number;
  /** Weighted 0..1 overall completion */
  overall: number;
}

export interface RawStems {
  cacheKey: string;
  sampleRate: number;
  length: number;
  mixL: Float32Array;
  mixR: Float32Array;
  vocalL: Float32Array;
  vocalR: Float32Array;
  cached: boolean;
}

const SAMPLE_RATE = 44100;
const STAGE_RANGES: Record<VocalJobStage, [number, number]> = {
  fetch: [0, 0.08],
  decode: [0.08, 0.14],
  cache: [0.14, 0.15],
  model: [0.15, 0.45],
  separate: [0.45, 1],
};

function overallOf(stage: VocalJobStage, progress: number) {
  const [from, to] = STAGE_RANGES[stage];
  return from + (to - from) * Math.min(1, Math.max(0, progress));
}

function int16ToPlanar(ab: ArrayBuffer, samples: number) {
  const i16 = new Int16Array(ab);
  const n = Math.min(samples, i16.length >> 1);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = i16[2 * i] / 32767;
    R[i] = i16[2 * i + 1] / 32767;
  }
  return { L, R };
}

export async function loadVocalStems(opts: {
  cacheKey: string;
  audioUrl: string;
  onProgress?: (p: VocalJobProgress) => void;
  isCancelled?: () => boolean;
}): Promise<RawStems | null> {
  const { cacheKey, audioUrl, onProgress, isCancelled } = opts;
  const report = (stage: VocalJobStage, progress: number) => {
    onProgress?.({ stage, progress, overall: overallOf(stage, progress) });
  };
  const cancelled = () => Boolean(isCancelled && isCancelled());

  report('fetch', 0);
  const resp = await fetch(audioUrl);
  if (!resp.ok) throw new Error(`音频读取失败（${resp.status}）`);
  const audioBytes = await resp.arrayBuffer();
  if (cancelled()) return null;
  report('fetch', 1);

  report('decode', 0);
  const OAC: typeof OfflineAudioContext | undefined =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!OAC) throw new Error('当前环境不支持音频解码');
  const decodeCtx = new OAC(2, 1, SAMPLE_RATE);
  const decoded = await decodeCtx.decodeAudioData(audioBytes);
  if (cancelled()) return null;
  const n = decoded.length;
  if (!n) throw new Error('音频为空');
  const mixL = new Float32Array(n);
  const mixR = new Float32Array(n);
  mixL.set(decoded.getChannelData(0));
  if (decoded.numberOfChannels > 1) mixR.set(decoded.getChannelData(1));
  else mixR.set(mixL);
  report('decode', 1);

  const api = window.electronAPI;
  if (!api) throw new Error('人声分离需要在 Motify 桌面客户端中使用');
  if (cancelled()) return null;

  report('cache', 0);
  const cached = await api.vocalCacheGet({ cacheKey, samples: n });
  if (cancelled()) return null;
  if (cached && cached.samples === n && cached.vocals) {
    const { L, R } = int16ToPlanar(cached.vocals, n);
    report('cache', 1);
    report('separate', 1);
    return { cacheKey, sampleRate: SAMPLE_RATE, length: n, mixL, mixR, vocalL: L, vocalR: R, cached: true };
  }
  report('cache', 1);

  let off: (() => void) | null = null;
  try {
    off = api.onVocalProgress((info) => {
      if (!info || info.cacheKey !== cacheKey) return;
      if (info.stage === 'model') report('model', info.progress);
      else if (info.stage === 'separate') report('separate', info.progress);
    });
    const payloadLeft = mixL.buffer.slice(0);
    const payloadRight = mixR.buffer.slice(0);
    const res = await api.vocalSeparate({
      cacheKey,
      left: payloadLeft,
      right: payloadRight,
      sampleRate: SAMPLE_RATE,
    });
    if (!res || res.cancelled) return null;
    if (res.error) throw new Error(res.error);
    if (!res.vocals || !res.samples) throw new Error('人声分离未返回结果');
    if (res.samples !== n) {
      // Tolerate a one-sample rounding difference, otherwise treat as failure.
      if (Math.abs(res.samples - n) > 2) throw new Error('人声分离结果长度不一致');
    }
    const { L, R } = int16ToPlanar(res.vocals, Math.min(n, res.samples));
    if (L.length !== n) {
      const padL = new Float32Array(n);
      const padR = new Float32Array(n);
      padL.set(L);
      padR.set(R);
      report('separate', 1);
      return { cacheKey, sampleRate: SAMPLE_RATE, length: n, mixL, mixR, vocalL: padL, vocalR: padR, cached: false };
    }
    report('separate', 1);
    return { cacheKey, sampleRate: SAMPLE_RATE, length: n, mixL, mixR, vocalL: L, vocalR: R, cached: false };
  } finally {
    if (off) off();
  }
}

export function cancelVocalJob(cacheKey: string) {
  try {
    window.electronAPI?.vocalCancel({ cacheKey });
  } catch (e) {
    /* ignore */
  }
}
