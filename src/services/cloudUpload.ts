import { CloudUploadTask } from '../types';
import { getCookie } from './storage';

export interface CloudUploadPickFile {
  path: string;
  name: string;
  size: number;
}

export interface CloudUploadPickResult {
  ok: boolean;
  canceled?: boolean;
  files: CloudUploadPickFile[];
  error?: string;
}

export interface CloudUploadFileResult {
  ok: boolean;
  id?: string;
  needLogin?: boolean;
  matched?: boolean;
  error?: string;
  file?: { name: string; title?: string; artist?: string; size: number; duration?: number };
}

/** 弹出文件选择框选择要上传到云盘的音频（支持多选） */
export async function pickCloudUploadFiles(): Promise<CloudUploadPickResult> {
  const api = window.electronAPI;
  if (!api?.pickCloudUploadFiles) {
    return { ok: false, files: [], error: '当前环境不支持上传到云盘' };
  }
  try {
    const res = await api.pickCloudUploadFiles();
    return {
      ok: Boolean(res?.ok),
      canceled: Boolean(res?.canceled),
      files: Array.isArray(res?.files) ? res.files : [],
      error: res?.error,
    };
  } catch (e) {
    return { ok: false, files: [], error: e instanceof Error ? e.message : '选择文件失败' };
  }
}

/** 上传单个本地音频文件到酷狗云盘（主进程读取文件、解析标签并分片上传） */
export async function uploadCloudFileToApi(id: string, filePath: string): Promise<CloudUploadFileResult> {
  const api = window.electronAPI;
  if (!api?.uploadCloudFile) {
    return { ok: false, id, error: '当前环境不支持上传到云盘' };
  }
  try {
    return await api.uploadCloudFile({ id, path: filePath, cookie: getCookie() });
  } catch (e) {
    return { ok: false, id, error: e instanceof Error ? e.message : '上传失败，请稍后重试' };
  }
}

export function uploadFileBaseName(filePath: string): string {
  const parts = String(filePath || '').split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

export function formatUploadSize(bytes?: number): string {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function isCloudUploadActive(task: CloudUploadTask): boolean {
  return task.status === 'reading' || task.status === 'matching' || task.status === 'uploading' || task.status === 'finishing';
}
