const { app, BrowserWindow, ipcMain, shell, protocol, net, Menu, clipboard, screen, Tray, nativeImage, dialog, globalShortcut, powerMonitor, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { createBridge } = require('./kugou-bridge.cjs');
const { createCaptchaController } = require('./captcha-window.cjs');
const { Worker } = require('worker_threads');
const { spawn } = require('child_process');
const vocalEngine = require('./vocal-engine.cjs');
const logger = require('./logger.cjs');

// Third-party API modules occasionally reject inside nested promises; never let that crash the app.
process.on('unhandledRejection', (reason) => {
  const msg = reason && reason.message ? reason.message : reason;
  console.warn('[unhandledRejection]', msg);
  try {
    logger.error('main', 'unhandledRejection', { message: String(msg) });
  } catch (e) {
    /* ignore */
  }
});
process.on('uncaughtException', (err) => {
  try {
    logger.error('main', 'uncaughtException', { message: err && err.message, stack: err && err.stack ? String(err.stack).slice(0, 600) : '' });
  } catch (e) {
    /* ignore */
  }
  console.error('[uncaughtException]', err);
});

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const isShot = process.env.SONIFY_SHOT === '1';
let mainWindow = null;
let bridge = null;
function getWorkArea(win) {
  try {
    const display = screen.getDisplayMatching(win.getBounds());
    return display.workArea;
  } catch (e) {
    return { x: 0, y: 0, width: 1360, height: 860 };
  }
}

// ---------------- 主窗口位置 / 大小记忆（设置 → 桌面集成 → 记住窗口位置和大小） ----------------
// 状态保存在 <userData>/window-state.json：{ enabled, bounds:{x,y,width,height}, maximized }
let rememberWindowBounds = true;
let windowStateSaveTimer = null;

function windowStateFile() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState() {
  try {
    const raw = JSON.parse(fs.readFileSync(windowStateFile(), 'utf-8'));
    if (!raw || typeof raw !== 'object') throw new Error('bad window state');
    rememberWindowBounds = raw.enabled !== false;
    const b = raw.bounds;
    const valid =
      b &&
      [b.x, b.y, b.width, b.height].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
      b.width >= 600 &&
      b.height >= 400;
    return {
      enabled: rememberWindowBounds,
      bounds: valid
        ? { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
        : null,
      maximized: Boolean(raw.maximized),
    };
  } catch (e) {
    rememberWindowBounds = true;
    return { enabled: true, bounds: null, maximized: false };
  }
}

/** 保存的窗口至少要有一部分落在某块屏幕的工作区内；显示器被拔掉等情况回收到主屏居中 */
function fitBoundsToWorkArea(bounds) {
  try {
    const displays = screen.getAllDisplays();
    const visible = displays.some((d) => {
      const a = d.workArea;
      const ix = Math.min(bounds.x + bounds.width, a.x + a.width) - Math.max(bounds.x, a.x);
      const iy = Math.min(bounds.y + bounds.height, a.y + a.height) - Math.max(bounds.y, a.y);
      return ix >= 160 && iy >= 80;
    });
    if (visible) return bounds;
    const a = screen.getPrimaryDisplay().workArea;
    const width = Math.min(Math.max(bounds.width, 1080), a.width);
    const height = Math.min(Math.max(bounds.height, 720), a.height);
    return {
      width,
      height,
      x: a.x + Math.round((a.width - width) / 2),
      y: a.y + Math.round((a.height - height) / 2),
    };
  } catch (e) {
    return bounds;
  }
}

function writeWindowState(state) {
  try {
    const file = windowStateFile();
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, file);
  } catch (e) {
    try {
      fs.writeFileSync(windowStateFile(), JSON.stringify(state, null, 2));
    } catch (err) {
      /* ignore */
    }
  }
}

function saveMainWindowStateNow() {
  if (windowStateSaveTimer) {
    clearTimeout(windowStateSaveTimer);
    windowStateSaveTimer = null;
  }
  if (!rememberWindowBounds) return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const b = mainWindow.getNormalBounds();
    if (!b || b.width < 200 || b.height < 200) return;
    writeWindowState({
      enabled: true,
      bounds: { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) },
      maximized: mainWindow.isMaximized(),
    });
  } catch (e) {
    /* ignore */
  }
}

function scheduleMainWindowStateSave(delay = 350) {
  if (!rememberWindowBounds) return;
  if (windowStateSaveTimer) clearTimeout(windowStateSaveTimer);
  windowStateSaveTimer = setTimeout(saveMainWindowStateNow, delay);
}

// 固定用户数据目录：应用改名（SonifyWin → Motify）后仍沿用旧的登录状态、设置与本地收藏
try {
  // SONIFY_USERDATA 仅用于排查问题时指向一份复制的用户数据，避免与正在运行的正式实例抢占 localStorage 锁
  app.setPath('userData', process.env.SONIFY_USERDATA || path.join(app.getPath('appData'), 'sonify-win'));
} catch (e) {
  /* ignore */
}
// 与应用清单里的 appId 保持一致：Windows 媒体面板 / 任务栏 / 通知用它在系统里标识 Motify
try {
  app.setAppUserModelId('com.motif.player');
} catch (e) {
  /* ignore */
}

// 日志初始化（<userData>/logs/motif-YYYY-MM-DD.log）
try {
  logger.init(path.join(app.getPath('userData'), 'logs'));
  logger.info('app', 'starting', { version: app.getVersion(), electron: process.versions.electron, platform: process.platform });
} catch (e) {
  /* ignore */
}

let lyricWin = null;
let lyricState = null;
let miniWin = null;
let miniState = null;
let taskbarWin = null;
let taskbarState = null;
let taskbarTopTimer = null;
/** 全屏时任务栏被隐藏，状态栏歌词窗口也随之停靠隐藏；退出全屏后恢复显示 */
let taskbarSuspendedByFullscreen = false;
// 全屏状态由系统原生 enter-full-screen / leave-full-screen 事件同步
let fullscreenMode = false;
let mainAlwaysOnTop = false;
let tray = null;
let isQuitting = false;
let minimizeToTray = true;
let playbackState = { playing: false, title: '', artist: '' };
let mediaKeysRegistered = false;
let trayHintShown = false;

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kgmedia',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true },
  },
  {
    // 本地音乐：localmedia://audio/?path=... 播放磁盘音频，localmedia://image/?path=... 读取内嵌封面缓存
    scheme: 'localmedia',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true },
  },
]);

function getServerRoot() {
  return app.isPackaged ? path.join(process.resourcesPath, 'server') : path.join(__dirname, '..', 'server');
}

function createWindow() {
  const iconFile = path.join(__dirname, '../build/icon.png');
  // 记住窗口位置和大小：开启时按上次退出时的 bounds / 最大化状态恢复
  const savedWindow = loadWindowState();
  const restoreBounds = savedWindow.enabled && savedWindow.bounds ? fitBoundsToWorkArea(savedWindow.bounds) : null;
  const restoreMaximized = Boolean(savedWindow.enabled && savedWindow.maximized);
  mainWindow = new BrowserWindow({
    width: restoreBounds ? restoreBounds.width : 1360,
    height: restoreBounds ? restoreBounds.height : 860,
    ...(restoreBounds ? { x: restoreBounds.x, y: restoreBounds.y } : {}),
    minWidth: 1080,
    minHeight: 720,
    // 保持标准窗口样式（WS_CAPTION / WS_THICKFRAME，系统边框与可缩放），
    // 仅隐藏系统标题栏，由应用内顶栏绘制原本的圆形窗口按钮；
    // 最大化 / 最小化 / 还原 / 缩放过渡仍全部由 Windows（DWM）原生提供。
    frame: true,
    titleBarStyle: 'hidden',
    transparent: false,
    backgroundColor: '#09090b',
    resizable: true,
    minimizable: true,
    maximizable: true,
    title: 'Motify',
    icon: fs.existsSync(iconFile) ? iconFile : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (restoreMaximized) {
      try {
        mainWindow.maximize();
      } catch (e) {
        /* ignore */
      }
    }
    mainWindow.show();
    if (isShot) runShot();
  });

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    logger.error('main', 'renderer process gone', { reason: details && details.reason, exitCode: details && details.exitCode });
  });
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    logger.error('main', 'page load failed', { code, desc, url: String(url || '').slice(0, 160) });
  });

  if (process.env.SONIFY_DEBUG === '1') {
    mainWindow.webContents.on('console-message', (_e, level, message, line, sourceId) => {
      if (level >= 2) console.log('[renderer]', message, sourceId + ':' + line);
    });
  }

  // 最大化 / 还原状态同步（供顶栏第二个按钮切换图标）
  const sendMaximized = (value) => {
    try {
      mainWindow?.webContents.send('window:maximized-changed', Boolean(value));
    } catch (e) {
      /* ignore */
    }
  };
  mainWindow.on('maximize', () => {
    sendMaximized(true);
    scheduleMainWindowStateSave(80);
  });
  mainWindow.on('unmaximize', () => {
    sendMaximized(false);
    scheduleMainWindowStateSave(80);
  });
  // 拖动 / 缩放结束后记录窗口位置与大小（防抖写盘）
  mainWindow.on('resize', () => scheduleMainWindowStateSave());
  mainWindow.on('move', () => scheduleMainWindowStateSave());
  // 点击任务栏时 Windows 会把任务栏提到置顶带最前，把状态栏歌词小窗重新抬回任务栏上方
  mainWindow.on('blur', () => raiseTaskbarWindow());
  mainWindow.on('enter-full-screen', () => {
    // 原生全屏事件（包含 F11 / toggleFullscreen 与系统快捷键触发）同步全屏状态
    if (!fullscreenMode) {
      fullscreenMode = true;
      suspendTaskbarForFullscreen();
      try {
        mainWindow?.webContents.send('window:fullscreen-changed', true);
      } catch (e) {
        /* ignore */
      }
    }
  });
  mainWindow.on('leave-full-screen', () => {
    if (fullscreenMode) {
      fullscreenMode = false;
      try {
        mainWindow?.setAlwaysOnTop(Boolean(mainAlwaysOnTop));
      } catch (e) {
        /* ignore */
      }
      resumeTaskbarFromFullscreen();
      try {
        mainWindow?.webContents.send('window:fullscreen-changed', false);
      } catch (e) {
        /* ignore */
      }
    }
  });
  mainWindow.on('close', (e) => {
    // 退出前立刻落盘当前窗口位置与大小（最小化到托盘隐藏时同样保存）
    saveMainWindowStateNow();
    // 关闭主窗口时最小化到托盘（托盘不可用时正常退出，避免应用无法关闭）
    if (isQuitting || isShot || !minimizeToTray || !tray) return;
    e.preventDefault();
    mainWindow.hide();
    if (!trayHintShown) {
      trayHintShown = true;
      try {
        const iconFile = path.join(__dirname, '../build/icon.png');
        tray.displayBalloon({
          icon: fs.existsSync(iconFile) ? nativeImage.createFromPath(iconFile) : undefined,
          iconType: 'info',
          title: 'Motify 仍在后台运行',
          content: '主窗口已最小化到系统托盘，右键托盘图标可以退出。',
        });
      } catch (err) {
        /* ignore */
      }
      logger.info('tray', 'main window hidden to tray');
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    fullscreenMode = false;
    taskbarSuspendedByFullscreen = false;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
      query: isShot ? { shot: '1', autoplay: '1' } : {},
    });
  }
}

