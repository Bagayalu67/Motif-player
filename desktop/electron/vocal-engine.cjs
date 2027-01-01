/**
 * MDX-Net vocal separation engine (CPU, ONNX Runtime).
 *
 * Model: Kim_Vocal_2.onnx (UVR MDX-Net) — input [1,4,3072,256] float32:
 *   4 channels = [L.re, L.im, R.re, R.im], F=3072 bins (n_fft 6144), T=256 frames (hop 1024).
 * Pipeline mirrors audio-separator's MDXSeparator:
 *   normalize peak to 0.9 -> overlap-add windowed chunks of 261120 samples
 *   -> STFT (center pad 3072) -> zero first 3 bins -> model -> iSTFT -> overlap-add -> trim.
 * The model returns the vocal stem. Instrumental is derived in the renderer as mix - vocal so
 * vocal + instrumental == original mix exactly.
 */
const fs = require('fs');
const path = require('path');

const SAMPLE_RATE = 44100;
const N_FFT = 6144;
const HOP = 1024;
const DIM_F = 3072;
const DIM_T = 256;
const TRIM = N_FFT / 2;
const CHUNK = HOP * (DIM_T - 1); // 261120
const GEN_SIZE = CHUNK - 2 * TRIM; // 254976
const M = N_FFT / 3; // 2048

const MODEL = {
  fileName: 'Kim_Vocal_2.onnx',
  bytes: 66759214,
  sha256: 'ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b',
  mirrors: [
    'https://hf-mirror.com/Politrees/UVR_resources/resolve/main/models/MDXNet/Kim_Vocal_2.onnx',
    'https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/Kim_Vocal_2.onnx',
    'https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/Kim_Vocal_2.onnx',
  ],
};

// ---------- FFT of length 6144 = 3 * 2048 (mixed radix) ----------
class FFT6144 {
  constructor() {
    this.cosM = new Float64Array(M / 2);
    this.sinM = new Float64Array(M / 2);
    for (let i = 0; i < M / 2; i++) {
      this.cosM[i] = Math.cos((2 * Math.PI * i) / M);
      this.sinM[i] = Math.sin((2 * Math.PI * i) / M);
    }
    const bits = Math.log2(M);
    this.rev = new Uint16Array(M);
    for (let i = 0; i < M; i++) {
      let x = i;
      let r = 0;
      for (let b = 0; b < bits; b++) {
        r = (r << 1) | (x & 1);
        x >>= 1;
      }
      this.rev[i] = r;
    }
    this.cN = new Float64Array(M);
    this.sN = new Float64Array(M);
    for (let k = 0; k < M; k++) {
      this.cN[k] = Math.cos((2 * Math.PI * k) / N_FFT);
      this.sN[k] = Math.sin((2 * Math.PI * k) / N_FFT);
    }
    this.w3c = Math.cos((2 * Math.PI) / 3); // -0.5
    this.w3s = Math.sin((2 * Math.PI) / 3);
    this.r0re = new Float64Array(M);
    this.r0im = new Float64Array(M);
    this.r1re = new Float64Array(M);
    this.r1im = new Float64Array(M);
    this.r2re = new Float64Array(M);
    this.r2im = new Float64Array(M);
    this.tmpRe = new Float64Array(N_FFT);
    this.tmpIm = new Float64Array(N_FFT);
  }

