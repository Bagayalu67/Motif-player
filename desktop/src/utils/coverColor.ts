/**
 * 封面取色（v0.14.9 重做）：从当前播放歌曲的封面里提取色相，生成「深色 / 浅色」两套背景色板。
 *
 * 设计原则（对应「看起来舒服、不刺眼」）：
 * - 只从封面取「色相」，明度与饱和度统一由主题约束，不直接把封面的高饱和色铺到整窗；
 * - 深色主题：低明度（L≈20%）+ 中低饱和（S≈22~45%）→ 沉稳的暗色调，有封面情绪但不刺眼；
 * - 浅色主题：高明度（L≈90~93%）+ 柔粉彩（S≈20~42%）→ 像被白纸稀释过的水彩，衬托深色文字；
 * - 配额与饱和度再做上限约束，避免霓虹色封面把氛围带偏。
 *
 * 性能：只在换歌时跑一次；封面降采样到 32×32 后按色桶加权统计，无第三方库。
 */

export interface CoverColors {
  /** 深色主题背景光晕主色 "r, g, b" */
  primary: string;
  /** 深色主题背景光晕辅色 "r, g, b" */
  secondary: string;
  /** 浅色主题背景光晕主色 "r, g, b" */
  lightPrimary: string;
  /** 浅色主题背景光晕辅色 "r, g, b" */
  lightSecondary: string;
  /** 深色主题二级菜单 / 弹层表面主色（Material You 式 tonal surface，下称 darkMenu） */
  darkMenu: string;
  /** 深色主题二级菜单 / 弹层表面辅色（渐变底部） */
  darkMenu2: string;
  /** 浅色主题二级菜单 / 弹层表面主色（奶白带封面色相） */
  lightMenu: string;
  /** 浅色主题二级菜单 / 弹层表面辅色（渐变底部） */
  lightMenu2: string;
}

type RGB = [number, number, number];

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

const toRgbTriple = (c: RGB) => `${c[0]}, ${c[1]}, ${c[2]}`;

/**
 * 刺眼度（0 ~ 1）：只看颜色的绝对彩度（chroma）与明度。
 * 低饱和 / 偏暗的颜色几乎不触发；只有高饱和又明亮的霓虹色才会被自动收敛。
 */
function glareOf(sat: number, light: number): number {
  const chroma = sat * (1 - Math.abs(2 * light - 1));
  const impact = chroma * (0.55 + 0.45 * light);
  return clamp((impact - 0.56) / 0.4, 0, 1);
}

/* ---------- OKLCH（感知均匀色彩空间）：深色氛围色在这里生成 ----------
   旧做法直接在 HSL 里给一个固定的 L=0.255 和最低 S=0.42，红色 / 橙色这类高彩度封面
   会得到一大片很浓的暗红，铺满整屏就刺眼。改到 OKLCH 后可以分开控制「明度」和「彩度」：
   明度固定在暗部，彩度压到很低并设上限，红色等暖色再额外收一档 —— 无论什么封面，
   都只是同一间暗房里换了不同颜色的微弱灯光。 */
type OKLCH = { l: number; c: number; h: number };

function srgbToLinear(v: number): number {
  const n = v / 255;
  return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
}

function linearToSrgb(v: number): number {
  const n = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(0, v), 1 / 2.4) - 0.055;
  return Math.round(clamp(n, 0, 1) * 255);
}

