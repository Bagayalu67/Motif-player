import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Disc3,
  Download,
  Gauge,
  Info,
  LayoutGrid,
  ListMusic,
  ListPlus,
  Share2,
  SlidersHorizontal,
  Timer,
  UserRound,
} from 'lucide-react';
import { Song } from '../../types';
import { EqualizerState } from '../../services/storage';
import { SleepTimerState } from '../../hooks/usePlayer';
import { useOverlaySpring } from '../../motion/useOverlaySpring';
import { MENU_ENTER, MENU_ENTER_SCALE, MENU_EXIT } from '../../motion/menus';

interface MoreMenuProps {
  open: boolean;
  song?: Song;
  playbackRate: number;
  sleepTimer: SleepTimerState;
  equalizer: EqualizerState;
  onOpenArtist: () => void;
  onOpenAlbum: () => void;
  /** 全屏歌词页「更多」菜单：打开音乐画报 */
  onOpenPoster?: () => void;
  /** 全屏歌词页「更多」菜单：打开播放队列 */
  onOpenQueue?: () => void;
  onOpenAddPlaylist: () => void;
  onOpenShare: () => void;
  onDownload?: () => void;
  onOpenEqualizer: () => void;
  onOpenInfo: () => void;
  onSetPlaybackRate: (rate: number) => void;
  onSetSleepTimer: (input: number | 'end' | null) => void;
  view?: 'main' | 'rate' | 'timer';
  onViewChange?: (view: 'main' | 'rate' | 'timer') => void;
}

const RATES = [0.75, 1, 1.25, 1.5, 2];
const TIMERS: Array<{ value: number | 'end' | null; label: string }> = [
  { value: null, label: '关闭定时' },
  { value: 15, label: '15 分钟后' },
  { value: 30, label: '30 分钟后' },
  { value: 45, label: '45 分钟后' },
  { value: 60, label: '60 分钟后' },
  { value: 'end', label: '播完当前歌曲后' },
];

function rateLabel(rate: number) {
  return `${rate === 1 ? '1.0' : rate}×`;
}

function timerSummary(timer: SleepTimerState) {
  if (timer.mode === 'end') return '当前歌曲结束后';
  if (timer.mode === 'minutes' && timer.endsAt) {
    const mins = Math.max(1, Math.ceil((timer.endsAt - Date.now()) / 60000));
    return `${mins} 分钟后`;
  }
  return '';
}

