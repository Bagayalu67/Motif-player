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

  async function rawCall(route, params, cookieObj) {
    const mod = loadModule(route);
    if (!mod) return { status: 404, body: { status: 0, error_code: 404, msg: `Route not found: ${route}` }, cookies: {} };
    try {
      const res = await mod({ ...params, cookie: cookieObj }, useAxios);
      return {
        status: res.status || 200,
        body: res.body,
        cookies: parseCookieArray(res.cookie),
        headers: res.headers || {},
      };
    } catch (err) {
      if (err && typeof err === 'object' && ('body' in err || 'status' in err)) {
        return {
          status: err.status || 502,
          body: err.body || { status: 0, error_code: 502, msg: err.message || 'request failed' },
          cookies: parseCookieArray(err.cookie),
          headers: err.headers || {},
        };
      }
      return { status: 502, body: { status: 0, error_code: 502, msg: err && err.message ? err.message : String(err) }, cookies: {} };
    }
  }

  async function ensureReady() {
    if (!readyPromise) {
      readyPromise = (async () => {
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

  async function invoke(route, params = {}, userCookie = {}) {
    await ensureReady();
    const routePath = route.startsWith('/') ? route : `/${route}`;
    const cookie = { ...deviceCookie(), ...(userCookie || {}) };
    const cleanParams = { ...params };
    delete cleanParams.cookie;
    if (cookie.dfid) cleanParams.dfid = cleanParams.dfid || cookie.dfid;

    if (routePath === '/song/url') return resolveSongUrl(cleanParams, cookie);
    if (routePath === '/lyric') return resolveLyric(cleanParams, cookie);

    const res = await rawCall(routePath, cleanParams, cookie);
    return res;
  }

  // ---------- Playback URL ----------
  const authCache = new Map(); // token -> { auth, ts }

  async function getAuth(cookie) {
    const key = `${cookie.userid || ''}:${cookie.token || ''}`;
    const cached = authCache.get(key);
    if (cached && Date.now() - cached.ts < 70 * 1000) return cached.auth;
    const verify = await rawCall('/user/verify', {}, cookie);
    const auth = verify.body && verify.body.data && verify.body.data.auth;
    if (auth) {
      authCache.set(key, { auth, ts: Date.now() });
      if (verify.cookies && verify.cookies.auth) cookie.auth = verify.cookies.auth;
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
  };
}

module.exports = { createBridge };
