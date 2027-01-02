/**
 * 迷你播放器窗口（无边框小窗，置顶悬浮在桌面右下角）及 mini-win:* IPC。
 */
const fs = require('fs');
const path = require('path');

function createMiniController(deps) {
  const { app, ipcMain, BrowserWindow, screen, logger } = deps;
  const getMainWindow = deps.getMainWindow;
  let miniWin = null;
  let miniState = null;
  const sendToMain = (channel, ...args) => {
    const w = getMainWindow();
    if (!w || w.isDestroyed()) return;
    try {
      w.webContents.send(channel, ...args);
    } catch (e) {
      /* ignore */
    }
  };
function createMiniWindow() {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.show();
    return miniWin;
  }
  const main = getMainWindow();
  const wa = main && !main.isDestroyed() ? deps.getWorkArea(main) : screen.getPrimaryDisplay().workArea;
  const width = 360;
  const height = 108;
  const iconFile = path.join(__dirname, '..', '..', 'build', 'icon.png');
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
      preload: path.join(__dirname, '..', 'preload.cjs'),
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
      sendToMain('mini:window-closed');
    } catch (e) {
      /* ignore */
    }
  });
  if (deps.isDev) {
    miniWin.loadURL(`${process.env.VITE_DEV_SERVER_URL}?win=mini`);
  } else {
    miniWin.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), { query: { win: 'mini' } });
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
    deps.showMainWindow();
    return;
  }
  if (command === 'close') {
    if (miniWin && !miniWin.isDestroyed()) miniWin.close();
    return;
  }
  try {
    sendToMain('mini:command', command);
  } catch (e) {
    /* ignore */
  }
});

  return {
    createWindow: createMiniWindow,
    getWindow: () => miniWin,
    isOpen: () => Boolean(miniWin && !miniWin.isDestroyed()),
  };
}

module.exports = { createMiniController };