async function runShot() {
  const outFile = process.env.SONIFY_SHOT_FILE;
  const rawSteps = process.env.SONIFY_SHOT_STEPS || 'home';
  // 单步 js: 脚本里常含逗号，只有不带 @@ / ||| 分隔符且不是 js: 开头时才按逗号拆分
  const steps = (rawSteps.includes('@@') ? rawSteps.split('@@') : rawSteps.includes('|||') ? rawSteps.split('|||') : rawSteps.trim().startsWith('js:') ? [rawSteps] : rawSteps.split(','))
    .map((s) => s.trim())
    .filter(Boolean);
  if (!outFile || !mainWindow) return;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 60; i++) {
      const ready = await mainWindow.webContents.executeJavaScript('Boolean(window.__sonify && window.__sonify.ready)').catch(() => false);
      if (ready) break;
      await wait(300);
    }
    await wait(2200);
    const send = (e) => mainWindow.webContents.sendInputEvent(e);
    let snapIndex = 0;
    for (const step of steps) {
      if (step.startsWith('js:')) {
        const result = await mainWindow.webContents.executeJavaScript(step.slice(3)).catch((e) => String(e));
        console.log('[js]', JSON.stringify(result));
        await wait(700);
        continue;
      }
      if (step.startsWith('click:')) {
        const [x, y] = step.slice(6).split(',').map(Number);
        send({ type: 'mouseMove', x, y });
        await wait(120);
        send({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
        await wait(60);
        send({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
        await wait(700);
        continue;
      }
      if (step.startsWith('wheel:')) {
        const [x, y, deltaY] = step.slice(6).split(',').map(Number);
        send({ type: 'mouseMove', x, y });
        await wait(100);
        for (let i = 0; i < (deltaY < 0 ? 1 : 1); i++) {
          send({ type: 'mouseWheel', x, y, deltaX: 0, deltaY, canScroll: false });
          await wait(90);
        }
        await wait(300);
        continue;
      }
      if (step.startsWith('move:')) {
        const [x, y] = step.slice(5).split(',').map(Number);
        send({ type: 'mouseMove', x, y });
        await wait(450);
        continue;
      }
      if (step.startsWith('drag:')) {
        const [x1, y1, x2, y2] = step.slice(5).split(',').map(Number);
        send({ type: 'mouseMove', x: x1, y: y1 });
        await wait(100);
        send({ type: 'mouseDown', x: x1, y: y1, button: 'left', clickCount: 1 });
        await wait(80);
        for (let i = 1; i <= 12; i++) {
          const x = Math.round(x1 + ((x2 - x1) * i) / 12);
          const y = Math.round(y1 + ((y2 - y1) * i) / 12);
          send({ type: 'mouseMove', x, y, button: 'left', modifiers: ['leftButtonDown'] });
          await wait(25);
        }
        send({ type: 'mouseUp', x: x2, y: y2, button: 'left', clickCount: 1 });
        await wait(400);
        continue;
      }
      if (step.startsWith('snaprect:')) {
        // snaprect:x,y,w,h —— 以 1:1 像素裁剪局部，便于检查色带等细节
        const [x, y, width, height] = step.slice(9).split(',').map(Number);
        const img = await mainWindow.webContents.capturePage({ x, y, width, height });
        const file = outFile.replace(/\.png$/i, `-rect${++snapIndex}.png`);
        fs.writeFileSync(file, img.toPNG());
        console.log('[shot] saved', file, img.getSize());
        continue;
      }
      if (step === 'snap') {
        const img = await mainWindow.webContents.capturePage();
        const file = outFile.replace(/\.png$/i, `-snap${++snapIndex}.png`);
        fs.writeFileSync(file, img.toPNG());
        console.log('[shot] saved', file);
        continue;
      }
      if (step === 'snapwin') {
        if (lyricWin && !lyricWin.isDestroyed()) {
          const img = await lyricWin.webContents.capturePage();
          const file = outFile.replace(/\.png$/i, `-lyric${++snapIndex}.png`);
          fs.writeFileSync(file, img.toPNG());
          console.log('[shot] saved', file);
        }
        continue;
      }
      if (step === 'snapmini') {
        if (miniWin && !miniWin.isDestroyed()) {
          const img = await miniWin.webContents.capturePage();
          const file = outFile.replace(/\.png$/i, `-mini${++snapIndex}.png`);
          fs.writeFileSync(file, img.toPNG());
          console.log('[shot] saved', file);
        } else {
          console.log('[shot] mini window not open');
        }
        continue;
      }
      if (step === 'snapbar') {
        if (taskbarWin && !taskbarWin.isDestroyed()) {
          const img = await taskbarWin.webContents.capturePage();
          const file = outFile.replace(/\.png$/i, `-bar${++snapIndex}.png`);
          fs.writeFileSync(file, img.toPNG());
          console.log('[shot] saved', file, img.getSize());
        } else {
          console.log('[shot] taskbar window not open');
        }
        continue;
      }
      if (step === 'desksnap') {
        // 截取整个桌面（含任务栏与其他窗口），用于验证全屏是否盖住任务栏、置顶小窗是否浮在任务栏之上
        try {
          const disp = screen.getPrimaryDisplay();
          const sf = disp.scaleFactor || 1;
          const sources = await desktopCapturer.getSources({
            types: ['screen'],
            // 半尺寸物理像素：保留足够细节用于核对任务栏/小窗位置，同时避免截图过大无法预览
            thumbnailSize: { width: Math.round(disp.size.width * sf * 0.5), height: Math.round(disp.size.height * sf * 0.5) },
          });
          const src = sources[0];
          if (src) {
            const file = outFile.replace(/\.png$/i, `-desk${++snapIndex}.png`);
            fs.writeFileSync(file, src.thumbnail.toPNG());
            console.log('[shot] saved', file, src.thumbnail.getSize());
          }
        } catch (e) {
          console.log('[shot] desksnap failed', e && e.message ? e.message : String(e));
        }
        await wait(300);
        continue;
      }
      if (step.startsWith('barjs:')) {
        if (taskbarWin && !taskbarWin.isDestroyed()) {
          const result = await taskbarWin.webContents.executeJavaScript(step.slice(6)).catch((e) => String(e));
          console.log('[barjs]', JSON.stringify(result));
        } else {
          console.log('[barjs] taskbar window not open');
        }
        await wait(400);
        continue;
      }
      if (step.startsWith('barclick:')) {
        if (taskbarWin && !taskbarWin.isDestroyed()) {
          const [x, y] = step.slice(9).split(',').map(Number);
          const wc = taskbarWin.webContents;
          wc.sendInputEvent({ type: 'mouseMove', x, y });
          await wait(100);
          wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
          await wait(60);
          wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
        }
        await wait(450);
        continue;
      }
      await mainWindow.webContents.executeJavaScript(`window.__sonify && window.__sonify.debug(${JSON.stringify(step)})`).catch(() => null);
      await wait(2600);
      const img = await mainWindow.webContents.capturePage();
      const file = steps.length > 1 ? outFile.replace(/\.png$/i, `-${step}.png`) : outFile;
      fs.writeFileSync(file, img.toPNG());
      console.log('[shot] saved', file);
    }
  } catch (e) {
    console.error('[shot] failed', e);
  }
  if (process.env.SONIFY_SHOT_EXIT === '1') app.quit();
}

// ---------- AI vocal / accompaniment separation (MDX-Net ONNX, CPU) ----------
const VOCAL_CACHE_LIMIT = 8;
const VOCAL_CACHE_MAX_BYTES = 300 * 1024 * 1024;
let vocalWorker = null;
let vocalJobSeq = 0;
let vocalCurrentJob = null;
let vocalBusy = false;
const vocalQueue = [];
let vocalModelPromise = null;
let vocalWarmupSeq = 0;
let vocalWarmupState = 'idle'; // idle | loading | ready | error
let vocalWarmupPromise = null;
let vocalEngineReady = false;
const vocalWarmupWaiters = new Map();

function vocalModelPath() {
  return vocalEngine.modelFilePath(app.getPath('userData'));
}
function vocalCacheDir() {
  return path.join(app.getPath('userData'), 'vocal-cache');
}
function vocalCachePath(cacheKey) {
  // v2：修复 iSTFT 负频镜像后的人声满幅结果；加上版本前缀让旧半幅缓存自动失效（重新分离，旧文件由 LRU 清理）
  const hash = crypto.createHash('sha1').update(`v2|${String(cacheKey)}`).digest('hex');
  return path.join(vocalCacheDir(), `${hash}.i16`);
}
function hashFileSha256(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (d) => hash.update(d));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}
function writeVocalCache(cacheKey, pcmBuffer) {
  try {
    fs.mkdirSync(vocalCacheDir(), { recursive: true });
    fs.writeFileSync(vocalCachePath(cacheKey), pcmBuffer);
    const dir = vocalCacheDir();
    const entries = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.i16'))
      .map((name) => {
        try {
          const full = path.join(dir, name);
          const st = fs.statSync(full);
          return { file: full, mtime: st.mtimeMs, size: st.size, name };
        } catch (e) {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
    let total = 0;
    const newest = path.basename(vocalCachePath(cacheKey));
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      total += entry.size;
      const tooMany = i >= VOCAL_CACHE_LIMIT;
      const tooBig = total > VOCAL_CACHE_MAX_BYTES && entry.name !== newest;
      if (tooMany || tooBig) {
        try {
          fs.unlinkSync(entry.file);
        } catch (e) {
          /* ignore */
        }
      }
    }
  } catch (e) {
    /* cache write failure is non-fatal */
  }
}

function ensureVocalModel(job) {
  const dest = vocalModelPath();
  if (vocalEngine.modelReady(dest)) return Promise.resolve(dest);
  if (vocalModelPromise) return vocalModelPromise;
  vocalModelPromise = (async () => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    let lastError = '';
    for (const mirror of vocalEngine.MODEL.mirrors) {
      if (job && job.cancelled) break;
      const part = `${dest}.part`;
      try {
        try {
          fs.unlinkSync(part);
        } catch (e) {
          /* ignore */
        }
        const res = await net.fetch(mirror, {
          method: 'GET',
          redirect: 'follow',
          headers: { 'User-Agent': 'Motify/0.8 (Windows)' },
        });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const total = Number(res.headers.get('content-length')) || vocalEngine.MODEL.bytes;
        const out = fs.createWriteStream(part);
        const reader = res.body.getReader();
        let received = 0;
        let lastSent = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          out.write(Buffer.from(value));
          received += value.length;
          const now = Date.now();
          if (vocalCurrentJob && !vocalCurrentJob.cancelled && now - lastSent > 220) {
            lastSent = now;
            try {
              if (!vocalCurrentJob.sender.isDestroyed()) {
                vocalCurrentJob.sender.send('vocal:progress', {
                  cacheKey: vocalCurrentJob.cacheKey,
                  stage: 'model',
                  progress: Math.min(0.99, received / total),
                });
              }
            } catch (e) {
              /* ignore */
            }
          }
        }
        await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
        const size = fs.statSync(part).size;
        if (size !== vocalEngine.MODEL.bytes) throw new Error(`模型文件大小不符 (${size})`);
        const digest = await hashFileSha256(part);
        if (digest !== vocalEngine.MODEL.sha256) throw new Error('模型文件校验失败');
        fs.renameSync(part, dest);
        if (vocalCurrentJob && !vocalCurrentJob.cancelled) {
          try {
            if (!vocalCurrentJob.sender.isDestroyed()) {
              vocalCurrentJob.sender.send('vocal:progress', { cacheKey: vocalCurrentJob.cacheKey, stage: 'model', progress: 1 });
            }
          } catch (e) {
            /* ignore */
          }
        }
        return dest;
      } catch (e) {
        lastError = e && e.message ? e.message : String(e);
        try {
          fs.unlinkSync(part);
        } catch (_) {
          /* ignore */
        }
      }
    }
    throw new Error(`人声分离模型下载失败：${lastError || '网络不可用'}`);
  })().finally(() => {
    vocalModelPromise = null;
  });
  return vocalModelPromise;
}

function settleVocalJob(job, result) {
  if (!job || job.settled) return;
  job.settled = true;
  try {
    job.resolve(result);
  } catch (e) {
    /* ignore */
  }
  if (vocalCurrentJob === job) {
    vocalCurrentJob = null;
    vocalBusy = false;
    setImmediate(pumpVocalQueue);
  }
}

/**
 * 应用启动时后台预加载 AI 分离模型（ONNX 会话）到常驻 worker 内存。
 * 之后整个进程生命周期内人声分离都复用这个会话，不再重复加载模型。
 */
function warmupVocalEngine() {
  if (vocalWarmupPromise) return vocalWarmupPromise;
  const modelPath = vocalModelPath();
  if (!vocalEngine.modelReady(modelPath)) {
    logger.info('vocal', 'startup warmup skipped: model not downloaded yet');
    return Promise.resolve(false);
  }
  vocalWarmupState = 'loading';
  const requestId = `warmup-${++vocalWarmupSeq}`;
  const t0 = Date.now();
  logger.info('vocal', 'startup warmup begin', { modelPath });
  let worker;
  try {
    worker = ensureVocalWorker();
  } catch (e) {
    vocalWarmupState = 'error';
    logger.warn('vocal', 'startup warmup failed to spawn worker', { error: e && e.message ? e.message : String(e) });
    return Promise.resolve(false);
  }
  vocalWarmupPromise = new Promise((resolve) => {
    vocalWarmupWaiters.set(requestId, (msg) => {
      vocalWarmupWaiters.delete(requestId);
      vocalEngineReady = Boolean(msg && msg.ok);
      vocalWarmupState = vocalEngineReady ? 'ready' : 'error';
      if (vocalEngineReady) {
        logger.info('vocal', 'startup warmup done', { ms: Date.now() - t0, workerMs: msg && msg.ms, provider: msg && msg.provider });
      } else {
        logger.warn('vocal', 'startup warmup error', { ms: Date.now() - t0, error: msg && msg.message });
      }
      vocalWarmupPromise = null;
      resolve(vocalEngineReady);
    });
    try {
      worker.postMessage({ type: 'warmup', requestId, modelPath });
    } catch (e) {
      vocalWarmupWaiters.delete(requestId);
      vocalWarmupState = 'error';
      vocalWarmupPromise = null;
      logger.warn('vocal', 'startup warmup post failed', { error: e && e.message ? e.message : String(e) });
      resolve(false);
    }
  });
  return vocalWarmupPromise;
}

function ensureVocalWorker() {
  if (vocalWorker) return vocalWorker;
  const worker = new Worker(path.join(__dirname, 'vocal-worker.cjs'));
  vocalWorker = worker;
  worker.on('message', (msg) => {
    if (msg && msg.type === 'warmup-done') {
      const waiter = vocalWarmupWaiters.get(msg.requestId);
      if (waiter) waiter(msg);
      return;
    }
    const job = vocalCurrentJob;
    if (!job || !msg || msg.jobId !== job.jobId) return;
    if (msg.type === 'progress') {
      try {
        if (!job.cancelled && !job.sender.isDestroyed()) {
          job.sender.send('vocal:progress', { cacheKey: job.cacheKey, stage: 'separate', progress: msg.progress });
        }
      } catch (e) {
        /* ignore */
      }
      return;
    }
    if (msg.type === 'result') {
      vocalEngineReady = true;
      if (vocalWarmupState === 'idle' || vocalWarmupState === 'error') vocalWarmupState = 'ready';
      const buf = Buffer.from(msg.vocals);
      writeVocalCache(job.cacheKey, buf);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      settleVocalJob(job, { cancelled: false, samples: msg.samples, vocals: ab });
    } else if (msg.type === 'cancelled') {
      settleVocalJob(job, { cancelled: true });
    } else if (msg.type === 'error') {
      settleVocalJob(job, { cancelled: false, error: msg.message || '人声分离失败' });
    }
  });
  worker.on('error', (e) => {
    if (vocalWorker === worker) {
      vocalWorker = null;
      vocalEngineReady = false;
      vocalWarmupState = 'idle';
    }
    if (vocalCurrentJob) settleVocalJob(vocalCurrentJob, { cancelled: false, error: e && e.message ? e.message : String(e) });
  });
  worker.on('exit', () => {
    if (vocalWorker === worker) {
      vocalWorker = null;
      vocalEngineReady = false;
      vocalWarmupState = 'idle';
    }
    if (vocalCurrentJob) settleVocalJob(vocalCurrentJob, { cancelled: false, error: '人声分离线程已退出' });
  });
  return worker;
}

async function executeVocalJob(job) {
  try {
    if (job.cancelled) return settleVocalJob(job, { cancelled: true });
    const modelPath = await ensureVocalModel(job);
    if (job.cancelled || job.settled) return settleVocalJob(job, { cancelled: true });
    const worker = ensureVocalWorker();
    job.workerStarted = true;
    const payload = job.payload;
    worker.postMessage(
      {
        type: 'run',
        jobId: job.jobId,
        cacheKey: job.cacheKey,
        modelPath,
        left: payload.left,
        right: payload.right,
        sampleRate: payload.sampleRate || 44100,
      },
      [payload.left, payload.right]
    );
  } catch (e) {
    settleVocalJob(job, { cancelled: false, error: e && e.message ? e.message : String(e) });
  }
}

function pumpVocalQueue() {
  if (vocalBusy) return;
  const job = vocalQueue.shift();
  if (!job) return;
  vocalBusy = true;
  vocalCurrentJob = job;
  executeVocalJob(job);
}

ipcMain.handle('vocal:separate', (event, payload) => {
  return new Promise((resolve) => {
    const job = {
      jobId: ++vocalJobSeq,
      cacheKey: String(payload.cacheKey || ''),
      sender: event.sender,
      payload,
      resolve,
      cancelled: false,
      settled: false,
      workerStarted: false,
    };
    vocalQueue.push(job);
    pumpVocalQueue();
  });
});

ipcMain.on('vocal:cancel', (_event, payload) => {
  const cacheKey = String((payload && payload.cacheKey) || '');
  if (!cacheKey) return;
  for (let i = vocalQueue.length - 1; i >= 0; i--) {
    if (vocalQueue[i].cacheKey === cacheKey) {
      const [job] = vocalQueue.splice(i, 1);
      settleVocalJob(job, { cancelled: true });
    }
  }
  const job = vocalCurrentJob;
  if (job && job.cacheKey === cacheKey) {
    job.cancelled = true;
    if (job.workerStarted && vocalWorker) {
      try {
        vocalWorker.postMessage({ type: 'cancel', jobId: job.jobId });
      } catch (e) {
        settleVocalJob(job, { cancelled: true });
      }
    } else {
      settleVocalJob(job, { cancelled: true });
    }
  }
});

ipcMain.handle('vocal:cache-get', async (_event, payload) => {
  const cacheKey = String((payload && payload.cacheKey) || '');
  const samples = Number((payload && payload.samples) || 0);
  if (!cacheKey || !(samples > 0)) return null;
  try {
    const file = vocalCachePath(cacheKey);
    const st = fs.statSync(file);
    if (st.size !== samples * 4) return null;
    const buf = fs.readFileSync(file);
    return { samples, vocals: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  } catch (e) {
    return null;
  }
});

ipcMain.handle('vocal:status', async () => {
  return {
    modelReady: vocalEngine.modelReady(vocalModelPath()),
    engineReady: vocalEngineReady,
    warmup: vocalWarmupState,
  };
});

// 应用内窗口按钮只调用系统窗口能力，不拦截系统动画也不做任何自绘过渡
ipcMain.on('window:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});
ipcMain.handle('window:toggle-maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const next = !mainWindow.isMaximized();
  if (next) mainWindow.maximize();
  else mainWindow.unmaximize();
  return next;
});
ipcMain.on('window:close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

ipcMain.handle('window:is-fullscreen', () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()));
ipcMain.handle('window:is-maximized', () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized()));
ipcMain.handle('window:toggle-fullscreen', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});