export const MoreMenu: React.FC<MoreMenuProps> = ({
  open,
  song,
  playbackRate,
  sleepTimer,
  equalizer,
  onOpenArtist,
  onOpenAlbum,
  onOpenPoster,
  onOpenQueue,
  onOpenAddPlaylist,
  onOpenShare,
  onDownload,
  onOpenEqualizer,
  onOpenInfo,
  onSetPlaybackRate,
  onSetSleepTimer,
  view: viewProp,
  onViewChange,
}) => {
  const [innerView, setInnerView] = useState<'main' | 'rate' | 'timer'>('main');
  const view = viewProp ?? innerView;
  const setView = (v: 'main' | 'rate' | 'timer') => {
    setInnerView(v);
    onViewChange?.(v);
  };
  // 从「更多」按钮（菜单右下角）按安卓菜单的展开曲线铺开，关闭时沿原路缩回
  const { mounted, ref } = useOverlaySpring(open, {
    curve: MENU_ENTER,
    exitCurve: MENU_EXIT,
    enterScale: MENU_ENTER_SCALE,
    origin: '100% 100%',
  });

  useEffect(() => {
    if (open) {
      setInnerView('main');
      onViewChange?.('main');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!mounted) return null;

  const timerText = timerSummary(sleepTimer);
  const rateText = `${rateLabel(playbackRate)}`;

  return (
    <div ref={ref} className="ly-menu rounded-[22px] w-[262px] p-1.5 select-none" role="menu">
      {view === 'main' && (
        <div className="flex flex-col">
          <button className="ly-menu-item" onClick={onOpenArtist} disabled={!song}>
            <UserRound className="w-[18px] h-[18px] opacity-80" />
            前往艺人
          </button>
          <button className="ly-menu-item" onClick={onOpenAlbum} disabled={!song}>
            <Disc3 className="w-[18px] h-[18px] opacity-80" />
            前往专辑
          </button>
          {onOpenPoster && (
            <button className="ly-menu-item" onClick={onOpenPoster} disabled={!song}>
              <LayoutGrid className="w-[18px] h-[18px] opacity-80" />
              音乐画报
            </button>
          )}
          {onOpenQueue && (
            <button className="ly-menu-item" onClick={onOpenQueue}>
              <ListMusic className="w-[18px] h-[18px] opacity-80" />
              播放队列
            </button>
          )}
          <button className="ly-menu-item" onClick={onOpenAddPlaylist} disabled={!song}>
            <ListPlus className="w-[18px] h-[18px] opacity-80" />
            添加至歌单
          </button>
          <button className="ly-menu-item" onClick={onOpenShare} disabled={!song}>
            <Share2 className="w-[18px] h-[18px] opacity-80" />
            分享歌词
          </button>
          <button className="ly-menu-item" onClick={onDownload} disabled={!song || !onDownload}>
            <Download className="w-[18px] h-[18px] opacity-80" />
            下载到本地
          </button>
          <div className="ly-menu-sep" />
          <button className="ly-menu-item" onClick={onOpenEqualizer}>
            <SlidersHorizontal className="w-[18px] h-[18px] opacity-80" />
            <span className="flex-1">均衡器</span>
            {equalizer.enabled && <span className="text-[11.5px] font-semibold text-white/50">已开启</span>}
          </button>
          <button className="ly-menu-item" onClick={() => setView('rate')}>
            <Gauge className="w-[18px] h-[18px] opacity-80" />
            <span className="flex-1">倍速播放</span>
            <span className="text-[11.5px] font-semibold text-white/50 tabular-nums">{rateText}</span>
          </button>
          <button className="ly-menu-item" onClick={() => setView('timer')}>
            <Timer className="w-[18px] h-[18px] opacity-80" />
            <span className="flex-1">定时关闭</span>
            {timerText && <span className="text-[11.5px] font-semibold text-white/50">{timerText}</span>}
          </button>
          <button className="ly-menu-item" onClick={onOpenInfo} disabled={!song}>
            <Info className="w-[18px] h-[18px] opacity-80" />
            歌曲信息
          </button>
        </div>
      )}

      {view === 'rate' && (
        <div className="flex flex-col">
          <button className="ly-menu-item !h-9 text-white/60" onClick={() => setView('main')}>
            <ArrowLeft className="w-4 h-4" />
            倍速播放
          </button>
          <div className="ly-menu-sep !my-1" />
          {RATES.map((r) => {
            const active = Math.abs(playbackRate - r) < 0.01;
            return (
              <button
                key={r}
                className={`ly-menu-item ${active ? 'is-on' : ''}`}
                onClick={() => {
                  onSetPlaybackRate(r);
                  setView('main');
                }}
              >
                <span className="flex-1 tabular-nums">{r === 1 ? '1.0× 正常' : `${r}×`}</span>
                {active && <Check className="w-4 h-4" />}
              </button>
            );
          })}
        </div>
      )}

      {view === 'timer' && (
        <div className="flex flex-col">
          <button className="ly-menu-item !h-9 text-white/60" onClick={() => setView('main')}>
            <ArrowLeft className="w-4 h-4" />
            定时关闭
          </button>
          <div className="ly-menu-sep !my-1" />
          {TIMERS.map((t) => {
            const active =
              (t.value === null && sleepTimer.mode === 'off') ||
              (t.value === 'end' && sleepTimer.mode === 'end') ||
              (typeof t.value === 'number' && sleepTimer.mode === 'minutes' && sleepTimer.minutes === t.value);
            return (
              <button
                key={String(t.value)}
                className={`ly-menu-item ${active ? 'is-on' : ''}`}
                onClick={() => {
                  onSetSleepTimer(t.value);
                  setView('main');
                }}
              >
                <span className="flex-1">{t.label}</span>
                {active && <Check className="w-4 h-4" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
