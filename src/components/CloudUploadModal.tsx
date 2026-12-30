import React from 'react';
import { AlertCircle, CheckCircle2, CloudUpload, FileAudio, Loader2, Plus, RotateCw, X } from 'lucide-react';
import { CloudUploadTask } from '../types';
import { ModalShell } from './lyrics/ModalShell';
import { formatUploadSize, isCloudUploadActive } from '../services/cloudUpload';

interface CloudUploadModalProps {
  open: boolean;
  tasks: CloudUploadTask[];
  onClose: () => void;
  /** 继续选择更多文件加入上传队列 */
  onPickMore: () => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  onClearFinished: () => void;
}

const STATUS_LABEL: Record<CloudUploadTask['status'], string> = {
  waiting: '等待上传',
  reading: '正在读取文件…',
  matching: '正在匹配曲库…',
  uploading: '上传中…',
  finishing: '正在保存到云盘…',
  done: '已保存到云盘',
  error: '上传失败',
};

const TaskRow: React.FC<{
  task: CloudUploadTask;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
}> = ({ task, onRetry, onRemove }) => {
  const active = isCloudUploadActive(task);
  const done = task.status === 'done';
  const failed = task.status === 'error';
  const pct = done ? 100 : Math.max(0, Math.min(100, Math.round(Number(task.progress) || 0)));
  const showBar = active || done;
  const stageText =
    task.stageText ||
    (task.status === 'uploading' && Number.isFinite(Number(task.progress))
      ? `上传中 ${pct}%`
      : STATUS_LABEL[task.status]);

  const iconWrap = failed
    ? 'bg-[#ff5068]/14 border border-[#ff5068]/25 text-[#ff8a9a]'
    : done
      ? 'bg-emerald-400/14 border border-emerald-400/25 text-emerald-300'
      : active
        ? 'bg-white/[0.07] border border-white/10 text-white/80'
        : 'bg-white/[0.05] border border-white/10 text-white/45';

  return (
    <div
      data-upload-task={task.id}
      data-upload-status={task.status}
      className="rounded-[15px] bg-white/[0.045] border border-white/[0.07] px-3 py-2.5"
    >
      <div className="flex items-center gap-2.5">
        <div className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${iconWrap}`}>
          {failed ? (
            <AlertCircle className="w-[18px] h-[18px]" />
          ) : done ? (
            <CheckCircle2 className="w-[18px] h-[18px]" />
          ) : active ? (
            task.status === 'reading' ? (
              <Loader2 className="w-[18px] h-[18px] animate-spin" />
            ) : (
              <CloudUpload className="w-[18px] h-[18px]" />
            )
          ) : (
            <FileAudio className="w-[18px] h-[18px]" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold truncate flex-1" title={task.name}>
              {task.name}
            </span>
            <span className="text-[11px] tabular-nums text-white/38 shrink-0">{formatUploadSize(task.size)}</span>
          </div>
          <div
            className={`mt-0.5 text-[11.5px] font-medium truncate ${
              failed ? 'text-[#ff8a9a]' : done ? 'text-emerald-300/85' : active ? 'text-white/68' : 'text-white/42'
            }`}
          >
            {failed ? '未能上传' : stageText}
          </div>
        </div>
        {failed && (
          <button
            type="button"
            onClick={() => onRetry(task.id)}
            className="shrink-0 h-8 px-3 rounded-full bg-white/[0.07] border border-white/10 hover:bg-white/[0.14] text-[12px] font-semibold text-white/85 flex items-center gap-1.5 transition"
            title="重新上传这个文件"
          >
            <RotateCw className="w-3.5 h-3.5" />
            重试
          </button>
        )}
        {(done || failed) && (
          <button
            type="button"
            onClick={() => onRemove(task.id)}
            className="icon-btn w-8 h-8 shrink-0"
            title="从列表移除"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {showBar && (
        <div className="mt-2 h-[5px] rounded-full bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-200 ${
              done ? 'bg-emerald-400' : 'bg-gradient-to-r from-[#ff5068] to-[#ff8a9a]'
            }`}
            style={{ width: `${done ? 100 : Math.max(active ? 6 : 0, pct)}%` }}
          />
        </div>
      )}
      {failed && task.error && (
        <div className="mt-1.5 text-[11.5px] leading-snug text-[#ff8a9a]/90 break-words">{task.error}</div>
      )}
    </div>
  );
};

export const CloudUploadModal: React.FC<CloudUploadModalProps> = ({
  open,
  tasks,
  onClose,
  onPickMore,
  onRetry,
  onRemove,
  onClearFinished,
}) => {
  const total = tasks.length;
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const errorCount = tasks.filter((t) => t.status === 'error').length;
  const activeCount = tasks.filter((t) => isCloudUploadActive(t)).length;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={<CloudUpload className="w-[19px] h-[19px]" />}
      title="上传到云盘"
      subtitle="把本机音乐上传到酷狗云盘，支持 MP3 / FLAC / WAV / M4A 等格式"
      widthClass="w-[560px]"
    >
      <div data-cloud-upload-modal>
        {total === 0 ? (
          <div className="py-8 flex flex-col items-center text-center">
            <div className="w-14 h-14 rounded-[18px] bg-white/[0.06] border border-white/10 flex items-center justify-center text-white/60">
              <FileAudio className="w-6 h-6" />
            </div>
            <div className="mt-3 text-[14px] font-semibold text-white/85">还没有选择文件</div>
            <div className="mt-1 text-[12px] text-white/42">点击下方「选择音乐」挑几个音频文件上传到云盘</div>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 mb-2.5 px-0.5">
              <div className="flex items-center gap-2 text-[12px] font-medium text-white/52 tabular-nums">
                <span>共 {total} 个文件</span>
                {activeCount > 0 && <span className="text-white/72">· 进行中 {activeCount}</span>}
                {doneCount > 0 && <span className="text-emerald-300/90">· 已完成 {doneCount}</span>}
                {errorCount > 0 && <span className="text-[#ff8a9a]">· 失败 {errorCount}</span>}
              </div>
              {(doneCount > 0 || errorCount > 0) && (
                <button
                  type="button"
                  onClick={onClearFinished}
                  disabled={activeCount > 0}
                  className="text-[11.5px] font-semibold text-white/45 hover:text-white transition disabled:opacity-35 disabled:pointer-events-none"
                  title="清除已完成 / 失败的记录"
                >
                  清除已结束
                </button>
              )}
            </div>
            <div
              className="flex flex-col gap-1.5 max-h-[340px] overflow-y-auto ly-modal-scroll pr-0.5"
              data-cloud-upload-list
            >
              {tasks.map((t) => (
                <TaskRow key={t.id} task={t} onRetry={onRetry} onRemove={onRemove} />
              ))}
            </div>
          </>
        )}

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={onPickMore}
            className="h-10 px-4 rounded-full bg-white/[0.07] border border-white/10 hover:bg-white/[0.14] text-[13px] font-semibold text-white/88 flex items-center gap-1.5 transition"
          >
            <Plus className="w-4 h-4" />
            {total === 0 ? '选择音乐' : '继续添加'}
          </button>
          <div className="flex-1" />
          <button type="button" onClick={onClose} className="btn-accent h-10 px-6 rounded-full text-[13px] font-bold">
            {activeCount > 0 ? '后台继续上传' : '完成'}
          </button>
        </div>
        <div className="mt-2 text-[11px] leading-relaxed text-white/32">
          上传在后台逐个进行，关闭此窗口不会中断；上传完成后云盘歌曲列表会自动刷新。
        </div>
      </div>
    </ModalShell>
  );
};
