import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Dices,
  Heart,
  ListOrdered,
  Maximize2,
  Mic2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GlassLayer } from './glass/glass-layer';
import { AlbumArt, preloadAlbumArt } from '../AlbumArt';
import { AudioQuality, LyricLine, QUALITY_LABELS, QUALITY_ORDER, Song } from '../../types';
import { PLAY_MODE_LABELS, PLAY_MODE_ORDER, PlayMode } from '../../hooks/usePlayer';
import { fetchLyric } from '../../services/kugou';
import { formatTime } from '../../utils/format';
import { useKaraokeLine } from '../../hooks/useKaraokeLine';
import { buildPosterSlots, computePosterGrid, slotHash, type Cell, type Tile } from './layout';
import './poster-wall.css';

/*
 * 液态玻璃光学参数（对应设计规范）：
 *  - 投影：控制卡片的体积感；
 *  - 模糊 + 提亮：模糊背后画面并提高饱和度、亮度，让玻璃通透；
 *  - 边缘折射：越靠近边缘背景向内偏移越多、中间保持平整，红光比蓝光偏折更多形成色散；
 *  - 着色：一层半透明颜色，浅色玻璃用白色 6%–22%，深色玻璃用 rgb(20 20 24) 16%–38%；
 *  - 边缘光：左上、右下各一道，再向内收一道（fresnel / rim / inner / reflection）；
 *  - 文字着色：浅色玻璃用深色字，深色玻璃用浅色字；按背后平均亮度 0.5 自动切换（见 glass-layer 的 adaptive）。
 *
 * 折射按「边宽 44px、边缘偏移 1.1 倍边宽、色散 ±15%」实现：bezel 模式，bendDepth 传 44px 的边宽，
 * refraction 传 1.1，dispersion 传 0.15（引擎里 split = dispersion * 0.2）。
 */
/** 边宽 44px 的折射；refraction=1.1 表示边缘偏移 = 1.1 × 边宽 */
const BEZEL = {
  bendMode: 'bezel' as const,
  bendDepth: 44,
  refraction: 1.1,
  dispersion: 0.15,
};
const GLASS_TINT_DARK = 'rgb(18 17 24)';
/** 玻璃着色浓度与背后模糊：略微压暗并模糊，文字/按钮更清晰（仍保持通透与折射） */
const GLASS_TINT_AMOUNT = 0.18;
const GLASS_BLUR = 10;

const TOOL_GLASS = {
  ...BEZEL,
  /* 微磨砂 + 轻着色（深色）：不再完全透明，保证文字与图标在花哨封面上也清晰可读 */
  tintColor: GLASS_TINT_DARK,
  saturation: 1.8,
  light: 1.06,
  rim: 0,
  rimWidth: 0,
  fresnel: 0,
  inner: 0,
  reflection: 0,
  caustic: 0,
  borderColor: '#ffffff',
  /* 与底栏一致：不要白色描边，只留玻璃本身的折射与高光 */
  borderAlpha: 0,
  borderWidth: 0,
  outlineColor: '#0b0a12',
  outlineAlpha: 0,
  shadow: 1.0,
  shadowSoftness: 1.1,
  shadowOffset: 1.0,
  /* 深色玻璃：rgb(20 20 24) 38%（上限），饱和度 160%，亮度 0.8，边缘光更亮一些 */
  dark: {
    tint: 0.28,
    borderColor: '#ffffff',
    borderAlpha: 0,
    outlineColor: '#000000',
    outlineAlpha: 0,
  },
};

const BAR_GLASS = {
  ...BEZEL,
  ...{ bendDepth: 44, refraction: 1.1, dispersion: 0.15 },
  tintColor: GLASS_TINT_DARK,
  saturation: 1.8,
  light: 1.06,
  rim: 1.2,
  rimWidth: 1.1,
  fresnel: 1.2,
  inner: 1.0,
  reflection: 1.05,
  caustic: 1.0,
  mirror: 1.1,
  borderColor: '#ffffff',
  /* 底栏不要白色描边：只留玻璃本身的折射与高光 */
  borderAlpha: 0,
  borderWidth: 1,
  outlineColor: '#0b0a12',
  outlineAlpha: 0.12,
  shadow: 1.15,
  shadowSoftness: 1.15,
  shadowOffset: 1.05,
  dark: {
    tint: 0.28,
    borderColor: '#ffffff',
    borderAlpha: 0,
    outlineColor: '#000000',
    outlineAlpha: 0.32,
  },
};

/**
 * 音质弹窗：与底栏同一套圆角、着色、模糊与阴影，但去掉所有边缘高光（rim / fresnel / inner /
 * reflection / caustic / outline）——小面板上这些边缘光会叠成一圈很粗的亮边，看起来像厚边框。
 */
