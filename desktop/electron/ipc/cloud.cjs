/**
 * 云盘上传 IPC：选择音频文件（cloud:pick-files）、读取标签并分片上传到酷狗云盘（cloud:upload-file）。
 * 上传进度通过 cloud:upload-progress 回传渲染进程。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function registerCloudIpc(deps) {
  const { ipcMain, dialog, logger } = deps;
  const getMainWindow = deps.getMainWindow;
  const getBridge = deps.getBridge;
  const parseLocalMusicFileName = deps.parseLocalMusicFileName;
const CLOUD_UPLOAD_EXTS = ['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus'];
const CLOUD_UPLOAD_MAX_BYTES = 200 * 1024 * 1024;

function cloudUploadErrorText(body, fallback) {
  let msg = '';
  if (typeof body === 'string') msg = body;
  else if (body && typeof body === 'object') {
    const raw = body.error_msg || body.msg || body.errmsg || body.error || body.message;
    if (typeof raw === 'string') msg = raw;
    else if (raw && typeof raw === 'object') msg = raw.error_msg || raw.msg || raw.message || JSON.stringify(raw);
    if (!msg && body.error_code) msg = `错误码 ${body.error_code}`;
  }
  let code = 0;
  const pickCode = (obj) => Number(obj?.error_code ?? obj?.errcode ?? 0) || 0;
  if (body && typeof body === 'object') code = pickCode(body);
  if (msg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(msg);
      msg = parsed.error_msg || parsed.msg || parsed.message || parsed.error || msg;
      code = pickCode(parsed) || code;
    } catch (e) {
      /* keep raw string */
    }
  }
  const text = String(msg || fallback || '上传失败').replace(/\s+/g, ' ').trim();
  if (code === 82009 || /Error user token/i.test(text)) return '登录已失效，请重新登录后再上传';
  return text.slice(0, 200) || '上传失败';
}

ipcMain.handle('cloud:pick-files', async () => {
  try {
    const win = getMainWindow();
    const parent = win && !win.isDestroyed() ? win : undefined;
    const res = await dialog.showOpenDialog(parent, {
      title: '选择要上传到云盘的音乐',
      properties: ['openFile', 'multiSelections'],
      buttonLabel: '上传到云盘',
      filters: [{ name: '音频文件', extensions: CLOUD_UPLOAD_EXTS }],
    });
    if (res.canceled || !res.filePaths || !res.filePaths.length) return { ok: false, canceled: true, files: [] };
    const files = [];
    for (const p of res.filePaths) {
      try {
        const stat = await fs.promises.stat(p);
        if (!stat.isFile()) continue;
        files.push({ path: p, name: path.basename(p), size: stat.size });
      } catch (e) {
        /* skip unreadable file */
      }
    }
    if (!files.length) return { ok: false, error: '没有可上传的文件', files: [] };
    return { ok: true, files };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    logger.error('cloud', 'pick files failed', { error: msg });
    return { ok: false, error: msg, files: [] };
  }
});

