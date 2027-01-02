import { AudioQuality, ClimaxSegment, CollectionRef, LyricLine, Playlist, RankRef, Song, UserProfile } from '../types';
import { getCookie, isLoggedInCookie, mergeCookie } from './storage';
import { log } from './logger';

export class NeedLoginError extends Error {
  code = 'NEED_LOGIN';
  constructor(message = '请先登录酷狗概念版账号') {
    super(message);
  }
}

async function invoke(route: string, params: Record<string, any> = {}) {
  if (!window.electronAPI?.kgInvoke) {
    throw new Error('请在 Motify 桌面客户端中使用（浏览器模式无法访问酷狗接口）');
  }
  let res;
  try {
    res = await window.electronAPI.kgInvoke(route, params, getCookie());
  } catch (e) {
    log.error('kugou', 'invoke transport failed', { route, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
  if (res && res.cookies) mergeCookie(res.cookies);
  return res;
}

function decodeEntities(text: string) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function cleanText(input: unknown, fallback = '') {
  if (input === undefined || input === null) return fallback;
  return decodeEntities(String(input).replace(/<[^>]+>/g, '')).trim() || fallback;
}

export function fixImageUrl(url?: string, size = 400) {
  if (!url) return undefined;
  let u = String(url).trim();
  if (!u) return undefined;
  if (u.startsWith('//')) u = `https:${u}`;
  u = u.replace('{size}', String(size)).replace(/^http:\/\//i, 'https://');
  return u;
}

function firstString(...values: unknown[]) {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

/** 从多个封面字段里取第一个有效值并修复为 https 图片地址（简化 `fixImageUrl(it.a || it.b || it.c)` 样板） */
function pickCover(size: number, ...fields: unknown[]): string | undefined {
  const raw = firstString(...fields);
  return raw ? fixImageUrl(raw, size) : undefined;
}

/** 取第一个有效 ID（数组则取首项），0 / 空串视为无效 */
function firstId(...values: unknown[]) {
  for (let v of values) {
    if (Array.isArray(v)) v = v[0];
    if (v === undefined || v === null || v === '' || v === 0 || v === '0') continue;
    if (typeof v === 'number' || typeof v === 'string') return v;
  }
  return undefined;
}

export function normalizeSong(raw: any): Song | null {
  if (!raw || typeof raw !== 'object') return null;
  const ai = raw.audio_info && typeof raw.audio_info === 'object' ? raw.audio_info : {};
  // 榜单（rank/audio）没有顶层 hash，只有 audio_info.hash_128
  const hash = firstString(raw.hash, raw.FileHash, raw.Hash, ai.hash_128, ai.hash);
  if (!hash) return null;

  const singerInfo = Array.isArray(raw.singerinfo)
    ? raw.singerinfo.map((s: any) => cleanText(s?.name || s?.author_name)).filter(Boolean).join(' / ')
    : '';
  const authors = Array.isArray(raw.authors)
    ? raw.authors.map((a: any) => cleanText(a?.author_name || a?.name)).filter(Boolean).join(' / ')
    : '';
  const artist =
    cleanText(raw.author_name) ||
    cleanText(raw.SingerName) ||
    cleanText(raw.singername) ||
    authors ||
    singerInfo ||
    (Array.isArray(raw.singer) ? raw.singer.map((s: any) => s?.name).join(' / ') : '') ||
    '未知歌手';

  // Playlist tracks expose `hash` variants via relate_goods [{hash, bitrate, level}]
  // level：2 = 128k，4 = 320k，5 = 无损，6 = 高解析(Hi-Res)
  const goods: any[] = Array.isArray(raw.relate_goods) ? raw.relate_goods : [];
  const pickGood = (level: number, min: number, max: number) => {
    let best: any = null;
    for (const g of goods) {
      if (!g || !g.hash) continue;
      const lv = Number(g.level || 0);
      const br = Number(g.bitrate || 0);
      const hit = lv ? lv === level : br >= min && br < max;
      if (!hit) continue;
      if (!best || br > Number(best.bitrate || 0)) best = g;
    }
    return best?.hash as string | undefined;
  };

  const hash320 =
    firstString(raw.hash_320, raw.HQFileHash, ai.hash_320) || pickGood(4, 280, 700) || undefined;
  const hashFlac =
    firstString(raw.hash_flac, raw.SQFileHash, ai.hash_flac) || pickGood(5, 700, 1400) || undefined;
  const hashHighRaw =
    firstString(raw.hash_high, raw.ResFileHash, ai.hash_high) || pickGood(6, 1400, 100000) || undefined;
  const hashHigh = hashHighRaw && hashHighRaw !== '0' ? hashHighRaw : undefined;

  let title = cleanText(
    raw.songname ||
      raw.SongName ||
      raw.audio_name ||
      raw.ori_audio_name ||
      raw.OriSongName ||
      raw.name ||
      raw.filename
  );
  if (!title) title = '未知曲目';
  else if (artist !== '未知歌手') {
    // "歌手 - 歌名" 格式兜底：去掉开头的歌手前缀
    const stripped = title.replace(new RegExp(`^${artist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–—]\\s*`), '');
    if (stripped && stripped !== title) title = stripped;
  }

  const albumRaw = raw.album_info || raw.albuminfo;
  const albumObj = Array.isArray(albumRaw) ? albumRaw[0] || {} : albumRaw || {};
  const album =
    cleanText(
      raw.album_name ||
        raw.AlbumName ||
        albumObj.album_name ||
        albumObj.name
    ) || '未知专辑';

  let duration = Number(
    raw.duration ??
      raw.Duration ??
      raw.timelength ??
      raw.time_length ??
      raw.timelen ??
      raw.timelength_320 ??
      ai.timelength_128 ??
      ai.timelength_320 ??
      ai.timelength_flac ??
      ai.duration_128 ??
      ai.duration_320 ??
      ai.duration ??
      0
  );
  if (!Number.isFinite(duration) || duration <= 0) duration = 0;
  if (duration > 3600) duration = duration / 1000;

  const tp = raw.trans_param || {};
  const coverCandidates: string[] = [];
  const addCover = (v: unknown) => {
    if (typeof v !== 'string' || !v.trim()) return;
    const u = fixImageUrl(v, 400);
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) return;
    if (!coverCandidates.includes(u)) coverCandidates.push(u);
  };
  addCover(tp.union_cover);
  addCover(raw.Image);
  addCover(raw.ImageUrl);
  addCover(raw.album_img);
  addCover(raw.album_image);
  addCover(raw.sizable_cover);
  addCover(albumObj.cover);
  addCover(albumObj.sizable_cover);
  addCover(raw.album_info?.cover);
  addCover(raw.albuminfo?.cover);
  addCover(raw.imgurl);
  addCover(raw.cover);
  addCover(raw.cover_pic);
  addCover(raw.pic);
  addCover(tp.cover);
  addCover(raw.MvImage);
  const cover = coverCandidates[0];

  const best: AudioQuality = hashHigh ? 'high' : hashFlac ? 'flac' : hash320 ? '320' : '128';
  const payType = Number(raw.pay_type ?? raw.PayType ?? 0) || 0;
  const privilege = Number(raw.privilege ?? raw.Privilege ?? 0) || 0;
  // 取流接口（tracker）认的歌曲标识是 album_audio_id（混音 id）：搜索接口里叫 MixSongID，歌单曲目里叫 mixsongid。
  // 搜索结果的 `Audioid`、榜单/歌单里的 `audio_id` 是另一套旧 id，会和别的歌曲撞号，
  // 传给 tracker 会解析出别的音频（甚至完全无关的有声书）或直接提示无权限，绝不能使用。
  const albumAudioId = firstId(
    raw.album_audio_id,
    raw.mixsongid,
    raw.MixSongID,
    raw.mix_song_id,
    raw.mixSongId,
    ai.album_audio_id
  );
  const albumId = raw.album_id ?? raw.AlbumID ?? raw.album_info?.album_id;
  const mixSongId = firstId(raw.MixSongID, raw.mixsongid, raw.mix_song_id, raw.mixSongId) ?? albumAudioId;
  const singerIdRaw = Array.isArray(raw.SingerId) ? raw.SingerId[0] : raw.SingerId ?? raw.singer_id ?? raw.author_id ?? raw.authors?.[0]?.author_id;
  const mvHashRaw = firstString(raw.mv_hash, raw.MvHash, raw.mvhash, raw.video_hash);
  const mvHash = mvHashRaw && mvHashRaw !== '0' ? mvHashRaw : undefined;

  return {
    id: hash,
    hash,
    hash320,
    hashFlac,
    hashHigh,
    albumAudioId,
    albumId,
    artistId: singerIdRaw || undefined,
    mixSongId: mixSongId || undefined,
    mvHash,
    title,
    artist,
    album,
    duration: Math.round(duration),
    coverUrl: cover,
    coverUrls: coverCandidates,
    quality: best,
    payType,
    privilege,
  };
}

export function hashGradient(seed: string): [string, string] {
  const palettes: Array<[string, string]> = [
    ['#ff375f', '#ff9f0a'],
    ['#0a84ff', '#5e5ce6'],
    ['#30d158', '#0a84ff'],
    ['#bf5af2', '#ff375f'],
    ['#ff9f0a', '#ffd60a'],
    ['#64d2ff', '#bf5af2'],
    ['#5e5ce6', '#0a84ff'],
  ];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palettes[h % palettes.length];
}

// ---------------- API ----------------

export async function searchSongs(keyword: string, page = 1, pagesize = 30): Promise<{ songs: Song[]; total: number }> {
  const res = await invoke('search', { keywords: keyword, type: 'song', page, pagesize });
  const lists = res.body?.data?.lists || [];
  const songs = (Array.isArray(lists) ? lists : []).map(normalizeSong).filter(Boolean) as Song[];
  return { songs, total: Number(res.body?.data?.total || songs.length) };
}

export interface SearchArtist {
  id: string;
  name: string;
  avatar?: string;
  fans?: number;
  albumCount?: number;
  songCount?: number;
}

export interface SearchAlbum {
  id: string;
  name: string;
  artist: string;
  coverUrl?: string;
  publishDate?: string;
  songCount?: number;
  artistId?: number | string;
}

/** 搜索艺人（search type=author）：搜索结果页「艺人」标签，只保留有头像的认证歌手，过滤无头像的粉丝 / 搬运账号 */
export async function searchArtists(
  keyword: string,
  page = 1,
  pagesize = 30
): Promise<{ artists: SearchArtist[]; total: number; hasMore: boolean }> {
  const res = await invoke('search', { keywords: keyword, type: 'author', page, pagesize });
  const lists = Array.isArray(res.body?.data?.lists) ? res.body.data.lists : [];
  const seen = new Set<string>();
  const artists: SearchArtist[] = [];
  for (const it of lists) {
    // IsReal=1 才是认证的真实歌手；粉丝后援会 / 歌单号等账号 IsReal=0，且通常没有头像
    if (Number(it?.IsReal) !== 1) continue;
    const id = it?.AuthorId ?? it?.authorid ?? it?.singerid;
    const name = cleanText(it?.AuthorName || it?.author_name || it?.singername || '');
    const avatar = pickCover(240, it?.Avatar, it?.avatar, it?.singermid);
    if (id === undefined || id === null || !name || !avatar) continue;
    const key = String(id);
    if (seen.has(key)) continue;
    seen.add(key);
    artists.push({
      id: key,
      name,
      avatar,
      fans: Number(it?.FansNum || it?.fansnum || 0) || undefined,
      albumCount: Number(it?.AlbumCount || it?.album_count || 0) || undefined,
      songCount: Number(it?.AudioCount || it?.audio_count || 0) || undefined,
    });
  }
  return { artists, total: artists.length, hasMore: lists.length >= pagesize };
}

/** 搜索专辑（search type=album）：搜索结果页「专辑」标签 */
export async function searchAlbums(keyword: string, page = 1, pagesize = 30): Promise<{ albums: SearchAlbum[]; total: number }> {
  const res = await invoke('search', { keywords: keyword, type: 'album', page, pagesize });
  const lists = Array.isArray(res.body?.data?.lists) ? res.body.data.lists : [];
  const seen = new Set<string>();
  const albums: SearchAlbum[] = [];
  for (const it of lists) {
    const id = it?.albumid ?? it?.album_id;
    const name = cleanText(it?.albumname || it?.album_name || '');
    if (id === undefined || id === null || !name) continue;
    const key = String(id);
    if (seen.has(key)) continue;
    seen.add(key);
    const sid = it?.singerid;
    albums.push({
      id: key,
      name,
      artist: cleanText(it?.singer || it?.author_name || '') || '未知歌手',
      coverUrl: pickCover(400, it?.img, it?.cover, it?.sizable_cover),
      publishDate: cleanText(it?.publish_time || it?.publish_date || '') || undefined,
      songCount: Number(it?.songcount || it?.song_count || 0) || undefined,
      artistId: sid !== undefined && sid !== null && String(sid) !== '0' ? String(sid) : undefined,
    });
  }
  return { albums, total: Number(res.body?.data?.total || albums.length) };
}

export async function fetchHotSearch(): Promise<string[]> {
  try {
    const res = await invoke('search/hot', {});
    const groups = res.body?.data?.list || [];
    const words: string[] = [];
    for (const g of groups) {
      for (const kw of g.keywords || []) {
        if (kw.keyword && !words.includes(kw.keyword)) words.push(kw.keyword);
      }
    }
    return words.slice(0, 20);
  } catch (e) {
    return [];
  }
}

/** 搜索联想词条（酷狗 /v2/getSearchTip，输入时即时提示，失败时静默返回空数组） */
export async function fetchSearchSuggestions(keyword: string): Promise<string[]> {
  const kw = keyword.trim();
  if (!kw) return [];
  try {
    const res = await invoke('search/suggest', {
      keywords: kw,
      musicTipCount: 10,
      correctTipCount: 4,
      albumTipCount: 0,
      mvTipCount: 0,
    });
    const groups = Array.isArray(res.body?.data) ? res.body.data : [];
    const out: string[] = [];
    for (const g of groups) {
      const rows = Array.isArray(g?.RecordDatas) ? g.RecordDatas : [];
      for (const row of rows) {
        const w = typeof row?.HintInfo === 'string' ? row.HintInfo.trim() : '';
        // 跳过带跳转活动的运营词，只留能直接搜索的词条
        if (!w || row?.jump || out.includes(w)) continue;
        out.push(w);
      }
    }
    return out.slice(0, 8);
  } catch (e) {
    return [];
  }
}

export async function fetchEveryday(): Promise<{ date: string; songs: Song[] }> {
  const res = await invoke('everyday/recommend', {});
  const list = res.body?.data?.song_list || [];
  const songs = (Array.isArray(list) ? list : []).map(normalizeSong).filter(Boolean) as Song[];
  return { date: String(res.body?.data?.creation_date || ''), songs };
}

export async function fetchTopPlaylists(page = 1, pagesize = 12): Promise<Playlist[]> {
  const res = await invoke('top/playlist', { page, pagesize, withsong: 0 });
  const list = res.body?.data?.special_list || [];
  return (Array.isArray(list) ? list : []).map((it: any) => ({
    id: String(it.global_collection_id || it.specialid || it.pic),
    title: cleanText(it.specialname || it.show || '推荐歌单'),
    coverUrl: pickCover(400, it.flexible_cover, it.imgurl, it.pic),
    creator: cleanText(it.nickname) || '酷狗音乐',
    count: Number(it.songcount || it.percount || 0) || undefined,
    playCount: Number(it.play_count || it.collectcount || 0) || undefined,
    description: cleanText(it.intro) || undefined,
    kind: 'top' as const,
  }));
}

export async function fetchRanks(): Promise<RankRef[]> {
  const res = await invoke('rank/list', { withsong: 0 });
  const list = res.body?.data?.info || [];
  return (Array.isArray(list) ? list : [])
    .filter((it: any) => it && (it.rankid || it.id))
    .map((it: any) => ({
      id: it.id ?? it.rankid,
      rankid: it.rankid ?? it.id,
      rankCid: it.rank_cid,
      title: cleanText(it.rankname || '排行榜'),
      coverUrl: pickCover(400, it.album_img_9, it.imgurl, it.img_9, it.sizable_cover),
      description: cleanText(it.intro) || undefined,
    }))
    .slice(0, 12);
}

export async function fetchRankSongs(
  ref: { rankid: number | string; rankCid?: number | string },
  page = 1,
  pagesize = 30
): Promise<{ songs: Song[]; total: number }> {
  const res = await invoke('rank/audio', {
    rankid: ref.rankid,
    rank_cid: ref.rankCid || 0,
    page,
    pagesize,
  });
  const list = res.body?.data?.songlist || [];
  const songs = (Array.isArray(list) ? list : []).map(normalizeSong).filter(Boolean) as Song[];
  return { songs, total: Number(res.body?.data?.total || res.body?.total || songs.length) };
}

export async function fetchPlaylistTracks(
  collection: { id: string; listid?: number | string; kind?: string },
  page = 1,
  pagesize = 30
): Promise<{ songs: Song[]; total: number }> {
  const res = await invoke('playlist/track/all', { id: collection.id, page, pagesize });
  let list = res.body?.data?.songs || [];
  let total = Number(res.body?.data?.count || list.length);
  if ((!list || !list.length) && collection.listid !== undefined) {
    const res2 = await invoke('playlist/track/all/new', { listid: collection.listid, page, pagesize: 300 });
    const list2 = res2.body?.songs || res2.body?.data?.songs || res2.body?.data?.info || [];
    if (Array.isArray(list2) && list2.length) {
      list = list2;
      total = list2.length;
    }
  }
  const songs = (Array.isArray(list) ? list : []).map(normalizeSong).filter(Boolean) as Song[];
  return { songs, total };
}

/** 获取歌曲高潮片段（酷狗 expendablekmrcdn /v1/audio_climax/audio，返回毫秒时间戳） */
export async function fetchSongClimax(hash: string): Promise<ClimaxSegment[]> {
  if (!hash) return [];
  try {
    const res = await invoke('song/climax', { hash });
    const list: any[] = Array.isArray(res.body?.data) ? res.body.data : [];
    const out: ClimaxSegment[] = [];
    for (const it of list) {
      const start = Number(it?.start_time) / 1000;
      const end = Number(it?.end_time) / 1000;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || start < 0) continue;
      out.push({ start, end });
    }
    return out.sort((a, b) => a.start - b.start);
  } catch (e) {
    log.error('kugou', 'climax failed', { hash, error: e instanceof Error ? e.message : String(e) });
    return [];
  }
}

export async function fetchLyric(song: Song): Promise<{ lines: LyricLine[]; hasTranslation: boolean }> {
  if (song.localFile) return { lines: [], hasTranslation: false };
  try {
    const res = await invoke('lyric', {
      hash: song.hash,
      albumAudioId: song.albumAudioId || 0,
      duration: song.duration || 0,
      keyword: `${song.title} ${song.artist}`.replace(/\s+/g, ' '),
    });
    return { lines: res.body?.lines || [], hasTranslation: Boolean(res.body?.hasTranslation) };
  } catch (e) {
    return { lines: [], hasTranslation: false };
  }
}

export async function fetchSongUrl(song: Song, quality: AudioQuality): Promise<{ url: string; quality: AudioQuality }> {
  // 本地音乐：磁盘文件直接走 localmedia 协议，不需要登录与线上取流
  if (song.localFile) return { url: `localmedia://audio/?path=${encodeURIComponent(song.localFile)}`, quality };
  if (!isLoggedInCookie()) throw new NeedLoginError();
  // 酷狗云盘歌曲：走云盘地址接口（普通 tracker 不认识云盘文件 hash）
  if (song.cloud) {
    const res = await invoke('user/cloud/url', {
      hash: song.hash,
      name: song.cloudName || `${song.title}.${song.hash}`,
      album_audio_id: song.albumAudioId || 0,
      audio_id: song.albumAudioId || 0,
    });
    const url = res.body?.data?.url || res.body?.url;
    if (url && typeof url === 'string') return { url, quality };
    throw new Error(res.body?.data?.msg || res.body?.msg || '获取云盘播放地址失败');
  }
  const res = await invoke('song/url', {
    hash128: song.hash,
    hash320: song.hash320 || '',
    hashFlac: song.hashFlac || '',
    hashHigh: song.hashHigh || '',
    albumAudioId: song.albumAudioId || 0,
    mixSongId: song.mixSongId || 0,
    albumId: song.albumId || 0,
    duration: song.duration || 0,
    title: song.title || '',
    artist: song.artist || '',
    quality,
  });
  const code = res.body?.error_code;
  if (res.status === 401 || code === 'NEED_LOGIN') {
    throw new NeedLoginError(res.body?.msg || '登录已失效，请重新登录');
  }
  const url = res.body?.url;
  if (res.status === 200 && typeof url === 'string' && url) {
    return { url, quality: (res.body?.quality as AudioQuality) || quality };
  }
  throw new Error(res.body?.msg || '无法获取播放地址');
}

// ---------------- Login / Account ----------------

export async function loginQrKey(): Promise<{ key: string; qrDataUrl?: string }> {
  const res = await invoke('login/qr/key', {});
  const key = res.body?.data?.qrcode;
  if (!key) throw new Error(res.body?.msg || '获取登录二维码失败');
  return { key: String(key), qrDataUrl: res.body?.data?.qrcode_img };
}

export async function loginQrCreate(key: string): Promise<string> {
  const res = await invoke('login/qr/create', { key, qrimg: true });
  const base64 = res.body?.data?.base64;
  if (!base64) throw new Error('生成二维码图片失败');
  return base64;
}

export async function loginQrCheck(key: string): Promise<{ status: number; cookie: Record<string, string> }> {
  const res = await invoke('login/qr/check', { key });
  const status = Number(res.body?.data?.status ?? 0);
  return { status, cookie: getCookie() };
}

function bodyMessage(body: any, fallback: string): string {
  if (!body) return fallback;
  const msg = body.data ?? body.msg ?? body.message ?? body.error ?? body.errmsg;
  if (typeof msg === 'string' && msg.trim()) return msg.trim();
  return fallback;
}

function getHeader(res: { headers?: Record<string, string> }, name: string): string {
  const headers = res.headers || {};
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target && headers[key]) return String(headers[key]);
  }
  return '';
}

function extractEventId(res: { body?: any; headers?: Record<string, string> }): string {
  const body = res.body || {};
  const value =
    body.ssaCode ??
    body.ssa_code ??
    getHeader(res, 'ssa-code') ??
    body?.data?.event_id ??
    body?.data?.eventId ??
    '';
  return typeof value === 'string' ? value.trim() : '';
}

/** 发送手机验证码 */
export async function sendSmsCode(mobile: string): Promise<void> {
  const res = await invoke('captcha/sent', { mobile });
  const body = res.body || {};
  const errorCode = Number(body.error_code ?? body.err_code ?? 0);
  const ok = res.status === 200 && (body.status === 1 || errorCode === 0);
  if (!ok) throw new Error(bodyMessage(body, '验证码发送失败，请稍后重试'));
}

/** 手机验证码登录 */
export async function loginBySms(mobile: string, code: string): Promise<void> {
  const res = await invoke('login/cellphone', { mobile, code });
  const body = res.body || {};
  if (body.status === 1 && isLoggedInCookie()) return;
  throw new Error(bodyMessage(body, '登录失败，请检查验证码是否正确'));
}

export interface PasswordLoginHooks {
  onVerifyStage?: (stage: string) => void;
}

/** 账号密码登录（如触发酷狗安全验证，会拉起腾讯验证码窗口） */
export async function loginByPassword(username: string, password: string, hooks: PasswordLoginHooks = {}): Promise<void> {
  let res = await invoke('login', { username, password });
  if (res.body?.status === 1 && isLoggedInCookie()) return;

  const errorCode = Number(res.body?.error_code ?? res.body?.err_code ?? res.body?.errcode ?? 0);
  const eventId = extractEventId(res);

  if ((errorCode === 20028 || errorCode === 20029 || eventId) && eventId) {
    hooks.onVerifyStage?.('正在获取安全验证信息…');
    const infoRes = await invoke('get/verify/info', { eventid: eventId });
    const info = infoRes.body?.data || {};
    const vType = Number(info.v_type || 0);
    const txappid = String(info.txappid || '').trim();

    if (vType === 23 && txappid) {
      if (!window.electronAPI?.openCaptcha) {
        throw new Error('当前环境无法打开安全验证窗口，请改用验证码或扫码登录');
      }
      hooks.onVerifyStage?.('请在弹出的窗口中完成安全验证…');
      const cap = await window.electronAPI.openCaptcha(txappid);
      if (!cap.ok || !cap.ticket || !cap.randstr) {
        throw new Error(cap.error || '已取消安全验证');
      }
      hooks.onVerifyStage?.('安全验证通过，正在登录…');
      const verifycode = `KGCodeTX|${JSON.stringify({ ticket: cap.ticket, randstr: cap.randstr, txappid })}`;
      const verifyRes = await invoke('sidedt', { eventid: eventId, v_type: vType, verifycode });
      if (verifyRes.body?.status !== 1) {
        throw new Error(bodyMessage(verifyRes.body, '安全验证未通过，请重新验证'));
      }
      res = await invoke('login', { username, password });
      if (res.body?.status === 1 && isLoggedInCookie()) return;
      const retryEvent = extractEventId(res);
      if (retryEvent || Number(res.body?.error_code ?? 0) === 20028) {
        throw new Error('安全验证已完成，但酷狗仍拒绝本次登录，请改用验证码或扫码登录');
      }
      throw new Error(bodyMessage(res.body, '登录失败，请检查账号和密码'));
    }

    if (vType === 32) {
      throw new Error('该账号需要短信安全验证，请改用「验证码登录」');
    }
    if (vType === 38) {
      throw new Error('该账号需要先在酷狗 App 中确认登录，请改用「扫码登录」');
    }
    throw new Error('该账号触发了酷狗安全验证，请改用「验证码登录」或「扫码登录」');
  }

  throw new Error(bodyMessage(res.body, '登录失败，请检查账号和密码'));
}

export async function fetchUserDetail(): Promise<UserProfile> {
  const res = await invoke('user/detail', {});
  const d = res.body?.data || {};
  if (res.status !== 200 || !d || (!d.nickname && !d.userid && !d.username)) {
    throw new Error(res.body?.msg || '获取账号信息失败');
  }
  const firstPic = Array.isArray(d.pic) ? d.pic[0] : d.pic;
  const avatarRaw =
    (typeof firstPic === 'string' ? firstPic : firstPic?.url || firstPic?.pic) ||
    d.avatar ||
    d.user_pic ||
    d.headimg ||
    d.picUrl ||
    d.userpic ||
    '';
  const avatar = typeof avatarRaw === 'string' && avatarRaw ? fixImageUrl(avatarRaw, 200) : undefined;
  const cookie = getCookie();
  return {
    userid: String(d.userid || d.uid || cookie.userid || ''),
    nickname: cleanText(d.nickname || d.username || d.nick_name || '酷狗用户'),
    avatar,
    vipType: Number(d.vip_type ?? d.vipType ?? 0) || 0,
    token: cookie.token || '',
  };
}

export async function fetchUserPlaylists(): Promise<Playlist[]> {
  const res = await invoke('user/playlist', { page: 1, pagesize: 50 });
  const info = res.body?.data?.info || res.body?.info || [];
  const cookie = getCookie();
  if (!Array.isArray(info)) return [];
  return info
    .map((it: any) => {
      // 写操作（删除 / 取消收藏 / 加歌 / 排序）用的都是「用户歌单 listid」（it.listid）；
      // 收藏歌单的 list_create_listid 是原歌单 id，不能拿来当 listid 用
      const listid = it.listid ?? it.list_create_listid ?? it.specialid ?? it.list_id;
      const gid =
        it.global_collection_id ||
        it.gid ||
        it.specialid ||
        `collection_3_${it.list_create_userid || cookie.userid}_${listid}_${it.list_create_version ?? 0}`;
      return {
        id: String(gid),
        title: cleanText(it.list_name || it.name || it.specialname || it.title || '未命名歌单'),
        coverUrl: pickCover(300, it.list_icon, it.list_cover, it.list_pic, it.pic, it.imgurl, it.cover, it.img),
        creator: cleanText(it.list_create_username || it.nickname || it.username) || undefined,
        count: Number(it.song_count ?? it.total ?? it.count ?? 0) || undefined,
        description: cleanText(it.intro || it.description) || undefined,
        kind: 'user' as const,
        listid,
        listType: Number(it.type ?? it.list_type ?? 0) || 0,
        isDef: Number(it.is_def ?? 0) || 0,
        createGid: it.list_create_gid || it.parent_global_collection_id || undefined,
      };
    })
    .filter((p: Playlist) => p.id && p.title);
}

/**
 * 在酷狗云端新建歌单（云歌单 /playlist/add，type=0 创建、is_pri=0 公开），返回刷新后的账号歌单列表与新建出的歌单。
 * existingIds 用于在刷新后的列表里识别出刚刚创建的那一个。
 */
export async function createCloudPlaylist(
  name: string,
  existingIds: string[]
): Promise<{ list: Playlist[]; created: Playlist }> {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录后再新建歌单');
  const cookie = getCookie();
  const res = await invoke('playlist/add', {
    name,
    type: 0,
    is_pri: 0,
    source: 1,
    list_create_userid: cookie.userid,
    list_create_listid: 0,
    list_create_gid: '',
  });
  const body = res.body || {};
  const errCode = Number(body.error_code ?? body.errcode ?? 0);
  if (errCode === 20010 || errCode === 20018) throw new NeedLoginError('登录已失效，请重新登录');
  const list = await fetchUserPlaylists();
  const prev = new Set(existingIds);
  const created = list.find((p) => p.title === name && !prev.has(p.id)) || null;
  if (!created) {
    throw new Error(body.msg || body.errmsg || body.message || '云端未返回新建的歌单，请稍后点「刷新歌单」查看');
  }
  return { list, created };
}

/** 云端收藏歌单成功后返回的标识 */
export interface CloudCollectResult {
  /** 云端新建的收藏歌单 listid（取消收藏时用） */
  listid: number | string;
  /** 云端收藏歌单自身的 global_collection_id */
  gid: string;
}

/**
 * 把浏览到的在线歌单真正收藏到酷狗账号云端（/cloudlist.service/v5/add_list，type=1）。
 * 云端需要「原歌单」的创建信息，先用 /v3/get_list_info 按 global_collection_id 取详情，
 * 再提交 name / list_create_userid / list_create_listid / list_create_gid。
 */
export async function collectCloudPlaylist(collection: {
  id: string;
  title: string;
  listid?: number | string;
}): Promise<CloudCollectResult> {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录酷狗概念版账号后再收藏到云端');
  const detailRes = await invoke('playlist/detail', { ids: collection.id });
  const dBody = detailRes.body || {};
  const detailCode = Number(dBody.error_code ?? 0);
  if (detailCode === 20010 || detailCode === 20018) throw new NeedLoginError('登录已失效，请重新登录');
  const info = Array.isArray(dBody.data) ? dBody.data[0] : null;
  const createUserid = Number(info?.list_create_userid ?? 0);
  const createListid = Number(info?.list_create_listid ?? collection.listid ?? 0);
  const createGid = String(info?.list_create_gid || info?.global_collection_id || info?.parent_global_collection_id || collection.id);
  if (!info || !createUserid || !createListid) {
    throw new Error('酷狗未返回该歌单的创建信息，无法收藏到云端');
  }
  const res = await invoke('playlist/add', {
    name: cleanText(info.name) || collection.title,
    type: 1,
    source: Number(info.source ?? 1) || 1,
    list_create_userid: createUserid,
    list_create_listid: createListid,
    list_create_gid: createGid,
  });
  const body = res.body || {};
  const code = Number(body.error_code ?? body.errcode ?? 0);
  if (code === 20010 || code === 20018) throw new NeedLoginError('登录已失效，请重新登录');
  if (code && code !== 0) throw new Error(body.msg || body.errmsg || body.message || '酷狗云端收藏失败');
  const created = body.data?.info || {};
  const listid = Number(created.listid ?? 0);
  if (!listid) throw new Error('酷狗云端未返回收藏歌单，请稍后刷新歌单查看');
  return { listid, gid: String(created.global_collection_id || '') };
}

/** 酷狗云端删除歌单：自建歌单（type=0）直接删除，收藏歌单（type=1）取消收藏 */
export async function deleteCloudPlaylist(p: Playlist): Promise<void> {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录后再删除歌单');
  const res = await invoke('playlist/del', {
    listid: p.listid ?? p.id,
    type: p.isDef === 1 ? 0 : Number(p.listType ?? 0),
  });
  const body = res.body || {};
  const code = Number(body.error_code ?? body.errcode ?? 0);
  if (code === 20010 || code === 20018) throw new NeedLoginError('登录已失效，请重新登录');
  if (code && code !== 0) throw new Error(body.msg || body.errmsg || body.message || '云端删除歌单失败');
  // 云端有时返回成功但实际没删（参数不对 / 静默失败），重新拉取账号歌单确认它真的消失了
  const check = await invoke('user/playlist', { page: 1, pagesize: 50 });
  const info = check.body?.data?.info || check.body?.info || [];
  const still = Array.isArray(info)
    ? info.find(
        (x: any) =>
          Number(x.listid) === Number(p.listid) &&
          Number(x.type ?? 1) === Number(p.listType ?? 0)
      )
    : null;
  if (still) throw new Error('酷狗云端没有删除成功，请稍后重试或到酷狗 App 里操作');
}

/** 酷狗云端重命名歌单（云歌单 /playlist/update：需要账号当前的 total_ver 与歌单 type / sort） */
export async function renameCloudPlaylist(p: Playlist, name: string): Promise<void> {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录后再修改歌单名称');
  const res = await invoke('user/playlist', { page: 1, pagesize: 50 });
  const data = res.body?.data || {};
  const info = Array.isArray(data.info) ? data.info : [];
  const item = info.find((x: any) => String(x.listid) === String(p.listid ?? p.id));
  if (!item) throw new Error('账号歌单里找不到这个歌单，可能已被删除');
  const up = await invoke('playlist/update', {
    listid: item.listid,
    total_ver: Number(data.total_ver || 0),
    type: Number(item.type ?? p.listType ?? 0),
    name,
    sort: Number(item.sort || 0),
    tags: item.tags || '',
    intro: item.intro || '',
  });
  const body = up.body || {};
  const code = Number(body.error_code ?? body.errcode ?? 0);
  if (code === 20010 || code === 20018) throw new NeedLoginError('登录已失效，请重新登录');
  if (code && code !== 0) throw new Error(body.msg || body.errmsg || body.message || '云端改名失败');
}

export function collectionFromPlaylist(p: Playlist): CollectionRef {
  return {
    kind: 'playlist',
    id: p.id,
    title: p.title,
    coverUrl: p.coverUrl,
    creator: p.creator,
    description: p.description,
    listid: p.listid,
    total: p.count,
  };
}

// ---------------- Artist / Album ----------------

export interface ArtistInfo {
  id: string;
  name: string;
  avatar?: string;
  description?: string;
  songCount?: number;
  albumCount?: number;
  fans?: number;
}

export async function fetchArtistDetail(id: number | string): Promise<ArtistInfo> {
  const res = await invoke('artist/detail', { id });
  const d = res.body?.data || {};
  const introRaw = Array.isArray(d.long_intro) ? d.long_intro[0]?.content : d.intro;
  return {
    id: String(d.author_id || id),
    name: cleanText(d.author_name || '艺人'),
    avatar: pickCover(400, d.sizable_avatar, d.avatar),
    description: cleanText(introRaw) || undefined,
    songCount: Number(d.song_count ?? d.audio_count ?? 0) || undefined,
    albumCount: Number(d.album_count ?? 0) || undefined,
    fans: Number(d.fansnums ?? 0) || undefined,
  };
}

export async function fetchArtistSongs(
  id: number | string,
  page = 1,
  pagesize = 30
): Promise<{ songs: Song[]; total: number }> {
  const res = await invoke('artist/audios', { id, page, pagesize, sort: 'hot' });
  const list = res.body?.data || [];
  const songs = (Array.isArray(list) ? list : [])
    .map((raw: any) => {
      const flattened = {
        ...raw,
        Audioid: raw.audio_id,
        MixSongID: raw.mixsongid ?? raw.album_audio_id,
        album_audio_id: undefined,
        album_name: raw.album_name,
        Image: raw.trans_param?.union_cover,
        authors: raw.author_name ? [{ author_id: raw.author_id, author_name: raw.author_name }] : raw.authors,
      };
      return normalizeSong(flattened);
    })
    .filter(Boolean) as Song[];
  return { songs, total: Number(res.body?.total || songs.length) };
}

export interface ArtistAlbum {
  id: string;
  name: string;
  coverUrl?: string;
  publishDate?: string;
  songCount?: number;
}

/** 歌手专辑列表（artist/albums → kmr/v1/author/albums），分页 */
export async function fetchArtistAlbums(
  artistId: number | string,
  page = 1,
  pagesize = 30
): Promise<{ albums: ArtistAlbum[]; total: number }> {
  const res = await invoke('artist/albums', { id: artistId, page, pagesize });
  const d = res.body?.data;
  const rawList = Array.isArray(d)
    ? d
    : Array.isArray(d?.info)
      ? d.info
      : Array.isArray(d?.albums)
        ? d.albums
        : Array.isArray(d?.list)
          ? d.list
          : Array.isArray(res.body?.info)
            ? res.body.info
            : [];
  const seen = new Set<string>();
  const albums: ArtistAlbum[] = [];
  for (const it of rawList) {
    const id = String(it?.album_id || it?.albumid || it?.id || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const count = Number(it?.song_count ?? it?.songcount ?? it?.music_count ?? 0);
    albums.push({
      id,
      name: cleanText(it?.album_name || it?.name || '专辑'),
      coverUrl: pickCover(400, it?.sizable_cover, it?.cover, it?.album_cover, it?.imgurl),
      publishDate: cleanText(it?.publish_date || it?.publish_time || '') || undefined,
      songCount: count > 0 ? count : undefined,
    });
  }
  const total = Number(res.body?.total ?? (Array.isArray(d) ? undefined : d?.total) ?? albums.length);
  return { albums, total };
}

export interface AlbumInfo {
  id: string;
  name: string;
  coverUrl?: string;
  artist: string;
  /** 专辑歌手（第一位作者）的歌手 id，用于「查看歌手」/ 专辑页关注 */
  artistId?: number | string;
  description?: string;
  publishDate?: string;
  songCount?: number;
}

export async function fetchAlbumDetail(id: number | string): Promise<AlbumInfo> {
  const res = await invoke('album/detail', { id });
  const item = Array.isArray(res.body?.data) ? res.body.data[0] : res.body?.data || {};
  const authors = Array.isArray(item?.authors) ? item.authors : [];
  const authorText = authors
    .map((a: any) => cleanText(a?.author_name))
    .filter(Boolean)
    .join(' / ');
  const firstAuthor = authors[0] || {};
  const artistId =
    firstAuthor?.author_id ?? firstAuthor?.authorid ?? firstAuthor?.singerid ?? firstAuthor?.singer_id ?? item?.author_id ?? undefined;
  return {
    id: String(item?.album_id || id),
    name: cleanText(item?.album_name || '专辑'),
    coverUrl: pickCover(400, item?.sizable_cover, item?.cover),
    artist: cleanText(item?.author_name) || authorText || '未知歌手',
    artistId: artistId !== undefined && artistId !== null && artistId !== '' ? artistId : undefined,
    description: cleanText(item?.intro) || undefined,
    publishDate: cleanText(item?.publish_date) || undefined,
  };
}

function flattenAlbumTrack(raw: any): any {
  const base = raw?.base || {};
  const info = raw?.audio_info || {};
  const albumInfo = raw?.album_info || {};
  return {
    ...info,
    hash: info.hash,
    hash_320: info.hash_320,
    hash_flac: info.hash_flac,
    hash_high: info.hash_high,
    duration: info.duration ?? info.duration_320 ?? info.duration_flac ?? 0,
    Audioid: base.audio_id,
    MixSongID: base.album_audio_id,
    album_audio_id: undefined,
    album_id: base.album_id,
    album_name: albumInfo.album_name,
    songname: base.audio_name,
    author_name: base.author_name,
    authors: raw?.authors,
    Image: albumInfo.cover,
    trans_param: raw?.trans_param,
    pay_type: raw?.pay_type ?? base.pay_type,
    privilege: raw?.privilege ?? base.privilege,
  };
}

export async function fetchAlbumSongs(
  id: number | string,
  page = 1,
  pagesize = 30
): Promise<{ songs: Song[]; total: number }> {
  const res = await invoke('album/songs', { id, page, pagesize });
  const list = res.body?.data?.songs || [];
  const songs = (Array.isArray(list) ? list : []).map(flattenAlbumTrack).map(normalizeSong).filter(Boolean) as Song[];
  return { songs, total: Number(res.body?.data?.total || res.body?.total || songs.length) };
}

// ---------------- Comments / MV / Playlist add ----------------

export interface SongComment {
  id: string;
  content: string;
  userName: string;
  avatar?: string;
  time: string;
  likes: number;
  replies: number;
  /** 评论作者的用户 ID，用于判断是不是自己的评论 */
  userId?: string;
  /** 当前账号是否已点赞 */
  liked?: boolean;
  /** 楼层回复接口需要的 special_child_id */
  specialChildId?: string;
}

export async function fetchCommentCount(hash: string): Promise<number> {
  try {
    const res = await invoke('comment/count', { hash });
    const body = res.body || {};
    const key = hash.toUpperCase();
    const n = body[key] ?? body[hash] ?? body.data?.[key] ?? body.data?.count ?? 0;
    return Number(n) || 0;
  } catch (e) {
    return 0;
  }
}

export async function fetchComments(
  mixSongId: number | string,
  page = 1,
  pagesize = 30
): Promise<{ total: number; comments: SongComment[]; specialId?: string }> {
  const res = await invoke('comment/music', { mixsongid: mixSongId, page, pagesize });
  const body = res.body || {};
  if (res.status !== 200 || Number(body.err_code || 0) !== 0) {
    throw new Error(body.msg || body.message || '获取评论失败');
  }
  const list = Array.isArray(body.list) ? body.list : [];
  const comments = list.map(mapCommentItem);
  return {
    total: Number(body.count || body.combine_count || comments.length) || 0,
    comments,
    specialId: body.childrenid !== undefined && body.childrenid !== null ? String(body.childrenid) : undefined,
  };
}

function mapCommentItem(c: any): SongComment {
  return {
    id: String(c.id ?? c.cmtid ?? Math.random()),
    content: cleanText(c.content || c.pcontent || ''),
    userName: cleanText(c.user_name || '酷狗用户'),
    avatar: fixImageUrl(c.user_pic, 120),
    time: cleanText(c.addtime || ''),
    likes: Number(c.like?.count ?? c.like?.likenum ?? c.praise_num ?? 0) || 0,
    liked: Boolean(c.like?.haslike),
    userId: c.user_id !== undefined && c.user_id !== null ? String(c.user_id) : undefined,
    replies: Number(c.reply_num ?? c.comments_num ?? 0) || 0,
    specialChildId: c.special_child_id !== undefined && c.special_child_id !== null ? String(c.special_child_id) : undefined,
  };
}

function assertCommentResult(res: any, fallback: string) {
  if (typeof res.body === 'string') throw new Error(res.body.slice(0, 80) || fallback);
  const body = res.body || {};
  const errCode = Number(body.error_code ?? body.err_code ?? 0);
  const ok = res.status === 200 && !errCode && (body.status === undefined || Number(body.status) === 1);
  if (!ok) {
    if (errCode === 20010) throw new NeedLoginError('登录已失效，请重新登录');
    throw new Error(body.msg || body.message || body.errmsg || fallback);
  }
  return body;
}

/** 发表歌曲评论（真实同步到酷狗） */
export async function sendSongComment(mixSongId: number | string, content: string, specialId?: string) {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录酷狗概念版账号后再发表评论');
  const text = content.trim();
  if (!text) throw new Error('评论内容不能为空');
  const res = await invoke('comment/music/send', { content: text, mixsongid: mixSongId, ...(specialId ? { special_id: specialId } : {}) });
  return assertCommentResult(res, '发表评论失败');
}

/** 删除自己的评论（真实同步到酷狗；cid 为评论 ID） */
export async function deleteSongComment(cid: string, mixSongId: number | string, specialId?: string) {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录酷狗概念版账号');
  const res = await invoke('comment/music/del', { cid, mixsongid: mixSongId, ...(specialId ? { special_id: specialId } : {}) });
  return assertCommentResult(res, '删除评论失败');
}

/** 给评论点赞 / 取消点赞（t=1 点赞，t=0 取消） */
export async function likeSongComment(cid: string, t: 1 | 0, mixSongId: number | string, specialId?: string) {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录酷狗概念版账号');
  const res = await invoke('comment/like', { cid, t, mixsongid: mixSongId, ...(specialId ? { special_id: specialId } : {}) });
  return assertCommentResult(res, '点赞失败');
}

/** 「不感兴趣」：把歌曲加入酷狗内容黑名单（需登录，失败不影响本地记录） */
export async function blockSong(song: Song) {
  if (!isLoggedInCookie()) return;
  await invoke('blacklist', {
    label: 'song',
    hash: song.hash,
    name: `${song.artist} - ${song.title}`,
    mixsongid: song.mixSongId || song.albumAudioId || '',
  });
}

/** 查看某条评论下的回复（酷狗「楼层评论」接口：special_id 需要为该评论的 special_child_id） */
export async function fetchCommentReplies(
  mixSongId: number | string,
  commentId: string,
  specialChildId: string | undefined,
  page = 1,
  pagesize = 20
): Promise<{ total: number; comments: SongComment[] }> {
  const res = await invoke('comment/floor', {
    special_id: specialChildId || mixSongId,
    mixsongid: mixSongId,
    tid: commentId,
    page,
    pagesize,
  });
  const body = res.body || {};
  if (res.status !== 200 || Number(body.err_code ?? body.error_code ?? 0) !== 0) {
    throw new Error(body.message || body.msg || '获取回复失败');
  }
  const list = Array.isArray(body.list) ? body.list : [];
  const comments = list.map(mapCommentItem);
  return { total: Number(body.comments_num || body.count || comments.length) || 0, comments };
}

export async function fetchMvUrl(
  mvHash: string
): Promise<{ url: string; proxyUrl: string; size?: number }> {
  const res = await invoke('video/url', { hash: mvHash });
  const body = res.body || {};
  const key = Object.keys(body.data || {})[0];
  const info = key ? body.data[key] : null;
  const raw = info?.downurl || info?.backupdownurl?.[0] || '';
  if (!raw) throw new Error('暂无 MV 资源');
  // MV CDN 仅支持 http（https 握手失败），统一通过 kgmedia 本地代理以 http 拉流
  const url = String(raw);
  return {
    url,
    proxyUrl: `kgmedia://audio/?url=${encodeURIComponent(url)}`,
    size: Number(info?.filesize || 0) || undefined,
  };
}

/** 用歌名 + 歌手重新搜索，拿到带完整字段（mixSongId / mvHash / artistId / albumId）的最新歌曲对象 */
export async function resolveFreshSong(song: Song): Promise<Song | null> {
  try {
    const { songs } = await searchSongs(`${song.title} ${song.artist}`.trim(), 1, 5);
    return songs.find((s) => s.hash === song.hash || s.id === song.id) || songs[0] || null;
  } catch (e) {
    return null;
  }
}

/** 判断歌单是否为账号的「我喜欢」歌单（系统收藏歌单，listid 通常为 2） */
export function isLikedPlaylist(p: Playlist | null | undefined): boolean {
  if (!p || p.kind !== 'user') return false;
  const title = String(p.title || '').trim();
  if (title === '我喜欢' || title === '我喜爱') return true;
  return p.listid !== undefined && p.listid !== null && Number(p.listid) === 2;
}

/** 读取账号「我喜欢」歌单的全部歌曲（按接口顺序：最新收藏在前） */
export async function fetchLikedSongs(playlist: Playlist): Promise<Song[]> {
  const pagesize = 300;
  const out: Song[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= 20; page++) {
    const res = await invoke('playlist/track/all', { id: playlist.id, page, pagesize });
    const list = res.body?.data?.songs || [];
    const total = Number(res.body?.data?.count || 0);
    if (!Array.isArray(list) || !list.length) break;
    let added = 0;
    for (const raw of list) {
      const song = normalizeSong(raw);
      if (!song || seen.has(song.id)) continue;
      seen.add(song.id);
      out.push(song);
      added++;
    }
    if (list.length < pagesize || (total && out.length >= total) || added === 0) break;
  }
  return out;
}

async function findLikedFileId(song: Song, listid: number | string): Promise<number | null> {
  const pagesize = 300;
  const wantHash = String(song.hash || '').toUpperCase();
  const wantAudioId = song.albumAudioId !== undefined && song.albumAudioId !== null ? String(song.albumAudioId) : '';
  for (let page = 1; page <= 20; page++) {
    const res = await invoke('playlist/track/all/new', { listid, page, pagesize, type: 0 });
    const data = res.body?.data || {};
    const list = data.info || data.songs || res.body?.songs || [];
    const total = Number(data.count || 0);
    if (!Array.isArray(list) || !list.length) break;
    const hit = list.find((it: any) => {
      const h = firstString(it.hash, it.FileHash).toUpperCase();
      if (h && wantHash && h === wantHash) return true;
      if (wantAudioId) {
        const ids = [it.mixsongid, it.mixSongId, it.MixSongID, it.audio_id, it.Audioid]
          .filter((v) => v !== undefined && v !== null && v !== '')
          .map((v) => String(v));
        if (ids.includes(wantAudioId)) return true;
      }
      return false;
    });
    if (hit) {
      const fid = Number(hit.fileid ?? hit.file_id ?? 0);
      return Number.isFinite(fid) && fid > 0 ? fid : null;
    }
    if (list.length < pagesize || (total && page * pagesize >= total)) break;
  }
  return null;
}

/** 从账号「我喜欢」歌单移除歌曲（需要登录） */
export async function removeLikedSong(song: Song, playlist: Playlist): Promise<void> {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录后再管理「我喜欢」歌单');
  const cookie = getCookie();
  const listid = playlist.listid ?? playlist.id;
  const fileId = await findLikedFileId(song, listid);
  // 歌曲已经不在账号歌单里，无需再调用删除接口
  if (!fileId) return;
  const res = await invoke('playlist/tracks/del', {
    listid,
    userid: cookie.userid,
    token: cookie.token,
    fileids: String(fileId),
  });
  const body = res.body || {};
  const code = Number(body.error_code ?? body.errcode ?? 0);
  if (code === 20010) throw new NeedLoginError('登录已失效，请重新登录');
  if (code === 0 && (body.status === undefined || Number(body.status) === 1)) return;
  throw new Error(body.msg || body.errmsg || body.message || '从「我喜欢」移除失败');
}

export async function addSongToPlaylist(
  song: Song,
  playlist: Playlist
): Promise<void> {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录后再添加到歌单');
  const cookie = getCookie();
  const data = `${song.title}|${song.hash}|${song.albumId || 0}|${song.mixSongId || song.albumAudioId || 0}`;
  const res = await invoke('playlist/tracks/add', {
    listid: playlist.listid ?? playlist.id,
    data,
    userid: cookie.userid,
    token: cookie.token,
  });
  const body = res.body || {};
  const code = Number(body.error_code ?? body.errcode ?? body.status ?? 0);
  if (body.status === 1 || code === 1) return;
  if (code === 20010) throw new NeedLoginError('登录已失效，请重新登录');
  throw new Error(body.msg || body.errmsg || body.message || '添加到歌单失败');
}


// ---------------- 概念版发现卡片（频道推荐 / 曲风盲盒 / VIP 专属推荐） ----------------

export interface StyleBoxItem {
  id: string;
  title: string;
  desc?: string;
  coverUrl?: string;
  songs: Song[];
}

function cardResponseData(res: any, moduleName: string): any {
  const responses = res?.body?.data?.responses;
  if (!Array.isArray(responses)) return null;
  const hit =
    responses.find((r: any) => r?.module === moduleName) ||
    responses.find((r: any) => r?.body?.data && typeof r.body.data === 'object');
  const body = hit?.body;
  if (body && typeof body === 'object') return body.data || null;
  return null;
}

function mapStyleListItem(it: any): StyleBoxItem | null {
  const id = String(it?.label_id ?? it?.id ?? '');
  if (!id) return null;
  const songs = (Array.isArray(it?.song_list) ? it.song_list : [])
    .map((s: any) => normalizeSong(s))
    .filter(Boolean) as Song[];
  return {
    id,
    title: cleanText(it?.label_name || '曲风盲盒'),
    desc: cleanText(it?.label_desc) || undefined,
    coverUrl: pickCover(600, it?.top_cover_pic, it?.cover_pic),
    songs,
  };
}

/** 新歌速递分类 Tab（top/song → newsong_publish 的 rank_id） */
export type NewSongTab = 'all' | 'chinese' | 'eu' | 'korea' | 'japan';

export const NEW_SONG_TABS: Array<{ id: NewSongTab; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'chinese', label: '华语' },
  { id: 'eu', label: '欧美' },
  { id: 'korea', label: '韩国' },
  { id: 'japan', label: '日本' },
];

/** 新歌速递（top/song → musicadservice/container/v1/newsong_publish），按发行日期倒序，分页 */
export async function fetchNewSongs(
  tab: NewSongTab = 'all',
  page = 1,
  pagesize = 12
): Promise<{ songs: Song[]; total: number }> {
  const res = await invoke('top/song', { tab, page, pagesize });
  const list = Array.isArray(res.body?.data) ? res.body.data : [];
  const seen = new Set<string>();
  const songs: Song[] = [];
  for (const raw of list) {
    const s = normalizeSong(raw);
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    songs.push(s);
  }
  return { songs, total: Number(res.body?.total || songs.length) };
}

export async function fetchStyleBoxes(): Promise<StyleBoxItem[]> {
  try {
    const res = await invoke('discovery/card/recommend', { cards: [3103], parse: true });
    const data = cardResponseData(res, 'y_style');
    const list = Array.isArray(data?.tag_list) ? data.tag_list : [];
    return list.map(mapStyleListItem).filter(Boolean) as StyleBoxItem[];
  } catch (e) {
    log.warn('kugou', 'style box failed', { error: e instanceof Error ? e.message : String(e) });
    return [];
  }
}

export async function fetchStyleBoxSongs(tagid: string): Promise<{ songs: Song[]; total: number }> {
  const res = await invoke('discovery/card/tag', { tagid });
  const list = Array.isArray(res.body?.data?.tag_list) ? res.body.data.tag_list : [];
  const hit = list.find((it: any) => String(it?.label_id ?? it?.id) === String(tagid)) || list[0];
  const songs = (Array.isArray(hit?.song_list) ? hit.song_list : [])
    .map((s: any) => normalizeSong(s))
    .filter(Boolean) as Song[];
  return { songs, total: songs.length };
}

export async function fetchVipRecommend(): Promise<Song[]> {
  try {
    const res = await invoke('discovery/card/recommend', { cards: [3006], parse: true });
    const data = cardResponseData(res, 'y_song_module_6');
    const list = Array.isArray(data?.song_list) ? data.song_list : [];
    return list.map((s: any) => normalizeSong(s)).filter(Boolean) as Song[];
  } catch (e) {
    log.warn('kugou', 'vip recommend failed', { error: e instanceof Error ? e.message : String(e) });
    return [];
  }
}

// ---------------- 酷狗云盘 ----------------

export interface CloudLibrary {
  songs: Song[];
  total: number;
  usedSize?: number;
  maxSize?: number;
}

function normalizeCloudSong(it: any): Song | null {
  const hash = String(it?.hash || '').trim();
  if (!hash) return null;
  const rawName = cleanText(it?.name || '');
  const base = rawName.replace(/\.[a-z0-9]{2,5}$/i, '');
  const ext = String(it?.ext || rawName.split('.').pop() || '').toLowerCase();
  let artist = cleanText(it?.author_name || '') || '未知歌手';
  let title = base;
  const m = base.match(/^(.+?)\s*[-–—]\s*(.+)$/);
  if (m) {
    if (artist === '未知歌手') artist = m[1].trim();
    title = m[2].trim();
  } else if (artist !== '未知歌手' && base.startsWith(artist)) {
    const rest = base.slice(artist.length).replace(/^[-–—\s]+/, '').trim();
    if (rest) title = rest;
  }
  const audioId = it?.kmr_album_audio_id || it?.album_audio_id || 0;
  const rawFileId =
    it?.fileid ?? it?.file_id ?? it?.kv_id ?? it?.kvId ?? it?.fileId ?? it?.audio_info?.fileid ?? it?.audio_info?.kv_id ?? it?.id;
  const cloudFileId =
    typeof rawFileId === 'number'
      ? rawFileId
      : typeof rawFileId === 'string' && /^\d+$/.test(rawFileId)
        ? rawFileId
        : undefined;
  return {
    id: `cloud:${hash}`,
    hash,
    title: title || base || rawName || '云盘歌曲',
    artist,
    album: '我的云盘',
    duration: Math.round((Number(it?.timelen) || 0) / 1000),
    quality: ext === 'flac' ? 'flac' : undefined,
    cloud: true,
    cloudName: rawName,
    cloudFileId: cloudFileId !== undefined && cloudFileId !== null ? cloudFileId : undefined,
    albumAudioId: audioId || undefined,
    mixSongId: audioId || undefined,
  };
}

export async function fetchCloudSongs(page = 1, pagesize = 100): Promise<CloudLibrary> {
  if (!isLoggedInCookie()) return { songs: [], total: 0 };
  const res = await invoke('user/cloud', { page, pagesize });
  const d = res.body?.data || {};
  const list = Array.isArray(d.list) ? d.list : [];
  const songs = list.map(normalizeCloudSong).filter(Boolean) as Song[];
  return {
    songs,
    total: Number(d.list_count ?? songs.length),
    usedSize: Number(d.used_size ?? 0) || undefined,
    maxSize: Number(d.max_size ?? 0) || undefined,
  };
}

/** 删除云盘歌曲（同步到酷狗云端） */
export async function deleteCloudSong(song: Song): Promise<void> {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录后再删除云盘歌曲');
  const fileId = song.cloudFileId;
  if (fileId === undefined || fileId === null || String(fileId).trim() === '' || String(fileId) === '0') {
    throw new Error('这首云盘歌曲缺少文件 ID，无法删除，请刷新云盘列表后重试');
  }
  const res = await invoke('user/cloud/del', {
    fileids: String(fileId),
    album_audio_ids: song.albumAudioId ? String(song.albumAudioId) : '',
  });
  const body: any = res.body;
  if (!body || typeof body !== 'object') throw new Error('删除云盘歌曲失败，请稍后重试');
  const code = Number(body.error_code ?? body.errcode ?? body.code ?? 0);
  if (code && code !== 0) {
    if (code === 20010) throw new NeedLoginError('登录已失效，请重新登录');
    throw new Error(body.msg || body.errmsg || body.message || '删除云盘歌曲失败');
  }
  const status = body.status;
  if (status !== undefined && Number(status) !== 1 && Number(status) !== 200) {
    throw new Error(body.msg || body.errmsg || body.message || '删除云盘歌曲失败');
  }
}

// ---------------- 关注的艺人 ----------------

export interface FollowedArtist {
  id: string;
  name: string;
  avatar?: string;
  singerId?: number | string;
}

export async function fetchFollowedArtists(): Promise<FollowedArtist[]> {
  if (!isLoggedInCookie()) return [];
  const res = await invoke('user/follow', {});
  const list = Array.isArray(res.body?.data?.lists) ? res.body.data.lists : [];
  const out: FollowedArtist[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const it = list[i] || {};
    const singerId = it.singerid || undefined;
    // 只保留歌手账号；user/follow 里混着的普通用户（好友）不归入「关注的艺人」
    if (!singerId) continue;
    const name = cleanText(it.nickname || it.name || '未知艺人');
    const key = name;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: `singer-${singerId}`,
      name,
      avatar: pickCover(240, it.pic, it.avatar, it.sizable_avatar),
      singerId,
    });
  }
  return out;
}

