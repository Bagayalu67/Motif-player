import React from 'react';
import { AudioLines } from 'lucide-react';

/**
 * 在歌单里把当前正在播放的那一行滚动到可视区域并短暂高亮。
 * scroller 为主内容滚动容器（.lg-scroll）。
 */
export function scrollToSongRow(scroller: HTMLElement | null, songId: string): boolean {
  if (!scroller || !songId) return false;
  let row: HTMLElement | null = null;
  try {
    row = scroller.querySelector<HTMLElement>(`[data-song-id="${songId.replace(/["\\]/g, '\\$&')}"]`);
  } catch (e) {
    row = null;
  }
  if (!row) return false;
  const sRect = scroller.getBoundingClientRect();
  const rRect = row.getBoundingClientRect();
  // 让目标行落在滚动容器的上半部偏中位置，保留上下文
  const targetTop = scroller.scrollTop + (rRect.top - sRect.top) - scroller.clientHeight * 0.38 + rRect.height / 2;
  scroller.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  row.classList.remove('row-jump-flash');
  // 强制 reflow，保证连续点击也能重播高亮动画
  void row.offsetWidth;
  row.classList.add('row-jump-flash');
  window.setTimeout(() => row?.classList.remove('row-jump-flash'), 1700);
  return true;
}

interface JumpToNowPlayingProps {
  onClick: () => void;
  className?: string;
  /** 滚动后悬浮在右上角的缩小版（36px） */
  compact?: boolean;
}

/** 歌单页顶部的小按钮：当前歌单里有正在播放的歌曲时显示，点击跳到那一行 */
export const JumpToNowPlaying: React.FC<JumpToNowPlayingProps> = ({ onClick, className = '', compact = false }) => (
  <button
    type="button"
    onClick={onClick}
    title="跳到正在播放的歌曲"
    aria-label="跳到正在播放的歌曲"
    className={`jump-now-btn pointer-events-auto ${compact ? 'w-9 h-9' : 'w-11 h-11'} rounded-full flex items-center justify-center shrink-0 transition-all duration-200 ${className}`}
  >
    <AudioLines className={`${compact ? 'w-[16px] h-[16px]' : 'w-[19px] h-[19px]'} text-[#ff6b80] shrink-0`} strokeWidth={2.2} />
  </button>
);
