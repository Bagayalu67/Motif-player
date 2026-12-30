import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ClipboardCopy, Copy, Download, Image as ImageIcon, Share2 } from 'lucide-react';
import { LyricLine, Song } from '../../types';
import { AlbumArt } from '../AlbumArt';
import { copyToClipboard } from '../../utils/clipboard';
import { ModalShell } from './ModalShell';
import { drawLyricPoster, loadPosterAssets, PosterAssets, PosterTheme } from '../../utils/sharePoster';

interface ShareLyricsModalProps {
  open: boolean;
  onClose: () => void;
  song?: Song;
  lines: LyricLine[];
  activeIndex: number;
  showTranslation: boolean;
  hasTranslation: boolean;
  onToast: (text: string) => void;
}

export const ShareLyricsModal: React.FC<ShareLyricsModalProps> = ({
  open,
  onClose,
  song,
  lines,
  activeIndex,
  showTranslation,
  hasTranslation,
  onToast,
}) => {
  const [copied, setCopied] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [posterBusy, setPosterBusy] = useState(false);
  // 海报生成时的快照（之后切歌 / 换行不改变已生成的海报内容），调整选项时据此重绘
  const [posterSnap, setPosterSnap] = useState<{ song: Song; lines: LyricLine[]; activeIndex: number; assets: PosterAssets } | null>(null);
  // 海报取色选项：取色浓度 0-100、深色 / 浅色主题
  const [posterStrength, setPosterStrength] = useState(60);
  const [posterTheme, setPosterTheme] = useState<PosterTheme>('dark');

  const resetPoster = () => {
    setPosterUrl('');
    setPosterSnap(null);
    setCopied('');
  };

  useEffect(() => {
    if (!open) {
      setPosterUrl('');
      setPosterSnap(null);
      setPosterBusy(false);
      setCopied('');
    }
  }, [open]);

  // 调整取色浓度 / 深浅主题时按快照即时重绘海报
  useEffect(() => {
    if (!posterSnap) return;
    try {
      setPosterUrl(
        drawLyricPoster(posterSnap.song, posterSnap.lines, posterSnap.activeIndex, posterSnap.assets, {
          colorStrength: posterStrength,
          theme: posterTheme,
        })
      );
    } catch (e) {
      onToast(`生成歌词海报失败：${e instanceof Error ? e.message : String(e)}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posterSnap, posterStrength, posterTheme]);

  const snippet = useMemo(() => {
    if (!lines.length) return [];
    const center = activeIndex >= 0 ? activeIndex : 0;
    const start = Math.max(0, center - 1);
    const end = Math.min(lines.length, center + 5);
    return lines.slice(start, end);
  }, [lines, activeIndex]);
  const snippetActive = activeIndex >= 0 && snippet.length ? Math.min(snippet.length - 1, activeIndex - Math.max(0, activeIndex - 1)) : 0;

  const buildShareText = () => {
    const head = song ? `《${song.title}》- ${song.artist}` : '';
    const body = snippet.map((l) => l.text).join('\n');
    return `${head}\n${body}\n—— 我在 Motify 听这首歌`;
  };

  const buildFullText = () => {
    const head = song ? `《${song.title}》- ${song.artist}\n` : '';
    const body = lines
      .map((l) => l.text + (showTranslation && hasTranslation && l.translation ? `\n${l.translation}` : ''))
      .join('\n');
    return head + body;
  };

  const doCopy = async (kind: 'share' | 'full') => {
    const text = kind === 'share' ? buildShareText() : buildFullText();
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(kind);
      onToast(kind === 'share' ? '分享文案已复制' : '完整歌词已复制');
      window.setTimeout(() => setCopied(''), 1600);
    } else {
      onToast('复制失败，请稍后重试');
    }
  };

  const generatePoster = async () => {
    if (posterBusy) return;
    if (!song || !lines.length) {
      onToast('暂无可制作海报的歌词');
      return;
    }
    setPosterBusy(true);
    try {
      const assets = await loadPosterAssets(song.coverUrl);
      setPosterSnap({ song, lines: [...lines], activeIndex, assets });
      setPosterUrl(drawLyricPoster(song, lines, activeIndex, assets, { colorStrength: posterStrength, theme: posterTheme }));
    } catch (e) {
      onToast(`生成歌词海报失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setPosterBusy(false);
    }
  };

  const copyPoster = async () => {
    if (!posterUrl) return;
    const res = await window.electronAPI?.copyImageToClipboard?.(posterUrl);
    if (res?.ok) {
      setCopied('poster');
      onToast('歌词海报已复制到剪贴板');
      window.setTimeout(() => setCopied(''), 1800);
    } else {
      onToast(`复制歌词海报失败：${res?.error || '未知错误'}`);
    }
  };

  const savePoster = async () => {
    if (!posterUrl) return;
    try {
      const res = await window.electronAPI?.saveShareImage?.({
        dataUrl: posterUrl,
        defaultName: `Motify-歌词海报-${song?.title || '未命名'}`,
      });
      if (res?.ok) onToast(`歌词海报已保存：${res?.path || ''}`);
      else if (!res?.canceled) onToast(`保存歌词海报失败：${res?.error || '未知错误'}`);
    } catch (e) {
      onToast(`保存歌词海报失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={<Share2 className="w-[19px] h-[19px]" />}
      title={posterUrl ? '歌词海报' : '分享歌词'}
      subtitle={song ? `${song.title} · ${song.artist}` : ''}
      widthClass="w-[520px]"
    >
      {posterUrl ? (
        <>
          <div className="keep-white relative overflow-hidden rounded-[22px] border border-white/12 bg-black/25 p-2">
            <img
              data-lyric-poster-img
              src={posterUrl}
              alt="歌词海报"
              draggable={false}
              className="block max-h-[42vh] w-auto max-w-full mx-auto rounded-[16px] select-none"
            />
          </div>
          {/* 背景取色选项：浓度拉条 + 深色 / 浅色主题 */}
          <div className="mt-4 rounded-[18px] border border-white/10 bg-white/[0.045] px-4 py-3 space-y-2.5">
            <div className="flex items-center gap-3">
              <span className="w-[60px] shrink-0 text-[12.5px] font-semibold text-white/72">取色浓度</span>
              <div className="relative flex-1 h-6 flex items-center">
                <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[6px] rounded-full bg-white/20 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-white"
                    style={{ width: `${posterStrength}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={posterStrength}
                  data-lyric-poster-color-range
                  aria-label="取色浓度"
                  onChange={(e) => setPosterStrength(Number(e.target.value))}
                  className="ly-range relative z-10"
                />
              </div>
              <span className="w-[38px] shrink-0 text-right text-[12px] font-semibold tabular-nums text-white/80">
                {posterStrength}%
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12.5px] font-semibold text-white/72">海报主题</span>
              <button
                type="button"
                role="switch"
                aria-checked={posterTheme === 'light'}
                aria-label="海报主题：深色 / 浅色"
                data-lyric-poster-theme
                onClick={() => setPosterTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                className="relative h-8 w-[128px] rounded-full border border-white/12 bg-white/10 flex items-center text-[12.5px] font-semibold overflow-hidden"
              >
                {/* 选中滑块固定为白色（内联样式，避免浅色主题把 bg-white 映射成墨色导致黑块） */}
                <span
                  className="absolute top-[3px] bottom-[3px] w-[calc(50%-4px)] rounded-full transition-all duration-200"
                  style={{
                    left: posterTheme === 'light' ? 'calc(50% + 1px)' : '4px',
                    backgroundColor: '#ffffff',
                    boxShadow: '0 1px 4px rgba(0, 0, 0, 0.22)',
                  }}
                />
                <span
                  className={`relative z-10 flex-1 text-center transition-colors ${posterTheme === 'dark' ? '' : 'text-white/55'}`}
                  style={posterTheme === 'dark' ? { color: '#1a1420' } : undefined}
                >
                  深色
                </span>
                <span
                  className={`relative z-10 flex-1 text-center transition-colors ${posterTheme === 'light' ? '' : 'text-white/55'}`}
                  style={posterTheme === 'light' ? { color: '#1a1420' } : undefined}
                >
                  浅色
                </span>
              </button>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              data-lyric-poster-copy
              onClick={copyPoster}
              className="btn-accent h-11 rounded-full text-[13.5px] font-bold flex items-center justify-center gap-2"
            >
              {copied === 'poster' ? <Check className="w-4 h-4" /> : <ClipboardCopy className="w-4 h-4" />}
              {copied === 'poster' ? '已复制' : '复制到剪贴板'}
            </button>
            <button
              type="button"
              data-lyric-poster-save
              onClick={savePoster}
              className="lg-pill lg-hover h-11 rounded-full text-[13.5px] font-bold flex items-center justify-center gap-2 text-white/90 hover:text-white"
            >
              <Download className="w-4 h-4" />
              保存到文件
            </button>
          </div>
          <button
            type="button"
            onClick={resetPoster}
            className="mt-3 mx-auto flex items-center gap-1 text-[12px] font-semibold text-white/45 hover:text-white transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回文字分享
          </button>
        </>
      ) : (
        <>
          {/* Share card preview */}
          <div className="keep-white relative overflow-hidden rounded-[22px] border border-white/12 bg-[linear-gradient(160deg,rgba(255,255,255,0.11),rgba(255,255,255,0.035))] p-6">
            {song?.coverUrl && (
              <div
                className="absolute inset-0 bg-cover bg-center scale-125 blur-[48px] saturate-[180%] opacity-35"
                style={{ backgroundImage: `url("${song.coverUrl}")` }}
              />
            )}
            <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(8,8,14,0.25),rgba(8,8,14,0.55))]" />
            <div className="relative">
              <div className="flex items-center gap-3.5">
                <AlbumArt
                  src={song?.coverUrl}
                  fallbackSrcs={song?.coverUrls}
                  seed={song?.id || 'share'}
                  className="w-[62px] h-[62px] rounded-[15px] shrink-0 cover-shadow ring-1 ring-white/20"
                  iconClassName="w-6 h-6"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[17px] font-bold tracking-[-0.02em] truncate">{song?.title || '未在播放'}</div>
                  <div className="text-[13px] text-white/58 truncate mt-0.5">{song?.artist || ''}</div>
                  <div className="text-[11.5px] text-white/36 truncate mt-0.5">{song?.album || ''}</div>
                </div>
              </div>
              <div className="mt-5 flex flex-col gap-2 text-center">
                {snippet.length ? (
                  snippet.map((l, i) => (
                    <div
                      key={`${l.time}-${i}`}
                      className={`leading-snug tracking-[-0.01em] ${
                        i === snippetActive
                          ? 'text-[16.5px] font-semibold text-white'
                          : 'text-[14.5px] font-medium text-white/48'
                      }`}
                    >
                      {l.text}
                    </div>
                  ))
                ) : (
                  <div className="text-[13.5px] text-white/45 py-4">暂无可分享的歌词</div>
                )}
              </div>
              <div className="mt-5 pt-3 border-t border-white/10 flex items-center justify-between text-[11px] text-white/38">
                <span>Motify · 酷狗概念版</span>
                <span className="tracking-[0.08em]">NOW PLAYING</span>
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              onClick={() => doCopy('share')}
              disabled={!lines.length}
              className="btn-accent h-11 rounded-full text-[13.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-45"
            >
              {copied === 'share' ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
              复制分享文案
            </button>
            <button
              onClick={() => doCopy('full')}
              disabled={!lines.length}
              className="lg-pill lg-hover h-11 rounded-full text-[13.5px] font-bold flex items-center justify-center gap-2 text-white/90 hover:text-white disabled:opacity-45"
            >
              {copied === 'full' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              复制全部歌词
            </button>
          </div>

          <button
            type="button"
            data-lyric-poster-generate
            onClick={generatePoster}
            disabled={posterBusy || !lines.length}
            className="mt-3 w-full h-11 rounded-full text-[13.5px] font-bold flex items-center justify-center gap-2 lg-soft border border-white/12 text-white/88 hover:text-white disabled:opacity-45 transition"
            title="用当前歌曲封面取色 + 歌词片段生成一张歌词海报"
          >
            {posterBusy ? <Download className="w-4 h-4 animate-pulse" /> : <ImageIcon className="w-4 h-4" />}
            {posterBusy ? '正在生成海报…' : '生成歌词海报'}
          </button>
        </>
      )}
    </ModalShell>
  );
};