ipcMain.handle('cloud:upload-file', async (event, payload) => {
  const id = String((payload && payload.id) || '');
  const filePath = String((payload && payload.path) || '');
  const cookie = (payload && payload.cookie) || {};
  const send = (info) => {
    try {
      if (!event.sender.isDestroyed()) event.sender.send('cloud:upload-progress', { id, ...info });
    } catch (e) {
      /* ignore */
    }
  };
  try {
    if (!cookie.token || !cookie.userid) return { ok: false, id, needLogin: true, error: '请先登录酷狗账号后再上传' };
    if (!filePath) return { ok: false, id, error: '缺少文件路径' };
    const ext = path.extname(filePath).slice(1).toLowerCase();
    if (!CLOUD_UPLOAD_EXTS.includes(ext)) return { ok: false, id, error: `不支持上传 .${ext || '未知'} 格式，仅支持 ${CLOUD_UPLOAD_EXTS.join(' / ')}` };
    let stat;
    try {
      stat = await fs.promises.stat(filePath);
    } catch (e) {
      return { ok: false, id, error: '找不到文件，可能已被移动或删除' };
    }
    if (!stat.isFile()) return { ok: false, id, error: '只能上传文件' };
    if (stat.size <= 0) return { ok: false, id, error: '文件内容为空' };
    if (stat.size > CLOUD_UPLOAD_MAX_BYTES) {
      return { ok: false, id, error: `文件超过 ${Math.round(CLOUD_UPLOAD_MAX_BYTES / 1024 / 1024)}MB，暂不支持上传` };
    }

    send({ stage: 'reading', percent: 0 });
    const fallbackName = parseLocalMusicFileName(filePath);
    let title = fallbackName.title || path.basename(filePath, path.extname(filePath)) || '未知曲目';
    let artist = fallbackName.artist || '';
    let durationMs = 0;
    try {
      const mm = require('music-metadata');
      const meta = await mm.parseFile(filePath, { duration: true, skipCovers: true });
      const c = meta.common || {};
      const f = meta.format || {};
      if (c.title && String(c.title).trim()) title = String(c.title).trim();
      const artistRaw = c.artist || c.albumartist || (Array.isArray(c.artists) ? c.artists.filter(Boolean).join(' / ') : '');
      if (artistRaw && String(artistRaw).trim()) artist = String(artistRaw).trim();
      if (Number.isFinite(f.duration) && f.duration > 0) durationMs = Math.round(f.duration * 1000);
    } catch (e) {
      logger.warn('cloud', 'metadata parse failed', { file: filePath, error: e && e.message ? e.message : String(e) });
    }
    title = title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || '未知曲目';
    artist = artist.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim();

    send({ stage: 'reading', percent: 6 });
    let data;
    try {
      data = await fs.promises.readFile(filePath);
    } catch (e) {
      return { ok: false, id, error: '读取文件失败，请检查文件权限或是否被占用' };
    }
    const md5 = crypto.createHash('md5').update(data).digest('hex');
    const uploadName = `${artist ? `${artist} - ` : ''}${title}.${ext}`;

    const res = await getBridge().invoke(
      'user/cloud/upload',
      {
        data,
        filename: md5,
        extendname: ext,
        name: uploadName,
        track_name: title,
        songname: title,
        author_name: artist,
        timelen: durationMs,
        filesize: data.length,
        onProgress: (info) => {
          if (info && typeof info === 'object') send(info);
        },
      },
      cookie
    );
    const body = res && res.body;
    const obj = body && typeof body === 'object' ? body : null;
    const st = obj && obj.status !== undefined && obj.status !== null ? Number(obj.status) : NaN;
    const ec = Number((obj && (obj.error_code ?? obj.errcode)) || 0) || 0;
    const httpOk = !res || res.status === 200 || res.status === undefined || res.status === 0;
    const ok = Boolean(obj) && httpOk && (!ec || ec === 0) && (st === 1 || st === 200 || (Number.isNaN(st) && obj.data !== undefined));
    if (!ok) {
      const error = cloudUploadErrorText(body, `上传失败（HTTP ${res ? res.status : '未知'}）`);
      logger.warn('cloud', 'upload failed', { file: filePath, http: res && res.status, error });
      return { ok: false, id, error };
    }
    const info = (obj.uploadInfo && typeof obj.uploadInfo === 'object' && obj.uploadInfo) || {};
    const matched = Boolean(info.matched);
    logger.info('cloud', 'upload ok', { file: filePath, size: data.length, matched, durationMs });
    send({ stage: 'done', percent: 100, matched });
    return {
      ok: true,
      id,
      matched,
      file: { name: uploadName, title, artist, size: data.length, duration: Math.round(durationMs / 1000) },
    };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    logger.error('cloud', 'upload exception', { file: filePath, error: msg });
    return { ok: false, id, error: cloudUploadErrorText({ msg }, '上传失败，请稍后重试') };
  }
});

}

module.exports = { registerCloudIpc };