function oklabToLinear(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function rgbToOklch(r: number, g: number, b: number): OKLCH {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.sqrt(a * a + bb * bb);
  let H = (Math.atan2(bb, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: H };
}

/** OKLCH → sRGB；若超出色域就逐步降低彩度（宁可更灰，也不裁切偏色） */
function oklchToRgb(L: number, C: number, H: number): RGB {
  const hr = (H * Math.PI) / 180;
  const cos = Math.cos(hr);
  const sin = Math.sin(hr);
  let c = C;
  for (let i = 0; i < 16; i++) {
    const [r, g, b] = oklabToLinear(L, c * cos, c * sin);
    if (r >= -0.0005 && r <= 1.0005 && g >= -0.0005 && g <= 1.0005 && b >= -0.0005 && b <= 1.0005) {
      return [linearToSrgb(r), linearToSrgb(g), linearToSrgb(b)];
    }
    c *= 0.93;
  }
  const [r, g, b] = oklabToLinear(L, 0, 0);
  return [linearToSrgb(r), linearToSrgb(g), linearToSrgb(b)];
}

const oklchOfHsl = (h: number, s: number, l: number): OKLCH => rgbToOklch(...hslToRgb(h, s, l));

/** 带符号的色相差（-180 ~ 180） */
function signedHueDelta(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

/**
 * 深色主题氛围色：
 * - 明度固定在暗部偏中（主色 0.36 / 辅色 0.322，OKLCH L），不再跟着封面忽明忽暗；
 * - 彩度压到源色的 50%，上限：暖色（OKLCH 色相 12°–82°，红 / 橙 / 金）0.058，其余 0.076；
 *   暖色自动再抬一点明度并收敛一档，视觉上更接近「暗红光晕」而不是「警报灯」；
 * - 无彩色封面给一点点最低彩度，保住微弱色相但不至于变成灰片。
 */
function darkTint(src: OKLCH, lightness: number, chromaScale = 1): RGB {
  const base = (src.h + 360) % 360;
  const warm = base >= 12 && base <= 82;
  const cCap = warm ? 0.058 : 0.076;
  const c = clamp(src.c * 0.5 * chromaScale, 0.02, cCap) * (warm ? 0.86 : 1);
  return oklchToRgb(lightness + (warm ? 0.014 : 0), c, base);
}

function makePalette(h1: number, s1: number, l1: number, h2: number, s2: number, l2: number): CoverColors {
  const pSrc = oklchOfHsl(h1, s1, l1);
  const sSrc = oklchOfHsl(h2, s2, l2);
  // 深色辅色只允许和主色相差 ±16°：两个光团读起来是同一盏灯的不同角落，
  // 而不是紫 + 青 / 粉 + 橙那种双色相糖果渐变（浅色主题仍沿用原提取结果）
  const delta = signedHueDelta(pSrc.h, sSrc.h);
  const clamped = Math.abs(delta) > 16 ? Math.sign(delta || 1) * 16 : delta;
  const sAdj: OKLCH = { ...sSrc, h: (pSrc.h + clamped + 360) % 360 };
  return {
    primary: toRgbTriple(darkTint(pSrc, 0.36)),
    secondary: toRgbTriple(darkTint(sAdj, 0.322, 0.86)),
    lightPrimary: toRgbTriple(lightTint(h1, s1, l1)),
    lightSecondary: toRgbTriple(lightTint(h2, s2, l2, 0.03)),
    darkMenu: toRgbTriple(surfaceTint(pSrc, 0.318, 1, 'dark')),
    darkMenu2: toRgbTriple(surfaceTint(sAdj, 0.286, 0.9, 'dark')),
    lightMenu: toRgbTriple(surfaceTint(pSrc, 0.965, 1, 'light')),
    lightMenu2: toRgbTriple(surfaceTint(sAdj, 0.94, 0.9, 'light')),
  };
}

/** 浅色主题氛围色：明显可辨的粉彩，刺眼时自动收敛饱和度并把明度抬高一点 */
function lightTint(h: number, rawSat: number, rawLight: number, lift = 0): RGB {
  const glare = glareOf(rawSat, rawLight);
  const sat = clamp(rawSat * 1.05, 0.5, 0.78) * (1 - glare * 0.34);
  const light = clamp(0.8 + lift + glare * 0.04, 0.78, 0.9);
  return hslToRgb(h, sat, light);
}

/**
 * 右键菜单 / 弹层 / 下拉表面色：和背景氛围色共用同一套 OKLCH 约束，不再走旧的多色相提取：
 * - 与氛围色同一色相族（辅色同样被夹在主色 ±16° 内，不会出现棕 + 紫的双色相渐变）；
 * - 彩度同样压到很低并设上限（暖色再收一档），只是比背景光晕的明度更暗 / 更亮一点，形成「抬高的一层」；
 * - 深色：比页面底色略亮一档的暗面（L≈0.318 / 0.286）；浅色：带极淡封面色相的瓷白（L≈0.965 / 0.94）。
 */
function surfaceTint(src: OKLCH, lightness: number, chromaScale = 1, theme: 'dark' | 'light' = 'dark'): RGB {
  const base = (src.h + 360) % 360;
  if (theme === 'light') {
    const c = clamp(src.c * 0.085 * chromaScale, 0.004, 0.012);
    return oklchToRgb(lightness, c, base);
  }
  const warm = base >= 12 && base <= 82;
  const cCap = warm ? 0.04 : 0.052;
  const c = clamp(src.c * 0.32 * chromaScale, 0.012, cCap) * (warm ? 0.86 : 1);
  return oklchToRgb(lightness, c, base);
}

/** 无封面 / 封面无彩色时的默认色板：暗梅紫 → 粉彩藕粉 */
export const FALLBACK_COVER_COLORS: CoverColors = makePalette(340, 0.55, 0.5, 268, 0.45, 0.55);

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** 从 32×32 降采样的 RGBA 像素中取主色相 / 辅色相，生成双主题色板 */
export function extractColorsFromPixels(data: Uint8ClampedArray): CoverColors | null {
  const buckets = new Map<number, { r: number; g: number; b: number; w: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 160) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const val = max / 255;
    const sat = max === 0 ? 0 : (max - min) / max;
    // 跳过近黑 / 灰白等无彩色像素，只让有颜色的像素参与取色
    if (val < 0.14 || sat < 0.18) continue;
    const w = sat * sat * (0.25 + val);
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const cur = buckets.get(key);
    if (cur) {
      cur.r += r * w;
      cur.g += g * w;
      cur.b += b * w;
      cur.w += w;
    } else {
      buckets.set(key, { r: r * w, g: g * w, b: b * w, w });
    }
  }
  if (!buckets.size) return null;
  const sorted = [...buckets.values()].sort((x, y) => y.w - x.w);
  const avg = (c: { r: number; g: number; b: number; w: number }): RGB => [
    Math.round(c.r / c.w),
    Math.round(c.g / c.w),
    Math.round(c.b / c.w),
  ];
  const [pHue, pSat, pLight] = rgbToHsl(...avg(sorted[0]));

  // 辅色：在主色之后找一个色相明显不同的色桶；找不到就把主色色相偏转 38°
  let sHue = (pHue + 38) % 360;
  let sSat = pSat * 0.9;
  let sLight = pLight;
  for (const c of sorted.slice(1, 12)) {
    const [h, s, l] = rgbToHsl(...avg(c));
    if (hueDistance(h, pHue) >= 32) {
      sHue = h;
      sSat = s;
      sLight = l;
      break;
    }
  }
  return makePalette(pHue, pSat, pLight, sHue, sSat, sLight);
}

function loadImage(url: string, timeoutMs: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    let done = false;
    // 超时按 0ms 处理：不阻塞换歌，直接回退默认色板
    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      reject(new Error('timeout'));
    }, timeoutMs);
    img.onload = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      reject(new Error('load failed'));
    };
    img.src = url;
  });
}