/** 关注歌手（/artist/follow → followservice/v3/follow_singer） */
export async function followArtist(singerId: number | string): Promise<void> {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录酷狗账号后再关注艺人');
  if (!singerId) throw new Error('缺少歌手 ID');
  const res = await invoke('artist/follow', { id: singerId });
  const body = res.body || {};
  const code = Number(body.error_code ?? body.errcode ?? 0);
  if (code === 20010 || code === 20018) throw new NeedLoginError('登录已失效，请重新登录');
  // 31702：已经关注过了，视为成功
  if (code && code !== 0 && code !== 31702) throw new Error(body.msg || body.errmsg || body.error || '关注失败');
  if (Number(body.status ?? 1) === 0 && code !== 31702) throw new Error(body.msg || body.errmsg || body.error || '关注失败');
}

/** 取消关注歌手（/artist/unfollow → followservice/v3/unfollow_singer） */
export async function unfollowArtist(singerId: number | string): Promise<void> {
  if (!isLoggedInCookie()) throw new NeedLoginError('请先登录酷狗账号后再取消关注');
  if (!singerId) throw new Error('缺少歌手 ID');
  const res = await invoke('artist/unfollow', { id: singerId });
  const body = res.body || {};
  const code = Number(body.error_code ?? body.errcode ?? 0);
  if (code === 20010 || code === 20018) throw new NeedLoginError('登录已失效，请重新登录');
  if (code && code !== 0) throw new Error(body.msg || body.errmsg || body.error || '取消关注失败');
  if (Number(body.status ?? 1) === 0) throw new Error(body.msg || body.errmsg || body.error || '取消关注失败');
}

