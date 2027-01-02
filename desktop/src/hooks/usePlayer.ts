import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioQuality, Song } from '../types';
import { fetchSongUrl, NeedLoginError } from '../services/kugou';
import {
  EQ_FREQUENCIES,
  EqualizerState,
  getEqualizer,
  getLastQueue,
  getLastVolume,
  getPlaybackRate,
  getToneSettings,
  getVocalBalance,
  normalizeTone,
  ReverbType,
  setEqualizer as persistEqualizer,
  setLastQueue,
  setLastVolume,
  setPlaybackRate as persistPlaybackRate,
  setToneSettings as persistTone,
  setVocalBalance as persistVocalBalance,
  ToneSettings,
} from '../services/storage';
import { cancelVocalJob, loadVocalStems, VocalJobStage } from '../services/vocal';
import { cancelCrossfade, FadeTarget, isCrossfading, startCrossfade } from './crossfade';

export interface CrossfadeConfig {
  enabled: boolean;
  /** 秒：1–12 */
  duration: number;
}

const DEFAULT_CROSSFADE: CrossfadeConfig = { enabled: true, duration: 6 };

export type VocalAiStatus = 'idle' | 'preparing' | 'ready' | 'error';
export interface VocalAiState {
  status: VocalAiStatus;
  /** 0..1 */
  progress: number;
  stage: 'idle' | VocalJobStage | 'done' | 'error';
  message?: string;
  songKey?: string;
}

const isLocalTestUrl = (url: string) => /^https?:\/\/(127\.0\.0\.1|localhost):\d+\//i.test(url);
// 本地音乐：localmedia:// 协议本身支持 Range 与 CORS，不需要再过 kgmedia 代理
const isLocalMediaSrc = (url: string) => /^localmedia:\/\//i.test(url);
const directSrc = (url: string) => isLocalTestUrl(url) || isLocalMediaSrc(url);
const mediaUrlFor = (url: string) => (directSrc(url) ? url : proxyAudioUrl(url));
const vocalKeyOf = (song: Song, q: AudioQuality) => `${song.id}|${q}|${Math.round(song.duration || 0)}`;

/** CUE 分轨曲目在整轨音频里的起止区间（普通歌曲返回 null） */
const cueRangeOfSong = (song: Song | undefined | null): { start: number; end: number } | null => {
  if (!song || typeof song.cueStart !== 'number' || !Number.isFinite(song.cueStart) || song.cueStart < 0) return null;
  const end = typeof song.cueEnd === 'number' && Number.isFinite(song.cueEnd) && song.cueEnd > song.cueStart ? song.cueEnd : Infinity;
  return { start: song.cueStart, end };
};

/** 把 ReplayGain 的 dB 值换算成线性增益（限制在 -18dB ~ +6dB，避免过度放大） */
const replayGainLinear = (db: number | undefined) => {
  const v = Number(db || 0);
  if (!Number.isFinite(v) || !v) return 1;
  return Math.pow(10, Math.max(-18, Math.min(6, v)) / 20);
};

interface UsePlayerOptions {
  quality: AudioQuality;
  initialSong?: Song;
  onNeedLogin: (message?: string, song?: Song) => void;
  onError: (message: string) => void;
  onNotice?: (message: string) => void;
  onQualityResolved?: (song: Song, quality: AudioQuality) => void;
  /** 淡入淡出（crossfade）配置：缺省按默认值（开启 / 6 秒） */
  crossfade?: CrossfadeConfig;
  /** 一起听听众模式：返回 true 时禁用本地自动续播 / 自动淡化，由房主同步驱动切歌 */
  isFollowing?: () => boolean;
  /** 响度均衡：读取歌曲的 ReplayGain / R128 标签，自动补偿音量 */
  replayGain?: boolean;
}

/** 播放模式：列表循环 / 随机播放 / 单曲循环 / 顺序播放（不循环） */
export type PlayMode = 'loop' | 'shuffle' | 'one' | 'sequential';
export const PLAY_MODE_ORDER: PlayMode[] = ['loop', 'shuffle', 'one', 'sequential'];
export const PLAY_MODE_LABELS: Record<PlayMode, string> = {
  loop: '列表循环',
  shuffle: '随机播放',
  one: '单曲循环',
  sequential: '顺序播放',
};

export interface SleepTimerState {
  mode: 'off' | 'minutes' | 'end';
  endsAt?: number;
  minutes?: number;
}

const URL_TTL = 8 * 60 * 1000;
const proxyAudioUrl = (u: string) => `kgmedia://audio/?url=${encodeURIComponent(u)}`;

// ---------------- 调音音频链：均衡器之后的 音色 / 声场 / 混响 / 压缩 / 声道平衡 / 蝰蛇模拟 ----------------

interface ToneNodes {
  bass: BiquadFilterNode;
  clarity: BiquadFilterNode;
  air: BiquadFilterNode;
  split: ChannelSplitterNode;
  stereo: ChannelMergerNode;
  gLL: GainNode;
  gLR: GainNode;
  gRL: GainNode;
  gRR: GainNode;
  dL: DelayNode;
  dR: DelayNode;
  lpL: BiquadFilterNode;
  lpR: BiquadFilterNode;
  spL: GainNode;
  spR: GainNode;
  dry: GainNode;
  wet: GainNode;
  convolver: ConvolverNode;
  sum: GainNode;
  panner: StereoPannerNode;
  comp: DynamicsCompressorNode;
  out: GainNode;
}

interface ToneMix {
  bass: number;
  clarity: number;
  air: number;
  /** 立体声宽度系数 0.2~2.2（1 = 原声） */
  width: number;
  /** 环绕感 0~1 */
  space: number;
  /** 混响湿声 0~0.75 */
  mix: number;
  /** 压缩量 0~0.85 */
  comp: number;
  /** 响度补偿 0~1 */
  loud: number;
  balance: number;
  reverbType: ReverbType;
  reverbSize: number;
}

const REVERB_SPECS: Record<ReverbType, { seconds: number; decay: number; bright: number; pre: number }> = {
  room: { seconds: 0.85, decay: 2.8, bright: 0.42, pre: 0.004 },
  stage: { seconds: 1.7, decay: 2.3, bright: 0.68, pre: 0.012 },
  hall: { seconds: 2.6, decay: 2.1, bright: 0.8, pre: 0.022 },
  cathedral: { seconds: 3.8, decay: 1.8, bright: 0.62, pre: 0.034 },
};

const clampRange = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const smoothAudioParam = (param: AudioParam, value: number, ctx: AudioContext) => {
  try {
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, 0.022);
  } catch (e) {
    try {
      param.value = value;
    } catch (err) {
      /* ignore */
    }
  }
};

/** 把用户调音参数与「蝰蛇音效」风格叠加，得到音频节点上的最终参数 */
function computeToneMix(t: ToneSettings): ToneMix {
  const m: ToneMix = {
    bass: t.bassBoost,
    clarity: t.clarity,
    air: t.air,
    width: t.width / 50,
    space: t.spatial / 100,
    mix: t.reverbMix / 100,
    comp: t.compressor / 100,
    loud: t.loudness / 100,
    balance: t.balance,
    reverbType: t.reverbType,
    reverbSize: t.reverbSize,
  };
  if (t.viperEnabled) {
    const a = t.viperAmount / 100;
    switch (t.viperStyle) {
      case 'clear':
        m.clarity += 4.5 * a;
        m.air += 4 * a;
        m.width *= 1 + 0.2 * a;
        m.space += 0.12 * a;
        m.bass += 1.5 * a;
        m.comp += 0.18 * a;
        break;
      case 'atmos':
        m.space += 0.72 * a;
        m.width *= 1 + 0.38 * a;
        m.mix += 0.24 * a;
        m.clarity += 1.5 * a;
        m.comp += 0.08 * a;
        break;
      case 'bass':
        m.bass += 9 * a;
        m.comp += 0.42 * a;
        m.loud += 0.12 * a;
        m.air -= 1.5 * a;
        break;
      case 'tape':
        m.bass += 3 * a;
        m.air -= 4.5 * a;
        m.clarity += 1 * a;
        m.comp += 0.32 * a;
        break;
    }
  }
  return {
    ...m,
    bass: clampRange(m.bass, 0, 15),
    clarity: clampRange(m.clarity, -8, 12),
    air: clampRange(m.air, -6, 12),
    width: clampRange(m.width, 0.15, 2.2),
    space: clampRange(m.space, 0, 0.95),
    mix: clampRange(m.mix, 0, 0.75),
    comp: clampRange(m.comp, 0, 0.85),
    loud: clampRange(m.loud, 0, 1),
    balance: clampRange(m.balance, -1, 1),
  };
}

/** 生成混响脉冲响应：指数衰减噪声 + 稀疏早反射，按能量归一化，避免湿声整体过响 */
function makeReverbIR(ctx: AudioContext, type: ReverbType, sizePct: number): AudioBuffer {
  const spec = REVERB_SPECS[type] || REVERB_SPECS.hall;
  const sr = ctx.sampleRate;
  const dur = Math.min(5, Math.max(0.4, spec.seconds * (0.65 + 0.7 * (sizePct / 100))));
  const len = Math.max(1, Math.floor(sr * dur));
  const buf = ctx.createBuffer(2, len, sr);
  const coeff = 0.1 + 0.78 * spec.bright;
  const fadeIn = Math.max(1, Math.floor(sr * 0.005));
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, spec.decay) * (i < fadeIn ? i / fadeIn : 1);
      lp += coeff * (Math.random() * 2 - 1 - lp);
      data[i] = lp * env;
    }
    const taps = [0.011, 0.019, 0.031, 0.047];
    for (let k = 0; k < taps.length; k++) {
      const idx = Math.floor((spec.pre + taps[k] * (0.7 + 0.5 * (sizePct / 100)) + ch * 0.0021) * sr);
      if (idx < len) data[idx] += (k % 2 ? -1 : 1) * 0.5 * Math.pow(0.72, k);
    }
    let energy = 0;
    for (let i = 0; i < len; i++) energy += data[i] * data[i];
    const scale = energy > 0 ? 0.9 / Math.sqrt(energy) : 1;
    for (let i = 0; i < len; i++) data[i] *= scale;
  }
  return buf;
}

