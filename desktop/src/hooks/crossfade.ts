/**
 * 交叉淡化（crossfade）引擎：只负责「两路音频的音量斜坡」，不介入取流、错误重试与队列逻辑。
 *
 * 设计要点
 * - 双 deck：A 是正在出声的 <audio>，B 是下一首的 <audio>。切歌时 A 淡出、B 淡入，
 *   两者在 crossfadeDuration 内重叠，因此必须有两路声音同时存在（单实例物理上做不到）。
 * - 两条通路：
 *   1) 未启用 Web Audio（均衡器 / 调音 / 人声分离都没开）→ 直接调 element.volume。
 *      这条是默认通路：走直连播放，不需要等 kgmedia 代理把整首下载完再出声。
 *   2) 已启用 Web Audio → 走 GainNode，样本级精确。
 * - 曲线：线性音量「听起来」不是等响的，两首歌重叠的中段会明显发闷。
 *   这里用等功率（equal-power）曲线：out = cos(θ)、in = sin(θ)，θ 从 0 到 π/2，
 *   两路功率之和恒为 1，交叉点听感平滑。
 * - 主音量（scale）与淡化系数分离：直连通路写进 element.volume 的是 fade × 主音量，
 *   避免淡化过程把用户设定的音量（比如 30%）冲成 100%。
 * - 可中断：任何一次新的切歌 / 硬切都调用 cancelCrossfade()，把两路恢复到确定状态。
 */

export interface FadeTarget {
  /** <audio> 元素 */
  el: HTMLAudioElement;
  /** Web Audio 通路时的增益节点（直连通路传 null） */
  gain: GainNode | null;
}

export interface CrossfadeOptions {
  /** 淡出方（当前歌曲） */
  from: FadeTarget;
  /** 淡入方（下一首） */
  to: FadeTarget;
  /** 时长（毫秒） */
  durationMs: number;
  /** 主音量（0..1）。直连通路下会与淡化系数相乘写进 element.volume */
  scale?: number;
  /** 淡出方收尾后回调（用于销毁旧 deck） */
  onFromDone?: () => void;
}

interface RestoreSpec {
  target: FadeTarget;
  value: number;
  scale: number;
}

interface FadeJob {
  raf: number;
  /** 置 true 表示已被取消，step 下一帧会退出 */
  cancelled: boolean;
  /** 取消时把淡出方恢复到该淡化系数（被中断时通常不需要） */
  restoreOnCancel?: RestoreSpec;
  /** 取消时要把哪些目标静音 */
  muteOnCancel?: FadeTarget[];
  resolve: (completed: boolean) => void;
}

let job: FadeJob | null = null;

/** 当前是否有正在进行的淡化 */
export function isCrossfading(): boolean {
  return job !== null;
}

/** 等功率曲线：t=0 → (1, 0)，t=1 → (0, 1) */
function equalPower(t: number): { out: number; in: number } {
  const theta = (Math.min(1, Math.max(0, t)) * Math.PI) / 2;
  return { out: Math.cos(theta), in: Math.sin(theta) };
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
}

/** 写入某一路的淡化系数：有 GainNode 走增益节点，否则直接写 element.volume（乘上主音量） */
export function applyVolume(target: FadeTarget | null | undefined, value: number, scale = 1): void {
  if (!target) return;
  const v = clamp01(value);
  if (target.gain) {
    const ctx = target.gain.context;
    try {
      target.gain.gain.cancelScheduledValues(ctx.currentTime);
      target.gain.gain.setValueAtTime(v, ctx.currentTime);
    } catch (e) {
      try {
        target.gain.gain.value = v;
      } catch (err) {
        /* ignore */
      }
    }
    return;
  }
  // 直连通路：element.volume = 淡化系数 × 主音量
  target.el.volume = clamp01(v * clamp01(scale));
}

/** 读取某一路当前的淡化系数（0..1，不含主音量） */
export function currentVolume(target: FadeTarget | null | undefined, scale = 1): number {
  if (!target) return 0;
  if (target.gain) {
    try {
      return clamp01(target.gain.gain.value);
    } catch (e) {
      return 0;
    }
  }
  const s = clamp01(scale);
  if (s <= 0.0001) return 0;
  return clamp01(target.el.volume / s);
}

/** 把某一路直接设成指定淡化系数（无动画），用于 deck 初始化 */
export function setVolumeImmediate(target: FadeTarget | null | undefined, value: number, scale = 1): void {
  applyVolume(target, value, scale);
}

/**
 * 中断正在进行的淡化，并把两路恢复到确定状态。
 * @param restoreTo 若提供，取消时把该目标设回该淡化系数（否则按 job 记录的规则处理）
 */
