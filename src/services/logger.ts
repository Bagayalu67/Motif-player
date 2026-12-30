import { copyToClipboard } from '../utils/clipboard';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

function send(level: LogLevel, scope: string, message: string, data?: unknown) {
  try {
    if (window.electronAPI?.log) {
      window.electronAPI.log(level, scope, message, data);
      return;
    }
  } catch (e) {
    /* ignore */
  }
  // 浏览器模式兜底
  const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  fn(`[${scope}] ${message}`, data ?? '');
}

export const log = {
  debug: (scope: string, message: string, data?: unknown) => send('debug', scope, message, data),
  info: (scope: string, message: string, data?: unknown) => send('info', scope, message, data),
  warn: (scope: string, message: string, data?: unknown) => send('warn', scope, message, data),
  error: (scope: string, message: string, data?: unknown) => send('error', scope, message, data),
};

/** 捕获未处理的运行时错误，写入日志文件便于排查 */
export function installGlobalLogging() {
  window.addEventListener('error', (event) => {
    const msg = event.message || 'Unknown error';
    // 图片/资源加载失败也会冒泡到 window，但由封面组件单独记录，这里过滤掉
    if (/ResizeObserver loop/.test(msg)) return;
    log.error('renderer', 'window error', {
      message: msg,
      source: event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined,
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const message = reason instanceof Error ? reason.message : String(reason ?? '');
    log.error('renderer', 'unhandled rejection', { message: message.slice(0, 400) });
  });
  log.info('renderer', 'app started', {
    ua: navigator.userAgent.slice(0, 120),
    screen: `${window.screen.width}x${window.screen.height}@${window.devicePixelRatio}`,
  });
}

export async function getLogInfo(): Promise<{ dir: string; file: string }> {
  try {
    if (window.electronAPI?.getLogInfo) return await window.electronAPI.getLogInfo();
  } catch (e) {
    /* ignore */
  }
  return { dir: '', file: '' };
}

export async function openLogFolder(): Promise<boolean> {
  try {
    if (window.electronAPI?.openLogDir) return await window.electronAPI.openLogDir();
  } catch (e) {
    /* ignore */
  }
  return false;
}

export async function readRecentLogs(limit = 300): Promise<string[]> {
  try {
    if (window.electronAPI?.readLogs) return await window.electronAPI.readLogs(limit);
  } catch (e) {
    /* ignore */
  }
  return [];
}

export async function copyRecentLogs(limit = 300): Promise<boolean> {
  const lines = await readRecentLogs(limit);
  if (!lines.length) return false;
  return copyToClipboard(lines.join('\n'));
}
