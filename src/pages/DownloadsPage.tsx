import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  Loader2,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { DownloadRecord } from '../types';
import { AlbumArt } from '../components/AlbumArt';

interface DownloadsPageProps {
  records: DownloadRecord[];
  /** 当前下载目录（用于「打开下载文件夹」及空态说明） */
  folderLabel?: string;
  onOpenFolder: () => void;
  onShowItem: (filePath: string) => void;
  onRetry: (record: DownloadRecord) => void;
  onPlayFile: (record: DownloadRecord) => void;
  onRemove: (id: string) => void;
  onClearFinished: () => void;
}

type Filter = 'all' | 'downloading' | 'done' | 'error';

function formatBytes(n?: number) {
  if (!n || !Number.isFinite(n)) return '';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

function formatTime(ts?: number) {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const DownloadsPage: React.FC<DownloadsPageProps> = ({
  records,
  folderLabel,
  onOpenFolder,
  onShowItem,
  onRetry,
  onPlayFile,
  onRemove,
  onClearFinished,
}) => {
  const [filter, setFilter] = useState<Filter>('all');
  const counts = useMemo(
    () => ({
      all: records.length,
      downloading: records.filter((r) => r.status === 'downloading').length,
      done: records.filter((r) => r.status === 'done').length,
      error: records.filter((r) => r.status === 'error').length,
    }),
    [records]
  );
  const visible = useMemo(
    () => (filter === 'all' ? records : records.filter((r) => r.status === filter)),
    [records, filter]
  );
  const filters: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'all', label: '全部', count: counts.all },
    { id: 'downloading', label: '下载中', count: counts.downloading },
    { id: 'done', label: '已完成', count: counts.done },
    { id: 'error', label: '失败', count: counts.error },
  ];

  return (
    <div className="pb-8 anim-fade-up">
      <div className="pt-0.5 pb-5 flex items-end justify-between gap-6">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-[16px] bg-gradient-to-br from-[#4f8df7] to-[#5e63e8] flex items-center justify-center shadow-[0_10px_26px_rgba(94,99,232,0.35),inset_0_1px_0_rgba(255,255,255,0.35)]">
              <Download className="w-6 h-6 text-white" />
            </div>
            <h1 className="text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none text-white">下载中心</h1>
          </div>
          <div className="text-[12.5px] font-medium text-white/45 mt-2.5">
            {records.length > 0
              ? `${counts.downloading} 个下载中 · ${counts.done} 个已完成 · ${counts.error} 个失败${folderLabel ? ` · 保存到 ${folderLabel}` : ''}`
              : `在歌曲右键菜单或歌词页下载的歌曲会记录在这里${folderLabel ? `，文件保存到 ${folderLabel}` : ''}`}
          </div>
        </div>
        <div className="flex items-center gap-2 pb-1 shrink-0">
          <button onClick={onOpenFolder} className="chip h-9 px-3.5 text-[12.5px] font-semibold" title="打开歌曲下载文件夹">
            <FolderOpen className="w-3.5 h-3.5" />
            打开下载文件夹
          </button>
          <button
            onClick={onClearFinished}
            disabled={counts.done + counts.error === 0}
            className="chip h-9 px-3.5 text-[12.5px] font-semibold disabled:opacity-45"
            title="清空已完成和失败的下载记录（不会删除已下载的文件）"
          >
            <Trash2 className="w-3.5 h-3.5" />
            清空已结束记录
          </button>
        </div>
      </div>

      {counts.all > 0 && (
        <div className="mb-4 flex items-center gap-1.5">
          {filters.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`h-8 px-3.5 rounded-full text-[12px] font-semibold transition flex items-center gap-1.5 ${
                  active
                    ? 'bg-white text-[#0a0a0c] shadow-[0_4px_12px_rgba(0,0,0,0.25)]'
                    : 'bg-white/[0.06] text-white/62 hover:bg-white/[0.12] hover:text-white border border-white/10'
                }`}
              >
                {f.label}
                <span className={`tabular-nums text-[11px] ${active ? 'text-black/45' : 'text-white/35'}`}>{f.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {records.length === 0 ? (
        <div className="lg lg-edge rounded-[28px] py-16 flex flex-col items-center justify-center text-center px-8">
          <div className="w-16 h-16 rounded-full bg-white/8 border border-white/12 flex items-center justify-center">
            <Download className="w-7 h-7 text-white/40" />
          </div>
          <div className="text-[20px] font-extrabold mt-5">还没有下载记录</div>
          <div className="text-[13.5px] text-white/45 mt-2 max-w-[430px] leading-relaxed">
            在歌曲右键菜单里选择「下载」，或进入歌词页下载当前歌曲；下载进度与结果会集中显示在这里。已下载的文件也会出现在「私人乐库 → 本地音乐」中。
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="lg-soft rounded-[24px] px-6 py-10 text-center text-[13px] text-white/45">
          当前筛选下没有记录
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {visible.map((r) => {
            const pct =
              r.status === 'downloading' && r.total && r.total > 0 && r.received
                ? Math.min(99, Math.floor((r.received / r.total) * 100))
                : null;
            const name = r.path ? r.path.split(/[\\/]/).pop() : '';
            return (
              <div
                key={r.id}
                className="group flex items-center gap-3.5 rounded-[16px] px-3 py-2.5 bg-white/[0.035] border border-white/[0.06] hover:bg-white/[0.06] transition"
              >
                <div className="relative w-[46px] h-[46px] rounded-[10px] overflow-hidden shrink-0">
                  <AlbumArt
                    src={r.coverUrl}
                    seed={r.id}
                    className="w-full h-full"
                    iconClassName="w-4 h-4"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[13.5px] font-semibold text-white truncate">{r.title}</span>
                    {r.quality && (
                      <span className="shrink-0 text-[10px] font-bold px-1.5 py-[1px] rounded bg-white/10 text-white/55">
                        {r.quality}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-white/42 truncate">
                    {r.artist}
                    {r.startedAt ? ` · ${formatTime(r.startedAt)}` : ''}
                  </div>
                  {r.status === 'error' && r.error && (
                    <div className="mt-1 text-[11px] font-medium text-rose-300/85 truncate" title={r.error}>
                      失败：{r.error}
                    </div>
                  )}
                  {r.status === 'done' && name && (
                    <div className="mt-1 text-[11px] text-white/35 truncate" title={r.path}>
                      {name}
                    </div>
                  )}
                  {r.status === 'downloading' && (
                    <div className="mt-2 flex items-center gap-2.5">
                      <div className="h-[4px] flex-1 max-w-[220px] rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#ff4b66] transition-[width] duration-300"
                          style={{ width: `${pct ?? 8}%` }}
                        />
                      </div>
                      <span className="text-[10.5px] font-semibold text-white/50 tabular-nums w-9 shrink-0">
                        {pct !== null ? `${pct}%` : '…'}
                      </span>
                      {r.total ? (
                        <span className="text-[10.5px] text-white/32 tabular-nums shrink-0 hidden sm:inline">
                          {formatBytes(r.received)} / {formatBytes(r.total)}
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {r.status === 'downloading' && (
                    <span className="flex items-center gap-1.5 text-[12px] font-semibold text-white/55 pr-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      下载中
                    </span>
                  )}
                  {r.status === 'done' && (
                    <>
                      <span className="hidden md:flex items-center gap-1 text-[11.5px] font-semibold text-emerald-300/85 pr-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        已完成{r.total ? ` · ${formatBytes(r.total)}` : ''}
                      </span>
                      {r.path && (
                        <button
                          type="button"
                          onClick={() => onPlayFile(r)}
                          className="h-8 px-3 rounded-full bg-white/10 hover:bg-white/20 text-[11.5px] font-semibold text-white flex items-center gap-1.5 transition"
                          title="播放这个本地文件"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          播放
                        </button>
                      )}
                      {r.path && (
                        <button
                          type="button"
                          onClick={() => onShowItem(r.path!)}
                          className="h-8 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[11.5px] font-semibold text-white/70 hover:text-white flex items-center gap-1.5 transition"
                          title="在文件夹中显示"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          在文件夹中显示
                        </button>
                      )}
                    </>
                  )}
                  {r.status === 'error' && (
                    <>
                      <span className="hidden md:flex items-center gap-1 text-[11.5px] font-semibold text-rose-300/85 pr-1">
                        <AlertCircle className="w-3.5 h-3.5" />
                        下载失败
                      </span>
                      {r.song && (
                        <button
                          type="button"
                          onClick={() => onRetry(r)}
                          className="h-8 px-3 rounded-full bg-[#fa2d48]/85 hover:bg-[#fa2d48] text-[11.5px] font-bold text-white flex items-center gap-1.5 transition"
                          title="重新下载这首歌"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          重试
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemove(r.id)}
                    className="w-7 h-7 rounded-full flex items-center justify-center text-white/35 hover:text-white hover:bg-white/12 transition"
                    title="移除这条记录（不会删除已下载的文件）"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
