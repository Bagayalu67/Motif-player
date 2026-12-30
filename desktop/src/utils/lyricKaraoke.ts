import type { LyricLine } from '../types';

/** 逐字时间片：每个字在句内的开始 / 结束时间（秒） */
export interface CharSpan {
  ch: string;
  start: number;
  end: number;
}

/**
 * Per-character "singing" windows for a lyric line.
 * KRC gives word-level timings — each word's duration is spread evenly over its characters.
 * Plain LRC (no word timings) falls back to a smooth left-to-right sweep across the line.
 */
export function computeCharTimings(line: LyricLine, next: LyricLine | undefined): CharSpan[] {
  const chars = Array.from(line.text);
  const n = chars.length;
  if (!n) return [];
  const words = line.words || [];
  if (words.length) {
    const joined = Array.from(words.map((w) => w.text).join('')).join('');
    if (joined === chars.join('')) {
      const out: CharSpan[] = [];
      for (const w of words) {
        const wc = Array.from(w.text);
        const dur = Math.max(w.end - w.start, 0.02);
        const step = dur / wc.length;
        for (let k = 0; k < wc.length; k++) {
          out.push({ ch: wc[k], start: w.start + k * step, end: w.start + (k + 1) * step });
        }
      }
      return out;
    }
  }
  const gap = next ? Math.max(0.35, next.time - line.time) : 5;
  const lineDur = line.duration || 0;
  let dur = lineDur > 0.25 ? lineDur : Math.min(gap * 0.92, Math.max(0.9, n * 0.26));
  dur = Math.max(0.3, Math.min(dur, gap));
  const step = dur / n;
  return chars.map((ch, k) => ({ ch, start: line.time + k * step, end: line.time + (k + 1) * step }));
}

/**
 * Continuous "singing edge" position in character units for the active line.
 * Returns a fractional index (0 … chars.length) that advances smoothly with time, so the light
 * sweeps across the text instead of switching character by character.
 */
export function sweepPosition(spans: CharSpan[], t: number): number {
  const n = spans.length;
  if (!n) return 0;
  if (t <= spans[0].start) return 0;
  if (t >= spans[n - 1].end) return n;
  for (let i = 0; i < n; i++) {
    const s = spans[i];
    if (t < s.start) return i;
    if (t <= s.end) return i + (t - s.start) / Math.max(0.02, s.end - s.start);
  }
  return n;
}

/** Softness of the lit edge, in characters: the light fades in across ~2 characters of travel. */
export const LIT_EDGE = 2.2;

/** Brightness (0..1) of character `i` for a given edge position, with a soft feathered ramp. */
export function charLit(index: number, x: number): number {
  const raw = (x - index) / LIT_EDGE;
  if (raw <= 0) return 0;
  if (raw >= 1) return 1;
  // ease-in-out so characters brighten gently instead of snapping on
  return raw * raw * (3 - 2 * raw);
}

/** Unlit (dim grey) → lit (ink / white + bloom) style of a single character.
 *  颜色走 CSS 变量（--ly-fg-rgb / --ly-glow-rgb），深浅主题 / 不同容器可按需覆盖。 */
export function charStyle(p: number, bloom: number): { color: string; textShadow: string } {
  const color = `rgb(var(--ly-fg-rgb) / ${(0.55 + 0.45 * p).toFixed(3)})`;
  if (p <= 0.001) return { color, textShadow: 'none' };
  const glow = Math.pow(p, 0.95);
  // 柔和的白色光晕：贴近字的紧致一圈 + 向外渐淡的大范围；不过曝，保证笔画依旧清晰
  const shadow =
    `0 0 0.06em rgb(var(--ly-glow-rgb) / ${(0.5 * glow).toFixed(3)}),` +
    `0 0 0.24em rgb(var(--ly-glow-rgb) / ${(0.3 * glow).toFixed(3)}),` +
    `0 0 0.62em rgb(var(--ly-glow-rgb) / ${(0.15 * glow).toFixed(3)}),` +
    `0 0 1.35em rgb(var(--ly-glow-rgb) / ${(0.08 * glow).toFixed(3)})` +
    (bloom > 0.002 ? `,0 0 2.1em rgb(var(--ly-glow-rgb) / ${(bloom * glow).toFixed(3)})` : '');
  return { color, textShadow: shadow };
}