ipcMain.handle('kg:invoke', async (_event, payload) => {
  const { route, params, cookie } = payload || {};
  if (!route) return { status: 400, body: { status: 0, msg: 'Missing route' }, cookies: {} };
  if (!bridge) {
    bridge = createBridge({ serverRoot: getServerRoot(), userDataDir: app.getPath('userData') });
  }
  try {
    const started = Date.now();
    const res = await bridge.invoke(route, params || {}, cookie || {});
    const elapsed = Date.now() - started;
    if (process.env.SONIFY_DEBUG === '1') {
      console.log(`[kg] ${route} -> ${res.status} (${elapsed}ms)`);
    }
    const bizErr = res.body && Number(res.body.error_code ?? res.body.err_code ?? 0);
    if (res.status !== 200 || bizErr) {
      logger.warn('kugou', 'api failed', {
        route,
        status: res.status,
        errorCode: bizErr || undefined,
        msg: res.body && (res.body.msg || res.body.message || res.body.error) ? String(res.body.msg || res.body.message || res.body.error).slice(0, 160) : undefined,
        ms: elapsed,
      });
    } else if (elapsed > 8000) {
      logger.info('kugou', 'slow api', { route, ms: elapsed });
    }
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error('kugou', 'invoke exception', { route, error: msg });
    return { status: 500, body: { status: 0, msg }, cookies: {} };
  }
});

ipcMain.handle('kg:device', async () => {
  if (!bridge) bridge = createBridge({ serverRoot: getServerRoot(), userDataDir: app.getPath('userData') });
  await bridge.ensureReady();
  return bridge.getDevice();
});

createCaptchaController({
  ipcMain,
  BrowserWindow,
  shell,
  getParentWindow: () => mainWindow,
  debug: process.env.SONIFY_DEBUG === '1',
});

ipcMain.handle('shell:open-external', (_event, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
});

ipcMain.handle('clipboard:write', (_event, text) => {
  try {
    clipboard.writeText(typeof text === 'string' ? text : String(text ?? ''));
    return true;
  } catch (e) {
    return false;
  }
});

ipcMain.handle('clipboard:read', () => {
  try {
    return clipboard.readText() || '';
  } catch (e) {
    return '';
  }
});

ipcMain.handle('clipboard:write-image', (_event, dataUrl) => {
  try {
    const url = typeof dataUrl === 'string' ? dataUrl : '';
    if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(url)) return { ok: false, error: '无效的图片数据' };
    const img = nativeImage.createFromDataURL(url);
    if (img.isEmpty()) return { ok: false, error: '图片解码失败' };
    clipboard.writeImage(img);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : '复制图片失败' };
  }
});

ipcMain.handle('window:set-ui-scale', (_event, scale) => {
  const z = Math.min(1.25, Math.max(0.8, Number(scale) || 1));
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setZoomFactor(z);
  } catch (e) {
    /* ignore */
  }
  return z;
});

// ---------------- 日志 IPC ----------------
ipcMain.on('log:write', (_event, entry) => {
  try {
    const payload = entry || {};
    const level = ['debug', 'info', 'warn', 'error'].includes(payload.level) ? payload.level : 'info';
    logger[level](payload.scope || 'renderer', payload.message || '', payload.data);
  } catch (e) {
    /* ignore */
  }
});
ipcMain.handle('log:info', () => ({ dir: logger.getDir(), file: logger.getFile() }));
ipcMain.handle('log:open-dir', async () => {
  const dir = logger.getDir();
  if (!dir) return false;
  await shell.openPath(dir);
  return true;
});
ipcMain.handle('log:read', (_event, limit) => logger.readRecent(limit));

// ---------------- 桌面歌词窗口 ----------------
let lyricConfig = null;
let lyricBoundsTimer = null;

function lyricHeightFor(mode) {
  return mode === 'single' ? 118 : 196;
}

function getLyricConfig() {
  if (lyricConfig) return lyricConfig;
  const def = { mode: 'double', locked: false, mouseThrough: false, bounds: null };
  try {
    const file = path.join(app.getPath('userData'), 'desktop-lyrics.json');
    if (fs.existsSync(file)) {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (saved && typeof saved === 'object') {
        if (saved.mode === 'single' || saved.mode === 'double') def.mode = saved.mode;
        def.locked = Boolean(saved.locked);
        def.mouseThrough = Boolean(saved.mouseThrough);
        if (saved.bounds && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(Number(saved.bounds[k])))) {
          def.bounds = {
            x: Math.round(saved.bounds.x),
            y: Math.round(saved.bounds.y),
            width: Math.round(saved.bounds.width),
            height: Math.round(saved.bounds.height),
          };
        }
      }
    }
  } catch (e) {
    /* ignore corrupted config */
  }
  lyricConfig = def;
  return lyricConfig;
}

function saveLyricConfig() {
  try {
    fs.writeFileSync(path.join(app.getPath('userData'), 'desktop-lyrics.json'), JSON.stringify(getLyricConfig(), null, 2));
  } catch (e) {
    /* ignore */
  }
}

/**
 * 计算桌面歌词窗口位置：优先使用上次记住的位置（屏幕全局坐标，天然支持多显示器），
 * 只有与某块屏幕工作区有足够重叠时才恢复，否则回退到主屏底部居中；高度随单行 / 双行模式变化。
 */
