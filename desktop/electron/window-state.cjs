/**
 * 主窗口位置 / 大小记忆（设置 → 桌面集成 → 记住窗口位置和大小）。
 * 状态保存在 <userData>/window-state.json：{ enabled, bounds:{x,y,width,height}, maximized }
 * 拖动 / 缩放结束与退出前都会防抖落盘；保存的位置会校验是否仍落在某块屏幕工作区内。
 */
const fs = require('fs');
const path = require('path');
const { writeFileAtomicSync } = require('./lib/fs-util.cjs');
const { fitBoundsIntoWorkAreas } = require('./lib/window-bounds.cjs');

function createWindowState({ app, screen, ipcMain, getMainWindow }) {
  let rememberWindowBounds = true;
  let saveTimer = null;

  function stateFile() {
    return path.join(app.getPath('userData'), 'window-state.json');
  }

  function getWorkArea(win) {
    try {
      const display = screen.getDisplayMatching(win.getBounds());
      return display.workArea;
    } catch (e) {
      return { x: 0, y: 0, width: 1360, height: 860 };
    }
  }

  function loadWindowState() {
    try {
      const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf-8'));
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
      const primary = screen.getPrimaryDisplay().workArea;
      return fitBoundsIntoWorkAreas(
        bounds,
        displays.map((d) => d.workArea),
        primary
      );
    } catch (e) {
      return bounds;
    }
  }

  function writeWindowState(state) {
    const json = JSON.stringify(state, null, 2);
    try {
      writeFileAtomicSync(stateFile(), json);
    } catch (e) {
      try {
        fs.writeFileSync(stateFile(), json);
      } catch (err) {
        /* ignore */
      }
    }
  }

  function saveMainWindowStateNow() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!rememberWindowBounds) return;
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return;
    try {
      const b = win.getNormalBounds();
      if (!b || b.width < 200 || b.height < 200) return;
      writeWindowState({
        enabled: true,
        bounds: { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) },
        maximized: win.isMaximized(),
      });
    } catch (e) {
      /* ignore */
    }
  }

  function scheduleMainWindowStateSave(delay = 350) {
    if (!rememberWindowBounds) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveMainWindowStateNow, delay);
  }

  ipcMain.handle('window:set-remember-bounds', (_event, enabled) => {
    const wasEnabled = rememberWindowBounds;
    rememberWindowBounds = Boolean(enabled);
    if (rememberWindowBounds) {
      // 只有从「关闭」切回「开启」时才立刻记录当前窗口（启动时的重复同步不覆盖尚未恢复的状态）
      if (!wasEnabled) saveMainWindowStateNow();
    } else {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      writeWindowState({ enabled: false, bounds: null, maximized: false });
    }
    return rememberWindowBounds;
  });

  return {
    getWorkArea,
    loadWindowState,
    fitBoundsToWorkArea,
    saveMainWindowStateNow,
    scheduleMainWindowStateSave,
  };
}

module.exports = { createWindowState };
