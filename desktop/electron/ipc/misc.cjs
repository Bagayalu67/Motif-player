/**
 * 通用 IPC：主窗口按钮 / 全屏切换、外链打开、剪贴板读写、渲染端日志转发、UI 缩放、听歌统计分享图保存。
 */
const fs = require('fs');
const path = require('path');

function registerMiscIpc(deps) {
  const { app, ipcMain, shell, clipboard, nativeImage, dialog, logger } = deps;
  const getMainWindow = deps.getMainWindow;
  const sanitizeFileName = deps.sanitizeFileName;

  const currentWindow = () => {
    const win = getMainWindow();
    return win && !win.isDestroyed() ? win : null;
  };

  // 应用内窗口按钮只调用系统窗口能力，不拦截系统动画也不做任何自绘过渡
  ipcMain.on('window:minimize', () => {
    const win = currentWindow();
    if (win) win.minimize();
  });
  ipcMain.handle('window:toggle-maximize', () => {
    const win = currentWindow();
    if (!win) return false;
    const next = !win.isMaximized();
    if (next) win.maximize();
    else win.unmaximize();
    return next;
  });
  ipcMain.on('window:close', () => {
    const win = currentWindow();
    if (win) win.close();
  });
  ipcMain.handle('window:is-fullscreen', () => {
    const win = currentWindow();
    return Boolean(win && win.isFullScreen());
  });
  ipcMain.handle('window:is-maximized', () => {
    const win = currentWindow();
    return Boolean(win && win.isMaximized());
  });
  ipcMain.handle('window:toggle-fullscreen', () => {
    const win = currentWindow();
    if (!win) return false;
    const next = !win.isFullScreen();
    win.setFullScreen(next);
    return next;
  });
  ipcMain.handle('window:set-ui-scale', (_event, scale) => {
    const z = Math.min(1.25, Math.max(0.8, Number(scale) || 1));
    try {
      const win = currentWindow();
      if (win) win.webContents.setZoomFactor(z);
    } catch (e) {
      /* ignore */
    }
    return z;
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
      const res = await dialog.showSaveDialog(currentWindow() || undefined, {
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
}

module.exports = { registerMiscIpc };