function computeLyricBounds(saved) {
  const cfg = getLyricConfig();
  const height = lyricHeightFor(cfg.mode);
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  if (saved && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(Number(saved[k])))) {
    let width = Math.min(1600, Math.max(560, Math.round(Number(saved.width))));
    const x = Math.round(Number(saved.x));
    const y = Math.round(Number(saved.y));
    let best = null;
    let bestArea = 0;
    for (const d of displays) {
      const wa = d.workArea;
      const ix = Math.max(0, Math.min(x + width, wa.x + wa.width) - Math.max(x, wa.x));
      const iy = Math.max(0, Math.min(y + height, wa.y + wa.height) - Math.max(y, wa.y));
      const area = ix * iy;
      if (area > bestArea) {
        bestArea = area;
        best = wa;
      }
    }
    if (best && bestArea >= 80 * 40) {
      width = Math.min(width, best.width);
      return {
        x: Math.min(Math.max(x, best.x), best.x + best.width - width),
        y: Math.min(Math.max(y, best.y), best.y + best.height - height),
        width,
        height,
      };
    }
  }
  const wa = primary.workArea;
  const width = Math.min(1040, Math.max(720, Math.round(wa.width * 0.62)));
  return {
    x: Math.round(wa.x + (wa.width - width) / 2),
    y: Math.round(wa.y + wa.height - height - 56),
    width,
    height,
  };
}

function saveLyricBoundsNow() {
  if (!lyricWin || lyricWin.isDestroyed()) return;
  try {
    const b = lyricWin.getBounds();
    const cfg = getLyricConfig();
    cfg.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
    saveLyricConfig();
  } catch (e) {
    /* ignore */
  }
}

function notifyLyricConfig() {
  const cfg = getLyricConfig();
  try {
    if (lyricWin && !lyricWin.isDestroyed()) lyricWin.webContents.send('lyrics:config', cfg);
  } catch (e) {
    /* ignore */
  }
  try {
    mainWindow?.webContents.send('lyrics:config', cfg);
  } catch (e) {
    /* ignore */
  }
  updateTrayMenu();
}

function applyLyricConfig(patch) {
  const cfg = getLyricConfig();
  const p = patch && typeof patch === 'object' ? patch : {};
  const prevMode = cfg.mode;
  if (p.mode === 'single' || p.mode === 'double') cfg.mode = p.mode;
  if (typeof p.locked === 'boolean') cfg.locked = p.locked;
  if (typeof p.mouseThrough === 'boolean') cfg.mouseThrough = p.mouseThrough;
  if (lyricWin && !lyricWin.isDestroyed()) {
    if (cfg.mode !== prevMode) {
      const b = lyricWin.getBounds();
      const next = computeLyricBounds({ x: b.x, y: b.y, width: b.width, height: b.height });
      try {
        lyricWin.setBounds(next);
      } catch (e) {
        /* ignore */
      }
      cfg.bounds = { ...next };
    }
    try {
      lyricWin.setMovable(!cfg.locked);
    } catch (e) {
      /* ignore */
    }
    try {
      lyricWin.setIgnoreMouseEvents(cfg.mouseThrough, { forward: true });
    } catch (e) {
      /* ignore */
    }
  }
  saveLyricConfig();
  notifyLyricConfig();
  return cfg;
}

function createLyricsWindow() {
  if (lyricWin && !lyricWin.isDestroyed()) {
    lyricWin.show();
    return lyricWin;
  }
  const cfg = getLyricConfig();
  const bounds = computeLyricBounds(cfg.bounds);
  const iconFile = path.join(__dirname, '../build/icon.png');
  lyricWin = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    roundedCorners: false,
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: 'Motify 桌面歌词',
    icon: fs.existsSync(iconFile) ? iconFile : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });
  try {
    lyricWin.setAlwaysOnTop(true, 'floating');
  } catch (e) {
    /* ignore */
  }
  try {
    lyricWin.setMovable(!cfg.locked);
  } catch (e) {
    /* ignore */
  }
  try {
    if (cfg.mouseThrough) lyricWin.setIgnoreMouseEvents(true, { forward: true });
  } catch (e) {
    /* ignore */
  }
  lyricWin.once('ready-to-show', () => {
    if (!lyricWin) return;
    lyricWin.show();
    if (lyricState) lyricWin.webContents.send('lyrics:state', lyricState);
    try {
      lyricWin.webContents.send('lyrics:config', getLyricConfig());
    } catch (e) {
      /* ignore */
    }
  });
  // 拖动 / 跨显示器移动后记住位置（防抖 250ms）
  lyricWin.on('move', () => {
    if (lyricBoundsTimer) clearTimeout(lyricBoundsTimer);
    lyricBoundsTimer = setTimeout(() => {
      lyricBoundsTimer = null;
      saveLyricBoundsNow();
    }, 250);
  });
  lyricWin.on('closed', () => {
    if (lyricBoundsTimer) {
      clearTimeout(lyricBoundsTimer);
      lyricBoundsTimer = null;
    }
    saveLyricBoundsNow();
    lyricWin = null;
    logger.info('lyrics', 'desktop lyrics window closed');
    updateTrayMenu();
    try {
      mainWindow?.webContents.send('lyrics:window-closed');
    } catch (e) {
      /* ignore */
    }
  });
  if (isDev) {
    lyricWin.loadURL(`${process.env.VITE_DEV_SERVER_URL}?win=lyrics`);
  } else {
    lyricWin.loadFile(path.join(__dirname, '../dist/index.html'), { query: { win: 'lyrics' } });
  }
  logger.info('lyrics', 'desktop lyrics window opened');
  return lyricWin;
}

ipcMain.handle('lyrics-win:toggle', () => {
  if (lyricWin && !lyricWin.isDestroyed()) {
    lyricWin.close();
    updateTrayMenu();
    return false;
  }
  createLyricsWindow();
  updateTrayMenu();
  return true;
});
ipcMain.handle('lyrics-win:get-state', () => ({
  open: Boolean(lyricWin && !lyricWin.isDestroyed()),
  state: lyricState,
}));
ipcMain.handle('lyrics-win:get-config', () => getLyricConfig());
ipcMain.handle('lyrics-win:set-config', (_event, patch) => applyLyricConfig(patch));
ipcMain.on('lyrics-win:state', (_event, state) => {
  lyricState = state || null;
  if (lyricWin && !lyricWin.isDestroyed()) {
    try {
      lyricWin.webContents.send('lyrics:state', lyricState);
    } catch (e) {
      /* ignore */
    }
  }
});
ipcMain.on('lyrics-win:close', () => {
  if (lyricWin && !lyricWin.isDestroyed()) lyricWin.close();
});
ipcMain.on('lyrics-win:command', (_event, command) => {
  if (command === 'open-settings') showMainWindow();
  try {
    mainWindow?.webContents.send('lyrics:command', command);
  } catch (e) {
    /* ignore */
  }
});
ipcMain.handle('lyrics-win:set-ignore-mouse', (_event, ignore) => {
  if (lyricWin && !lyricWin.isDestroyed()) {
    try {
      lyricWin.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
    } catch (e) {
      /* ignore */
    }
  }
  return true;
});

// ---------------- 迷你播放器窗口 ----------------
function createMiniWindow() {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.show();
    return miniWin;
  }
  const wa = mainWindow && !mainWindow.isDestroyed() ? getWorkArea(mainWindow) : screen.getPrimaryDisplay().workArea;
  const width = 360;
  const height = 108;
  const iconFile = path.join(__dirname, '../build/icon.png');
  miniWin = new BrowserWindow({
    width,
    height,
    x: Math.round(wa.x + wa.width - width - 24),
    y: Math.round(wa.y + wa.height - height - 24),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    roundedCorners: false,
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: 'Motify 迷你播放器',
    icon: fs.existsSync(iconFile) ? iconFile : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });
  try {
    miniWin.setAlwaysOnTop(true, 'floating');
  } catch (e) {
    /* ignore */
  }
  miniWin.once('ready-to-show', () => {
    if (!miniWin) return;
    miniWin.show();
    if (miniState) miniWin.webContents.send('mini:state', miniState);
  });
  miniWin.on('closed', () => {
    miniWin = null;
    logger.info('mini', 'mini player window closed');
    try {
      mainWindow?.webContents.send('mini:window-closed');
    } catch (e) {
      /* ignore */
    }
  });
  if (isDev) {
    miniWin.loadURL(`${process.env.VITE_DEV_SERVER_URL}?win=mini`);
  } else {
    miniWin.loadFile(path.join(__dirname, '../dist/index.html'), { query: { win: 'mini' } });
  }
  logger.info('mini', 'mini player window opened');
  return miniWin;
}

ipcMain.handle('mini-win:toggle', () => {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.close();
    return false;
  }
  createMiniWindow();
  return true;
});
ipcMain.handle('mini-win:get-state', () => ({
  open: Boolean(miniWin && !miniWin.isDestroyed()),
  state: miniState,
}));
ipcMain.on('mini-win:state', (_event, state) => {
  miniState = state || null;
  if (miniWin && !miniWin.isDestroyed()) {
    try {
      miniWin.webContents.send('mini:state', miniState);
    } catch (e) {
      /* ignore */
    }
  }
});
ipcMain.on('mini-win:close', () => {
  if (miniWin && !miniWin.isDestroyed()) miniWin.close();
});
ipcMain.on('mini-win:command', (_event, command) => {
  if (command === 'show-main') {
    showMainWindow();
    return;
  }
  if (command === 'close') {
    if (miniWin && !miniWin.isDestroyed()) miniWin.close();
    return;
  }
  try {
    mainWindow?.webContents.send('mini:command', command);
  } catch (e) {
    /* ignore */
  }
});

// ---------------- 状态栏歌词窗口（屏幕左下角，浮在任务栏上方） ----------------
// 紧凑设计：高度跟随系统任务栏高度，整个模块严格落在任务栏条带内（不再向上溢出遮挡应用内容）
const TASKBAR_WIDGET_W = 360;
const TASKBAR_WIDGET_FALLBACK_H = 44;

function getTaskbarMetrics() {
  try {
    const ref = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : null;
    const display = ref ? screen.getDisplayMatching(ref) : screen.getPrimaryDisplay();
    const b = display.bounds;
    const wa = display.workArea;
    const diff = Math.round(b.height - wa.height);
    // 任务栏在底部时差值为任务栏高度；自动隐藏 / 非底部任务栏时回退到 44 DIP
    const taskbarH = diff >= 28 && diff <= 96 ? diff : TASKBAR_WIDGET_FALLBACK_H;
    return { bounds: b, taskbarH };
  } catch (e) {
    return { bounds: screen.getPrimaryDisplay().bounds, taskbarH: TASKBAR_WIDGET_FALLBACK_H };
  }
}

function positionTaskbarWindow() {
  if (!taskbarWin || taskbarWin.isDestroyed()) return;
  try {
    const { bounds, taskbarH } = getTaskbarMetrics();
    taskbarWin.setBounds({
      x: Math.round(bounds.x + 6),
      y: Math.round(bounds.y + bounds.height - taskbarH),
      width: TASKBAR_WIDGET_W,
      height: taskbarH,
    });
  } catch (e) {
    /* ignore */
  }
}

/**
 * 状态栏歌词小窗必须始终压在任务栏之上：
 * Windows 任务栏本身是置顶窗口，点击任务栏 / 打开开始菜单 / 弹出托盘面板时，系统会把任务栏提到置顶带最前，
 * 普通的一次性 setAlwaysOnTop 会被它盖住。所以这里持续把窗口重新抬到 screen-saver 层级（relativeLevel 1），
 * 并在主窗口失焦（用户点了任务栏）时立即抬一次。
 */
function raiseTaskbarWindow() {
  if (!taskbarWin || taskbarWin.isDestroyed()) return;
  try {
    if (!taskbarWin.isVisible()) return;
    taskbarWin.setAlwaysOnTop(true, 'screen-saver', 1);
    taskbarWin.moveTop();
  } catch (e) {
    /* ignore */
  }
}

function startTaskbarTopGuard() {
  if (taskbarTopTimer) return;
  // 400ms 一次的轻量复位：只做置顶与抬升，不抢焦点；点击任务栏后几乎立刻盖回来
  taskbarTopTimer = setInterval(raiseTaskbarWindow, 400);
}

function stopTaskbarTopGuard() {
  if (taskbarTopTimer) {
    clearInterval(taskbarTopTimer);
    taskbarTopTimer = null;
  }
}

