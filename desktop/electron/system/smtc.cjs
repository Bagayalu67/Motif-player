/**
 * Windows 系统媒体控件（SMTC）与全局媒体键：
 * - 启动 native/smtc-helper 助手进程作为系统媒体会话宿主（Windows 11 媒体面板 / 任务栏浮窗 / 锁屏）
 * - 曲目信息、播放状态、进度经 stdin 下发；按钮 / 拖动进度经 stdout 回传并转发到渲染进程
 * - 非 Windows 或无助手时回退到 globalShortcut 注册多媒体键
 */
const fs = require('fs');
const path = require('path');

function createSmtcController(deps) {
  const { app, ipcMain, globalShortcut, logger } = deps;
  const spawn = deps.spawn;
  const getMainWindow = deps.getMainWindow;
  let mediaKeysRegistered = false;
  const sendToMain = (channel, ...args) => {
    const w = getMainWindow();
    if (!w || w.isDestroyed()) return;
    try {
      w.webContents.send(channel, ...args);
    } catch (e) {
      /* ignore */
    }
  };
// Electron / Chromium 在 Windows 上不会把渲染进程的 navigator.mediaSession 映射到系统 SMTC，
// 因此启动一个很小的 .NET 助手（native/smtc-helper，打包后在 resources/smtc/MotifMedia.exe）作为系统媒体会话宿主：
// 主进程把曲目信息、播放状态、进度经 stdin 发过去；助手把 Windows 11 媒体面板 / 任务栏媒体浮窗 / 锁屏上的
// 播放、暂停、上一首、下一首、拖动进度等操作经 stdout 回传，再转发给渲染进程。
let smtcProc = null;
let smtcReady = false;
let smtcBuffer = '';
let smtcRestarts = 0;
let smtcMetaKey = '';
let smtcStatusKey = '';
let smtcState = {
  hasSong: false,
  playing: false,
  title: '',
  artist: '',
  album: '',
  cover: '',
  duration: 0,
  currentTime: 0,
};

function findSmtcHelper() {
  if (process.platform !== 'win32') return null;
  const candidates = [];
  if (app.isPackaged) candidates.push(path.join(process.resourcesPath, 'smtc', 'MotifMedia.exe'));
  candidates.push(path.join(__dirname, '..', '..', 'native', 'smtc-helper', 'dist', 'MotifMedia.exe'));
  candidates.push(path.join(__dirname, '..', '..', 'native', 'smtc-helper', 'bin', 'Release', 'net8.0-windows10.0.19041.0', 'win-x64', 'MotifMedia.exe'));
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (e) {
      /* ignore */
    }
  }
  return null;
}

function smtcSend(payload) {
  if (!smtcProc || !smtcProc.stdin || smtcProc.stdin.destroyed) return;
  try {
    smtcProc.stdin.write(JSON.stringify(payload) + '\n');
  } catch (e) {
    /* ignore */
  }
}

function dispatchMediaCommand(cmd) {
  sendToMain('media-key', cmd);
}

// 只在内容变化时发送 meta / status，时间轴每次都更新（进度条才会动）
function syncSmtc(force = false) {
  if (!smtcProc || !smtcReady) return;
  const s = smtcState;
  const metaKey = [s.title, s.artist, s.album, s.cover].join('\u0001');
  if (force || metaKey !== smtcMetaKey) {
    smtcMetaKey = metaKey;
    smtcSend({ type: 'meta', title: s.title, artist: s.artist, album: s.album, cover: s.cover });
  }
  const status = s.hasSong ? (s.playing ? 'playing' : 'paused') : 'stopped';
  if (force || status !== smtcStatusKey) {
    smtcStatusKey = status;
    smtcSend({ type: 'status', status });
  }
  const end = Math.max(0, Number(s.duration) || 0);
  const pos = Math.max(0, Number(s.currentTime) || 0);
  if (end > 0) smtcSend({ type: 'timeline', end, position: Math.min(pos, end) });
}

function stopSmtcHelper() {
  const proc = smtcProc;
  smtcProc = null;
  smtcReady = false;
  if (!proc) return;
  try {
    if (proc.stdin && proc.stdin.writable) proc.stdin.write(JSON.stringify({ type: 'quit' }) + '\n');
  } catch (e) {
    /* ignore */
  }
  try {
    if (proc.stdin) proc.stdin.end();
  } catch (e) {
    /* ignore */
  }
  setTimeout(() => {
    try {
      if (proc && !proc.killed) proc.kill();
    } catch (e) {
      /* ignore */
    }
  }, 400);
}