/** 从封面 URL 提取双主题色板；加载或绘制失败返回 null（调用方回退默认色） */
export async function extractCoverColors(coverUrl: string, timeoutMs = 5000): Promise<CoverColors | null> {
  if (!coverUrl) return null;
  const candidates: string[] = [];
  if (/^https?:/i.test(coverUrl)) {
    candidates.push(`kgmedia://image/?url=${encodeURIComponent(coverUrl)}`);
    candidates.push(coverUrl);
  } else {
    candidates.push(coverUrl);
  }
  for (const url of candidates) {
    try {
      const img = await loadImage(url, timeoutMs);
      const n = 32;
      const canvas = document.createElement('canvas');
      canvas.width = n;
      canvas.height = n;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, n, n);
      const { data } = ctx.getImageData(0, 0, n, n);
      const colors = extractColorsFromPixels(data);
      if (colors) return colors;
    } catch {
      // 换下一个候选地址
    }
  }
  return null;
}

type Triple = [number, number, number];

const COVER_VAR_KEYS = [
  '--cover-rgb',
  '--cover-rgb-2',
  '--cover-light-rgb',
  '--cover-light-rgb-2',
  '--menu-dark-rgb',
  '--menu-dark-rgb-2',
  '--menu-light-rgb',
  '--menu-light-rgb-2',
] as const;

