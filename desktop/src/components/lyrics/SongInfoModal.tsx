import React, { useEffect, useState } from 'react';
import { Check, Copy, Info } from 'lucide-react';
import { AudioQuality, QUALITY_LABELS, Song } from '../../types';
import { fetchAlbumDetail } from '../../services/kugou';
import { formatTime } from '../../utils/format';
import { copyToClipboard } from '../../utils/clipboard';
import { AlbumArt } from '../AlbumArt';
import { ModalShell } from './ModalShell';

interface SongInfoModalProps {
  open: boolean;
  onClose: () => void;
  song?: Song;
  /** 以下三项仅在查看「当前播放」歌曲时传入；右键任意歌曲查看信息时不传，只展示歌曲本身的资料 */
  quality?: AudioQuality;
  playbackRate?: number;
  equalizerEnabled?: boolean;
  onToast: (text: string) => void;
}

export const SongInfoModal: React.FC<SongInfoModalProps> = ({
  open,
  onClose,
  song,
  quality,
  playbackRate,
  equalizerEnabled,
  onToast,
}) => {
  const [copied, setCopied] = useState(false);
  const [releaseYear, setReleaseYear] = useState('');
  const [yearLoading, setYearLoading] = useState(false);

  // 发行年份来自专辑详情（publish_date），打开弹窗时按需查询一次。
  useEffect(() => {
    if (!open || !song) return;
    let cancelled = false;
    setReleaseYear('');
    if (!song.albumId) {
      setYearLoading(false);
      return;
    }
    setYearLoading(true);
    fetchAlbumDetail(song.albumId)
      .then((info) => {
        if (cancelled) return;
        const m = String(info.publishDate || '').match(/(\d{4})/);
        if (m) setReleaseYear(m[1]);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setYearLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, song]);

  if (!open || !song) return null;

  const isPlaying = quality !== undefined;
  const rows: Array<[string, string]> = [
    ['歌名', song.title],
    ['艺人', song.artist],
    ['专辑', song.album || '—'],
    ['发行年份', releaseYear || (yearLoading ? '查询中…' : '—')],
    ['时长', formatTime(song.duration)],
    ['最高可用音质', song.quality ? QUALITY_LABELS[song.quality] : '未知'],
  ];
  if (isPlaying) {
    rows.push(
      ['播放音质', QUALITY_LABELS[quality]],
      ['播放倍速', `${playbackRate === 1 ? '1.0' : playbackRate}×`],
      ['均衡器', equalizerEnabled ? '已开启' : '未开启']
    );
  }
  rows.push(
    ['歌曲哈希', song.hash],
    ['专辑 ID', String(song.albumId ?? '—')],
    ['混音 ID', String(song.mixSongId ?? '—')],
    ['音频 ID', String(song.albumAudioId ?? '—')]
  );

  const copyAll = async () => {
    const text = rows.map(([k, v]) => `${k}：${v}`).join('\n');
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(true);
      onToast('歌曲信息已复制');
      window.setTimeout(() => setCopied(false), 1600);
    } else {
      onToast('复制失败');
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={<Info className="w-[19px] h-[19px]" />}
      title="歌曲信息"
      subtitle={isPlaying ? '当前播放曲目的详细资料' : '这首歌的详细资料'}
      widthClass="w-[540px]"
    >
      <div className="flex items-center gap-4 rounded-[18px] bg-white/[0.05] border border-white/10 p-3.5">
        <AlbumArt
          src={song.coverUrl}
          fallbackSrcs={song.coverUrls}
          seed={song.id}
          className="w-[78px] h-[78px] rounded-[16px] shrink-0 cover-shadow ring-1 ring-white/12"
          iconClassName="w-8 h-8"
        />
        <div className="min-w-0 flex-1">
          <div className="text-[19px] font-semibold tracking-[-0.02em] leading-tight line-clamp-2">{song.title}</div>
          <div className="text-[14px] font-medium text-white/62 mt-1.5 truncate">{song.artist}</div>
          <div className="text-[12.5px] text-white/38 mt-1 truncate">{song.album}</div>
        </div>
      </div>

      <div className="mt-3.5 rounded-[18px] bg-white/[0.04] border border-white/10 divide-y divide-white/[0.06]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center gap-4 px-4 py-[9px]">
            <div className="w-[96px] shrink-0 text-[12.5px] font-medium text-white/42">{label}</div>
            <div
              className={`min-w-0 flex-1 text-[13px] font-semibold text-white/86 truncate text-right ${
                label.includes('哈希') || label.includes('ID') ? 'font-mono text-[12px] tracking-tight' : ''
              }`}
              title={value}
            >
              {value}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 flex justify-end">
        <button onClick={copyAll} className="chip h-10 px-5 text-[13px]">
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? '已复制' : '复制歌曲信息'}
        </button>
      </div>
    </ModalShell>
  );
};
