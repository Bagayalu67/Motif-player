/**
 * Worker thread that runs MDX-Net inference off the main/renderer threads.
 * Messages in:  { type:'run', jobId, cacheKey, modelPath, left, right, sampleRate }
 *               { type:'cancel', jobId }
 * Messages out: { type:'progress', jobId, cacheKey, progress }
 *               { type:'result', jobId, cacheKey, samples, vocals }  (Int16 interleaved L,R)
 *               { type:'cancelled', jobId, cacheKey } / { type:'error', ... }
 */
const { parentPort } = require('worker_threads');
const engine = require('./vocal-engine.cjs');

const cancelled = new Set();

parentPort.on('message', async (msg) => {
  if (!msg) return;
  if (msg.type === 'cancel') {
    cancelled.add(msg.jobId);
    return;
  }
  if (msg.type === 'warmup') {
    const t0 = Date.now();
    try {
      await engine.prepareSession({ modelPath: msg.modelPath });
      parentPort.postMessage({ type: 'warmup-done', requestId: msg.requestId, ok: true, ms: Date.now() - t0, provider: engine.getActiveProvider() });
    } catch (e) {
      parentPort.postMessage({
        type: 'warmup-done',
        requestId: msg.requestId,
        ok: false,
        ms: Date.now() - t0,
        message: e && e.message ? e.message : String(e),
      });
    }
    return;
  }
  if (msg.type !== 'run') return;
  const { jobId, cacheKey } = msg;
  try {
    const res = await engine.separateVocals({
      modelPath: msg.modelPath,
      left: new Float32Array(msg.left),
      right: new Float32Array(msg.right),
      sampleRate: msg.sampleRate,
      onProgress: (p) => parentPort.postMessage({ type: 'progress', jobId, cacheKey, progress: p }),
      isCancelled: () => cancelled.has(jobId),
    });
    if (res.cancelled) {
      parentPort.postMessage({ type: 'cancelled', jobId, cacheKey });
      return;
    }
    const int16 = engine.interleaveToInt16(res.vocalsL, res.vocalsR);
    parentPort.postMessage({ type: 'result', jobId, cacheKey, samples: res.samples, vocals: int16.buffer }, [int16.buffer]);
  } catch (e) {
    parentPort.postMessage({ type: 'error', jobId, cacheKey, message: e && e.message ? e.message : String(e) });
  } finally {
    cancelled.delete(jobId);
  }
});
