import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, FileText } from 'lucide-react';
import { LyricLine, Song } from '../../types';
import { copyToClipboard } from '../../utils/clipboard';
import { ModalShell } from './ModalShell';

interface LyricsTextModalProps {
  open: boolean;
  onClose: () => void;
  song?: Song;
  lines: LyricLine[];
  showTranslation: boolean;
  hasTranslation: boolean;
  onToast: (text: string) => void;
}

export const LyricsTextModal: React.FC<LyricsTextModalProps> = ({
  open,
  onClose,
  song,
  lines,
  showTranslation,
  hasTranslation,
  onToast,
}) => {
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<'' | 'sel' | 'all'>('');

  const fullText = useMemo(() => {
    const head = song ? `《${song.title}》- ${song.artist}\n\n` : '';
    const body = lines
      .map((l) => l.text + (showTranslation && hasTranslation && l.translation ? `\n${l.translation}` : ''))
      .join('\n');
    return head + body;
  }, [song, lines, showTranslation, hasTranslation]);

  useEffect(() => {
    if (!open) return;
    setCopied('');
    const id = window.setTimeout(() => {
      const el = areaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(0, 0);
      el.scrollTop = 0;
    }, 80);
    return () => window.clearTimeout(id);
  }, [open]);

  const selectAll = () => {
    const el = areaRef.current;
    if (!el) return;
    el.focus();
    el.select();
  };

  const copySelection = async () => {
    const el = areaRef.current;
    if (!el) return;
    const selected = el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
    if (!selected.trim()) {
      onToast('请先在歌词文本中拖动选择要复制的内容');
      return;
    }
    const ok = await copyToClipboard(selected);
    if (ok) {
      setCopied('sel');
      onToast(`已复制所选歌词（${selected.length} 字）`);
      window.setTimeout(() => setCopied(''), 1600);
    } else {
      onToast('复制失败，请稍后重试');
    }
  };

  const copyAll = async () => {
    if (!fullText.trim()) {
      onToast('暂无歌词可复制');
      return;
    }
    const ok = await copyToClipboard(fullText);
    if (ok) {
      setCopied('all');
      onToast('已复制全部歌词');
      window.setTimeout(() => setCopied(''), 1600);
    } else {
      onToast('复制失败，请稍后重试');
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={<FileText className="w-[19px] h-[19px]" />}
      title={
        <span className="flex items-baseline gap-2">
          复制歌词
          {lines.length > 0 && <span className="text-[13px] font-semibold text-white/45">共 {lines.length} 句</span>}
        </span>
      }
      subtitle={song ? `${song.title} · ${song.artist}` : '整首歌词'}
      widthClass="w-[660px]"
    >
      {lines.length === 0 ? (
        <div className="py-14 text-center text-[14px] font-semibold text-white/55">这首歌暂时没有可复制的歌词</div>
      ) : (
        <>
          <div className="mb-2.5 text-[12px] font-medium leading-relaxed text-white/42">
            在下方文本框中拖动鼠标选择想复制的歌词，点击「复制所选」；也可以直接全选后按 Ctrl+C 复制。
          </div>
          <textarea
            ref={areaRef}
            readOnly
            value={fullText}
            spellCheck={false}
            className="ly-copy-area w-full h-[340px] resize-none rounded-[16px] border border-white/10 bg-black/25 px-4 py-3.5 text-[14px] font-medium leading-[1.85] tracking-[-0.005em] text-white/88 outline-none transition-colors focus:border-white/25 select-text"
            onFocus={(e) => e.currentTarget.setSelectionRange(0, 0)}
          />
          <div className="mt-4 flex items-center justify-between gap-2">
            <button onClick={selectAll} className="chip h-10 px-4 text-[13px]">
              全选歌词
            </button>
            <div className="flex items-center gap-2">
              <button onClick={copySelection} className="chip h-10 px-5 text-[13px]">
                {copied === 'sel' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'sel' ? '已复制所选' : '复制所选'}
              </button>
              <button
                onClick={copyAll}
                className="btn-accent h-10 px-5 rounded-full flex items-center gap-2 text-[13px] font-bold"
              >
                {copied === 'all' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'all' ? '已复制全部' : '复制全部歌词'}
              </button>
            </div>
          </div>
        </>
      )}
    </ModalShell>
  );
};