const MENU_GLASS = {
  ...BAR_GLASS,
  rim: 0,
  rimWidth: 0,
  fresnel: 0,
  inner: 0,
  reflection: 0,
  caustic: 0,
  outlineAlpha: 0,
  dark: { ...BAR_GLASS.dark, outlineAlpha: 0 },
};

export interface PosterWallProps {
  /** 歌单标题（显示在左上角玻璃标题牌） */
  title: string;
  /** 歌单歌曲（按歌单顺序） */
  songs: Song[];
  currentSong: Song | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playMode: PlayMode;
  favoriteIds: Set<string>;
  /** 当前歌曲的歌词（App 已加载并完成字体地区转换） */
  lyricLines: LyricLine[];
  lyricLoading?: boolean;
  /** 歌词时间偏移（秒），与全屏歌词一致 */
  lyricOffset?: number;
  /** 播放倍速（逐字高亮的时间推进与全屏歌词一致） */
  playbackRate?: number;
  isFullscreen: boolean;
  onClose: () => void;
  onPlaySong: (song: Song, list: Song[]) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onSetPlayMode?: (mode: PlayMode) => void;
  onSetVolume: (v: number) => void;
  onToggleMute: () => void;
  onToggleFavorite: (song: Song) => void;
  onToggleFullscreen: () => void;
  /** 点击底栏当前歌曲封面：进入全屏歌词模式 */
  onOpenLyrics?: () => void;
  /** 当前播放音质（底栏右侧音质胶囊，与主播放条一致） */
  quality?: AudioQuality;
  onSelectQuality?: (quality: AudioQuality) => void;
}

type PosterLine = { text: string; time: number }

const LINE_SECONDS = 7.5;

/** 会话级歌词缓存：悬停过的歌曲歌词只取一次，再次打开画报无需等待 */
const lyricCache = new Map<string, PosterLine[]>();

function toPosterLines(lines?: LyricLine[] | null): PosterLine[] {
  if (!lines || !lines.length) return [];
  const out: PosterLine[] = [];
  for (const l of lines) {
    const text = (l.text || '').trim();
    if (text) out.push({ text, time: Number.isFinite(l.time) ? l.time : 0 });
  }
  return out;
}

function timedLineIndex(lines: ReadonlyArray<{ time: number }>, t: number): number {
  let idx = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time <= t + 0.25) idx = i;
    else break;
  }
  return idx;
}

/* ------------------------------ 封面拼贴块 ------------------------------ */

/** 正在播放的当前封面：当前句逐字高亮的实时歌词数据（与全屏歌词同一套参数） */
type TileKaraoke = {
  line: LyricLine;
  next?: LyricLine;
  lineKey: string;
  time: number;
  duration: number;
  playing: boolean;
  rate: number;
};

