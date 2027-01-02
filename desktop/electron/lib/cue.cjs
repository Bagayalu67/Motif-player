/**
 * CUE 分轨解析（纯 Node，不依赖 Electron）：把 .cue 文本解析成虚拟曲目列表。
 * 支持 UTF-8 / GBK 自动识别、多个 FILE 段与整轨镜像文件的分轨时间计算。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CUE_AUDIO_EXTS = new Set(['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus']);

// 解析 .cue 文本（UTF-8 / GBK 自动识别），把整轨镜像文件切成可单独播放的虚拟曲目；
// 播放时由播放器按 cueStart / cueEnd 定位并在曲目结束处停住，实现整轨文件的无损分轨体验。
function decodeCueBuffer(buf) {
  let text = buf.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (/\uFFFD/.test(text)) {
    try {
      text = new TextDecoder('gbk').decode(buf);
    } catch (e) {
      /* 保留 utf8 结果 */
    }
  }
  return text;
}
function unquoteCue(v) {
  const t = String(v || '').trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  return t;
}
function findCueFolderCover(dir) {
  for (const name of ['cover.jpg', 'cover.jpeg', 'cover.png', 'folder.jpg', 'folder.png', 'front.jpg']) {
    const p = path.join(dir, name);
    try {
      if (fs.statSync(p).isFile()) return p;
    } catch (e) {
      /* try next */
    }
  }
  return '';
}
function parseCueSheet(cuePath, audioExts = CUE_AUDIO_EXTS) {
  let buf;
  try {
    buf = fs.readFileSync(cuePath);
  } catch (e) {
    return [];
  }
  const text = decodeCueBuffer(buf);
  const dir = path.dirname(cuePath);
  let album = '';
  let albumPerformer = '';
  let curFile = '';
  let cur = null;
  const rawTracks = [];
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    let m;
    if ((m = /^TITLE\s+(.+)$/i.exec(s))) {
      const v = unquoteCue(m[1]);
      if (cur) cur.title = v;
      else album = v;
    } else if ((m = /^PERFORMER\s+(.+)$/i.exec(s))) {
      const v = unquoteCue(m[1]);
      if (cur) cur.artist = v;
      else albumPerformer = v;
    } else if ((m = /^REM\s+GENRE\s+(.+)$/i.exec(s))) {
      /* genre ignored */
    } else if ((m = /^FILE\s+(.+?)(?:\s+(?:WAVE|MP3|BINARY|AIFF|FLAC))?\s*$/i.exec(s))) {
      curFile = unquoteCue(m[1]);
    } else if ((m = /^TRACK\s+(\d+)\s+(\w+)/i.exec(s))) {
      cur = { no: Number(m[1]), title: '', artist: '', file: curFile, start: null };
      rawTracks.push(cur);
    } else if ((m = /^INDEX\s+01\s+(\d+):(\d+):(\d+)/i.exec(s))) {
      if (cur) cur.start = Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 100;
    }
  }
  const folderCover = findCueFolderCover(dir);
  const valid = rawTracks
    .filter((t) => t.file && t.start != null)
    .map((t) => ({
      ...t,
      audioPath: path.isAbsolute(t.file) ? path.normalize(t.file) : path.resolve(dir, t.file),
    }))
    .filter((t) => audioExts.has(path.extname(t.audioPath).toLowerCase()))
    .filter((t) => {
      try {
        return fs.statSync(t.audioPath).isFile();
      } catch (e) {
        return false;
      }
    });
  // 同一个镜像文件可能被拆到多个 FILE 段外：按文件分组并只对同一文件内排序
  valid.sort((a, b) => (a.audioPath === b.audioPath ? a.start - b.start : a.no - b.no));
  const out = [];
  for (let i = 0; i < valid.length; i++) {
    const t = valid[i];
    const sameFile = valid.slice(i + 1).find((x) => x.audioPath === t.audioPath);
    const end = sameFile ? sameFile.start : null;
    const title = (t.title || '').trim() || `Track ${String(t.no).padStart(2, '0')}`;
    const artist = (t.artist || '').trim() || albumPerformer.trim() || '未知歌手';
    const duration = end != null && end > t.start ? Math.round(end - t.start) : 0;
    const key = crypto.createHash('sha1').update(`${cuePath}#${t.no}#${t.audioPath}`).digest('hex');
    out.push({
      id: key.slice(0, 16),
      file: t.audioPath,
      title,
      artist,
      album: album.trim() || path.basename(cuePath, path.extname(cuePath)),
      duration,
      coverFile: folderCover,
      cueStart: Math.round(t.start * 100) / 100,
      cueEnd: end != null && end > t.start ? Math.round(end * 100) / 100 : undefined,
    });
  }
  return out;
}

module.exports = { decodeCueBuffer, unquoteCue, findCueFolderCover, parseCueSheet };
