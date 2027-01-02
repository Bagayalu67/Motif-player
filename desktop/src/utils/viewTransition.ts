import { flushSync } from 'react-dom';
import { prefersReducedMotion } from '../motion/reducedMotion';

type ViewTransitionDocument = Document & {
  startViewTransition?: (cb: () => void | Promise<void>) => { finished: Promise<void> };
};

/** 导航方向：同级切 tab / 进入集合 / 返回上一层，对应三套转场语言 */
export type NavDir = 'tab' | 'forward' | 'back';

let vtToken = 0;
/** 最近一次 pointerdown 命中的带 key 模块（卡片 / 集合头图），用于页面切换时让两页共有的模块平滑过渡 */
let pendingShared: { el: HTMLElement; key: string } | null = null;
/** 最近一次「进入集合页」实际命中的来源卡片（供返回时精确 FLIP 回原位，避免同名卡片误匹配到顶部大卡） */
let lastForwardSrc: { el: HTMLElement; key: string } | null = null;

export function rememberVtCover(target: EventTarget | null): void {
  const t = target as Element | null;
  if (!t || typeof t.closest !== 'function') {
    pendingShared = null;
    return;
  }
  if (t.closest('[data-no-vt]')) {
    pendingShared = null;
    return;
  }
  const host = t.closest('[data-vt-key], [data-vt-shared]') as HTMLElement | null;
  // 卡片内部的功能按钮（播放 / 收藏等）不触发共享元素过渡；
  // 只有按钮自身就是卡片入口（带 data-vt-key，如艺人卡片）时才允许
  const btn = t.closest('button') as HTMLElement | null;
  if (!host || (btn && !btn.hasAttribute('data-vt-key'))) {
    pendingShared = null;
    return;
  }
  const key = host.getAttribute('data-vt-key') || host.getAttribute('data-vt-shared');
  const el = (host.matches('[data-vt-shared]') ? host : host.querySelector('[data-vt-shared]')) as HTMLElement | null;
  pendingShared = key && el ? { el, key } : null;
}

/** 在文档里按 key 找共享元素（取第一个可见的；同名元素只命名一个，避免 view-transition-name 冲突） */
function findSharedByKey(key: string, exclude?: Element | null): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>('[data-vt-shared]'));
  for (const el of all) {
    if (el === exclude) continue;
    if (el.getAttribute('data-vt-shared') !== key) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    return el;
  }
  return null;
}

/** 集合页 ↔ 集合页（艺人页 → 专辑页 / 专辑页 → 艺人页）时头图位置不变，直接让旧头图 FLIP 成新头图 */
const COLLECTION_CARRY = '\u0000collection-cover';

/** 页面切换统一走 View Transitions API，并按方向区分：
 *  - tab：新页 6px 上浮淡入 + 旧页后段淡出（主滚动区命名快照，侧栏 / 播放条不动）；
 *  - forward（进集合）：整屏交叉 + 两页共有的模块（被点中的卡片封面 ↔ 集合头图，按 data-vt-shared 的 key 匹配）FLIP 过去；
 *  - back：新页自左滑入、旧页向右退出 + 集合头图 FLIP 回来源页的卡片封面（来源页也是集合页时 FLIP 到它的头图）。
 *  连续点击时新转场会自动跳过旧的（skipTransition），不会排队卡顿。 */
export function withPageTransition(run: () => void, dir: NavDir = 'tab', carryCover = false): void {
  const doc = document as ViewTransitionDocument;
  const root = document.documentElement;
  if (!doc.startViewTransition || prefersReducedMotion()) {
    run();
    return;
  }
  const token = ++vtToken;
  let srcEl: HTMLElement | null = null;
  let sharedKey: string | null = null;
  if (dir === 'forward') {
    const hit = pendingShared as { el: HTMLElement; key: string } | null;
    if (hit && hit.el.isConnected && hit.el.getBoundingClientRect().width >= 4) {
      srcEl = hit.el;
      sharedKey = hit.key;
      // 记录实际点击的卡片，返回时精确回到它，而不是按 key 重新找（顶部大卡可能与下排卡同名）
      lastForwardSrc = { el: hit.el, key: hit.key };
    } else if (carryCover) {
      const el = document.querySelector('[data-collection-cover]') as HTMLElement | null;
      if (el && el.getBoundingClientRect().width >= 4) {
        srcEl = el;
        sharedKey = COLLECTION_CARRY;
        lastForwardSrc = null;
      }
    } else {
      lastForwardSrc = null;
    }
  } else if (dir === 'back') {
    // 从集合页返回：旧页的集合头图与来源页的卡片封面（或另一个集合页的头图）共享过渡
    const el = document.querySelector('[data-collection-cover]') as HTMLElement | null;
    const k = el?.getAttribute('data-vt-shared');
    if (el && k) {
      srcEl = el;
      sharedKey = k;
    }
  }
  pendingShared = null;
  let namedDest: HTMLElement | null = null;

  const cleanup = () => {
    if (vtToken === token && root.dataset.vt === dir) delete root.dataset.vt;
    if (srcEl) srcEl.style.viewTransitionName = '';
    if (namedDest) namedDest.style.viewTransitionName = '';
  };

  try {
    root.dataset.vt = dir;
    if (srcEl) srcEl.style.viewTransitionName = 'vt-cover';
    const transition = doc.startViewTransition(() => {
      flushSync(run);
      if (sharedKey) {
        let dest: HTMLElement | null = null;
        if (sharedKey === COLLECTION_CARRY) {
          dest = document.querySelector('[data-collection-cover]') as HTMLElement | null;
        } else {
          // 返回时优先用进入集合页实际点击的那张卡（精确回到原位），再回退到按 key 查找
          if (
            dir === 'back' &&
            lastForwardSrc &&
            lastForwardSrc.key === sharedKey &&
            lastForwardSrc.el.isConnected &&
            lastForwardSrc.el.getBoundingClientRect().width >= 4 &&
            lastForwardSrc.el !== srcEl
          ) {
            dest = lastForwardSrc.el;
          } else {
            dest = findSharedByKey(sharedKey, srcEl);
          }
          if (!dest && dir === 'back') dest = document.querySelector('[data-collection-cover]') as HTMLElement | null;
        }
        if (dest && dest !== srcEl) {
          namedDest = dest;
          dest.style.viewTransitionName = 'vt-cover';
        }
      }
    });
    transition.finished.finally(cleanup);
  } catch {
    cleanup();
    run();
  }
}