const CoverTile: React.FC<{
  song: Song
  tile: Tile
  index: number
  isCurrent: boolean
  /** 是否真的存在正在播放的歌曲（否则 2×2 大封面只是歌单首曲占位） */
  hasCurrent: boolean
  playing: boolean
  currentTime: number
  lines: PosterLine[]
  loading: boolean
  /** 仅当前歌曲会传入：封面歌词面板的当前句逐字点亮 */
  karaoke?: TileKaraoke | null
  onPick: (song: Song, tile: Tile) => void
  onHover: (song: Song) => void
}> = ({ song, tile, index, isCurrent, hasCurrent, playing, currentTime, lines, loading, karaoke, onPick, onHover }) => {
  const nowLabel = isCurrent ? (hasCurrent ? (playing ? '正在播放' : '已暂停') : '点击播放') : '';
  let active = 0;
  if (lines.length) {
    const timed = lines.some((l) => l.time > 0);
    if (isCurrent && timed) active = timedLineIndex(lines, currentTime);
    else active = Math.floor((currentTime + (index + 1) * 3.7 + 2) / LINE_SECONDS) % lines.length;
  }

  // 歌词面板只在悬停时可见：悬停时才启用逐字点亮，避免为看不见的面板空跑 rAF
  const [hovered, setHovered] = useState(false);
  const activeHostRef = useRef<HTMLElement | null>(null);
  useKaraokeLine({
    line: karaoke?.line ?? null,
    next: karaoke?.next ?? null,
    lineKey: karaoke?.lineKey ?? '',
    hostRef: activeHostRef,
    charSelector: '.pw-l-char',
    enabled: Boolean(karaoke && hovered),
    time: karaoke?.time ?? 0,
    playing: karaoke?.playing ?? false,
    duration: karaoke?.duration ?? 0,
    rate: karaoke?.rate ?? 1,
  });

  // ---- 歌词列表平滑滚动：换句时像全屏歌词一样滑到当前句（不重排、不整块闪现） ----
  const activeRef = useRef(active);
  activeRef.current = active;
  const lineRefs = useRef<Array<HTMLParagraphElement | null>>([]);
  const viewRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef(0);
  const scrollRafRef = useRef(0);
  const wasHoveredRef = useRef(false);

  const measureTarget = useCallback(() => {
    const view = viewRef.current;
    const track = trackRef.current;
    const el = lineRefs.current[activeRef.current];
    if (!view || !track || !el) return null;
    const target = el.offsetTop + el.offsetHeight / 2 - view.clientHeight / 2;
    const max = Math.max(0, track.scrollHeight - view.clientHeight);
    return Math.min(max, Math.max(0, target));
  }, []);

  const setOffset = useCallback((y: number) => {
    offsetRef.current = y;
    if (trackRef.current) trackRef.current.style.transform = `translate3d(0, ${-y}px, 0)`;
  }, []);

  useEffect(() => {
    if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = 0;
    const target = measureTarget();
    const animate = hovered && wasHoveredRef.current;
    wasHoveredRef.current = hovered;
    if (target === null) return;
    if (!animate) {
      setOffset(target);
      return;
    }
    const start = offsetRef.current;
    if (Math.abs(target - start) < 0.5) {
      setOffset(target);
      return;
    }
    // 与全屏歌词一致的 620ms 缓出滚动；每帧重测目标，兼容当前句字号过渡带来的行高变化
    const t0 = performance.now();
    const dur = 620;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 4);
      const cur = measureTarget() ?? target;
      setOffset(start + (cur - start) * eased);
      if (p < 1) scrollRafRef.current = requestAnimationFrame(step);
      else scrollRafRef.current = 0;
    };
    scrollRafRef.current = requestAnimationFrame(step);
  }, [active, hovered, lines.length, song.id, measureTarget, setOffset]);

  // 容器尺寸变化（窗口缩放等）时重新对齐当前句
  useEffect(() => {
    const view = viewRef.current;
    if (!view || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const target = measureTarget();
      if (target !== null) setOffset(target);
    });
    ro.observe(view);
    return () => ro.disconnect();
  }, [lines.length, measureTarget, setOffset]);

  useEffect(
    () => () => {
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    },
    []
  );

  return (
    <article
      className={`pw-tile${isCurrent ? ' is-current' : ''}${isCurrent && !playing ? ' is-paused' : ''}`}
      style={{
        gridColumn: `${tile.col + 1} / span ${tile.w}`,
        gridRow: `${tile.row + 1} / span ${tile.h}`,
        ['--d' as string]: `${Math.min(index * 20, 320)}ms`,
      }}
      onClick={() => onPick(song, tile)}
      onMouseEnter={() => {
        setHovered(true);
        onHover(song);
      }}
      onMouseLeave={() => setHovered(false)}
      title={isCurrent ? (playing ? '暂停' : '继续播放') : `播放《${song.title}》`}
    >
      <div className="pw-inner">
        <AlbumArt
          className="pw-cover"
          src={song.coverUrl}
          fallbackSrcs={song.coverUrls}
          seed={song.id || song.title}
          iconClassName="pw-cover-icon"
        />
        <div className="pw-veil" />
        <div className="pw-shade" />

        {isCurrent && (
          <div className="pw-now">
            <span className="pw-eq" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            {nowLabel}
          </div>
        )}

        <div className="pw-meta">
          <div className="pw-meta-title">{song.title || '未知歌曲'}</div>
          <div className="pw-meta-artist">{song.artist || '未知歌手'}</div>
        </div>

        <div className="pw-lyrics">
          <div className="pw-l-head">
            <span className="pw-l-dot" aria-hidden="true" />
            {isCurrent ? nowLabel : '♪ 歌词'} · {song.artist || '未知歌手'}
          </div>
          {loading && !lines.length ? (
            <div className="pw-l-lines" key="loading">
              <p className="pw-l-line is-active">歌词加载中…</p>
            </div>
          ) : lines.length ? (
            <div className="pw-l-view" ref={viewRef}>
              <div className="pw-l-track" ref={trackRef}>
                {lines.map((line, idx) => {
                  const isActive = idx === active;
                  const text = isActive && karaoke ? karaoke.line.text : line.text;
                  return (
                    <p
                      key={idx}
                      ref={(el) => {
                        lineRefs.current[idx] = el;
                        if (el && isActive) activeHostRef.current = el;
                      }}
                      className={`pw-l-line${isActive ? ' is-active' : ''}`}
                    >
                      {karaoke
                        ? Array.from(text).map((ch, ci) => (
                            <span key={ci} className="pw-l-char">
                              {ch}
                            </span>
                          ))
                        : text}
                    </p>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="pw-l-lines" key="empty">
              <p className="pw-l-line is-active">暂无歌词</p>
              <p className="pw-l-line">♪ 纯音乐，请欣赏</p>
            </div>
          )}
          <div className="pw-l-title">{song.title || '未知歌曲'}</div>
        </div>
      </div>
    </article>
  );
};

/* ------------------------------ 细滑轨 ------------------------------ */

const Rail: React.FC<{
  value: number
  onChange?: (v: number) => void
  /** 拖动结束时提交（进度条用：避免拖动过程中频繁 seek） */
  onCommit?: (v: number) => void
  className?: string
  label: string
  disabledKnob?: boolean
  disabled?: boolean
}> = ({ value, onChange, onCommit, className = '', label, disabledKnob, disabled }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [dragVal, setDragVal] = useState(0);
  const ratioAt = (clientX: number) => {
    const el = ref.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
  };
  const shown = dragging ? dragVal : value;
  return (
    <div
      ref={ref}
      className={`pw-rail${disabledKnob ? ' pw-rail-sm' : ''}${dragging ? ' is-drag' : ''}${disabled ? ' is-disabled' : ''} ${className}`}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(shown * 100)}
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const v = ratioAt(e.clientX);
        setDragging(true);
        setDragVal(v);
        if (!onCommit) onChange?.(v);
      }}
      onPointerMove={(e) => {
        if (!dragging || disabled) return;
        const v = ratioAt(e.clientX);
        setDragVal(v);
        if (!onCommit) onChange?.(v);
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        const v = ratioAt(e.clientX);
        setDragging(false);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        if (onCommit) onCommit(v);
        else onChange?.(v);
      }}
      onPointerCancel={() => {
        setDragging(false);
        if (onCommit) onCommit(dragVal);
      }}
    >
      <span className="pw-rail-fill" style={{ width: `${Math.round(Math.min(1, Math.max(0, shown)) * 1000) / 10}%` }} />
      <span className="pw-rail-knob" style={{ left: `${Math.round(Math.min(1, Math.max(0, shown)) * 1000) / 10}%` }} />
    </div>
  );
};

