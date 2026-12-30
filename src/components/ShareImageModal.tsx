import React, { useEffect, useState } from 'react';
import { Check, ClipboardCopy, Image as ImageIcon, Save } from 'lucide-react';
import { ModalShell } from './lyrics/ModalShell';

interface ShareImageModalProps {
  open: boolean;
  onClose: () => void;
  dataUrl: string;
  title: string;
  subtitle?: string;
  defaultName: string;
  onToast?: (text: string) => void;
}

/** 分享图片预览弹窗（歌词海报 / 听歌周报长图共用）：可复制到剪贴板或保存为 PNG 文件 */
export const ShareImageModal: React.FC<ShareImageModalProps> = ({
  open,
  onClose,
  dataUrl,
  title,
  subtitle,
  defaultName,
  onToast,
}) => {
  const [copied, setCopied] = useState(false);
  const [copying, setCopying] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setCopying(false);
      setSaving(false);
    }
  }, [open]);

  const copyImage = async () => {
    if (!dataUrl || copying) return;
    setCopying(true);
    try {
      const res = await window.electronAPI?.copyImageToClipboard?.(dataUrl);
      if (res?.ok) {
        setCopied(true);
        onToast?.('图片已复制到剪贴板');
        window.setTimeout(() => setCopied(false), 1800);
      } else {
        onToast?.(`复制图片失败：${res?.error || '未知错误'}`);
      }
    } catch (e) {
      onToast?.(`复制图片失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCopying(false);
    }
  };

  const saveImage = async () => {
    if (!dataUrl || saving) return;
    setSaving(true);
    try {
      const res = await window.electronAPI?.saveShareImage?.({ dataUrl, defaultName });
      if (res?.ok) onToast?.(`图片已保存：${res?.path || ''}`);
      else if (!res?.canceled) onToast?.(`保存图片失败：${res?.error || '未知错误'}`);
    } catch (e) {
      onToast?.(`保存图片失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={<ImageIcon className="w-[19px] h-[19px]" />}
      title={title}
      subtitle={subtitle}
      widthClass="w-[520px]"
    >
      <div data-share-image-modal className="rounded-[22px] p-2 bg-black/25 border border-white/10 flex items-center justify-center overflow-hidden">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={title}
            draggable={false}
            className="block max-h-[42vh] w-auto max-w-full rounded-[16px] shadow-2xl select-none"
          />
        ) : (
          <div className="py-24 text-[13px] text-white/45">正在生成图片…</div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <button
          type="button"
          data-share-copy
          onClick={copyImage}
          disabled={!dataUrl || copying}
          className="btn-accent h-11 rounded-full text-[13.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-45"
        >
          {copied ? <Check className="w-4 h-4" /> : <ClipboardCopy className="w-4 h-4" />}
          {copied ? '已复制' : copying ? '复制中…' : '复制到剪贴板'}
        </button>
        <button
          type="button"
          data-share-save
          onClick={saveImage}
          disabled={!dataUrl || saving}
          className="lg-pill lg-hover h-11 rounded-full text-[13.5px] font-bold flex items-center justify-center gap-2 text-white/90 hover:text-white disabled:opacity-45"
        >
          <Save className="w-4 h-4" />
          {saving ? '保存中…' : '保存到文件'}
        </button>
      </div>
      <div className="mt-2.5 text-center text-[11px] text-white/35">PNG 图片 · 适合发朋友圈 / 微博 / 小红书</div>
    </ModalShell>
  );
};
