import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useOverlaySpring } from '../motion/useOverlaySpring';
import { MENU_ENTER, MENU_ENTER_SCALE, MENU_EXIT } from '../motion/menus';
import {
  Captions,
  Check,
  Heart,
  ListMusic,
  ListOrdered,
  Loader2,
  Mic2,
  Pause,
  PictureInPicture2,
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
import { AudioQuality, LyricLine, QUALITY_LABELS, QUALITY_ORDER, Song } from '../types';
import { PLAY_MODE_LABELS, PLAY_MODE_ORDER } from '../hooks/usePlayer';
import type { PlayMode } from '../hooks/usePlayer';
import { AlbumArt } from './AlbumArt';
import { ProgressMarker, Slider } from './Slider';
import { formatTime } from '../utils/format';
import { registerSong } from './SongList';
import { Overlay } from './Overlay';

interface PlayerBarProps {
  song?: Song;
  isPlaying: boolean;
  isLoading?: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playMode: PlayMode;
  isFavorite: boolean;
  quality: AudioQuality;
  queueOpen: boolean;
  desktopLyricsOpen?: boolean;
  miniOpen?: boolean;
  lyrics?: LyricLine[];
  lyricOffset?: number;
  /** 进度条上方的高潮节点 */
  markers?: ProgressMarker[];
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  onToggleFavorite: () => void;
  onCyclePlayMode: () => void;
  onSelectQuality?: (quality: AudioQuality) => void;
  onToast?: (message: string) => void;
  onOpenLyrics: () => void;
  onToggleQueue: () => void;
  onCycleQuality: () => void;
  onToggleDesktopLyrics?: () => void;
  onToggleMiniPlayer?: () => void;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({
  song,
  isPlaying,
  isLoading,
  currentTime,
  duration,
  volume,
  muted,
  playMode,
  isFavorite,
  quality,
  queueOpen,
  desktopLyricsOpen,
  miniOpen,
  lyrics,
  lyricOffset = 0,
  markers,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleFavorite,
  onCyclePlayMode,
  onSelectQuality,
  onToast,
  onOpenLyrics,
  onToggleQueue,
  onCycleQuality,
  onToggleDesktopLyrics,
  onToggleMiniPlayer,
}) => {
  // 登记当前歌曲，播放条封面/标题区域的右键菜单（全局 data-song-id）可直接取回完整对象
  if (song) registerSong(song);
  const qLabel = QUALITY_LABELS[quality];
  // 音质：点击弹出可选档位菜单（不再点一下切换一档）
  const [qualityOpen, setQualityOpen] = useState(false);
  const qualityWrapRef = useRef<HTMLDivElement | null>(null);
  // 音质菜单：从胶囊正上方按安卓菜单的展开曲线铺开（原点 75% 100%），关闭时沿原路缩回
  const { mounted: qualityMounted, ref: qualityMenuRef } = useOverlaySpring(qualityOpen, {
    curve: MENU_ENTER,
    exitCurve: MENU_EXIT,
    enterScale: MENU_ENTER_SCALE,
    origin: '75% 100%',
  });
  // 音质菜单渲染到顶层弹层宿主（fixed 定位，锚在音质胶囊正上方），这样菜单自身能把背后重叠的背景模糊掉
  const [qualityMenuPos, setQualityMenuPos] = useState<{ right: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    if (!qualityOpen) return;
    const update = () => {
      const r = qualityWrapRef.current?.getBoundingClientRect();
      if (!r) return;
      setQualityMenuPos({ right: Math.max(8, window.innerWidth - r.right), bottom: Math.max(8, window.innerHeight - r.top + 10) });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [qualityOpen]);
  useEffect(() => {
    if (!qualityOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (t && (qualityWrapRef.current?.contains(t) || qualityMenuRef.current?.contains(t))) return;
      setQualityOpen(false);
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
  const hoverLabelFor = (t: number) => {
    let line: LyricLine | undefined;
    const probe = t + lyricOffset + 0.25;
    for (const l of lyrics || []) {
      if (l.time <= probe) line = l;
      else break;
    }
    const inClimax = (markers || []).some((m) => t >= m.time && (m.end === undefined || t <= m.end));
    return `${formatTime(t)}${inClimax ? ' · 高潮' : ''}${line ? ` · ${line.text}` : ''}`;
  };
  return (
    <div className="shrink-0 lg lg-player rounded-[10px] h-[84px] px-3 flex items-center gap-5">
        {/* Track info */}
        <div className="flex items-center gap-3 w-[326px] shrink-0 min-w-0">
          <button
            onClick={onOpenLyrics}
            data-song-id={song?.id}
            data-player-cover
            className="relative shrink-0 group"
            title="打开歌词"
          >
            <AlbumArt
              src={song?.coverUrl}
              fallbackSrcs={song?.coverUrls}
              seed={song?.id || 'empty'}
              className="w-[50px] h-[50px] rounded-[10px] ring-1 ring-white/10 cover-shadow"
              iconClassName="w-5 h-5"
            />
            <div className="keep-white absolute inset-0 rounded-[10px] bg-black/35 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
              <Mic2 className="w-4 h-4 text-white" />
            </div>
          </button>
          <div data-song-id={song?.id} className="min-w-0 max-w-[170px]">
            <div className="text-[14.5px] font-bold text-white truncate tracking-[-0.01em]">
              {song ? song.title : '未在播放'}
            </div>
            <div className="text-[12.5px] text-white/50 truncate mt-0.5">
              {song ? song.artist : '选择一首歌开始沉浸聆听'}
            </div>
          </div>
        </div>

        {/* Controls + progress */}
        <div className="flex-1 min-w-0 flex flex-col items-center gap-[7px]">
          <div className="flex items-center gap-3">
            {/* 爱心放在上一首左侧，与右侧播放模式按钮对称；左右两侧等宽，播放键仍精确居中于播放条 */}
            {song ? (
              <button
                onClick={onToggleFavorite}
                className={`icon-btn w-8 h-8 shrink-0 ${isFavorite ? 'is-on !text-[#ff8898]' : '!text-white/55'}`}
                title={isFavorite ? '取消喜爱' : '添加到喜爱'}
              >
                <Heart className={`w-[17px] h-[17px] ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            ) : (
              <span aria-hidden className="w-8 h-8 shrink-0" />
            )}
            <button onClick={onPrev} className="icon-btn w-9 h-9 !text-white/90" title="上一首">
              <SkipBack className="w-[19px] h-[19px] fill-current" />
            </button>
            <button
              onClick={onTogglePlay}
              className="btn-play w-[38px] h-[38px] rounded-full flex items-center justify-center shrink-0"
              title={isPlaying ? '暂停' : '播放'}
            >
              {isLoading ? (
                <Loader2 className="w-[17px] h-[17px] animate-spin" />
              ) : (
                <span className="relative inline-flex w-[16px] h-[16px] items-center justify-center">
                  <Pause
                    className={`absolute inset-0 m-auto w-[16px] h-[16px] fill-current transition-[opacity,transform] duration-200 ease-out ${
                      isPlaying ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-50 rotate-90'
                    }`}
                  />
                  <Play
                    className={`absolute inset-0 m-auto w-[16px] h-[16px] fill-current translate-x-[1px] transition-[opacity,transform] duration-200 ease-out ${
                      isPlaying ? 'opacity-0 scale-50 -rotate-90' : 'opacity-100 scale-100 rotate-0'
                    }`}
                  />
                </span>
              )}
            </button>
            <button onClick={onNext} className="icon-btn w-9 h-9 !text-white/90" title="下一首">
              <SkipForward className="w-[19px] h-[19px] fill-current" />
            </button>
            <button
              onClick={() => {
                const nextMode = PLAY_MODE_ORDER[(PLAY_MODE_ORDER.indexOf(playMode) + 1) % PLAY_MODE_ORDER.length];
                onCyclePlayMode();
                onToast?.(`播放模式：${PLAY_MODE_LABELS[nextMode]}`);
              }}
              className={`relative icon-btn w-8 h-8 ${playMode !== 'sequential' ? 'is-on' : ''}`}
              title={`播放模式：${PLAY_MODE_LABELS[playMode]}（点击切换）`}
            >
              {playMode === 'shuffle' ? (
                <Shuffle className="w-[17px] h-[17px]" />
              ) : playMode === 'one' ? (
                <Repeat1 className="w-[17px] h-[17px]" />
              ) : playMode === 'sequential' ? (
                <ListOrdered className="w-[17px] h-[17px]" />
              ) : (
                <Repeat className="w-[17px] h-[17px]" />
              )}
            </button>
          </div>

          <div className="w-full max-w-[520px] flex items-center gap-2.5">
            <span className="text-[11px] tabular-nums font-medium text-white/50 w-9 text-right">
              {formatTime(currentTime)}
            </span>
            <Slider
              value={currentTime}
              max={duration || 1}
              onChange={onSeek}
              getHoverLabel={hoverLabelFor}
              markers={markers}
              className="flex-1 h-5"
              ariaLabel="播放进度"
            />
            <span className="text-[11px] tabular-nums font-medium text-white/50 w-9">{formatTime(duration)}</span>
          </div>
        </div>

        {/* Right tools */}
        <div className="flex items-center justify-end gap-1 w-[326px] shrink-0">
          <div ref={qualityWrapRef} className="relative mr-1.5">
            <button
              onClick={() => setQualityOpen((v) => !v)}
              className={`chip h-7 px-2.5 text-[11.5px] transition ${qualityOpen ? '!bg-white/18 !text-white' : ''}`}
              title="选择播放音质"
              aria-haspopup="menu"
              aria-expanded={qualityOpen}
            >
              <span className={quality === 'high' || quality === 'flac' ? 'text-amber-200' : ''}>{qLabel}</span>
            </button>
            {qualityMounted && qualityMenuPos && (
              <Overlay>
              <div
                ref={qualityMenuRef}
                role="menu"
                className="ly-menu fixed z-50 w-[176px] rounded-[16px] p-1.5"
                style={
                  {
                    right: qualityMenuPos.right,
                    bottom: qualityMenuPos.bottom,
                  } as React.CSSProperties
                }
              >
                <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold text-white/40">播放音质</div>
                {[...QUALITY_ORDER].reverse().map((q) => {
                  const active = quality === q;
                  return (
                    <button
                      key={q}
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        setQualityOpen(false);
                        if (!active) {
                          if (onSelectQuality) onSelectQuality(q);
                          else onCycleQuality();
                        }
                      }}
                      className={`ly-menu-item !h-9 !text-[13px] ${active ? 'is-on' : ''}`}
                    >
                      <span className="flex-1">{QUALITY_LABELS[q]}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#ff6b80] shrink-0" />}
                    </button>
                  );
                })}
              </div>
              </Overlay>
            )}
          </div>
          {onToggleDesktopLyrics && (
            <button
              onClick={onToggleDesktopLyrics}
              className={`icon-btn w-8 h-8 ${desktopLyricsOpen ? 'is-on' : ''}`}
              title={desktopLyricsOpen ? '关闭桌面歌词' : '桌面歌词'}
            >
              <Captions className="w-[18px] h-[18px]" />
            </button>
          )}
          {onToggleMiniPlayer && (
            <button
              onClick={onToggleMiniPlayer}
              className={`icon-btn w-8 h-8 ${miniOpen ? 'is-on' : ''}`}
              title={miniOpen ? '关闭迷你播放器' : '迷你播放器'}
            >
              <PictureInPicture2 className="w-[17px] h-[17px]" />
            </button>
          )}
          <button
            onClick={onToggleQueue}
            className={`icon-btn w-8 h-8 ${queueOpen ? 'is-on !text-white' : ''}`}
            title="播放队列"
          >
            <ListMusic className="w-[18px] h-[18px]" />
          </button>
          {/* 仅喇叭图标支持滚轮微调音量，音量条上滚动不响应，避免误触 */}
          <div className="flex items-center gap-1 shrink-0 ml-1.5">
            <button
              onClick={onToggleMute}
              onWheel={(e) => {
                const delta = e.deltaY < 0 ? 0.05 : -0.05;
                const base = muted ? 0 : volume;
                const next = Math.min(1, Math.max(0, Math.round((base + delta) * 100) / 100));
                onVolumeChange(next);
              }}
              className="icon-btn w-8 h-8"
              title={muted ? '取消静音（在图标上滚动滚轮可调音量）' : '静音（在图标上滚动滚轮可调音量）'}
            >
              {muted || volume === 0 ? (
                <VolumeX className="w-[17px] h-[17px]" />
              ) : volume < 0.5 ? (
                <Volume1 className="w-[17px] h-[17px]" />
              ) : (
                <Volume2 className="w-[17px] h-[17px]" />
              )}
            </button>
            <Slider
              value={muted ? 0 : volume}
              max={1}
              onChange={onVolumeChange}
              className="w-[56px] h-5"
              ariaLabel="音量"
            />
          </div>
        </div>
    </div>
  );
};
