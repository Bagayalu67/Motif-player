import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useOverlaySpring } from '../../motion/useOverlaySpring';

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  widthClass?: string;
  bodyClassName?: string;
  /** 追加到弹窗本体的 class（如 -translate-y-6 用于把弹窗往上抬） */
  className?: string;
  children: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  widthClass = 'w-[560px]',
  bodyClassName = '',
  className = '',
  children,
}) => {
  // 居中弹窗：大玻璃面只做轻浮 8px + 淡入，不缩放（避免每帧重算背景模糊）
  const { mounted, closing, ref } = useOverlaySpring(open, { preset: 'heavy', enterY: 8, origin: '50% 50%' });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  // 挂到 body：避免页面根节点的 transform 让 position:fixed 相对内容容器定位，导致弹窗偏下
  return createPortal(
    <div
      className={`ly-modal-backdrop anim-fade${closing ? ' is-closing' : ''}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !closing) onClose();
      }}
    >
      <div
        ref={ref}
        className={`ly-modal lg lg-edge ${widthClass} p-0 ${className}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-6 pt-5 pb-4 shrink-0">
          {icon && (
            <div className="w-10 h-10 rounded-[14px] bg-white/12 border border-white/15 flex items-center justify-center text-white/90 shrink-0">
              {icon}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[19px] font-bold tracking-[-0.02em] leading-tight truncate">{title}</div>
            {subtitle && <div className="text-[12.5px] text-white/48 mt-0.5 truncate">{subtitle}</div>}
          </div>
          <button onClick={onClose} className="icon-btn w-9 h-9 shrink-0" title="关闭 (Esc)">
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>
        <div className={`ly-modal-scroll lg-scroll px-6 pb-6 ${bodyClassName}`}>{children}</div>
      </div>
    </div>,
    document.body
  );
};
