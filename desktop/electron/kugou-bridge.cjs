/**
 * KuGou Music API bridge (in-process).
 * Reuses the KuGouMusicApi-compatible modules bundled in /server and exposes a
 * single `invoke(route, params, userCookie)` entry for the Electron main process.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const QUALITY_KEYS = ['128', '320', 'flac', 'high'];
// 上报给酷狗的登录设备名（手机酷狗「登录设备」列表里显示的名称）
const DEVICE_NAME = 'Motify';
const LEGACY_DEVICE_NAMES = ['EchoMusic', 'Motif'];

/** 把旧版本写入设备文件的默认名（EchoMusic）迁移为当前应用名 */
function migrateDeviceName(dev) {
  if (!dev || LEGACY_DEVICE_NAMES.includes(dev)) return DEVICE_NAME;
  return dev;
}

function parseCookieArray(list) {
  const out = {};
  (list || []).forEach((item) => {
    if (typeof item !== 'string') return;
    const i = item.indexOf('=');
    if (i < 1) return;
    const k = item.slice(0, i).trim();
    const v = item.slice(i + 1).trim();
    if (!k) return;
    out[k] = v.replace(/;$/, '');
  });
  return out;
}

function createBridge({ serverRoot, userDataDir }) {
  const bridgeStartedAt = Date.now();
  const utilDir = path.join(serverRoot, 'util');
  const moduleDir = path.join(serverRoot, 'module');
  const axios = require(path.join(serverRoot, 'node_modules', 'axios'));
  axios.defaults.timeout = 20000;

  process.env.platform = 'lite';

  const util = require(utilDir);
  const { createRequest } = require(path.join(utilDir, 'request'));
  const { getGuid, calculateMid, generateWebGLHash } = require(path.join(utilDir, 'util'));
  const { decodeLyrics } = require(path.join(utilDir, 'util'));

  const deviceFile = path.join(userDataDir, 'device.json');
  let device = null;
  let readyPromise = null;

  // route -> module file path
  const routeMap = new Map();
  for (const file of fs.readdirSync(moduleDir)) {
    if (!file.endsWith('.js') || file.startsWith('_')) continue;
    const route = '/' + file.replace(/\.js$/i, '').replace(/_/g, '/');
    routeMap.set(route, path.join(moduleDir, file));
  }
  const moduleCache = new Map();
  function loadModule(route) {
    if (moduleCache.has(route)) return moduleCache.get(route);
    const file = routeMap.get(route);
    if (!file) return null;
    const mod = require(file);
    moduleCache.set(route, mod);
    return mod;
  }

  const useAxios = (cfg) => {
    cfg.ip = '';
    return createRequest(cfg);
  };

  function loadOrCreateDevice() {
    try {
      if (fs.existsSync(deviceFile)) {
        const saved = JSON.parse(fs.readFileSync(deviceFile, 'utf8'));
        if (saved && saved.guid && saved.mid) {
          const migrated = migrateDeviceName(saved.dev);
          if (migrated !== saved.dev) {
            saved.dev = migrated;
            try {
              fs.writeFileSync(deviceFile, JSON.stringify(saved, null, 2));
            } catch (e) {
              /* ignore write failure */
            }
          }
          return saved;
        }
      }
    } catch (e) {
      /* ignore corrupted device file */
    }
    const guid = util.cryptoMd5(getGuid());
    const mid = calculateMid(guid);
    const mac = '02:00:00:00:00:01';
    const webgl = generateWebGLHash();
    const created = { guid, mid, mac, webgl, dfid: '', dev: DEVICE_NAME };
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(deviceFile, JSON.stringify(created, null, 2));
    } catch (e) {
      /* ignore write failure */
    }
    return created;
  }

  function deviceCookie() {
    return {
      KUGOU_API_PLATFORM: 'lite',
      KUGOU_API_GUID: device.guid,
      KUGOU_API_MID: device.mid,
      KUGOU_API_MAC: device.mac,
      KUGOU_API_DEV: device.dev || DEVICE_NAME,
      KUGOU_API_WEBGL: device.webgl,
      ...(device.dfid ? { dfid: device.dfid } : {}),
    };
  }

  function persistDevice() {
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(deviceFile, JSON.stringify(device, null, 2));
    } catch (e) {
      /* ignore */
    }
  }

  // ---------------- 上游请求治理：超时 / 重试退避 / 同参数合并 / 读写缓存 ----------------
  const CALL_TIMEOUT_MS = 15000;
  const RETRY_DELAYS = [300, 800];
  // 只缓存与账号无关的只读接口，并给每条路由不同的 TTL（毫秒）与持久化策略
  const ROUTE_CACHE = new Map([
    ['/search/hot', { ttl: 10 * 60 * 1000, persist: true }],
    ['/search', { ttl: 10 * 60 * 1000, persist: false }],
    ['/search/suggest', { ttl: 30 * 60 * 1000, persist: false }],
    ['/top/playlist', { ttl: 15 * 60 * 1000, persist: true }],
    ['/rank/list', { ttl: 10 * 60 * 1000, persist: true }],
    ['/rank/audio', { ttl: 15 * 60 * 1000, persist: false }],
    ['/playlist/track/all', { ttl: 30 * 60 * 1000, persist: false }],
    ['/playlist/track/all/new', { ttl: 30 * 60 * 1000, persist: false }],
    ['/playlist/detail', { ttl: 30 * 60 * 1000, persist: false }],
    ['/album/detail', { ttl: 60 * 60 * 1000, persist: false }],
    ['/album/songs', { ttl: 30 * 60 * 1000, persist: false }],
    ['/artist/detail', { ttl: 60 * 60 * 1000, persist: false }],
    ['/artist/audios', { ttl: 30 * 60 * 1000, persist: false }],
    ['/artist/albums', { ttl: 30 * 60 * 1000, persist: false }],
    ['/lyric', { ttl: 24 * 60 * 60 * 1000, persist: true }],
  ]);
  const READ_ONLY_ROUTES = new Set([
    ...ROUTE_CACHE.keys(),
    '/song/url',
    '/song/climax',
    '/comment/count',
    '/comment/music',
    '/comment/floor',
    '/user/playlist',
    '/playlist/detail',
    '/video/url',
    '/user/cloud/url',
  ]);
  const STALE_FACTOR = 4; // 过期后仍可兜底返回的时长 = ttl * 4
  const apiCacheFile = path.join(userDataDir, 'api-cache.json');
  const memCache = new Map(); // key -> { ts, status, body, persist }
  const inflight = new Map(); // key -> Promise<res>
  const stats = new Map(); // route -> { calls, failures, cacheHits, staleHits, totalMs, maxMs, lastError, lastAt }
  let persistTimer = null;
  let cacheLoaded = false;

  function statsFor(route) {
    let s = stats.get(route);
    if (!s) {
      s = { calls: 0, failures: 0, cacheHits: 0, staleHits: 0, totalMs: 0, maxMs: 0, lastError: '', lastAt: 0 };
      stats.set(route, s);
    }
    return s;
  }

  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    const keys = Object.keys(value).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
  }

  function loadApiCache() {
    if (cacheLoaded) return;
    cacheLoaded = true;
    try {
      if (!fs.existsSync(apiCacheFile)) return;
      const disk = JSON.parse(fs.readFileSync(apiCacheFile, 'utf8'));
      const entries = disk && typeof disk === 'object' && disk.entries ? disk.entries : disk;
      for (const [key, entry] of Object.entries(entries || {})) {
        if (entry && typeof entry.ts === 'number' && entry.body !== undefined) {
          memCache.set(key, { ts: entry.ts, status: entry.status || 200, body: entry.body, persist: true });
        }
      }
    } catch (e) {
      /* corrupted cache file: start fresh */
    }
  }

  function saveApiCacheSoon() {
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      saveApiCacheNow();
    }, 400);
    if (persistTimer.unref) persistTimer.unref();
  }

  function saveApiCacheNow() {
    try {
      const entries = {};
      const items = [...memCache.entries()].filter(([, v]) => v.persist).sort((a, b) => b[1].ts - a[1].ts).slice(0, 300);
      for (const [key, v] of items) entries[key] = { ts: v.ts, status: v.status, body: v.body };
      fs.mkdirSync(userDataDir, { recursive: true });
      const tmp = `${apiCacheFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, entries }));
      fs.renameSync(tmp, apiCacheFile);
    } catch (e) {
      /* ignore disk write failure */
    }
  }

  function cacheKeyOf(route, params, cookieObj) {
    // 只读缓存键：路由 + 参数 + 登录态摘要（不同账号的搜索结果/歌单可能不同，避免串号）
    const authPart = cookieObj && (cookieObj.userid || cookieObj.token) ? `${cookieObj.userid || ''}:${cookieObj.token ? crypto.createHash('sha1').update(String(cookieObj.token)).digest('hex').slice(0, 8) : ''}` : 'guest';
    return `${route}|${authPart}|${stableStringify(params || {})}`;
  }

  function readCache(key, cfg) {
    if (!cfg) return null;
    const entry = memCache.get(key);
    if (!entry) return null;
    const age = Date.now() - entry.ts;
    if (age > cfg.ttl * STALE_FACTOR) {
      memCache.delete(key);
      return null;
    }
    if (age <= cfg.ttl) return { entry, stale: false };
    return { entry, stale: true };
  }

  function writeCache(key, res, cfg) {
    if (!cfg) return;
    const body = res && res.body;
    if (!body || typeof body !== 'object') return;
    const bizErr = Number(body.error_code ?? body.err_code ?? 0);
    if (res.status !== 200 || bizErr) return;
    memCache.set(key, { ts: Date.now(), status: res.status, body, persist: Boolean(cfg.persist) });
    if (memCache.size > 400) {
      // 淘汰最旧的非持久条目，再淘汰最旧条目
      const sorted = [...memCache.entries()].sort((a, b) => Number(a[1].persist) - Number(b[1].persist) || a[1].ts - b[1].ts);
      for (let i = 0; i < sorted.length && memCache.size > 300; i++) memCache.delete(sorted[i][0]);
    }
    if (cfg.persist) saveApiCacheSoon();
  }

  function withTimeout(promise, ms, label) {
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`upstream timeout after ${ms}ms (${label})`);
        err.code = 'ETIMEDOUT';
        err.isTimeout = true;
        reject(err);
      }, ms);
      if (timer.unref) timer.unref();
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  function isRetryableError(err) {
    if (!err) return false;
    if (err.isTimeout || err.code === 'ETIMEDOUT' || err.code === 'ECONNRESET' || err.code === 'ECONNABORTED' || err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN' || err.code === 'EPIPE') return true;
    const status = Number(err.status || (err.response && err.response.status) || 0);
    return status >= 500;
  }

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function rawCall(route, params, cookieObj) {
    const mod = loadModule(route);
    if (!mod) return { status: 404, body: { status: 0, error_code: 404, msg: `Route not found: ${route}` }, cookies: {} };
    const maxAttempts = RETRY_DELAYS.length + 1;
    let lastErr = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const res = await withTimeout(Promise.resolve(mod({ ...params, cookie: cookieObj }, useAxios)), CALL_TIMEOUT_MS, route);
        const out = {
          status: res.status || 200,
          body: res.body,
          cookies: parseCookieArray(res.cookie),
          headers: res.headers || {},
        };
        // 上游 5xx 时退避重试，仍失败则返回最后一次结果
        if (out.status >= 500 && attempt < RETRY_DELAYS.length) {
          await delay(RETRY_DELAYS[attempt]);
          continue;
        }
        return out;
      } catch (err) {
        lastErr = err;
        const structured = err && typeof err === 'object' && ('body' in err || 'status' in err);
        const status = Number(err.status || (err.response && err.response.status) || 0);
        const retryable = structured ? status >= 500 : isRetryableError(err) || !err;
        if (attempt < RETRY_DELAYS.length && retryable) {
          await delay(RETRY_DELAYS[attempt]);
          continue;
        }
        if (structured) {
          return {
            status: status || 502,
            body: err.body || { status: 0, error_code: 502, msg: err.message || 'request failed' },
            cookies: parseCookieArray(err.cookie),
            headers: err.headers || {},
          };
        }
        return { status: 502, body: { status: 0, error_code: 502, msg: err && err.message ? err.message : String(err) }, cookies: {} };
      }
    }
    return { status: 502, body: { status: 0, error_code: 502, msg: lastErr && lastErr.message ? lastErr.message : 'request failed' }, cookies: {} };
  }

  async function ensureReady() {
    if (!readyPromise) {
      readyPromise = (async () => {
        loadApiCache();
        device = loadOrCreateDevice();
        process.env.KUGOU_API_GUID = device.guid;
        process.env.KUGOU_API_MID = device.mid;
        process.env.KUGOU_API_MAC = device.mac;
        process.env.KUGOU_API_DEV = device.dev || DEVICE_NAME;
        if (!device.dfid) {
          try {
            const reg = await rawCall('/register/dev', {}, deviceCookie());
            const dfid = reg.body && reg.body.data && reg.body.data.dfid;
            if (dfid) {
              device.dfid = dfid;
              persistDevice();
            }
          } catch (e) {
            /* ignore */
          }
        }
      })();
    }
    return readyPromise;
  }

  /** 参数净化：去掉原型污染键、限制字符串 / 数组长度与嵌套深度，避免异常参数打穿上游 */
  function sanitizeParams(input, depth = 0) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
    if (depth > 4) return {};
    const out = {};
    for (const [k, v] of Object.entries(input)) {
      if (!k || k.length > 64 || k === '__proto__' || k === 'prototype' || k === 'constructor') continue;
      if (v == null) continue;
      if (typeof v === 'string') {
        if (v.length > 4000) continue;
        out[k] = v;
      } else if (typeof v === 'number' || typeof v === 'boolean') {
        out[k] = v;
      } else if (Array.isArray(v)) {
        out[k] = v
          .slice(0, 100)
          .filter((x) => ['string', 'number', 'boolean'].includes(typeof x))
          .map((x) => (typeof x === 'string' ? x.slice(0, 500) : x));
      } else if (typeof v === 'object') {
        out[k] = sanitizeParams(v, depth + 1);
      }
    }
    return out;
  }

  async function invoke(route, params = {}, userCookie = {}) {
    await ensureReady();
    const routePath = String(route || '').startsWith('/') ? String(route) : `/${String(route || '')}`;
    // 接口路径白名单校验：只允许字母数字、下划线、横线与单级路径，禁止 .. 与查询串注入
    if (!/^\/[A-Za-z0-9_\-/]+$/.test(routePath) || routePath.includes('..') || routePath.length > 120) {
      return { status: 400, body: { status: 0, error_code: 400, msg: 'invalid route' }, cookies: {} };
    }
    const cookie = { ...deviceCookie(), ...(userCookie && typeof userCookie === 'object' ? userCookie : {}) };
    const cleanParams = sanitizeParams(params);
    delete cleanParams.cookie;
    if (cookie.dfid) cleanParams.dfid = cleanParams.dfid || cookie.dfid;

    // 同参数（含登录态）请求合并 + 只读接口 SWR 缓存 + 按路由统计
    const fn = async () => {
      const started = Date.now();
      const s = statsFor(routePath);
      s.calls += 1;
      s.lastAt = started;
      try {
        if (routePath === '/song/url') return await resolveSongUrl(cleanParams, cookie);
        if (routePath === '/lyric') return await resolveLyric(cleanParams, cookie);
        return await rawCall(routePath, cleanParams, cookie);
      } finally {
        const ms = Date.now() - started;
        s.totalMs += ms;
        if (ms > s.maxMs) s.maxMs = ms;
      }
    };

    const cfg = ROUTE_CACHE.get(routePath) || null;
    const key = cacheKeyOf(routePath, cleanParams, cookie);
    const cached = readCache(key, cfg);
    const s = statsFor(routePath);
    if (cached) {
      const hitResult = { status: cached.entry.status, body: cached.entry.body, cookies: {} };
      if (!cached.stale) {
        s.cacheHits += 1;
        return hitResult;
      }
      // stale-while-revalidate：先返回旧数据兜底，同时后台刷新
      s.staleHits += 1;
      if (!inflight.has(key)) {
        const refresh = fn()
          .then((res) => {
            writeCache(key, res, cfg);
            if (res.status !== 200) s.failures += 1;
            return res;
          })
          .catch(() => undefined)
          .finally(() => inflight.delete(key));
        inflight.set(key, refresh);
      }
      return hitResult;
    }

    // 同一请求正在进行时直接复用，避免页面多个组件同时穿透上游
    if (inflight.has(key)) return inflight.get(key);

    const run = fn()
      .then((res) => {
        if (res.status !== 200) {
          s.failures += 1;
          s.lastError = String((res.body && (res.body.msg || res.body.message || res.body.error)) || `HTTP ${res.status}`).slice(0, 160);
        }
        writeCache(key, res, cfg);
        return res;
      })
      .finally(() => {
        if (inflight.get(key) === run) inflight.delete(key);
      });
    inflight.set(key, run);
    return run;
  }

  // ---------- Playback URL ----------
  // 登录凭证缓存：成功校验 70 秒内复用；校验失败短暂缓存 10 秒，避免凭证失效时每个请求都打一次 /user/verify
  const AUTH_TTL_MS = 70 * 1000;
  const AUTH_FAIL_TTL_MS = 10 * 1000;
  const authCache = new Map(); // token -> { auth, ts }

  async function getAuth(cookie) {
    const key = `${cookie.userid || ''}:${cookie.token || ''}`;
    const cached = authCache.get(key);
    if (cached && Date.now() - cached.ts < (cached.auth ? AUTH_TTL_MS : AUTH_FAIL_TTL_MS)) return cached.auth;
    const verify = await rawCall('/user/verify', {}, cookie);
    const auth = verify.body && verify.body.data && verify.body.data.auth;
    authCache.set(key, { auth: auth || '', ts: Date.now() });
    if (auth) {
      if (verify.cookies && verify.cookies.auth) cookie.auth = verify.cookies.auth;
    }
    if (authCache.size > 64) {
      const oldest = [...authCache.entries()].sort((a, b) => a[1].ts - b[1].ts).slice(0, authCache.size - 64);
      for (const [k] of oldest) authCache.delete(k);
    }
    return auth || '';
  }

  function extractPlayUrl(body) {
    if (!body) return '';
    const candidates = [];
    const push = (v) => {
      if (!v) return;
      if (typeof v === 'string') candidates.push(v);
      else if (Array.isArray(v)) v.forEach(push);
      else if (typeof v === 'object') {
        if (v.url) push(v.url);
        if (v.play_url) push(v.play_url);
        if (v.playurl) push(v.playurl);
        if (v.backup_url) push(v.backup_url);
      }
    };
    push(body.url);
    push(body.play_url);
    push(body.playurl);
    if (body.data) {
      push(body.data.url);
      push(body.data.play_url);
      push(body.data.playurl);
      push(body.data.backup_url);
      if (Array.isArray(body.data)) push(body.data);
    }
    push(body.backupUrl);
    return candidates.find((u) => typeof u === 'string' && /^https?:\/\//i.test(u)) || '';
  }

  function readUrlMeta(res) {
    const body = (res && res.body) || {};
    const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : {};
    const num = (...vals) => {
      for (const v of vals) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) return n;
      }
      return 0;
    };
    return {
      url: extractPlayUrl(body),
      status: Number(body.status ?? 0),
      timeLength: num(data.timeLength, body.timeLength, data.duration, body.duration),
      fileName: String(data.fileName || body.fileName || ''),
      bitrate: num(data.bitrate, data.br, body.bitrate, body.bitRate),
      size: num(data.size, data.filesize, body.fileSize, body.size),
      freePart: num(data.free_part, body.free_part),
    };
  }

  // tracker 在 album_audio_id 传错时会解析出另一首歌的音频地址（实测 Love Story 会变成某有声书），
  // 所以用返回的时长和歌曲时长做校验，对不上就丢弃继续尝试，避免播错歌。
  function urlMatchesSong(meta, expectedSeconds) {
    if (!meta.timeLength || !expectedSeconds) return true;
    const tol = Math.max(12, expectedSeconds * 0.12);
    return Math.abs(meta.timeLength - expectedSeconds) <= tol;
  }

  function okUrlResponse(meta, quality, cookies) {
    return {
      status: 200,
      body: {
        status: 1,
        url: meta.url,
        quality,
        bitrate: meta.bitrate || 0,
        size: meta.size || 0,
        duration: meta.timeLength || 0,
        free_part: meta.freePart || 0,
      },
      cookies,
    };
  }

  function pickHash(params, quality) {
    const q = QUALITY_KEYS.includes(quality) ? quality : '320';
    const candidates = {
      '128': ['hash128', 'hash'],
      '320': ['hash320', 'hash128', 'hash'],
      flac: ['hashFlac', 'hash320', 'hash128', 'hash'],
      high: ['hashHigh', 'hashFlac', 'hash320', 'hash128', 'hash'],
    }[q];
    const qualityOfKey = {
      hashHigh: 'high',
      hashFlac: 'flac',
      hash320: '320',
      hash128: '128',
      hash: '128',
    };
    for (const k of candidates) {
      if (params[k]) return { hash: params[k], quality: qualityOfKey[k] || q };
    }
    return { hash: params.hash || '', quality: q };
  }

  async function resolveSongUrl(params, cookie) {
    if (!cookie.token || !cookie.userid) {
      return { status: 401, body: { status: 0, error_code: 'NEED_LOGIN', msg: '请先登录酷狗概念版账号' }, cookies: {} };
    }
    const requestedQuality = QUALITY_KEYS.includes(params.quality) ? params.quality : '320';
    if (!pickHash(params, requestedQuality).hash) {
      return { status: 400, body: { status: 0, error_code: 'NO_HASH', msg: '缺少歌曲哈希' }, cookies: {} };
    }
    const auth = params.auth || (await getAuth(cookie));
    if (!auth) {
      return { status: 401, body: { status: 0, error_code: 'NEED_LOGIN', msg: '登录凭证已失效，请重新登录' }, cookies: {} };
    }

    const expectedDuration = Number(params.duration || 0);

    // tracker 认的歌曲标识是 album_audio_id（混音 id）。旧版本可能把搜索结果的旧 Audioid 错存成 albumAudioId，
    // 所以依次尝试：主值 → mixSongId → 0（只凭 hash 解析）。
    const aaidList = [];
    const addAaid = (v) => {
      const n = Number(v) || 0;
      if (!aaidList.includes(n)) aaidList.push(n);
    };
    addAaid(params.albumAudioId);
    addAaid(params.mixSongId);
    addAaid(0);

    // 音质降级链：高解析 → 无损 → 320 → 128。某个音质没有权限（如需要会员/购买）就自动退到下一档，
    // 之前只会请求设定音质，遇到 VIP 歌曲直接失败（日志里的单曲循环 502 / 20010 就是这个）。
    const fallbackOrder = ['high', 'flac', '320', '128'];
    const startIdx = Math.max(0, fallbackOrder.indexOf(requestedQuality));
    const qualities = fallbackOrder.slice(startIdx);

    let last = null;
    let blocked = false;
    let mismatch = false;
    const tried = new Set();

    for (const q of qualities) {
      const picked = pickHash(params, q);
      if (!picked.hash) continue;
      const key = `${picked.quality}:${picked.hash}`;
      if (tried.has(key)) continue;
      tried.add(key);

      for (const aaid of aaidList) {
        // 1) 概念版授权链：/song/auth -> /song/url/auth (tracker/v5/url)
        let res = null;
        try {
          const authRes = await rawCall('/song/auth', { hash: picked.hash, album_audio_id: aaid, auth }, cookie);
          const d = authRes.body && authRes.body.data;
          if (d && typeof d === 'object' && (d.auth || d.open_time !== undefined)) {
            res = await rawCall(
              '/song/url/auth',
              {
                hash: picked.hash,
                quality: picked.quality,
                auth: d.auth || auth,
                open_time: d.open_time || 0,
                album_audio_id: aaid,
                album_id: params.albumId || 0,
                ppage_id: params.ppage_id,
              },
              cookie
            );
          } else {
            res = authRes;
          }
        } catch (e) {
          res = null;
        }
        if (res) {
          last = res;
          const meta = readUrlMeta(res);
          if (meta.url) {
            if (urlMatchesSong(meta, expectedDuration)) {
              if (res.cookies && res.cookies.auth) cookie.auth = res.cookies.auth;
              return okUrlResponse(meta, picked.quality, res.cookies || {});
            }
            mismatch = true;
            continue; // 拿到的不是这首歌：换下一个 album_audio_id / 音质
          }
          if (meta.status === 2) {
            blocked = true;
            continue; // 该档音质/该 id 被拦截，旧接口同样无权限，直接换下一组
          }
        }

        // 2) 旧版 v5/url 接口兜底（部分歌曲 / 音质只在这里有地址）
        res = await rawCall(
          '/song/url',
          { hash: picked.hash, quality: picked.quality, album_id: params.albumId || 0, album_audio_id: aaid },
          cookie
        );
        last = res;
        const legacyMeta = readUrlMeta(res);
        if (legacyMeta.url) {
          if (urlMatchesSong(legacyMeta, expectedDuration)) {
            if (res.cookies && res.cookies.auth) cookie.auth = res.cookies.auth;
            return okUrlResponse(legacyMeta, picked.quality, res.cookies || {});
          }
          mismatch = true;
          continue;
        }
        if (legacyMeta.status === 2) blocked = true;
      }
    }

    const cookies = (last && last.cookies) || {};
    if (mismatch && !blocked) {
      return {
        status: 502,
        body: { status: 0, error_code: 'AUDIO_MISMATCH', msg: '音频地址与歌曲不匹配，已阻止播放' },
        cookies,
      };
    }
    if (blocked) {
      return {
        status: 502,
        body: { status: 0, error_code: 'NEED_VIP', msg: '这首歌需要酷狗会员或购买数字专辑后才能播放' },
        cookies,
      };
    }
    const errBody = (last && last.body) || {};
    const msg = errBody.error || errBody.msg || errBody.message || '获取播放地址失败（可能需要酷狗会员或该歌曲受版权限制）';
    return {
      status: 502,
      body: { status: 0, error_code: errBody.error_code || errBody.errcode || 'NO_URL', msg },
      cookies,
    };
  }

  // ---------- Lyrics ----------
  function parseLrcText(text) {
    const lines = [];
    const reg = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\](.*)/g;
    let m;
    while ((m = reg.exec(text))) {
      const min = Number(m[1]);
      const sec = Number(String(m[2]).replace(':', '.'));
      const content = m[3].trim();
      if (!content) continue;
      lines.push({ time: min * 60 + sec, duration: 0, text: content, words: [] });
    }
    return lines;
  }

  function parseKrc(decoded, fallbackText) {
    let raw = String(decoded || '').replace(/^\uFEFF/, '');
    if (!raw) return { lines: [], hasTranslation: false };
    // 翻译嵌在 [language:<base64 JSON>] 里。实际结构为
    // { content: [ { language: 0, lyricContent: [["译句"], ...], type: 1 } ], version: 1 }
    // 老版本也有 content 直接是字符串数组的情况，这里一并兼容。
    let translations = [];
    const langMatch = raw.match(/\[language:([^\]]+)\]/);
    if (langMatch) {
      try {
        const info = JSON.parse(Buffer.from(langMatch[1], 'base64').toString('utf8'));
        const groups = info && Array.isArray(info.content) ? info.content : [];
        for (const g of groups) {
          if (typeof g === 'string') {
            translations.push(g);
            continue;
          }
          const rows = g && (Array.isArray(g.lyricContent) ? g.lyricContent : Array.isArray(g.content) ? g.content : null);
          if (rows) translations.push(...rows);
        }
      } catch (e) {
        /* ignore */
      }
    }
    const lines = [];
    const rawLines = raw.split(/\r?\n/);
    let idx = 0;
    for (const line of rawLines) {
      const m = /^\[(\d+),(\d+)\](.*)$/.exec(line.trim());
      if (!m) continue;
      const startMs = Number(m[1]);
      const durMs = Number(m[2]);
      const body = m[3];
      const words = [];
      const wreg = /<(\d+),(\d+),\d+>([^<]*)/g;
      let wm;
      while ((wm = wreg.exec(body))) {
        const text = wm[3];
        if (!text) continue;
        const offset = Number(wm[1]);
        const dur = Number(wm[2]);
        words.push({ text, start: (startMs + offset) / 1000, end: (startMs + offset + dur) / 1000 });
      }
      const text = words.length ? words.map((w) => w.text).join('') : body.replace(/<[^>]+>/g, '');
      if (!text.trim()) continue;
      let translation = translations[idx];
      if (Array.isArray(translation)) translation = translation.join(' ');
      if (typeof translation !== 'string') translation = '';
      translation = translation.trim(); // 空占位（如 " "）不应渲染成空翻译行
      if (translation === text.trim()) translation = '';
      lines.push({
        time: startMs / 1000,
        duration: durMs / 1000,
        text: text.trim(),
        words: words.length ? words : undefined,
        translation: translation || undefined,
      });
      idx++;
    }
    if (!lines.length && fallbackText) return { lines: parseLrcText(fallbackText), hasTranslation: false };
    const hasTranslation = translations.some((t) => {
      const s = Array.isArray(t) ? t.join(' ') : typeof t === 'string' ? t : '';
      return s.trim().length > 0;
    });
    return { lines, hasTranslation };
  }

  async function lyricFetch(url) {
    const res = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        Referer: 'https://www.kugou.com/',
      },
      timeout: 12000,
    });
    return res.data;
  }

  async function resolveLyric(params) {
    const keyword = params.keyword || params.title || '';
    const hash = params.hash || '';
    const duration = params.durationMs || Math.round((params.duration || 0) * 1000) || 0;
    const queries = [];
    if (hash) queries.push({ keyword, duration, hash });
    if (keyword) queries.push({ keyword, duration, hash: '' });
    if (keyword) {
      const short = keyword.split(/\s+/)[0];
      if (short !== keyword) queries.push({ keyword: short, duration: 0, hash: '' });
    }
    let candidate = null;
    for (const q of queries) {
      try {
        const url =
          'https://lyrics.kugou.com/search?ver=1&man=yes&client=pc' +
          `&keyword=${encodeURIComponent(q.keyword)}&duration=${q.duration}` +
          (q.hash ? `&hash=${q.hash}` : '');
        const data = await lyricFetch(url);
        const list = (data && data.candidates) || [];
        if (list.length) {
          // prefer candidate with closest duration
          list.sort((a, b) => Math.abs((a.duration || 0) - duration) - Math.abs((b.duration || 0) - duration));
          candidate = list[0];
          break;
        }
      } catch (e) {
        /* try next query */
      }
    }
    if (!candidate) {
      return { status: 404, body: { status: 0, msg: '暂无歌词', lines: [], hasTranslation: false }, cookies: {} };
    }
    const dl = (fmt) =>
      lyricFetch(
        `https://lyrics.kugou.com/download?ver=1&client=pc&id=${candidate.id}&accesskey=${candidate.accesskey}&fmt=${fmt}&charset=utf8`
      );

    let parsed = { lines: [], hasTranslation: false };
    try {
      const krc = await dl('krc');
      if (krc && krc.content) {
        const decoded = decodeLyrics(krc.content);
        parsed = parseKrc(decoded);
      }
    } catch (e) {
      /* fall through to lrc */
    }
    if (!parsed.lines.length) {
      try {
        const lrc = await dl('lrc');
        if (lrc && lrc.content) {
          const text = Buffer.from(lrc.content, 'base64').toString('utf8');
          parsed = { lines: parseLrcText(text), hasTranslation: false };
        }
      } catch (e) {
        /* ignore */
      }
    }
    return {
      status: parsed.lines.length ? 200 : 404,
      body: { status: parsed.lines.length ? 1 : 0, lines: parsed.lines, hasTranslation: parsed.hasTranslation },
      cookies: {},
    };
  }

  function randomId() {
    return crypto.randomBytes(16).toString('hex');
  }

  return {
    ensureReady,
    invoke,
    randomId,
    getDevice: () => ({ ...device }),
    getStats: () => {
      const now = Date.now();
      const routes = [...stats.entries()].map(([route, s]) => ({
        route,
        calls: s.calls,
        failures: s.failures,
        cacheHits: s.cacheHits,
        staleHits: s.staleHits,
        avgMs: s.calls ? Math.round(s.totalMs / s.calls) : 0,
        maxMs: s.maxMs,
        lastError: s.lastError || undefined,
        lastAt: s.lastAt || undefined,
      }));
      routes.sort((a, b) => b.calls - a.calls);
      return {
        uptimeMs: now - (bridgeStartedAt || now),
        cacheEntries: memCache.size,
        inflight: inflight.size,
        routes,
      };
    },
    clearCache: () => {
      memCache.clear();
      saveApiCacheNow();
      return true;
    },
  };
}

module.exports = { createBridge };