/** 在均衡器 M/S 矩阵之后接入调音链，输出到 destination */
function createToneChain(ctx: AudioContext, input: AudioNode): ToneNodes {
  const bass = ctx.createBiquadFilter();
  bass.type = 'lowshelf';
  bass.frequency.value = 105;
  bass.gain.value = 0;

  const clarity = ctx.createBiquadFilter();
  clarity.type = 'peaking';
  clarity.frequency.value = 2800;
  clarity.Q.value = 0.85;
  clarity.gain.value = 0;

  const air = ctx.createBiquadFilter();
  air.type = 'highshelf';
  air.frequency.value = 9500;
  air.gain.value = 0;

  // 声场宽度（M/S 重新分配）+ 环绕（交叉延迟 / Haas）
  const split = ctx.createChannelSplitter(2);
  const stereo = ctx.createChannelMerger(2);
  const gLL = ctx.createGain();
  const gLR = ctx.createGain();
  const gRL = ctx.createGain();
  const gRR = ctx.createGain();
  gLL.gain.value = 1;
  gLR.gain.value = 0;
  gRL.gain.value = 0;
  gRR.gain.value = 1;

  const dL = ctx.createDelay(0.08);
  const dR = ctx.createDelay(0.08);
  dL.delayTime.value = 0.012;
  dR.delayTime.value = 0.012;
  const lpL = ctx.createBiquadFilter();
  const lpR = ctx.createBiquadFilter();
  lpL.type = 'lowpass';
  lpR.type = 'lowpass';
  lpL.frequency.value = 5200;
  lpR.frequency.value = 5200;
  const spL = ctx.createGain();
  const spR = ctx.createGain();
  spL.gain.value = 0;
  spR.gain.value = 0;

  input.connect(bass);
  bass.connect(clarity);
  clarity.connect(air);
  air.connect(split);

  split.connect(gLL, 0, 0);
  gLL.connect(stereo, 0, 0);
  split.connect(gLR, 0, 0);
  gLR.connect(stereo, 0, 1);
  split.connect(gRL, 1, 0);
  gRL.connect(stereo, 0, 0);
  split.connect(gRR, 1, 0);
  gRR.connect(stereo, 0, 1);

  // 延迟后的左声道补到右耳、右声道补到左耳，形成包围感
  split.connect(dL, 0, 0);
  dL.connect(lpL);
  lpL.connect(spL);
  spL.connect(stereo, 0, 1);
  split.connect(dR, 1, 0);
  dR.connect(lpR);
  lpR.connect(spR);
  spR.connect(stereo, 0, 0);

  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const convolver = ctx.createConvolver();
  const sum = ctx.createGain();
  dry.gain.value = 1;
  wet.gain.value = 0;
  sum.gain.value = 1;
  try {
    convolver.buffer = makeReverbIR(ctx, 'hall', 50);
  } catch (e) {
    /* ignore */
  }
  stereo.connect(dry);
  dry.connect(sum);
  stereo.connect(convolver);
  convolver.connect(wet);
  wet.connect(sum);

  const panner = ctx.createStereoPanner();
  panner.pan.value = 0;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -3;
  comp.knee.value = 6;
  comp.ratio.value = 1;
  comp.attack.value = 0.004;
  comp.release.value = 0.22;
  const out = ctx.createGain();
  out.gain.value = 1;

  sum.connect(panner);
  panner.connect(comp);
  comp.connect(out);
  out.connect(ctx.destination);

  return {
    bass,
    clarity,
    air,
    split,
    stereo,
    gLL,
    gLR,
    gRL,
    gRR,
    dL,
    dR,
    lpL,
    lpR,
    spL,
    spR,
    dry,
    wet,
    convolver,
    sum,
    panner,
    comp,
    out,
  };
}

function applyToneToChain(
  ctx: AudioContext,
  n: ToneNodes,
  t: ToneSettings,
  irRef: { current: { key: string; buffer: AudioBuffer } | null }
) {
  const m = computeToneMix(t);
  smoothAudioParam(n.bass.gain, m.bass, ctx);
  smoothAudioParam(n.clarity.gain, m.clarity, ctx);
  smoothAudioParam(n.air.gain, m.air, ctx);
  smoothAudioParam(n.panner.pan, m.balance, ctx);

  const a = 0.5 * (1 + m.width);
  const b = 0.5 * (1 - m.width);
  smoothAudioParam(n.gLL.gain, a, ctx);
  smoothAudioParam(n.gRR.gain, a, ctx);
  smoothAudioParam(n.gLR.gain, b, ctx);
  smoothAudioParam(n.gRL.gain, b, ctx);

  smoothAudioParam(n.spL.gain, m.space * 0.5, ctx);
  smoothAudioParam(n.spR.gain, m.space * 0.5, ctx);
  smoothAudioParam(n.dL.delayTime, 0.008 + m.space * 0.02, ctx);
  smoothAudioParam(n.dR.delayTime, 0.008 + m.space * 0.02, ctx);

  smoothAudioParam(n.dry.gain, 1 - 0.42 * m.mix, ctx);
  smoothAudioParam(n.wet.gain, m.mix * 1.12, ctx);

  const key = `${m.reverbType}:${Math.round(m.reverbSize / 2) * 2}`;
  if (!irRef.current || irRef.current.key !== key) {
    try {
      const buffer = makeReverbIR(ctx, m.reverbType, m.reverbSize);
      n.convolver.buffer = buffer;
      irRef.current = { key, buffer };
    } catch (e) {
      /* ignore */
    }
  }

  smoothAudioParam(n.comp.threshold, -3 - 27 * m.comp, ctx);
  smoothAudioParam(n.comp.ratio, 1 + 11 * m.comp, ctx);
  smoothAudioParam(n.comp.knee, 6 + 22 * m.comp, ctx);
  smoothAudioParam(n.out.gain, 1 + 0.5 * m.loud + 0.1 * m.comp, ctx);
}

/** 是否存在任何会改变声音的调音设置（决定是否必须建立 Web Audio 图） */
function toneIsActive(t: ToneSettings) {
  return (
    Math.abs(t.balance) > 0.005 ||
    Math.round(t.width) !== 50 ||
    t.spatial > 0.5 ||
    t.reverbMix > 0.5 ||
    t.bassBoost > 0.05 ||
    Math.abs(t.clarity) > 0.05 ||
    t.air > 0.05 ||
    t.compressor > 0.5 ||
    t.loudness > 0.5 ||
    t.viperEnabled
  );
}