  fftM(re, im) {
    const rev = this.rev;
    const cosM = this.cosM;
    const sinM = this.sinM;
    for (let i = 0; i < M; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let len = 2; len <= M; len <<= 1) {
      const half = len >> 1;
      const step = M / len;
      for (let i = 0; i < M; i += len) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const wr = cosM[k];
          const wi = -sinM[k];
          const a = i + j;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  }

  forward(xr, xi, outRe, outIm) {
    const r0re = this.r0re;
    const r0im = this.r0im;
    const r1re = this.r1re;
    const r1im = this.r1im;
    const r2re = this.r2re;
    const r2im = this.r2im;
    for (let m = 0; m < M; m++) {
      r0re[m] = xr[3 * m];
      r0im[m] = xi[3 * m];
      r1re[m] = xr[3 * m + 1];
      r1im[m] = xi[3 * m + 1];
      r2re[m] = xr[3 * m + 2];
      r2im[m] = xi[3 * m + 2];
    }
    this.fftM(r0re, r0im);
    this.fftM(r1re, r1im);
    this.fftM(r2re, r2im);
    const cN = this.cN;
    const sN = this.sN;
    const w3c = this.w3c;
    const w3s = this.w3s;
    for (let k = 0; k < M; k++) {
      const c = cN[k];
      const s = sN[k];
      const c2 = c * c - s * s;
      const s2 = 2 * c * s;
      const x1r = r1re[k];
      const x1i = r1im[k];
      const t1r = c * x1r + s * x1i;
      const t1i = c * x1i - s * x1r;
      const x2r = r2re[k];
      const x2i = r2im[k];
      const t2r = c2 * x2r + s2 * x2i;
      const t2i = c2 * x2i - s2 * x2r;
      const t0r = r0re[k];
      const t0i = r0im[k];
      outRe[k] = t0r + t1r + t2r;
      outIm[k] = t0i + t1i + t2i;
      const ur = w3c * t1r + w3s * t1i;
      const ui = w3c * t1i - w3s * t1r;
      const vr = w3c * t2r - w3s * t2i;
      const vi = w3c * t2i + w3s * t2r;
      outRe[k + M] = t0r + ur + vr;
      outIm[k + M] = t0i + ui + vi;
      const ur2 = w3c * t1r - w3s * t1i;
      const ui2 = w3c * t1i + w3s * t1r;
      const vr2 = w3c * t2r + w3s * t2i;
      const vi2 = w3c * t2i - w3s * t2r;
      outRe[k + 2 * M] = t0r + ur2 + vr2;
      outIm[k + 2 * M] = t0i + ui2 + vi2;
    }
  }

  inverse(xr, xi, outRe, outIm) {
    const tr = this.tmpRe;
    const ti = this.tmpIm;
    for (let i = 0; i < N_FFT; i++) {
      tr[i] = xr[i];
      ti[i] = -xi[i];
    }
    this.forward(tr, ti, outRe, outIm);
    const inv = 1 / N_FFT;
    for (let i = 0; i < N_FFT; i++) {
      outRe[i] *= inv;
      outIm[i] = -outIm[i] * inv;
    }
  }
}

function buildDsp() {
  const fft = new FFT6144();
  const hann = new Float64Array(N_FFT);
  for (let n = 0; n < N_FFT; n++) hann[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N_FFT);
  const bufRe = new Float64Array(N_FFT);
  const bufIm = new Float64Array(N_FFT);
  const outRe = new Float64Array(N_FFT);
  const outIm = new Float64Array(N_FFT);
  const env = new Float64Array(CHUNK);

  // input: planar Float32Array L,R length CHUNK; out: Float32Array(4*DIM_F*DIM_T)
  function stft(L, R, out) {
    for (let ch = 0; ch < 2; ch++) {
      const src = ch === 0 ? L : R;
      const baseRe = ch * 2 * DIM_F * DIM_T;
      const baseIm = (ch * 2 + 1) * DIM_F * DIM_T;
      for (let t = 0; t < DIM_T; t++) {
        for (let k = 0; k < N_FFT; k++) {
          const idx = t * HOP + k - TRIM;
          bufRe[k] = idx >= 0 && idx < CHUNK ? src[idx] * hann[k] : 0;
          bufIm[k] = 0;
        }
        fft.forward(bufRe, bufIm, outRe, outIm);
        for (let f = 0; f < DIM_F; f++) {
          out[baseRe + f * DIM_T + t] = outRe[f];
          out[baseIm + f * DIM_T + t] = outIm[f];
        }
      }
    }
  }

  // input: Float32Array(4*DIM_F*DIM_T); out: planar L,R length CHUNK
  function istft(inp, outL, outR) {
    for (let ch = 0; ch < 2; ch++) {
      const dst = ch === 0 ? outL : outR;
      dst.fill(0);
      env.fill(0);
      const baseRe = ch * 2 * DIM_F * DIM_T;
      const baseIm = (ch * 2 + 1) * DIM_F * DIM_T;
      for (let t = 0; t < DIM_T; t++) {
        for (let f = 0; f < DIM_F; f++) {
          bufRe[f] = inp[baseRe + f * DIM_T + t];
          bufIm[f] = inp[baseIm + f * DIM_T + t];
        }
        // 模型只预测单边频谱 0..DIM_F-1：必须补出负频的共轭镜像（Hermitian 对称）并把 Nyquist 及以上频点清零。
        // 否则逆变换只剩单边频谱，取实部后只有一半幅度（人声只有 0.5 倍，mix - vocal 的「纯伴奏」就还残留一半人声），
        // 高半段还会残留上一次正变换的脏数据。
        bufRe[DIM_F] = 0;
        bufIm[DIM_F] = 0;
        for (let k = DIM_F + 1; k < N_FFT; k++) {
          const m = N_FFT - k;
          bufRe[k] = bufRe[m];
          bufIm[k] = -bufIm[m];
        }
        fft.inverse(bufRe, bufIm, outRe, outIm);
        const start = t * HOP - TRIM;
        for (let k = 0; k < N_FFT; k++) {
          const idx = start + k;
          if (idx >= 0 && idx < CHUNK) {
            dst[idx] += outRe[k] * hann[k];
            env[idx] += hann[k] * hann[k];
          }
        }
      }
      for (let i = 0; i < CHUNK; i++) dst[i] = env[i] > 1e-8 ? dst[i] / env[i] : 0;
    }
  }

  return { stft, istft };
}

function hanning(len) {
  const w = new Float32Array(len);
  if (len === 1) {
    w[0] = 1;
    return w;
  }
  for (let i = 0; i < len; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1));
  return w;
}

