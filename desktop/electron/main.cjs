/**
 * Electron 主进程入口：只负责 app 生命周期、协议注册、主窗口创建与各领域模块的装配。
 * 各领域实现分别位于：
 *   - window-state.cjs        主窗口位置/大小记忆
 *   - windows/*.cjs           桌面歌词 / 迷你播放器 / 状态栏歌词 子窗口
 *   - system/*.cjs            托盘、SMTC 媒体控件、任务栏缩略图按钮与跳转列表
 *   - ipc/*.cjs               vocal / cloud / kugou / download / misc 的 IPC 注册
 *   - local-music.cjs         本地音乐扫描、CUE 分轨、文件夹监听、localmedia 协议
 *   - media-proxy.cjs         kgmedia 代理协议与图片/音频磁盘缓存
 *   - kugou-bridge.cjs        上游接口桥接（缓存、重试、合并、指标）
 */
const { app, BrowserWindow, ipcMain, shell, protocol, net, Menu, clipboard, screen, Tray, nativeImage, dialog, globalShortcut, powerMonitor, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const { createBridge } = require('./kugou-bridge.cjs');
const { createCaptchaController } = require('./captcha-window.cjs');
const logger = require('./logger.cjs');
const vocalEngine = require('./vocal-engine.cjs');
const { createWindowState } = require('./window-state.cjs');
const { createLyricsController } = require('./windows/lyrics-window.cjs');
const { createMiniController } = require('./windows/mini-window.cjs');
const { createTaskbarController } = require('./windows/taskbar-window.cjs');
const { createTrayController } = require('./system/tray.cjs');
const { createSmtcController } = require('./system/smtc.cjs');
const { createThumbarController } = require('./system/thumbar.cjs');
const { createMediaProxy } = require('./media-proxy.cjs');
const { createLocalMusic } = require('./local-music.cjs');
const { registerDownloadIpc } = require('./ipc/download.cjs');
const { registerVocalIpc } = require('./ipc/vocal.cjs');
const { registerCloudIpc } = require('./ipc/cloud.cjs');
const { registerMiscIpc } = require('./ipc/misc.cjs');
const { registerKugouIpc } = require('./ipc/kugou.cjs');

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
let isQuitting = false;
let minimizeToTray = true;
let trayHintShown = false;
/** 全屏状态由系统原生 enter-full-screen / leave-full-screen 事件同步 */
let fullscreenMode = false;
let mainAlwaysOnTop = false;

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

function getBridge() {
  if (!bridge) bridge = createBridge({ serverRoot: getServerRoot(), userDataDir: app.getPath('userData') });
  return bridge;
}

function activeWindow() {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

function showMainWindow() {
  const win = activeWindow();
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}

// ---------------- 领域模块装配 ----------------
const windowState = createWindowState({ app, screen, ipcMain, getMainWindow: () => mainWindow });

let trayController = null;
const lyrics = createLyricsController({
  app,
  ipcMain,
  BrowserWindow,
  screen,
  logger,
  isDev,
  getMainWindow: () => mainWindow,
  showMainWindow,
  onUiChange: () => {
    if (trayController) trayController.updateMenu();
  },
});
const mini = createMiniController({
  app,
  ipcMain,
  BrowserWindow,
  screen,
  logger,
  isDev,
  getMainWindow: () => mainWindow,
  showMainWindow,
  getWorkArea: windowState.getWorkArea,
});
const taskbar = createTaskbarController({
  app,
  ipcMain,
  BrowserWindow,
  screen,
  logger,
  isDev,
  getMainWindow: () => mainWindow,
  showMainWindow,
  isFullscreen: () => fullscreenMode,
});
const smtc = createSmtcController({
  app,
  ipcMain,
  globalShortcut,
  logger,
  spawn,
  getMainWindow: () => mainWindow,
  getIsQuitting: () => isQuitting,
});
const thumbar = createThumbarController({ app, ipcMain, nativeImage, logger, getMainWindow: () => mainWindow });
trayController = createTrayController({
  app,
  Tray,
  Menu,
  nativeImage,
  logger,
  getMainWindow: () => mainWindow,
  showMainWindow,
  createMiniWindow: () => mini.createWindow(),
  lyrics,
  setIsQuitting: (value) => {
    isQuitting = Boolean(value);
  },
});

const { resolveDownloadDir, sanitizeFileName } = registerDownloadIpc({
  ipcMain,
  net,
  dialog,
  shell,
  app,
  logger,
  getMainWindow: () => mainWindow,
});

// 本地音乐扫描需要复用下载目录解析（下载目录里的歌也会入库）
const localMusic = createLocalMusic({
  app,
  ipcMain,
  dialog,
  logger,
  getMainWindow: () => mainWindow,
  resolveDownloadDir,
});
const mediaProxy = createMediaProxy({ app, net, logger });

const { warmupVocalEngine } = registerVocalIpc({ app, ipcMain, net, logger, vocalEngine });
registerKugouIpc({ ipcMain, logger, getBridge });
registerCloudIpc({
  ipcMain,
  dialog,
  logger,
  getMainWindow: () => mainWindow,
  getBridge,
  parseLocalMusicFileName: localMusic.parseLocalMusicFileName,
});
registerMiscIpc({
  app,
  ipcMain,
  shell,
  clipboard,
  nativeImage,
  dialog,
  logger,
  getMainWindow: () => mainWindow,
  sanitizeFileName,
});
createCaptchaController({
  ipcMain,
  BrowserWindow,
  shell,
  getParentWindow: () => mainWindow,
  debug: process.env.SONIFY_DEBUG === '1',
});

// 应用级设置与播放状态（需要同时驱动托盘 / SMTC，放在装配层统一转发）
ipcMain.handle('app:set-minimize-to-tray', (_event, enabled) => {
  minimizeToTray = Boolean(enabled);
  return minimizeToTray;
});
ipcMain.handle('window:set-always-on-top', (_event, enabled) => {
  mainAlwaysOnTop = Boolean(enabled);
  const win = activeWindow();
  if (win && !fullscreenMode) win.setAlwaysOnTop(mainAlwaysOnTop);
  return mainAlwaysOnTop;
});
ipcMain.on('app:playback-state', (_event, state) => {
  trayController.setPlaybackState(state);
  smtc.setState(state);
});

function createWindow() {
  const { loadWindowState, fitBoundsToWorkArea, saveMainWindowStateNow, scheduleMainWindowStateSave } = windowState;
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
  mainWindow.on('blur', () => taskbar.raise());
  mainWindow.on('enter-full-screen', () => {
    // 原生全屏事件（包含 F11 / toggleFullscreen 与系统快捷键触发）同步全屏状态
    if (!fullscreenMode) {
      fullscreenMode = true;
      taskbar.suspendForFullscreen();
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
      taskbar.resumeFromFullscreen();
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
    if (isQuitting || isShot || !minimizeToTray || !trayController.hasTray()) return;
    e.preventDefault();
    mainWindow.hide();
    if (!trayHintShown) {
      trayHintShown = true;
      trayController.showBalloon();
      logger.info('tray', 'main window hidden to tray');
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    fullscreenMode = false;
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
        const lw = lyrics.getWindow();
        if (lw && !lw.isDestroyed()) {
          const img = await lw.webContents.capturePage();
          const file = outFile.replace(/\.png$/i, `-lyric${++snapIndex}.png`);
          fs.writeFileSync(file, img.toPNG());
          console.log('[shot] saved', file);
        }
        continue;
      }
      if (step === 'snapmini') {
        const mw = mini.getWindow();
        if (mw && !mw.isDestroyed()) {
          const img = await mw.webContents.capturePage();
          const file = outFile.replace(/\.png$/i, `-mini${++snapIndex}.png`);
          fs.writeFileSync(file, img.toPNG());
          console.log('[shot] saved', file);
        } else {
          console.log('[shot] mini window not open');
        }
        continue;
      }
      if (step === 'snapbar') {
        const bw = taskbar.getWindow();
        if (bw && !bw.isDestroyed()) {
          const img = await bw.webContents.capturePage();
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
        const bw = taskbar.getWindow();
        if (bw && !bw.isDestroyed()) {
          const result = await bw.webContents.executeJavaScript(step.slice(6)).catch((e) => String(e));
          console.log('[barjs]', JSON.stringify(result));
        } else {
          console.log('[barjs] taskbar window not open');
        }
        await wait(400);
        continue;
      }
      if (step.startsWith('barclick:')) {
        const bw = taskbar.getWindow();
        if (bw && !bw.isDestroyed()) {
          const [x, y] = step.slice(9).split(',').map(Number);
          const wc = bw.webContents;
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

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  mediaProxy.pruneImageCache();

  // localmedia://audio/?path=...  → 本地音频文件（Range / CORS，供播放器与 WebAudio 使用）
  // localmedia://image/?path=...  → 内嵌封面缓存图片
  protocol.handle('localmedia', localMusic.handleMediaRequest);

  // kgmedia://audio/?url=...  → audio streams (Range supported, CORS enabled for WebAudio EQ)
  // kgmedia://image/?url=...  → artwork proxy (adds Referer/UA so hotlink-protected covers still load)
  protocol.handle('kgmedia', mediaProxy.handleRequest);

  createWindow();
  thumbar.setupJumpList();
  const bootCmd = thumbar.startupPlayerCommand(process.argv);
  if (bootCmd && mainWindow) {
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('player:command', bootCmd);
      }, 900);
    });
  }
  smtc.start();
  trayController.createTray();
  smtc.registerGlobalMediaKeys(true);
  // 启动后在后台加载一次 AI 分离模型（已下载时），整个进程生命周期内复用
  setTimeout(() => {
    warmupVocalEngine().catch(() => undefined);
  }, 1200);
  try {
    screen.on('display-metrics-changed', taskbar.position);
    screen.on('display-added', taskbar.position);
    screen.on('display-removed', taskbar.position);
  } catch (e) {
    /* ignore */
  }
  app.on('before-quit', () => {
    isQuitting = true;
    windowState.saveMainWindowStateNow();
    smtc.stop();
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
    trayController.destroy();
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