// ---------------- 一起听 · 适合一起听的歌单 ----------------

const TOGETHER_PLAYLIST_TOPICS = ['对唱', '合唱', '轻音乐', '治愈系', '怀旧', '深夜', '一起听', '经典老歌'];

/**
 * 「适合一起听的歌单」：按主题关键词搜酷狗歌单（对唱 / 合唱 / 轻音乐 / 治愈…）。
 * 每次并发取 3 个主题、各 5 个歌单，按 id 去重后返回约 10 个；batch 递增时轮换主题，实现「换一批」。
 */
export async function fetchTogetherPlaylists(batch = 0, pagesize = 10): Promise<Playlist[]> {
  const n = TOGETHER_PLAYLIST_TOPICS.length;
  const start = ((batch * 3) % n + n) % n;
  const topics = [0, 1, 2].map((i) => TOGETHER_PLAYLIST_TOPICS[(start + i) % n]);
  const results = await Promise.allSettled(
    topics.map((kw) => invoke('search', { keywords: kw, type: 'special', page: 1, pagesize: 5 }))
  );
  const out: Playlist[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    const list = r.value.body?.data?.lists || r.value.body?.data?.info || [];
    for (const it of Array.isArray(list) ? list : []) {
      if (out.length >= pagesize) break;
      // 取曲目接口（playlist/track/all）用 gid 作为歌单 id
      const id = String(it?.gid || it?.global_collection_id || it?.specialid || '');
      const title = cleanText(it?.specialname || it?.special_name || '');
      if (!id || !title || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        title,
        coverUrl: pickCover(400, it?.img, it?.imgurl, it?.flexible_cover),
        creator: cleanText(it?.nickname || '') || '酷狗歌单',
        count: Number(it?.song_count || it?.songcount || 0) || undefined,
        playCount: Number(it?.total_play_count || it?.play_count || 0) || undefined,
        description: cleanText(it?.intro) || undefined,
        kind: 'top' as const,
      });
    }
  }
  return out;
}

