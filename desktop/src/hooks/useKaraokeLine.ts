import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { LyricLine } from '../types';
import { charLit, charStyle, computeCharTimings, sweepPosition, type CharSpan } from '../utils/lyricKaraoke';

export interface UseKaraokeLineOptions {
  /** 当前句（传原始 LyricLine，保留 text / words / duration，节奏与全屏歌词一致） */
  line: LyricLine | null;
  next?: LyricLine | null;
  /** 换句标识：变化时重建逐字表并触发泛光 */
  lineKey: string;
  /** 字符节点的容器 */
  hostRef: RefObject<HTMLElement>;
  /** 逐字节点选择器（如 `.pw-info-char` / `.pw-l-char`） */
  charSelector: string;
  /** 是否启用逐字驱动 */
  enabled: boolean;
  /** 有效播放时间（秒，已加歌词偏移） */
  time: number;
  playing: boolean;
  duration: number;
  rate?: number;
}

/**
 * 与全屏歌词同一套逐字高亮动效：rAF 驱动连续“点亮前沿” + 柔边渐变 + 换句泛光。
 * 页面里任何歌词行都可以挂这个 hook，只要给每个字渲染带 charSelector 类名的 span。
 */
export function useKaraokeLine({
  line,
  next,
  lineKey,
  hostRef,
  charSelector,
  enabled,
  time,
  playing,
  duration,
  rate = 1,
}: UseKaraokeLineOptions) {
  const stateRef = useRef<{
    host: HTMLElement;
    key: string;
    els: HTMLElement[];
    spans: CharSpan[];
    lastP: number[];
    lastBloom?: number;
  } | null>(null);
  const bloomAtRef = useRef(0);
  const anchorRef = useRef({ base: time, at: 0, playing, rate, duration });
  /** 渲染阶段同步写入：换句提交后、副作用重跑前若上一帧的 rAF 先到，也能拿到新行 / 新 key / 新宿主，避免用旧句节奏刷一遍新句 */
  const latestRef = useRef({ line, next: next ?? null, lineKey, charSelector });
  latestRef.current = { line, next: next ?? null, lineKey, charSelector };

  useEffect(() => {
    anchorRef.current = { base: time, at: performance.now(), playing, rate, duration };
  }, [time, playing, rate, duration]);

  const paint = useCallback(
    (now: number) => {
      const host = hostRef.current;
      const latest = latestRef.current;
      const curLine = latest.line;
      const curKey = latest.lineKey;
      if (!host || !curLine) return;
      let dom = stateRef.current;
      if (!dom || dom.key !== curKey || dom.host !== host || !dom.els.length || !host.contains(dom.els[0])) {
        const prev = dom;
        const sameLine = Boolean(prev && prev.key === curKey && prev.host === host);
        // 换句：清掉上一句的逐字内联样式，让它按 CSS 过渡平滑淡回未唱态（与全屏歌词一致）
        if (prev && !sameLine) {
          for (const el of prev.els) {
            el.style.color = '';
            el.style.textShadow = '';
          }
        }
        dom = {
          host,
          key: curKey,
          els: Array.from(host.querySelectorAll<HTMLElement>(latest.charSelector)),
          spans: computeCharTimings(curLine, latest.next ?? undefined),
          lastP: [],
          lastBloom: sameLine ? prev?.lastBloom : undefined,
        };
        if (!sameLine) bloomAtRef.current = performance.now();
        stateRef.current = dom;
      }
      const a = anchorRef.current;
      let t = a.base;
      if (a.playing) t = a.base + ((now - a.at) / 1000) * a.rate;
      if (a.duration > 0) t = Math.min(t, a.duration);
      const bloomDecay = Math.max(0, 1 - (now - bloomAtRef.current) / 900);
      const bloom = 0.3 * bloomDecay * bloomDecay;
      const bloomChanged = dom.lastBloom === undefined || Math.abs(dom.lastBloom - bloom) > 0.003;
      dom.lastBloom = bloom;
      // 流水式：先算出连续推进的“点亮前沿”位置（单位＝字符），再让每个字按与前沿的距离渐变点亮
      const x = sweepPosition(dom.spans, t);
      for (let i = 0; i < dom.spans.length && i < dom.els.length; i++) {
        const el = dom.els[i];
        const p = charLit(i, x);
        if (!bloomChanged && dom.lastP[i] !== undefined && Math.abs(p - dom.lastP[i]) < 0.0025) continue;
        dom.lastP[i] = p;
        const s = charStyle(p, bloom);
        el.style.color = s.color;
        el.style.textShadow = s.textShadow;
      }
    },
    [hostRef]
  );

  // 播放中逐帧驱动；暂停时只画一帧
  useEffect(() => {
    if (!enabled || !line) {
      const prev = stateRef.current;
      if (prev) {
        for (const el of prev.els) {
          el.style.color = '';
          el.style.textShadow = '';
        }
        stateRef.current = null;
      }
      return;
    }
    let raf = 0;
    const tick = (now: number) => {
      paint(now);
      if (anchorRef.current.playing) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [enabled, playing, line, lineKey, paint]);

  // 暂停状态下 seek / 切句时补画一帧
  useEffect(() => {
    if (!enabled || !line || playing) return;
    const id = requestAnimationFrame(() => paint(performance.now()));
    return () => cancelAnimationFrame(id);
  }, [enabled, playing, time, line, lineKey, paint]);
}
