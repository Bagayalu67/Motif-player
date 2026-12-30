import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { TaskbarLyricsState } from '../types';
import { AlbumArt } from './AlbumArt';

/**
 * 状态栏歌词（屏幕左下角 / 任务栏条带内的独立置顶小窗，?win=taskbar）。
 * 窗口高度跟随系统任务栏高度，模块严格落在任务栏内；主窗口推送播放状态与当前歌词，
 * 本窗口只负责展示并发送切歌 / 暂停 / 拖动进度指令。
 */
export const TaskbarLyrics: React.FC = () => {
  const [state, setState] = useState<TaskbarLyricsState | null>(null);
  const [dragging, setDragging] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    let off: (() => void) | undefined;
    api
      .getTaskbarLyricsState?.()
      .then((res) => {
        if (res && res.state) setState(res.state);
      })
      .catch(() => undefined);
    off = api.onTaskbarState?.((next) => setState(next));
    return () => {
      if (off) off();
    };
  }, []);

  const send = (command: string) => window.electronAPI?.sendTaskbarCommand?.(command);
  const hasSong = Boolean(state && state.title);
  const duration = state?.duration || 0;
  const current = state?.current || 0;
  const pct = hasSong && duration > 0 ? Math.min(100, Math.max(0, (current / duration) * 100)) : 0;

  const seekAt = (clientX: number) => {
    const el = barRef.current;
    if (!el || !duration) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    send(`seek:${(ratio * duration).toFixed(2)}`);
  };

  const lyricLine = hasSong ? state?.lyric || '' : '';
  const placeholder = !hasSong
    ? '在 Motify 中播放歌曲，这里会显示歌词'
    : state?.hasLyrics
      ? '♪ ♪ ♪'
      : '暂无歌词';

  return (
    <div className="tb-root">
      <div className="tb-card">
        <AlbumArt
          src={state?.coverUrl}
          fallbackSrcs={state?.coverUrls}
          seed={state?.songId || 'taskbar-empty'}
          className="w-[30px] h-[30px] rounded-[8px] ring-1 ring-white/15 cover-shadow shrink-0"
          iconClassName="w-3.5 h-3.5"
        />

        <div className="tb-mid">
          <div className="tb-head">
            <span className="tb-title" title={hasSong ? state?.title : '未在播放'}>
              {hasSong ? state?.title : '未在播放'}
            </span>
            {hasSong && state?.artist ? (
              <span className="tb-artist" title={state.artist}>
                {state.artist}
              </span>
            ) : null}
          </div>
          <div className="tb-lyric-row">
            <span className={`tb-lyric ${lyricLine ? 'is-active' : ''}`} title={lyricLine || placeholder}>
              {lyricLine || placeholder}
            </span>
          </div>
        </div>

        <div className="tb-controls">
          <button className="tb-btn" onClick={() => send('prev')} title="上一首">
            <SkipBack className="w-3 h-3 fill-current" />
          </button>
          <button
            className="tb-play"
            onClick={() => send('toggle-play')}
            title={state?.playing ? '暂停' : '播放'}
          >
            {state?.playing ? (
              <Pause className="w-[11px] h-[11px] fill-current" />
            ) : (
              <Play className="w-[11px] h-[11px] fill-current translate-x-[1px]" />
            )}
          </button>
          <button className="tb-btn" onClick={() => send('next')} title="下一首">
            <SkipForward className="w-3 h-3 fill-current" />
          </button>
        </div>

        {/* 贴底的细进度条：悬停略微加粗，支持点击 / 拖动定位 */}
        <div
          ref={barRef}
          className={`tb-progress ${duration > 0 ? 'is-seekable' : ''} ${dragging ? 'is-dragging' : ''}`}
          onPointerDown={(e) => {
            if (!duration) return;
            draggingRef.current = true;
            setDragging(true);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch (err) {
              /* ignore */
            }
            seekAt(e.clientX);
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) seekAt(e.clientX);
          }}
          onPointerUp={(e) => {
            draggingRef.current = false;
            setDragging(false);
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch (err) {
              /* ignore */
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
            setDragging(false);
          }}
          title={duration > 0 ? '点击或拖动调整播放进度' : '播放进度'}
        >
          <span className="tb-progress-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
};
