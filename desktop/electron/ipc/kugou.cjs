/**
 * 酷狗接口桥接的 IPC 入口（kg:invoke / kg:stats / kg:clear-cache / kg:device）。
 * 桥接实例懒创建：第一次请求接口时才加载 /server 下的模块，避免拖慢启动。
 */
function registerKugouIpc({ ipcMain, logger, getBridge }) {
  ipcMain.handle('kg:invoke', async (_event, payload) => {
    const { route, params, cookie } = payload || {};
    if (!route) return { status: 400, body: { status: 0, msg: 'Missing route' }, cookies: {} };
    const bridge = getBridge();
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

  ipcMain.handle('kg:stats', async () => {
    const bridge = getBridge();
    return bridge.getStats ? bridge.getStats() : { routes: [], cacheEntries: 0, inflight: 0, uptimeMs: 0 };
  });

  ipcMain.handle('kg:clear-cache', async () => {
    const bridge = getBridge();
    return bridge.clearCache ? bridge.clearCache() : false;
  });

  ipcMain.handle('kg:device', async () => {
    const bridge = getBridge();
    await bridge.ensureReady();
    return bridge.getDevice();
  });
}

module.exports = { registerKugouIpc };
