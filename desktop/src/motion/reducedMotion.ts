export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 读取元素自身尺寸对应的滚动容器高度占比等不依赖布局的场景下，统一用视口高度 */
export function viewportHeight(): number {
  return typeof window === 'undefined' ? 800 : window.innerHeight || 800;
}
