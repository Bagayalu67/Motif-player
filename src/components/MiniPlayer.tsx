import React, { useEffect, useState } from 'react';
import { Maximize2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { MiniPlayerState } from '../types';
import { AlbumArt } from './AlbumArt';
import { formatTime } from '../utils/format';

/**
 * 迷你播放器窗口（独立透明置顶窗口，?win=mini）。
 * 主窗口通过 IPC 推送播放状态，本窗口只做展示并发送播放/切歌/收起指令。
 */
export const MiniPlayer: React.FC = () => {
  const [state, setState] = useState<MiniPlayerState | null>(null);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    let off: (() => void) | undefined;
    api
      .getMiniPlayerState?.()
      .then((res) => {
        if (res && res.state) setState(res.state);
      })
      .catch(() => undefined);
    off = api.onMiniState?.((next) => setState(next));
    return () => {
      if (off) off();
    };
  }, []);

  const send = (command: string) => window.electronAPI?.sendMiniCommand?.(command);
  const hasSong = Boolean(state && state.title);
  const duration = state?.duration || 0;
  const pct = hasSong && duration > 0 ? Math.min(100, Math.max(0, (state!.current / duration) * 100)) : 0;

  return (
    <div className="mini-root">
      <div className="lg lg-edge mini-card">
        <div className="relative w-[60px] h-[60px] shrink-0">
          <AlbumArt
            src={state?.coverUrl}
            fallbackSrcs={state?.coverUrls}
            seed={state?.songId || 'mini-empty'}
            className="w-full h-full rounded-[15px] ring-1 ring-white/15 cover-shadow"
            iconClassName="w-5 h-5"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-bold text-white truncate tracking-[-0.01em]" title={state?.title || '未在播放'}>
            {hasSong ? state!.title : '未在播放'}
          </div>
          <div className="text-[11.5px] text-white/48 truncate mt-0.5" title={state?.artist || ''}>
            {hasSong ? state!.artist || '未知艺人' : '在 Motify 中播放一首歌'}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <div className="mini-progress flex-1">
              <span style={{ width: `${pct}%` }} />
            </div>
            <span className="text-[9.5px] tabular-nums font-medium text-white/42 shrink-0">
              {formatTime(state?.current || 0)} / {formatTime(duration)}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-end justify-between self-stretch shrink-0">
          <div className="flex items-center gap-0.5">
            <button className="mini-tiny" onClick={() => send('show-main')} title="回到主界面">
              <Maximize2 className="w-[11px] h-[11px]" />
            </button>
            <button className="mini-tiny" onClick={() => send('close')} title="关闭迷你播放器">
              <X className="w-[12px] h-[12px]" />
            </button>
          </div>
          <div className="flex items-center gap-0.5">
            <button className="mini-btn" onClick={() => send('prev')} title="上一首">
              <SkipBack className="w-[14px] h-[14px] fill-current" />
            </button>
            <button
              className="mini-btn mini-btn-play"
              onClick={() => send('toggle-play')}
              title={state?.playing ? '暂停' : '播放'}
            >
              {state?.playing ? (
                <Pause className="w-[14px] h-[14px] fill-current" />
              ) : (
                <Play className="w-[14px] h-[14px] fill-current translate-x-[1px]" />
              )}
            </button>
            <button className="mini-btn" onClick={() => send('next')} title="下一首">
              <SkipForward className="w-[14px] h-[14px] fill-current" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
