const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * 头图「收伞」进度：输入 0..1 的滚动进度，输出 0..1 的收拢量。
 *  - 0 ~ 0.10：先不动（比标题慢半拍）
 *  - 0.10 ~ 0.44：先收到一半（easeOutCubic 到 0.5）
 *  - 0.44 ~ 0.60：停在一半（伞骨折好后的停顿）
 *  - 0.60 ~ 1.00：自己收到底（smoothstep 到 1）
 */
export function umbrellaProgress(p: number): number {
  const q = clamp01(p);
  if (q <= 0.1) return 0;
  if (q < 0.44) {
    const t = (q - 0.1) / 0.34;
    return 0.5 * (1 - Math.pow(1 - t, 3));
  }
  if (q <= 0.6) return 0.5;
  const t = (q - 0.6) / 0.4;
  return 0.5 + 0.5 * (t * t * (3 - 2 * t));
}