// ---------------- 听歌历史（最近播放，按时间倒序） ----------------

export async function fetchListeningHistory(limit = 100): Promise<Song[]> {
  if (!isLoggedInCookie()) return [];
  const raw: Array<{ ot: number; info: any }> = [];
  let bp = '';
  try {
    for (let round = 0; round < 4 && raw.length < limit; round++) {
      const res = await invoke('user/history', bp ? { bp } : {});
      const d = res.body?.data || {};
      const list = Array.isArray(d.songs) ? d.songs : [];
      if (!list.length) break;
      for (const it of list) {
        if (it?.info) raw.push({ ot: Number(it.ot) || 0, info: it.info });
      }
      const nextBp = typeof d.bp === 'string' ? d.bp : '';
      if (!d.has_more || !nextBp || nextBp === bp) break;
      bp = nextBp;
    }
  } catch (e) {
    log.warn('kugou', 'listening history failed', { error: e instanceof Error ? e.message : String(e) });
  }
  raw.sort((a, b) => b.ot - a.ot);
  const seen = new Set<string>();
  const out: Song[] = [];
  for (const item of raw) {
    const info = item.info || {};
    const song = normalizeSong({
      ...info,
      songname: info.name,
      author_name: info.singername,
      duration: info.timelen,
      album_audio_id: info.mixsongid,
    });
    if (!song || seen.has(song.id)) continue;
    seen.add(song.id);
    out.push(song);
    if (out.length >= limit) break;
  }
  return out;
}

