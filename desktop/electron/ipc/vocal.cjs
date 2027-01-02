/**
 * 人声 / 伴奏分离（MDX-Net ONNX）的 IPC 与任务调度：
 * - vocal:separate / vocal:cancel / vocal:cache-get / vocal:status
 * - 单任务串行队列 + 常驻 Worker（vocal-worker.cjs）复用已加载的 ONNX 会话
 * - 模型按需下载（镜像回退 + SHA-256 校验 + 进度回传），分离结果按 cacheKey 磁盘 LRU 缓存
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');

function registerVocalIpc({ app, ipcMain, net, logger, vocalEngine, Worker: WorkerCtor }) {
  const WorkerClass = WorkerCtor || Worker;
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
async function writeVocalCache(cacheKey, pcmBuffer) {
  try {
    const dir = vocalCacheDir();
    await fs.promises.mkdir(dir, { recursive: true });
    const target = vocalCachePath(cacheKey);
    const tmp = `${target}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, pcmBuffer);
    await fs.promises.rename(tmp, target);
    // 写入后按 mtime 做 LRU 清理：最多保留 VOCAL_CACHE_LIMIT 个，且总量不超过 VOCAL_CACHE_MAX_BYTES
    const names = (await fs.promises.readdir(dir)).filter((name) => name.endsWith('.i16'));
    const entries = [];
    for (const name of names) {
      try {
        const full = path.join(dir, name);
        const st = await fs.promises.stat(full);
        entries.push({ file: full, mtime: st.mtimeMs, size: st.size, name });
      } catch (e) {
        /* 文件可能在列目录与 stat 之间被清理 */
      }
    }
    entries.sort((a, b) => b.mtime - a.mtime);
    let total = 0;
    const newest = path.basename(target);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      total += entry.size;
      const tooMany = i >= VOCAL_CACHE_LIMIT;
      const tooBig = total > VOCAL_CACHE_MAX_BYTES && entry.name !== newest;
      if (tooMany || tooBig) {
        try {
          await fs.promises.unlink(entry.file);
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
  const worker = new WorkerClass(path.join(__dirname, '..', 'vocal-worker.cjs'));
  vocalWorker = worker;
  worker.on('message', async (msg) => {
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
      await writeVocalCache(job.cacheKey, buf);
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
    const buf = await fs.promises.readFile(file);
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

  return { warmupVocalEngine };
}

module.exports = { registerVocalIpc };