function parseTriple(triple: string): Triple {
  const parts = triple.split(',').map((s) => Number(s.trim()));
  return parts.length === 3 && parts.every((v) => Number.isFinite(v)) ? [parts[0], parts[1], parts[2]] : [0, 0, 0];
}

const formatTriple = (t: Triple) => `${Math.round(t[0])}, ${Math.round(t[1])}, ${Math.round(t[2])}`;

/** 把 "r, g, b" 按强度 w 向「同亮度中性灰」插值：w=1 原色，w=0 纯灰 */
function mixTriple(triple: string, w: number): Triple {
  const [r, g, b] = parseTriple(triple);
  // 用感知亮度（Rec.709）求中性灰，避免深色被拉成过灰的中间调
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [y + (r - y) * w, y + (g - y) * w, y + (b - y) * w];
}

let tweenRaf = 0;
let currentVars: Record<string, Triple> | null = null;

/** 把双主题色板写到根元素 CSS 变量；传 null 则恢复默认氛围色。
 *  `wash` 为取色浓度（0..1，0.5 为默认观感）：越小，浮层表面越接近中性灰，越大越贴近封面淡彩。
 *  `durationMs > 0` 时从当前颜色平滑过渡到目标色（换歌时像灯光慢慢变色）；0 则立即生效。 */
export function applyCoverColors(colors: CoverColors | null, wash = 1, durationMs = 0): void {
  const root = document.documentElement;
  const c = colors || FALLBACK_COVER_COLORS;
  const w = Math.min(1, Math.max(0, Number.isFinite(wash) ? wash : 1));
  const target: Record<string, Triple> = {
    '--cover-rgb': parseTriple(c.primary),
    '--cover-rgb-2': parseTriple(c.secondary),
    '--cover-light-rgb': parseTriple(c.lightPrimary),
    '--cover-light-rgb-2': parseTriple(c.lightSecondary),
    '--menu-dark-rgb': mixTriple(c.darkMenu, w),
    '--menu-dark-rgb-2': mixTriple(c.darkMenu2, w),
    '--menu-light-rgb': mixTriple(c.lightMenu, w),
    '--menu-light-rgb-2': mixTriple(c.lightMenu2, w),
  };
  if (tweenRaf) {
    cancelAnimationFrame(tweenRaf);
    tweenRaf = 0;
  }
  const reduce =
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const from = currentVars;
  const write = (vars: Record<string, Triple>) => {
    for (const key of COVER_VAR_KEYS) root.style.setProperty(key, formatTriple(vars[key] || target[key]));
    currentVars = vars;
  };
  if (!from || durationMs <= 0 || reduce) {
    write(target);
    return;
  }
  const startedAt = performance.now();
  const frame = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
    const e = 0.5 - 0.5 * Math.cos(Math.PI * t); // 正弦缓入缓出：起止都没有突变
    const next: Record<string, Triple> = {};
    for (const key of COVER_VAR_KEYS) {
      const a = from[key] || target[key];
      const b = target[key];
      next[key] = [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
    }
    write(next);
    if (t < 1) {
      tweenRaf = requestAnimationFrame(frame);
    } else {
      tweenRaf = 0;
      write(target);
    }
  };
  tweenRaf = requestAnimationFrame(frame);
}