// ---------------- 酷狗云端听歌同步（听歌统计 / 听歌时长） ----------------

/** 概念版云端听歌历史记录（mxid 即 MixSongID） */
export interface CloudListenRecord {
  mxid: number;
  /** 操作时间（秒级时间戳） */
  ot?: number;
  /** 播放次数 */
  pc?: number;
  /** 1=新增，0=删除 */
  op?: 0 | 1;
}

/**
 * 查询账号听歌等级 / 累计听歌时长（lite v2 协议）。
 * 返回值里的累计秒数用作上报等级时长时的 d_sec 基线。
 */
export async function fetchListenGradeInfo(): Promise<Record<string, any>> {
  const res = await invoke('user/grade/info', {});
  return res?.body || {};
}

/** 把本地听歌记录同步到酷狗云端「听歌历史」（概念版云同步协议） */
export async function uploadListenHistory(records: CloudListenRecord[]): Promise<{ ok: boolean; body?: any; error?: string }> {
  if (!isLoggedInCookie()) return { ok: false, error: '未登录' };
  if (!records.length) return { ok: false, error: '无记录' };
  try {
    const res = await invoke('youth/playhistory/upload', { songs: records, type: 1 });
    const body = res?.body || {};
    const ok = res?.status === 200 && Number(body.status ?? 1) !== 0;
    if (!ok) log.warn('cloudlisten', 'history upload rejected', { code: body.error_code ?? body.errcode, msg: body.error || body.msg });
    return { ok, body };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    log.warn('cloudlisten', 'history upload failed', { error });
    return { ok: false, error };
  }
}