export function usePlayer({ quality, initialSong, onNeedLogin, onError, onNotice, onQualityResolved, crossfade, isFollowing, replayGain }: UsePlayerOptions) {
  const isFollowingRef = useRef(isFollowing);
  isFollowingRef.current = isFollowing;
  const [queue, setQueue] = useState<Song[]>(() => {
    const saved = getLastQueue();
    if (saved) {
      if (!saved.length) return [];
      // 上次退出时的队列完整恢复；若当前歌曲不在队列里（旧数据或单独播放过），放到队首
      if (initialSong && !saved.some((s) => s.id === initialSong.id)) return [initialSong, ...saved];
      return saved;
    }
    return initialSong ? [initialSong] : [];
  });
  const [currentSong, setCurrentSong] = useState<Song | undefined>(initialSong);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(initialSong?.duration || 0);
  const [volume, setVolumeState] = useState(() => getLastVolume());
  const [muted, setMuted] = useState(false);
  const [playMode, setPlayMode] = useState<PlayMode>('loop');
  const [isLoading, setIsLoading] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(() => getPlaybackRate());
  const [sleepTimer, setSleepTimerState] = useState<SleepTimerState>({ mode: 'off' });
  const [equalizer, setEqualizerState] = useState<EqualizerState>(() => getEqualizer());
  // 0 = 纯伴奏（人声最小），0.5 = 原曲，1 = 纯人声
  const [vocalBalance, setVocalBalanceState] = useState(() => getVocalBalance());
  const [tone, setToneState] = useState<ToneSettings>(() => getToneSettings());
  const [vocalAi, setVocalAi] = useState<VocalAiState>({ status: 'idle', progress: 0, stage: 'idle' });
  const vocalAiRef = useRef(vocalAi);
  vocalAiRef.current = vocalAi;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  // ---- 淡入淡出（crossfade）：双 deck ----
  /** 备用 / 淡出中的 <audio> deck，与 audioRef.current（活跃 deck）轮换 */
  const spareAudioRef = useRef<HTMLAudioElement | null>(null);
  /** 每个 deck 在 WebAudio 图里的增益节点（仅均衡器 / 调音启用时存在）；淡化系数写在这里 */
  const deckGainsRef = useRef<WeakMap<HTMLAudioElement, GainNode>>(new WeakMap());
  /** 每个 deck 的 MediaElementAudioSourceNode（保持引用，避免被回收） */
  const deckSourcesRef = useRef<WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>>(new WeakMap());
  /** 每个 deck 的响度均衡增益节点（在 deck gain 与 mediaGain 之间） */
  const replayGainNodesRef = useRef<WeakMap<HTMLAudioElement, GainNode>>(new WeakMap());
  const replayGainEnabledRef = useRef(Boolean(replayGain));
  replayGainEnabledRef.current = Boolean(replayGain);
  /** 每个 deck 的 CUE 分轨区间（整轨镜像里的起止位置） */
  const cueRangeRef = useRef<WeakMap<HTMLAudioElement, { start: number; end: number }>>(new WeakMap());
  /** 当前曲目的响度补偿（dB），没有标签时为 null（不补偿） */
  const replayGainDbRef = useRef<number | null>(null);
  const currentReplayGainLinear = useCallback(() => {
    if (!replayGainEnabledRef.current) return 1;
    const db = replayGainDbRef.current;
    return db == null ? 1 : replayGainLinear(db);
  }, []);
  /** 正在进行淡入淡出切歌（从触发到斜坡结束） */
  const fadeActiveRef = useRef(false);
  const crossfadeCfgRef = useRef<CrossfadeConfig>(crossfade || DEFAULT_CROSSFADE);
  crossfadeCfgRef.current = crossfade || DEFAULT_CROSSFADE;
  /** 自动续播到达淡化窗口时的入口（在 timeupdate 里调用） */
  const maybeAutoCrossfadeRef = useRef<(el: HTMLAudioElement) => void>(() => undefined);
  /** 活跃 deck 自然播完的兜底处理（在 ended 里调用） */
  const onEndedRef = useRef<(el: HTMLAudioElement) => void>(() => undefined);
  const urlCacheRef = useRef<Map<string, { url: string; ts: number }>>(new Map());
  const reqIdRef = useRef(0);
  const directUrlRef = useRef('');
  // 本地测试音频的强制地址表：songId → url（跳过登录取流；仅调试 / 自动化使用）
  const forcedUrlRef = useRef<Map<string, string>>(new Map());
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const rateRef = useRef(playbackRate);
  rateRef.current = playbackRate;
  const sleepRef = useRef<SleepTimerState>(sleepTimer);
  sleepRef.current = sleepTimer;
  const eqRef = useRef<EqualizerState>(equalizer);
  eqRef.current = equalizer;
  const toneRef = useRef<ToneSettings>(tone);
  toneRef.current = tone;
  const toneNodesRef = useRef<ToneNodes | null>(null);
  const toneIrRef = useRef<{ key: string; buffer: AudioBuffer } | null>(null);
  const eqCtxRef = useRef<AudioContext | null>(null);
  const eqFiltersRef = useRef<BiquadFilterNode[]>([]);
  const eqProxyModeRef = useRef(false);
  const vocalRef = useRef(vocalBalance);
  vocalRef.current = vocalBalance;
  const vocalNodesRef = useRef<{
    gLL: GainNode;
    gRL: GainNode;
    gLR: GainNode;
    gRR: GainNode;
  } | null>(null);
  const mediaGainRef = useRef<GainNode | null>(null);
  const stemVocalGainRef = useRef<GainNode | null>(null);
  const stemInstGainRef = useRef<GainNode | null>(null);
  const stemsRef = useRef<{ key: string; vocal: AudioBuffer; inst: AudioBuffer } | null>(null);
  const stemNodesRef = useRef<{ vocal: AudioBufferSourceNode; inst: AudioBufferSourceNode } | null>(null);
  const stemStartRef = useRef<{ ctxTime: number; offset: number } | null>(null);
  const stemRestartRef = useRef<{ count: number; lastOffset: number; lastReason: string; lastAt: number }>({ count: 0, lastOffset: 0, lastReason: '', lastAt: 0 });
  const vocalKeyRef = useRef('');
  const vocalJobRef = useRef<{ key: string; cacheKey: string; cancelled: boolean } | null>(null);
  const stemSyncRef = useRef<(force?: boolean) => void>(() => undefined);
  const stemStopRef = useRef<() => void>(() => undefined);
  const resetVocalForPlaybackRef = useRef<(song: Song) => void>(() => undefined);
  const applyVocalGraphRef = useRef<() => void>(() => undefined);
  const prepareVocalRef = useRef<() => Promise<void>>(async () => undefined);
  const qualityRef = useRef(quality);
  qualityRef.current = quality;
  const currentSongRef = useRef<Song | undefined>(undefined);
  currentSongRef.current = currentSong;
  const queueRef = useRef<Song[]>([]);
  queueRef.current = queue;
  const playModeRef = useRef(playMode);
  playModeRef.current = playMode;
  const proxyTriedRef = useRef(false);
  const audioRetryRef = useRef(false);
  // 解码失败（高解析 / 无损文件自身无法被 Chromium 解封装）时已经降级尝试到第几档音质
  const decodeFallbackRef = useRef<{ songId: string; tryIdx: number }>({ songId: '', tryIdx: 0 });
  const pendingPlayRef = useRef(false);
  const callbacksRef = useRef({ onNeedLogin, onError, onNotice, onQualityResolved });
  callbacksRef.current = { onNeedLogin, onError, onNotice, onQualityResolved };

  // 当前「活跃」的 <audio>（audioRef.current）负责出声并驱动进度条与播放状态；另一路是淡出中的旧 deck 或待命的备用 deck。
  // 每个 deck 的监听器会先判断自己是否仍是活跃 deck，旧 deck 在淡出期间触发的事件一律忽略。
  const isActiveDeck = (el: HTMLAudioElement) => audioRef.current === el;

  const createDeck = useCallback((): HTMLAudioElement => {
    const el = new Audio();
    el.preload = 'auto';
    el.volume = mutedRef.current ? 0 : volumeRef.current;
    el.playbackRate = rateRef.current;
    el.addEventListener('timeupdate', () => {
      if (!isActiveDeck(el)) return;
      const cue = cueRangeRef.current.get(el);
      const abs = el.currentTime || 0;
      if (cue) {
        if (cue.end !== Infinity && abs >= cue.end - 0.05) {
          // 到达这一轨的结束点：暂停并走正常的播完收尾逻辑（下一首 / 单曲循环 / 停止）
          try {
            el.pause();
          } catch (e) {
            /* ignore */
          }
          onEndedRef.current(el);
          return;
        }
        setCurrentTime(Math.max(0, abs - cue.start));
        return;
      }
      setCurrentTime(abs);
      maybeAutoCrossfadeRef.current(el);
    });
    el.addEventListener('durationchange', () => {
      if (!isActiveDeck(el)) return;
      const cue = cueRangeRef.current.get(el);
      if (cue) {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          const end = cue.end === Infinity ? el.duration : Math.min(cue.end, el.duration || cue.end);
          setDuration(Math.max(0, end - cue.start));
        }
        return;
      }
      if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
    });
    el.addEventListener('playing', () => {
      if (!isActiveDeck(el)) return;
      setIsBuffering(false);
      setIsPlaying(true);
      el.playbackRate = rateRef.current;
      // 调音 / 均衡器会接管音频输出，AudioContext 被系统挂起时必须恢复，否则只剩进度条在走、没有声音
      const ctx = eqCtxRef.current;
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => undefined);
    });
    el.addEventListener('waiting', () => {
      if (!isActiveDeck(el)) return;
      setIsBuffering(true);
    });
    el.addEventListener('pause', () => {
      if (!isActiveDeck(el)) return;
      if (!el.ended) setIsPlaying(false);
    });
    el.addEventListener('ended', () => {
      if (!isActiveDeck(el)) return;
      // 播完收尾（定时关闭 / 单曲循环 / 顺序播放到队尾 / 自动下一首）统一由 onEndedRef 处理
      onEndedRef.current(el);
    });
    // ---- AI 分轨（vocals / instrumental AudioBufferSourceNode）与 <audio> 时钟同步 ----
    el.addEventListener('play', () => {
      if (isActiveDeck(el)) stemSyncRef.current(true);
    });
    el.addEventListener('playing', () => {
      if (isActiveDeck(el)) stemSyncRef.current(true);
    });
    el.addEventListener('pause', () => {
      if (isActiveDeck(el)) stemStopRef.current();
    });
    el.addEventListener('waiting', () => {
      if (isActiveDeck(el)) stemStopRef.current();
    });
    el.addEventListener('seeking', () => {
      if (isActiveDeck(el)) stemStopRef.current();
    });
    el.addEventListener('seeked', () => {
      if (isActiveDeck(el)) stemSyncRef.current(true);
    });
    el.addEventListener('canplay', () => {
      if (isActiveDeck(el)) stemSyncRef.current(true);
    });
    el.addEventListener('canplaythrough', () => {
      if (isActiveDeck(el)) stemSyncRef.current(true);
    });
    el.addEventListener('ratechange', () => {
      if (isActiveDeck(el)) stemSyncRef.current(true);
    });
    el.addEventListener('ended', () => {
      if (isActiveDeck(el)) stemStopRef.current();
    });
    el.addEventListener('error', () => {
      if (!isActiveDeck(el)) return;
      // 沿用既有错误恢复逻辑（降档 / 代理重试 / 重新取流），这里把 el 别名成 audio
      const audio = el;
      const cur = currentSongRef.current;
      if (!cur) return;
      const src = audio.src || '';
      const mediaErr = audio.error;
      const decodeFailed =
        !!mediaErr &&
        (mediaErr.code === 4 || /DEMUXER|DECODE|FFmpeg|unsupported/i.test(mediaErr.message || ''));
      // 有些高解析 / 无损文件本身封装不合法（例如酷狗 96kHz/24bit FLAC 带损坏的封面元数据块，
      // Chromium 直接报 DEMUXER_ERROR_COULD_NOT_OPEN 打不开）。走代理没用（同一份坏字节，而且代理要
      // 整首下载完才出声，119MB 的 Hi-Res 会卡很久），这里直接降一档音质重新取流。
      if (decodeFailed && !src.startsWith('kgmedia://') && !src.startsWith('localmedia://')) {
        const order: AudioQuality[] = ['high', 'flac', '320', '128'];
        const startIdx = Math.max(0, order.indexOf(qualityRef.current)) + 1;
        const state = decodeFallbackRef.current;
        const tryIdx = state.songId === cur.id ? state.tryIdx : startIdx;
        if (tryIdx < order.length) {
          decodeFallbackRef.current = { songId: cur.id, tryIdx: tryIdx + 1 };
          const nextQ = order[tryIdx];
          const pos = audio.currentTime || 0;
          const shouldResume = !audio.paused;
          pendingPlayRef.current = true;
          (async () => {
            try {
              const res = await fetchSongUrl(cur, nextQ);
              if (currentSongRef.current?.id !== cur.id) return;
              urlCacheRef.current.set(`${cur.id}:${qualityRef.current}`, { url: res.url, ts: Date.now() });
              callbacksRef.current.onQualityResolved?.(cur, res.quality);
              directUrlRef.current = res.url;
              audio.src = mediaUrlFor(res.url);
              audio.load();
              if (pos > 0.2) {
                audio.addEventListener(
                  'loadedmetadata',
                  () => {
                    try {
                      audio.currentTime = pos;
                    } catch (e) {
                      /* ignore */
                    }
                  },
                  { once: true }
                );
              }
              if (shouldResume) audio.play().catch(() => undefined);
            } catch (err) {
              if (currentSongRef.current?.id !== cur.id) return;
              setIsPlaying(false);
              setIsBuffering(false);
              callbacksRef.current.onError(err instanceof Error ? err.message : '音频解码失败，已停止播放');
            } finally {
              pendingPlayRef.current = false;
            }
          })();
          return;
        }
      }
      if (!proxyTriedRef.current && src && !src.startsWith('kgmedia://') && !src.startsWith('localmedia://')) {
        proxyTriedRef.current = true;
        audio.src = `kgmedia://audio/?url=${encodeURIComponent(src)}`;
        audio.load();
        audio.play().catch(() => {
          setIsPlaying(false);
          setIsBuffering(false);
          callbacksRef.current.onError('音频加载失败，请检查网络或稍后重试');
        });
        return;
      }
      // 调音 / 均衡器（WebAudio 图）启用后走本地代理，播放地址过期或读取失败时自动重新取流重试一次
      if (src.startsWith('kgmedia://') && !audioRetryRef.current) {
        audioRetryRef.current = true;
        const pos = audio.currentTime || 0;
        const shouldResume = !audio.paused;
        (async () => {
          try {
            urlCacheRef.current.delete(`${cur.id}:${qualityRef.current}`);
            const res = await fetchSongUrl(cur, qualityRef.current);
            if (currentSongRef.current?.id !== cur.id) return;
            urlCacheRef.current.set(`${cur.id}:${qualityRef.current}`, { url: res.url, ts: Date.now() });
            callbacksRef.current.onQualityResolved?.(cur, res.quality);
            directUrlRef.current = res.url;
            audio.src = mediaUrlFor(res.url);
            audio.load();
            if (pos > 0.2) {
              audio.addEventListener(
                'loadedmetadata',
                () => {
                  try {
                    audio.currentTime = pos;
                  } catch (e) {
                    /* ignore */
                  }
                },
                { once: true }
              );
            }
            if (shouldResume) {
              audio.play().catch(() => {
                setIsPlaying(false);
                setIsBuffering(false);
                callbacksRef.current.onError('音频加载失败，请稍后重试');
              });
            }
          } catch (err) {
            if (currentSongRef.current?.id !== cur.id) return;
            setIsPlaying(false);
            setIsBuffering(false);
            callbacksRef.current.onError(err instanceof Error ? err.message : '音频加载失败，请稍后重试');
          }
        })();
        return;
      }
      setIsBuffering(false);
      if (pendingPlayRef.current) {
        pendingPlayRef.current = false;
        return;
      }
      setIsPlaying(false);
    });
    return el;
  }, []);

  /** 将某个 deck 接入已建立的 WebAudio 图（<audio> → 独立 GainNode → mediaGain → 均衡器…） */
  const attachDeckToGraph = useCallback((ctx: AudioContext, mediaGain: GainNode, el: HTMLAudioElement) => {
    if (deckGainsRef.current.has(el)) return;
    try {
      const source = ctx.createMediaElementSource(el);
      const g = ctx.createGain();
      g.gain.value = 1;
      const rg = ctx.createGain();
      rg.gain.value = currentReplayGainLinear();
      source.connect(g);
      g.connect(rg);
      rg.connect(mediaGain);
      deckGainsRef.current.set(el, g);
      deckSourcesRef.current.set(el, source);
      replayGainNodesRef.current.set(el, rg);
    } catch (e) {
      /* ignore */
    }
  }, [currentReplayGainLinear]);

  /** 把当前曲目的响度补偿写入所有已接入音频图的 deck */
  const applyReplayGain = useCallback((db: number | null | undefined) => {
    replayGainDbRef.current = typeof db === 'number' && Number.isFinite(db) && db !== 0 ? db : null;
    const target = currentReplayGainLinear();
    for (const el of [audioRef.current, spareAudioRef.current]) {
      if (!el) continue;
      const node = replayGainNodesRef.current.get(el);
      if (!node) continue;
      try {
        node.gain.setValueAtTime(target, node.context.currentTime);
      } catch (e) {
        /* ignore */
      }
    }
  }, [currentReplayGainLinear]);

  // 切换「响度均衡」开关：立即把已建立音频图的 deck 增益更新到新值
  useEffect(() => {
    const target = currentReplayGainLinear();
    for (const el of [audioRef.current, spareAudioRef.current]) {
      if (!el) continue;
      const node = replayGainNodesRef.current.get(el);
      if (!node) continue;
      try {
        node.gain.setValueAtTime(target, node.context.currentTime);
      } catch (e) {
        /* ignore */
      }
    }
  }, [replayGain, currentReplayGainLinear]);

  // 活跃 deck：惰性创建，audioRef.current 始终指向它
  const getAudio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const el = createDeck();
    audioRef.current = el;
    return el;
  }, [createDeck]);

  // 备用 deck：首次交叉淡化时创建，之后常驻复用
  const getSpareAudio = useCallback(() => {
    if (spareAudioRef.current) return spareAudioRef.current;
    const el = createDeck();
    spareAudioRef.current = el;
    // 交叉淡化时 WebAudio 图可能早已建立（用户开着均衡器 / 调音）：把备用 deck 也接到 mediaGain，先静音
    const ctx = eqCtxRef.current;
    const mediaGain = mediaGainRef.current;
    if (ctx && mediaGain) {
      attachDeckToGraph(ctx, mediaGain, el);
      const g = deckGainsRef.current.get(el);
      if (g) {
        try {
          g.gain.value = 0;
        } catch (e) {
          /* ignore */
        }
      }
    }
    return el;
  }, [attachDeckToGraph, createDeck]);

  /** 读取某一路的淡化目标（直连通路 gain 为 null） */
  const deckTarget = useCallback((el: HTMLAudioElement): FadeTarget => ({ el, gain: deckGainsRef.current.get(el) || null }), []);

  /** 把 deck 的淡化系数 / 音量直接落到确定状态（不带动画） */
  const settleDeck = useCallback((el: HTMLAudioElement, audible: boolean) => {
    const scale = mutedRef.current ? 0 : volumeRef.current;
    const g = deckGainsRef.current.get(el);
    if (g) {
      try {
        const now = g.context.currentTime;
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(audible ? 1 : 0, now);
      } catch (e) {
        /* ignore */
      }
      el.volume = scale;
    } else {
      el.volume = audible ? scale : 0;
    }
  }, []);

  /** 停止并清空一个 deck（元素保留以便下次复用） */
  const stopDeck = useCallback((el: HTMLAudioElement | null) => {
    if (!el) return;
    try {
      el.pause();
    } catch (e) {
      /* ignore */
    }
    try {
      el.removeAttribute('src');
      el.load();
    } catch (e) {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelCrossfade();
      for (const el of [audioRef.current, spareAudioRef.current]) {
        if (!el) continue;
        try {
          el.pause();
        } catch (e) {
          /* ignore */
        }
        el.src = '';
      }
    };
  }, []);

  useEffect(() => {
    const active = audioRef.current;
    const master = muted ? 0 : volume;
    if (active) {
      // 均衡器 / 调音通路：淡化走 GainNode，主音量可直接写；直连通路淡化期间由淡化引擎接管 volume
      if (deckGainsRef.current.has(active) || !fadeActiveRef.current) active.volume = master;
    }
    const spare = spareAudioRef.current;
    if (spare && !fadeActiveRef.current) spare.volume = master;
  }, [volume, muted]);

  const resolveUrl = useCallback(async (song: Song, q: AudioQuality) => {
    const key = `${song.id}:${q}`;
    const cached = urlCacheRef.current.get(key);
    if (cached && Date.now() - cached.ts < URL_TTL) return cached.url;
    const res = await fetchSongUrl(song, q);
    urlCacheRef.current.set(key, { url: res.url, ts: Date.now() });
    callbacksRef.current.onQualityResolved?.(song, res.quality);
    return res.url;
  }, []);

  const startPlayback = useCallback(
    async (song: Song, resumeTime = 0, fadeOpt?: { durationMs: number }) => {
      const myReq = ++reqIdRef.current;
      const cfg = crossfadeCfgRef.current;
      const prevAudio = audioRef.current;
      const prevSong = currentSongRef.current;
      const vocalActive = Math.abs(vocalRef.current - 0.5) > 0.001 || Boolean(stemsRef.current);
      // 只有「旧歌正在出声、且不是同一首歌、没开人声分离」时才做双 deck 交叉淡化
      const canFade =
        Boolean(fadeOpt) &&
        cfg.enabled &&
        !vocalActive &&
        prevAudio !== null &&
        prevAudio.readyState >= 2 &&
        !prevAudio.paused &&
        !prevAudio.ended &&
        (!prevSong || prevSong.id !== song.id);

      let audio: HTMLAudioElement;
      let fadingOut: HTMLAudioElement | null = null;
      if (canFade && fadeOpt && prevAudio) {
        // 上一轮淡化可能还没跑完（连续切歌 / 手动打断）：先取消，并让正在响的 deck 回到满音量再当淡出方
        cancelCrossfade();
        settleDeck(prevAudio, true);
        const spare = getSpareAudio();
        try {
          spare.pause();
        } catch (e) {
          /* ignore */
        }
        audio = spare;
        spareAudioRef.current = prevAudio;
        audioRef.current = audio;
        fadingOut = prevAudio;
        fadeActiveRef.current = true;
        // 新 deck 先静音（直连通路 volume = 0；均衡器通路 gain = 0），等真正出声后再开始淡入
        settleDeck(audio, false);
      } else {
        audio = getAudio();
        // 直接切换：取消进行中的淡化，立刻停掉其余 deck，并把活跃 deck 恢复到主音量
        cancelCrossfade();
        fadeActiveRef.current = false;
        for (const other of [spareAudioRef.current, prevAudio]) {
          if (other && other !== audio) stopDeck(other);
        }
        settleDeck(audio, true);
      }
      proxyTriedRef.current = false;
      audioRetryRef.current = false;
      decodeFallbackRef.current = { songId: '', tryIdx: 0 };
      pendingPlayRef.current = true;
      const cueRange = cueRangeOfSong(song);
      if (cueRange) cueRangeRef.current.set(audio, cueRange);
      else cueRangeRef.current.delete(audio);
      applyReplayGain(typeof song.replayGainDb === 'number' ? song.replayGainDb : null);
      resetVocalForPlaybackRef.current(song);
      setIsLoading(true);
      setCurrentTime(resumeTime);

      // 本次加载被放弃（被更新的请求取代 / 播放失败）：若新 deck 还挂在 audioRef 上，恢复旧 deck 继续出声
      const releaseAbandoned = () => {
        if (audioRef.current !== audio) return;
        try {
          audio.pause();
        } catch (e) {
          /* ignore */
        }
        if (fadingOut) {
          const oldEl = fadingOut;
          audioRef.current = oldEl;
          spareAudioRef.current = audio;
          fadeActiveRef.current = false;
          settleDeck(oldEl, true);
        }
      };

      try {
        const incomingTestUrl = isLocalTestUrl(String((song as any).__testUrl || '')) ? String((song as any).__testUrl) : '';
        const forced = forcedUrlRef.current.get(song.id) || incomingTestUrl || '';
        const url = forced || (await resolveUrl(song, qualityRef.current));
        if (reqIdRef.current !== myReq) {
          releaseAbandoned();
          return;
        }
        directUrlRef.current = url;
        audio.playbackRate = rateRef.current;
        if (directSrc(url)) {
          audio.crossOrigin = 'anonymous';
          audio.src = url;
        } else if (eqProxyModeRef.current) {
          audio.crossOrigin = 'anonymous';
          audio.src = proxyAudioUrl(url);
        } else {
          audio.src = url;
        }
        audio.load();
        if (cueRange || resumeTime > 0.2) {
          const base = cueRange ? cueRange.start : 0;
          const target = cueRange && resumeTime <= 0.2 ? cueRange.start : base + resumeTime;
          const applySeek = () => {
            try {
              const upper = cueRange && cueRange.end !== Infinity ? cueRange.end - 0.05 : Infinity;
              audio.currentTime = Math.max(0, Math.min(target, upper));
            } catch (e) {
              /* ignore */
            }
            audio.removeEventListener('loadedmetadata', applySeek);
          };
          if (audio.readyState >= 1) applySeek();
          else audio.addEventListener('loadedmetadata', applySeek);
        }
        let playFailed = false;
        try {
          await audio.play();
        } catch (playErr) {
          if (reqIdRef.current !== myReq) {
            releaseAbandoned();
            return;
          }
          // autoplay / decode issue
          playFailed = true;
          setIsPlaying(false);
        }
        if (reqIdRef.current !== myReq) {
          releaseAbandoned();
          return;
        }
        if (playFailed) {
          setIsLoading(false);
          if (fadingOut) releaseAbandoned();
          return;
        }
        if (eqCtxRef.current && eqCtxRef.current.state === 'suspended') {
          eqCtxRef.current.resume().catch(() => undefined);
        }
        // 新歌已经真正出声：加载态到此结束（接下来的淡化属于正常播放，不再显示加载中）
        if (reqIdRef.current === myReq) setIsLoading(false);

        // 两路都已出声：旧歌淡出 + 新歌淡入
        if (fadingOut && fadeOpt) {
          const oldEl = fadingOut;
          const scale = mutedRef.current ? 0 : volumeRef.current;
          const oldDur = Number.isFinite(oldEl.duration) ? oldEl.duration : 0;
          const remainMs = oldDur > 0 ? Math.max(0, (oldDur - (oldEl.currentTime || 0)) * 1000) : fadeOpt.durationMs;
          // 旧歌剩余不足一个完整淡化窗口（加载慢 / 触发晚）时压缩时长，尽量在旧歌结束前完成
          const durMs = Math.max(650, Math.min(fadeOpt.durationMs, Math.max(650, remainMs)));
          const done = await startCrossfade({
            from: deckTarget(oldEl),
            to: deckTarget(audio),
            durationMs: durMs,
            scale,
            onFromDone: () => {
              stopDeck(oldEl);
              settleDeck(oldEl, false);
            },
          });
          if (audioRef.current === audio) {
            // 无论正常结束还是被中断，新歌都要以满音量继续；被中断时把旧歌停掉避免双声重叠
            if (!done) stopDeck(oldEl);
            settleDeck(audio, true);
          }
        }
      } catch (err) {
        if (reqIdRef.current !== myReq) {
          releaseAbandoned();
          return;
        }
        setIsLoading(false);
        setIsPlaying(false);
        setIsBuffering(false);
        // 新歌取流出错：旧歌还在放的话就让它继续，界面回退到旧歌
        if (fadingOut && audioRef.current === audio) {
          const oldEl = fadingOut;
          audioRef.current = oldEl;
          spareAudioRef.current = audio;
          fadeActiveRef.current = false;
          stopDeck(audio);
          settleDeck(oldEl, true);
          if (prevSong) {
            setCurrentSong(prevSong);
            setDuration(prevSong.duration || oldEl.duration || 0);
            setCurrentTime(oldEl.currentTime || 0);
            setIsPlaying(!oldEl.paused);
          }
        }
        if (err instanceof NeedLoginError) {
          callbacksRef.current.onNeedLogin(err.message, song);
        } else {
          callbacksRef.current.onError(err instanceof Error ? err.message : '播放失败');
        }
      } finally {
        pendingPlayRef.current = false;
        if (reqIdRef.current === myReq) fadeActiveRef.current = false;
      }
    },
    [deckTarget, getAudio, getSpareAudio, resolveUrl, settleDeck, stopDeck]
  );

  const playSong = useCallback(
    (song: Song, list?: Song[]) => {
      if (list && list.length) setQueue(list);
      const cur = currentSongRef.current;
      if (cur && cur.id === song.id) {
        const audio = getAudio();
        if (audio.src) {
          if (audio.paused) audio.play().catch(() => undefined);
          else audio.pause();
        } else {
          setIsPlaying(true);
          startPlayback(song, 0);
        }
        return;
      }
      setCurrentSong(song);
      setDuration(song.duration || 0);
      setCurrentTime(0);
      setIsPlaying(true);
      startPlayback(song, 0);
    },
    [getAudio, startPlayback]
  );

  const playQueue = useCallback(
    (songs: Song[], startIndex = 0, shuffleStart = false) => {
      if (!songs.length) return;
      let list = [...songs];
      let target: Song;
      if (shuffleStart) {
        list = [...list].sort(() => Math.random() - 0.5);
        target = list[0];
      } else {
        target = list[Math.min(Math.max(startIndex, 0), list.length - 1)];
      }
      setQueue(list);
      setCurrentSong(target);
      setDuration(target.duration || 0);
      setCurrentTime(0);
      setIsPlaying(true);
      startPlayback(target, 0);
    },
    [startPlayback]
  );

  /** 按播放模式取「偏移 offset 首」的歌曲；auto=true 表示自动续播（单曲循环返回当前歌、不淡化） */
  const pickSongByOffset = useCallback((offset: number, auto = false): Song | null => {
    const list = queueRef.current;
    const cur = currentSongRef.current;
    const mode = playModeRef.current;
    if (!list.length) return null;
    if (mode === 'shuffle' && list.length > 1) {
      const others = list.filter((s) => !cur || s.id !== cur.id);
      return others[Math.floor(Math.random() * others.length)] || null;
    }
    let idx = cur ? list.findIndex((s) => s.id === cur.id) : -1;
    if (idx < 0) idx = 0;
    if (auto && mode === 'one') return list[idx] ?? null;
    let nextIdx: number;
    if (mode === 'sequential') {
      // 顺序播放不跨首尾：到队尾 / 队首就停住
      nextIdx = idx + offset;
      if (nextIdx < 0 || nextIdx >= list.length) return null;
    } else {
      nextIdx = (idx + offset + list.length) % list.length;
    }
    return list[nextIdx] ?? null;
  }, []);

  /** 切到指定歌曲（fadeMs > 0 时与当前正在播放的歌曲做交叉淡化） */
  const advanceTo = useCallback(
    (nextSong: Song, fadeMs: number) => {
      setCurrentSong(nextSong);
      setDuration(nextSong.duration || 0);
      setCurrentTime(0);
      setIsPlaying(true);
      startPlayback(nextSong, 0, fadeMs > 0 ? { durationMs: fadeMs } : undefined);
    },
    [startPlayback]
  );

  /** 切歌（上一首 / 下一首）：手动切歌直接硬切，只有自动续播才会交叉淡化（由 maybeAutoCrossfade 调 advanceTo） */
  const playByOffset = useCallback(
    (offset: number) => {
      const nextSong = pickSongByOffset(offset);
      if (!nextSong) return;
      advanceTo(nextSong, 0);
    },
    [advanceTo, pickSongByOffset]
  );

  // 单曲循环只作用于「播完自动重播」；手动点下一首/上一首仍然正常切歌
  const next = useCallback(() => {
    playByOffset(1);
  }, [playByOffset]);

  const prev = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 4) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    playByOffset(-1);
  }, [playByOffset]);

  // ---- 淡入淡出（crossfade）触发时机 ----
  /**
   * 自动续播：在歌曲剩余时长进入淡化窗口时，立即开始加载下一首并交叉淡化。
   * 由活跃 deck 的 timeupdate（约 4 次/秒）驱动，fadeActiveRef 防止重复触发。
   */
  const maybeAutoCrossfade = useCallback(
    (el: HTMLAudioElement) => {
      if (audioRef.current !== el) return;
      if (cueRangeRef.current.has(el)) return;
      if (fadeActiveRef.current) return;
      const cfg = crossfadeCfgRef.current;
      if (!cfg.enabled) return;
      if (sleepRef.current.mode === 'end') return;
      if (playModeRef.current === 'one') return;
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      if (!(dur > 0)) return;
      const fadeSec = Math.min(12, Math.max(1, Number(cfg.duration) || 6));
      // 比淡化时长还短的歌不提前切，交给 ended 兜底
      if (fadeSec >= dur - 0.5) return;
      const remain = dur - (el.currentTime || 0);
      if (remain > fadeSec || remain < 0.25) return;
      if (el.readyState < 2) return;
      // AI 人声分离 / 分轨走独立的 BufferSource 通路，元素音量压不住分轨，故不淡化
      if (Math.abs(vocalRef.current - 0.5) > 0.001 || stemsRef.current) return;
      const cur = currentSongRef.current;
      const nextSong = pickSongByOffset(1, true);
      if (!cur || !nextSong || nextSong.id === cur.id) return;
      fadeActiveRef.current = true;
      advanceTo(nextSong, fadeSec * 1000);
    },
    [advanceTo, pickSongByOffset]
  );
  maybeAutoCrossfadeRef.current = maybeAutoCrossfade;

  /** 活跃 deck 自然播完（未提前触发淡化 / 淡化关闭 / 单曲循环等）的兜底处理 */
  onEndedRef.current = (el: HTMLAudioElement) => {
    // 一起听听众：播完只停住等待房主下发下一首，不本地自动切歌
    if (isFollowingRef.current?.()) {
      setIsPlaying(false);
      return;
    }
    // sleep timer: stop after current song
    if (sleepRef.current.mode === 'end') {
      setIsPlaying(false);
      setSleepTimerState({ mode: 'off' });
      callbacksRef.current.onNotice?.('定时关闭：已播放完当前歌曲并暂停');
      return;
    }
    const mode = playModeRef.current;
    if (mode === 'one') {
      const cue = cueRangeRef.current.get(el);
      el.currentTime = cue ? cue.start : 0;
      el.play().catch(() => undefined);
      return;
    }
    const list = queueRef.current;
    if (!list.length) return;
    const cur = currentSongRef.current;
    const idx = cur ? list.findIndex((s) => s.id === cur.id) : -1;
    // 顺序播放（不循环）：播完最后一首即停
    if (mode === 'sequential' && idx >= list.length - 1) {
      setIsPlaying(false);
      setCurrentTime(0);
      return;
    }
    playByOffset(1);
  };

  // 显式播放 / 暂停：供 Windows 系统媒体控件（SMTC）的播放与暂停按钮调用
  const play = useCallback(() => {
    const cur = currentSongRef.current;
    if (!cur) return;
    const audio = getAudio();
    if (!audio.src) {
      setIsPlaying(true);
      startPlayback(cur, 0);
      return;
    }
    if (audio.paused) audio.play().catch(() => undefined);
  }, [getAudio, startPlayback]);

  const pause = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) audio.pause();
  }, []);

  const togglePlay = useCallback(() => {
    const cur = currentSongRef.current;
    const audio = getAudio();
    if (!cur) {
      const list = queueRef.current;
      if (list.length) playQueue(list, 0);
      return;
    }
    if (!audio.src) {
      setIsPlaying(true);
      startPlayback(cur, 0);
      return;
    }
    if (audio.paused) {
      audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, [getAudio, playQueue, startPlayback]);

  const seek = useCallback(
    (time: number) => {
      const audio = audioRef.current;
      const cur = currentSongRef.current;
      const max = duration || cur?.duration || 0;
      const t = Math.min(Math.max(time, 0), max || time);
      setCurrentTime(t);
      const ctx = eqCtxRef.current;
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => undefined);
      if (audio && audio.src) {
        try {
          const cue = cueRangeRef.current.get(audio);
          const abs = cue ? Math.min(cue.end !== Infinity ? cue.end - 0.05 : Infinity, cue.start + t) : t;
          audio.currentTime = Math.max(0, abs);
        } catch (e) {
          /* ignore */
        }
      }
    },
    [duration]
  );

  const changeVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    setVolumeState(clamped);
    setLastVolume(clamped);
    if (clamped > 0) setMuted(false);
  }, []);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);
  // 列表循环 → 随机播放 → 单曲循环 → 顺序播放（不循环）→ 列表循环
  const cyclePlayMode = useCallback(() => {
    setPlayMode((m) => PLAY_MODE_ORDER[(PLAY_MODE_ORDER.indexOf(m) + 1) % PLAY_MODE_ORDER.length]);
  }, []);

  // ---------- playback rate ----------
  const changePlaybackRate = useCallback((rate: number) => {
    const next = Math.min(2, Math.max(0.5, rate));
    rateRef.current = next;
    setPlaybackRateState(next);
    persistPlaybackRate(next);
    if (audioRef.current) {
      try {
        audioRef.current.playbackRate = next;
      } catch (e) {
        /* ignore */
      }
    }
  }, []);

  // ---------- sleep timer ----------
  const setSleepTimer = useCallback((input: number | 'end' | null) => {
    if (input === null || input === 0) {
      setSleepTimerState({ mode: 'off' });
      return;
    }
    if (input === 'end') {
      setSleepTimerState({ mode: 'end' });
      return;
    }
    setSleepTimerState({ mode: 'minutes', endsAt: Date.now() + input * 60 * 1000, minutes: input });
  }, []);

  useEffect(() => {
    if (sleepTimer.mode !== 'minutes' || !sleepTimer.endsAt) return;
    const tick = () => {
      if (Date.now() < (sleepTimer.endsAt || 0)) return;
      const audio = audioRef.current;
      if (audio) audio.pause();
      setIsPlaying(false);
      setSleepTimerState({ mode: 'off' });
      callbacksRef.current.onNotice?.('定时关闭：已暂停播放');
    };
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimer]);

  // ---------- equalizer (Web Audio) ----------
  const ensureEqGraph = useCallback(() => {
    if (eqCtxRef.current) return true;
    const audio = getAudio();
    try {
      const Ctx: typeof AudioContext | undefined =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return false;
      const ctx = new Ctx();
      const filters = EQ_FREQUENCIES.map((freq, i) => {
        const f = ctx.createBiquadFilter();
        f.type = i === 0 ? 'lowshelf' : i === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 0.9;
        f.gain.value = eqRef.current.gains[i] || 0;
        return f;
      });
      // 主通路：<audio> → mediaGain → 均衡器 → M/S 矩阵 → 输出
      // AI 分轨通路：vocal / instrumental AudioBufferSource → stemVocalGain / stemInstGain → 均衡器 …
      const mediaGain = ctx.createGain();
      const stemVocalGain = ctx.createGain();
      const stemInstGain = ctx.createGain();
      mediaGain.gain.value = 1;
      stemVocalGain.gain.value = 0;
      stemInstGain.gain.value = 0;
      mediaGain.connect(filters[0]);
      stemVocalGain.connect(filters[0]);
      stemInstGain.connect(filters[0]);
      for (let i = 0; i < filters.length - 1; i++) filters[i].connect(filters[i + 1]);

      // 兜底：中置声道 M/S 处理（AI 分轨未就绪时使用）
      //   t=0.5 → gDiag=1, gCross=0     原曲
      //   t=0   → gDiag=0.5, gCross=-0.5 伴奏（抵消中置人声）
      //   t=1   → gDiag=0.5, gCross=0.5  人声（中置声道）
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const gLL = ctx.createGain();
      const gRL = ctx.createGain();
      const gLR = ctx.createGain();
      const gRR = ctx.createGain();
      gLL.gain.value = 1;
      gRR.gain.value = 1;
      gRL.gain.value = 0;
      gLR.gain.value = 0;
      filters[filters.length - 1].connect(splitter);
      splitter.connect(gLL, 0, 0);
      splitter.connect(gLR, 0, 0);
      splitter.connect(gRL, 1, 0);
      splitter.connect(gRR, 1, 0);
      gLL.connect(merger, 0, 0);
      gRL.connect(merger, 0, 0);
      gLR.connect(merger, 0, 1);
      gRR.connect(merger, 0, 1);
      // 调音链接在 M/S 矩阵之后：音色（低音 / 清晰度 / 空气感）→ 声场宽度 + 环绕 → 混响 → 声道平衡 → 压缩 → 输出
      const toneChain = createToneChain(ctx, merger);
      applyToneToChain(ctx, toneChain, toneRef.current, toneIrRef);
      toneNodesRef.current = toneChain;
      vocalNodesRef.current = { gLL, gRL, gLR, gRR };
      mediaGainRef.current = mediaGain;
      stemVocalGainRef.current = stemVocalGain;
      stemInstGainRef.current = stemInstGain;

      eqCtxRef.current = ctx;
      eqFiltersRef.current = filters;
      // 活跃 deck + 备用 deck（若已创建）都接入同一个 mediaGain，交叉淡化时两路共用均衡器 / 调音链
      attachDeckToGraph(ctx, mediaGain, audio);
      if (spareAudioRef.current && spareAudioRef.current !== audio) {
        attachDeckToGraph(ctx, mediaGain, spareAudioRef.current);
      }
      return true;
    } catch (e) {
      return false;
    }
  }, [attachDeckToGraph, getAudio]);

  // Once the WebAudio graph is attached, media must be CORS-enabled → load via kgmedia proxy.
  const switchToProxySource = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || eqProxyModeRef.current) return;
    eqProxyModeRef.current = true;
    audio.crossOrigin = 'anonymous';
    const direct = directUrlRef.current;
    if (!direct) return;
    const wasPlaying = !audio.paused;
    const pos = audio.currentTime || 0;
    try {
      audio.pause();
      audio.src = mediaUrlFor(direct);
      audio.load();
      const apply = () => {
        try {
          audio.currentTime = pos;
        } catch (e) {
          /* ignore */
        }
        if (wasPlaying) audio.play().catch(() => undefined);
      };
      audio.addEventListener('loadedmetadata', apply, { once: true });
    } catch (e) {
      /* ignore */
    }
  }, []);

  const changeEqualizer = useCallback(
    (next: EqualizerState) => {
      const gains = next.gains.map((g) => Math.min(12, Math.max(-12, Number(g) || 0)));
      const enabled = Boolean(next.enabled);
      const state: EqualizerState = { enabled, preset: next.preset || 'custom', gains };
      eqRef.current = state;
      setEqualizerState(state);
      persistEqualizer(state);
      if (enabled) {
        if (!ensureEqGraph()) {
          callbacksRef.current.onNotice?.('当前环境不支持均衡器');
          return;
        }
        const ctx = eqCtxRef.current;
        if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => undefined);
        eqFiltersRef.current.forEach((f, i) => {
          f.gain.value = gains[i];
        });
        if (!eqProxyModeRef.current) switchToProxySource();
      } else {
        eqFiltersRef.current.forEach((f) => {
          f.gain.value = 0;
        });
      }
    },
    [ensureEqGraph, switchToProxySource]
  );

  // ---------- 调音（音量平衡 / 声场 / 混响 / 专业调音 / 蝰蛇音效） ----------
  const applyToneGraph = useCallback(() => {
    const ctx = eqCtxRef.current;
    const nodes = toneNodesRef.current;
    if (!ctx || !nodes) return;
    applyToneToChain(ctx, nodes, toneRef.current, toneIrRef);
  }, []);

  const changeTone = useCallback(
    (patch: Partial<ToneSettings>) => {
      const next = normalizeTone({ ...toneRef.current, ...patch });
      toneRef.current = next;
      setToneState(next);
      persistTone(next);
      if (!ensureEqGraph()) {
        callbacksRef.current.onNotice?.('当前环境不支持调音处理');
        return;
      }
      const ctx = eqCtxRef.current;
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => undefined);
      if (!eqProxyModeRef.current) switchToProxySource();
      applyToneGraph();
    },
    [applyToneGraph, ensureEqGraph, switchToProxySource]
  );

  // ---------- AI 人声 / 伴奏分轨（MDX-Net） ----------
  const smoothParam = (param: AudioParam, value: number, ctx: AudioContext) => {
    try {
      const now = ctx.currentTime;
      param.cancelScheduledValues(now);
      param.setTargetAtTime(value, now, 0.018);
    } catch (e) {
      param.value = value;
    }
  };

  /** 把当前平衡值与「主通路 / 分轨通路」增益同步到音频图 */
  const applyVocalGraph = useCallback(() => {
    const ctx = eqCtxRef.current;
    const nodes = vocalNodesRef.current;
    if (!ctx || !nodes) return;
    const t = Math.min(1, Math.max(0, vocalRef.current));
    const stemsOn = Boolean(stemsRef.current && stemsRef.current.key === vocalKeyRef.current);
    if (stemsOn) {
      smoothParam(nodes.gLL.gain, 1, ctx);
      smoothParam(nodes.gRR.gain, 1, ctx);
      smoothParam(nodes.gRL.gain, 0, ctx);
      smoothParam(nodes.gLR.gain, 0, ctx);
      if (mediaGainRef.current) smoothParam(mediaGainRef.current.gain, 0, ctx);
      const vol = mutedRef.current ? 0 : volumeRef.current;
      // 线性交叉淡化：t=0 纯伴奏 / t=0.5 原曲（vocal + inst = mix）/ t=1 纯人声
      const v = t <= 0.5 ? t * 2 : 1;
      const i = t <= 0.5 ? 1 : (1 - t) * 2;
      if (stemVocalGainRef.current) smoothParam(stemVocalGainRef.current.gain, v * vol, ctx);
      if (stemInstGainRef.current) smoothParam(stemInstGainRef.current.gain, i * vol, ctx);
    } else {
      if (mediaGainRef.current) smoothParam(mediaGainRef.current.gain, 1, ctx);
      const gDiag = t <= 0.5 ? 0.5 + t : 1.5 - t;
      const gCross = t - 0.5;
      smoothParam(nodes.gLL.gain, gDiag, ctx);
      smoothParam(nodes.gRR.gain, gDiag, ctx);
      smoothParam(nodes.gRL.gain, gCross, ctx);
      smoothParam(nodes.gLR.gain, gCross, ctx);
      if (stemVocalGainRef.current) smoothParam(stemVocalGainRef.current.gain, 0, ctx);
      if (stemInstGainRef.current) smoothParam(stemInstGainRef.current.gain, 0, ctx);
    }
  }, []);

  const stopStemSources = useCallback(() => {
    const n = stemNodesRef.current;
    if (n) {
      stemNodesRef.current = null;
      try {
        n.vocal.stop();
      } catch (e) {
        /* ignore */
      }
      try {
        n.inst.stop();
      } catch (e) {
        /* ignore */
      }
    }
    stemStartRef.current = null;
  }, []);

  /** 以 <audio> 为时钟对齐分轨 BufferSource：force=true 时即使漂移很小也重启 */
  const syncStems = useCallback(
    (force = false) => {
      const audio = audioRef.current;
      const ctx = eqCtxRef.current;
      const stems = stemsRef.current;
      const stemsOn = Boolean(stems && stems.key === vocalKeyRef.current);
      if (!audio || !ctx || !stems || !stemsOn) {
        if (stemNodesRef.current) stopStemSources();
        return;
      }
      // 音频元素暂停 / 播放结束 / 正在跳转 / 还在缓冲（readyState < HAVE_FUTURE_DATA）时不能维持分轨播放。
      // 以前只判断 paused/ended：缓冲或卡顿时 audio.paused 仍为 false，1.2s 定时同步会不断把分轨
      // 从卡住的同一位置重新 start，听感就是同一小段被反复重播（「卡了」）。这里直接停掉分轨，
      // 等 canplay / playing 事件再把分轨对齐到新的播放位置。
      if (audio.paused || audio.ended || audio.seeking || audio.readyState < 3) {
        if (stemNodesRef.current) stopStemSources();
        return;
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
      const pos = audio.currentTime || 0;
      const rate = audio.playbackRate || 1;
      const start = stemStartRef.current;
      // seeking / seeked / canplay / canplaythrough 会连续触发多次强制对齐；同一位置短时间内只重启一次，
      // 否则每次跳转都会连续重建 4 次分轨音源，容易出现「同一小段反复播放」的听感。
      const last = stemRestartRef.current;
      if (
        force &&
        stemNodesRef.current &&
        start &&
        Date.now() - last.lastAt < 300 &&
        Math.abs(pos - last.lastOffset) < 0.35
      ) {
        return;
      }
      if (stemNodesRef.current && start) {
        const est = start.offset + (ctx.currentTime - start.ctxTime) * rate;
        if (!force && Math.abs(est - pos) < 0.09) {
          // 只同步播放速率，不重启，避免听感抖动
          const n = stemNodesRef.current;
          try {
            n.vocal.playbackRate.setValueAtTime(rate, ctx.currentTime);
            n.inst.playbackRate.setValueAtTime(rate, ctx.currentTime);
          } catch (e) {
            /* ignore */
          }
          return;
        }
        stopStemSources();
      }
      if (pos >= stems.vocal.duration - 0.03) return;
      if (!stemVocalGainRef.current || !stemInstGainRef.current) return;
      const v = ctx.createBufferSource();
      const i = ctx.createBufferSource();
      v.buffer = stems.vocal;
      i.buffer = stems.inst;
      v.playbackRate.value = rate;
      i.playbackRate.value = rate;
      v.connect(stemVocalGainRef.current);
      i.connect(stemInstGainRef.current);
      const when = ctx.currentTime + 0.012;
      try {
        v.start(when, pos);
        i.start(when, pos);
      } catch (e) {
        return;
      }
      stemNodesRef.current = { vocal: v, inst: i };
      stemStartRef.current = { ctxTime: when, offset: pos };
      stemRestartRef.current = { count: stemRestartRef.current.count + 1, lastOffset: pos, lastReason: force ? 'force' : 'drift', lastAt: Date.now() };
    },
    [stopStemSources]
  );

  stemSyncRef.current = syncStems;
  stemStopRef.current = stopStemSources;
  applyVocalGraphRef.current = applyVocalGraph;

  /** 切歌 / 换音质时重置分轨状态（同一首歌同一音质重播则保留已有分轨） */
  const resetVocalForPlayback = useCallback(
    (song: Song) => {
      const key = vocalKeyOf(song, qualityRef.current);
      if (vocalKeyRef.current === key) return;
      vocalKeyRef.current = key;
      if (vocalJobRef.current) {
        vocalJobRef.current.cancelled = true;
        cancelVocalJob(vocalJobRef.current.cacheKey);
        vocalJobRef.current = null;
      }
      stopStemSources();
      if (stemsRef.current && stemsRef.current.key !== key) stemsRef.current = null;
      applyVocalGraph();
      if (vocalAiRef.current.songKey !== key) {
        setVocalAi({ status: 'idle', progress: 0, stage: 'idle', songKey: key });
      }
      if (Math.abs(vocalRef.current - 0.5) > 0.001) {
        window.setTimeout(() => {
          if (vocalKeyRef.current === key) void prepareVocalRef.current?.();
        }, 350);
      }
    },
    [applyVocalGraph, stopStemSources]
  );
  resetVocalForPlaybackRef.current = resetVocalForPlayback;

  /**
   * 为当前歌曲准备 AI 分轨：解码音频 → 查询磁盘缓存 → 主进程/Worker 运行 MDX-Net。
   * 完成后无缝切换为分轨播放（原曲元素静音但继续作为时钟）。
   */
  const prepareVocal = useCallback(async () => {
    const song = currentSongRef.current;
    if (!song) {
      callbacksRef.current.onNotice?.('先播放一首歌，再使用 AI 人声分离');
      return;
    }
    const key = vocalKeyOf(song, qualityRef.current);
    vocalKeyRef.current = key;
    if (stemsRef.current && stemsRef.current.key === key) {
      if (!ensureEqGraph()) return;
      applyVocalGraph();
      syncStems(true);
      setVocalAi({ status: 'ready', progress: 1, stage: 'done', songKey: key });
      return;
    }
    if (vocalJobRef.current && vocalJobRef.current.key === key && !vocalJobRef.current.cancelled) return;
    if (vocalJobRef.current) {
      vocalJobRef.current.cancelled = true;
      cancelVocalJob(vocalJobRef.current.cacheKey);
      vocalJobRef.current = null;
    }
    const job = { key, cacheKey: key, cancelled: false };
    vocalJobRef.current = job;
    setVocalAi({ status: 'preparing', progress: 0, stage: 'fetch', songKey: key });
    try {
      let url = directUrlRef.current;
      if (!url) {
        url = await resolveUrl(song, qualityRef.current);
        if (job.cancelled || vocalJobRef.current !== job) return;
        directUrlRef.current = url;
      }
      const audioUrl = mediaUrlFor(url);
      const stems = await loadVocalStems({
        cacheKey: job.cacheKey,
        audioUrl,
        onProgress: (p) => {
          if (job.cancelled || vocalJobRef.current !== job) return;
          setVocalAi({ status: 'preparing', progress: p.overall, stage: p.stage, songKey: key });
        },
        isCancelled: () => job.cancelled || vocalJobRef.current !== job,
      });
      if (!stems || job.cancelled || vocalJobRef.current !== job) return;
      if (!ensureEqGraph()) throw new Error('当前环境不支持音频处理');
      const ctx = eqCtxRef.current;
      if (!ctx) throw new Error('音频处理上下文不可用');
      const makeBuffer = (l: Float32Array, r: Float32Array) => {
        const buf = ctx.createBuffer(2, l.length, stems.sampleRate);
        buf.getChannelData(0).set(l);
        buf.getChannelData(1).set(r);
        return buf;
      };
      const vocalBuf = makeBuffer(stems.vocalL, stems.vocalR);
      const instL = new Float32Array(stems.length);
      const instR = new Float32Array(stems.length);
      for (let i = 0; i < stems.length; i++) {
        instL[i] = stems.mixL[i] - stems.vocalL[i];
        instR[i] = stems.mixR[i] - stems.vocalR[i];
      }
      const instBuf = makeBuffer(instL, instR);
      stemsRef.current = { key, vocal: vocalBuf, inst: instBuf };
      if (!eqProxyModeRef.current) switchToProxySource();
      if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
      applyVocalGraph();
      syncStems(true);
      if (vocalJobRef.current === job) vocalJobRef.current = null;
      setVocalAi({ status: 'ready', progress: 1, stage: 'done', songKey: key });
    } catch (e) {
      if (job.cancelled || vocalJobRef.current !== job) return;
      vocalJobRef.current = null;
      const message = e instanceof Error ? e.message : '人声分离失败';
      setVocalAi({ status: 'error', progress: 0, stage: 'error', message, songKey: key });
    }
  }, [applyVocalGraph, ensureEqGraph, resolveUrl, switchToProxySource, syncStems]);
  prepareVocalRef.current = prepareVocal;

  // 人声 / 伴奏平衡调节：已有 AI 分轨则实时混合，否则先用中置声道兜底并后台准备分轨
  const changeVocalBalance = useCallback(
    (value: number) => {
      const t = Math.min(1, Math.max(0, Number(value) || 0));
      vocalRef.current = t;
      setVocalBalanceState(t);
      persistVocalBalance(t);
      if (!ensureEqGraph()) {
        callbacksRef.current.onNotice?.('当前环境不支持人声分离');
        return;
      }
      const ctx = eqCtxRef.current;
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => undefined);
      if (!eqProxyModeRef.current) switchToProxySource();
      applyVocalGraph();
      if (Math.abs(t - 0.5) > 0.001) void prepareVocalRef.current?.();
    },
    [applyVocalGraph, ensureEqGraph, switchToProxySource]
  );

  // 分轨播放时定期校正音画同步（以 <audio> 时钟为准）
  useEffect(() => {
    const id = window.setInterval(() => {
      if (stemsRef.current && stemsRef.current.key === vocalKeyRef.current) syncStems(false);
    }, 1200);
    return () => window.clearInterval(id);
  }, [syncStems]);

  // 音量 / 静音变化时同步分轨增益（分轨绕过了 <audio>.volume，需要手动乘上音量）
  useEffect(() => {
    applyVocalGraphRef.current();
  }, [volume, muted]);

  const removeFromQueue = useCallback((songId: string) => {
    setQueue((prev) => prev.filter((s) => s.id !== songId));
  }, []);

  const clearQueue = useCallback(() => {
    setQueue([]);
  }, []);

  const enqueue = useCallback((song: Song) => {
    setQueue((prev) => (prev.some((s) => s.id === song.id) ? prev : [...prev, song]));
  }, []);

  /** 插入到当前播放曲目的下一首（右键菜单「下一首播放」） */
  const insertNext = useCallback((song: Song) => {
    setQueue((prev) => {
      const cur = currentSongRef.current;
      const idx = cur ? prev.findIndex((s) => s.id === cur.id) : -1;
      const list = prev.filter((s) => s.id !== song.id);
      const at = idx >= 0 ? Math.min(idx + 1, list.length) : 0;
      list.splice(at, 0, song);
      return list;
    });
  }, []);

  // 队列变化（播放歌单 / 加歌 / 删歌 / 清空）时立即写盘，退出后再进来保持原样
  useEffect(() => {
    setLastQueue(queue);
  }, [queue]);

  // Restore a persisted equalizer on startup (before the first track loads).
  useEffect(() => {
    const eq = eqRef.current;
    const needsGraph =
      eq.enabled || Math.abs(vocalRef.current - 0.5) > 0.001 || toneIsActive(toneRef.current);
    if (!needsGraph) return;
    if (ensureEqGraph()) {
      eqFiltersRef.current.forEach((f, i) => {
        f.gain.value = eq.enabled ? eq.gains[i] || 0 : 0;
      });
      // ensureEqGraph() 已按 vocalRef 初始化人声分离增益
      eqProxyModeRef.current = true;
      applyVocalGraphRef.current();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-resolve playback URL when the user switches quality preference mid-song.
  const prevQualityRef = useRef(quality);
  useEffect(() => {
    if (prevQualityRef.current === quality) return;
    prevQualityRef.current = quality;
    const cur = currentSongRef.current;
    if (!cur || !isPlaying) return;
    const pos = audioRef.current?.currentTime || 0;
    startPlayback(cur, pos);
  }, [quality, isPlaying, startPlayback]);

  // Show a song's metadata in the player UI without fetching a playback URL (used for preview strips / debug).
  const previewSong = useCallback((song: Song, atTime = 0) => {
    resetVocalForPlaybackRef.current(song);
    setCurrentSong(song);
    setDuration(song.duration || 0);
    setCurrentTime(atTime);
    setIsPlaying(false);
  }, []);

  /** 调试 / 自动化测试：直接播放一个本地 HTTP 音频文件（跳过登录取流） */
  const playLocalAudio = useCallback(
    (url: string, title = '测试音频', artist = 'Motify Lab') => {
      const song: Song = {
        id: `local-${Date.now()}`,
        hash: '',
        title,
        artist,
        album: '',
        duration: 0,
      };
      forcedUrlRef.current.set(song.id, url);
      setCurrentSong(song);
      setDuration(0);
      setCurrentTime(0);
      setIsPlaying(true);
      startPlayback(song, 0);
    },
    [startPlayback]
  );

  /** 调试 / 自动化测试：把若干本地 HTTP 音频文件组成播放队列并开始播放（用于验证自动连播与淡入淡出） */
  const playLocalQueue = useCallback(
    (items: Array<{ url: string; title?: string }>, startIndex = 0) => {
      if (!items.length) return;
      const base = Date.now();
      const songs: Song[] = items.map((it, i) => {
        const id = `local-${base}-${i}`;
        forcedUrlRef.current.set(id, it.url);
        return {
          id,
          hash: '',
          title: it.title || `测试音频 ${i + 1}`,
          artist: 'Motify Lab',
          album: '',
          duration: 0,
          // 仅供本地自动化测试：一起听同步给对方后，对方也能用同一本地测试地址取流
          ...(isLocalTestUrl(it.url) ? ({ __testUrl: it.url } as any) : {}),
        };
      });
      const idx = Math.min(Math.max(0, startIndex), songs.length - 1);
      playSong(songs[idx], songs);
    },
    [playSong]
  );

  const audioDebug = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return { exists: false };
    const err = (audio as any).error;
    const buffered: { start: number; end: number }[] = [];
    for (let i = 0; i < audio.buffered.length; i++) buffered.push({ start: audio.buffered.start(i), end: audio.buffered.end(i) });
    return {
      exists: true,
      src: String(audio.src || '').slice(0, 120),
      direct: String(directUrlRef.current || '').slice(0, 80),
      paused: audio.paused,
      ended: audio.ended,
      readyState: audio.readyState,
      networkState: audio.networkState,
      currentTime: Math.round(audio.currentTime * 100) / 100,
      duration: Number.isFinite(audio.duration) ? Math.round(audio.duration * 100) / 100 : audio.duration,
      buffered,
      error: err ? { code: err.code, message: err.message } : null,
      eqProxyMode: eqProxyModeRef.current,
      ctxState: eqCtxRef.current?.state || 'none',
      eqEnabled: eqRef.current.enabled,
      volume: audio.volume,
      playbackRate: audio.playbackRate,
      crossOrigin: audio.crossOrigin,
      // ---- 淡入淡出诊断 ----
      crossfading: isCrossfading(),
      fadeActive: fadeActiveRef.current,
      activeGain: deckGainsRef.current.get(audio)?.gain.value ?? null,
      spare: spareAudioRef.current
        ? {
            src: String(spareAudioRef.current.src || '').slice(0, 80),
            paused: spareAudioRef.current.paused,
            currentTime: Math.round(spareAudioRef.current.currentTime * 100) / 100,
            volume: Math.round(spareAudioRef.current.volume * 1000) / 1000,
            gain: deckGainsRef.current.get(spareAudioRef.current)?.gain.value ?? null,
          }
        : null,
    };
  }, []);

  const vocalDebug = useCallback(() => {
    const ctx = eqCtxRef.current;
    const start = stemStartRef.current;
    const audio = audioRef.current;
    const rate = audio ? audio.playbackRate || 1 : 1;
    const est = start && ctx ? start.offset + (ctx.currentTime - start.ctxTime) * rate : null;
    return {
      status: vocalAiRef.current.status,
      stage: vocalAiRef.current.stage,
      progress: vocalAiRef.current.progress,
      message: vocalAiRef.current.message || '',
      aiSongKey: vocalAiRef.current.songKey || '',
      songKey: vocalKeyRef.current,
      stemsKey: stemsRef.current?.key || null,
      stemsActive: Boolean(stemsRef.current && stemsRef.current.key === vocalKeyRef.current),
      sourcesRunning: Boolean(stemNodesRef.current),
      vocalGain: stemVocalGainRef.current?.gain.value ?? null,
      instGain: stemInstGainRef.current?.gain.value ?? null,
      mediaGain: mediaGainRef.current?.gain.value ?? null,
      diag: vocalNodesRef.current?.gLL.gain.value ?? null,
      cross: vocalNodesRef.current?.gRL.gain.value ?? null,
      audioTime: audio?.currentTime ?? null,
      stemEst: est,
      drift: est !== null && audio ? est - audio.currentTime : null,
      paused: audio?.paused ?? null,
      balance: vocalRef.current,
      ctxTime: ctx ? ctx.currentTime : null,
      restarts: stemRestartRef.current,
    };
  }, []);

  // ---- Windows 系统媒体控件（SMTC）/ 任务栏媒体浮窗 / 锁屏：通过 MediaSession API 上报 ----
  // Electron 的 Chromium 内置 MediaSessionService 会把这里的元数据、播放状态、时间轴与按钮回调映射到系统 SMTC。
  // 主进程在 Windows 上不注册媒体键 globalShortcut，硬件媒体键也由 SMTC 路由回这里。
  const mediaHandlersRef = useRef({ play, pause, next, prev, seek });
  mediaHandlersRef.current = { play, pause, next, prev, seek };

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const bind = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch (e) {
        /* 个别动作在旧内核里不支持，忽略即可 */
      }
    };
    const step = (dir: 1 | -1, offset?: number) => {
      const a = audioRef.current;
      const cur = a ? a.currentTime : 0;
      const delta = typeof offset === 'number' && offset > 0 ? offset : 10;
      mediaHandlersRef.current.seek(cur + dir * delta);
    };
    bind('play', () => mediaHandlersRef.current.play());
    bind('pause', () => mediaHandlersRef.current.pause());
    bind('stop', () => mediaHandlersRef.current.pause());
    bind('previoustrack', () => mediaHandlersRef.current.prev());
    bind('nexttrack', () => mediaHandlersRef.current.next());
    bind('seekto', (d) => {
      if (d && typeof d.seekTime === 'number') mediaHandlersRef.current.seek(d.seekTime);
    });
    bind('seekbackward', (d) => step(-1, d?.seekOffset));
    bind('seekforward', (d) => step(1, d?.seekOffset));
    return () => {
      (
        ['play', 'pause', 'stop', 'previoustrack', 'nexttrack', 'seekto', 'seekbackward', 'seekforward'] as MediaSessionAction[]
      ).forEach((action) => bind(action, null));
    };
  }, []);

  // 歌曲信息 / 播放状态 → 系统媒体卡片
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      if (!currentSong) {
        ms.metadata = null;
        ms.playbackState = 'none';
        return;
      }
      const artwork: MediaImage[] = [];
      const cover = currentSong.coverUrl;
      if (cover) artwork.push({ src: cover, sizes: '400x400', type: 'image/jpeg' });
      ms.metadata = new MediaMetadata({
        title: currentSong.title || '',
        artist: currentSong.artist || '',
        album: currentSong.album || '',
        artwork,
      });
      ms.playbackState = isPlaying ? 'playing' : 'paused';
    } catch (e) {
      /* ignore */
    }
  }, [currentSong, isPlaying]);

  // 播放进度 → 系统媒体卡片的时间轴（用于 Windows 快捷设置里的进度条与拖动）
  const mediaDuration = duration || currentSong?.duration || 0;
  const mediaSecond = Math.floor(currentTime || 0);
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentSong) return;
    const ms = navigator.mediaSession;
    if (typeof ms.setPositionState !== 'function') return;
    const dur = Number(mediaDuration) || 0;
    if (!(dur > 0)) return;
    try {
      ms.setPositionState({
        duration: dur,
        playbackRate: playbackRate || 1,
        position: Math.min(Math.max(0, currentTime || 0), dur),
      });
    } catch (e) {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSong, mediaDuration, mediaSecond, playbackRate, isPlaying]);

  return {
    queue,
    currentSong,
    isPlaying,
    currentTime,
    duration: duration || currentSong?.duration || 0,
    volume,
    muted,
    playMode,
    isLoading,
    isBuffering,
    playbackRate,
    sleepTimer,
    equalizer,
    vocalBalance,
    vocalAi,
    tone,
    toneDebug: () => {
      const n = toneNodesRef.current;
      if (!n) return { active: false, nodes: false };
      return {
        active: true,
        nodes: true,
        eqEnabled: eqRef.current.enabled,
        pan: n.panner.pan.value,
        bass: n.bass.gain.value,
        clarity: n.clarity.gain.value,
        air: n.air.gain.value,
        widthSelf: n.gLL.gain.value,
        widthCross: n.gRL.gain.value,
        space: n.spL.gain.value,
        wet: n.wet.gain.value,
        dry: n.dry.gain.value,
        ratio: n.comp.ratio.value,
        outGain: n.out.gain.value,
        reverbKey: toneIrRef.current?.key || '',
        ctxState: eqCtxRef.current?.state || 'none',
      };
    },
    playSong,
    playQueue,
    togglePlay,
    play,
    pause,
    next,
    prev,
    seek,
    setVolume: changeVolume,
    toggleMute,
    cyclePlayMode,
    setPlayMode,
    setPlaybackRate: changePlaybackRate,
    setSleepTimer,
    setEqualizer: changeEqualizer,
    setVocalBalance: changeVocalBalance,
    setTone: changeTone,
    prepareVocal,
    vocalDebug,
    audioDebug,
    playLocalAudio,
    playLocalQueue,
    removeFromQueue,
    clearQueue,
    enqueue,
    insertNext,
    previewSong,
  };
}
