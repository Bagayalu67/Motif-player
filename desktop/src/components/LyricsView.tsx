import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Clapperboard,
  ClipboardList,
  Copy,
  Heart,
  Languages,
  ListOrdered,
  MessageSquareText,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SlidersHorizontal,
  SkipForward,
  Type,
} from 'lucide-react';
import { AudioQuality, LocalPlaylist, LyricLine, Playlist, PlaylistAddTarget, Song, UserProfile } from '../types';
import { EqualizerState, ToneSettings } from '../services/storage';
import { PLAY_MODE_LABELS, PLAY_MODE_ORDER, PlayMode, SleepTimerState, VocalAiState } from '../hooks/usePlayer';
import { formatTime } from '../utils/format';
import { copyToClipboard } from '../utils/clipboard';
import { HanziScript } from '../utils/hanzi';
import {
  charLit,
  charStyle,
  computeCharTimings,
  sweepPosition,
  type CharSpan,
} from '../utils/lyricKaraoke';
import { AlbumArt } from './AlbumArt';
import { useOverlaySpring } from '../motion/useOverlaySpring';
import { ProgressMarker, Slider } from './Slider';
import { MoreMenu } from './lyrics/MoreMenu';
import { ContextMenu, CtxMenuItem } from './ContextMenu';
import { registerSong } from './SongList';
import { CommentsModal } from './lyrics/CommentsModal';
import { MvModal } from './lyrics/MvModal';
import { EqualizerModal } from './lyrics/EqualizerModal';
import { AdjustView, TonePanel } from './lyrics/TonePanel';
import { AddToPlaylistModal } from './lyrics/AddToPlaylistModal';
import { ShareLyricsModal } from './lyrics/ShareLyricsModal';
import { SongInfoModal } from './lyrics/SongInfoModal';
import { LyricsTextModal } from './lyrics/LyricsTextModal';

interface LyricsViewProps {
  open: boolean;
  song?: Song;
  lines: LyricLine[];
  loading: boolean;
  hasTranslation: boolean;
  showTranslation: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isFavorite: boolean;
  quality: AudioQuality;
  volume: number;
  muted: boolean;
  playbackRate: number;
  sleepTimer: SleepTimerState;
  equalizer: EqualizerState;
  vocalBalance: number;
  tone: ToneSettings;
  vocalAi?: VocalAiState;
  playMode: PlayMode;
  onCyclePlayMode: () => void;
  lyricFontScale: number;
  lyricSpacing: number;
  lyricWeight: number;
  lyricScript: HanziScript;
  lyricOffset: number;
  /** 进度条上方的高潮节点 */
  markers?: ProgressMarker[];
  user: UserProfile | null;
  userPlaylists: Playlist[];
  localPlaylists: LocalPlaylist[];
  favoritesCount: number;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onToggleFavorite: () => void;
  onToggleTranslation: () => void;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  onSetPlaybackRate: (rate: number) => void;
  onSetSleepTimer: (input: number | 'end' | null) => void;
  onSetEqualizer: (next: EqualizerState) => void;
  onSetVocalBalance: (value: number) => void;
  onSetTone: (patch: Partial<ToneSettings>) => void;
  onPrepareVocal?: () => void;
  /* 淡入 / 淡出（crossfade） */
  crossfadeEnabled: boolean;
  crossfadeDuration: number;
  onChangeCrossfade: (patch: { enabled?: boolean; duration?: number }) => void;
  onUpdateLyricSettings: (patch: {
    lyricFontScale?: number;
    lyricSpacing?: number;
    lyricWeight?: number;
    lyricScript?: HanziScript;
    lyricOffset?: number;
  }) => void;
  onDownloadSong?: (song: Song) => void;
  onOpenArtist: (song: Song) => void;
  onOpenAlbum: (song: Song) => void;
  /** 「更多」菜单里的音乐画报入口 */
  onOpenPoster?: () => void;
  /** 「更多」菜单里的播放队列入口 */
  onOpenQueue?: () => void;
  onAddToPlaylist: (song: Song, target: PlaylistAddTarget) => Promise<boolean>;
  onOpenLogin: () => void;
  onToast: (text: string) => void;
}