function startSmtcHelper() {
  if (smtcProc) return true;
  const exe = findSmtcHelper();
  if (!exe) {
    logger.warn('media', 'SMTC helper not found; media panel integration disabled');
    return false;
  }
  try {
    smtcBuffer = '';
    smtcReady = false;
    smtcMetaKey = '';
    smtcStatusKey = '';
    smtcProc = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    if (smtcProc.stdin) smtcProc.stdin.on('error', () => undefined);
    if (smtcProc.stdout) {
      smtcProc.stdout.setEncoding('utf8');
      smtcProc.stdout.on('data', (chunk) => {
        smtcBuffer += chunk;
        let idx;
        while ((idx = smtcBuffer.indexOf('\n')) >= 0) {
          const line = smtcBuffer.slice(0, idx).trim();
          smtcBuffer = smtcBuffer.slice(idx + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch (e) {
            continue;
          }
          if (msg.type === 'ready') {
            smtcReady = true;
            smtcRestarts = 0;
            logger.info('media', 'SMTC helper ready');
            syncSmtc(true);
          } else if (msg.type === 'button') {
            const b = String(msg.button || '');
            logger.info('media', 'SMTC button', { button: b });
            if (b === 'Play') dispatchMediaCommand('play');
            else if (b === 'Pause') dispatchMediaCommand('pause');
            else if (b === 'Next') dispatchMediaCommand('next');
            else if (b === 'Previous') dispatchMediaCommand('prev');
            else if (b === 'Stop') dispatchMediaCommand('pause');
            else if (b === 'FastForward') dispatchMediaCommand('seek-forward');
            else if (b === 'Rewind') dispatchMediaCommand('seek-backward');
            else if (b === 'TogglePlayPause') dispatchMediaCommand('toggle-play');
          } else if (msg.type === 'seek') {
            const p = Number(msg.position);
            if (Number.isFinite(p)) dispatchMediaCommand(`seek:${Math.max(0, p)}`);
          } else if (msg.type === 'error' || msg.type === 'warn') {
            logger.warn('media', 'SMTC helper message', msg);
          }
        }
      });
    }
    smtcProc.on('error', (err) => {
      logger.warn('media', 'SMTC helper spawn error', { error: err && err.message });
      smtcProc = null;
      smtcReady = false;
    });
    smtcProc.on('exit', (code) => {
      smtcProc = null;
      smtcReady = false;
      smtcMetaKey = '';
      smtcStatusKey = '';
      if (deps.getIsQuitting()) return;
      logger.warn('media', 'SMTC helper exited', { code });
      if (++smtcRestarts <= 3) {
        setTimeout(() => {
          if (!deps.getIsQuitting()) startSmtcHelper();
        }, 2000);
      }
    });
    logger.info('media', 'SMTC helper started', { exe });
    return true;
  } catch (e) {
    logger.warn('media', 'SMTC helper start failed', { error: e && e.message });
    smtcProc = null;
    smtcReady = false;
    return false;
  }
}

// ---------------- 全局媒体键 ----------------
function registerGlobalMediaKeys(enabled) {
  const wanted = Boolean(enabled);
  // Windows：系统媒体面板（SMTC）与硬件媒体键由 SMTC 助手接管（按钮回调经 media-key 发回渲染进程），
  // 不再用 globalShortcut 注册媒体键——那会在系统层把按键抢走，导致 Windows 11 媒体面板不出现本应用。
  if (process.platform === 'win32' && smtcProc) {
    logger.info('media', 'global media keys handled via Windows SMTC', { enabled: wanted });
    return wanted;
  }
  if (!wanted) {
    try {
      globalShortcut.unregister('MediaPlayPause');
      globalShortcut.unregister('MediaNextTrack');
      globalShortcut.unregister('MediaPreviousTrack');
    } catch (e) {
      /* ignore */
    }
    mediaKeysRegistered = false;
    return false;
  }
  if (mediaKeysRegistered) return true;
  const map = {
    MediaPlayPause: 'toggle-play',
    MediaNextTrack: 'next',
    MediaPreviousTrack: 'prev',
  };
  let ok = 0;
  for (const [key, command] of Object.entries(map)) {
    try {
      if (globalShortcut.register(key, () => {
        sendToMain('media-key', command);
      })) {
        ok += 1;
      }
    } catch (e) {
      /* ignore */
    }
  }
  mediaKeysRegistered = ok > 0;
  logger.info('media', 'global media keys', { enabled: mediaKeysRegistered, count: ok });
  return mediaKeysRegistered;
}

  // 渲染进程上报的播放状态：同步给 SMTC 助手
  function setState(state) {
    const st = state || {};
    smtcState = {
      hasSong: st.hasSong !== undefined ? Boolean(st.hasSong) : Boolean(st.title),
      playing: Boolean(st.playing),
      title: st.title ? String(st.title) : '',
      artist: st.artist ? String(st.artist) : '',
      album: st.album ? String(st.album) : '',
      cover: st.cover ? String(st.cover) : '',
      duration: Number(st.duration) || 0,
      currentTime: Number(st.currentTime) || 0,
    };
    syncSmtc();
  }

  ipcMain.handle('app:set-global-media-keys', (_event, enabled) => registerGlobalMediaKeys(enabled));

  return { start: startSmtcHelper, stop: stopSmtcHelper, setState, registerGlobalMediaKeys };
}

module.exports = { createSmtcController };
