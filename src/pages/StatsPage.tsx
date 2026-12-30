import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Clock3, Download, Flame, Heart, Image as ImageIcon, ListMusic, Play, Share2, UserRound } from 'lucide-react';
import { Song } from '../types';
import { ListeningStats } from '../services/storage';
import { AlbumArt } from '../components/AlbumArt';
import { ShareImageModal } from '../components/ShareImageModal';
import { FALLBACK_COVER_COLORS } from '../utils/coverColor';
import { drawWeeklyReport, loadPosterAssets } from '../utils/sharePoster';

interface StatsPageProps {
  stats: ListeningStats;
  currentSongId?: string;
  isPlaying: boolean;
  onPlaySong: (song: Song, list: Song[]) => void;
  onToast?: (text: string) => void;
  /** 当前播放歌曲封面：听歌周报长图复用它的取色作为配色 */
  coverUrl?: string;
}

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

function heatCanvasColor(seconds: number) {
  if (!seconds) return 'rgba(255,255,255,0.06)';
  if (seconds < 300) return 'rgba(250,45,72,0.30)';
  if (seconds < 900) return 'rgba(250,45,72,0.52)';
  if (seconds < 1800) return 'rgba(250,45,72,0.74)';
  return '#ff5068';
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

function heatColor(seconds: number) {
  if (!seconds) return 'rgba(255,255,255,0.055)';
  if (seconds < 300) return 'rgba(250,45,72,0.24)';
  if (seconds < 900) return 'rgba(250,45,72,0.44)';
  if (seconds < 1800) return 'rgba(250,45,72,0.68)';
  return 'rgba(255,80,104,0.95)';
}

export const StatsPage: React.FC<StatsPageProps> = ({ stats, currentSongId, isPlaying, onPlaySong, onToast, coverUrl }) => {
  const today = dayKey(new Date());
  const todaySeconds = stats.days[today] || 0;

  const heatmap = useMemo(() => {
    const cells: Array<{ key: string; seconds: number; label: string }> = [];
    const now = new Date();
    for (let i = 34; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = dayKey(d);
      const seconds = stats.days[key] || 0;
      cells.push({
        key,
        seconds,
        label: `${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${seconds ? fmtDuration(seconds) : '没有听歌'}`,
      });
    }
    return cells;
  }, [stats.days]);

  const hourMax = Math.max(1, ...stats.hours);
  const artists = useMemo(
    () =>
      Object.entries(stats.artists)
        .map(([name, seconds]) => ({ name, seconds }))
        .filter((a) => a.seconds > 0)
        .sort((a, b) => b.seconds - a.seconds)
        .slice(0, 5),
    [stats.artists]
  );
  const artistMax = Math.max(1, ...artists.map((a) => a.seconds));
  const topSongs = useMemo(
    () =>
      Object.values(stats.songs)
        .filter((s) => s && s.song)
        .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
        .slice(0, 8),
    [stats.songs]
  );
  const hasAny = stats.totalSeconds > 0 || Object.keys(stats.songs).length > 0;
  const activeHours = stats.hours.filter((h) => h > 0).length;
  const peakHour = stats.hours.indexOf(Math.max(...stats.hours));

  const cards = [
    { icon: Clock3, label: '累计聆听', value: fmtDuration(stats.totalSeconds), hint: activeHours ? `覆盖 ${activeHours} 个时段` : '从第一首歌开始记录' },
    { icon: Flame, label: '今日聆听', value: fmtDuration(todaySeconds), hint: fmtDuration(stats.totalSeconds) + ' 累计' },
    { icon: ListMusic, label: '听过的歌曲', value: `${Object.keys(stats.songs).length} 首`, hint: `常听 ${Object.keys(stats.artists).length} 位艺人` },
    { icon: BarChart3, label: '最常听的时段', value: stats.totalSeconds > 0 ? `${String(peakHour).padStart(2, '0')}:00` : '—', hint: activeHours ? `最活跃在 ${peakHour} 点前后` : '还没有时段数据' },
  ];

  const [busy, setBusy] = useState<'report' | 'weekly' | null>(null);
  const [preview, setPreview] = useState<{ dataUrl: string; title: string; subtitle: string; defaultName: string } | null>(null);

  const drawShareImage = (): string => {
    {
      const W = 1080;
      const H = 1560;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法创建画布');
      // 背景
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#1a1420');
      bg.addColorStop(0.5, '#120e16');
      bg.addColorStop(1, '#25131c');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      const glow = ctx.createRadialGradient(W * 0.18, H * 0.1, 0, W * 0.18, H * 0.1, W * 0.8);
      glow.addColorStop(0, 'rgba(250,45,72,0.42)');
      glow.addColorStop(0.55, 'rgba(250,45,72,0.06)');
      glow.addColorStop(1, 'rgba(250,45,72,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      const glow2 = ctx.createRadialGradient(W * 0.9, H * 0.65, 0, W * 0.9, H * 0.65, W * 0.7);
      glow2.addColorStop(0, 'rgba(94,92,230,0.30)');
      glow2.addColorStop(1, 'rgba(94,92,230,0)');
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, W, H);

      const font = (size: number, weight = 600) => `${weight} ${size}px "Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif`;
      ctx.textBaseline = 'alphabetic';

      // 顶部品牌
      ctx.fillStyle = '#ff5068';
      roundRect(ctx, 72, 68, 64, 64, 18);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = font(26, 800);
      ctx.fillText('M', 96, 112);
      ctx.font = font(40, 800);
      ctx.fillText('Motify 听歌报告', 156, 116);
      const now = new Date();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = font(24, 500);
      ctx.fillText(`${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日`, 72, 182);

      // 累计聆听大数字
      const totalHours = Math.floor(stats.totalSeconds / 3600);
      const totalMins = Math.floor((stats.totalSeconds % 3600) / 60);
      ctx.fillStyle = '#ffffff';
      ctx.font = font(128, 800);
      ctx.fillText(`${totalHours}`, 72, 356);
      const hw = ctx.measureText(`${totalHours}`).width;
      ctx.font = font(44, 700);
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.fillText('小时', 72 + hw + 14, 356);
      ctx.font = font(36, 600);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillText(`${totalMins} 分钟 · 累计聆听`, 72, 414);

      // 四宫格数据
      const statTiles: Array<{ label: string; value: string; sub: string }> = [
        { label: '今日聆听', value: fmtDuration(todaySeconds), sub: `${Object.keys(stats.songs).length} 首歌入账` },
        { label: '听过的歌曲', value: `${Object.keys(stats.songs).length} 首`, sub: `${Object.keys(stats.artists).length} 位艺人` },
        { label: '最活跃时段', value: stats.totalSeconds > 0 ? `${String(peakHour).padStart(2, '0')}:00` : '—', sub: `覆盖 ${activeHours} 个时段` },
        { label: '最长情的歌', value: topSongs[0] ? topSongs[0].song.title.slice(0, 7) : '—', sub: topSongs[0] ? `${topSongs[0].plays} 次播放` : '还没有记录' },
      ];
      const tileW = (W - 144 - 24) / 2;
      statTiles.forEach((tile, i) => {
        const x = 72 + (i % 2) * (tileW + 24);
        const y = 468 + Math.floor(i / 2) * 172;
        ctx.fillStyle = 'rgba(255,255,255,0.055)';
        roundRect(ctx, x, y, tileW, 150, 30);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.font = font(24, 600);
        ctx.fillText(tile.label, x + 28, y + 48);
        ctx.fillStyle = '#ffffff';
        ctx.font = font(44, 800);
        ctx.fillText(tile.value, x + 28, y + 106);
        ctx.fillStyle = 'rgba(255,255,255,0.38)';
        ctx.font = font(21, 500);
        ctx.fillText(tile.sub, x + 28, y + 136);
      });

      // 35 天足迹
      const padTop = 852;
      ctx.fillStyle = '#ffffff';
      ctx.font = font(34, 800);
      ctx.fillText('35 天听歌足迹', 72, padTop + 40);
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.font = font(21, 500);
      ctx.fillText('越亮听得越多', 330, padTop + 40);
      const cell = 48;
      const gap = 10;
      const gridX = 72;
      const gridY = padTop + 68;
      heatmap.forEach((c, i) => {
        const cx = gridX + (i % 7) * (cell + gap);
        const cy = gridY + Math.floor(i / 7) * (cell + gap);
        ctx.fillStyle = heatCanvasColor(c.seconds);
        roundRect(ctx, cx, cy, cell, cell, 12);
        ctx.fill();
      });

      // 右侧：最常听艺人
      const artX = gridX + 7 * (cell + gap) + 40;
      const artW = W - artX - 72;
      ctx.fillStyle = '#ffffff';
      ctx.font = font(34, 800);
      ctx.fillText('最常听艺人', artX, padTop + 40);
      const artMax = Math.max(1, ...artists.map((a) => a.seconds));
      artists.slice(0, 4).forEach((a, i) => {
        const y = padTop + 98 + i * 86;
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.font = font(26, 700);
        ctx.fillText(a.name.length > 10 ? `${a.name.slice(0, 10)}…` : a.name, artX, y);
        ctx.fillStyle = 'rgba(255,255,255,0.42)';
        ctx.font = font(20, 500);
        const durTxt = fmtDuration(a.seconds);
        ctx.fillText(durTxt, artX + artW - ctx.measureText(durTxt).width, y);
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        roundRect(ctx, artX, y + 18, artW, 10, 5);
        ctx.fill();
        const barGrad = ctx.createLinearGradient(artX, 0, artX + artW, 0);
        barGrad.addColorStop(0, '#ff6b80');
        barGrad.addColorStop(1, '#fa2d48');
        ctx.fillStyle = barGrad;
        roundRect(ctx, artX, y + 18, Math.max(18, (a.seconds / artMax) * artW), 10, 5);
        ctx.fill();
      });

      // 底部：常听歌曲 Top 5
      const listY = 1330;
      ctx.fillStyle = '#ffffff';
      ctx.font = font(32, 800);
      ctx.fillText('常听歌曲 Top 5', 72, listY);
      const top5 = topSongs.slice(0, 5);
      if (top5.length === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.font = font(24, 500);
        ctx.fillText('还没有常听歌曲', 72, listY + 56);
      } else {
        let x = 72;
        let y = listY + 56;
        ctx.font = font(24, 600);
        top5.forEach((item, i) => {
          const label = `${i + 1}. ${item.song.title} - ${item.song.artist}`;
          const w = ctx.measureText(label).width + 40;
          if (x + w > W - 72) {
            x = 72;
            y += 56;
          }
          ctx.fillStyle = 'rgba(255,255,255,0.07)';
          roundRect(ctx, x, y - 30, Math.min(w, W - 72 - x), 44, 22);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.88)';
          const clipped = label.length > 34 ? `${label.slice(0, 34)}…` : label;
          ctx.fillText(clipped, x + 18, y);
          x += w + 12;
        });
      }

      // 底部品牌行
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(72, H - 108, W - 144, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.36)';
      ctx.font = font(22, 500);
      ctx.fillText('Motify · 酷狗概念版第三方桌面客户端', 72, H - 52);
      const rightTxt = '数据仅保存在本机';
      ctx.fillText(rightTxt, W - 72 - ctx.measureText(rightTxt).width, H - 52);

      return canvas.toDataURL('image/png');
    }
  };

  // 调试钩子：自动化截图时可直接生成分享图预览
  useEffect(() => {
    const w = window as any;
    w.__motifShare = drawShareImage;
    w.__motifWeeklyShare = () => drawWeeklyReport(stats, FALLBACK_COVER_COLORS);
    return () => {
      if (w.__motifShare === drawShareImage) delete w.__motifShare;
      if (w.__motifWeeklyShare) delete w.__motifWeeklyShare;
    };
  });

  const openReportPreview = () => {
    if (busy) return;
    if (!hasAny) {
      onToast?.('先听几首歌，再生成听歌报告吧');
      return;
    }
    setBusy('report');
    try {
      const dataUrl = drawShareImage();
      setPreview({ dataUrl, title: '分享听歌报告', subtitle: '累计聆听 · 35 天听歌足迹 · 常听排行', defaultName: `Motify-听歌统计-${today}` });
    } catch (e) {
      onToast?.(`生成听歌报告失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const openWeeklyPreview = async () => {
    if (busy) return;
    if (!hasAny) {
      onToast?.('先听几首歌，再生成听歌周报吧');
      return;
    }
    setBusy('weekly');
    try {
      const assets = await loadPosterAssets(coverUrl);
      const dataUrl = drawWeeklyReport(stats, assets.colors);
      setPreview({ dataUrl, title: '分享听歌周报', subtitle: '本周聆听 · 7 日柱状图 · 35 天足迹 · 常听排行', defaultName: `Motify-听歌周报-${today}` });
    } catch (e) {
      onToast?.(`生成听歌周报失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="pb-8 anim-fade-up">
      <div className="pt-1 pb-4 flex items-center gap-3 flex-wrap">
        <h1 className="text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none text-white">听歌统计</h1>
        <span className="text-[13px] font-medium text-white/42 flex-1 min-w-[200px]">记录你在 Motify 里的每一次聆听 · 数据保存在本机</span>
        <button
          type="button"
          data-stats-report
          onClick={openReportPreview}
          disabled={busy !== null || !hasAny}
          className="lg-pill lg-hover h-9 px-4 rounded-full flex items-center gap-2 text-[12.5px] font-bold text-white/88 hover:text-white disabled:opacity-45 shrink-0"
          title="生成听歌报告长图，可复制到剪贴板或保存为 PNG"
        >
          {busy === 'report' ? <Download className="w-4 h-4 animate-pulse" /> : <Share2 className="w-4 h-4" />}
          {busy === 'report' ? '正在生成…' : '分享听歌报告'}
        </button>
        <button
          type="button"
          data-stats-weekly
          onClick={openWeeklyPreview}
          disabled={busy !== null || !hasAny}
          className="btn-accent h-9 px-4 rounded-full flex items-center gap-2 text-[12.5px] font-bold disabled:opacity-45 shrink-0"
          title="生成本周听歌周报长图，可复制到剪贴板或保存为 PNG"
        >
          {busy === 'weekly' ? <Download className="w-4 h-4 animate-pulse" /> : <ImageIcon className="w-4 h-4" />}
          {busy === 'weekly' ? '正在生成…' : '听歌周报'}
        </button>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="lg lg-edge rounded-[22px] p-4">
              <div className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.12em] text-white/42">
                <Icon className="w-3.5 h-3.5" />
                {c.label}
              </div>
              <div className="mt-2.5 text-[24px] leading-none font-extrabold tracking-[-0.03em] tabular-nums">{c.value}</div>
              <div className="mt-2 text-[11.5px] font-medium text-white/40">{c.hint}</div>
            </div>
          );
        })}
      </div>

      {!hasAny && (
        <div className="lg lg-edge rounded-[24px] mt-4 py-10 flex flex-col items-center justify-center text-center px-8">
          <BarChart3 className="w-9 h-9 text-white/40" strokeWidth={1.6} />
          <div className="text-[17px] font-extrabold mt-3">还没有听歌记录</div>
          <div className="text-[13px] text-white/45 mt-1.5 max-w-[380px] leading-relaxed">
            播放任意一首歌曲，Motify 会按天、按时段、按艺人统计你的聆听时间，并生成 35 天听歌足迹。
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1.15fr_1fr] gap-4 mt-4">
        {/* 35-day heatmap */}
        <div className="lg lg-edge rounded-[24px] p-5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[15px] font-extrabold tracking-[-0.02em]">35 天听歌足迹</div>
              <div className="text-[11.5px] text-white/40 mt-0.5">每一格代表一天，颜色越深听得越多</div>
            </div>
            <div className="flex items-center gap-1.5 text-[10.5px] text-white/35">
              <span>少</span>
              {[0, 200, 600, 1200, 2400].map((s) => (
                <span key={s} className="w-[11px] h-[11px] rounded-[3px]" style={{ background: heatColor(s) }} />
              ))}
              <span>多</span>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-[6px]">
            {heatmap.map((cell) => (
              <div
                key={cell.key}
                title={cell.label}
                className="aspect-square rounded-[7px] transition-transform duration-150 hover:scale-[1.12] cursor-default"
                style={{ background: heatColor(cell.seconds) }}
              />
            ))}
          </div>
          <div className="mt-2.5 flex justify-between text-[10.5px] font-medium text-white/32">
            <span>5 周前</span>
            <span>今天</span>
          </div>
        </div>

        {/* 24h clock */}
        <div className="lg lg-edge rounded-[24px] p-5 flex flex-col">
          <div className="text-[15px] font-extrabold tracking-[-0.02em]">24 小时音乐时钟</div>
          <div className="text-[11.5px] text-white/40 mt-0.5">你在每个时段听了多久</div>
          <div className="mt-4 flex-1 flex items-end gap-[4px] h-[118px]">
            {stats.hours.map((h, i) => {
              const pct = h > 0 ? Math.max(6, Math.round((h / hourMax) * 100)) : 2;
              const hot = h === hourMax && h > 0;
              return (
                <div
                  key={i}
                  title={`${String(i).padStart(2, '0')}:00 - ${String(i).padStart(2, '0')}:59 · ${fmtDuration(h)}`}
                  className="flex-1 rounded-t-[4px] transition-all duration-300 hover:opacity-100"
                  style={{
                    height: `${pct}%`,
                    background: hot
                      ? 'linear-gradient(180deg, #ff6b80, #fa2d48)'
                      : h > 0
                        ? 'linear-gradient(180deg, rgba(255,107,128,0.75), rgba(250,45,72,0.42))'
                        : 'rgba(255,255,255,0.08)',
                    opacity: h > 0 ? 1 : 0.8,
                  }}
                />
              );
            })}
          </div>
          <div className="mt-2 flex justify-between text-[10.5px] font-medium text-white/32">
            <span>00</span>
            <span>06</span>
            <span>12</span>
            <span>18</span>
            <span>23</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_1.25fr] gap-4 mt-4">
        {/* Top artists */}
        <div className="lg lg-edge rounded-[24px] p-5">
          <div className="flex items-center gap-2">
            <UserRound className="w-4 h-4 text-white/55" />
            <div className="text-[15px] font-extrabold tracking-[-0.02em]">最常听的艺人</div>
          </div>
          {artists.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-white/40">还没有艺人数据</div>
          ) : (
            <div className="mt-4 flex flex-col gap-3.5">
              {artists.map((a, i) => (
                <div key={a.name} className="flex items-center gap-3">
                  <span className="w-5 text-[12.5px] font-extrabold tabular-nums text-white/38">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[13.5px] font-semibold truncate">{a.name}</span>
                      <span className="text-[11.5px] tabular-nums text-white/42 shrink-0">{fmtDuration(a.seconds)}</span>
                    </div>
                    <div className="mt-1.5 h-[5px] rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#ff6b80] to-[#fa2d48]"
                        style={{ width: `${Math.max(6, Math.round((a.seconds / artistMax) * 100))}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top songs */}
        <div className="lg lg-edge rounded-[24px] p-5">
          <div className="flex items-center gap-2">
            <Heart className="w-4 h-4 text-white/55" />
            <div className="text-[15px] font-extrabold tracking-[-0.02em]">常听歌曲</div>
          </div>
          {topSongs.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-white/40">播放几首歌后这里会出现你的常听列表</div>
          ) : (
            <div className="mt-3 flex flex-col gap-0.5">
              {topSongs.map((item, i) => {
                const song = item.song;
                const current = song.id === currentSongId;
                return (
                  <div
                    key={song.id}
                    onClick={() => onPlaySong(song, topSongs.map((t) => t.song))}
                    className={`group flex items-center gap-3 h-[52px] px-2 rounded-[10px] cursor-pointer transition-colors ${
                      current ? 'bg-white/[0.08]' : 'hover:bg-white/[0.055]'
                    }`}
                  >
                    <span className={`w-5 text-center text-[13px] tabular-nums font-semibold ${current ? 'text-[#ff5068]' : 'text-white/38'}`}>
                      {i + 1}
                    </span>
                    <div className="relative w-[40px] h-[40px] shrink-0">
                      <AlbumArt
                        src={song.coverUrl}
                        fallbackSrcs={song.coverUrls}
                        seed={song.id}
                        className="w-full h-full rounded-[9px] ring-1 ring-white/10"
                        iconClassName="w-4 h-4"
                      />
                      {current && isPlaying && (
                        <div className="keep-white absolute inset-0 rounded-[9px] bg-black/45 flex items-center justify-center">
                          <div className="flex items-end gap-[2px] h-[12px]">
                            {[0, 1, 2].map((n) => (
                              <span key={n} className="eq-bar w-[2.5px] rounded-full bg-white" style={{ height: '100%', animationDelay: `${n * 0.15}s` }} />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`text-[13.5px] font-semibold truncate ${current ? 'text-[#ff6b80]' : 'text-white/92'}`}>{song.title}</div>
                      <div className="text-[11.5px] text-white/42 truncate mt-0.5">{song.artist}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[12px] font-semibold tabular-nums text-white/70">{item.plays} 次</div>
                      <div className="text-[10.5px] tabular-nums text-white/35 mt-0.5">{fmtDuration(item.seconds)}</div>
                    </div>
                    <Play className="w-4 h-4 text-white/0 group-hover:text-white/70 transition shrink-0" fill="currentColor" />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ShareImageModal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        dataUrl={preview?.dataUrl || ''}
        title={preview?.title || ''}
        subtitle={preview?.subtitle}
        defaultName={preview?.defaultName || `Motify-听歌统计-${today}`}
        onToast={onToast}
      />
    </div>
  );
};
