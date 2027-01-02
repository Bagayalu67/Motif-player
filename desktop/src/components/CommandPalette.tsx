import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Music2, Search } from 'lucide-react';
import { Song } from '../types';

export interface CommandAction {
  id: string;
  label: string;
  hint?: string;
  group: string;
  kbd?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  actions: CommandAction[];
  songs: Song[];
  onPickSong: (song: Song) => void;
}

interface Row {
  key: string;
  group: string;
  label: string;
  hint?: string;
  kbd?: string;
  run: () => void;
  song?: boolean;
}

const norm = (s: string) => String(s || '').toLowerCase().trim();

/**
 * Ctrl/Cmd+K 命令面板：搜索歌曲（喜欢 / 本地 / 队列）或直接执行播放、导航等命令。
 */
export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose, actions, songs, onPickSong }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      const t = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open]);

  const rows = useMemo<Row[]>(() => {
    const q = norm(query);
    const actRows: Row[] = actions
      .filter((a) => !q || norm(a.label).includes(q) || norm(a.group).includes(q) || norm(a.hint || '').includes(q))
      .map((a) => ({ key: `a:${a.id}`, group: a.group, label: a.label, hint: a.hint, kbd: a.kbd, run: a.run }));

    const songRows: Row[] = [];
    if (q) {
      const qTokens = q.split(/\s+/).filter(Boolean);
      for (const s of songs) {
        if (songRows.length >= 40) break;
        const text = norm(`${s.title} ${s.artist} ${s.album || ''}`);
        if (!qTokens.every((tk) => text.includes(tk))) continue;
        songRows.push({
          key: `s:${s.id}`,
          group: '歌曲',
          label: s.title,
          hint: s.artist + (s.album ? ` · ${s.album}` : ''),
          run: () => onPickSong(s),
          song: true,
        });
      }
    }
    return [...actRows, ...songRows];
  }, [actions, songs, query, onPickSong]);

  useEffect(() => {
    setActive((prev) => Math.min(prev, Math.max(0, rows.length - 1)));
  }, [rows.length]);

  useEffect(() => {
    if (!open) return undefined;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  if (!open) return null;

  const runAt = (idx: number) => {
    const row = rows[idx];
    if (!row) return;
    onClose();
    row.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((v) => (rows.length ? (v + 1) % rows.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((v) => (rows.length ? (v - 1 + rows.length) % rows.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runAt(active);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  let lastGroup = '';

  return (
    <div
      className="fixed inset-0 z-[240] flex items-start justify-center pt-[12vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" />
      <div
        className="relative w-[600px] max-w-full rounded-[22px] bg-[#18181b]/95 border border-white/12 shadow-[0_24px_80px_rgba(0,0,0,0.55)] overflow-hidden"
        onKeyDown={onKeyDown}
        data-command-palette="1"
      >
        <div className="flex items-center gap-2.5 px-4 h-[54px] border-b border-white/10">
          <Search className="w-4 h-4 text-white/45 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder="搜索歌曲、歌手或输入命令（如 播放、设置、统计）"
            className="flex-1 bg-transparent text-[14px] text-white placeholder:text-white/30 outline-none"
          />
          <span className="chip h-6 px-2 text-[10.5px] !bg-white/10 text-white/50">Esc</span>
        </div>
        <div ref={listRef} className="max-h-[52vh] overflow-y-auto py-2">
          {rows.length === 0 ? (
            <div className="px-4 py-8 text-center text-[12.5px] text-white/35">
              {query.trim() ? '没有匹配的命令或歌曲' : '输入关键词搜索歌曲，或直接选择下方命令'}
            </div>
          ) : (
            rows.map((row, idx) => {
              const showGroup = row.group !== lastGroup;
              lastGroup = row.group;
              const selected = idx === active;
              return (
                <React.Fragment key={row.key}>
                  {showGroup ? (
                    <div className="px-4 pt-2 pb-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/30">
                      {row.group}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    data-row={idx}
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => runAt(idx)}
                    className={`w-full px-2.5 flex items-center gap-2.5 text-left rounded-[12px] mx-1.5 ${
                      selected ? 'bg-white/12' : ''
                    }`}
                    style={{ width: 'calc(100% - 12px)' }}
                  >
                    <span
                      className={`w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0 ${
                        row.song ? 'bg-white/8 text-white/60' : 'bg-white/6 text-white/45'
                      }`}
                    >
                      {row.song ? <Music2 className="w-3.5 h-3.5" /> : <CornerDownLeft className="w-3.5 h-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1 py-2">
                      <span className="block truncate text-[13px] font-medium text-white/90">{row.label}</span>
                      {row.hint ? <span className="block truncate text-[11px] text-white/40 mt-0.5">{row.hint}</span> : null}
                    </span>
                    {row.kbd ? (
                      <span className="chip h-5 px-2 text-[10px] !bg-white/8 text-white/45 shrink-0">{row.kbd}</span>
                    ) : null}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
        <div className="flex items-center gap-3 px-4 h-9 border-t border-white/8 text-[10.5px] text-white/35">
          <span>↑↓ 选择</span>
          <span>Enter 执行</span>
          <span>Esc 关闭</span>
          <span className="ml-auto">Ctrl / Cmd + K 打开</span>
        </div>
      </div>
    </div>
  );
};
