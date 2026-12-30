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

/** 深色主题氛围色：尽量保留封面色彩（暗部仍可辨认出色相），刺眼时才自动降低饱和度并微微抬亮 */
function darkTint(h: number, rawSat: number, rawLight: number): RGB {
  const glare = glareOf(rawSat, rawLight);
  const sat = clamp(rawSat * 1.08, 0.42, 0.74) * (1 - glare * 0.34);
  const light = 0.255 + glare * 0.03;
  return hslToRgb(h, sat, light);
}

/** 浅色主题氛围色：明显可辨的粉彩，刺眼时自动收敛饱和度并把明度抬高一点 */
function lightTint(h: number, rawSat: number, rawLight: number, lift = 0): RGB {
  const glare = glareOf(rawSat, rawLight);
  const sat = clamp(rawSat * 1.05, 0.5, 0.78) * (1 - glare * 0.34);
  const light = clamp(0.8 + lift + glare * 0.04, 0.78, 0.9);
  return hslToRgb(h, sat, light);
}

/**
 * 二级菜单 / 弹层表面色（参考 Material You tonal surface）：
 * 只借用封面主 / 辅色相，饱和度克制、明度按主题分层：
 * - 浅色：高明度瓷白（L≈0.94）带封面淡彩，比粉彩大背景明显更亮、更「收」，不会跟背景糊成一片；
 * - 深色：提亮一档的暗面（L≈0.245 → 0.205）带低饱和封面色相，比大背景更浅、更有体积感，边界靠描边和投影分开；
 * - 高饱和霓虹封面同样按刺眼度收敛饱和度，避免菜单变成荧光色块。
 */
function menuSurface(h: number, rawSat: number, rawLight: number, layer: 0 | 1, theme: 'light' | 'dark'): RGB {
  const glare = glareOf(rawSat, rawLight);
  if (theme === 'light') {
    const sat = clamp(rawSat * (layer ? 0.78 : 0.84), layer ? 0.42 : 0.46, layer ? 0.56 : 0.6) * (1 - glare * 0.28);
    const light = (layer ? 0.914 : 0.943) + glare * (layer ? 0 : 0.01);
    return hslToRgb(h, sat, light);
  }
  // 深色表面比大背景亮一档（L≈0.245 → 0.205）、饱和度更低：形成「抬高的一层」，
  // 即使背后正好是同色系的封面/卡片，也靠明度差 + 描边 + 模糊区分开，不会糊在一起
  const sat = clamp(rawSat * (layer ? 0.46 : 0.52), layer ? 0.22 : 0.26, layer ? 0.34 : 0.38) * (1 - glare * 0.25);
  const light = (layer ? 0.205 : 0.245) + glare * 0.015;
  return hslToRgb(h, sat, light);
}

function makePalette(h1: number, s1: number, l1: number, h2: number, s2: number, l2: number): CoverColors {
  return {
    primary: toRgbTriple(darkTint(h1, s1, l1)),
    secondary: toRgbTriple(darkTint(h2, s2, l2)),
    lightPrimary: toRgbTriple(lightTint(h1, s1, l1)),
    lightSecondary: toRgbTriple(lightTint(h2, s2, l2, 0.03)),
    darkMenu: toRgbTriple(menuSurface(h1, s1, l1, 0, 'dark')),
    darkMenu2: toRgbTriple(menuSurface(h2, s2, l2, 1, 'dark')),
    lightMenu: toRgbTriple(menuSurface(h1, s1, l1, 0, 'light')),
    lightMenu2: toRgbTriple(menuSurface(h2, s2, l2, 1, 'light')),
  };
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

/** 把双主题色板写到根元素 CSS 变量；传 null 则恢复默认氛围色。
 *  `wash` 为取色浓度（0..1，0.5 为默认观感）：越小浮层表面越接近中性灰，越大越贴近封面淡彩。 */
export function applyCoverColors(colors: CoverColors | null, wash = 1): void {
  const root = document.documentElement;
  const c = colors || FALLBACK_COVER_COLORS;
  root.style.setProperty('--cover-rgb', c.primary);
  root.style.setProperty('--cover-rgb-2', c.secondary);
  root.style.setProperty('--cover-light-rgb', c.lightPrimary);
  root.style.setProperty('--cover-light-rgb-2', c.lightSecondary);
  // 二级菜单 / 弹层的取色表面：按取色浓度在中性灰 ↔ 封面淡彩之间插值
  const w = Math.min(1, Math.max(0, Number.isFinite(wash) ? wash : 1));
  root.style.setProperty('--menu-dark-rgb', mixTriple(c.darkMenu, w));
  root.style.setProperty('--menu-dark-rgb-2', mixTriple(c.darkMenu2, w));
  root.style.setProperty('--menu-light-rgb', mixTriple(c.lightMenu, w));
  root.style.setProperty('--menu-light-rgb-2', mixTriple(c.lightMenu2, w));
}

/** 把 "r, g, b" 按强度 w 向「同亮度中性灰」插值：w=1 原色，w=0 纯灰 */
function mixTriple(triple: string, w: number): string {
  const parts = triple.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((v) => !Number.isFinite(v))) return triple;
  const [r, g, b] = parts;
  // 用感知亮度（Rec.709）求中性灰，避免深色被拉成过灰的中间调
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const mix = (v: number) => Math.round(y + (v - y) * w);
  return `${mix(r)}, ${mix(g)}, ${mix(b)}`;
}