/** 进入全屏：任务栏随之隐藏，把状态栏歌词窗口一并藏起来（记住曾显示过，退出全屏时恢复） */
function suspendTaskbarForFullscreen() {
  if (taskbarWin && !taskbarWin.isDestroyed() && taskbarWin.isVisible()) {
    taskbarSuspendedByFullscreen = true;
    try {
      taskbarWin.hide();
    } catch (e) {
      /* ignore */
    }
  }
}

/** 退出全屏：恢复被临时隐藏的状态栏歌词窗口 */
function resumeTaskbarFromFullscreen() {
  if (!taskbarSuspendedByFullscreen) return;
  taskbarSuspendedByFullscreen = false;
  if (fullscreenMode) return;
  if (taskbarWin && !taskbarWin.isDestroyed()) {
    try {
      positionTaskbarWindow();
      taskbarWin.showInactive();
      raiseTaskbarWindow();
      startTaskbarTopGuard();
    } catch (e) {
      /* ignore */
    }
  }
}

function createTaskbarWindow() {
  if (taskbarWin && !taskbarWin.isDestroyed()) {
    if (fullscreenMode) {
      // 全屏期间不显示；退出全屏时自动出现
      taskbarSuspendedByFullscreen = true;
      taskbarWin.hide();
      return taskbarWin;
    }
    positionTaskbarWindow();
    taskbarWin.showInactive();
    raiseTaskbarWindow();
    startTaskbarTopGuard();
    return taskbarWin;
  }
  const { bounds: b, taskbarH } = getTaskbarMetrics();
  const iconFile = path.join(__dirname, '../build/icon.png');
  taskbarWin = new BrowserWindow({
    width: TASKBAR_WIDGET_W,
    height: taskbarH,
    x: Math.round(b.x + 6),
    y: Math.round(b.y + b.height - taskbarH),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    roundedCorners: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // 不能设为 focusable: false（WS_EX_NOACTIVATE）：那样在任务栏 / 其他置顶窗口处于前台时，
    // 鼠标按下会被系统吞掉（窗口只能收到 mouseup，收不到 mousedown，按钮与进度条全部点不动）。
    // 允许点击时激活自身即可稳定拿到完整点击；skipTaskbar 保证它仍不出现在任务栏与 Alt+Tab 中。
    focusable: true,
    show: false,
    title: 'Motify 状态栏歌词',
    icon: fs.existsSync(iconFile) ? iconFile : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });
  try {
    // screen-saver 层级 + relativeLevel 1 高于任务栏，保证浮在任务栏上方
    taskbarWin.setAlwaysOnTop(true, 'screen-saver', 1);
  } catch (e) {
    /* ignore */
  }
  // 任务栏被点击 / 系统提示导致窗口不再置顶时，立即复位
  taskbarWin.on('always-on-top-changed', (_e, isTop) => {
    if (!isTop) setTimeout(raiseTaskbarWindow, 60);
  });
  taskbarWin.on('show', () => {
    raiseTaskbarWindow();
    startTaskbarTopGuard();
  });
  taskbarWin.on('ready-to-show', () => {
    if (!taskbarWin) return;
    if (fullscreenMode) {
      // 全屏期间创建：先隐藏，退出全屏时再显示
      taskbarSuspendedByFullscreen = true;
      taskbarWin.hide();
    } else {
      positionTaskbarWindow();
      taskbarWin.showInactive();
      startTaskbarTopGuard();
      raiseTaskbarWindow();
    }
    if (taskbarState) {
      try {
        taskbarWin.webContents.send('taskbar:state', taskbarState);
      } catch (e) {
        /* ignore */
      }
    }
  });
  taskbarWin.on('closed', () => {
    stopTaskbarTopGuard();
    taskbarSuspendedByFullscreen = false;
    taskbarWin = null;
    logger.info('taskbar', 'taskbar lyrics window closed');
    try {
      mainWindow?.webContents.send('taskbar:window-closed');
    } catch (e) {
      /* ignore */
    }
  });
  if (isDev) {
    taskbarWin.loadURL(`${process.env.VITE_DEV_SERVER_URL}?win=taskbar`);
  } else {
    taskbarWin.loadFile(path.join(__dirname, '../dist/index.html'), { query: { win: 'taskbar' } });
  }
  logger.info('taskbar', 'taskbar lyrics window opened', { bounds: taskbarWin.getBounds(), display: b, taskbarH });
  return taskbarWin;
}

ipcMain.handle('taskbar-win:toggle', () => {
  if (taskbarWin && !taskbarWin.isDestroyed()) {
    taskbarWin.close();
    return false;
  }
  createTaskbarWindow();
  return true;
});
ipcMain.handle('taskbar-win:get-state', () => ({
  open: Boolean(taskbarWin && !taskbarWin.isDestroyed()),
  state: taskbarState,
}));
ipcMain.on('taskbar-win:state', (_event, state) => {
  taskbarState = state || null;
  if (taskbarWin && !taskbarWin.isDestroyed()) {
    try {
      taskbarWin.webContents.send('taskbar:state', taskbarState);
    } catch (e) {
      /* ignore */
    }
  }
});
ipcMain.on('taskbar-win:close', () => {
  if (taskbarWin && !taskbarWin.isDestroyed()) taskbarWin.close();
});
ipcMain.on('taskbar-win:command', (_event, command) => {
  if (command === 'show-main') {
    showMainWindow();
    return;
  }
  if (command === 'close') {
    if (taskbarWin && !taskbarWin.isDestroyed()) taskbarWin.close();
    return;
  }
  try {
    mainWindow?.webContents.send('taskbar:command', command);
  } catch (e) {
    /* ignore */
  }
});

// ---------------- 系统托盘 ----------------
function createTray() {
  if (tray) return tray;
  try {
    const iconFile = path.join(__dirname, '../build/icon.png');
    let img = nativeImage.createFromPath(iconFile);
    if (img.isEmpty()) return null;
    img = img.resize({ width: 20, height: 20, quality: 'best' });
    tray = new Tray(img);
    tray.setToolTip('Motify');
    tray.on('click', () => {
      showMainWindow();
    });
    updateTrayMenu();
    logger.info('tray', 'tray created');
  } catch (e) {
    logger.warn('tray', 'create tray failed', { error: e && e.message ? e.message : String(e) });
    tray = null;
  }
  return tray;
}

function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const playing = Boolean(playbackState && playbackState.playing);
  const nowPlaying = playbackState && playbackState.title ? `${playbackState.title}${playbackState.artist ? ' - ' + playbackState.artist : ''}` : '未在播放';
  try {
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `Motify · ${nowPlaying}`.slice(0, 64), enabled: false },
        { type: 'separator' },
        { label: playing ? '暂停' : '播放', click: () => mainWindow?.webContents.send('tray:command', 'toggle-play') },
        { label: '上一首', click: () => mainWindow?.webContents.send('tray:command', 'prev') },
        { label: '下一首', click: () => mainWindow?.webContents.send('tray:command', 'next') },
        { type: 'separator' },
        { label: '显示主界面', click: () => showMainWindow() },
        { label: '迷你播放器', click: () => createMiniWindow() },
        {
          label: '桌面歌词',
          submenu: [
            {
              label: lyricWin && !lyricWin.isDestroyed() ? '关闭桌面歌词' : '开启桌面歌词',
              click: () => {
                if (lyricWin && !lyricWin.isDestroyed()) lyricWin.close();
                else createLyricsWindow();
                updateTrayMenu();
              },
            },
            { type: 'separator' },
            {
              label: '锁定位置',
              type: 'checkbox',
              checked: Boolean(getLyricConfig().locked),
              click: (item) => applyLyricConfig({ locked: item.checked }),
            },
            {
              label: '鼠标穿透',
              type: 'checkbox',
              checked: Boolean(getLyricConfig().mouseThrough),
              click: (item) => applyLyricConfig({ mouseThrough: item.checked }),
            },
            { type: 'separator' },
            {
              label: '单行',
              type: 'radio',
              checked: getLyricConfig().mode === 'single',
              click: () => applyLyricConfig({ mode: 'single' }),
            },
            {
              label: '双行',
              type: 'radio',
              checked: getLyricConfig().mode === 'double',
              click: () => applyLyricConfig({ mode: 'double' }),
            },
          ],
        },
        {
          label: '退出 Motify',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ])
    );
    tray.setToolTip(playing ? `Motify · 正在播放：${nowPlaying}`.slice(0, 100) : 'Motify');
  } catch (e) {
    /* ignore */
  }
}