export function cancelCrossfade(restoreTo?: { target: FadeTarget; value: number; scale?: number }): void {
  const cur = job;
  if (!cur) {
    if (restoreTo) applyVolume(restoreTo.target, restoreTo.value, restoreTo.scale ?? 1);
    return;
  }
  cur.cancelled = true;
  cancelAnimationFrame(cur.raf);
  job = null;
  if (restoreTo) {
    applyVolume(restoreTo.target, restoreTo.value, restoreTo.scale ?? 1);
  } else {
    if (cur.restoreOnCancel) applyVolume(cur.restoreOnCancel.target, cur.restoreOnCancel.value, cur.restoreOnCancel.scale);
    for (const t of cur.muteOnCancel || []) applyVolume(t, 0, 1);
  }
  cur.resolve(false);
}

/**
 * 开始一次交叉淡化。
 * 返回「是否正常跑完」的 Promise：被中断时 resolve(false)。
 */
export function startCrossfade(opts: CrossfadeOptions): Promise<boolean> {
  cancelCrossfade();
  const scale = clamp01(opts.scale ?? 1);
  const fromStart = currentVolume(opts.from, scale);
  const toStart = currentVolume(opts.to, scale);
  const durationMs = Math.max(200, opts.durationMs);
  const startedAt = performance.now();

  // 起始时刻先把两路摆到已知状态，避免上一轮残留音量导致跳变
  applyVolume(opts.from, fromStart, scale);
  applyVolume(opts.to, toStart, scale);

  return new Promise<boolean>((resolve) => {
    const me: FadeJob = {
      raf: 0,
      cancelled: false,
      // 淡出方被中断时保持原音量（不要突然静音），淡入方一律静音
      restoreOnCancel: { target: opts.from, value: fromStart, scale },
      muteOnCancel: [opts.to],
      resolve,
    };
    job = me;

    const step = () => {
      if (me.cancelled || job !== me) return;
      const t = Math.min(1, (performance.now() - startedAt) / durationMs);
      const curve = equalPower(t);
      // 从「起始音量」过渡到曲线目标值，保证中途接管也连续
      applyVolume(opts.from, fromStart * curve.out, scale);
      applyVolume(opts.to, toStart + (1 - toStart) * curve.in, scale);

      if (t >= 1) {
        job = null;
        applyVolume(opts.from, 0, scale);
        applyVolume(opts.to, 1, scale);
        try {
          opts.onFromDone?.();
        } catch (e) {
          /* ignore */
        }
        resolve(true);
        return;
      }
      me.raf = requestAnimationFrame(step);
    };
    me.raf = requestAnimationFrame(step);
  });
}

/**
 * 单边淡出：用于「暂停」这类只需要把当前声音收掉的场景。
 * 被中断时 resolve(false)。
 */
export function fadeOut(target: FadeTarget, durationMs = 200, scale = 1): Promise<boolean> {
  cancelCrossfade();
  const start = currentVolume(target, scale);
  const dur = Math.max(60, durationMs);
  const t0 = performance.now();

  return new Promise<boolean>((resolve) => {
    const me: FadeJob = {
      raf: 0,
      cancelled: false,
      restoreOnCancel: { target, value: start, scale },
      resolve,
    };
    job = me;
    const step = () => {
      if (me.cancelled || job !== me) return;
      const p = Math.min(1, (performance.now() - t0) / dur);
      applyVolume(target, start * (1 - p), scale);
      if (p >= 1) {
        job = null;
        applyVolume(target, 0, scale);
        resolve(true);
        return;
      }
      me.raf = requestAnimationFrame(step);
    };
    me.raf = requestAnimationFrame(step);
  });
}

/** 单边淡入：把某一路从当前值拉到满 */
export function fadeIn(target: FadeTarget, durationMs = 200, scale = 1): Promise<boolean> {
  cancelCrossfade();
  const start = currentVolume(target, scale);
  const dur = Math.max(60, durationMs);
  const t0 = performance.now();

  return new Promise<boolean>((resolve) => {
    const me: FadeJob = {
      raf: 0,
      cancelled: false,
      resolve,
    };
    job = me;
    const step = () => {
      if (me.cancelled || job !== me) return;
      const p = Math.min(1, (performance.now() - t0) / dur);
      applyVolume(target, start + (1 - start) * equalPower(p).in, scale);
      if (p >= 1) {
        job = null;
        applyVolume(target, 1, scale);
        resolve(true);
        return;
      }
      me.raf = requestAnimationFrame(step);
    };
    me.raf = requestAnimationFrame(step);
  });
}
