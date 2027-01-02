/**
 * 状态栏歌词窗口（浮在 Windows 任务栏条带内的紧凑歌词条）：
 * 位置跟随任务栏高度与所在显示器，持续置顶防被任务栏盖住，全屏时自动隐藏、退出全屏恢复。
 */
const fs = require('fs');
const path = require('path');

function createTaskbarController(deps) {
  const { app, ipcMain, BrowserWindow, screen, logger } = deps;
  const getMainWindow = deps.getMainWindow;
  let taskbarWin = null;
  let taskbarState = null;
  let taskbarTopTimer = null;
  /** 全屏时任务栏被隐藏，状态栏歌词窗口也随之停靠隐藏；退出全屏后恢复显示 */
  let taskbarSuspendedByFullscreen = false;
  const sendToMain = (channel, ...args) => {
    const w = getMainWindow();
    if (!w || w.isDestroyed()) return;
    try {
      w.webContents.send(channel, ...args);
    } catch (e) {
      /* ignore */
    }
  };
// 紧凑设计：高度跟随系统任务栏高度，整个模块严格落在任务栏条带内（不再向上溢出遮挡应用内容）
const TASKBAR_WIDGET_W = 360;
const TASKBAR_WIDGET_FALLBACK_H = 44;

function getTaskbarMetrics() {
  try {
    const main = getMainWindow();
    const ref = main && !main.isDestroyed() ? main.getBounds() : null;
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
  if (deps.isFullscreen()) return;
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
    if (deps.isFullscreen()) {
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
  const iconFile = path.join(__dirname, '..', '..', 'build', 'icon.png');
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
      preload: path.join(__dirname, '..', 'preload.cjs'),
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
    if (deps.isFullscreen()) {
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
      sendToMain('taskbar:window-closed');
    } catch (e) {
      /* ignore */
    }
  });
  if (deps.isDev) {
    taskbarWin.loadURL(`${process.env.VITE_DEV_SERVER_URL}?win=taskbar`);
  } else {
    taskbarWin.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), { query: { win: 'taskbar' } });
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
    deps.showMainWindow();
    return;
  }
  if (command === 'close') {
    if (taskbarWin && !taskbarWin.isDestroyed()) taskbarWin.close();
    return;
  }
  try {
    sendToMain('taskbar:command', command);
  } catch (e) {
    /* ignore */
  }
});

  return {
    createWindow: createTaskbarWindow,
    getWindow: () => taskbarWin,
    position: positionTaskbarWindow,
    raise: raiseTaskbarWindow,
    suspendForFullscreen: suspendTaskbarForFullscreen,
    resumeFromFullscreen: resumeTaskbarFromFullscreen,
    isOpen: () => Boolean(taskbarWin && !taskbarWin.isDestroyed()),
  };
}

module.exports = { createTaskbarController };