export interface ListenReportParams {
  mixSongId: number | string;
  event: 'start' | 'end';
  /** 实际播放毫秒数（event=end 必填） */
  duration?: number;
  /** 结束状态：完整播放 / 中途退出 */
  state?: string;
  /** 服务端累计听歌时长基线（秒）；与 diffSec 同时提供时启用等级时长同步 */
  dSec?: number;
  /** 本次新增听歌秒数 */
  diffSec?: number;
}

/**
 * CSCC lite 播放上报：start / end 成对，end 携带真实播放时长。
 * 附带 dSec/diffSec 时同时同步账号听歌等级累计时长。
 */
export async function reportListenEvent(params: ListenReportParams): Promise<{ ok: boolean; body?: any; error?: string }> {
  if (!isLoggedInCookie()) return { ok: false, error: '未登录' };
  const p: Record<string, any> = { mixsongid: params.mixSongId, event: params.event };
  if (params.event === 'end') {
    const duration = Math.max(0, Math.round(params.duration || 0));
    p.duration = duration;
    p.state = params.state || '完整播放';
    if (params.dSec != null && params.diffSec != null && params.diffSec > 0) {
      p.d_sec = Math.max(0, Math.round(params.dSec));
      // 服务端要求增量不超过本次播放时长（秒向上取整）
      p.diff_sec = Math.min(Math.round(params.diffSec), Math.ceil(duration / 1000));
    }
  }
  try {
    const res = await invoke('user/listen/report', p);
    const body = res?.body || {};
    const ok = res?.status === 200 && Number(body.status ?? 1) !== 0;
    if (!ok) log.warn('cloudlisten', `listen ${params.event} rejected`, { code: body.error_code ?? body.errcode, msg: body.msg });
    return { ok, body };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    log.warn('cloudlisten', `listen ${params.event} failed`, { error });
    return { ok: false, error };
  }
}

