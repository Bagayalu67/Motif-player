import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Overlay } from './Overlay';
import { useOverlaySpring } from '../motion/useOverlaySpring';
import { MENU_ENTER, MENU_ENTER_SCALE, MENU_EXIT } from '../motion/menus';

export interface CtxMenuItem {
  key: string;
  label: string;
  /** 右侧的浅色提示（快捷键 / 时间等） */
  hint?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  /** 在这一项之前画一条分隔线 */
  separatorBefore?: boolean;
  /** 在这一项之前显示一个左对齐的小字分组标题（放在分隔线之后） */
  sectionLabel?: string;
  onClick?: () => void;
}

interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: CtxMenuItem[];
  onClose: () => void;
  width?: number;
  title?: string;
  subtitle?: string;
  zIndex?: number;
}

/** 通用液态玻璃右键菜单：自动绕开屏幕边缘，Esc / 点击外部 / 窗口失焦时收起 */
export const ContextMenu: React.FC<ContextMenuProps> = ({
  open,
  x,
  y,
  items,
  onClose,
  width = 236,
  title,
  subtitle,
  zIndex = 95,
}) => {
  const [pos, setPos] = useState({ left: x, top: y });
  const active = open && items.length > 0;
  // 菜单：从鼠标落点按安卓 M3 的展开曲线慢慢铺开（0.84 → 1 + 淡入），关闭时沿原路缩回
  const { mounted, ref } = useOverlaySpring(active, {
    curve: MENU_ENTER,
    exitCurve: MENU_EXIT,
    enterScale: MENU_ENTER_SCALE,
  });
  // 退场期间父组件可能已把 items / 坐标清空：缓存最后一次打开时的内容，用来播放退出动画
  const lastRef = useRef({ x, y, width, items, title, subtitle });
  if (active) lastRef.current = { x, y, width, items, title, subtitle };
  const shown = active ? { x, y, width, items, title, subtitle } : lastRef.current;

  useLayoutEffect(() => {
    if (!open) return;
    const h = ref.current?.offsetHeight || 260;
    const w = ref.current?.offsetWidth || width;
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - w - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - h - 8)),
    });
  }, [open, x, y, width, items.length, title]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [open, onClose]);

  if (!mounted || !shown.items.length) return null;

  // 从指针位置生长出来：菜单被屏幕边缘挤开后，原点仍对着鼠标落点
  const popOrigin = `${Math.max(0, Math.min(shown.width, shown.x - pos.left))}px ${Math.max(0, shown.y - pos.top)}px`;

  return (
    <Overlay>
    <div
      ref={ref}
      className="ly-menu rounded-[20px] p-1.5 select-none"
      style={
        {
          position: 'fixed',
          left: pos.left,
          top: pos.top,
          width: shown.width,
          zIndex,
          transformOrigin: popOrigin,
        } as React.CSSProperties
      }
      role="menu"
      data-ctx-menu
      onContextMenu={(e) => e.preventDefault()}
    >
      {(shown.title || shown.subtitle) && (
        <>
          <div className="px-3 pt-1.5 pb-2 min-w-0">
            {shown.title && <div className="text-[12.5px] font-semibold text-white/85 truncate">{shown.title}</div>}
            {shown.subtitle && <div className="text-[11px] text-white/40 truncate mt-0.5">{shown.subtitle}</div>}
          </div>
          <div className="ly-menu-sep !my-1" />
        </>
      )}
      {shown.items.map((it) => (
        <React.Fragment key={it.key}>
          {it.separatorBefore && <div className="ly-menu-sep" />}
          {it.sectionLabel && (
            <div className="px-3 pt-2 pb-1 text-[10.5px] font-bold tracking-[0.08em] text-white/38 select-none">
              {it.sectionLabel}
            </div>
          )}
          <button
            type="button"
            role="menuitem"
            disabled={it.disabled}
            className={`ly-menu-item ${it.danger ? '!text-[#ff6b7f]' : ''}`}
            onClick={() => {
              if (it.disabled) return;
              onClose();
              it.onClick?.();
            }}
          >
            <span className="w-[17px] h-[17px] shrink-0 flex items-center justify-center opacity-85">
              {it.icon}
            </span>
            <span className="truncate flex-1">{it.label}</span>
            {it.hint && <span className="ml-2 text-[11px] tabular-nums font-medium text-white/32 shrink-0">{it.hint}</span>}
          </button>
        </React.Fragment>
      ))}
    </div>
    </Overlay>
  );
};