// ---------------- Windows 系统媒体控件（SMTC） ----------------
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
  candidates.push(path.join(__dirname, '..', 'native', 'smtc-helper', 'dist', 'MotifMedia.exe'));
  candidates.push(path.join(__dirname, '..', 'native', 'smtc-helper', 'bin', 'Release', 'net8.0-windows10.0.19041.0', 'win-x64', 'MotifMedia.exe'));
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
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('media-key', cmd);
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
    proc.stdin && proc.stdin.end();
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
      if (isQuitting) return;
      logger.warn('media', 'SMTC helper exited', { code });
      if (++smtcRestarts <= 3) {
        setTimeout(() => {
          if (!isQuitting) startSmtcHelper();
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
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('media-key', command);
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

ipcMain.handle('app:set-minimize-to-tray', (_event, enabled) => {
  minimizeToTray = Boolean(enabled);
  return minimizeToTray;
});
ipcMain.handle('app:set-global-media-keys', (_event, enabled) => registerGlobalMediaKeys(enabled));
ipcMain.handle('window:set-always-on-top', (_event, enabled) => {
  mainAlwaysOnTop = Boolean(enabled);
  if (mainWindow && !mainWindow.isDestroyed() && !fullscreenMode) mainWindow.setAlwaysOnTop(mainAlwaysOnTop);
  return mainAlwaysOnTop;
});
ipcMain.handle('window:set-remember-bounds', (_event, enabled) => {
  const wasEnabled = rememberWindowBounds;
  rememberWindowBounds = Boolean(enabled);
  if (rememberWindowBounds) {
    // 只有从「关闭」切回「开启」时才立刻记录当前窗口（启动时的重复同步不覆盖尚未恢复的状态）
    if (!wasEnabled) saveMainWindowStateNow();
  } else {
    if (windowStateSaveTimer) {
      clearTimeout(windowStateSaveTimer);
      windowStateSaveTimer = null;
    }
    writeWindowState({ enabled: false, bounds: null, maximized: false });
  }
  return rememberWindowBounds;
});
ipcMain.on('app:playback-state', (_event, state) => {
  const st = state || {};
  playbackState = {
    playing: Boolean(st.playing),
    title: st.title ? String(st.title) : '',
    artist: st.artist ? String(st.artist) : '',
  };
  updateTrayMenu();
  // 同步到 Windows 系统媒体控件（SMTC）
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
});

// ---------------- 统计分享图保存 ----------------
ipcMain.handle('stats:save-share-image', async (_event, payload) => {
  try {
    const dataUrl = payload && typeof payload.dataUrl === 'string' ? payload.dataUrl : '';
    const m = /^data:image\/png;base64,(.+)$/i.exec(dataUrl);
    if (!m) return { ok: false, error: '无效的图片数据' };
    const buf = Buffer.from(m[1], 'base64');
    const defaultName = sanitizeFileName(payload.defaultName || 'Motify-听歌统计') + '.png';
    // 自动化测试可通过 SONIFY_SHARE_DIR 跳过系统保存对话框
    if (process.env.SONIFY_SHARE_DIR) {
      fs.mkdirSync(process.env.SONIFY_SHARE_DIR, { recursive: true });
      const autoPath = path.join(process.env.SONIFY_SHARE_DIR, defaultName);
      fs.writeFileSync(autoPath, buf);
      logger.info('stats', 'share image saved (auto)', { path: autoPath, bytes: buf.length });
      return { ok: true, path: autoPath };
    }
    const defaultDir = path.join(app.getPath('pictures'), 'Motify');
    try {
      fs.mkdirSync(defaultDir, { recursive: true });
    } catch (e) {
      /* ignore */
    }
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showSaveDialog(parent, {
      title: '保存听歌统计分享图',
      defaultPath: path.join(defaultDir, defaultName),
      filters: [{ name: 'PNG 图片', extensions: ['png'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(res.filePath, buf);
    logger.info('stats', 'share image saved', { path: res.filePath, bytes: buf.length });
    return { ok: true, path: res.filePath };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    logger.error('stats', 'save share image failed', { error: msg });
    return { ok: false, error: msg };
  }
});

// ---------------- 歌曲下载 ----------------
function sanitizeFileName(name) {
  return (
    String(name || 'Motify下载')
      .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'Motify下载'
  );
}

function defaultDownloadDir() {
  return path.join(app.getPath('music'), 'Motify');
}

function resolveDownloadDir(customDir) {
  let dir = '';
  const raw = typeof customDir === 'string' ? customDir.trim() : '';
  if (raw && path.isAbsolute(raw)) dir = path.normalize(raw);
  if (!dir) dir = defaultDownloadDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    const fallback = defaultDownloadDir();
    if (dir !== fallback) {
      logger.warn('download', 'custom download dir unavailable, falling back', {
        dir,
        error: e && e.message ? e.message : String(e),
      });
      dir = fallback;
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  return dir;
}

ipcMain.handle('download:get-folder', (_event, customDir) => resolveDownloadDir(customDir));
ipcMain.handle('download:choose-folder', async (_event, currentDir) => {
  try {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const defaultPath = resolveDownloadDir(currentDir);
    const res = await dialog.showOpenDialog(parent, {
      title: '选择下载文件夹',
      defaultPath,
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: '选择此文件夹',
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
    const picked = path.normalize(res.filePaths[0]);
    fs.mkdirSync(picked, { recursive: true });
    logger.info('download', 'folder changed', { dir: picked });
    return { ok: true, path: picked };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    logger.error('download', 'choose folder failed', { error: msg });
    return { ok: false, error: msg };
  }
});
ipcMain.handle('download:open-folder', async (_event, customDir) => {
  const dir = resolveDownloadDir(customDir);
  await shell.openPath(dir);
  return dir;
});
ipcMain.handle('download:song', async (event, payload) => {
  const { url, fileName } = payload || {};
  const id = (payload && payload.id) || Date.now();
  const send = (data) => {
    try {
      event.sender.send('download:progress', { id, ...data });
    } catch (e) {
      /* ignore */
    }
  };
  if (!url || typeof url !== 'string') {
    send({ error: '缺少下载地址' });
    return { ok: false, error: '缺少下载地址' };
  }
  logger.info('download', 'start', { url: url.slice(0, 140) });
  try {
    const dir = resolveDownloadDir(payload && payload.dir);
    let base = sanitizeFileName(fileName || 'Motify下载');
    let ext = path.extname(base).toLowerCase();
    let stem = ext ? base.slice(0, base.length - ext.length) : base;
    if (!ext) {
      let fromUrl = '';
      try {
        fromUrl = path.extname(new URL(url).pathname).toLowerCase();
      } catch (e) {
        /* ignore */
      }
      ext = /\.(mp3|flac|m4a|aac|ogg|wav)$/i.test(fromUrl) ? fromUrl : '.mp3';
    }
    let target = path.join(dir, `${stem}${ext}`);
    let n = 1;
    while (fs.existsSync(target)) {
      target = path.join(dir, `${stem} (${n})${ext}`);
      n += 1;
    }
    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: '*/*',
    };
    const upstream = await net.fetch(url, { headers });
    if (!upstream.ok || !upstream.body) throw new Error(`HTTP ${upstream.status}`);
    const total = Number(upstream.headers.get('content-length') || 0);
    const nodeStream = Readable.fromWeb(upstream.body);
    const out = fs.createWriteStream(target);
    let received = 0;
    let lastSent = 0;
    nodeStream.on('data', (chunk) => {
      received += chunk.length;
      const now = Date.now();
      if (now - lastSent > 300) {
        lastSent = now;
        send({ received, total });
      }
    });
    await pipeline(nodeStream, out);
    send({ received, total: total || received, done: true, path: target });
    logger.info('download', 'done', { target, bytes: received });
    return { ok: true, path: target, bytes: received };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    logger.error('download', 'failed', { error: msg });
    send({ error: msg });
    return { ok: false, error: msg };
  }
});

ipcMain.handle('download:show-item', (_event, filePath) => {
  try {
    if (typeof filePath === 'string' && filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
      return true;
    }
    const dir = resolveDownloadDir('');
    shell.openPath(dir).catch(() => undefined);
    return false;
  } catch (e) {
    return false;
  }
});

// ---------------- 云盘上传（选择音频文件 → 读取标签 → 走 user/cloud/upload 分片上传） ----------------
const CLOUD_UPLOAD_EXTS = ['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus'];
const CLOUD_UPLOAD_MAX_BYTES = 200 * 1024 * 1024;

function cloudUploadErrorText(body, fallback) {
  let msg = '';
  if (typeof body === 'string') msg = body;
  else if (body && typeof body === 'object') {
    const raw = body.error_msg || body.msg || body.errmsg || body.error || body.message;
    if (typeof raw === 'string') msg = raw;
    else if (raw && typeof raw === 'object') msg = raw.error_msg || raw.msg || raw.message || JSON.stringify(raw);
    if (!msg && body.error_code) msg = `错误码 ${body.error_code}`;
  }
  let code = 0;
  const pickCode = (obj) => Number(obj?.error_code ?? obj?.errcode ?? 0) || 0;
  if (body && typeof body === 'object') code = pickCode(body);
  if (msg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(msg);
      msg = parsed.error_msg || parsed.msg || parsed.message || parsed.error || msg;
      code = pickCode(parsed) || code;
    } catch (e) {
      /* keep raw string */
    }
  }
  const text = String(msg || fallback || '上传失败').replace(/\s+/g, ' ').trim();
  if (code === 82009 || /Error user token/i.test(text)) return '登录已失效，请重新登录后再上传';
  return text.slice(0, 200) || '上传失败';
}

ipcMain.handle('cloud:pick-files', async () => {
  try {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showOpenDialog(parent, {
      title: '选择要上传到云盘的音乐',
      properties: ['openFile', 'multiSelections'],
      buttonLabel: '上传到云盘',
      filters: [{ name: '音频文件', extensions: CLOUD_UPLOAD_EXTS }],
    });
    if (res.canceled || !res.filePaths || !res.filePaths.length) return { ok: false, canceled: true, files: [] };
    const files = [];
    for (const p of res.filePaths) {
      try {
        const stat = await fs.promises.stat(p);
        if (!stat.isFile()) continue;
        files.push({ path: p, name: path.basename(p), size: stat.size });
      } catch (e) {
        /* skip unreadable file */
      }
    }
    if (!files.length) return { ok: false, error: '没有可上传的文件', files: [] };
    return { ok: true, files };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    logger.error('cloud', 'pick files failed', { error: msg });
    return { ok: false, error: msg, files: [] };
  }
});

ipcMain.handle('cloud:upload-file', async (event, payload) => {
  const id = String((payload && payload.id) || '');
  const filePath = String((payload && payload.path) || '');
  const cookie = (payload && payload.cookie) || {};
  const send = (info) => {
    try {
      if (!event.sender.isDestroyed()) event.sender.send('cloud:upload-progress', { id, ...info });
    } catch (e) {
      /* ignore */
    }
  };
  try {
    if (!cookie.token || !cookie.userid) return { ok: false, id, needLogin: true, error: '请先登录酷狗账号后再上传' };
    if (!filePath) return { ok: false, id, error: '缺少文件路径' };
    const ext = path.extname(filePath).slice(1).toLowerCase();
    if (!CLOUD_UPLOAD_EXTS.includes(ext)) return { ok: false, id, error: `不支持上传 .${ext || '未知'} 格式，仅支持 ${CLOUD_UPLOAD_EXTS.join(' / ')}` };
    let stat;
    try {
      stat = await fs.promises.stat(filePath);
    } catch (e) {
      return { ok: false, id, error: '找不到文件，可能已被移动或删除' };
    }
    if (!stat.isFile()) return { ok: false, id, error: '只能上传文件' };
    if (stat.size <= 0) return { ok: false, id, error: '文件内容为空' };
    if (stat.size > CLOUD_UPLOAD_MAX_BYTES) {
      return { ok: false, id, error: `文件超过 ${Math.round(CLOUD_UPLOAD_MAX_BYTES / 1024 / 1024)}MB，暂不支持上传` };
    }

    send({ stage: 'reading', percent: 0 });
    const fallbackName = parseLocalMusicFileName(filePath);
    let title = fallbackName.title || path.basename(filePath, path.extname(filePath)) || '未知曲目';
    let artist = fallbackName.artist || '';
    let durationMs = 0;
    try {
      const mm = require('music-metadata');
      const meta = await mm.parseFile(filePath, { duration: true, skipCovers: true });
      const c = meta.common || {};
      const f = meta.format || {};
      if (c.title && String(c.title).trim()) title = String(c.title).trim();
      const artistRaw = c.artist || c.albumartist || (Array.isArray(c.artists) ? c.artists.filter(Boolean).join(' / ') : '');
      if (artistRaw && String(artistRaw).trim()) artist = String(artistRaw).trim();
      if (Number.isFinite(f.duration) && f.duration > 0) durationMs = Math.round(f.duration * 1000);
    } catch (e) {
      logger.warn('cloud', 'metadata parse failed', { file: filePath, error: e && e.message ? e.message : String(e) });
    }
    title = title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || '未知曲目';
    artist = artist.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim();

    send({ stage: 'reading', percent: 6 });
    let data;
    try {
      data = await fs.promises.readFile(filePath);
    } catch (e) {
      return { ok: false, id, error: '读取文件失败，请检查文件权限或是否被占用' };
    }
    const md5 = crypto.createHash('md5').update(data).digest('hex');
    const uploadName = `${artist ? `${artist} - ` : ''}${title}.${ext}`;

    if (!bridge) bridge = createBridge({ serverRoot: getServerRoot(), userDataDir: app.getPath('userData') });
    const res = await bridge.invoke(
      'user/cloud/upload',
      {
        data,
        filename: md5,
        extendname: ext,
        name: uploadName,
        track_name: title,
        songname: title,
        author_name: artist,
        timelen: durationMs,
        filesize: data.length,
        onProgress: (info) => {
          if (info && typeof info === 'object') send(info);
        },
      },
      cookie
    );
    const body = res && res.body;
    const obj = body && typeof body === 'object' ? body : null;
    const st = obj && obj.status !== undefined && obj.status !== null ? Number(obj.status) : NaN;
    const ec = Number((obj && (obj.error_code ?? obj.errcode)) || 0) || 0;
    const httpOk = !res || res.status === 200 || res.status === undefined || res.status === 0;
    const ok = Boolean(obj) && httpOk && (!ec || ec === 0) && (st === 1 || st === 200 || (Number.isNaN(st) && obj.data !== undefined));
    if (!ok) {
      const error = cloudUploadErrorText(body, `上传失败（HTTP ${res ? res.status : '未知'}）`);
      logger.warn('cloud', 'upload failed', { file: filePath, http: res && res.status, error });
      return { ok: false, id, error };
    }
    const info = (obj.uploadInfo && typeof obj.uploadInfo === 'object' && obj.uploadInfo) || {};
    const matched = Boolean(info.matched);
    logger.info('cloud', 'upload ok', { file: filePath, size: data.length, matched, durationMs });
    send({ stage: 'done', percent: 100, matched });
    return {
      ok: true,
      id,
      matched,
      file: { name: uploadName, title, artist, size: data.length, duration: Math.round(durationMs / 1000) },
    };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    logger.error('cloud', 'upload exception', { file: filePath, error: msg });
    return { ok: false, id, error: cloudUploadErrorText({ msg }, '上传失败，请稍后重试') };
  }
});

// ---------------- 本地音乐（扫描磁盘音频 / 读取标签与内嵌封面 / localmedia 协议） ----------------
const LOCAL_AUDIO_EXTS = new Set(['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus']);
const LOCAL_AUDIO_MIME = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
};
const LOCAL_IMAGE_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
};
const LOCAL_SCAN_MAX_FILES = 4000;
const LOCAL_CACHE_VERSION = 2;
let localMusicCache = null;
let localCacheSaveTimer = null;

function localMusicBaseDir() {
  const dir = path.join(app.getPath('userData'), 'local-music');
  fs.mkdirSync(path.join(dir, 'covers'), { recursive: true });
  return dir;
}
function localCoverDir() {
  return path.join(localMusicBaseDir(), 'covers');
}
function localMusicCachePath() {
  return path.join(localMusicBaseDir(), 'cache.json');
}
function loadLocalMusicCache() {
  if (localMusicCache) return localMusicCache;
  try {
    const raw = JSON.parse(fs.readFileSync(localMusicCachePath(), 'utf8'));
    localMusicCache = raw && typeof raw === 'object' ? raw : {};
  } catch (e) {
    localMusicCache = {};
  }
  return localMusicCache;
}
function saveLocalMusicCacheSoon() {
  if (localCacheSaveTimer) return;
  localCacheSaveTimer = setTimeout(() => {
    localCacheSaveTimer = null;
    try {
      fs.writeFileSync(localMusicCachePath(), JSON.stringify(loadLocalMusicCache()));
    } catch (e) {
      /* ignore cache write failures */
    }
  }, 1200);
}

function parseLocalMusicFileName(file) {
  const base = path.basename(file, path.extname(file)).replace(/\s+/g, ' ').trim();
  const m = /^(.+?)\s*[-–—]\s*(.+)$/.exec(base);
  if (m && m[1] && m[2]) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: '', title: base || '未知曲目' };
}

function extractLocalCover(picture, key) {
  if (!picture || !picture.data || !picture.data.length) return '';
  try {
    const mime = String(picture.format || '').toLowerCase();
    let ext = '.jpg';
    if (mime.includes('png')) ext = '.png';
    else if (mime.includes('webp')) ext = '.webp';
    else if (mime.includes('gif')) ext = '.gif';
    else if (mime.includes('bmp')) ext = '.bmp';
    const target = path.join(localCoverDir(), `${key}${ext}`);
    const buf = Buffer.isBuffer(picture.data) ? picture.data : Buffer.from(picture.data);
    let needWrite = true;
    try {
      if (fs.statSync(target).size === buf.length) needWrite = false;
    } catch (e) {
      /* missing */
    }
    if (needWrite) fs.writeFileSync(target, buf);
    return target;
  } catch (e) {
    return '';
  }
}

async function readLocalTrack(file, stat) {
  const key = crypto.createHash('sha1').update(file).digest('hex');
  const cache = loadLocalMusicCache();
  const prev = cache[file];
  if (prev && prev.v === LOCAL_CACHE_VERSION && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
    return { ...prev.meta, id: key.slice(0, 16), file, size: stat.size };
  }
  const fallbackName = parseLocalMusicFileName(file);
  let title = fallbackName.title;
  let artist = fallbackName.artist || '未知歌手';
  let album = '未知专辑';
  let duration = 0;
  let coverFile = '';
  try {
    const mm = require('music-metadata');
    const meta = await mm.parseFile(file, { duration: true, skipCovers: false });
    const c = meta.common || {};
    const f = meta.format || {};
    if (c.title && String(c.title).trim()) title = String(c.title).trim();
    const artistRaw = c.artist || c.albumartist || (Array.isArray(c.artists) ? c.artists.filter(Boolean).join(' / ') : '');
    if (artistRaw && String(artistRaw).trim()) artist = String(artistRaw).trim();
    if (c.album && String(c.album).trim()) album = String(c.album).trim();
    if (Number.isFinite(f.duration) && f.duration > 0) duration = Math.round(f.duration);
    const pic = Array.isArray(c.picture) && c.picture.length ? c.picture[0] : null;
    coverFile = extractLocalCover(pic, key);
  } catch (e) {
    logger.warn('localmusic', 'metadata parse failed', { file, error: e && e.message ? e.message : String(e) });
  }
  const meta = { title, artist, album, duration, coverFile };
  cache[file] = { v: LOCAL_CACHE_VERSION, mtimeMs: stat.mtimeMs, size: stat.size, meta };
  saveLocalMusicCacheSoon();
  return { ...meta, id: key.slice(0, 16), file, size: stat.size };
}

function walkLocalAudio(root, out, depth = 0) {
  if (depth > 8 || out.length >= LOCAL_SCAN_MAX_FILES) return;
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch (e) {
    return;
  }
  for (const ent of entries) {
    if (out.length >= LOCAL_SCAN_MAX_FILES) return;
    const name = ent.name;
    if (!name || name.startsWith('.')) continue;
    const full = path.join(root, name);
    if (ent.isDirectory()) {
      if (name === 'node_modules' || name === '$RECYCLE.BIN' || name === 'System Volume Information') continue;
      walkLocalAudio(full, out, depth + 1);
    } else if (ent.isFile() && LOCAL_AUDIO_EXTS.has(path.extname(name).toLowerCase())) {
      out.push(full);
    }
  }
}

async function scanLocalMusic(payload) {
  const dirs = [];
  const addDir = (raw) => {
    if (!raw || typeof raw !== 'string') return;
    let p = raw.trim();
    if (!p) return;
    try {
      p = path.normalize(p);
    } catch (e) {
      return;
    }
    if (!path.isAbsolute(p)) return;
    if (dirs.some((x) => x.toLowerCase() === p.toLowerCase())) return;
    try {
      if (fs.statSync(p).isDirectory()) dirs.push(p);
    } catch (e) {
      /* skip missing folder */
    }
  };
  addDir(app.getPath('music'));
  addDir(resolveDownloadDir(payload && payload.downloadDir));
  const extra = Array.isArray(payload && payload.folders) ? payload.folders : [];
  for (const d of extra) addDir(d);

  const files = [];
  for (const d of dirs) walkLocalAudio(d, files);
  const seen = new Set();
  const uniq = [];
  for (const f of files) {
    const k = f.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    uniq.push(f);
  }

  const tracks = [];
  let cursor = 0;
  const workers = Math.max(2, Math.min(6, require('os').cpus().length || 4));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (cursor < uniq.length) {
        const file = uniq[cursor++];
        try {
          const st = fs.statSync(file);
          if (!st.isFile() || st.size <= 0) continue;
          tracks.push(await readLocalTrack(file, st));
        } catch (e) {
          /* file removed or unreadable */
        }
      }
    })
  );

  const activeFiles = new Set(uniq);
  const cache = loadLocalMusicCache();
  let cacheChanged = false;
  for (const k of Object.keys(cache)) {
    if (!activeFiles.has(k)) {
      delete cache[k];
      cacheChanged = true;
    }
  }
  if (cacheChanged) saveLocalMusicCacheSoon();
  else saveLocalMusicCacheSoon();

  tracks.sort((a, b) => {
    const byArtist = String(a.artist || '').localeCompare(String(b.artist || ''), 'zh');
    if (byArtist) return byArtist;
    const byAlbum = String(a.album || '').localeCompare(String(b.album || ''), 'zh');
    if (byAlbum) return byAlbum;
    return String(a.title || '').localeCompare(String(b.title || ''), 'zh');
  });
  const truncated = files.length >= LOCAL_SCAN_MAX_FILES;
  return { tracks, dirs, total: tracks.length, truncated };
}

ipcMain.handle('localmusic:scan', async (_event, payload) => {
  try {
    const res = await scanLocalMusic(payload || {});
    return { ok: true, ...res };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    logger.error('localmusic', 'scan failed', { error: msg });
    return { ok: false, error: msg, tracks: [], dirs: [] };
  }
});

ipcMain.handle('localmusic:choose-folder', async () => {
  try {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showOpenDialog(parent, {
      title: '选择本地音乐文件夹',
      properties: ['openDirectory'],
      buttonLabel: '添加此文件夹',
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
    return { ok: true, path: path.normalize(res.filePaths[0]) };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
});

function localMediaResponseError(status, text, cors) {
  return new Response(text, { status, headers: cors });
}

async function handleLocalMediaRequest(request) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length, Content-Type',
  };
  try {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const reqUrl = new URL(request.url);
    const kind = reqUrl.hostname;
    const rawPath = reqUrl.searchParams.get('path') || '';
    if (!rawPath) return localMediaResponseError(400, 'Bad path', cors);
    let file = path.normalize(rawPath);
    if (!path.isAbsolute(file)) return localMediaResponseError(400, 'Bad path', cors);
    const ext = path.extname(file).toLowerCase();
    let mime = '';
    if (kind === 'audio') {
      if (!LOCAL_AUDIO_EXTS.has(ext)) return localMediaResponseError(403, 'Unsupported audio', cors);
      mime = LOCAL_AUDIO_MIME[ext] || 'application/octet-stream';
    } else if (kind === 'image') {
      const covers = path.normalize(localCoverDir());
      if (!file.toLowerCase().startsWith(`${covers.toLowerCase()}${path.sep}`)) {
        return localMediaResponseError(403, 'Forbidden', cors);
      }
      if (!LOCAL_IMAGE_MIME[ext]) return localMediaResponseError(403, 'Unsupported image', cors);
      mime = LOCAL_IMAGE_MIME[ext];
    } else {
      return localMediaResponseError(404, 'Not Found', cors);
    }
    let stat;
    try {
      stat = fs.statSync(file);
    } catch (e) {
      return localMediaResponseError(404, 'Not Found', cors);
    }
    if (!stat.isFile() || stat.size <= 0) return localMediaResponseError(404, 'Not Found', cors);
    const size = stat.size;
    const rangeHeader = request.headers.get('range');
    let start = 0;
    let end = size - 1;
    let status = 200;
    if (rangeHeader) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
      if (m) {
        if (m[1] === '') {
          const suffix = Number(m[2]) || 0;
          start = suffix > 0 ? Math.max(0, size - suffix) : size;
        } else {
          start = Number(m[1]);
          if (m[2] !== '') end = Math.min(Number(m[2]), size - 1);
        }
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
        return new Response(null, { status: 416, headers: { ...cors, 'Content-Range': `bytes */${size}` } });
      }
      status = 206;
    }
    const headers = {
      ...cors,
      'Content-Type': mime,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    };
    if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    if (request.method === 'HEAD') return new Response(null, { status, headers });
    const stream = fs.createReadStream(file, { start, end });
    return new Response(Readable.toWeb(stream), { status, headers });
  } catch (e) {
    logger.warn('localmedia', 'serve failed', { error: e && e.message ? e.message : String(e) });
    return new Response('Local media error', { status: 500, headers: cors });
  }
}

const ALLOWED_MEDIA_HOSTS = ['kugou.com', 'kgimg.com', 'kgcdn.com', 'kugoucdn.com', 'kgmusic.com', 'audiofox.com'];

// ---------------- 封面磁盘缓存 ----------------
const IMAGE_CACHE_TTL = 14 * 24 * 60 * 60 * 1000;
const IMAGE_CACHE_MAX_BYTES = 400 * 1024 * 1024;
let imageCachePruned = false;

function getImageCacheDir() {
  const dir = path.join(app.getPath('userData'), 'image-cache');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function imageCachePaths(url) {
  const key = crypto.createHash('sha1').update(url).digest('hex');
  const dir = getImageCacheDir();
  return { data: path.join(dir, `${key}.img`), meta: path.join(dir, `${key}.json`) };
}

function readImageCache(url, allowStale) {
  try {
    const p = imageCachePaths(url);
    if (!fs.existsSync(p.data) || !fs.existsSync(p.meta)) return null;
    const meta = JSON.parse(fs.readFileSync(p.meta, 'utf8'));
    if (!allowStale && meta && meta.ts && Date.now() - Number(meta.ts) > IMAGE_CACHE_TTL) return null;
    const body = fs.readFileSync(p.data);
    if (!body.length) return null;
    return { body, type: (meta && meta.type) || 'image/jpeg', ts: Number(meta && meta.ts) || 0 };
  } catch (e) {
    return null;
  }
}

function pruneImageCache() {
  if (imageCachePruned) return;
  imageCachePruned = true;
  try {
    const dir = getImageCacheDir();
    const entries = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.img'))
      .map((f) => {
        const full = path.join(dir, f);
        try {
          const st = fs.statSync(full);
          return { full, base: full.slice(0, -4), size: st.size, mtime: st.mtimeMs };
        } catch (e) {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
    let total = 0;
    for (const item of entries) {
      total += item.size;
      if (total <= IMAGE_CACHE_MAX_BYTES) continue;
      try {
        fs.unlinkSync(item.full);
        fs.unlinkSync(`${item.base}.json`);
      } catch (e) {
        /* ignore */
      }
    }
  } catch (e) {
    /* ignore */
  }
}

function writeImageCache(url, buf, type) {
  try {
    pruneImageCache();
    const p = imageCachePaths(url);
    fs.writeFileSync(p.data, buf);
    fs.writeFileSync(p.meta, JSON.stringify({ type, ts: Date.now() }));
  } catch (e) {
    /* ignore cache write failures */
  }
}

// ---------------- 音频磁盘缓存（WebAudio 代理播放 / 进度跳转用） ----------------
// 为什么需要它：把 net.fetch 的流式 body 直接交给 protocol.handle 时，较大的无损音频（例如 28MB 的 FLAC）
// 只能缓冲开头几十秒就停住，拖动/跳转进度会一直卡在加载中；若自行分块返回 206 又会让 Chromium 对 FLAC
// 的字节-时间估算错乱导致解码失败。因此代理播放时先把整首音频落到本地缓存，再从磁盘按请求的字节区间精确返回 206。
const AUDIO_CACHE_MAX_BYTES = 600 * 1024 * 1024;
const audioCacheInflight = new Map();
let audioCachePruned = false;

function getAudioCacheDir() {
  const dir = path.join(app.getPath('userData'), 'audio-cache');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function audioCacheKey(target) {
  return crypto.createHash('sha1').update(String(target)).digest('hex');
}

function pruneAudioCache(keepKey) {
  try {
    const dir = getAudioCacheDir();
    const entries = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.bin'))
      .map((f) => {
        const full = path.join(dir, f);
        try {
          const st = fs.statSync(full);
          return { full, base: full.slice(0, -4), size: st.size, mtime: st.mtimeMs };
        } catch (e) {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
    let total = 0;
    for (const item of entries) {
      total += item.size;
      const isKeep = keepKey && path.basename(item.base) === keepKey;
      if (total <= AUDIO_CACHE_MAX_BYTES || isKeep) continue;
      try {
        fs.unlinkSync(item.full);
        fs.unlinkSync(`${item.base}.json`);
      } catch (e) {
        /* ignore */
      }
    }
  } catch (e) {
    /* ignore */
  }
}

function ensureAudioCached(target, headers, key) {
  const dir = getAudioCacheDir();
  const file = path.join(dir, `${key}.bin`);
  const meta = path.join(dir, `${key}.json`);
  try {
    const st = fs.statSync(file);
    if (st.size > 0) {
      let type = '';
      try {
        type = JSON.parse(fs.readFileSync(meta, 'utf8')).type || '';
      } catch (e) {
        /* ignore */
      }
      return Promise.resolve({ file, size: st.size, type });
    }
  } catch (e) {
    /* cache miss */
  }
  if (audioCacheInflight.has(key)) return audioCacheInflight.get(key);
  const promise = (async () => {
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    try {
      const res = await net.fetch(target, { headers });
      if (!res.ok) throw new Error(`upstream ${res.status}`);
      const type = res.headers.get('content-type') || '';
      if (!res.body) throw new Error('empty upstream body');
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
      const size = fs.statSync(tmp).size;
      if (!size) throw new Error('empty audio body');
      fs.renameSync(tmp, file);
      try {
        fs.writeFileSync(meta, JSON.stringify({ type, ts: Date.now(), url: target.slice(0, 400) }));
      } catch (e) {
        /* ignore */
      }
      pruneAudioCache(key);
      return { file, size, type };
    } catch (e) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch (err) {
        /* ignore */
      }
      throw e;
    } finally {
      audioCacheInflight.delete(key);
    }
  })();
  audioCacheInflight.set(key, promise);
  return promise;
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  pruneImageCache();

  // localmedia://audio/?path=...  → 本地音频文件（Range / CORS，供播放器与 WebAudio 使用）
  // localmedia://image/?path=...  → 内嵌封面缓存图片
  protocol.handle('localmedia', handleLocalMediaRequest);

  // kgmedia://audio/?url=...  → audio streams (Range supported, CORS enabled for WebAudio EQ)
  // kgmedia://image/?url=...  → artwork proxy (adds Referer/UA so hotlink-protected covers still load)
  protocol.handle('kgmedia', async (request) => {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length, Content-Type',
    };
    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: cors });
      }
      const reqUrl = new URL(request.url);
      if (reqUrl.hostname !== 'audio' && reqUrl.hostname !== 'image') {
        return new Response('Not Found', { status: 404, headers: cors });
      }
      const isImage = reqUrl.hostname === 'image';
      const target = reqUrl.searchParams.get('url') || '';
      let parsed;
      try {
        parsed = new URL(target);
      } catch (e) {
        return new Response('Bad URL', { status: 400, headers: cors });
      }
      if (!/^https?:$/.test(parsed.protocol)) return new Response('Bad protocol', { status: 400, headers: cors });
      const host = parsed.hostname.toLowerCase();
      const hostAllowed = ALLOWED_MEDIA_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
      if (!hostAllowed) {
        if (isImage) return new Response('Host not allowed', { status: 403, headers: cors });
        // 音频地址来自酷狗接口，CDN 域名偶尔会换；不做硬拦截，只记录日志，避免调音/均衡器代理模式下整首无声
        logger.warn('audio', 'host not in whitelist', { host, url: target.slice(0, 160) });
      }
      // 注意：Chromium 的 net.fetch 禁止手动设置 Referer（会抛 net::BLOCKED_BY_CLIENT），
      // 之前带上 Referer 导致音频代理全部 502，WebAudio 均衡器/人声分离切换代理后直接无声。
      // 酷狗音频与封面 CDN 不带 Referer 也能正常返回。
      const headers = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
      };

      // ---- 封面 / 图片：本地磁盘缓存 + 失败重试 + 过期缓存兜底 ----
      if (isImage && request.method === 'GET') {
        const fresh = readImageCache(target, false);
        if (fresh) {
          return new Response(fresh.body, {
            status: 200,
            headers: { ...cors, 'Content-Type': fresh.type, 'Cache-Control': 'public, max-age=604800', 'X-Motif-Cache': 'hit' },
          });
        }
        let upstream = null;
        let lastError = '';
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const res = await net.fetch(target, { headers, method: 'GET' });
            const ct = res.headers.get('content-type') || '';
            if (res.ok && /^image\//i.test(ct)) {
              upstream = res;
              break;
            }
            lastError = `status=${res.status} ct=${ct.slice(0, 60)}`;
            logger.warn('cover', 'image upstream bad response', { url: target.slice(0, 200), attempt, detail: lastError });
          } catch (e) {
            lastError = e && e.message ? e.message : String(e);
            logger.warn('cover', 'image upstream error', { url: target.slice(0, 200), attempt, error: lastError });
          }
          await new Promise((r) => setTimeout(r, 200 * attempt));
        }
        if (upstream) {
          try {
            const buf = Buffer.from(await upstream.arrayBuffer());
            const type = upstream.headers.get('content-type') || 'image/jpeg';
            writeImageCache(target, buf, type);
            return new Response(buf, {
              status: 200,
              headers: { ...cors, 'Content-Type': type, 'Cache-Control': 'public, max-age=604800' },
            });
          } catch (e) {
            lastError = e && e.message ? e.message : String(e);
            logger.warn('cover', 'image body read failed', { url: target.slice(0, 200), error: lastError });
          }
        }
        const stale = readImageCache(target, true);
        if (stale) {
          logger.warn('cover', 'serving stale image cache', { url: target.slice(0, 200) });
          return new Response(stale.body, {
            status: 200,
            headers: { ...cors, 'Content-Type': stale.type, 'Cache-Control': 'no-cache', 'X-Motif-Cache': 'stale' },
          });
        }
        logger.error('cover', 'image proxy failed', { url: target.slice(0, 200), error: lastError });
        return new Response('Image unavailable', { status: 502, headers: cors });
      }

      // ---- 音频请求（无 Range，整首读取）：也走同一份磁盘缓存 ----
      // 人声分离会 fetch 整首音频；顺便把缓存填好，之后切到代理播放 / 拖动进度都不用再等下载整首。
      const rangeHeader = request.headers.get('range');
      if (!isImage && !rangeHeader && request.method === 'GET') {
        try {
          const key = audioCacheKey(target);
          const cached = await ensureAudioCached(target, headers, key);
          const body = fs.readFileSync(cached.file);
          return new Response(body, {
            status: 200,
            statusText: 'OK',
            headers: {
              ...cors,
              'Content-Type': cached.type || 'application/octet-stream',
              'Content-Length': String(body.length),
              'Accept-Ranges': 'bytes',
            },
          });
        } catch (e) {
          logger.warn('audio', 'full audio cache failed', {
            url: target.slice(0, 180),
            error: e && e.message ? e.message : String(e),
          });
          return new Response('Audio unavailable', { status: 502, headers: cors });
        }
      }
      // ---- 音频 Range 请求：从本地缓存按字节精确返回 206 ----
      if (!isImage && rangeHeader) {
        const key = audioCacheKey(target);
        let cached;
        try {
          cached = await ensureAudioCached(target, headers, key);
        } catch (e) {
          logger.warn('audio', 'cache download failed', {
            url: target.slice(0, 180),
            error: e && e.message ? e.message : String(e),
          });
          return new Response('Audio unavailable', { status: 502, headers: cors });
        }
        const size = cached.size;
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
        let start = 0;
        let end = size - 1;
        if (m) {
          if (m[1] === '') {
            const suffix = Number(m[2]) || 0;
            start = suffix > 0 ? Math.max(0, size - suffix) : size;
          } else {
            start = Number(m[1]);
            if (m[2] !== '') end = Math.min(Number(m[2]), size - 1);
          }
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
          return new Response(null, { status: 416, headers: { ...cors, 'Content-Range': `bytes */${size}` } });
        }
        const len = end - start + 1;
        let buf;
        try {
          const fd = fs.openSync(cached.file, 'r');
          try {
            buf = Buffer.allocUnsafe(len);
            let offset = 0;
            while (offset < len) {
              const n = fs.readSync(fd, buf, offset, len - offset, start + offset);
              if (n <= 0) break;
              offset += n;
            }
            if (offset !== len) throw new Error('short read');
          } finally {
            fs.closeSync(fd);
          }
        } catch (e) {
          logger.warn('audio', 'cache read failed', { url: target.slice(0, 180), error: e && e.message ? e.message : String(e) });
          return new Response('Audio unavailable', { status: 502, headers: cors });
        }
        const outHeaders = {
          ...cors,
          'Content-Type': cached.type || 'application/octet-stream',
          'Content-Length': String(len),
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Accept-Ranges': 'bytes',
        };
        return new Response(buf, { status: 206, statusText: 'Partial Content', headers: outHeaders });
      }
      if (rangeHeader) headers.Range = rangeHeader;
      const upstream = await net.fetch(target, { headers, method: request.method === 'HEAD' ? 'HEAD' : 'GET' });
      if (upstream.status >= 400) {
        logger.warn(isImage ? 'cover' : 'audio', 'upstream error', { url: target.slice(0, 200), status: upstream.status, range: rangeHeader || '' });
      }
      const respHeaders = new Headers();
      upstream.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'access-control-allow-origin') return;
        respHeaders.set(key, value);
      });
      Object.entries(cors).forEach(([k, v]) => respHeaders.set(k, v));
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: respHeaders,
      });
    } catch (e) {
      logger.error('kgmedia', 'proxy exception', { url: request.url.slice(0, 160), error: e && e.message ? e.message : String(e) });
      return new Response('Proxy error', { status: 502, headers: cors });
    }
  });

  createWindow();
  startSmtcHelper();
  createTray();
  registerGlobalMediaKeys(true);
  // 启动后在后台加载一次 AI 分离模型（已下载时），整个进程生命周期内复用
  setTimeout(() => {
    warmupVocalEngine().catch(() => undefined);
  }, 1200);
  try {
    screen.on('display-metrics-changed', positionTaskbarWindow);
    screen.on('display-added', positionTaskbarWindow);
    screen.on('display-removed', positionTaskbarWindow);
  } catch (e) {
    /* ignore */
  }
  app.on('before-quit', () => {
    isQuitting = true;
    saveMainWindowStateNow();
    stopSmtcHelper();
  });
  try {
    powerMonitor.on('shutdown', () => {
      isQuitting = true;
    });
  } catch (e) {
    /* ignore */
  }
  app.on('will-quit', () => {
    try {
      globalShortcut.unregisterAll();
    } catch (e) {
      /* ignore */
    }
    try {
      if (tray && !tray.isDestroyed()) tray.destroy();
    } catch (e) {
      /* ignore */
    }
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