// ---------------- 每日签到（酷狗概念版听歌领 VIP） ----------------
export interface CheckInResult {
  ok: boolean;
  already: boolean;
  signedToday: boolean;
  streak: number;
  vipEnd?: string;
  message: string;
  needLogin?: boolean;
}

export interface CheckInSnapshot {
  signedToday: boolean;
  streak: number;
  vipEnd?: string;
}

function localDayString(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 概念版 VIP 到期时间（user/vip/detail -> busi_vip[busi_type=concept] 中最晚的到期时间） */
export async function fetchConceptVipEnd(): Promise<string | undefined> {
  try {
    const res = await invoke('user/vip/detail', {});
    const list = res.body?.data?.busi_vip;
    if (!Array.isArray(list)) return undefined;
    let end = '';
    for (const item of list) {
      const busi = String(item?.busi_type || '');
      const endTime = String(item?.vip_end_time || '');
      if (busi === 'concept' && Number(item?.is_vip) === 1 && endTime && endTime > end) end = endTime;
    }
    return end || undefined;
  } catch (e) {
    return undefined;
  }
}

/** 读取本月签到记录，判断今天是否已签到以及连续签到天数 */
export async function fetchCheckInState(): Promise<{ signedToday: boolean; streak: number; days: string[] }> {
  if (!isLoggedInCookie()) return { signedToday: false, streak: 0, days: [] };
  const res = await invoke('youth/month/vip/record', { latest_limit: 100 });
  const list = res.body?.data?.list;
  const days: string[] = [];
  if (Array.isArray(list)) {
    for (const item of list) {
      if (item?.day && Number(item.receive_vip) !== 0) days.push(String(item.day));
    }
  }
  const set = new Set(days);
  const today = localDayString();
  const cursor = new Date();
  if (!set.has(today)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (set.has(localDayString(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { signedToday: set.has(today), streak, days };
}

/**
 * 每日签到：听歌奖励 -> 领取当天概念版 VIP -> 升级奖励（可多领一天）。
 * 对方返回 130012（听歌奖励已领）/ 131001（当天 VIP 已领）/ 297002（升级奖励已领）时视为已完成。
 */
export async function performDailyCheckIn(mixSongId?: number | string): Promise<CheckInResult> {
  if (!isLoggedInCookie()) {
    return { ok: false, already: false, signedToday: false, streak: 0, message: '请先登录酷狗概念版账号', needLogin: true };
  }
  const today = localDayString();
  let state = await fetchCheckInState().catch(() => ({ signedToday: false, streak: 0, days: [] as string[] }));
  if (state.signedToday) {
    const vipEnd = await fetchConceptVipEnd();
    return { ok: true, already: true, signedToday: true, streak: state.streak, vipEnd, message: '今日已签到' };
  }

  let needLogin = false;
  const isLoginCode = (code: number) => code === 51002 || code === 20018 || code === 20010;

  // 1) 听歌奖励
  let listenNote = '';
  try {
    const res = await invoke('youth/listen/song', { mixsongid: mixSongId || 666075191 });
    const body = res.body || {};
    const code = Number(body.error_code ?? body.errcode ?? 0);
    if (body.status === 1 || code === 0) listenNote = '听歌奖励已领取';
    else if (code === 130012) listenNote = '听歌奖励今日已领';
    else if (isLoginCode(code)) needLogin = true;
    log.info('checkin', 'listen reward', { status: body.status, code });
  } catch (e) {
    log.warn('checkin', 'listen reward failed', { error: e instanceof Error ? e.message : String(e) });
  }

  // 2) 领取当天概念版 VIP
  let claimed = false;
  let alreadyClaimed = false;
  let claimError = '';
  try {
    const res = await invoke('youth/day/vip', { receive_day: today });
    const body = res.body || {};
    const code = Number(body.error_code ?? body.errcode ?? 0);
    if (body.status === 1) claimed = true;
    else if (code === 131001) alreadyClaimed = true;
    else if (isLoginCode(code)) needLogin = true;
    else claimError = body.msg || body.error_msg || `错误码 ${code}`;
    log.info('checkin', 'day vip claim', { status: body.status, code });
  } catch (e) {
    claimError = e instanceof Error ? e.message : String(e);
    log.warn('checkin', 'day vip claim failed', { error: claimError });
  }

  // 3) 升级奖励（“可签两天”的第二份奖励）
  if (!needLogin) {
    try {
      const res = await invoke('youth/day/vip/upgrade', { userid: getCookie().userid });
      const body = res.body || {};
      const code = Number(body.error_code ?? body.errcode ?? 0);
      if (body.status === 1) log.info('checkin', 'upgrade reward claimed');
      else log.debug('checkin', 'upgrade reward skipped', { code, msg: body.error_msg || body.msg || '' });
    } catch (e) {
      log.warn('checkin', 'upgrade reward failed', { error: e instanceof Error ? e.message : String(e) });
    }
  }

  // 4) 重新读取签到状态与 VIP 到期时间
  state = await fetchCheckInState().catch(() => state);
  const vipEnd = await fetchConceptVipEnd();
  const ok = claimed || alreadyClaimed || state.signedToday;
  let message: string;
  if (ok) message = claimed ? '签到成功' : '今日已签到';
  else if (needLogin) message = '登录已失效，请重新登录后再签到';
  else message = claimError ? `签到失败：${claimError}` : '签到失败，请稍后重试';
  return {
    ok,
    already: ok && !claimed,
    signedToday: ok || state.signedToday,
    streak: state.streak,
    vipEnd,
    message,
    needLogin,
  };
}
