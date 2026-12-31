import { useLayoutEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { SpringValue, type CurveSpec, type SpringPreset } from './spring';

export interface OverlaySpringOptions {
  /** 入场弹簧 */
  preset?: SpringPreset;
  /** 退场弹簧（默认同入场） */
  exitPreset?: SpringPreset;
  /** 入场曲线动画（如菜单展开）；给了就忽略 preset，走 cubic-bezier 曲线 */
  curve?: CurveSpec;
  /** 退场曲线动画（默认沿用入场曲线） */
  exitCurve?: CurveSpec;
  /** 入场时从下方偏移多少像素滑上来（到终态为 0） */
  enterY?: number;
  /** 入场时从右侧偏移多少像素滑进来（到终态为 0），可为负 */
  enterX?: number;
  /** 入场时按自身高度百分比下移（如 100 = 整张 sheet 从屏幕底部推上来） */
  enterYPct?: number;
  /** 起始缩放（1 表示不缩放；大玻璃面建议保持 1，避免每帧重算背景模糊） */
  enterScale?: number;
  /** 是否随进度淡入淡出（默认 true） */
  fade?: boolean;
  /** 缩放 / 位移的变换原点（CSS transform-origin），不传则沿用元素自身样式 */
  origin?: string;
  /** 每帧进度回调：p ∈ [0,1]，v 为每秒速度 */
  onProgress?: (p: number, v: number) => void;
}

export interface OverlaySpringApi {
  /** 是否仍挂载在 DOM 中（open 变 false 后会一直保留到退场弹簧落定） */
  mounted: boolean;
  /** 正在退场 */
  closing: boolean;
  /** 挂到需要做动效的根元素上 */
  ref: RefObject<HTMLDivElement>;
  /** 底层弹簧值，可用于手势拖拽（set）或读取当前进度 */
  spring: MutableRefObject<SpringValue | null>;
}

/**
 * 浮层弹簧动效：替代定时器 + CSS keyframes 的旧 presence。
 * 入场 / 退场都由弹簧驱动，可随时打断并从当前位置与速度反向；退场落定后才卸载 DOM。
 */
export function useOverlaySpring(open: boolean, options: OverlaySpringOptions = {}): OverlaySpringApi {
  const [mounted, setMounted] = useState(open);
  const ref = useRef<HTMLDivElement>(null);
  const springRef = useRef<SpringValue | null>(null);
  const optsRef = useRef(options);
  optsRef.current = options;
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;

  const apply = (value: number, velocity: number): void => {
    const el = ref.current;
    const o = optsRef.current;
    if (!el) {
      o.onProgress?.(value, velocity);
      return;
    }
    const final = value >= 0.9998;
    const p = final ? 1 : Math.max(0, Math.min(1.02, value));
    const k = 1 - p;
    const ex = o.enterX ?? 0;
    const ey = o.enterY ?? 0;
    const ep = o.enterYPct ?? 0;
    const es = o.enterScale ?? 1;
    const parts: string[] = [];
    if (ex || ey) parts.push(`translate3d(${(k * ex).toFixed(3)}px, ${(k * ey).toFixed(3)}px, 0)`);
    if (ep) parts.push(`translateY(${(k * ep).toFixed(3)}%)`);
    const scale = es + (1 - es) * p;
    if (Math.abs(scale - 1) > 0.0005) parts.push(`scale(${scale.toFixed(4)})`);
    el.style.transform = final || !parts.length ? '' : parts.join(' ');
    if (o.fade === false) {
      el.style.opacity = final ? '' : '1';
    } else {
      el.style.opacity = final ? '' : String(Math.min(1, Math.max(0, p * 1.35)).toFixed(3));
    }
    o.onProgress?.(value, velocity);
  };

  useLayoutEffect(() => {
    if (open && !mounted) {
      setMounted(true);
      return;
    }
    if (!open && !mounted) return;
    const el = ref.current;
    if (!el) return;

    let sv = springRef.current;
    if (!sv) {
      sv = new SpringValue(0, apply);
      springRef.current = sv;
    }
    const o = optsRef.current;
    if (o.origin) el.style.transformOrigin = o.origin;
    el.style.willChange = 'transform, opacity';

    if (open) {
      // 先把当前进度写一帧（退场中途重开时从当前位置继续，而不是从头弹出）
      apply(sv.x, sv.v);
      el.style.pointerEvents = '';
      sv.animateTo(1, {
        preset: o.preset ?? 'soft',
        curve: o.curve,
        onSettle: () => {
          el.style.willChange = '';
          o.onProgress?.(1, 0);
        },
      });
    } else {
      el.style.pointerEvents = 'none';
      sv.animateTo(0, {
        preset: o.exitPreset ?? o.preset ?? 'soft',
        curve: o.exitCurve ?? o.curve,
        onSettle: () => {
          setMounted(false);
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mounted]);

  return { mounted, closing: mounted && !open, ref, spring: springRef };
}
