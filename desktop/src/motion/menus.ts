import type { CurveSpec } from './spring';

/**
 * 菜单 / 弹出层的展开与收起曲线（参考 Android Material 3 Expressive 菜单）。
 *
 * 安卓的弹出菜单不是「啪」地弹到位，而是从触发点（鼠标落点 / 按钮）慢慢铺开：
 *  - 入场用 emphasized decelerate（0.05, 0.7, 0.1, 1）：开头舒展、尾巴很长、最后轻轻收住；
 *  - 起始缩放 0.84 → 1，配合 opacity 淡入，能明显看出「展开」的过程；
 *  - 退场用 emphasized accelerate（0.3, 0, 0.8, 0.15），更快地沿原路缩回锚点。
 *
 * 注意：这里是有明确曲线的定时动画，不是弹簧；不要和弹簧预设混用。
 */
export const MENU_ENTER: CurveSpec = { duration: 300, easing: [0.05, 0.7, 0.1, 1] };
export const MENU_EXIT: CurveSpec = { duration: 170, easing: [0.3, 0, 0.8, 0.15] };
/** 菜单入场时的起始缩放（从触发点向外铺开） */
export const MENU_ENTER_SCALE = 0.84;
/** 子面板（菜单内切换视图 / 歌词页调音面板）的展开曲线，略快一点 */
export const PANEL_ENTER: CurveSpec = { duration: 240, easing: [0.05, 0.7, 0.1, 1] };
export const PANEL_EXIT: CurveSpec = { duration: 150, easing: [0.3, 0, 0.8, 0.15] };
