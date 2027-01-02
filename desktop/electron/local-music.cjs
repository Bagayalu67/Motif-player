/**
 * 本地音乐：扫描磁盘音频 / 读取标签与内嵌封面 / CUE 分轨 / 文件夹监听 / localmedia:// 协议。
 * 扫描使用异步目录遍历 + 并发元数据工作池，避免大曲库时同步 IO 阻塞主进程；
 * 每个文件的解析结果按 (mtimeMs, size) 缓存在 <userData>/local-music/cache.json。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { Readable } = require('stream');
const { parseCueSheet } = require('./lib/cue.cjs');
const { parseByteRange } = require('./lib/http-range.cjs');

const LOCAL_AUDIO_EXTS = new Set(['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus']);
const LOCAL_AUDIO_MIME = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
};
const LOCAL_IMAGE_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
};
const LOCAL_SCAN_MAX_FILES = 4000;
const LOCAL_CACHE_VERSION = 3;

let musicMetadata = null;
/** music-metadata 体积较大，首次真正需要解析标签时才加载 */
function getMusicMetadata() {
  if (!musicMetadata) musicMetadata = require('music-metadata');
  return musicMetadata;
}

function createLocalMusic(deps) {
  const { app, ipcMain, dialog, logger } = deps;
  const getMainWindow = deps.getMainWindow;
  const resolveDownloadDir = deps.resolveDownloadDir;

  let localMusicCache = null;
  let localCacheSaveTimer = null;
  let localMusicDirReady = '';
  let localMusicWatchers = [];
  let localMusicWatchTimer = null;

  const parentWindow = () => {
    const w = getMainWindow();
    return w && !w.isDestroyed() ? w : undefined;
  };

  function localMusicBaseDir() {
    const dir = path.join(app.getPath('userData'), 'local-music');
    // 目录创建只做一次：封面提取 / 缓存读写都会走到这里，避免每首歌都发一次 mkdir 系统调用
    if (localMusicDirReady !== dir) {
      fs.mkdirSync(path.join(dir, 'covers'), { recursive: true });
      localMusicDirReady = dir;
    }
    return dir;
  }
  function localCoverDir() {
    return path.join(localMusicBaseDir(), 'covers');
  }
  function localMusicCachePath() {
    return path.join(localMusicBaseDir(), 'cache.json');
  }
  function loadLocalMusicCache() {
    if (localMusicCache) return localMusicCache;
    try {
      const raw = JSON.parse(fs.readFileSync(localMusicCachePath(), 'utf8'));
      localMusicCache = raw && typeof raw === 'object' ? raw : {};
    } catch (e) {
      localMusicCache = {};
    }
    return localMusicCache;
  }
  async function flushLocalMusicCache() {
    try {
      const file = localMusicCachePath();
      const tmp = `${file}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(loadLocalMusicCache()));
      await fs.promises.rename(tmp, file);
    } catch (e) {
      /* ignore cache write failures */
    }
  }
  function saveLocalMusicCacheSoon() {
    if (localCacheSaveTimer) return;
    localCacheSaveTimer = setTimeout(() => {
      localCacheSaveTimer = null;
      flushLocalMusicCache().catch(() => undefined);
    }, 1200);
  }

  function parseLocalMusicFileName(file) {
    const base = path.basename(file, path.extname(file)).replace(/\s+/g, ' ').trim();
    const m = /^(.+?)\s*[-–—]\s*(.+)$/.exec(base);
    if (m && m[1] && m[2]) return { artist: m[1].trim(), title: m[2].trim() };
    return { artist: '', title: base || '未知曲目' };
  }

  async function extractLocalCover(picture, key) {
    if (!picture || !picture.data || !picture.data.length) return '';
    try {
      const mime = String(picture.format || '').toLowerCase();
      let ext = '.jpg';
      if (mime.includes('png')) ext = '.png';
      else if (mime.includes('webp')) ext = '.webp';
      else if (mime.includes('gif')) ext = '.gif';
      else if (mime.includes('bmp')) ext = '.bmp';
      const target = path.join(localCoverDir(), `${key}${ext}`);
      const buf = Buffer.isBuffer(picture.data) ? picture.data : Buffer.from(picture.data);
      let needWrite = true;
      try {
        if ((await fs.promises.stat(target)).size === buf.length) needWrite = false;
      } catch (e) {
        /* missing */
      }
      if (needWrite) await fs.promises.writeFile(target, buf);
      return target;
    } catch (e) {
      return '';
    }
  }

  async function readLocalTrack(file, stat) {
    const key = crypto.createHash('sha1').update(file).digest('hex');
    const cache = loadLocalMusicCache();
    const prev = cache[file];
    if (prev && prev.v === LOCAL_CACHE_VERSION && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
      return { ...prev.meta, id: key.slice(0, 16), file, size: stat.size };
    }
    const fallbackName = parseLocalMusicFileName(file);
    let title = fallbackName.title;
    let artist = fallbackName.artist || '未知歌手';
    let album = '未知专辑';
    let duration = 0;
    let coverFile = '';
    let replayGainDb;
    try {
      const meta = await getMusicMetadata().parseFile(file, { duration: true, skipCovers: false });
      const c = meta.common || {};
      const f = meta.format || {};
      if (c.title && String(c.title).trim()) title = String(c.title).trim();
      const artistRaw = c.artist || c.albumartist || (Array.isArray(c.artists) ? c.artists.filter(Boolean).join(' / ') : '');
      if (artistRaw && String(artistRaw).trim()) artist = String(artistRaw).trim();
      if (c.album && String(c.album).trim()) album = String(c.album).trim();
      if (Number.isFinite(f.duration) && f.duration > 0) duration = Math.round(f.duration);
      const pic = Array.isArray(c.picture) && c.picture.length ? c.picture[0] : null;
      coverFile = await extractLocalCover(pic, key);
      // 响度标签：优先曲目级，其次专辑级；没有标签则留空（不做补偿）
      const rgTrack = c.replaygain_track_gain;
      const rgAlbum = c.replaygain_album_gain;
      let db;
      if (rgTrack && Number.isFinite(Number(rgTrack.dB))) db = Number(rgTrack.dB);
      else if (rgAlbum && Number.isFinite(Number(rgAlbum.dB))) db = Number(rgAlbum.dB);
      else if (Number.isFinite(Number(c.r128?.track?.gainDb))) db = Number(c.r128.track.gainDb);
      if (Number.isFinite(db) && db !== 0) replayGainDb = Math.max(-24, Math.min(12, Math.round(db * 100) / 100));
    } catch (e) {
      logger.warn('localmusic', 'metadata parse failed', { file, error: e && e.message ? e.message : String(e) });
    }
    const meta = { title, artist, album, duration, coverFile, replayGainDb };
    cache[file] = { v: LOCAL_CACHE_VERSION, mtimeMs: stat.mtimeMs, size: stat.size, meta };
    saveLocalMusicCacheSoon();
    return { ...meta, id: key.slice(0, 16), file, size: stat.size };
  }

  async function walkLocalAudio(root, out, depth = 0) {
    if (depth > 8 || out.length >= LOCAL_SCAN_MAX_FILES) return;
    let entries;
    try {
      entries = await fs.promises.readdir(root, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const ent of entries) {
      if (out.length >= LOCAL_SCAN_MAX_FILES) return;
      const name = ent.name;
      if (!name || name.startsWith('.')) continue;
      const full = path.join(root, name);
      if (ent.isDirectory()) {
        if (name === 'node_modules' || name === '$RECYCLE.BIN' || name === 'System Volume Information') continue;
        await walkLocalAudio(full, out, depth + 1);
      } else if (ent.isFile()) {
        const ext = path.extname(name).toLowerCase();
        if (LOCAL_AUDIO_EXTS.has(ext) || ext === '.cue') out.push(full);
      }
    }
  }

  async function scanLocalMusic(payload) {
    const dirs = [];
    const addDir = (raw) => {
      if (!raw || typeof raw !== 'string') return;
      let p = raw.trim();
      if (!p) return;
      try {
        p = path.normalize(p);
      } catch (e) {
        return;
      }
      if (!path.isAbsolute(p)) return;
      if (dirs.some((x) => x.toLowerCase() === p.toLowerCase())) return;
      try {
        if (fs.statSync(p).isDirectory()) dirs.push(p);
      } catch (e) {
        /* skip missing folder */
      }
    };
    addDir(app.getPath('music'));
    addDir(resolveDownloadDir(payload && payload.downloadDir));
    const extra = Array.isArray(payload && payload.folders) ? payload.folders : [];
    for (const d of extra) addDir(d);

    const files = [];
    for (const d of dirs) await walkLocalAudio(d, files);
    const cueTracks = [];
    const cueAudioFiles = new Set();
    const audioFiles = [];
    for (const f of files) {
      if (path.extname(f).toLowerCase() === '.cue') {
        for (const t of parseCueSheet(f, LOCAL_AUDIO_EXTS)) {
          cueTracks.push(t);
          cueAudioFiles.add(t.file.toLowerCase());
        }
      } else {
        audioFiles.push(f);
      }
    }
    const seen = new Set();
    const uniq = [];
    for (const f of [...audioFiles.filter((f) => !cueAudioFiles.has(f.toLowerCase())), ...cueTracks.map((t) => t.file)]) {
      const k = f.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      uniq.push(f);
    }

    const tracks = [...cueTracks];
    let cursor = 0;
    const workers = Math.max(2, Math.min(6, os.cpus().length || 4));
    await Promise.all(
      Array.from({ length: workers }, async () => {
        while (cursor < uniq.length) {
          const file = uniq[cursor++];
          try {
            const st = await fs.promises.stat(file);
            if (!st.isFile() || st.size <= 0) continue;
            tracks.push(await readLocalTrack(file, st));
          } catch (e) {
            /* file removed or unreadable */
          }
        }
      })
    );

    // 清掉已不存在的文件缓存
    const activeFiles = new Set(uniq);
    const cache = loadLocalMusicCache();
    for (const k of Object.keys(cache)) {
      if (!activeFiles.has(k)) delete cache[k];
    }
    saveLocalMusicCacheSoon();

    tracks.sort((a, b) => {
      const byArtist = String(a.artist || '').localeCompare(String(b.artist || ''), 'zh');
      if (byArtist) return byArtist;
      const byAlbum = String(a.album || '').localeCompare(String(b.album || ''), 'zh');
      if (byAlbum) return byAlbum;
      return String(a.title || '').localeCompare(String(b.title || ''), 'zh');
    });
    const truncated = files.length >= LOCAL_SCAN_MAX_FILES;
    startLocalMusicWatchers(dirs);
    return { tracks, dirs, total: tracks.length, truncated };
  }

  // ---------------- 本地音乐文件夹监听：文件增删改后自动通知渲染端重新入库 ----------------
  function stopLocalMusicWatchers() {
    for (const w of localMusicWatchers) {
      try {
        w.close();
      } catch (e) {
        /* ignore */
      }
    }
    localMusicWatchers = [];
    if (localMusicWatchTimer) {
      clearTimeout(localMusicWatchTimer);
      localMusicWatchTimer = null;
    }
  }
  function startLocalMusicWatchers(dirs) {
    stopLocalMusicWatchers();
    for (const dir of dirs || []) {
      try {
        const watcher = fs.watch(dir, { recursive: true }, (_event, filename) => {
          const name = String(filename || '');
          if (name) {
            const ext = path.extname(name).toLowerCase();
            if (!LOCAL_AUDIO_EXTS.has(ext) && ext !== '.cue') return;
          }
          if (localMusicWatchTimer) clearTimeout(localMusicWatchTimer);
          localMusicWatchTimer = setTimeout(() => {
            localMusicWatchTimer = null;
            const win = getMainWindow();
            if (win && !win.isDestroyed()) {
              try {
                win.webContents.send('localmusic:changed', { dir });
              } catch (e) {
                /* ignore */
              }
            }
          }, 1600);
        });
        watcher.on('error', () => undefined);
        localMusicWatchers.push(watcher);
      } catch (e) {
        logger.warn('localmusic', 'watch failed', { dir, error: e && e.message ? e.message : String(e) });
      }
    }
    if (localMusicWatchers.length) {
      logger.info('localmusic', 'watching folders', { count: localMusicWatchers.length });
    }
  }

  ipcMain.handle('localmusic:scan', async (_event, payload) => {
    try {
      const res = await scanLocalMusic(payload || {});
      return { ok: true, ...res };
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      logger.error('localmusic', 'scan failed', { error: msg });
      return { ok: false, error: msg, tracks: [], dirs: [] };
    }
  });

  ipcMain.handle('localmusic:choose-folder', async () => {
    try {
      const res = await dialog.showOpenDialog(parentWindow(), {
        title: '选择本地音乐文件夹',
        properties: ['openDirectory'],
        buttonLabel: '添加此文件夹',
      });
      if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
      return { ok: true, path: path.normalize(res.filePaths[0]) };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  });

  function mediaResponseError(status, text, cors) {
    return new Response(text, { status, headers: cors });
  }

  const MEDIA_CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length, Content-Type',
  };

  /** localmedia://audio/?path=... 播放磁盘音频（Range / CORS）；localmedia://image/?path=... 读取内嵌封面缓存 */
  async function handleMediaRequest(request) {
    const cors = MEDIA_CORS;
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      const reqUrl = new URL(request.url);
      const kind = reqUrl.hostname;
      const rawPath = reqUrl.searchParams.get('path') || '';
      if (!rawPath) return mediaResponseError(400, 'Bad path', cors);
      const file = path.normalize(rawPath);
      if (!path.isAbsolute(file)) return mediaResponseError(400, 'Bad path', cors);
      const ext = path.extname(file).toLowerCase();
      let mime = '';
      if (kind === 'audio') {
        if (!LOCAL_AUDIO_EXTS.has(ext)) return mediaResponseError(403, 'Unsupported audio', cors);
        mime = LOCAL_AUDIO_MIME[ext] || 'application/octet-stream';
      } else if (kind === 'image') {
        const covers = path.normalize(localCoverDir());
        if (!file.toLowerCase().startsWith(`${covers.toLowerCase()}${path.sep}`)) {
          return mediaResponseError(403, 'Forbidden', cors);
        }
        if (!LOCAL_IMAGE_MIME[ext]) return mediaResponseError(403, 'Unsupported image', cors);
        mime = LOCAL_IMAGE_MIME[ext];
      } else {
        return mediaResponseError(404, 'Not Found', cors);
      }
      let stat;
      try {
        stat = await fs.promises.stat(file);
      } catch (e) {
        return mediaResponseError(404, 'Not Found', cors);
      }
      if (!stat.isFile() || stat.size <= 0) return mediaResponseError(404, 'Not Found', cors);
      const size = stat.size;
      const rangeHeader = request.headers.get('range');
      let start = 0;
      let end = size - 1;
      let status = 200;
      if (rangeHeader) {
        const range = parseByteRange(rangeHeader, size);
        if (!range) {
          return new Response(null, { status: 416, headers: { ...cors, 'Content-Range': `bytes */${size}` } });
        }
        start = range.start;
        end = range.end;
        status = 206;
      }
      const headers = {
        ...cors,
        'Content-Type': mime,
        'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      };
      if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
      if (request.method === 'HEAD') return new Response(null, { status, headers });
      // 流式返回，整首音频不会一次性读入内存
      const stream = fs.createReadStream(file, { start, end });
      return new Response(Readable.toWeb(stream), { status, headers });
    } catch (e) {
      logger.warn('localmedia', 'serve failed', { error: e && e.message ? e.message : String(e) });
      return new Response('Local media error', { status: 500, headers: cors });
    }
  }

  return {
    handleMediaRequest,
    parseLocalMusicFileName,
    scanLocalMusic,
    stopLocalMusicWatchers,
  };
}

module.exports = { createLocalMusic };