/* ------------------------------ 主组件 ------------------------------ */

export const PosterWall: React.FC<PosterWallProps> = ({
  songs,
  currentSong,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  playMode,
  favoriteIds,
  lyricLines,
  lyricLoading = false,
  lyricOffset = 0,
  playbackRate = 1,
  isFullscreen,
  onClose,
  onPlaySong,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onSetPlayMode,
  onSetVolume,
  onToggleMute,
  onToggleFavorite,
  onToggleFullscreen,
  onOpenLyrics,
  quality,
  onSelectQuality,
}) => {
  const [sz, setSz] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [seed, setSeed] = useState(7);
  /** 当前播放封面在巨大海报上的格子坐标（top-left）；null 时落在海报正中的初始位置 */
  const [heroCellRaw, setHeroCellRaw] = useState<Cell | null>(null);
  /** 首帧不做平移过渡，避免从 (0,0) 滑入；挂载完成后再开启「巨幅海报整体平移」动画 */
  const [panAnimated, setPanAnimated] = useState(false);
  const [lyricMap, setLyricMap] = useState<Record<string, PosterLine[]>>({});
  const [loadingIds, setLoadingIds] = useState<string[]>([]);
  const fetchingRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  /** 只有首次进入画报时播放拼贴入场动画；之后点击换歌 / 重排产生的磁贴直接显示，避免出现空缺 */
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setEntering(false), 1100);
    return () => window.clearTimeout(timer);
  }, []);
  // 入场动画只做轻微缩放 / 位移（磁贴始终 opacity:1，不再有模糊滤镜），这样玻璃层在打开的头几帧
  // 就能取到完整画报的封面、直接呈现液态玻璃，不再需要冻结画布或 CSS 白色毛玻璃兜底。

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const onResize = () => setSz({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setPanAnimated(true), 80);
    return () => window.clearTimeout(timer);
  }, []);

  // Esc 退出画报（捕获阶段拦截，避免同时触发主界面的退出全屏等快捷键）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  // 歌单歌曲 + 可能是歌单外正在播放的歌曲（作为 2×2 大封面）
  const pool = useMemo(() => {
    const seen = new Set<string>();
    const out: Song[] = [];
    for (const s of songs) {
      if (!s || seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
    }
    if (currentSong && !seen.has(currentSong.id)) out.unshift(currentSong);
    return out;
  }, [songs, currentSong]);

  // 进入画报后把整份歌单的封面全部预热到缓存：之后无论点击哪张封面、怎么重排，换上的图都能立刻显示
  useEffect(() => {
    const seen = new Set<string>();
    for (const s of pool) {
      if (!s.coverUrl || seen.has(s.coverUrl)) continue;
      seen.add(s.coverUrl);
      preloadAlbumArt(s.coverUrl);
    }
  }, [pool]);

  const songById = useMemo(() => {
    const m = new Map<string, Song>();
    for (const s of pool) m.set(s.id, s);
    return m;
  }, [pool]);

  /** 歌单内歌曲（去重，用于给海报上其余封面分配歌曲） */
  const listedSongs = useMemo(() => {
    const seen = new Set<string>();
    const out: Song[] = [];
    for (const s of songs) {
      if (!s || seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
    }
    return out;
  }, [songs]);

  // 正在播放的封面就是 2×2 大封面；没有正在播放的歌时，用歌单第一首作为大封面占位（点击即播放）
  const heroSong: Song | null = currentSong || listedSongs[0] || pool[0] || null;
  const heroId = heroSong?.id || '';

  const pg = useMemo(() => computePosterGrid(sz.w, sz.h), [sz]);

  const heroCell: Cell = useMemo(() => {
    const raw = heroCellRaw || { c: Math.floor((pg.minC + pg.maxC) / 2), r: Math.floor((pg.minR + pg.maxR) / 2) };
    return {
      c: Math.min(pg.maxC, Math.max(pg.minC, raw.c)),
      r: Math.min(pg.maxR, Math.max(pg.minR, raw.r)),
    };
  }, [heroCellRaw, pg]);

  // 整幅拼贴海报：只在 2×2 大封面所在位置局部重铺，其余封面保持不动
  const board = useMemo(() => buildPosterSlots(pg, heroCell, seed), [pg, heroCell, seed]);

  const layout: Tile[] = useMemo(() => {
    if (!heroId) return [];
    const out: Tile[] = [{ songId: heroId, col: board.hero.c, row: board.hero.r, w: 2, h: 2 }];
    // 正在播放的大封面只在 2×2 处出现一次；其余封面的歌曲从歌单里除它以外的歌里取
    const others = listedSongs.filter((s) => s.id !== heroId);
    const base = others.length ? others : listedSongs.length ? listedSongs : pool;
    // 以种子做稳定洗牌：同一种子下排列固定，换一种子就是另一套分配
    const order = base
      .map((song, i) => ({ song, k: slotHash(i * 13 + 1, i * 7 + 3, 1, 1, seed) }))
      .sort((a, b) => a.k - b.k)
      .map((it) => it.song);
    if (!order.length) return out;
    // 以 2×2 大封面为中心，按距离由近到远分配歌曲：离屏幕中心越近的格子越先拿到互不重复的歌，
    // 这样眼前一屏的封面不会出现重复；整幅海报上多出来的格子才会在很远处开始循环。
    const ranked = board.slots
      .map((s, idx) => ({
        s,
        idx,
        d: Math.abs(s.col + s.w / 2 - (board.hero.c + 1)) + Math.abs(s.row + s.h / 2 - (board.hero.r + 1)),
        h: slotHash(s.col, s.row, s.w, s.h, seed),
      }))
      .sort((a, b) => a.d - b.d || a.h - b.h);
    const assigned = new Array<string>(board.slots.length);
    ranked.forEach((it, rank) => {
      assigned[it.idx] = order[rank % order.length].id;
    });
    board.slots.forEach((s, idx) => {
      out.push({ songId: assigned[idx], col: s.col, row: s.row, w: s.w, h: s.h });
    });
    return out;
  }, [board, heroId, listedSongs, pool, seed]);

  // 屏幕作为海报上的一扇窗：把正在播放的 2×2 封面中心对齐到视口正中
  const panX = sz.w / 2 - (board.hero.c + 1) * pg.cell;
  const panY = sz.h / 2 - (board.hero.r + 1) * pg.cell;

  // 整幅画报平移（切换歌曲 / 点击封面）期间：底栏改用 CSS 毛玻璃跟随移动的背景，
  // 避免液态玻璃按 120ms 重取背景造成卡顿；停稳后再切回液态玻璃。
  // 停稳后先解冻玻璃（引擎在毛玻璃兜底「之下」重绘完成），再过 260ms 才撤掉毛玻璃兜底，
  // 两者有一段重叠：画布淡入时背后已有模糊底色，不会露出透明/旧帧的一闪。
  const panKey = `${Math.round(panX)}:${Math.round(panY)}`;
  const [panning, setPanning] = useState(false);
  const [glassFrozen, setGlassFrozen] = useState(false);
  const lastPanKey = useRef(panKey);
  useEffect(() => {
    if (lastPanKey.current === panKey) return;
    lastPanKey.current = panKey;
    setPanning(true);
    setGlassFrozen(true);
    const unfreeze = window.setTimeout(() => setGlassFrozen(false), 1000);
    const reveal = window.setTimeout(() => setPanning(false), 1260);
    return () => {
      window.clearTimeout(unfreeze);
      window.clearTimeout(reveal);
    };
  }, [panKey]);

  // 底栏音质胶囊：点击展开与主播放条一致的音质菜单
  const [qualityOpen, setQualityOpen] = useState(false);
  const qualityRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!qualityOpen) return;
    const onDown = (e: PointerEvent) => {
      if (qualityRef.current && !qualityRef.current.contains(e.target as Node)) setQualityOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQualityOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [qualityOpen]);

  const requestLyric = useCallback((song: Song) => {
    if (!song) return;
    const cached = lyricCache.get(song.id);
    if (cached) {
      setLyricMap((m) => (m[song.id] ? m : { ...m, [song.id]: cached }));
      return;
    }
    if (song.lyrics && song.lyrics.length) {
      const pl = toPosterLines(song.lyrics);
      lyricCache.set(song.id, pl);
      setLyricMap((m) => (m[song.id] ? m : { ...m, [song.id]: pl }));
      return;
    }
    if (fetchingRef.current.has(song.id)) return;
    fetchingRef.current.add(song.id);
    setLoadingIds((ids) => (ids.includes(song.id) ? ids : [...ids, song.id]));
    fetchLyric(song)
      .then((res) => {
        const pl = toPosterLines(res.lines);
        lyricCache.set(song.id, pl);
        if (mountedRef.current) setLyricMap((m) => ({ ...m, [song.id]: pl }));
      })
      .catch(() => {
        lyricCache.set(song.id, []);
        if (mountedRef.current) setLyricMap((m) => (m[song.id] ? m : { ...m, [song.id]: [] }));
      })
      .finally(() => {
        fetchingRef.current.delete(song.id);
        if (mountedRef.current) setLoadingIds((ids) => ids.filter((id) => id !== song.id));
      });
  }, []);

  const currentLines = useMemo(() => toPosterLines(lyricLines), [lyricLines]);

  const handlePick = useCallback(
    (song: Song, tile: Tile) => {
      if (currentSong && song.id === currentSong.id) {
        onTogglePlay();
        return;
      }
      // 点击哪张封面就播放哪首歌：这张封面变成 2×2 的「正在播放」大封面，整幅海报平移到以它为中心
      setHeroCellRaw({ c: tile.col, r: tile.row });
      onPlaySong(song, songs.length ? songs : pool);
    },
    [currentSong, onTogglePlay, onPlaySong, songs, pool]
  );

  const shuffleWall = () => {
    setSeed((s) => s + 1);
  };

  const playPause = () => {
    if (!currentSong) {
      const first = pool[0];
      if (first) onPlaySong(first, songs.length ? songs : pool);
      return;
    }
    onTogglePlay();
  };

  /** 与主播放条一致的播放模式按钮：按顺序循环「随机 → 单曲 → 列表 → 循环」，图标随模式变化 */
  const cycleMode = () => {
    const next: PlayMode =
      PLAY_MODE_ORDER[(PLAY_MODE_ORDER.indexOf(playMode) + 1) % PLAY_MODE_ORDER.length] || 'loop';
    if (onSetPlayMode) onSetPlayMode(next);
    else onTogglePlay();
  };

  const effectiveTime = currentTime + lyricOffset;
  /** 非空歌词行（引用原始 LyricLine，保留原始 text / words / duration，逐字节奏与全屏歌词一致） */
  const activeSource = useMemo(() => {
    const out: Array<{ time: number; line: LyricLine }> = [];
    for (const l of lyricLines || []) {
      if (!(l.text || '').trim()) continue;
      out.push({ time: Number.isFinite(l.time) ? l.time : 0, line: l });
    }
    return out;
  }, [lyricLines]);
  const activeInfo = useMemo(() => {
    if (!activeSource.length) return null;
    const timed = activeSource.some((l) => l.time > 0);
    const index = timed ? timedLineIndex(activeSource, effectiveTime) : 0;
    return { timed, index, current: activeSource[index], next: activeSource[index + 1] };
  }, [activeSource, effectiveTime]);
  const activeLyric = activeInfo?.current ?? null;
  const nextLyric = activeInfo?.next ?? null;
  /** 当前句原始文本（不 trim，保证逐字时间与全屏歌词一一对应） */
  const activeLyricText = activeLyric?.line.text || '';
  const lyricTimed = Boolean(activeInfo?.timed);
  const activeLyricKey = activeLyric
    ? `${currentSong?.id ?? ''}:${activeInfo?.index ?? -1}:${activeLyric.line.text}`
    : '';

  const liked = Boolean(currentSong && favoriteIds.has(currentSong.id));
  const ratio = currentSong && duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
  const barTitle = currentSong?.title || '未在播放';
  const barArtist = currentSong?.artist || '点击任意封面开始播放';
  /** 正在播放且拿到当前歌词句：底栏左侧显示当前歌词（去掉歌手行）；悬停正在播放的封面时 CSS 切回歌名 + 歌手 */
  const showLyricLine = Boolean(currentSong && isPlaying && activeLyricText);

  // ---- 底栏歌词逐字点亮（与全屏歌词同一套流水式高亮：连续前沿 + 柔边渐变 + 换句泛光） ----
  const lyricHostRef = useRef<HTMLDivElement>(null);
  useKaraokeLine({
    line: activeLyric?.line ?? null,
    next: nextLyric?.line ?? null,
    lineKey: activeLyricKey,
    hostRef: lyricHostRef,
    charSelector: '.pw-info-char',
    enabled: showLyricLine && lyricTimed,
    time: effectiveTime,
    playing: isPlaying,
    duration,
    rate: playbackRate,
  });

  return (
    <div className={`pw-app${entering ? ' is-entering' : ''}`} data-poster-wall>
      <div className="pw-wall">
        <div
          className="pw-board"
          style={{
            width: pg.cols * pg.cell,
            height: pg.rows * pg.cell,
            gridTemplateColumns: `repeat(${pg.cols}, ${pg.cell}px)`,
            gridTemplateRows: `repeat(${pg.rows}, ${pg.cell}px)`,
            transform: `translate3d(${panX}px, ${panY}px, 0)`,
            transition: panAnimated ? undefined : 'none',
          }}
        >
          {layout.map((tile, i) => {
            const song = songById.get(tile.songId);
            if (!song) return null;
            const isCurrent = tile.songId === heroId;
            const lines = isCurrent && currentLines.length ? currentLines : lyricMap[song.id] || [];
            const loading = isCurrent ? lyricLoading && !lines.length : loadingIds.includes(song.id);
            return (
              <CoverTile
                key={`${seed}-${tile.col}-${tile.row}`}
                song={song}
                tile={tile}
                index={i}
                isCurrent={isCurrent}
                hasCurrent={Boolean(currentSong)}
                playing={Boolean(currentSong) && isPlaying}
                currentTime={isCurrent ? effectiveTime : currentTime}
                lines={lines}
                loading={loading}
                karaoke={
                  isCurrent && lyricTimed && activeLyric
                    ? {
                        line: activeLyric.line,
                        next: nextLyric?.line,
                        lineKey: activeLyricKey,
                        time: effectiveTime,
                        duration,
                        playing: isPlaying,
                        rate: playbackRate,
                      }
                    : null
                }
                onPick={handlePick}
                onHover={requestLyric}
              />
            );
          })}
        </div>
      </div>

      <header className="pw-top">
        <button
          type="button"
          className="pw-tool pw-tool-round pw-back"
          data-glass-host
          onClick={onClose}
          title="返回"
          aria-label="返回"
        >
          <GlassLayer
            surface="liquid"
            material="clear"
            tint={GLASS_TINT_AMOUNT}
            blur={GLASS_BLUR}
            optics={TOOL_GLASS}
          />
          <ArrowLeft />
        </button>

        <div className="pw-tools">
          <button type="button" className="pw-tool" data-glass-host onClick={shuffleWall} title="随机重新拼接">
            <GlassLayer
              surface="liquid"
              material="clear"
              tint={GLASS_TINT_AMOUNT}
              blur={GLASS_BLUR}
              optics={TOOL_GLASS}
              />
            <Dices />
            <span>重新拼接</span>
          </button>
          <button
            type="button"
            className="pw-tool pw-tool-round"
            data-glass-host
            onClick={onToggleFullscreen}
            title={isFullscreen ? '退出全屏' : '全屏'}
            aria-label="全屏"
          >
            <GlassLayer
              surface="liquid"
              material="clear"
              tint={GLASS_TINT_AMOUNT}
              blur={GLASS_BLUR}
              optics={TOOL_GLASS}
              />
            {isFullscreen ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </header>

      {/* 切换歌曲时整幅画报在平移：底栏玻璃用 live 每帧重取背景，避免按 120ms 刷新造成卡顿 */}
      <div
        className={`pw-bar${showLyricLine ? ' is-lyric' : ''}${panning ? ' is-panning' : ''}`}
        data-glass-host
      >
        <GlassLayer
          surface="liquid"
          material="clear"
          tint={GLASS_TINT_AMOUNT}
          blur={GLASS_BLUR}
          optics={BAR_GLASS}
          pull={false}
          swell={false}
          frozen={glassFrozen}
        />
        <div className="pw-bar-veil" aria-hidden="true" />

        <div className="pw-bar-main">
          <div className="pw-now-card">
            <button
              type="button"
              className="pw-thumb-btn"
              onClick={onOpenLyrics}
              title="全屏歌词"
              aria-label="全屏歌词"
            >
              {currentSong?.coverUrl ? (
                <AlbumArt
                  className="pw-thumb"
                  src={currentSong.coverUrl}
                  fallbackSrcs={currentSong.coverUrls}
                  seed={currentSong.id}
                  iconClassName="pw-thumb-icon"
                />
              ) : (
                <div className="pw-thumb pw-thumb-empty" />
              )}
              <span className="pw-thumb-hover" aria-hidden="true">
                <Mic2 />
              </span>
            </button>
            <div className="pw-info">
              <div className="pw-info-normal">
                <div className="pw-info-title">{barTitle}</div>
                <div className="pw-info-artist">{barArtist}</div>
              </div>
              <div className="pw-info-lyric" ref={lyricHostRef} title={activeLyricText}>
                {Array.from(activeLyricText).map((ch, i) => (
                  <span key={i} className={`pw-info-char${lyricTimed ? '' : ' is-lit'}`}>
                    {ch}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* 与主界面播放条一致：控制按钮 + 进度条居中排列 */}
          <div className="pw-center">
          <div className="pw-controls">
            <button
              type="button"
              className={`pw-ctl pw-heart${liked ? ' is-liked' : ''}`}
              onClick={() => currentSong && onToggleFavorite(currentSong)}
              title={liked ? '取消喜欢' : '喜欢'}
              aria-label={liked ? '取消喜欢' : '喜欢'}
              aria-pressed={liked}
              disabled={!currentSong}
            >
              <Heart fill={liked ? 'currentColor' : 'none'} />
            </button>
            <button type="button" className="pw-ctl pw-skip" onClick={onPrev} title="上一首" aria-label="上一首">
              <SkipBack />
            </button>
            <button
              type="button"
              className="pw-play"
              onClick={playPause}
              title={currentSong && isPlaying ? '暂停' : '播放'}
              aria-label={currentSong && isPlaying ? '暂停' : '播放'}
            >
              {currentSong && isPlaying ? <Pause /> : <Play />}
            </button>
            <button type="button" className="pw-ctl pw-skip" onClick={onNext} title="下一首" aria-label="下一首">
              <SkipForward />
            </button>
            <button
              type="button"
              className={`pw-ctl pw-mode${playMode !== 'sequential' ? ' is-on' : ''}`}
              onClick={cycleMode}
              title={`播放模式：${PLAY_MODE_LABELS[playMode] || ''}（点击切换）`}
              aria-label="切换播放模式"
            >
              {playMode === 'shuffle' ? (
                <Shuffle />
              ) : playMode === 'one' ? (
                <Repeat1 />
              ) : playMode === 'sequential' ? (
                <ListOrdered />
              ) : (
                <Repeat />
              )}
            </button>
          </div>

          <div className="pw-bar-progress">
            <span className="pw-time">{formatTime(currentSong ? currentTime : 0)}</span>
            <Rail
              value={ratio}
              onCommit={(v) => {
                if (currentSong && duration > 0) onSeek(v * duration);
              }}
              label="播放进度"
              disabled={!currentSong || duration <= 0}
            />
            <span className="pw-time">{formatTime(currentSong ? duration : 0)}</span>
          </div>
          </div>

          <div className="pw-extra">
            {quality && (
              <div className="pw-quality" ref={qualityRef}>
                <button
                  type="button"
                  className={`pw-chip${qualityOpen ? ' is-open' : ''}`}
                  onClick={() => setQualityOpen((v) => !v)}
                  title="选择播放音质"
                  aria-haspopup="menu"
                  aria-expanded={qualityOpen}
                >
                  <span className={quality === 'high' || quality === 'flac' ? 'is-gold' : ''}>
                    {QUALITY_LABELS[quality]}
                  </span>
                </button>
                {qualityOpen && (
                  <div className="pw-quality-menu anim-pop" data-glass-host role="menu">
                    <GlassLayer
                      surface="liquid"
                      material="clear"
                      tint={GLASS_TINT_AMOUNT}
                      blur={GLASS_BLUR}
                      optics={MENU_GLASS}
                      pull={false}
                      swell={false}
                    />
                    <div className="pw-quality-head">播放音质</div>
                    {[...QUALITY_ORDER].reverse().map((q) => {
                      const active = quality === q;
                      return (
                        <button
                          key={q}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          className={`ly-menu-item pw-quality-item${active ? ' is-on' : ''}`}
                          onClick={() => {
                            setQualityOpen(false);
                            if (!active) onSelectQuality?.(q);
                          }}
                        >
                          <span className="pw-quality-label">{QUALITY_LABELS[q]}</span>
                          {active && <Check />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              className="pw-ctl"
              onClick={onToggleMute}
              onWheel={(e) => {
                // 仅在喇叭图标上滚动滚轮微调音量（音量条上滚动不响应，避免误触）
                const delta = e.deltaY < 0 ? 0.05 : -0.05;
                const base = muted ? 0 : volume;
                const next = Math.min(1, Math.max(0, Math.round((base + delta) * 100) / 100));
                onSetVolume(next);
              }}
              title={muted ? '取消静音（在图标上滚动滚轮可调音量）' : '静音（在图标上滚动滚轮可调音量）'}
              aria-label="静音"
            >
              {muted || volume === 0 ? (
                <VolumeX />
              ) : volume < 0.5 ? (
                <Volume1 />
              ) : (
                <Volume2 />
              )}
            </button>
            <Rail
              value={muted ? 0 : volume}
              onChange={(v) => onSetVolume(v)}
              className="pw-vol"
              label="音量"
              disabledKnob
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default PosterWall;
