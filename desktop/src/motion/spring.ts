/**
 * 物理弹簧内核（v0.24 动效 v2）
 *
 * 所有可中断的动效（浮层、弹窗、队列、歌词页、侧栏指示条、按压）统一走这里：
 * 半隐式欧拉积分 + 1/240s 固定子步长；保持速度连续，所以中途反转 / 连点重开
 * 都会从当前位置和速度接着走，不会从 0 重播。
 *
 * 预设全部接近临界阻尼（ζ≈1.0）：滑到位就停，不回弹，但比 CSS 缓出更有重量。
 *  - snap  ≈ 200ms 到位：按压、指示条、图标
 *  - soft  ≈ 260ms 到位：菜单、小浮层
 *  - heavy ≈ 310ms 到位：弹窗、面板
 *  - sheet ≈ 780ms 落定：全屏歌词 sheet（从底部缓缓推起覆盖；尾段亚像素渐停，不再整帧跳终点）
 */
import { prefersReducedMotion } from './reducedMotion';

export type SpringPreset = 'snap' | 'soft' | 'heavy' | 'sheet';

export interface SpringConfig {
  /** 刚度 */
  k: number;
  /** 阻尼 */
  c: number;
  /** 质量（默认 1） */
  m?: number;
}

export const SPRINGS: Record<SpringPreset, Required<SpringConfig>> = {
  snap: { k: 560, c: 47.4, m: 1 },
  soft: { k: 330, c: 36.3, m: 1 },
  heavy: { k: 230, c: 30.3, m: 1 },
  sheet: { k: 150, c: 24.6, m: 1 },
};

export type SpringFrame = (value: number, velocity: number) => void;

/** CSS cubic-bezier 的四段参数 [x1, y1, x2, y2] */
export type CubicBezier = [number, number, number, number];

/** 曲线动画（非弹簧）：菜单这类「从触发点展开」的动效用设计好的曲线比弹簧更可控 */
export interface CurveSpec {
  /** 持续时间（ms） */
  duration: number;
  /** CSS cubic-bezier 缓动 */
  easing: CubicBezier;
}

export interface AnimateOptions {
  preset?: SpringPreset;
  config?: SpringConfig;
  /** 给出曲线则走曲线动画（不使用弹簧物理），可被新的 animateTo / set 打断 */
  curve?: CurveSpec;
  /** 显式给出初速度（单位 / 秒），不给则沿用当前速度 */
  velocity?: number;
  onSettle?: () => void;
}

/** 解 cubic-bezier(x1,y1,x2,y2) 在时间 t∈[0,1] 处的值（Newton 迭代 + 二分兜底） */
export function evalCubicBezier([x1, y1, x2, y2]: CubicBezier, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  let u = t;
  for (let i = 0; i < 8; i++) {
    const x = sampleX(u) - t;
    if (Math.abs(x) < 1e-5) return sampleY(u);
    const d = sampleDX(u);
    if (Math.abs(d) < 1e-6) break;
    const next = u - x / d;
    if (next < 0 || next > 1) break;
    u = next;
  }
  let lo = 0;
  let hi = 1;
  u = t;
  for (let i = 0; i < 24; i++) {
    const x = sampleX(u);
    if (Math.abs(x - t) < 1e-5) break;
    if (x < t) lo = u;
    else hi = u;
    u = (lo + hi) / 2;
  }
  return sampleY(u);
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class SpringValue {
  x = 0;
  v = 0;
  target = 0;
  private raf = 0;
  private last = 0;
  private cfg: Required<SpringConfig> = SPRINGS.soft;
  private tween: {
    from: number;
    to: number;
    start: number;
    duration: number;
    easing: CubicBezier;
    onSettle?: () => void;
  } | null = null;
  private readonly onFrame: SpringFrame;
  private onSettle: (() => void) | undefined;

  constructor(initial: number, onFrame: SpringFrame) {
    this.x = initial;
    this.target = initial;
    this.onFrame = onFrame;
  }

  get running(): boolean {
    return this.raf !== 0;
  }

  /** 直接设定当前位置（手势拖拽时用），会停止当前动画 */
  set(x: number, v = 0): void {
    this.stop();
    this.x = x;
    this.v = v;
    this.target = x;
    this.onFrame(x, v);
  }

  animateTo(target: number, opts: AnimateOptions = {}): void {
    this.target = target;

    if (prefersReducedMotion()) {
      this.stop();
      this.x = target;
      this.v = 0;
      this.onFrame(target, 0);
      opts.onSettle?.();
      return;
    }

    if (opts.curve) {
      // 曲线模式：从当前位置按 cubic-bezier 走到目标（中途被打断则从当前值重新起步）
      this.tween = {
        from: this.x,
        to: target,
        start: nowMs(),
        duration: Math.max(1, opts.curve.duration),
        easing: opts.curve.easing,
        onSettle: opts.onSettle,
      };
      this.onSettle = undefined;
      this.v = 0;
      if (!this.raf) {
        this.last = nowMs();
        this.raf = requestAnimationFrame(this.tick);
      }
      return;
    }

    this.tween = null;
    this.cfg = opts.config ? { m: 1, ...opts.config } : SPRINGS[opts.preset ?? 'soft'];
    if (opts.velocity !== undefined) this.v = opts.velocity;
    this.onSettle = opts.onSettle;
    if (!this.raf) {
      this.last = nowMs();
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  /** 立即停住，不再回调 */
  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.tween = null;
    this.onSettle = undefined;
  }

  private tick = (now: number): void => {
    this.raf = 0;

    if (this.tween) {
      const tw = this.tween;
      const dt = Math.max(0.001, (now - this.last) / 1000);
      this.last = now;
      const t = Math.min(1, Math.max(0, (now - tw.start) / tw.duration));
      const next = tw.from + (tw.to - tw.from) * evalCubicBezier(tw.easing, t);
      this.v = (next - this.x) / dt;
      this.x = next;
      if (t >= 1) {
        this.x = tw.to;
        this.v = 0;
        this.tween = null;
        this.onFrame(this.x, 0);
        tw.onSettle?.();
        return;
      }
      this.onFrame(this.x, this.v);
      this.raf = requestAnimationFrame(this.tick);
      return;
    }

    const frameDt = Math.min(0.064, Math.max(0, (now - this.last) / 1000));
    this.last = now;

    const { k, c, m } = this.cfg;
    let remaining = frameDt;
    while (remaining > 0) {
      const h = Math.min(1 / 240, remaining);
      remaining -= h;
      const a = (-k * (this.x - this.target) - c * this.v) / m;
      this.v += a * h;
      this.x += this.v * h;
    }

    // 收尾阈值：残余位移必须落到总行程的万分之 0.8 以内（861px 的歌词 sheet 也只差 < 0.7px，已亚像素），
    // 收尾那一帧把 x 置成 target 时才不会出现「快到位了又整帧闪到终点」的顿挫。
    const eps = Math.max(0.0008, Math.abs(this.target) * 0.00015);
    if (Math.abs(this.x - this.target) < eps && Math.abs(this.v) < Math.max(0.006, eps * 12)) {
      this.x = this.target;
      this.v = 0;
      this.onFrame(this.x, 0);
      const done = this.onSettle;
      this.onSettle = undefined;
      done?.();
      return;
    }

    this.onFrame(this.x, this.v);
    this.raf = requestAnimationFrame(this.tick);
  };
}