interface TimeAnchor {
  base: number;
  at: number;
  playing: boolean;
  rate: number;
  duration: number;
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

/** Anchor position of the active line inside the lyrics scroller (fraction of its height). */
const LYRIC_ANCHOR = 0.33;

/** 歌词字重选项：对应内置苹方 Regular / Medium / Semibold 三个字重 */
const LYRIC_WEIGHT_OPTIONS: Array<{ value: number; label: string; hint: string }> = [
  { value: 400, label: '常规', hint: '苹方 Regular：笔画较细、轻盈' },
  { value: 500, label: '中黑', hint: '苹方 Medium：粗细适中' },
  { value: 700, label: '加粗', hint: '苹方 Semibold：默认，与参考视频一致' },
];

/** 歌词列的最大宽度（默认字号下；随字号缩放有上限） */
const LYRIC_MAX_COL = 780;

// ---- 歌词断句换行 ----
const LYRIC_PUNCT = new Set(Array.from('，。、！？；：,.!?;:…～~—'));
const LYRIC_OPENERS = new Set(Array.from('（(「『《〈【“‘[{'));
const LYRIC_CLOSERS = new Set(Array.from('，。、！？；：,.!?;:…）)」』》〉】”’]}'));
/** 不喜欢出现在行首的虚词（应跟在前一个字后面） */
const NO_LINE_START = new Set(Array.from('的地得了着过吗呢吧啊呀哦嘛么把被对给让向从跟与和及或'));
/** 不喜欢落在行尾的虚词 / 副词（需要引出后面的内容；副词应和后面的动词连在一起） */
const NO_LINE_END = new Set(Array.from('而却把被对给让向从跟与和及或是在不没别太很最更都也就才又还再总只正刚已曾将'));
/** 主谓/分句起头的高优先断句点 */
const CLAUSE_START_CHARS = new Set(Array.from('你我他她它您咱这那谁们都不没别就才却而但可只'));
const CLAUSE_START_WORDS = [
  '因为', '所以', '如果', '假如', '要是', '虽然', '但是', '可是', '不过', '然后', '于是',
  '只是', '就是', '都是', '也是', '还是', '不是', '没有', '不会', '不能', '不要', '不再',
  '已经', '终于', '依然', '仍然', '总是', '一直', '曾经', '也许', '或许', '可能', '应该',
  '必须', '一定', '真的', '其实', '原来', '本来', '当然', '难道', '只要', '只有', '无论',
  '不管', '即使', '哪怕', '直到', '每当', '突然', '忽然', '结果', '最后', '后来',
  '为什么', '怎么', '什么', '何时', '多少',
  '我们', '你们', '他们', '她们', '它们', '咱们', '大家', '自己',
];

interface WrapResult {
  rows: string[];
  widths: number[];
}

/**
 * 把一句过长的歌词按“断句处”拆成多行，而不是让 CSS 顶到列边缘才硬折。
 * 候选断点：标点/空格之后（最优先）→ 中文分词边界（次优先，避开虚词）→ 逐字兜底。
 * 行数取能放下整句的最少行数，再在同样行数下选一组最均衡、且尽量落在强断点上的切分。
 */
function wrapLyricText(
  chars: string[],
  natural: number,
  limit: number,
  measure: (text: string) => number
): WrapResult {
  const text = chars.join('');
  const n = chars.length;
  if (n < 2 || natural <= limit + 0.5) return { rows: [text], widths: [natural] };
  const kinds = new Map<number, number>(); // 断点位置（新行起始字的下标）→ 类型 0 标点 / 1 词边界 / 2 逐字兜底
  const addPhrase = (pos: number, kind: number) => {
    if (pos <= 0 || pos >= n) return;
    const prev = chars[pos - 1];
    const next = chars[pos];
    if (LYRIC_OPENERS.has(prev) || LYRIC_CLOSERS.has(next)) return;
    if (NO_LINE_START.has(next) || NO_LINE_END.has(prev)) return;
    // 判断动词“是”必须和后面的宾语连在一起（“不是 / 你想要的礼物”是错误断句，应断成“我的付出 / 不是你想要的礼物”）
    if (prev === '是') return;
    // 标点之后、或主谓/分句起头之前 → 视为最自然的断句点
    const rest = chars.slice(pos).join('');
    if (kind > 0 && (CLAUSE_START_CHARS.has(next) || CLAUSE_START_WORDS.some((w) => rest.startsWith(w)))) kind = 0;
    // 对仗 / 复沓结构：后半句以与句首相同的字开头，且断点前一字与句末相同
    // （如「用你指尖缠我 / 用热吻逃避我」），优先在此断开，避免把句末的“我”划到下一句行首
    if (kind > 0 && next === chars[0] && prev === chars[n - 1]) kind = 0;
    const cur = kinds.get(pos);
    if (cur === undefined || kind < cur) kinds.set(pos, kind);
  };
  for (let i = 0; i < n; i++) {
    if (LYRIC_PUNCT.has(chars[i]) || /\s/.test(chars[i])) addPhrase(i + 1, 0);
  }
  try {
    const seg = new Intl.Segmenter('zh-Hans', { granularity: 'word' });
    let acc = 0;
    for (const part of seg.segment(text)) {
      acc += Array.from(part.segment).length;
      addPhrase(acc, 1);
    }
  } catch {
    /* Intl.Segmenter 不可用时只用标点 + 逐字兜底 */
  }
  for (let i = 1; i < n; i++) {
    if (kinds.has(i)) continue;
    if (LYRIC_OPENERS.has(chars[i - 1]) || LYRIC_CLOSERS.has(chars[i])) continue;
    kinds.set(i, 2);
  }
  const cuts = [0, ...Array.from(kinds.keys()).sort((a, b) => a - b), n];
  const M = cuts.length;
  const prefix = new Array<number>(M);
  prefix[0] = 0;
  for (let i = 1; i < M; i++) prefix[i] = measure(chars.slice(0, cuts[i]).join(''));

  // 最少行数（贪心：每行在可行断点中尽量放满）
  let k = 1;
  let start = 0;
  for (let i = 1; i < M; i++) {
    if (prefix[i] - prefix[start] > limit + 0.5) {
      k++;
      start = i - 1;
    }
  }
  if (k > n) {
    const rows = Array.from(text);
    return { rows, widths: rows.map((r) => measure(r)) };
  }
  const target = natural / k;
  // 标点 / 分句起头：适度奖励在此断开（但不能盖过明显的长短失衡）；词边界轻微惩罚；逐字兜底重罚
  const R0 = -Math.pow(0.18 * limit, 2);
  const P1 = (0.22 * limit) ** 2;
  const P2 = (0.6 * limit) ** 2;
  const penalty = (kind: number) => (kind === 0 ? R0 : kind === 1 ? P1 : P2);
  const INF = Number.POSITIVE_INFINITY;
  let dp: number[] = new Array(M).fill(INF);
  dp[0] = 0;
  const parents: number[][] = [];
  for (let r = 1; r <= k; r++) {
    const ndp: number[] = new Array(M).fill(INF);
    const par: number[] = new Array(M).fill(-1);
    for (let b = 1; b < M; b++) {
      const rowPenalty = b < M - 1 ? penalty(kinds.get(cuts[b]) ?? 2) : 0;
      for (let a = 0; a < b; a++) {
        if (dp[a] === INF) continue;
        const w = prefix[b] - prefix[a];
        if (w > limit + 0.5) continue;
        const cost = dp[a] + (w - target) * (w - target) + rowPenalty;
        if (cost < ndp[b]) {
          ndp[b] = cost;
          par[b] = a;
        }
      }
    }
    dp = ndp;
    parents.push(par);
  }
  if (dp[M - 1] === INF) return { rows: [text], widths: [natural] };
  const rowsRev: string[] = [];
  let b = M - 1;
  for (let r = k; r >= 1; r--) {
    const a = parents[r - 1][b];
    if (a < 0) break;
    rowsRev.push(chars.slice(cuts[a], cuts[b]).join(''));
    b = a;
  }
  const rows = rowsRev.reverse();
  return { rows, widths: rows.map((row) => measure(row)) };
}

interface LyricLayout {
  /** 每句歌词的换行位置（新行第一个字的下标）；空数组表示不折行 */
  breaks: number[][];
  /** 歌词列宽度（px），用于水平居中并让左右留白相等 */
  width: number;
}

export const LyricsView: React.FC<LyricsViewProps> = ({
  open,
  song,
  lines,
  loading,
  hasTranslation,
  showTranslation,
  isPlaying,
  currentTime,
  duration,
  isFavorite,
  quality,
  volume,
  muted,
  playbackRate,
  sleepTimer,
  equalizer,
  vocalBalance,
  tone,
  vocalAi,
  playMode,
  onCyclePlayMode,
  lyricFontScale,
  lyricSpacing,
  lyricWeight,
  lyricScript,
  lyricOffset,
  markers,
  user,
  userPlaylists,
  favoritesCount,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleFavorite,
  onToggleTranslation,
  onVolumeChange,
  onToggleMute,
  onSetPlaybackRate,
  onSetSleepTimer,
  onSetEqualizer,
  onSetVocalBalance,
  onSetTone,
  onPrepareVocal,
  crossfadeEnabled,
  crossfadeDuration,
  onChangeCrossfade,
  onUpdateLyricSettings,
  onDownloadSong,
  onOpenArtist,
  onOpenPoster,
  onOpenQueue,
  onOpenAlbum,
  onAddToPlaylist,
  localPlaylists,
  onOpenLogin,
  onToast,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [layout, setLayout] = useState<LyricLayout | null>(null);
  const scrollAnimRef = useRef(0);
  const manualScrollUntilRef = useRef(0);
  const lastActiveRef = useRef(-2);

  const [moreOpen, setMoreOpen] = useState(false);
  const [lyCtx, setLyCtx] = useState<{ x: number; y: number; lineIndex: number } | null>(null);
  const [moreView, setMoreView] = useState<'main' | 'rate' | 'timer'>('main');
  const [toneOpen, setToneOpen] = useState(false);
  const [toneView, setToneView] = useState<AdjustView>('root');
  const [copyOpen, setCopyOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [mvOpen, setMvOpen] = useState(false);
  // MV 开始播放时暂停歌曲，避免 MV 声音与歌曲叠加；关闭 MV 时只在本次是被 MV 自动暂停的情况下恢复
  const mvAutoPausedRef = useRef(false);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const handleMvVideoPlay = () => {
    if (mvAutoPausedRef.current) return;
    if (isPlayingRef.current) {
      mvAutoPausedRef.current = true;
      onTogglePlay();
    }
  };
  useEffect(() => {
    if (mvOpen || !mvAutoPausedRef.current) return;
    // 稍等一拍：如果 MV 刚开始播放就立刻被关闭，暂停带来的 isPlaying 变更可能还没渲染到 ref 上
    const id = window.setTimeout(() => {
      if (!mvAutoPausedRef.current) return;
      mvAutoPausedRef.current = false;
      if (!isPlayingRef.current) onTogglePlay();
    }, 120);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mvOpen]);
  const [eqOpen, setEqOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  // 全屏播放页：整张不透明的 sheet 从屏幕底部缓缓推上来覆盖主界面与播放条（弹簧驱动，可中断、可跟手拖拽），
  // 收起时沿原路滑下去。不做封面 / 控件的克隆飞行，避免多张图错位、叠影。
  const dragRef = useRef<{ id: number; y0: number; lastY: number; lastT: number; v: number; active: boolean } | null>(null);

  const {
    mounted,
    ref: overlayRef,
    spring: sheetSpring,
  } = useOverlaySpring(open, {
    preset: 'sheet',
    enterYPct: 100,
    fade: false,
  });

  const onSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !open) return;
    const t = e.target as HTMLElement | null;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('button, a, input, textarea, select, [role="slider"], [role="menu"], [data-ly-popover], [data-no-drag], .lg-scroll')) return;
    dragRef.current = { id: e.pointerId, y0: e.clientY, lastY: e.clientY, lastT: performance.now(), v: 0, active: false };
    // 注意：不能在 pointerdown 上立刻 setPointerCapture——捕获后 pointerup / click 都会改派到浮层根节点，
    // 歌词行等子元素的 onClick 将永远收不到（表现为「点歌词没反应」）。等真正开始下拉（超过阈值）再捕获。
  };

  const onSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      dragRef.current = null;
      return;
    }
    const dy = e.clientY - d.y0;
    if (!d.active) {
      if (dy < 10) return;
      d.active = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT);
    d.v = (e.clientY - d.lastY) / dt;
    d.lastY = e.clientY;
    d.lastT = now;
    const h = window.innerHeight || 800;
    const sv = sheetSpring.current;
    if (!sv) return;
    if (dy < 0) {
      sv.set(1, 0);
      return;
    }
    // 进度直接由弹簧驱动：apply 里写着 translateY((1-p)*100%)，即 sheet 跟手下移 dy
    sv.set(Math.max(0, 1 - dy / h), -(d.v / h) * 1000);
  };

  const endSheetDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    dragRef.current = null;
    if (!d.active) return;
    const dy = e.clientY - d.y0;
    const h = window.innerHeight || 800;
    if (cancelled) {
      sheetSpring.current?.animateTo(1, { preset: 'sheet' });
      return;
    }
    const flickedDown = d.v > 0.65 && dy > 24;
    if (dy > h * 0.16 || flickedDown) {
      // 关闭：open 变 false，退场从当前位置与速度继续把 sheet 送下去，共享模块同时飞回播放条
      onClose();
    } else {
      sheetSpring.current?.animateTo(1, { preset: 'sheet' });
    }
  };

  const effectiveTime = currentTime + lyricOffset;
  const activeIndex = useMemo(() => {
    if (!lines.length) return -1;
    if (effectiveTime + 0.25 < lines[0].time) return -1;
    let idx = 0;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].time <= effectiveTime + 0.25) idx = i;
      else break;
    }
    return idx;
  }, [lines, effectiveTime]);

  // Anchor used by the karaoke rAF loop to interpolate playback time smoothly.
  const timeRef = useRef<TimeAnchor>({ base: effectiveTime, at: 0, playing: isPlaying, rate: playbackRate, duration });
  useEffect(() => {
    timeRef.current = { base: effectiveTime, at: performance.now(), playing: isPlaying, rate: playbackRate, duration };
  }, [effectiveTime, isPlaying, playbackRate, duration]);

  const scrollToLine = useCallback((index: number, smooth: boolean) => {
    const sc = scrollRef.current;
    const el = index >= 0 ? lineRefs.current[index] : null;
    if (!sc || !el) return;
    const scRect = sc.getBoundingClientRect();
    const textEl = (el.querySelector('.lyric-text') as HTMLElement | null) || el;
    const textRect = textEl.getBoundingClientRect();
    const lineCenter = textRect.top + textRect.height / 2;
    const anchorY = scRect.top + sc.clientHeight * LYRIC_ANCHOR;
    const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
    const target = clamp(sc.scrollTop + (lineCenter - anchorY), 0, max);
    if (scrollAnimRef.current) cancelAnimationFrame(scrollAnimRef.current);
    scrollAnimRef.current = 0;
    if (!smooth) {
      sc.scrollTop = target;
      return;
    }
    const start = sc.scrollTop;
    const delta = target - start;
    if (Math.abs(delta) < 1) return;
    const t0 = performance.now();
    const dur = 620;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 4);
      sc.scrollTop = start + delta * eased;
      if (p < 1) scrollAnimRef.current = requestAnimationFrame(step);
      else scrollAnimRef.current = 0;
    };
    scrollAnimRef.current = requestAnimationFrame(step);
  }, []);

  // 计算歌词列宽度与断句换行：测量真实字体宽度，长句在断句处拆成均衡的多行，
  // 列宽取最长一行并水平居中，左右留白（专辑栏 ↔ 歌词 ↔ 工具栏）大致相等。
  useEffect(() => {
    if (!open) return;
    const sc = scrollRef.current;
    const probe = probeRef.current;
    if (!sc || !probe) return;
    let cancelled = false;
    const cache = new Map<string, number>();
    const measure = (text: string) => {
      const key = text || ' ';
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      probe.textContent = key;
      const raw = probe.getBoundingClientRect().width;
      // 逐字 <span> 渲染会丢失整段文本的连字/字偶间距，实测比整段测量宽 1~2px；
      // 给测量值留一点余量，避免最长的那一行在列宽边界处把最后一个字挤到下一行。
      const w = raw * 1.006 + 0.5;
      cache.set(key, w);
      return w;
    };
    const compute = () => {
      if (cancelled) return;
      const scEl = scrollRef.current;
      const probeEl = probeRef.current;
      if (!scEl || !probeEl) return;
      const scCss = getComputedStyle(scEl);
      const avail = Math.floor(scEl.clientWidth - (parseFloat(scCss.paddingLeft) || 0) - (parseFloat(scCss.paddingRight) || 0));
      if (avail <= 0) return;
      if (!lines.length) {
        setLayout((prev) => (prev ? null : prev));
        return;
      }
      cache.clear();
      const scale = Math.min(1.35, Math.max(0.75, lyricFontScale || 1));
      // 折行上限要比可用宽度略窄一点，给逐字 span 渲染的宽度误差留出余量
      const limit = Math.max(180, Math.min(avail - 10, Math.round(LYRIC_MAX_COL * scale)));
      const breaks: number[][] = new Array(lines.length);
      let maxRow = 0;
      for (let i = 0; i < lines.length; i++) {
        const chars = Array.from(lines[i].text);
        if (!chars.length) {
          breaks[i] = [];
          continue;
        }
        const natural = measure(chars.join(''));
        if (natural <= limit + 0.5) {
          breaks[i] = [];
          maxRow = Math.max(maxRow, natural);
          continue;
        }
        const wrapped = wrapLyricText(chars, natural, limit, measure);
        const starts: number[] = [];
        let acc = 0;
        for (let r = 1; r < wrapped.rows.length; r++) {
          acc += Array.from(wrapped.rows[r - 1]).length;
          starts.push(acc);
        }
        breaks[i] = starts;
        for (const w of wrapped.widths) maxRow = Math.max(maxRow, w);
      }
      const width = Math.max(80, Math.min(avail, Math.ceil(maxRow) + 4));
      setLayout((prev) => {
        if (prev && prev.width === width) {
          let same = prev.breaks.length === breaks.length;
          if (same) {
            for (let i = 0; i < breaks.length; i++) {
              const x = prev.breaks[i] || [];
              const y = breaks[i] || [];
              if (x.length !== y.length) {
                same = false;
                break;
              }
              for (let j = 0; j < x.length; j++) {
                if (x[j] !== y[j]) {
                  same = false;
                  break;
                }
              }
              if (!same) break;
            }
          }
          if (same) return prev;
        }
        return { breaks, width };
      });
    };
    const retryTimers: number[] = [];
    let rafId = requestAnimationFrame(compute);
    let ro: ResizeObserver | undefined;
    try {
      ro = new ResizeObserver(() => {
        if (cancelled) return;
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(compute);
      });
      ro.observe(sc);
    } catch {
      /* ignore */
    }
    // 探针初始用回退字体测量会偏窄（PingFang 是异步加载的 WebFont）：
    // 先显式请求歌词字重所需字体，加载完成 / 后续任何字体加载完成后再重新测量一次。
    const onFontsDone = () => {
      if (!cancelled) compute();
    };
    try {
      document.fonts?.addEventListener?.('loadingdone', onFontsDone);
      const weight = lyricWeight || 700;
      Promise.all([
        document.fonts.load(`700 44px "PingFang SC"`),
        document.fonts.load(`${weight} 44px "PingFang SC"`),
      ])
        .catch(() => undefined)
        .then(() => onFontsDone());
      document.fonts?.ready?.then(() => onFontsDone());
      // 歌词页刚展开时隐藏探针可能仍在用回退字体量宽（比 PingFang 窄 15% 左右），
      // 字体真正作用到探针后会偏窄并把长句挤成 1 字孤行；在字体落定前补几次复测。
      for (const ms of [180, 600, 1400]) {
        const id = window.setTimeout(() => {
          if (!cancelled) compute();
        }, ms);
        retryTimers.push(id);
      }
    } catch {
      /* ignore */
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      for (const id of retryTimers) window.clearTimeout(id);
      try {
        document.fonts?.removeEventListener?.('loadingdone', onFontsDone);
      } catch {
        /* ignore */
      }
    };
    // mounted 由 false→true 时 DOM 才真正挂载（refs 可用），必须作为依赖重新测量一次
  }, [open, mounted, lines, lyricFontScale, lyricWeight]);

  // Jump straight to the active line when opening / switching songs / lyrics arrive.
  // NOTE: never use scrollIntoView here — it would also scroll ancestor containers and shift the whole UI.
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      lastActiveRef.current = activeIndex;
      scrollToLine(activeIndex, false);
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, song?.id, lines, scrollToLine, lyricFontScale, layout]);

  // Gently glide the active line into its anchor slot, unless the user is manually scrolling.
  useEffect(() => {
    if (!open) return;
    if (lastActiveRef.current === activeIndex) return;
    lastActiveRef.current = activeIndex;
    if (Date.now() < manualScrollUntilRef.current) return;
    scrollToLine(activeIndex, true);
  }, [activeIndex, open, scrollToLine]);

  useEffect(() => {
    return () => {
      if (scrollAnimRef.current) cancelAnimationFrame(scrollAnimRef.current);
    };
  }, []);

  // ---- Active line glow driver (per-character light-up, left → right) ----
  const activeDomRef = useRef<{ index: number; els: HTMLElement[]; spans: CharSpan[]; lastP: number[]; lastBloom?: number } | null>(null);
  const bloomAtRef = useRef(0);

  const paintActive = useCallback(
    (now: number) => {
      const el = lineRefs.current[activeIndex];
      const line = lines[activeIndex];
      if (!el || !line) return;
      let dom = activeDomRef.current;
      if (!dom || dom.index !== activeIndex || !dom.els.length || !el.contains(dom.els[0])) {
        const els = Array.from(el.querySelectorAll<HTMLElement>('.ly-char'));
        dom = { index: activeIndex, els, spans: computeCharTimings(line, lines[activeIndex + 1]), lastP: [] };
        activeDomRef.current = dom;
        bloomAtRef.current = performance.now();
      }
      const a = timeRef.current;
      let t = a.base;
      if (a.playing) t = a.base + ((now - a.at) / 1000) * a.rate;
      if (a.duration > 0) t = Math.min(t, a.duration);
      const bloomDecay = Math.max(0, 1 - (now - bloomAtRef.current) / 900);
      const bloom = 0.3 * bloomDecay * bloomDecay;
      const bloomChanged = dom.lastBloom === undefined || Math.abs(dom.lastBloom - bloom) > 0.003;
      dom.lastBloom = bloom;
      // 流水式：先算出连续推进的“点亮前沿”位置（单位＝字符），再让每个字按与前沿的距离渐变点亮，
      // 前沿每帧只前进一点点，所以光像水一样流过整句，而不是一个字一个字地跳。
      const x = sweepPosition(dom.spans, t);
      for (let i = 0; i < dom.spans.length && i < dom.els.length; i++) {
        const sEl = dom.els[i];
        const p = charLit(i, x);
        if (!bloomChanged && dom.lastP[i] !== undefined && Math.abs(p - dom.lastP[i]) < 0.0025) continue;
        dom.lastP[i] = p;
        const s = charStyle(p, bloom);
        sEl.style.color = s.color;
        sEl.style.textShadow = s.textShadow;
      }
    },
    [activeIndex, lines]
  );

  // When the active line changes, unlight the previous one (its CSS transition fades it back to grey).
  useEffect(() => {
    const prev = activeDomRef.current;
    if (prev && (prev.index !== activeIndex || !open)) {
      for (const el of prev.els) {
        el.style.color = '';
        el.style.textShadow = '';
      }
    }
    activeDomRef.current = null;
    if (!open || activeIndex < 0) return;
    const id = requestAnimationFrame(() => paintActive(performance.now()));
    return () => cancelAnimationFrame(id);
  }, [activeIndex, lines, open, paintActive]);

  // Keep lighting characters while playing; repaint once per tick while paused (seek / pause).
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    let raf = 0;
    const tick = (now: number) => {
      paintActive(now);
      if (timeRef.current.playing) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, activeIndex, isPlaying, lines, paintActive]);

  useEffect(() => {
    if (!open || activeIndex < 0 || isPlaying) return;
    const id = requestAnimationFrame(() => paintActive(performance.now()));
    return () => cancelAnimationFrame(id);
  }, [effectiveTime, open, activeIndex, isPlaying, paintActive]);

  // Reset transient panels whenever the overlay is closed.
  useEffect(() => {
    if (open) return;
    setMoreOpen(false);
    setToneOpen(false);
    setToneView('root');
    setCopyOpen(false);
    setCommentsOpen(false);
    setMvOpen(false);
    setEqOpen(false);
    setAddOpen(false);
    setShareOpen(false);
    setInfoOpen(false);
  }, [open]);

  // Debug hook used by automated screenshots (window event keeps the API local to this view).
  useEffect(() => {
    if (!open) return;
    const onDebug = (ev: Event) => {
      const action = String((ev as CustomEvent).detail || '');
      setToneOpen(
        action === 'tone' ||
          action === 'tone-root' ||
          action === 'tone-pro' ||
          action === 'tone-fade' ||
          action === 'vocal' ||
          action === 'volume' ||
          action === 'style'
      );
      setToneView(
        action === 'tone-pro'
          ? 'pro'
          : action === 'tone-fade'
            ? 'fade'
            : action === 'tone' || action === 'vocal'
              ? 'tone'
              : action === 'style'
                ? 'lyrics'
                : 'root'
      );
      setCopyOpen(action === 'copy');
      setMoreOpen(action === 'more' || action === 'more-rate' || action === 'more-timer');
      setMoreView(action === 'more-rate' ? 'rate' : action === 'more-timer' ? 'timer' : 'main');
      setCommentsOpen(action === 'comment');
      setMvOpen(action === 'mv');
      setEqOpen(action === 'eq');
      setAddOpen(action === 'add');
      setShareOpen(action === 'share');
      setInfoOpen(action === 'info');
    };
    window.addEventListener('sonify:lyrics-debug', onDebug as EventListener);
    return () => window.removeEventListener('sonify:lyrics-debug', onDebug as EventListener);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (toneOpen) {
        if (toneView === 'pro') setToneView('tone');
        else if (toneView === 'tone' || toneView === 'lyrics' || toneView === 'fade') setToneView('root');
        else setToneOpen(false);
        return;
      }
      if (moreOpen) {
        setMoreOpen(false);
        return;
      }
      const anyModal = commentsOpen || mvOpen || eqOpen || addOpen || shareOpen || infoOpen || copyOpen;
      if (anyModal) return; // modals handle their own Esc
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, moreOpen, toneOpen, toneView, commentsOpen, mvOpen, eqOpen, addOpen, shareOpen, infoOpen, copyOpen]);

  if (!mounted) return null;

  const cover = song?.coverUrl;

  const openMv = () => {
    if (!song?.mvHash) {
      onToast('这首歌暂无 MV');
      return;
    }
    setMvOpen(true);
  };

  const handleRate = (r: number) => {
    onSetPlaybackRate(r);
    onToast(`播放倍速：${r === 1 ? '1.0' : r}×`);
  };

  const handleTimer = (input: number | 'end' | null) => {
    onSetSleepTimer(input);
    if (input === null || input === 0) onToast('已关闭定时关闭');
    else if (input === 'end') onToast('将在当前歌曲播放结束后暂停');
    else onToast(`将在 ${input} 分钟后暂停播放`);
  };

  const hoverLabelFor = (t: number) => {
    let line: LyricLine | undefined;
    const probe = t + lyricOffset + 0.25;
    for (const l of lines) {
      if (l.time <= probe) line = l;
      else break;
    }
    return `${formatTime(t)}${line ? ` · ${line.text}` : ''}`;
  };

  // 供全局歌曲右键菜单按 data-song-id 取回当前歌曲
  if (song) registerSong(song);

  // 歌词页右键：歌词行 → 单句菜单；空白处 → 页面菜单；工具栏/按钮/弹层/封面交给全局菜单各自处理
  const handleOverlayContextMenu = (e: React.MouseEvent) => {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (!t) return;
    if (
      t.closest(
        '[data-song-id], button, input, textarea, [data-ly-popover], .ly-menu, .ly-modal-backdrop, .ly-modal, [data-ctx-menu]'
      )
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (moreOpen || toneOpen) {
      setMoreOpen(false);
      setToneOpen(false);
    }
    const lineEl = t.closest('.lyric-line') as HTMLElement | null;
    const rawIdx = lineEl?.getAttribute('data-line-index');
    const idx = rawIdx != null ? Number(rawIdx) : -1;
    setLyCtx({ x: e.clientX, y: e.clientY, lineIndex: Number.isFinite(idx) ? idx : -1 });
  };

  const lyCtxItems: CtxMenuItem[] = (() => {
    if (!lyCtx) return [];
    const idx = lyCtx.lineIndex;
    const line = idx >= 0 && idx < lines.length ? lines[idx] : null;
    const items: CtxMenuItem[] = [];
    if (line) {
      items.push({
        key: 'seek',
        label: '从这里播放',
        hint: formatTime(Math.max(0, line.time + lyricOffset)),
        icon: <Play className="w-[15px] h-[15px]" />,
        onClick: () => onSeek(Math.max(0, line.time - lyricOffset + 0.01)),
      });
      items.push({
        key: 'copy-line',
        label: '复制这句歌词',
        icon: <Copy className="w-[15px] h-[15px]" />,
        onClick: async () => {
          const tr = showTranslation && hasTranslation && line.translation ? `\n${line.translation}` : '';
          const ok = await copyToClipboard(`${line.text}${tr}`);
          onToast(ok ? '已复制这句歌词' : '复制失败');
        },
      });
    }
    items.push({
      key: 'copy-all',
      label: lines.length ? `复制完整歌词（${lines.length} 句）` : '复制完整歌词',
      icon: <ClipboardList className="w-[15px] h-[15px]" />,
      disabled: !lines.length,
      onClick: async () => {
        if (!lines.length) return;
        const text = lines
          .map((l) => {
            const tr = showTranslation && hasTranslation && l.translation ? `\n${l.translation}` : '';
            return `${l.text}${tr}`;
          })
          .join('\n');
        const ok = await copyToClipboard(text);
        onToast(ok ? `已复制全部歌词（${lines.length} 句）` : '复制失败');
      },
    });
    items.push({
      key: 'trans',
      label: showTranslation ? '隐藏歌词翻译' : '显示歌词翻译',
      icon: <Languages className="w-[15px] h-[15px]" />,
      disabled: !hasTranslation,
      separatorBefore: true,
      onClick: onToggleTranslation,
    });
    items.push({
      key: 'copy-modal',
      label: '复制歌词…（可选段落与格式）',
      icon: <Copy className="w-[15px] h-[15px]" />,
      onClick: () => {
        setMoreOpen(false);
        setToneOpen(false);
        setLyCtx(null);
        setCopyOpen(true);
      },
    });
    items.push({
      key: 'style',
      label: '歌词样式与时间偏移',
      icon: <Type className="w-[15px] h-[15px]" />,
      onClick: () => {
        setMoreOpen(false);
        setToneOpen(true);
        setToneView('lyrics');
      },
    });
    items.push({
      key: 'close',
      label: '收起歌词页',
      icon: <ChevronDown className="w-[15px] h-[15px]" />,
      separatorBefore: true,
      onClick: onClose,
    });
    return items;
  })();

  return (
    <div
      ref={overlayRef}
      data-native-ctx
      onContextMenu={handleOverlayContextMenu}
      onPointerDown={onSheetPointerDown}
      onPointerMove={onSheetPointerMove}
      onPointerUp={(e) => endSheetDrag(e)}
      onPointerCancel={(e) => endSheetDrag(e, true)}
      className="lyrics-overlay fixed inset-0 z-50 overflow-clip text-white select-none"
    >
      {/* Immersive full-bleed backdrop（三层各自挂类名，浅色主题由 index.css 覆写为粉彩底） */}
      <div className="ly-bg-base absolute inset-0 bg-[#08080c]">
        {cover && (
          <div
            className="ly-bg-cover absolute inset-0 bg-cover bg-center scale-[1.65] blur-[120px] saturate-[240%] brightness-[0.72]"
            style={{ backgroundImage: `url("${cover}"), url("kgmedia://image/?url=${encodeURIComponent(cover)}")` }}
          />
        )}
        <div className="ly-bg-aurora absolute inset-0" />
        <div className="ly-bg-veil absolute inset-0 bg-[radial-gradient(70%_65%_at_22%_18%,rgba(255,255,255,0.16),transparent_62%),radial-gradient(70%_70%_at_86%_80%,rgba(0,0,0,0.28),transparent_70%),linear-gradient(180deg,rgba(4,4,9,0.08),rgba(4,4,9,0.26)_55%,rgba(4,4,9,0.62))]" />
        <div className="grain" />
      </div>

      {/* Top-left close button：只保留向下箭头符号，材质与右侧工具栏一致（磨砂玻璃胶囊） */}
      <button
        onClick={onClose}
        className="lg ly-tool-rail !absolute top-6 left-7 z-40 w-10 h-10 rounded-full flex items-center justify-center text-white/80 hover:text-white transition"
        title="收起歌词 (Esc)"
        aria-label="收起歌词"
      >
        <ChevronDown className="w-[18px] h-[18px]" />
      </button>

      <div
        className="ly-stage relative z-30 h-full flex items-stretch pr-8 xl:pr-12 pt-16 pb-8"
        style={{ '--ly-side': 'clamp(280px, 28.2vw, 460px)' } as React.CSSProperties}
        onMouseDown={(e) => {
          if (!(moreOpen || toneOpen)) return;
          const target = e.target as HTMLElement;
          if (target.closest('[data-ly-popover]')) return;
          setMoreOpen(false);
          setToneOpen(false);
        }}
      >
        {/* Left: artwork + metadata + transport（按参考版式：大封面靠左上，标题/收藏 → 进度 → 5 颗按键均分整行） */}
        <div
          data-ly-side="left"
          className="w-[var(--ly-side)] shrink-0 self-center flex flex-col"
          style={{ marginLeft: 'clamp(24px, 11.3vw, 220px)' }}
        >
          <div
            data-song-id={song?.id}
            data-ly-cover
            className={`w-full aspect-square rounded-[12px] overflow-hidden cover-shadow ${
              isPlaying ? 'cover-playing' : ''
            }`}
          >
            <AlbumArt
              src={cover}
              fallbackSrcs={song?.coverUrls}
              seed={song?.id || 'empty'}
              className="w-full h-full"
              iconClassName="w-16 h-16"
            />
          </div>

          {/* Title + favorite：标题左对齐，收藏小圆钮贴在右侧（对齐参考图的 ★ 位置） */}
          <div className="w-full mt-5 flex items-start gap-3">
            <div data-song-id={song?.id} className="flex-1 min-w-0 text-left">
              <div className="text-[19px] font-semibold tracking-[-0.02em] leading-tight text-shadow-soft truncate">
                {song?.title || '未在播放'}
              </div>
              <div className="text-[13px] font-medium text-white/55 mt-1 truncate">
                {[song?.artist, song?.album].filter(Boolean).join(' · ')}
              </div>
            </div>
            <button
              onClick={onToggleFavorite}
              className={`icon-btn w-8 h-8 shrink-0 ${isFavorite ? 'is-on !text-[#ff8898]' : ''}`}
              title="喜爱"
            >
              <Heart className={`w-[17px] h-[17px] ${isFavorite ? 'fill-current' : ''}`} />
            </button>
          </div>

          <div className="w-full mt-4">
            <Slider
              value={currentTime}
              max={duration || 1}
              onChange={onSeek}
              getHoverLabel={hoverLabelFor}
              markers={markers}
              className="w-full h-4"
              trackClassName="h-[6px] bg-white/20"
              ariaLabel="播放进度"
            />
            <div className="flex justify-between text-[10.5px] tabular-nums font-medium text-white/42 mt-1">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* Controls：播放模式 / 上一首 / 播放 / 下一首 / 更多，五等分铺满封面宽度 */}
          <div className="mt-4 w-full flex items-center justify-between px-1">
            <button
              onClick={() => {
                const nextMode = PLAY_MODE_ORDER[(PLAY_MODE_ORDER.indexOf(playMode) + 1) % PLAY_MODE_ORDER.length];
                onCyclePlayMode();
                onToast?.(`播放模式：${PLAY_MODE_LABELS[nextMode]}`);
              }}
              className="icon-btn w-9 h-9 !text-white/82"
              title={`播放模式：${PLAY_MODE_LABELS[playMode]}（点击切换）`}
            >
              {playMode === 'shuffle' ? (
                <Shuffle className="w-[18px] h-[18px]" />
              ) : playMode === 'one' ? (
                <Repeat1 className="w-[18px] h-[18px]" />
              ) : playMode === 'sequential' ? (
                <ListOrdered className="w-[18px] h-[18px]" />
              ) : (
                <Repeat className="w-[18px] h-[18px]" />
              )}
            </button>
            <button onClick={onPrev} className="icon-btn w-10 h-10 !text-white/92" title="上一首">
              <SkipBack className="w-[22px] h-[22px] fill-current" />
            </button>
            <button
              onClick={onTogglePlay}
              className="btn-play w-[52px] h-[52px] rounded-full flex items-center justify-center"
              title={isPlaying ? '暂停' : '播放'}
            >
              {isPlaying ? (
                <Pause className="w-[21px] h-[21px] fill-current" />
              ) : (
                <Play className="w-[21px] h-[21px] fill-current translate-x-[2px]" />
              )}
            </button>
            <button onClick={onNext} className="icon-btn w-10 h-10 !text-white/92" title="下一首">
              <SkipForward className="w-[22px] h-[22px] fill-current" />
            </button>
            <div className="relative" data-ly-popover>
              <button
                className={`icon-btn w-9 h-9 ${moreOpen ? 'is-on !text-white' : ''}`}
                onClick={() => {
                  setMoreOpen((v) => !v);
                  setToneOpen(false);
                }}
                title="更多"
              >
                <MoreHorizontal className="w-[20px] h-[20px]" />
              </button>
              {song && (
                <div className="absolute bottom-[calc(100%+12px)] right-0 z-40" data-ly-popover>
                  <MoreMenu
                    open={moreOpen}
                    song={song}
                    playbackRate={playbackRate}
                    sleepTimer={sleepTimer}
                    equalizer={equalizer}
                    onOpenArtist={() => {
                      setMoreOpen(false);
                      onOpenArtist(song);
                    }}
                    onOpenAlbum={() => {
                      setMoreOpen(false);
                      onOpenAlbum(song);
                    }}
                    onOpenPoster={
                      onOpenPoster
                        ? () => {
                            setMoreOpen(false);
                            onOpenPoster();
                          }
                        : undefined
                    }
                    onOpenQueue={
                      onOpenQueue
                        ? () => {
                            setMoreOpen(false);
                            onOpenQueue();
                          }
                        : undefined
                    }
                    onOpenAddPlaylist={() => {
                      setMoreOpen(false);
                      setAddOpen(true);
                    }}
                    onOpenShare={() => {
                      setMoreOpen(false);
                      setShareOpen(true);
                    }}
                    onDownload={() => {
                      setMoreOpen(false);
                      if (song && onDownloadSong) onDownloadSong(song);
                    }}
                    onOpenEqualizer={() => {
                      setMoreOpen(false);
                      setEqOpen(true);
                    }}
                    onOpenInfo={() => {
                      setMoreOpen(false);
                      setInfoOpen(true);
                    }}
                    onSetPlaybackRate={handleRate}
                    onSetSleepTimer={handleTimer}
                    view={moreView}
                    onViewChange={setMoreView}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Center: lyrics (left aligned, Apple-Music style — uniform bold type, glowing active line) */}
        <div
          ref={scrollRef}
          className="lyric-scroller relative flex-1 min-w-0 mb-8"
          style={{ '--ly-scale': lyricFontScale, '--ly-gap': lyricSpacing || 1, '--ly-weight': lyricWeight || 700, marginLeft: 'calc(clamp(40px, 12.2vw, 220px) - 76px)', marginRight: 'calc(clamp(20px, 3vw, 56px) - 76px)' } as React.CSSProperties}
          onWheel={() => {
            manualScrollUntilRef.current = Date.now() + 4200;
          }}
        >
          <span ref={probeRef} className="ly-probe lyric-text" aria-hidden="true" />
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-white/45">
              <div className="text-[20px] font-semibold tracking-[-0.02em]">正在载入歌词…</div>
            </div>
          ) : lines.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-8">
              <div className="text-[34px] font-semibold tracking-[-0.03em] text-white/85">暂无歌词</div>
              <div className="text-[15px] text-white/45 mt-2">闭上眼睛，享受这一刻的音乐</div>
            </div>
          ) : (
            <div
              className="lyric-list"
              style={layout ? ({ width: `${layout.width}px` } as React.CSSProperties) : undefined}
            >
              {lines.map((line, i) => {
                const active = i === activeIndex;
                // 未唱/已唱行的灰度：上一句最亮，越往后越淡（与视频一致）
                const baseOp = active
                  ? 1
                  : i < activeIndex
                    ? Math.max(0.46, 0.62 - Math.max(0, activeIndex - i - 1) * 0.06)
                    : Math.max(0.08, 0.4 - Math.max(0, i - activeIndex - 1) * 0.075);
                const translation = showTranslation && hasTranslation ? line.translation : undefined;
                const chars = Array.from(line.text);
                const rowStarts = layout?.breaks?.[i] || [];
                // 把一句按断句拆成若干视觉行；折出来的行与行之间沿用整列相同的行距（CSS .ly-row + .ly-row）
                const rowBounds = [0, ...rowStarts, chars.length];
                const rows: string[][] = [];
                for (let r = 0; r + 1 < rowBounds.length; r++) {
                  // 断点落在空格后时，行尾/行首的空格不参与渲染，避免视觉上多出缩进
                  const slice = chars.slice(rowBounds[r], rowBounds[r + 1]);
                  let a = 0;
                  let b = slice.length;
                  while (a < b && /\s/.test(slice[a])) a++;
                  while (b > a && /\s/.test(slice[b - 1])) b--;
                  if (b > a) rows.push(slice.slice(a, b));
                }
                if (!rows.length) rows.push([]);
                return (
                  <div
                    key={`${line.time}-${i}`}
                    ref={(el) => {
                      lineRefs.current[i] = el;
                    }}
                    onClick={() => {
                      if (song) onSeek(Math.max(0, line.time - lyricOffset + 0.01));
                    }}
                    data-line-index={i}
                    className={`lyric-line cursor-pointer w-full ${active ? 'lyric-active' : ''}`}
                    style={{ '--ch-base': baseOp } as React.CSSProperties}
                  >
                    <div className="lyric-text">
                      {rows.map((rowChars, ri) => (
                        <span key={ri} className="ly-row">
                          {rowChars.map((ch, ci) => (
                            <span key={ci} className="ly-char">
                              {ch}
                            </span>
                          ))}
                        </span>
                      ))}
                    </div>
                    {translation && (
                      <div
                        className="lyric-trans transition-opacity duration-700"
                        style={{ opacity: active ? 0.72 : Math.max(0.12, baseOp * 0.62) }}
                      >
                        {translation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: vertical glass toolbar（位置保持不动：始终贴右侧内边距） */}
        <div data-ly-side="right" className="shrink-0 self-center flex justify-end">
        {/* 外层只负责定位：磨砂玻璃（backdrop-filter）放在内层工具栏上。
            若弹层嵌在带 backdrop-filter 的祖先里，会形成新的 backdrop root，弹层自身的模糊就失效
            （浅色主题里表现为「只有透光没有模糊」），所以弹层必须与工具栏同级、不被其包裹。 */}
        <div className="relative z-30 self-center" data-ly-popover>
        <div className="flex flex-col items-center gap-1 p-2 rounded-[32px] lg ly-tool-rail" data-ly-popover>
          <button
            className="ly-tool-btn"
            onClick={() => {
              setMoreOpen(false);
              setToneOpen(false);
              setCommentsOpen(true);
            }}
            title="评论"
          >
            <MessageSquareText className="w-[19px] h-[19px]" />
          </button>

          <button
            className="ly-tool-btn"
            onClick={() => {
              setMoreOpen(false);
              setToneOpen(false);
              openMv();
            }}
            title="MV"
          >
            <Clapperboard className="w-[19px] h-[19px]" />
          </button>

          {/* 调节：一颗按钮 = 一级菜单（音量调节 / 歌词调节 / 调音）→ 各自二级面板（调音内再含专业调音三级） */}
          <div className="relative">
            <button
              className={`ly-tool-btn ${toneOpen ? 'is-on' : ''}`}
              onClick={() => {
                setToneOpen((v) => {
                  const next = !v;
                  if (next) setToneView('root');
                  return next;
                });
                setMoreOpen(false);
              }}
              title="调节（音量 / 歌词 / 调音）"
            >
              <SlidersHorizontal className="w-[18px] h-[18px]" />
            </button>
          </div>

          <button
            className={`ly-tool-btn ${hasTranslation && showTranslation ? 'is-on' : ''} ${hasTranslation ? '' : 'opacity-35'}`}
            onClick={() => {
              if (!hasTranslation) {
                onToast('这首歌暂无翻译歌词');
                return;
              }
              onToggleTranslation();
            }}
            title={hasTranslation ? (showTranslation ? '隐藏翻译' : '显示翻译') : '这首歌暂无翻译歌词'}
          >
            <Languages className="w-[19px] h-[19px]" />
          </button>
        </div>
        {/* 调音弹层与工具栏同级（不能被带 backdrop-filter 的工具栏包裹，否则弹层模糊失效） */}
            {toneOpen && (
              <div className="absolute right-[calc(100%+8px)] top-1/2 -translate-y-1/2 z-30" data-ly-popover>
                <TonePanel
                  tone={tone}
                  equalizer={equalizer}
                  volume={volume}
                  muted={muted}
                  onVolumeChange={onVolumeChange}
                  onToggleMute={onToggleMute}
                  view={toneView}
                  onViewChange={setToneView}
                  onChange={onSetTone}
                  onSetEqualizer={onSetEqualizer}
                  onOpenEqualizer={() => {
                    setToneOpen(false);
                    setEqOpen(true);
                  }}
                  lyricFontScale={lyricFontScale}
                  lyricSpacing={lyricSpacing}
                  lyricWeight={lyricWeight}
                  lyricScript={lyricScript}
                  lyricOffset={lyricOffset}
                  onUpdateLyricSettings={onUpdateLyricSettings}
                  vocalBalance={vocalBalance}
                  vocalAi={vocalAi}
                  onSetVocalBalance={onSetVocalBalance}
                  onPrepareVocal={onPrepareVocal}
                  crossfadeEnabled={crossfadeEnabled}
                  crossfadeDuration={crossfadeDuration}
                  onChangeCrossfade={onChangeCrossfade}
                  onClose={() => setToneOpen(false)}
                />
              </div>
            )}
        </div>
        </div>
      </div>

      {/* Secondary modals */}
      <CommentsModal open={commentsOpen} onClose={() => setCommentsOpen(false)} song={song} />
      <MvModal open={mvOpen} onClose={() => setMvOpen(false)} song={song} onVideoPlayStart={handleMvVideoPlay} />
      <EqualizerModal open={eqOpen} onClose={() => setEqOpen(false)} equalizer={equalizer} onChange={onSetEqualizer} />
      <AddToPlaylistModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        song={song}
        user={user}
        playlists={userPlaylists}
        localPlaylists={localPlaylists}
        favoritesCount={favoritesCount}
        isFavorite={isFavorite}
        onAdd={onAddToPlaylist}
        onOpenLogin={() => {
          setAddOpen(false);
          onOpenLogin();
        }}
      />
      <ShareLyricsModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        song={song}
        lines={lines}
        activeIndex={activeIndex}
        showTranslation={showTranslation}
        hasTranslation={hasTranslation}
        onToast={onToast}
      />
      <LyricsTextModal
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        song={song}
        lines={lines}
        showTranslation={showTranslation}
        hasTranslation={hasTranslation}
        onToast={onToast}
      />
      <SongInfoModal
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        song={song}
        quality={quality}
        playbackRate={playbackRate}
        equalizerEnabled={equalizer.enabled}
        onToast={onToast}
      />

      <ContextMenu
        open={Boolean(lyCtx)}
        x={lyCtx?.x || 0}
        y={lyCtx?.y || 0}
        width={252}
        items={lyCtxItems}
        onClose={() => setLyCtx(null)}
        zIndex={96}
      />
    </div>
  );
};
