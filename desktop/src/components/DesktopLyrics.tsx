import React, { useEffect, useState } from 'react';
import {
  Lock,
  LockOpen,
  MousePointerBan,
  Pause,
  Play,
  Rows2,
  Rows3,
  Settings,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { DesktopLyricsCommand, DesktopLyricsConfig, DesktopLyricsState } from '../types';

const DEFAULT_CONFIG: DesktopLyricsConfig = { mode: 'double', locked: false, mouseThrough: false };

/**
 * 桌面歌词窗口（独立透明置顶窗口，?win=lyrics）。
 * 主窗口通过 IPC 推送当前歌词行，本窗口只负责展示与发送播放/切歌指令。
 * 支持：单行 / 双行切换、锁定位置、鼠标穿透、记住多显示器位置（由主进程持久化）。
 */
export const DesktopLyrics: React.FC = () => {
  const [state, setState] = useState<DesktopLyricsState | null>(null);
  const [config, setConfigState] = useState<DesktopLyricsConfig>(DEFAULT_CONFIG);
  const [hover, setHover] = useState(false);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    let off: (() => void) | undefined;
    let offConfig: (() => void) | undefined;
    api
      .getDesktopLyricsState?.()
      .then((res) => {
        if (res && res.state) setState(res.state);
      })
      .catch(() => undefined);
    api
      .getDesktopLyricsConfig?.()
      .then((cfg) => {
        if (cfg) setConfigState({ ...DEFAULT_CONFIG, ...cfg });
      })
      .catch(() => undefined);
    off = api.onLyricsState?.((next) => setState(next));
    offConfig = api.onLyricsConfig?.((next) => setConfigState({ ...DEFAULT_CONFIG, ...next }));
    return () => {
      if (off) off();
      if (offConfig) offConfig();
    };
  }, []);

  const updateConfig = (patch: Partial<DesktopLyricsConfig>) => {
    setConfigState((prev) => ({ ...prev, ...patch }));
    window.electronAPI
      ?.setDesktopLyricsConfig?.(patch)
      .then((cfg) => {
        if (cfg) setConfigState({ ...DEFAULT_CONFIG, ...cfg });
      })
      .catch(() => undefined);
  };

  const sendCommand = (cmd: DesktopLyricsCommand) => {
    window.electronAPI?.sendLyricsCommand?.(cmd);
  };

  const closeWindow = () => {
    window.electronAPI?.toggleDesktopLyrics?.().catch(() => undefined);
  };

  const hasSong = Boolean(state && state.title);
  const single = config.mode === 'single';
  const primary = state?.current || state?.title || '';
  const secondary = state?.translation || state?.next || '';

  return (
    <div
      data-dl-root
      data-mode={config.mode}
      data-locked={config.locked ? '1' : '0'}
      className={`desktop-lyrics-root ${config.locked ? 'is-locked' : ''}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        className="relative flex flex-col items-center justify-center w-full h-full px-10 text-center"
        style={{
          background: hasSong ? 'linear-gradient(180deg, rgba(8,8,12,0.20), rgba(8,8,12,0.08))' : 'transparent',
          borderRadius: 28,
        }}
      >
        {!hasSong ? (
          <div className={`${single ? 'text-[16px]' : 'text-[19px]'} font-semibold text-white/70 text-shadow-soft`}>
            {state ? '这首歌暂时没有歌词' : '在 Motify 中播放歌曲，桌面歌词会显示在这里'}
          </div>
        ) : (
          <>
            <div
              className={`${single ? 'text-[38px]' : 'text-[34px]'} leading-[1.25] font-extrabold tracking-[-0.02em] text-white text-shadow-soft max-w-full whitespace-nowrap overflow-hidden text-ellipsis`}
              style={{ textShadow: '0 2px 14px rgba(0,0,0,0.75), 0 0 2px rgba(0,0,0,0.9)' }}
            >
              {primary}
            </div>
            {!single && secondary && (
              <div
                className="mt-1.5 text-[19px] font-medium text-white/78 truncate max-w-full"
                style={{ textShadow: '0 1px 10px rgba(0,0,0,0.7)' }}
              >
                {secondary}
              </div>
            )}
          </>
        )}

        {/* 悬停控制条（锁定时只保留解锁按钮） */}
        <div
          className={`absolute top-2.5 right-3 flex items-center gap-1.5 transition-opacity duration-200 ${
            hover ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {config.locked ? (
            <button
              type="button"
              data-dl-unlock
              className="dl-btn is-active"
              onClick={() => updateConfig({ locked: false })}
              title="解锁桌面歌词（解除位置锁定）"
            >
              <LockOpen className="w-[14px] h-[14px]" />
            </button>
          ) : (
            <>
              <span className="mr-1 max-w-[200px] truncate text-[11px] font-semibold text-white/55">
                {hasSong ? `${state?.title}${state?.artist ? ` · ${state?.artist}` : ''}` : '桌面歌词'}
              </span>
              <button className="dl-btn" onClick={() => sendCommand('prev')} title="上一首">
                <SkipBack className="w-[14px] h-[14px] fill-current" />
              </button>
              <button className="dl-btn" onClick={() => sendCommand('toggle-play')} title={state?.playing ? '暂停' : '播放'}>
                {state?.playing ? <Pause className="w-[14px] h-[14px] fill-current" /> : <Play className="w-[14px] h-[14px] fill-current" />}
              </button>
              <button className="dl-btn" onClick={() => sendCommand('next')} title="下一首">
                <SkipForward className="w-[14px] h-[14px] fill-current" />
              </button>
              <button
                type="button"
                data-dl-mode
                className="dl-btn"
                onClick={() => updateConfig({ mode: single ? 'double' : 'single' })}
                title={single ? '切换为双行歌词（当前歌词 + 翻译 / 下一句）' : '切换为单行歌词（仅当前歌词）'}
              >
                {single ? <Rows3 className="w-[14px] h-[14px]" /> : <Rows2 className="w-[14px] h-[14px]" />}
              </button>
              <button
                type="button"
                data-dl-lock
                className="dl-btn"
                onClick={() => updateConfig({ locked: true })}
                title="锁定位置（锁定后窗口不可拖动）"
              >
                <Lock className="w-[14px] h-[14px]" />
              </button>
              <button
                type="button"
                data-dl-through
                className={`dl-btn ${config.mouseThrough ? 'is-active' : ''}`}
                onClick={() => updateConfig({ mouseThrough: !config.mouseThrough })}
                title={config.mouseThrough ? '关闭鼠标穿透' : '开启鼠标穿透（点击会穿过歌词窗口；可在设置或托盘菜单中关闭）'}
              >
                <MousePointerBan className="w-[14px] h-[14px]" />
              </button>
              <button className="dl-btn" onClick={() => sendCommand('open-settings')} title="打开歌词与播放设置">
                <Settings className="w-[14px] h-[14px]" />
              </button>
              <button className="dl-btn" onClick={closeWindow} title="关闭桌面歌词">
                <X className="w-[14px] h-[14px]" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
