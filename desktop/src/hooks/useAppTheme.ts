import { useEffect, useRef } from 'react';
import { applyCoverColors, CoverColors, extractCoverColors } from '../utils/coverColor';
import { prefersReducedMotion } from '../motion/reducedMotion';
import type { AppSettings } from '../services/storage';

type ViewTransitionDocument = Document & {
  startViewTransition?: (cb: () => void | Promise<void>) => { finished: Promise<void> };
};

let themeVtToken = 0;
/** 当前已应用到 <html data-theme> 的外观（'dark' | 'light'）；首次应用/相同外观不做圆形过渡 */
let appliedTheme: string | null = null;

function withThemeTransition(apply: () => void): void {
  const doc = document as ViewTransitionDocument;
  const root = document.documentElement;
  if (!doc.startViewTransition || prefersReducedMotion()) {
    apply();
    return;
  }
  const token = ++themeVtToken;
  const radius = Math.ceil(Math.hypot(window.innerWidth, window.innerHeight) / 2) + 2;
  root.style.setProperty('--vt-reveal-r', `${radius}px`);
  const cleanup = () => {
    root.style.removeProperty('--vt-reveal-r');
    if (themeVtToken === token && root.dataset.vt === 'theme') delete root.dataset.vt;
  };
  try {
    root.dataset.vt = 'theme';
    const transition = doc.startViewTransition(() => {
      apply();
    });
    transition.finished.finally(cleanup);
  } catch {
    cleanup();
    apply();
  }
}

/**
 * 外观主题相关的一切：材质透光度 / 取色浓度 CSS 变量、封面取色、深浅主题切换（含 View Transition）、界面缩放。
 * 全部只依赖 settings 与当前播放歌曲封面，与其它领域解耦。
 */
export function useAppTheme(
  settings: AppSettings,
  currentCoverUrl: string | undefined,
): void {
  // ---------- theme CSS variables ----------
  useEffect(() => {
    const root = document.documentElement;
    const t = Math.min(1, Math.max(0, Number(settings.glassIntensity) || 0));
    const blur = t <= 0.5 ? 47.6 - 55.2 * t : 20 - 24 * (t - 0.5);
    const alpha = t <= 0.5 ? 0.86 - 0.48 * t : 0.62 - 0.52 * (t - 0.5);
    root.style.setProperty('--glass-blur', `${Math.round(blur)}px`);
    root.style.setProperty('--glass-a', alpha.toFixed(3));

    const fxScale = t <= 0.5 ? 1.35 - 0.7 * t : 1 - 0.6 * (t - 0.5);
    root.style.setProperty('--fx-scale', fxScale.toFixed(3));
    const opa = 1 - 0.62 * t;
    const k = opa / (1 - 0.62 * 0.5);
    const setA = (name: string, base: number) => root.style.setProperty(name, Math.min(1, base * k).toFixed(3));
    setA('--menu-a', 0.93);
    setA('--menu-a2', 0.9);
    setA('--lmenu-a', 0.94);
    setA('--lmenu-a2', 0.9);
    setA('--pill-a', 0.5);
    setA('--lpill-a', 0.58);
    setA('--rail-a', 0.4);
    setA('--lrail-a', 0.52);

    const d = Math.min(1, Math.max(0, Number(settings.backdropIntensity) || 0));
    const sat = 0.6 + 0.8 * d;
    const tint = d <= 0.5 ? 0.4 + 1.2 * d : 1 + 0.5 * (d - 0.5);
    root.style.setProperty('--backdrop-brightness', d.toFixed(3));
    root.style.setProperty('--cover-sat', sat.toFixed(3));
    root.style.setProperty('--cover-bright', sat.toFixed(3));
    root.style.setProperty('--cover-tint', tint.toFixed(3));
  }, [settings]);

  // ---------- 封面取色 ----------
  const menuWash = Math.min(1, Math.max(0, (settings.backdropIntensity || 0) * 2));
  const coverColorsRef = useRef<CoverColors | null>(null);
  useEffect(() => {
    const cover = currentCoverUrl;
    if (!cover) {
      coverColorsRef.current = null;
      applyCoverColors(null, menuWash, 600);
      return;
    }
    let cancelled = false;
    extractCoverColors(cover).then((colors) => {
      if (cancelled) return;
      coverColorsRef.current = colors;
      applyCoverColors(colors, menuWash, 900);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCoverUrl]);

  useEffect(() => {
    applyCoverColors(coverColorsRef.current, menuWash);
  }, [menuWash]);

  // ---------- 外观主题：深色模式开关（默认跟随系统） ----------
  useEffect(() => {
    const mode = settings.themeMode || 'system';
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = mode === 'system' ? (mq.matches ? 'dark' : 'light') : mode;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = resolved;
    };
    const run = () => {
      const resolved = mode === 'system' ? (mq.matches ? 'dark' : 'light') : mode;
      const prev = appliedTheme;
      appliedTheme = resolved;
      if (prev === null || prev === resolved) {
        apply();
        return;
      }
      withThemeTransition(apply);
    };
    run();
    if (mode !== 'system') return;
    mq.addEventListener('change', run);
    return () => mq.removeEventListener('change', run);
  }, [settings.themeMode]);

  // ---------- 界面缩放（80%–125%） ----------
  useEffect(() => {
    const scale = Math.min(1.25, Math.max(0.8, Number(settings.uiScale) || 1));
    window.electronAPI?.setUiScale?.(scale).catch(() => undefined);
  }, [settings.uiScale]);
}