let cachedSession = null;
let cachedSessionKey = '';
let sessionPromise = null;
let sessionPromiseKey = '';
let activeProvider = 'cpu';
let forceCpu = false;

function normalizeProvider() {
  const forced = String(process.env.MOTIFY_VOCAL_EP || '').toLowerCase();
  if (forced === 'cpu' || forced === 'dml') return forced;
  return 'auto';
}

function providerCandidates() {
  const pref = normalizeProvider();
  if (pref === 'cpu' || forceCpu) return ['cpu'];
  if (pref === 'dml') return ['dml'];
  // Windows 自带 DirectML（随 onnxruntime-node 发布）：有独显 / 核显时比 CPU 快一个数量级，失败则回退 CPU
  return process.platform === 'win32' ? ['dml', 'cpu'] : ['cpu'];
}

function sessionOptionsFor(provider, threads) {
  if (provider === 'dml') {
    return { executionProviders: ['dml'], deviceId: 0, graphOptimizationLevel: 'all' };
  }
  return {
    executionProviders: ['cpu'],
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
    graphOptimizationLevel: 'all',
  };
}

/** 加载并常驻 ONNX 推理会话（同一模型只加载一次，后续分离直接复用） */
function getSession(ort, modelPath, threads) {
  const key = `${modelPath}|${normalizeProvider()}`;
  if (cachedSession && cachedSessionKey === key) return Promise.resolve(cachedSession);
  if (sessionPromise && sessionPromiseKey === key) return sessionPromise;
  sessionPromiseKey = key;
  const candidates = providerCandidates();
  sessionPromise = (async () => {
    let lastErr = null;
    for (const provider of candidates) {
      try {
        const sess = await ort.InferenceSession.create(modelPath, sessionOptionsFor(provider, threads));
        activeProvider = provider;
        cachedSession = sess;
        cachedSessionKey = key;
        return sess;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('onnx session create failed');
  })().finally(() => {
    if (sessionPromiseKey === key) {
      sessionPromise = null;
      sessionPromiseKey = '';
    }
  });
  return sessionPromise;
}

function getActiveProvider() {
  return activeProvider;
}

/** 预加载模型会话（应用启动时调用一次，之后一直在内存里复用直到退出） */
async function prepareSession(opts) {
  const modelPath = opts && opts.modelPath;
  if (!modelPath) throw new Error('missing model path');
  // eslint-disable-next-line global-require
  const ort = require('onnxruntime-node');
  const os = require('os');
  const threads = (opts && opts.threads) || Math.min(12, Math.max(4, Math.floor(os.cpus().length / 2)));
  let sess = await getSession(ort, modelPath, threads);
  if (activeProvider === 'dml') {
    // 预热一次推理：DirectML 会在首次执行时编译算子着色器，放到启动预加载里做，切歌后不再额外等这几秒。
    // 若预热就失败（驱动 / 显卡不支持等），直接永久回退到 CPU 会话，后续分离不受影响。
    try {
      const warmIn = new Float32Array(4 * DIM_F * DIM_T);
      await sess.run({ input: new ort.Tensor('float32', warmIn, [1, 4, DIM_F, DIM_T]) });
    } catch (e) {
      forceCpu = true;
      cachedSession = null;
      cachedSessionKey = '';
      activeProvider = 'cpu';
      sess = await getSession(ort, modelPath, threads);
    }
  }
  return sess;
}

/**
 * @param {object} opts
 * @param {string} opts.modelPath
 * @param {Float32Array} opts.left   mono/stereo left channel @44.1k
 * @param {Float32Array} opts.right  right channel @44.1k
 * @param {number} [opts.sampleRate=44100]
 * @param {number} [opts.threads]
 * @param {(p:number)=>void} [opts.onProgress]
 * @param {()=>boolean} [opts.isCancelled]
 * @returns {Promise<{cancelled?:boolean, vocalsL?:Float32Array, vocalsR?:Float32Array, samples?:number}>}
 */
async function separateVocals(opts) {
  const { modelPath, left, right, onProgress, isCancelled } = opts;
  const sampleRate = opts.sampleRate || SAMPLE_RATE;
  if (sampleRate !== SAMPLE_RATE) throw new Error(`unsupported sample rate ${sampleRate}`);
  const n = Math.min(left.length, right.length);
  if (!n) throw new Error('empty audio');
  // Lazy require so non-vocal features never pay for loading the native module.
  // eslint-disable-next-line global-require
  const ort = require('onnxruntime-node');
  const os = require('os');
  const threads = opts.threads || Math.min(12, Math.max(4, Math.floor(os.cpus().length / 2)));

  if (onProgress) onProgress(0.01);
  const sess = await getSession(ort, modelPath, threads);
  if (isCancelled && isCancelled()) return { cancelled: true };

  let peak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(left[i]);
    if (a > peak) peak = a;
    const b = Math.abs(right[i]);
    if (b > peak) peak = b;
  }
  const norm = peak > 0.9 ? 0.9 / peak : 1;
  if (!(peak > 1e-5)) {
    return { vocalsL: new Float32Array(n), vocalsR: new Float32Array(n), samples: n };
  }

  const overlap = 0.25;
  const pad = GEN_SIZE + TRIM - (n % GEN_SIZE);
  const mixLen = TRIM + n + pad;
  const mixL = new Float32Array(mixLen);
  const mixR = new Float32Array(mixLen);
  for (let i = 0; i < n; i++) {
    mixL[TRIM + i] = left[i] * norm;
    mixR[TRIM + i] = right[i] * norm;
  }
  const step = Math.floor((1 - overlap) * CHUNK);
  const resL = new Float32Array(mixLen);
  const resR = new Float32Array(mixLen);
  const div = new Float32Array(mixLen);
  // 双缓冲输入张量：GPU 还在跑上一块时，JS 线程可以先算下一块的 STFT，互不覆盖
  const inBufs = [new Float32Array(4 * DIM_F * DIM_T), new Float32Array(4 * DIM_F * DIM_T)];
  const inL = new Float32Array(CHUNK);
  const inR = new Float32Array(CHUNK);
  const outL = new Float32Array(CHUNK);
  const outR = new Float32Array(CHUNK);
  const dsp = buildDsp();
  const totalChunks = Math.ceil(mixLen / step);
  const outName = sess.outputNames[0];

  let done = 0;
  let launched = 0;
  // 当前在设备上跑的那一块（同一时刻只保留一份推理在飞，避免并发 Run 争用同一会话）
  let pending = null;

  const finalize = (pred, idx, actual) => {
    dsp.istft(pred, outL, outR);
    const win = hanning(actual);
    for (let k = 0; k < actual; k++) {
      const w = win[k];
      resL[idx + k] += outL[k] * w;
      resR[idx + k] += outR[k] * w;
      div[idx + k] += w;
    }
    done++;
    if (onProgress) onProgress(Math.min(0.99, done / totalChunks));
  };

  for (let i = 0; i < mixLen; i += step) {
    if (isCancelled && isCancelled()) {
      if (pending) await pending.promise;
      return { cancelled: true };
    }
    const end = Math.min(i + CHUNK, mixLen);
    const actual = end - i;
    const inBuf = inBufs[launched & 1];
    for (let k = 0; k < CHUNK; k++) {
      const j = i + k;
      inL[k] = j < end ? mixL[j] : 0;
      inR[k] = j < end ? mixR[j] : 0;
    }
    dsp.stft(inL, inR, inBuf);
    for (let c = 0; c < 4; c++) {
      const base = c * DIM_F * DIM_T;
      inBuf.fill(0, base, base + 3 * DIM_T);
    }
    // 上一块的推理在 STFT 期间已经跑完/接近跑完，这里取回结果
    let prev = null;
    if (pending) {
      const res = await pending.promise;
      if (res.err) throw res.err;
      prev = { pred: res.out[outName].data, idx: pending.i, actual: pending.actual };
      pending = null;
    }
    // 立刻把这一块推给设备：后面的 iSTFT 与它并行
    const tensor = new ort.Tensor('float32', inBuf, [1, 4, DIM_F, DIM_T]);
    pending = {
      promise: sess.run({ input: tensor }).then(
        (out) => ({ out }),
        (err) => ({ err })
      ),
      i,
      actual,
    };
    launched++;
    if (prev) {
      if (isCancelled && isCancelled()) {
        await pending.promise;
        return { cancelled: true };
      }
      finalize(prev.pred, prev.idx, prev.actual);
    }
  }

  if (pending) {
    const res = await pending.promise;
    if (res.err) throw res.err;
    finalize(res.out[outName].data, pending.i, pending.actual);
  }

  const vocalsL = new Float32Array(n);
  const vocalsR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = i + TRIM;
    const d = div[j] > 1e-6 ? div[j] : 1;
    vocalsL[i] = resL[j] / d / norm;
    vocalsR[i] = resR[j] / d / norm;
  }
  if (onProgress) onProgress(1);
  return { vocalsL, vocalsR, samples: n };
}

