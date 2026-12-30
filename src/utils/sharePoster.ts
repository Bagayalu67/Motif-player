/**
 * 分享图片生成（歌词海报 / 听歌周报长图）。
 * 复用现有封面取色（utils/coverColor）与 StatsPage 的听歌统计数据，
 * 纯 Canvas 绘制，返回 PNG dataURL，由主进程保存到文件或写入剪贴板。
 */
import { ListeningStats } from '../services/storage';
import { CoverColors, FALLBACK_COVER_COLORS, extractColorsFromPixels } from './coverColor';
import { LyricLine, Song } from '../types';

type RGB = [number, number, number];

const FONT = '"PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif';
const font = (size: number, weight = 600) => `${weight} ${size}px ${FONT}`;

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

function parseTriple(triple: string): RGB {
  const parts = String(triple || '')
    .split(',')
    .map((s) => Number(s.trim()));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) return [parts[0], parts[1], parts[2]];
  return [250, 45, 72];
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

const css = (c: RGB, alpha = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const raw = String(text || '');
  if (ctx.measureText(raw).width <= maxWidth) return raw;
  let out = raw;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmtDuration(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  return `${h} 小时 ${m % 60} 分`;
}

/** 四宫格用的短时长：1时41分 / 56分钟 / 45秒，避免长文本在卡片内被截断 */
function fmtShort(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}分钟`;
  return `${Math.floor(m / 60)}时${m % 60}分`;
}

function loadImage(url: string, timeoutMs = 5000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    let done = false;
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

function paletteFromImage(img: HTMLImageElement): CoverColors | null {
  try {
    const n = 32;
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, n, n);
    const { data } = ctx.getImageData(0, 0, n, n);
    return extractColorsFromPixels(data);
  } catch {
    return null;
  }
}

export interface PosterAssets {
  image: HTMLImageElement | null;
  colors: CoverColors;
}

/** 加载封面位图并从同一张图取色，避免二次请求与跨域污染 */
export async function loadPosterAssets(coverUrl?: string): Promise<PosterAssets> {
  if (!coverUrl) return { image: null, colors: FALLBACK_COVER_COLORS };
  const candidates: string[] = [];
  if (/^https?:/i.test(coverUrl)) {
    candidates.push(`kgmedia://image/?url=${encodeURIComponent(coverUrl)}`);
    candidates.push(coverUrl);
  } else {
    candidates.push(coverUrl);
  }
  for (const url of candidates) {
    try {
      const img = await loadImage(url);
      const colors = paletteFromImage(img);
      return { image: img, colors: colors || FALLBACK_COVER_COLORS };
    } catch {
      /* 尝试下一个候选地址 */
    }
  }
  return { image: null, colors: FALLBACK_COVER_COLORS };
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  round: boolean,
  ring = 'rgba(255,255,255,0.16)'
) {
  ctx.save();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();
  const iw = img.naturalWidth || 1;
  const ih = img.naturalHeight || 1;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
  if (round) {
    roundRect(ctx, x, y, w, h, radius);
    ctx.strokeStyle = ring;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/**
 * 品牌图标：直接按 build/icon.svg 的几何绘制——#FF375E 圆角方块 + 6 根白色圆头声波柱，
 * 与桌面 / 任务栏 / 安装包里的应用图标一致（不再用字母 M 占位）。
 */
function drawBrandMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const s = size / 512;
  ctx.save();
  ctx.fillStyle = '#FF375E';
  roundRect(ctx, x, y, size, size, 116 * s);
  ctx.fill();
  // 原图标声波组：translate(107.4, 99.1) scale(12.6)，线宽 2.6，圆头线帽（24×24 网格）
  const bars: Array<[number, number, number]> = [
    [2, 10, 13],
    [6, 6, 17],
    [10, 3, 21],
    [14, 8, 15],
    [18, 5, 18],
    [22, 10, 13],
  ];
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.6 * 12.6 * s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const px = (v: number) => x + (107.4 + v * 12.6) * s;
  const py = (v: number) => y + (99.1 + v * 12.6) * s;
  ctx.beginPath();
  for (const [bx, y1, y2] of bars) {
    ctx.moveTo(px(bx), py(y1));
    ctx.lineTo(px(bx), py(y2));
  }
  ctx.stroke();
  ctx.restore();
}

export type PosterTheme = 'dark' | 'light';

export interface PosterOptions {
  /** 取色浓度 0-100：越高封面取色越浓，越低越接近中性底色 */
  colorStrength?: number;
  /** 深色 / 浅色海报（歌词与文字颜色随主题反转） */
  theme?: PosterTheme;
}

/** 歌词海报：1080 × 1440，封面 + 当前歌词片段 + 底部品牌 */
export function drawLyricPoster(
  song: Song,
  lines: LyricLine[],
  activeIndex: number,
  assets: PosterAssets,
  options: PosterOptions = {}
): string {
  const W = 1080;
  const H = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');

  const light = options.theme === 'light';
  const k = clamp((options.colorStrength ?? 60) / 100, 0, 1);
  const primary = parseTriple(assets.colors.primary);
  const secondary = parseTriple(assets.colors.secondary);
  const accentA = mix(primary, [255, 255, 255], 0.58);
  const accentB = mix(secondary, [255, 255, 255], 0.46);

  // 取色浓度控制封面颜色混入背景的比例：0 = 接近中性底色，100 = 封面颜色主导
  const neutral: RGB = light ? [246, 243, 249] : [10, 9, 14];
  const mid: RGB = light ? mix(neutral, [255, 255, 255], 0.6) : [15, 13, 21];
  const tint = light ? 0.08 + 0.42 * k : 0.12 + 0.68 * k;
  const deepA = mix(neutral, primary, tint);
  const deepB = mix(neutral, secondary, tint);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, css(deepA));
  bg.addColorStop(0.52, css(mid));
  bg.addColorStop(1, css(deepB));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glowAlpha = light ? 0.08 + 0.34 * k : 0.14 + 0.4 * k;
  const glowMidAlpha = light ? 0.03 + 0.14 * k : 0.04 + 0.14 * k;
  const glow = ctx.createRadialGradient(180, 120, 0, 180, 120, 780);
  glow.addColorStop(0, css(mix(primary, [255, 255, 255], light ? 0.25 : 0.18), glowAlpha));
  glow.addColorStop(0.55, css(primary, glowMidAlpha));
  glow.addColorStop(1, css(primary, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const glow2Alpha = light ? 0.06 + 0.26 * k : 0.08 + 0.38 * k;
  const glow2 = ctx.createRadialGradient(W - 120, H * 0.72, 0, W - 120, H * 0.72, 760);
  glow2.addColorStop(0, css(secondary, glow2Alpha));
  glow2.addColorStop(1, css(secondary, 0));
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  // 深色 / 浅色主题下的文字与装饰颜色
  const T = light
    ? {
        title: '#1a1420',
        sub: 'rgba(26,20,32,0.62)',
        lyricActive: '#120d18',
        lyricInactive: 'rgba(26,20,32,0.42)',
        lyricTrans: 'rgba(26,20,32,0.58)',
        empty: 'rgba(26,20,32,0.45)',
        brand: 'rgba(26,20,32,0.92)',
        brandSub: 'rgba(26,20,32,0.45)',
        date: 'rgba(26,20,32,0.4)',
        divider: 'rgba(26,20,32,0.12)',
        foot: 'rgba(26,20,32,0.55)',
        footRight: 'rgba(26,20,32,0.4)',
        coverShadow: 'rgba(31,24,43,0.3)',
        ring: 'rgba(26,20,32,0.1)',
        placeholder: 'rgba(26,20,32,0.55)',
        dash: css(mix(primary, [26, 20, 32], 0.08), 0.85),
        activeGlow: css(mix(primary, [26, 20, 32], 0.1), 0.3),
      }
    : {
        title: '#ffffff',
        sub: 'rgba(255,255,255,0.58)',
        lyricActive: '#ffffff',
        lyricInactive: 'rgba(255,255,255,0.42)',
        lyricTrans: 'rgba(255,255,255,0.58)',
        empty: 'rgba(255,255,255,0.45)',
        brand: 'rgba(255,255,255,0.9)',
        brandSub: 'rgba(255,255,255,0.42)',
        date: 'rgba(255,255,255,0.38)',
        divider: 'rgba(255,255,255,0.12)',
        foot: 'rgba(255,255,255,0.4)',
        footRight: 'rgba(255,255,255,0.3)',
        coverShadow: 'rgba(0,0,0,0.55)',
        ring: 'rgba(255,255,255,0.16)',
        placeholder: 'rgba(255,255,255,0.7)',
        dash: css(accentA, 0.85),
        activeGlow: css(accentA, 0.45),
      };

  // 顶部品牌：真实应用图标 + 名称
  drawBrandMark(ctx, 72, 62, 56);
  ctx.fillStyle = T.brand;
  ctx.font = font(30, 800);
  ctx.fillText('Motify', 146, 102);
  ctx.fillStyle = T.brandSub;
  ctx.font = font(20, 600);
  ctx.fillText('歌词海报', 252, 102);
  const now = new Date();
  const dateTxt = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
  ctx.font = font(21, 500);
  ctx.fillStyle = T.date;
  ctx.fillText(dateTxt, W - 72 - ctx.measureText(dateTxt).width, 100);

  // 封面
  const coverSize = 392;
  const coverX = (W - coverSize) / 2;
  const coverY = 154;
  ctx.save();
  ctx.shadowColor = T.coverShadow;
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 26;
  ctx.fillStyle = css(primary, 0.6);
  roundRect(ctx, coverX, coverY, coverSize, coverSize, 36);
  ctx.fill();
  ctx.restore();
  if (assets.image) {
    drawImageCover(ctx, assets.image, coverX, coverY, coverSize, coverSize, 36, true, T.ring);
  } else {
    const ph = ctx.createLinearGradient(coverX, coverY, coverX + coverSize, coverY + coverSize);
    ph.addColorStop(0, css(accentA));
    ph.addColorStop(1, css(accentB));
    ctx.fillStyle = ph;
    roundRect(ctx, coverX, coverY, coverSize, coverSize, 36);
    ctx.fill();
    ctx.fillStyle = T.placeholder;
    ctx.font = font(120, 800);
    ctx.textAlign = 'center';
    ctx.fillText('♪', W / 2, coverY + coverSize / 2 + 40);
    ctx.textAlign = 'left';
  }

  // 歌名 / 歌手
  ctx.textAlign = 'center';
  ctx.fillStyle = T.title;
  ctx.font = font(46, 800);
  ctx.fillText(fitText(ctx, song.title || '未知歌曲', 920), W / 2, 624);
  ctx.fillStyle = T.sub;
  ctx.font = font(27, 500);
  const sub = [song.artist, song.album].filter(Boolean).join(' · ');
  ctx.fillText(fitText(ctx, sub || '未知歌手', 900), W / 2, 674);

  // 歌词片段（最多 4 行，当前句居中高亮）
  const maxLines = 4;
  const center = activeIndex >= 0 ? activeIndex : 0;
  let start = center - 1;
  if (lines.length > maxLines) start = clamp(start, 0, lines.length - maxLines);
  else start = 0;
  const snippet = lines.slice(start, start + maxLines);
  const localActive = center - start;

  if (!snippet.length) {
    ctx.fillStyle = T.empty;
    ctx.font = font(32, 500);
    ctx.fillText('纯音乐，请欣赏', W / 2, 900);
  } else {
    const activeLine = snippet[clamp(localActive, 0, snippet.length - 1)];
    const hasTr = Boolean(activeLine && activeLine.translation);
    // 细小的装饰短线
    ctx.fillStyle = T.dash;
    roundRect(ctx, W / 2 - 28, 742, 56, 5, 3);
    ctx.fill();

    const lineH = hasTr ? 88 : 82;
    let y = 826;
    snippet.forEach((l, i) => {
      const isActive = i === localActive;
      ctx.font = isActive ? font(44, 800) : font(32, 600);
      ctx.fillStyle = isActive ? T.lyricActive : T.lyricInactive;
      if (isActive) {
        ctx.save();
        ctx.shadowColor = T.activeGlow;
        ctx.shadowBlur = 26;
      }
      ctx.fillText(fitText(ctx, l.text, 900), W / 2, y);
      if (isActive) ctx.restore();
      y += lineH;
      if (isActive && hasTr && l.translation) {
        ctx.font = font(26, 500);
        ctx.fillStyle = T.lyricTrans;
        ctx.fillText(fitText(ctx, l.translation, 880), W / 2, y - 8);
        y += 46;
      }
    });
  }

  // 底部品牌行
  ctx.textAlign = 'left';
  ctx.fillStyle = T.divider;
  ctx.fillRect(72, H - 108, W - 144, 2);
  ctx.fillStyle = T.foot;
  ctx.font = font(22, 500);
  ctx.fillText('Motify · 酷狗概念版', 72, H - 52);
  ctx.fillStyle = T.footRight;
  ctx.font = font(20, 600);
  const rightTxt = 'NOW PLAYING';
  ctx.fillText(rightTxt, W - 72 - ctx.measureText(rightTxt).width, H - 52);

  return canvas.toDataURL('image/png');
}

/** 听歌周报长图：1080 × 1960，本周聆听数据 + 7 日柱状图 + 35 天足迹 + 常听排行 */
export function drawWeeklyReport(stats: ListeningStats, colorsInput: CoverColors): string {
  const W = 1080;
  const H = 1960;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');

  const primary = parseTriple(colorsInput.primary);
  const secondary = parseTriple(colorsInput.secondary);
  const deepA = mix(primary, [8, 7, 12], 0.35);
  const deepB = mix(secondary, [8, 7, 12], 0.46);
  const accentA = mix(primary, [255, 255, 255], 0.6);
  const accentB = mix(secondary, [255, 255, 255], 0.45);
  const accentGrad = ctx.createLinearGradient(72, 0, W - 72, 0);
  accentGrad.addColorStop(0, css(accentA));
  accentGrad.addColorStop(1, css(accentB));

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, css(deepA));
  bg.addColorStop(0.5, '#0f0d15');
  bg.addColorStop(1, css(deepB));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.16, H * 0.08, 0, W * 0.16, H * 0.08, W * 0.85);
  glow.addColorStop(0, css(mix(primary, [255, 255, 255], 0.15), 0.45));
  glow.addColorStop(0.55, css(primary, 0.1));
  glow.addColorStop(1, css(primary, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const glow2 = ctx.createRadialGradient(W * 0.92, H * 0.62, 0, W * 0.92, H * 0.62, W * 0.75);
  glow2.addColorStop(0, css(secondary, 0.35));
  glow2.addColorStop(1, css(secondary, 0));
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  const now = new Date();
  const todayKey = dayKey(now);
  const weekDays: Array<{ key: string; label: string; dateLabel: string; seconds: number }> = [];
  const weekLabels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = dayKey(d);
    weekDays.push({
      key,
      label: weekLabels[d.getDay()],
      dateLabel: `${d.getMonth() + 1}/${d.getDate()}`,
      seconds: Math.max(0, Number(stats.days[key]) || 0),
    });
  }
  const weekTotal = weekDays.reduce((sum, d) => sum + d.seconds, 0);
  let prevTotal = 0;
  for (let i = 13; i >= 7; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    prevTotal += Math.max(0, Number(stats.days[dayKey(d)]) || 0);
  }
  const activeDays = weekDays.filter((d) => d.seconds > 0).length;
  const bestDay = weekDays.reduce((best, d) => (d.seconds > best.seconds ? d : best), weekDays[0]);
  const hourMax = Math.max(1, ...stats.hours);
  const peakHour = stats.hours.indexOf(Math.max(...stats.hours));
  const artists = Object.entries(stats.artists || {})
    .map(([name, seconds]) => ({ name, seconds }))
    .filter((a) => a.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 4);
  const artistMax = Math.max(1, ...artists.map((a) => a.seconds));
  const topSongs = Object.values(stats.songs || {})
    .filter((s) => s && s.song)
    .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
    .slice(0, 5);

  const rangeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const rangeTxt = `${rangeStart.getFullYear()} 年 ${rangeStart.getMonth() + 1} 月 ${rangeStart.getDate()} 日 - ${now.getMonth() + 1} 月 ${now.getDate()} 日`;

  // 顶部品牌
  drawBrandMark(ctx, 72, 62, 64);
  ctx.fillStyle = '#ffffff';
  ctx.font = font(42, 800);
  ctx.fillText('Motify 听歌周报', 156, 108);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = font(23, 500);
  ctx.fillText(rangeTxt, 156, 150);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = font(22, 600);
  ctx.fillText('WEEKLY REPORT', W - 72, 108);
  ctx.textAlign = 'left';

  // Hero 本周聆听
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = font(25, 600);
  ctx.fillText('本周聆听', 72, 242);
  const totalHours = Math.floor(weekTotal / 3600);
  const totalMins = Math.floor((weekTotal % 3600) / 60);
  ctx.fillStyle = '#ffffff';
  if (weekTotal < 60) {
    ctx.font = font(124, 800);
    ctx.fillText(`${Math.round(weekTotal)}`, 64, 398);
    const tw = ctx.measureText(`${Math.round(weekTotal)}`).width;
    ctx.font = font(42, 700);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('秒', 64 + tw + 16, 398);
  } else if (totalHours <= 0) {
    ctx.font = font(124, 800);
    ctx.fillText(`${totalMins}`, 64, 398);
    const tw = ctx.measureText(`${totalMins}`).width;
    ctx.font = font(42, 700);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('分钟', 64 + tw + 16, 398);
  } else {
    ctx.font = font(124, 800);
    ctx.fillText(`${totalHours}`, 64, 398);
    const tw = ctx.measureText(`${totalHours}`).width;
    ctx.font = font(42, 700);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('小时', 64 + tw + 16, 398);
    ctx.font = font(28, 500);
    ctx.fillStyle = 'rgba(255,255,255,0.48)';
    ctx.fillText(`${totalMins} 分钟`, 72, 452);
  }
  // 与上周对比
  let compareTxt = '本周开始记录';
  let compareColor = 'rgba(255,255,255,0.45)';
  if (prevTotal > 0 && weekTotal > 0) {
    const diff = Math.round(((weekTotal - prevTotal) / prevTotal) * 100);
    compareTxt = diff === 0 ? '与上周持平' : `${diff > 0 ? '↑' : '↓'} ${Math.abs(diff)}% 对比上周`;
    compareColor = diff >= 0 ? css(accentA) : 'rgba(255,255,255,0.5)';
  } else if (weekTotal > 0) {
    compareTxt = '新的聆听周';
    compareColor = css(accentA);
  }
  ctx.font = font(24, 600);
  ctx.fillStyle = compareColor;
  const cw = ctx.measureText(compareTxt).width;
  const pillW = cw + 44;
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  roundRect(ctx, W - 72 - pillW, 354, pillW, 50, 25);
  ctx.fill();
  ctx.fillStyle = compareColor;
  ctx.fillText(compareTxt, W - 72 - pillW + 22, 386);
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  ctx.font = font(20, 500);
  ctx.fillText('累计聆听 ' + fmtDuration(stats.totalSeconds), W - 72 - ctx.measureText('累计聆听 ' + fmtDuration(stats.totalSeconds)).width, 438);

  // 7 日柱状图
  const chartX = 72;
  const chartY = 520;
  const chartW = W - 144;
  const chartH = 392;
  ctx.fillStyle = 'rgba(255,255,255,0.055)';
  roundRect(ctx, chartX, chartY, chartW, chartH, 32);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = font(28, 800);
  ctx.fillText('每日聆听', chartX + 36, chartY + 54);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = font(19, 500);
  ctx.fillText('最近 7 天', chartX + 36 + ctx.measureText('每日聆听').width + 40, chartY + 54);

  const maxDay = Math.max(1, ...weekDays.map((d) => d.seconds));
  const barTop = chartY + 100;
  const barBottom = chartY + chartH - 92;
  const barMaxH = barBottom - barTop;
  const slotW = (chartW - 72) / 7;
  weekDays.forEach((d, i) => {
    const cx = chartX + 36 + slotW * i + slotW / 2;
    const bw = 44;
    const hRatio = d.seconds > 0 ? Math.max(0.045, d.seconds / maxDay) : 0;
    const bh = Math.round(barMaxH * hRatio);
    if (bh > 0) {
      const g = ctx.createLinearGradient(0, barBottom - bh, 0, barBottom);
      g.addColorStop(0, css(accentA));
      g.addColorStop(1, css(accentB));
      ctx.fillStyle = g;
      roundRect(ctx, cx - bw / 2, barBottom - bh, bw, bh, 12);
      ctx.fill();
      if (d.seconds > 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        ctx.font = font(18, 700);
        const valTxt = d.seconds >= 3600 ? `${(d.seconds / 3600).toFixed(1)}h` : `${Math.max(1, Math.round(d.seconds / 60))}m`;
        ctx.textAlign = 'center';
        ctx.fillText(valTxt, cx, barBottom - bh - 12);
        ctx.textAlign = 'left';
      }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      roundRect(ctx, cx - bw / 2, barBottom - 6, bw, 6, 3);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = d.key === todayKey ? css(accentA) : 'rgba(255,255,255,0.72)';
    ctx.font = font(21, d.key === todayKey ? 800 : 600);
    ctx.fillText(d.label, cx, barBottom + 38);
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.font = font(17, 500);
    ctx.fillText(d.dateLabel, cx, barBottom + 64);
    ctx.textAlign = 'left';
  });

  // 四宫格
  const tiles = [
    { label: '听歌天数', value: `${activeDays} 天` },
    { label: '最活跃时段', value: stats.totalSeconds > 0 ? `${String(peakHour).padStart(2, '0')}:00` : '—' },
    { label: '日均聆听', value: fmtShort(weekTotal / 7) },
    { label: '单日最多', value: bestDay && bestDay.seconds > 0 ? fmtShort(bestDay.seconds) : '—' },
  ];
  const tileGap = 18;
  const tileW = (chartW - tileGap * 3) / 4;
  tiles.forEach((tile, i) => {
    const x = 72 + i * (tileW + tileGap);
    const y = 944;
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    roundRect(ctx, x, y, tileW, 138, 26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.font = font(20, 600);
    ctx.fillText(tile.label, x + 24, y + 46);
    ctx.fillStyle = '#ffffff';
    ctx.font = font(32, 800);
    ctx.fillText(fitText(ctx, tile.value, tileW - 48), x + 24, y + 102);
  });

  // 35 天足迹（左）
  const heatY = 1136;
  ctx.fillStyle = '#ffffff';
  ctx.font = font(28, 800);
  ctx.fillText('35 天听歌足迹', 72, heatY + 30);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = font(18, 500);
  ctx.fillText('越亮听得越多', 72 + ctx.measureText('35 天听歌足迹').width + 28, heatY + 30);
  const cell = 44;
  const gap = 9;
  const gridX = 72;
  const gridY = heatY + 56;
  const heatColors = (sec: number) => {
    if (!sec) return 'rgba(255,255,255,0.07)';
    const w = clamp(sec / 2400, 0.25, 1);
    return css(mix(accentB, accentA, w), 0.3 + w * 0.65);
  };
  for (let i = 34; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const idx = 34 - i;
    const sec = Math.max(0, Number(stats.days[dayKey(d)]) || 0);
    const cx = gridX + (idx % 7) * (cell + gap);
    const cy = gridY + Math.floor(idx / 7) * (cell + gap);
    ctx.fillStyle = heatColors(sec);
    roundRect(ctx, cx, cy, cell, cell, 11);
    ctx.fill();
  }

  // 右侧：最常听艺人
  const artX = 504;
  const artW = W - artX - 72;
  ctx.fillStyle = '#ffffff';
  ctx.font = font(28, 800);
  ctx.fillText('最常听艺人', artX, heatY + 30);
  if (!artists.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.font = font(22, 500);
    ctx.fillText('还没有艺人数据', artX, heatY + 92);
  } else {
    artists.forEach((a, i) => {
      const y = heatY + 82 + i * 78;
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = font(23, 700);
      ctx.fillText(fitText(ctx, a.name, artW - 110), artX, y);
      ctx.font = font(18, 500);
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      const durTxt = fmtDuration(a.seconds);
      ctx.fillText(durTxt, artX + artW - ctx.measureText(durTxt).width, y);
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      roundRect(ctx, artX, y + 14, artW, 9, 5);
      ctx.fill();
      ctx.fillStyle = accentGrad;
      roundRect(ctx, artX, y + 14, Math.max(16, (a.seconds / artistMax) * artW), 9, 5);
      ctx.fill();
    });
  }

  // 底部：常听歌曲 Top 5
  const listY = 1570;
  ctx.fillStyle = '#ffffff';
  ctx.font = font(28, 800);
  ctx.fillText('常听歌曲 Top 5', 72, listY);
  if (!topSongs.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.font = font(22, 500);
    ctx.fillText('还没有常听歌曲', 72, listY + 60);
  } else {
    topSongs.forEach((item, i) => {
      const y = listY + 58 + i * 44;
      ctx.fillStyle = css(accentA, 0.9);
      ctx.font = font(22, 800);
      ctx.fillText(`${i + 1}`, 74, y);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = font(23, 600);
      const title = fitText(ctx, item.song.title, 470);
      ctx.fillText(title, 108, y);
      const tw = ctx.measureText(title).width;
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.font = font(20, 500);
      ctx.fillText(fitText(ctx, ` - ${item.song.artist || '未知歌手'}`, 380), 108 + tw, y);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = font(19, 600);
      const playsTxt = `${item.plays} 次`;
      ctx.fillText(playsTxt, W - 72 - ctx.measureText(playsTxt).width, y);
    });
  }

  // 底部品牌行
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(72, H - 108, W - 144, 2);
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.font = font(22, 500);
  ctx.fillText('Motify · 酷狗概念版第三方桌面客户端', 72, H - 52);
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  const rightTxt = '数据仅保存在本机';
  ctx.fillText(rightTxt, W - 72 - ctx.measureText(rightTxt).width, H - 52);

  return canvas.toDataURL('image/png');
}
