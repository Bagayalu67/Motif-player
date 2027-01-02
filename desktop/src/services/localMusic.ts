import { LocalMusicTrack, Song } from '../types';
import { getLocalMusicFolders } from './storage';
import { searchSongs } from './kugou';

/** 本地音频 / 内嵌封面缓存：由主进程 localmedia 协议提供（支持 Range 与 CORS） */
export const localAudioUrl = (file: string) => `localmedia://audio/?path=${encodeURIComponent(file)}`;
export const localImageUrl = (file?: string) => (file ? `localmedia://image/?path=${encodeURIComponent(file)}` : undefined);

export function isLocalMediaUrl(url?: string) {
  return Boolean(url && url.startsWith('localmedia://'));
}

export function localTrackToSong(track: LocalMusicTrack): Song {
  const cover = localImageUrl(track.coverFile);
  return {
    id: `local-${track.id}`,
    hash: `local-${track.id}`,
    title: track.title,
    artist: track.artist,
    album: track.album,
    duration: track.duration || 0,
    coverUrl: cover,
    coverUrls: cover ? [cover] : undefined,
    localFile: track.file,
    replayGainDb: track.replayGainDb,
    cueStart: track.cueStart,
    cueEnd: track.cueEnd,
    quality: '320',
  };
}

export interface LocalMusicScanResult {
  songs: Song[];
  /** 实际参与扫描的目录（系统音乐目录、下载目录与自定义文件夹） */
  dirs: string[];
  truncated: boolean;
}

/** 让主进程扫描磁盘上的本地音乐（音乐目录 + 下载目录 + 自定义文件夹）并读取标签 / 封面 / 时长 */
export async function scanLocalMusic(downloadDir?: string): Promise<LocalMusicScanResult> {
  const api = window.electronAPI;
  if (!api?.scanLocalMusic) return { songs: [], dirs: [], truncated: false };
  const folders = getLocalMusicFolders();
  const res = await api.scanLocalMusic({ folders, downloadDir: downloadDir || undefined });
  if (!res || !res.ok) throw new Error(res?.error || '扫描本地音乐失败');
  const songs = applyCachedLocalMatches((res.tracks || []).map(localTrackToSong));
  return { songs, dirs: res.dirs || [], truncated: Boolean(res.truncated) };
}

export async function chooseLocalMusicFolder(): Promise<string | null> {
  const api = window.electronAPI;
  if (!api?.chooseLocalMusicFolder) return null;
  const res = await api.chooseLocalMusicFolder();
  return res && res.ok && res.path ? res.path : null;
}

// ---------------- 本地音乐自动匹配在线封面 / 歌词 ----------------
// 本地文件没有酷狗 hash：用「标题 + 歌手」在线搜索最接近的一首，命中后缓存（按本地歌曲 id），
// 之后用作歌词查询与缺失封面的兜底，每首只请求一次。

export interface LocalOnlineMatch {
  id: string;
  hash: string;
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
}

const MATCH_PREFIX = 'sonify.v2.localMatch.';
const matchInflight = new Map<string, Promise<LocalOnlineMatch | null>>();

const normText = (s: string) =>
  String(s || '')
    .toLowerCase()
    .replace(/[\s_.,，。()（）[\]【】·'"’!?！？&＆-]/g, '')
    .trim();

export function getLocalMatch(songId: string): LocalOnlineMatch | null {
  try {
    const raw = localStorage.getItem(MATCH_PREFIX + songId);
    if (!raw) return null;
    const m = JSON.parse(raw);
    if (m && typeof m.id === 'string' && typeof m.hash === 'string') return m as LocalOnlineMatch;
  } catch (e) {
    /* ignore */
  }
  return null;
}

function saveLocalMatch(songId: string, match: LocalOnlineMatch) {
  try {
    localStorage.setItem(MATCH_PREFIX + songId, JSON.stringify(match));
  } catch (e) {
    /* ignore quota errors */
  }
}

/** 为本地歌曲匹配在线曲目信息（封面 / hash / 歌词用），无结果返回 null */
export function matchLocalSong(song: Song): Promise<LocalOnlineMatch | null> {
  if (!song || !song.id || !song.id.startsWith('local-')) return Promise.resolve(null);
  const cached = getLocalMatch(song.id);
  if (cached) return Promise.resolve(cached);
  const pending = matchInflight.get(song.id);
  if (pending) return pending;
  const job = (async (): Promise<LocalOnlineMatch | null> => {
    try {
      const artist = song.artist && song.artist !== '未知歌手' ? song.artist : '';
      const keyword = [song.title, artist].filter(Boolean).join(' ').trim();
      if (!keyword) return null;
      const { songs } = await searchSongs(keyword, 1, 8);
      if (!songs || !songs.length) return null;
      const t = normText(song.title);
      const a = normText(artist);
      const score = (c: Song) => {
        const ct = normText(c.title);
        const ca = normText(c.artist);
        let sc = 0;
        if (ct && t) {
          if (ct === t) sc += 60;
          else if (ct.includes(t) || t.includes(ct)) sc += 35;
        }
        if (a && ca) {
          if (ca === a) sc += 30;
          else if (ca.includes(a) || a.includes(ca)) sc += 15;
        }
        if (typeof c.duration === 'number' && typeof song.duration === 'number' && c.duration > 0 && song.duration > 0) {
          const diff = Math.abs(c.duration - song.duration);
          if (diff <= 3) sc += 20;
          else if (diff <= 8) sc += 10;
        }
        return sc;
      };
      let best = songs[0];
      let bestScore = score(best);
      for (const c of songs.slice(1)) {
        const sc = score(c);
        if (sc > bestScore) {
          best = c;
          bestScore = sc;
        }
      }
      // 分数过低说明只是模糊相关（例如翻唱 / 同名伴奏），宁可不匹配也不乱配
      if (bestScore < 35) return null;
      const match: LocalOnlineMatch = {
        id: String(best.id),
        hash: String(best.hash || ''),
        title: best.title,
        artist: best.artist,
        album: best.album,
        coverUrl: best.coverUrl,
      };
      saveLocalMatch(song.id, match);
      return match;
    } catch (e) {
      return null;
    } finally {
      matchInflight.delete(song.id);
    }
  })();
  matchInflight.set(song.id, job);
  return job;
}

/** 用已缓存的在线匹配给缺少内嵌封面的本地歌曲补上封面 */
export function applyCachedLocalMatches(songs: Song[]): Song[] {
  return songs.map((s) => {
    if (!s.id.startsWith('local-') || s.coverUrl) return s;
    const m = getLocalMatch(s.id);
    if (!m || !m.coverUrl) return s;
    return { ...s, coverUrl: m.coverUrl, coverUrls: [m.coverUrl] };
  });
}

/** 歌词查询用：把本地歌曲转换成匹配到的在线歌曲对象（保留原始 id 以便缓存命中） */
export async function matchSongForLyric(song: Song): Promise<Song | null> {
  if (!song || !song.id.startsWith('local-')) return null;
  const m = await matchLocalSong(song);
  if (!m || !m.hash) return null;
  const online: Song = {
    id: m.id,
    hash: m.hash,
    title: m.title,
    artist: m.artist,
    album: m.album || song.album,
    duration: song.duration,
    coverUrl: m.coverUrl,
  };
  return online;
}