// ---------- PCM <-> Int16 cache encoding ----------
function interleaveToInt16(vocalsL, vocalsR) {
  const n = vocalsL.length;
  const out = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) {
    let a = vocalsL[i];
    let b = vocalsR[i];
    a = a > 1 ? 1 : a < -1 ? -1 : a;
    b = b > 1 ? 1 : b < -1 ? -1 : b;
    out[2 * i] = Math.round(a * 32767);
    out[2 * i + 1] = Math.round(b * 32767);
  }
  return out;
}

function deinterleaveFromInt16(int16) {
  const n = int16.length >> 1;
  const vocalsL = new Float32Array(n);
  const vocalsR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    vocalsL[i] = int16[2 * i] / 32767;
    vocalsR[i] = int16[2 * i + 1] / 32767;
  }
  return { vocalsL, vocalsR };
}

module.exports = {
  MODEL,
  SAMPLE_RATE,
  N_FFT,
  HOP,
  DIM_F,
  DIM_T,
  TRIM,
  CHUNK,
  separateVocals,
  prepareSession,
  getActiveProvider,
  interleaveToInt16,
  deinterleaveFromInt16,
  modelFilePath: (userDataDir) => path.join(userDataDir, 'models', MODEL.fileName),
  modelReady: (modelPath) => {
    try {
      return fs.statSync(modelPath).size === MODEL.bytes;
    } catch (e) {
      return false;
    }
  },
};
