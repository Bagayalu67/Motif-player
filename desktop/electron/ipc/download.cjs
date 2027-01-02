/**
 * 下载域 IPC：选择/打开下载目录、单曲下载（断点续传 + 重试 + 写 ID3 标签）、定位文件。
 * 由 electron/main.cjs 在启动时注册；resolveDownloadDir / sanitizeFileName 也供其它模块复用。
 */
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

function registerDownloadIpc({ ipcMain, net, dialog, shell, app, logger, getMainWindow }) {
  const parentWindow = () => {
    const w = getMainWindow();
    return w && !w.isDestroyed() ? w : undefined;
  };

  function sanitizeFileName(name) {
    return (
      String(name || 'Motify下载')
        .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120) || 'Motify下载'
    );
  }

  function defaultDownloadDir() {
    return path.join(app.getPath('music'), 'Motify');
  }

  function resolveDownloadDir(customDir) {
    let dir = '';
    const raw = typeof customDir === 'string' ? customDir.trim() : '';
    if (raw && path.isAbsolute(raw)) dir = path.normalize(raw);
    if (!dir) dir = defaultDownloadDir();
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (e) {
      const fallback = defaultDownloadDir();
      if (dir !== fallback) {
        logger.warn('download', 'custom download dir unavailable, falling back', {
          dir,
          error: e && e.message ? e.message : String(e),
        });
        dir = fallback;
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    return dir;
  }

  ipcMain.handle('download:get-folder', (_event, customDir) => resolveDownloadDir(customDir));
  ipcMain.handle('download:choose-folder', async (_event, currentDir) => {
    try {
      const parent = parentWindow();
      const defaultPath = resolveDownloadDir(currentDir);
      const res = await dialog.showOpenDialog(parent, {
        title: '选择下载文件夹',
        defaultPath,
        properties: ['openDirectory', 'createDirectory'],
        buttonLabel: '选择此文件夹',
      });
      if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
      const picked = path.normalize(res.filePaths[0]);
      fs.mkdirSync(picked, { recursive: true });
      logger.info('download', 'folder changed', { dir: picked });
      return { ok: true, path: picked };
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      logger.error('download', 'choose folder failed', { error: msg });
      return { ok: false, error: msg };
    }
  });
  ipcMain.handle('download:open-folder', async (_event, customDir) => {
    const dir = resolveDownloadDir(customDir);
    await shell.openPath(dir);
    return dir;
  });
  // ---------------- 下载：断点续传 + 写标签与内嵌封面 ----------------
  function synchsafeBytes(n) {
    return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
  }
  function id3Frame(id, payload) {
    const head = Buffer.alloc(10);
    head.write(id, 0, 4, 'latin1');
    head.writeUInt32BE(payload.length, 4);
    return Buffer.concat([head, payload]);
  }
  function id3TextFrame(id, text) {
    // ID3v2.4 文本帧：编码字节 0x03 表示 UTF-8
    return id3Frame(id, Buffer.concat([Buffer.from([0x03]), Buffer.from(String(text), 'utf8')]));
  }
  function resolveCoverFetchUrl(raw) {
    const v = String(raw || '');
    if (/^https?:\/\//i.test(v)) return v;
    if (v.startsWith('kgmedia://')) {
      try {
        const u = new URL(v);
        const inner = u.searchParams.get('url');
        if (inner) {
          const dec = decodeURIComponent(inner);
          if (/^https?:\/\//i.test(dec)) return dec;
        }
      } catch (e) {
        /* ignore */
      }
    }
    return '';
  }
  async function fetchCoverBuffer(coverUrl) {
    const target = resolveCoverFetchUrl(coverUrl);
    if (!target) return null;
    try {
      const res = await net.fetch(target, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Referer: 'https://www.kugou.com/',
        },
      });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > 8 * 1024 * 1024) return null;
      let mime = 'image/jpeg';
      if (buf[0] === 0x89 && buf[1] === 0x50) mime = 'image/png';
      else if (buf.slice(0, 4).toString('latin1') === 'RIFF') mime = 'image/webp';
      return { buf, mime };
    } catch (e) {
      return null;
    }
  }
  /** 给 MP3 文件写入 ID3v2.4 标签（标题 / 歌手 / 专辑 / 内嵌封面），已存在的旧标签会被替换 */
  async function writeMp3Tags(file, meta) {
    if (!meta || typeof meta !== 'object') return false;
    const title = String(meta.title || '').trim();
    const artist = String(meta.artist || '').trim();
    const album = String(meta.album || '').trim();
    const cover = meta.coverUrl ? await fetchCoverBuffer(meta.coverUrl) : null;
    if (!title && !artist && !album && !cover) return false;
    const frames = [];
    if (title) frames.push(id3TextFrame('TIT2', title));
    if (artist) frames.push(id3TextFrame('TPE1', artist));
    if (album) frames.push(id3TextFrame('TALB', album));
    if (cover) {
      const body = Buffer.concat([
        Buffer.from([0x03]),
        Buffer.from(cover.mime, 'latin1'),
        Buffer.from([0x00]),
        Buffer.from([0x03]),
        Buffer.from('Cover', 'utf8'),
        Buffer.from([0x00]),
        cover.buf,
      ]);
      frames.push(id3Frame('APIC', body));
    }
    const payload = Buffer.concat(frames);
    const header = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([0x04, 0x00, 0x00]), synchsafeBytes(payload.length)]);
    // 跳过旧 ID3v2 标签
    let audioStart = 0;
    try {
      const fd = fs.openSync(file, 'r');
      const head = Buffer.alloc(10);
      const n = fs.readSync(fd, head, 0, 10, 0);
      fs.closeSync(fd);
      if (n === 10 && head.slice(0, 3).toString('latin1') === 'ID3') {
        const size = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
        const hasFooter = Boolean(head[5] & 0x10);
        audioStart = 10 + size + (hasFooter ? 10 : 0);
      }
    } catch (e) {
      audioStart = 0;
    }
    const tmp = `${file}.tagtmp`;
    await pipeline(Readable.from(Buffer.concat([header, payload])), fs.createWriteStream(tmp));
    const src = fs.createReadStream(file, { start: audioStart });
    const out = fs.createWriteStream(tmp, { flags: 'a' });
    await pipeline(src, out);
    fs.renameSync(tmp, file);
    return true;
  }

  ipcMain.handle('download:song', async (event, payload) => {
    const { url, fileName } = payload || {};
    const id = (payload && payload.id) || Date.now();
    const send = (data) => {
      try {
        event.sender.send('download:progress', { id, ...data });
      } catch (e) {
        /* ignore */
      }
    };
    if (!url || typeof url !== 'string') {
      send({ error: '缺少下载地址' });
      return { ok: false, error: '缺少下载地址' };
    }
    logger.info('download', 'start', { url: url.slice(0, 140) });
    try {
      const dir = resolveDownloadDir(payload && payload.dir);
      const base = sanitizeFileName(fileName || 'Motify下载');
      let ext = path.extname(base).toLowerCase();
      const stem = ext ? base.slice(0, base.length - ext.length) : base;
      if (!ext) {
        let fromUrl = '';
        try {
          fromUrl = path.extname(new URL(url).pathname).toLowerCase();
        } catch (e) {
          /* ignore */
        }
        ext = /\.(mp3|flac|m4a|aac|ogg|wav)$/i.test(fromUrl) ? fromUrl : '.mp3';
      }
      let target = path.join(dir, `${stem}${ext}`);
      let n = 1;
      while (fs.existsSync(target)) {
        target = path.join(dir, `${stem} (${n})${ext}`);
        n += 1;
      }
      const part = `${target}.part`;
      const baseHeaders = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      let received = 0;
      let total = 0;
      let lastError = null;
      // 最多 3 次尝试：中途断开时利用已下载的 .part 文件发 Range 续传，直到下完或尝试次数用尽
      for (let attempt = 1; attempt <= 3; attempt++) {
        let have = 0;
        try {
          have = fs.statSync(part).size;
        } catch (e) {
          have = 0;
        }
        try {
          const headers = { ...baseHeaders };
          if (have > 0) headers.Range = `bytes=${have}-`;
          const upstream = await net.fetch(url, { headers });
          if (upstream.status === 416) {
            // 已下载长度超出服务端文件：丢弃残留重新开始
            try {
              fs.unlinkSync(part);
            } catch (e) {
              /* ignore */
            }
            throw new Error('HTTP 416');
          }
          if (!upstream.ok || !upstream.body) throw new Error(`HTTP ${upstream.status}`);
          const partial = upstream.status === 206;
          if (partial) {
            const cr = String(upstream.headers.get('content-range') || '');
            const m = /\/(\d+)$/.exec(cr);
            total = m ? Number(m[1]) : Number(upstream.headers.get('content-length') || 0) + have;
            received = have;
          } else {
            have = 0;
            total = Number(upstream.headers.get('content-length') || 0);
            received = 0;
          }
          const out = fs.createWriteStream(part, { flags: partial ? 'a' : 'w' });
          const nodeStream = Readable.fromWeb(upstream.body);
          let lastSent = 0;
          nodeStream.on('data', (chunk) => {
            received += chunk.length;
            const now = Date.now();
            if (now - lastSent > 300) {
              lastSent = now;
              send({ received, total, resumed: partial && have > 0 });
            }
          });
          await pipeline(nodeStream, out);
          fs.renameSync(part, target);
          lastError = null;
          break;
        } catch (e) {
          lastError = e && e.message ? e.message : String(e);
          logger.warn('download', 'attempt failed', { attempt, error: lastError, received });
          if (attempt < 3) await new Promise((r) => setTimeout(r, 600 * attempt));
        }
      }
      if (lastError) throw new Error(lastError);
      // 下载完成后写入标签与内嵌封面（仅 MP3；失败不影响文件本身）
      if (ext === '.mp3' && payload && payload.meta) {
        try {
          const wrote = await writeMp3Tags(target, payload.meta);
          if (wrote) logger.info('download', 'tags written', { target });
        } catch (e) {
          logger.warn('download', 'tag write failed', { error: e && e.message ? e.message : String(e) });
        }
      }
      const bytes = (() => {
        try {
          return fs.statSync(target).size;
        } catch (e) {
          return received;
        }
      })();
      send({ received: bytes, total: total || bytes, done: true, path: target });
      logger.info('download', 'done', { target, bytes });
      return { ok: true, path: target, bytes };
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      logger.error('download', 'failed', { error: msg });
      send({ error: msg });
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('download:show-item', (_event, filePath) => {
    try {
      if (typeof filePath === 'string' && filePath && fs.existsSync(filePath)) {
        shell.showItemInFolder(filePath);
        return true;
      }
      const dir = resolveDownloadDir('');
      shell.openPath(dir).catch(() => undefined);
      return false;
    } catch (e) {
      return false;
    }
  });
  return { resolveDownloadDir, sanitizeFileName };
}

module.exports = { registerDownloadIpc };
