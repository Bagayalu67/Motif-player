import React, { useEffect, useRef, useState } from 'react';
import { ListMusic, Pencil, Plus } from 'lucide-react';
import { ModalShell } from './lyrics/ModalShell';

interface PlaylistNameDialogProps {
  open: boolean;
  mode: 'create' | 'rename';
  initial?: string;
  /** 副标题提示（例如：修改酷狗歌单名称只在 Motify 内生效） */
  hint?: string;
  onClose: () => void;
  onSubmit: (title: string) => void;
}

/** 新建 / 重命名歌单的输入弹窗 */
export const PlaylistNameDialog: React.FC<PlaylistNameDialogProps> = ({ open, mode, initial = '', hint, onClose, onSubmit }) => {
  const [value, setValue] = useState(initial);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setValue(initial);
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 40);
    return () => window.clearTimeout(t);
  }, [open, initial]);

  const name = value.trim();
  const submit = () => {
    if (!name) return;
    onSubmit(name);
    onClose();
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={mode === 'create' ? <Plus className="w-[19px] h-[19px]" /> : <Pencil className="w-[17px] h-[17px]" />}
      title={mode === 'create' ? '新建歌单' : '重命名歌单'}
      subtitle={hint || (mode === 'create' ? '歌单保存在这台电脑上，随时可以把喜欢的歌加进来' : '给歌单起个新名字')}
      widthClass="w-[420px]"
    >
      <div className="glass-input h-[50px] rounded-[16px] px-4 flex items-center gap-2.5">
        <ListMusic className="w-[18px] h-[18px] text-white/40 shrink-0" />
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
          maxLength={40}
          placeholder="输入歌单名称"
          spellCheck={false}
          className="flex-1 min-w-0 bg-transparent outline-none text-[15px] font-semibold text-white placeholder:text-white/30 placeholder:font-medium"
        />
        <span className="text-[11px] tabular-nums text-white/30 shrink-0">{value.length}/40</span>
      </div>
      <div className="flex items-center justify-end gap-2.5 mt-5">
        <button onClick={onClose} className="h-9 px-5 rounded-full text-[13px] font-semibold text-white/70 hover:text-white hover:bg-white/10 transition">
          取消
        </button>
        <button
          onClick={submit}
          disabled={!name}
          className="btn-accent h-9 px-6 rounded-full text-[13px] font-bold disabled:opacity-40"
        >
          {mode === 'create' ? '创建' : '保存'}
        </button>
      </div>
    </ModalShell>
  );
};
