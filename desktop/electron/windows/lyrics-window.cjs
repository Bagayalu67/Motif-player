/**
 * 桌面歌词窗口（置顶悬浮歌词）：窗口生命周期、位置/模式/锁定/鼠标穿透配置持久化，以及 lyrics-win:* IPC。
 */
const fs = require('fs');
const path = require('path');

function createLyricsController(deps) {
  const { app, ipcMain, BrowserWindow, screen, logger } = deps;
  const getMainWindow = deps.getMainWindow;
  const sendToMain = (channel, ...args) => {
    const w = getMainWindow();
    if (!w || w.isDestroyed()) return;
    try {
      w.webContents.send(channel, ...args);
    } catch (e) {
      /* ignore */
    }
  };
  const notifyUi = () => {
    if (deps.onUiChange) deps.onUiChange();
  };
let lyricConfig = null;
let lyricBoundsTimer = null;
let lyricWin = null;
let lyricState = null;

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
    sendToMain('lyrics:config', cfg);
  } catch (e) {
    /* ignore */
  }
  notifyUi();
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
  const iconFile = path.join(__dirname, '..', '..', 'build', 'icon.png');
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
      preload: path.join(__dirname, '..', 'preload.cjs'),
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
    notifyUi();
    try {
      sendToMain('lyrics:window-closed');
    } catch (e) {
      /* ignore */
    }
  });
  if (deps.isDev) {
    lyricWin.loadURL(`${process.env.VITE_DEV_SERVER_URL}?win=lyrics`);
  } else {
    lyricWin.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), { query: { win: 'lyrics' } });
  }
  logger.info('lyrics', 'desktop lyrics window opened');
  return lyricWin;
}

function toggle() {
  if (lyricWin && !lyricWin.isDestroyed()) {
    lyricWin.close();
    notifyUi();
    return false;
  }
  createLyricsWindow();
  notifyUi();
  return true;
}

function close() {
  if (lyricWin && !lyricWin.isDestroyed()) lyricWin.close();
}

ipcMain.handle('lyrics-win:toggle', () => toggle());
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
  if (command === 'open-settings') deps.showMainWindow();
  try {
    sendToMain('lyrics:command', command);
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

  return {
    createWindow: createLyricsWindow,
    getWindow: () => lyricWin,
    toggle,
    close,
    isOpen: () => Boolean(lyricWin && !lyricWin.isDestroyed()),
    getConfig: getLyricConfig,
    applyConfig: applyLyricConfig,
  };
}

module.exports = { createLyricsController };
