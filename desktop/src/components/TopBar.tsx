import React from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Minus, Square, X } from 'lucide-react';
import type { DockTitle } from './PageHeader';

/** 还原窗口图标（最大化后显示）：前后错开的两个圆角窗格，与正常状态的单一方框明显区分 */
const RestoreWindowIcon: React.FC = () => (
  <svg
    viewBox="0 0 16 16"
    className="w-3.5 h-3.5"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.45"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {/* 前窗（左下） */}
    <rect x="2" y="5.4" width="8.6" height="8.6" rx="1.5" />
    {/* 后窗（右上）：只画露出在前窗之外的部分 */}
    <path d="M5.4 5.4V3.5C5.4 2.67 6.07 2 6.9 2h5.6C13.33 2 14 2.67 14 3.5v5.6c0 .83-.67 1.5-1.5 1.5h-1.9" />
  </svg>
);

interface TopBarProps {
  canGoBack: boolean;
  onGoBack: () => void;
  canGoForward: boolean;
  onGoForward: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  isMaximized?: boolean;
  /** 吸顶标题：页面头部登记的图标 + 标题 */
  dock?: DockTitle | null;
  /** 页面滚下去后，标题收进顶栏 */
  docked?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  canGoBack,
  onGoBack,
  canGoForward,
  onGoForward,
  isFullscreen,
  onToggleFullscreen,
  isMaximized,
  dock,
  docked = false,
}) => {
  return (
    <header className="h-[56px] shrink-0 flex items-center gap-2.5 px-4 app-drag">
      <div className="flex items-center gap-1.5 app-no-drag">
        <button
          onClick={onGoBack}
          disabled={!canGoBack}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
            canGoBack ? 'text-white/85 bg-white/[0.07] hover:bg-white/[0.14]' : 'bg-white/[0.04] opacity-35 pointer-events-none'
          }`}
          title="后退"
        >
          <ChevronLeft className="w-[18px] h-[18px]" />
        </button>
        <button
          onClick={onGoForward}
          disabled={!canGoForward}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
            canGoForward ? 'text-white/85 bg-white/[0.07] hover:bg-white/[0.14]' : 'bg-white/[0.04] opacity-35 pointer-events-none'
          }`}
          title="前进"
        >
          <ChevronRight className="w-[18px] h-[18px]" />
        </button>
      </div>

      {/* 吸顶标题：页面滚下去后，图标 + 标题缩进顶栏（未滚动时隐藏） */}
      <div className="flex-1 min-w-0 flex items-center pl-1.5 app-drag">
        {dock && (() => {
          const DockIcon = dock.icon;
          return (
            <div className={`top-dock${docked ? ' is-on' : ''}`} aria-hidden={!docked}>
              {DockIcon ? (
                <span className={`top-dock-icon ${dock.iconBg || ''}`}>
                  <DockIcon className="w-3.5 h-3.5 text-white" strokeWidth={2.4} />
                </span>
              ) : null}
              <span className="top-dock-title">{dock.title}</span>
            </div>
          );
        })()}
      </div>

      {/* 应用内圆形窗口按钮：只调用系统窗口 API，最大化 / 最小化过渡由 Windows 原生播放 */}
      <div className="flex items-center app-no-drag">
        <div className="flex items-center gap-0.5">
          <button onClick={() => window.electronAPI?.minimize()} className="win-btn" title="最小化">
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => window.electronAPI?.toggleMaximize()}
            className="win-btn"
            title={isMaximized ? '向下还原' : '最大化'}
          >
            {isMaximized ? <RestoreWindowIcon /> : <Square className="w-3 h-3" />}
          </button>
          {onToggleFullscreen && (
            <button
              onClick={(e) => {
                onToggleFullscreen?.();
                // 点击反馈只在按下时出现，松手后不留圆形高亮
                e.currentTarget.blur();
              }}
              className={`win-btn outline-none ${isFullscreen ? 'text-white/85' : ''}`}
              title={isFullscreen ? '退出全屏（Esc 或 F11）' : '全屏（隐藏系统任务栏，F11）'}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          )}
          <button onClick={() => window.electronAPI?.close()} className="win-btn is-close" title="关闭">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
