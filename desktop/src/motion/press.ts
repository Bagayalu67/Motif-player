import { SpringValue } from './spring';

/**
 * 全局按压反馈：捕获阶段委托到所有按钮 / 可点击元素，用 CSS 独立的 `scale` 属性做弹簧下沉，
 * 不与元素自身 transform（hover 位移 / 旋转 / 动画）冲突；松手时用同一弹簧回弹到 1。
 *  - 圆钮 / 图标按钮：0.93
 *  - 胶囊 / 菜单项 / 列表行：0.97–0.985
 *  - 普通按钮：0.965
 */
const PRESS_SELECTOR = 'button, [role="button"], .side-item, [data-press]';
const EXCLUDE_ANCESTOR = 'input, textarea, select, [contenteditable="true"], [data-no-press], [data-ctx-menu]';

interface ActivePress {
  el: Element;
  spring: SpringValue;
  pointerId: number;
}

const active = new Map<number, ActivePress>();
let installed = false;

function scaleFor(el: Element): number {
  if (el.matches('.btn-play, .icon-btn, .win-btn')) return 0.93;
  if (el.matches('.ly-menu [role="menuitem"], .side-item, .side-nav button')) return 0.985;
  if (el.matches('.chip, .lg-pill')) return 0.97;
  // 宽按钮（整行 / 大卡片按钮）只做很轻的按压，避免整块缩得太明显
  if (el.getBoundingClientRect().width > 180) return 0.985;
  return 0.965;
}

function release(pointerId?: number): void {
  const list = pointerId === undefined ? [...active.values()] : active.get(pointerId) ? [active.get(pointerId)!] : [];
  for (const item of list) {
    active.delete(item.pointerId);
    const el = item.el as HTMLElement;
    item.spring.animateTo(0, {
      preset: 'snap',
      onSettle: () => {
        if (!isPressed(el)) el.style.scale = '';
      },
    });
  }
}

function isPressed(el: Element): boolean {
  for (const item of active.values()) if (item.el === el) return true;
  return false;
}

function press(el: Element, pointerId: number): void {
  // 同一元素被多指按下 / 已按下：忽略
  for (const item of active.values()) {
    if (item.el === el) return;
  }
  if (document.documentElement.dataset.noPress === '1') return;
  const offset = scaleFor(el) - 1;
  const spring = new SpringValue(0, (value) => {
    (el as HTMLElement).style.scale = value === 0 ? '' : String(1 + value);
  });
  active.set(pointerId, { el, spring, pointerId });
  spring.animateTo(offset, { preset: 'snap' });
}

/** 幂等安装全局按压监听（在 App 挂载时调用一次即可） */
export function installPressFeedback(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      const t = e.target as Element | null;
      if (!t || typeof t.closest !== 'function') return;
      if (t.closest(EXCLUDE_ANCESTOR)) return;
      const el = t.closest(PRESS_SELECTOR);
      if (!el) return;
      if ((el as HTMLButtonElement).disabled) return;
      if (el.getAttribute('aria-disabled') === 'true') return;
      press(el, e.pointerId);
    },
    true
  );
  document.addEventListener('pointerup', (e) => release(e.pointerId), true);
  document.addEventListener('pointercancel', (e) => release(e.pointerId), true);
  window.addEventListener('blur', () => release());
}
