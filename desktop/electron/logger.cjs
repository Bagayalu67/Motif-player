/**
 * 轻量文件日志：所有主进程 / 渲染进程日志写入 <userData>/logs/motif-YYYY-MM-DD.log
 * 便于排查封面加载失败、接口异常、播放错误等问题（设置页可一键打开日志文件夹）。
 */
const fs = require('fs');
const path = require('path');

let logDir = '';
let currentFile = '';
let currentDay = '';
const MAX_DAYS = 7;
const MAX_STRING = 600;

function pad(n) {
  return String(n).padStart(2, '0');
}

function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function safeStringify(value) {
  if (value === undefined) return '';
  try {
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (typeof value === 'string') return value;
    const text = JSON.stringify(value);
    if (!text) return '';
    return text.length > 1200 ? `${text.slice(0, 1200)}…` : text;
  } catch (e) {
    return String(value);
  }
}

function pruneOldFiles(dir) {
  try {
    const files = fs
      .readdirSync(dir)
      .filter((f) => /^motif-\d{4}-\d{2}-\d{2}\.log$/.test(f))
      .sort();
    while (files.length > MAX_DAYS) {
      const old = files.shift();
      try {
        fs.unlinkSync(path.join(dir, old));
      } catch (e) {
        /* ignore */
      }
    }
  } catch (e) {
    /* ignore */
  }
}

function init(dir) {
  try {
    logDir = dir;
    fs.mkdirSync(logDir, { recursive: true });
    pruneOldFiles(logDir);
    rotate();
  } catch (e) {
    logDir = '';
  }
}

function rotate() {
  if (!logDir) return;
  const day = dayKey();
  if (day === currentDay && currentFile) return;
  currentDay = day;
  currentFile = path.join(logDir, `motif-${day}.log`);
}

function write(level, scope, message, data) {
  const now = new Date();
  const time = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${String(now.getMilliseconds()).padStart(3, '0')}`;
  const extra = data === undefined ? '' : ` ${safeStringify(data)}`;
  let text = typeof message === 'string' ? message : safeStringify(message);
  if (text.length > MAX_STRING) text = `${text.slice(0, MAX_STRING)}…`;
  const line = `${time} [${String(level).toUpperCase()}] [${scope}] ${text}${extra}`;
  try {
    // 控制台始终保留（SONIFY_DEBUG 或开发时可看），同时落盘
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else if (process.env.SONIFY_DEBUG === '1' || process.env.SONIFY_LOG_CONSOLE === '1') console.log(line);
  } catch (e) {
    /* ignore */
  }
  if (!logDir) return;
  try {
    rotate();
    fs.appendFileSync(currentFile, `${line}\n`, 'utf8');
  } catch (e) {
    /* ignore disk errors */
  }
}

function readRecent(limit = 200) {
  if (!logDir) return [];
  try {
    rotate();
    const files = fs
      .readdirSync(logDir)
      .filter((f) => /^motif-\d{4}-\d{2}-\d{2}\.log$/.test(f))
      .sort();
    const out = [];
    for (const f of files.slice(-2)) {
      const content = fs.readFileSync(path.join(logDir, f), 'utf8');
      const lines = content.split(/\r?\n/).filter(Boolean);
      out.push(...lines);
    }
    return out.slice(-Math.max(1, Math.min(2000, Number(limit) || 200)));
  } catch (e) {
    return [];
  }
}

module.exports = {
  init,
  rotate,
  debug: (scope, message, data) => write('debug', scope, message, data),
  info: (scope, message, data) => write('info', scope, message, data),
  warn: (scope, message, data) => write('warn', scope, message, data),
  error: (scope, message, data) => write('error', scope, message, data),
  getDir: () => logDir,
  getFile: () => {
    rotate();
    return currentFile;
  },
  readRecent,
};
