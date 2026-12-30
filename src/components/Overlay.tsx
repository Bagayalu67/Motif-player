import React, { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

/**
 * 弹层宿主（.app-overlay）：
 * 挂在 .app-shell 顶层、所有面板之上，不在主内容面板（.lg-main，带 backdrop-filter / overflow）
 * 内部。弹层只有脱离这种嵌套渲染表面，自身的 backdrop-filter 才能真正模糊它背后重叠的内容，
 * 从而呈现「稍微透光、背后被模糊」的磨砂材质。
 */
let host: HTMLElement | null = null;
const subscribers = new Set<() => void>();

export function setOverlayHost(el: HTMLElement | null) {
  host = el;
  subscribers.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

export const Overlay: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const target = useSyncExternalStore(
    subscribe,
    () => host,
    () => null
  );
  if (!target) return null;
  return createPortal(children, target);
};
