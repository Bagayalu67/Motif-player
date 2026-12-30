/**
 * Hosts KuGou's Tencent captcha (安全验证) inside a modal BrowserWindow and
 * resolves with { ok, ticket, randstr } (or { ok: false, error }) once finished.
 */
const path = require('path');

function createCaptchaController({ ipcMain, BrowserWindow, shell, getParentWindow, debug = false }) {
  function openCaptchaWindow(appid) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      let win = null;
      const parent = getParentWindow ? getParentWindow() : null;

      const cleanup = () => {
        ipcMain.removeListener('kg:captcha-result', onResult);
        if (timer) clearTimeout(timer);
      };
      const finish = (result) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (win && !win.isDestroyed()) win.close();
        resolve(result);
      };
      const onResult = (event, payload) => {
        if (!win || event.sender !== win.webContents) return;
        const data = payload || {};
        if (data.ret === 0 && data.ticket && data.randstr) {
          finish({ ok: true, ticket: String(data.ticket), randstr: String(data.randstr) });
        } else {
          finish({ ok: false, ret: Number(data.ret ?? -1), error: data.error || '已取消安全验证' });
        }
      };

      win = new BrowserWindow({
        width: 440,
        height: 610,
        parent: parent || undefined,
        modal: Boolean(parent),
        resizable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        show: false,
        title: '安全验证 · 酷狗',
        backgroundColor: '#ffffff',
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, 'captcha-preload.cjs'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
        },
      });

      ipcMain.on('kg:captcha-result', onResult);
      timer = setTimeout(() => finish({ ok: false, error: '安全验证超时，请重试' }), 180000);

      win.on('closed', () => finish({ ok: false, error: '已取消安全验证' }));
      win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
        return { action: 'deny' };
      });
      if (debug) {
        win.webContents.on('console-message', (_e, level, message, line) => {
          if (level >= 2) console.log('[captcha]', message, line);
        });
      }
      win.once('ready-to-show', () => win.show());
      win.loadFile(path.join(__dirname, 'captcha.html'), { query: { appid: String(appid || '') } });
    });
  }

  ipcMain.handle('kg:captcha', async (_event, payload) => {
    const appid = String(payload?.appid || '').trim();
    if (!appid) return { ok: false, error: '缺少安全验证参数' };
    try {
      return await openCaptchaWindow(appid);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '安全验证窗口打开失败' };
    }
  });

  return { openCaptchaWindow };
}

module.exports = { createCaptchaController };
