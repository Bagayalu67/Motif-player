/**
 * kgmedia:// 代理协议（封面图片 + 音频流）与磁盘缓存：
 * - kgmedia://image/?url=...  封面代理：本地磁盘缓存（TTL 14 天）+ 失败重试 + 过期缓存兜底
 * - kgmedia://audio/?url=...  音频代理：先整首落到本地缓存（最多 600MB LRU），再按 Range 精确返回 206
 *
 * 为什么音频要先落盘：把 net.fetch 的流式 body 直接交给 protocol.handle 时，较大的无损音频
 * 只能缓冲开头几十秒就停住，拖动进度会一直卡在加载中；若自行分块转发 206 又会让 Chromium 对 FLAC
 * 的字节-时间估算错乱导致解码失败。落盘后再按字节区间返回，既支持跳转又避免整首读进内存（流式响应）。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { parseByteRange } = require('./lib/http-range.cjs');

const ALLOWED_MEDIA_HOSTS = ['kugou.com', 'kgimg.com', 'kgcdn.com', 'kugoucdn.com', 'kgmusic.com', 'audiofox.com'];
const MEDIA_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length, Content-Type',
};
const PROXY_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// ---------------- 封面磁盘缓存 ----------------
const IMAGE_CACHE_TTL = 14 * 24 * 60 * 60 * 1000;
const IMAGE_CACHE_MAX_BYTES = 400 * 1024 * 1024;
// ---------------- 音频磁盘缓存 ----------------
const AUDIO_CACHE_MAX_BYTES = 600 * 1024 * 1024;

function createMediaProxy({ app, net, logger }) {
  let imageCacheDirReady = '';
  let audioCacheDirReady = '';
  let imageCachePruned = false;
  const audioCacheInflight = new Map();

  function getImageCacheDir() {
    const dir = path.join(app.getPath('userData'), 'image-cache');
    if (imageCacheDirReady !== dir) {
      fs.mkdirSync(dir, { recursive: true });
      imageCacheDirReady = dir;
    }
    return dir;
  }

  function imageCachePaths(url) {
    const key = crypto.createHash('sha1').update(url).digest('hex');
    const dir = getImageCacheDir();
    return { data: path.join(dir, `${key}.img`), meta: path.join(dir, `${key}.json`) };
  }

  async function readImageCache(url, allowStale) {
    try {
      const p = imageCachePaths(url);
      const [metaRaw, body] = await Promise.all([fs.promises.readFile(p.meta, 'utf8'), fs.promises.readFile(p.data)]);
      const meta = JSON.parse(metaRaw);
      if (!allowStale && meta && meta.ts && Date.now() - Number(meta.ts) > IMAGE_CACHE_TTL) return null;
      if (!body.length) return null;
      return { body, type: (meta && meta.type) || 'image/jpeg', ts: Number(meta && meta.ts) || 0 };
    } catch (e) {
      return null;
    }
  }

  function pruneImageCache() {
    if (imageCachePruned) return;
    imageCachePruned = true;
    try {
      const dir = getImageCacheDir();
      const entries = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.img'))
        .map((f) => {
          const full = path.join(dir, f);
          try {
            const st = fs.statSync(full);
            return { full, base: full.slice(0, -4), size: st.size, mtime: st.mtimeMs };
          } catch (e) {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtime - a.mtime);
      let total = 0;
      for (const item of entries) {
        total += item.size;
        if (total <= IMAGE_CACHE_MAX_BYTES) continue;
        try {
          fs.unlinkSync(item.full);
          fs.unlinkSync(`${item.base}.json`);
        } catch (e) {
          /* ignore */
        }
      }
    } catch (e) {
      /* ignore */
    }
  }

  async function writeImageCache(url, buf, type) {
    try {
      pruneImageCache();
      const p = imageCachePaths(url);
      await fs.promises.writeFile(p.data, buf);
      await fs.promises.writeFile(p.meta, JSON.stringify({ type, ts: Date.now() }));
    } catch (e) {
      /* ignore cache write failures */
    }
  }

  function getAudioCacheDir() {
    const dir = path.join(app.getPath('userData'), 'audio-cache');
    if (audioCacheDirReady !== dir) {
      fs.mkdirSync(dir, { recursive: true });
      audioCacheDirReady = dir;
    }
    return dir;
  }

  function audioCacheKey(target) {
    return crypto.createHash('sha1').update(String(target)).digest('hex');
  }

  function pruneAudioCache(keepKey) {
    try {
      const dir = getAudioCacheDir();
      const entries = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.bin'))
        .map((f) => {
          const full = path.join(dir, f);
          try {
            const st = fs.statSync(full);
            return { full, base: full.slice(0, -4), size: st.size, mtime: st.mtimeMs };
          } catch (e) {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtime - a.mtime);
      let total = 0;
      for (const item of entries) {
        total += item.size;
        const isKeep = keepKey && path.basename(item.base) === keepKey;
        if (total <= AUDIO_CACHE_MAX_BYTES || isKeep) continue;
        try {
          fs.unlinkSync(item.full);
          fs.unlinkSync(`${item.base}.json`);
        } catch (e) {
          /* ignore */
        }
      }
    } catch (e) {
      /* ignore */
    }
  }

  async function ensureAudioCached(target, headers, key) {
    const dir = getAudioCacheDir();
    const file = path.join(dir, `${key}.bin`);
    const meta = path.join(dir, `${key}.json`);
    try {
      const st = await fs.promises.stat(file);
      if (st.size > 0) {
        let type = '';
        try {
          type = JSON.parse(await fs.promises.readFile(meta, 'utf8')).type || '';
        } catch (e) {
          /* ignore */
        }
        return { file, size: st.size, type };
      }
    } catch (e) {
      /* cache miss */
    }
    if (audioCacheInflight.has(key)) return audioCacheInflight.get(key);
    const promise = (async () => {
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      try {
        const res = await net.fetch(target, { headers });
        if (!res.ok) throw new Error(`upstream ${res.status}`);
        const type = res.headers.get('content-type') || '';
        if (!res.body) throw new Error('empty upstream body');
        await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
        const size = (await fs.promises.stat(tmp)).size;
        if (!size) throw new Error('empty audio body');
        // 并发请求同一个 key 时可能已由先完成者写入：直接覆盖 rename 在 Windows 上会失败，先尝试删旧文件
        try {
          await fs.promises.rename(tmp, file);
        } catch (e) {
          try {
            await fs.promises.unlink(file);
          } catch (err) {
            /* ignore */
          }
          await fs.promises.rename(tmp, file);
        }
        try {
          await fs.promises.writeFile(meta, JSON.stringify({ type, ts: Date.now(), url: target.slice(0, 400) }));
        } catch (e) {
          /* ignore */
        }
        pruneAudioCache(key);
        return { file, size, type };
      } catch (e) {
        try {
          await fs.promises.unlink(tmp);
        } catch (err) {
          /* ignore */
        }
        throw e;
      } finally {
        audioCacheInflight.delete(key);
      }
    })();
    audioCacheInflight.set(key, promise);
    return promise;
  }

  /** 以流式响应返回整段音频（避免把整首无损读进内存） */
  function streamAudioResponse(cached, status, start, end) {
    const len = end - start + 1;
    const headers = {
      ...MEDIA_CORS,
      'Content-Type': cached.type || 'application/octet-stream',
      'Content-Length': String(len),
      'Accept-Ranges': 'bytes',
    };
    if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${cached.size}`;
    const stream = fs.createReadStream(cached.file, { start, end });
    return new Response(Readable.toWeb(stream), { status, statusText: status === 206 ? 'Partial Content' : 'OK', headers });
  }

  async function handleRequest(request) {
    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: MEDIA_CORS });
      }
      const reqUrl = new URL(request.url);
      if (reqUrl.hostname !== 'audio' && reqUrl.hostname !== 'image') {
        return new Response('Not Found', { status: 404, headers: MEDIA_CORS });
      }
      const isImage = reqUrl.hostname === 'image';
      const target = reqUrl.searchParams.get('url') || '';
      let parsed;
      try {
        parsed = new URL(target);
      } catch (e) {
        return new Response('Bad URL', { status: 400, headers: MEDIA_CORS });
      }
      if (!/^https?:$/.test(parsed.protocol)) return new Response('Bad protocol', { status: 400, headers: MEDIA_CORS });
      const host = parsed.hostname.toLowerCase();
      const hostAllowed = ALLOWED_MEDIA_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
      if (!hostAllowed) {
        if (isImage) return new Response('Host not allowed', { status: 403, headers: MEDIA_CORS });
        // 音频地址来自酷狗接口，CDN 域名偶尔会换；不做硬拦截，只记录日志，避免调音/均衡器代理模式下整首无声
        logger.warn('audio', 'host not in whitelist', { host, url: target.slice(0, 160) });
      }
      // 注意：Chromium 的 net.fetch 禁止手动设置 Referer（会抛 net::BLOCKED_BY_CLIENT），
      // 之前带上 Referer 导致音频代理全部 502，WebAudio 均衡器/人声分离切换代理后直接无声。
      // 酷狗音频与封面 CDN 不带 Referer 也能正常返回。
      const headers = {
        'User-Agent': PROXY_UA,
        Accept: '*/*',
      };

      // ---- 封面 / 图片：本地磁盘缓存 + 失败重试 + 过期缓存兜底 ----
      if (isImage && request.method === 'GET') {
        const fresh = await readImageCache(target, false);
        if (fresh) {
          return new Response(fresh.body, {
            status: 200,
            headers: { ...MEDIA_CORS, 'Content-Type': fresh.type, 'Cache-Control': 'public, max-age=604800', 'X-Motif-Cache': 'hit' },
          });
        }
        let upstream = null;
        let lastError = '';
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const res = await net.fetch(target, { headers, method: 'GET' });
            const ct = res.headers.get('content-type') || '';
            if (res.ok && /^image\//i.test(ct)) {
              upstream = res;
              break;
            }
            lastError = `status=${res.status} ct=${ct.slice(0, 60)}`;
            logger.warn('cover', 'image upstream bad response', { url: target.slice(0, 200), attempt, detail: lastError });
          } catch (e) {
            lastError = e && e.message ? e.message : String(e);
            logger.warn('cover', 'image upstream error', { url: target.slice(0, 200), attempt, error: lastError });
          }
          await new Promise((r) => setTimeout(r, 200 * attempt));
        }
        if (upstream) {
          try {
            const buf = Buffer.from(await upstream.arrayBuffer());
            const type = upstream.headers.get('content-type') || 'image/jpeg';
            await writeImageCache(target, buf, type);
            return new Response(buf, {
              status: 200,
              headers: { ...MEDIA_CORS, 'Content-Type': type, 'Cache-Control': 'public, max-age=604800' },
            });
          } catch (e) {
            lastError = e && e.message ? e.message : String(e);
            logger.warn('cover', 'image body read failed', { url: target.slice(0, 200), error: lastError });
          }
        }
        const stale = await readImageCache(target, true);
        if (stale) {
          logger.warn('cover', 'serving stale image cache', { url: target.slice(0, 200) });
          return new Response(stale.body, {
            status: 200,
            headers: { ...MEDIA_CORS, 'Content-Type': stale.type, 'Cache-Control': 'no-cache', 'X-Motif-Cache': 'stale' },
          });
        }
        logger.error('cover', 'image proxy failed', { url: target.slice(0, 200), error: lastError });
        return new Response('Image unavailable', { status: 502, headers: MEDIA_CORS });
      }

      const rangeHeader = request.headers.get('range');

      // ---- 音频整首请求（无 Range）：返回已落盘的完整缓存（流式） ----
      // 人声分离会 fetch 整首音频；顺便把缓存填好，之后切到代理播放 / 拖动进度都不用再等下载整首。
      if (!isImage && !rangeHeader && request.method === 'GET') {
        try {
          const key = audioCacheKey(target);
          const cached = await ensureAudioCached(target, headers, key);
          return streamAudioResponse(cached, 200, 0, cached.size - 1);
        } catch (e) {
          logger.warn('audio', 'full audio cache failed', {
            url: target.slice(0, 180),
            error: e && e.message ? e.message : String(e),
          });
          return new Response('Audio unavailable', { status: 502, headers: MEDIA_CORS });
        }
      }

      // ---- 音频 Range 请求：从本地缓存按字节精确返回 206（流式） ----
      if (!isImage && rangeHeader) {
        const key = audioCacheKey(target);
        let cached;
        try {
          cached = await ensureAudioCached(target, headers, key);
        } catch (e) {
          logger.warn('audio', 'cache download failed', {
            url: target.slice(0, 180),
            error: e && e.message ? e.message : String(e),
          });
          return new Response('Audio unavailable', { status: 502, headers: MEDIA_CORS });
        }
        const range = parseByteRange(rangeHeader, cached.size);
        if (!range) {
          return new Response(null, { status: 416, headers: { ...MEDIA_CORS, 'Content-Range': `bytes */${cached.size}` } });
        }
        return streamAudioResponse(cached, 206, range.start, range.end);
      }

      if (rangeHeader) headers.Range = rangeHeader;
      const upstream = await net.fetch(target, { headers, method: request.method === 'HEAD' ? 'HEAD' : 'GET' });
      if (upstream.status >= 400) {
        logger.warn(isImage ? 'cover' : 'audio', 'upstream error', { url: target.slice(0, 200), status: upstream.status, range: rangeHeader || '' });
      }
      const respHeaders = new Headers();
      upstream.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'access-control-allow-origin') return;
        respHeaders.set(key, value);
      });
      Object.entries(MEDIA_CORS).forEach(([k, v]) => respHeaders.set(k, v));
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: respHeaders,
      });
    } catch (e) {
      logger.error('kgmedia', 'proxy exception', { url: request.url.slice(0, 160), error: e && e.message ? e.message : String(e) });
      return new Response('Proxy error', { status: 502, headers: MEDIA_CORS });
    }
  }

  return { handleRequest, pruneImageCache };
}

module.exports = { createMediaProxy };
