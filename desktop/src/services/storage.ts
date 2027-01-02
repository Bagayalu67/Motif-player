import { ArtistAlbumSeen, AudioQuality, DownloadRecord, LocalPlaylist, NewArtistAlbum, SavedPlaylist, Song } from '../types';
import type { HanziScript } from '../utils/hanzi';

const PREFIX = 'sonify.v2.';

export type ThemeMode = 'system' | 'light' | 'dark';
export interface AppSettings {
  quality: AudioQuality;
  /** 深色模式：跟随系统（默认）/ 始终深色 / 始终浅色 */
  themeMode: ThemeMode;
  /** 材质透光度：0（最实）– 1（最透），0.5 为默认观感 */
  glassIntensity: number;
  /** 取色浓度：0（不着色）– 1（封面色彩最浓），0.5 为默认观感 */
  backdropIntensity: number;
  showTranslation: boolean;
  /** 歌词字号缩放：0.75 - 1.35 */
  lyricFontScale: number;
  /** 歌词行距倍数：0.7 - 1.7（1 为默认） */
  lyricSpacing: number;
  /** 歌词字重：400 常规 / 500 中黑 / 700 加粗 */
  lyricWeight: number;
  /** 歌词字体地区：sc 简体 / tw 台湾正体 / hk 香港繁体 / mo 澳门繁体 */
  lyricScript: HanziScript;
  /** 歌词时间偏移（秒）：-2 - +2 */
  lyricOffset: number;
  /** 关闭主窗口时最小化到系统托盘 */
  minimizeToTray: boolean;
  /** 全局媒体键（键盘播放/暂停、上一首、下一首） */
  globalMediaKeys: boolean;
  /** 主窗口置顶 */
  alwaysOnTop: boolean;
  /** 记住主窗口位置和大小：退出时的窗口位置与尺寸在下次启动时恢复 */
  rememberWindowBounds: boolean;
  /** 启动应用后自动进行每日签到（领取概念版 VIP） */
  autoCheckIn: boolean;
  /** 自定义下载文件夹（空字符串表示使用默认的 音乐/Motify） */
  downloadDir: string;
  /** 淡入淡出（crossfade）：切歌时两首歌重叠过渡 */
  crossfadeEnabled: boolean;
  /** 淡入淡出时长（秒）：1–12，默认 6 */
  crossfadeDuration: number;
  /** 界面缩放：0.8–1.25（80%–125%），默认 1 */
  uiScale: number;
  /** 播放酷狗在线歌曲时，把听歌统计与听歌时长同步到酷狗云端（需已登录） */
  cloudListenSync: boolean;
  /** 响度均衡（ReplayGain）：读取本地文件的 R128/ReplayGain 标签并自动补偿音量，避免不同歌曲忽大忽小 */
  replayGain: boolean;
  /** 本地音乐文件夹自动监听：文件夹内新增/删除/修改音频文件时自动刷新曲库 */
  localAutoWatch: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  quality: 'high',
  themeMode: 'system',
  // 材质透光度 / 取色浓度：0.5 即默认观感（与旧版「面板厚度 50% / 背景氛围 50%」完全等价）
  glassIntensity: 0.5,
  backdropIntensity: 0.5,
  showTranslation: true,
  lyricFontScale: 1,
  lyricSpacing: 1,
  lyricWeight: 700,
  lyricScript: 'sc',
  lyricOffset: 0,
  minimizeToTray: true,
  globalMediaKeys: true,
  alwaysOnTop: false,
  rememberWindowBounds: true,
  autoCheckIn: true,
  downloadDir: '',
  // 淡入淡出默认开启，6 秒；手动切歌默认也淡化（点歌后 1.5 秒短淡化，见 usePlayer）
  crossfadeEnabled: true,
  crossfadeDuration: 6,
  uiScale: 1,
  cloudListenSync: true,
  replayGain: false,
  localAutoWatch: true,
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch (e) {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (e) {
    /* ignore quota errors */
  }
}

const AUTH_KEYS = ['token', 'userid', 'auth', 'vip_token', 'vip_type', 'dfid', 'user_type'];

export function getCookie(): Record<string, string> {
  return read<Record<string, string>>('cookie', {});
}

export function setCookie(cookie: Record<string, string>) {
  write('cookie', cookie);
}

export function mergeCookie(extra: Record<string, string> | undefined) {
  if (!extra) return getCookie();
  const cur = getCookie();
  const next = { ...cur };
  let changed = false;
  for (const k of AUTH_KEYS) {
    if (extra[k] !== undefined && extra[k] !== '' && String(extra[k]) !== cur[k]) {
      next[k] = String(extra[k]);
      changed = true;
    }
  }
  if (changed) setCookie(next);
  return next;
}

export function clearCookie() {
  setCookie({});
}

export function isLoggedInCookie(cookie = getCookie()) {
  return Boolean(cookie.token && cookie.userid);
}

/**
 * 旧版本把酷狗旧的 `audio_id` / `Audioid` 当成了 `albumAudioId` 存进收藏 / 歌单 / 最近播放，
 * 取流时会播成别的歌。这里在读盘时修正为 tracker 使用的混音 id（mixSongId）。
 */
export function fixStoredSongAudioId(song: Song): Song {
  if (!song || typeof song !== 'object') return song;
  let mix: unknown = song.mixSongId;
  if (Array.isArray(mix)) mix = mix[0];
  if (mix === undefined || mix === null || mix === '' || mix === 0 || mix === '0') return song;
  if (String(song.albumAudioId ?? '') === String(mix)) return song;
  return { ...song, albumAudioId: mix as number | string };
}

export function getFavorites(): Song[] {
  const list = read<Song[]>('favorites', []);
  return Array.isArray(list) ? list.map(fixStoredSongAudioId).filter(Boolean) : [];
}

export function setFavorites(list: Song[]) {
  write('favorites', list);
}

// ---------------- 本机歌单 ----------------

export function getLocalPlaylists(): LocalPlaylist[] {
  const list = read<LocalPlaylist[]>('localPlaylists', []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && typeof p.id === 'string' && typeof p.title === 'string')
    .map((p) => ({
      id: p.id,
      title: p.title,
      songs: Array.isArray(p.songs) ? p.songs.map(fixStoredSongAudioId).filter(Boolean) : [],
      createdAt: Number(p.createdAt) || 0,
    }));
}

export function setLocalPlaylists(list: LocalPlaylist[]) {
  write('localPlaylists', list);
}

// ---------------- 收藏的在线歌单（资料库收藏） ----------------

export function getSavedPlaylists(): SavedPlaylist[] {
  const list = read<SavedPlaylist[]>('savedPlaylists', []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && typeof p.id === 'string' && typeof p.title === 'string' && (p.kind === 'playlist' || p.kind === 'rank' || p.kind === 'album'))
    .map((p) => ({ ...p, savedAt: Number(p.savedAt) || 0 }));
}

export function setSavedPlaylists(list: SavedPlaylist[]) {
  write('savedPlaylists', list);
}

/** 不感兴趣的在线歌单 / 排行榜 id 列表（本地黑名单，用于过滤首页推荐） */
export function getDislikedPlaylists(): string[] {
  const list = read<string[]>('dislikedPlaylists', []);
  return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
}

export function setDislikedPlaylists(list: string[]) {
  write('dislikedPlaylists', list);
}

/** 侧边栏歌单的本地偏好：置顶 / 自定义顺序 / 从侧栏移除（酷狗歌单）/ 本地改名（酷狗歌单） */
export interface LibraryPrefs {
  pinned: string[];
  order: string[];
  hidden: string[];
  aliases: Record<string, string>;
}

const DEFAULT_LIBRARY_PREFS: LibraryPrefs = { pinned: [], order: [], hidden: [], aliases: {} };

export function getLibraryPrefs(): LibraryPrefs {
  const raw = read<Partial<LibraryPrefs>>('libraryPrefs', {});
  return {
    pinned: Array.isArray(raw.pinned) ? raw.pinned.filter((x) => typeof x === 'string') : [],
    order: Array.isArray(raw.order) ? raw.order.filter((x) => typeof x === 'string') : [],
    hidden: Array.isArray(raw.hidden) ? raw.hidden.filter((x) => typeof x === 'string') : [],
    aliases: raw.aliases && typeof raw.aliases === 'object' ? raw.aliases : {},
  };
}

export function setLibraryPrefs(prefs: LibraryPrefs) {
  write('libraryPrefs', { ...DEFAULT_LIBRARY_PREFS, ...prefs });
}

export function getRecent(): Song[] {
  const list = read<Song[]>('recent', []);
  return Array.isArray(list) ? list.map(fixStoredSongAudioId).filter(Boolean) : [];
}

export function setRecent(list: Song[]) {
  write('recent', list.slice(0, 100));
}

// ---------------- 侧栏三个默认歌单的顺序（我喜欢 / 资料库 / 默认收藏） ----------------

export type BuiltinPlaylistId = 'favorites' | 'library' | 'default';

export const DEFAULT_BUILTIN_PLAYLIST_ORDER: BuiltinPlaylistId[] = ['favorites', 'library', 'default'];

export function getBuiltinPlaylistOrder(): BuiltinPlaylistId[] {
  const raw = read<string[]>('builtinPlaylistOrder', []);
  const valid = new Set<string>(DEFAULT_BUILTIN_PLAYLIST_ORDER);
  const seen = new Set<string>();
  const out: BuiltinPlaylistId[] = [];
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (typeof id !== 'string' || !valid.has(id) || seen.has(id)) continue;
      seen.add(id);
      out.push(id as BuiltinPlaylistId);
    }
  }
  for (const id of DEFAULT_BUILTIN_PLAYLIST_ORDER) if (!seen.has(id)) out.push(id);
  return out;
}

export function setBuiltinPlaylistOrder(list: BuiltinPlaylistId[]) {
  write('builtinPlaylistOrder', list);
}

// ---------------- 本地音乐（额外扫描文件夹 / 下载中心记录） ----------------

export function getLocalMusicFolders(): string[] {
  const raw = read<string[]>('localMusicFolders', []);
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const it of raw) {
    if (typeof it !== 'string') continue;
    const p = it.trim();
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

export function setLocalMusicFolders(list: string[]) {
  write('localMusicFolders', list.slice(0, 20));
}

export function getDownloadRecords(): DownloadRecord[] {
  const raw = read<DownloadRecord[]>('downloadRecords', []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (r) =>
        r &&
        typeof r.id === 'string' &&
        typeof r.title === 'string' &&
        (r.status === 'downloading' || r.status === 'done' || r.status === 'error')
    )
    .map((r) => ({
      id: r.id,
      title: r.title,
      artist: typeof r.artist === 'string' ? r.artist : '',
      coverUrl: typeof r.coverUrl === 'string' ? r.coverUrl : undefined,
      quality: typeof r.quality === 'string' ? r.quality : undefined,
      // 上次退出时仍在下载中的任务已无进度回调，重启后标记为中断失败
      status: r.status === 'downloading' ? 'error' : r.status,
      received: Number(r.received) || undefined,
      total: Number(r.total) || undefined,
      path: typeof r.path === 'string' ? r.path : undefined,
      error: r.status === 'downloading' ? '下载已中断（应用已退出）' : typeof r.error === 'string' ? r.error : undefined,
      dirLabel: typeof r.dirLabel === 'string' ? r.dirLabel : undefined,
      startedAt: Number(r.startedAt) || 0,
      finishedAt: Number(r.finishedAt) || undefined,
      song: r.song && typeof r.song === 'object' && typeof r.song.id === 'string' ? r.song : undefined,
    }))
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    .slice(0, 200);
}

export function setDownloadRecords(list: DownloadRecord[]) {
  write('downloadRecords', list.slice(0, 200));
}

// ---------------- 关注艺人的新专辑（本地基线 + 待查看的新专辑） ----------------

export function getArtistAlbumSeen(): Record<string, ArtistAlbumSeen> {
  const raw = read<Record<string, ArtistAlbumSeen>>('artistAlbumSeen', {});
  const out: Record<string, ArtistAlbumSeen> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object') continue;
    out[k] = {
      ids: Array.isArray(v.ids) ? v.ids.filter((x) => typeof x === 'string') : [],
      checkedAt: Number(v.checkedAt) || 0,
    };
  }
  return out;
}

export function setArtistAlbumSeen(map: Record<string, ArtistAlbumSeen>) {
  write('artistAlbumSeen', map);
}

export function getNewArtistAlbums(): NewArtistAlbum[] {
  const raw = read<NewArtistAlbum[]>('newArtistAlbums', []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a) => a && typeof a.albumId === 'string' && typeof a.artistId === 'string')
    .map((a) => ({
      artistId: a.artistId,
      artistName: typeof a.artistName === 'string' ? a.artistName : '',
      artistAvatar: typeof a.artistAvatar === 'string' ? a.artistAvatar : undefined,
      albumId: a.albumId,
      albumName: typeof a.albumName === 'string' ? a.albumName : '',
      coverUrl: typeof a.coverUrl === 'string' ? a.coverUrl : undefined,
      publishDate: typeof a.publishDate === 'string' ? a.publishDate : undefined,
      songCount: Number(a.songCount) || undefined,
      detectedAt: Number(a.detectedAt) || 0,
    }))
    .sort((a, b) => (b.detectedAt || 0) - (a.detectedAt || 0))
    .slice(0, 60);
}

export function setNewArtistAlbums(list: NewArtistAlbum[]) {
  write('newArtistAlbums', list.slice(0, 60));
}

// ---------------- 主页布局（模块显示 / 隐藏与顺序） ----------------

export type HomeModuleId = 'featured' | 'everyday' | 'playlists' | 'newsongs' | 'ranks' | 'stylebox' | 'vip';

export interface HomeLayoutItem {
  id: HomeModuleId;
  visible: boolean;
}

export const HOME_MODULE_DEFS: Array<{ id: HomeModuleId; label: string; desc: string }> = [
  { id: 'featured', label: '为你精选', desc: '每日推荐与推荐歌单三张大卡' },
  { id: 'everyday', label: '今日推荐曲目', desc: '根据口味每日更新的歌曲列表' },
  { id: 'playlists', label: '推荐歌单', desc: '编辑与达人精选歌单（默认显示三行）' },
  { id: 'newsongs', label: '新歌速递', desc: '最新发行的新歌与关注艺人的新专辑' },
  { id: 'ranks', label: '排行榜', desc: '酷狗官方实时榜单' },
  { id: 'stylebox', label: '曲风盲盒', desc: '随机曲风标签与心动歌单' },
  { id: 'vip', label: 'VIP专属推荐', desc: '概念版 VIP 专享好歌' },
];

export const DEFAULT_HOME_LAYOUT: HomeLayoutItem[] = HOME_MODULE_DEFS.map((m) => ({ id: m.id, visible: true }));

export function getHomeLayout(): HomeLayoutItem[] {
  const raw = read<HomeLayoutItem[]>('homeLayout', []);
  const saved = Array.isArray(raw) ? raw : [];
  const valid = new Set(HOME_MODULE_DEFS.map((m) => m.id));
  const seen = new Set<HomeModuleId>();
  const out: HomeLayoutItem[] = [];
  for (const it of saved) {
    if (!it || !valid.has(it.id as HomeModuleId)) continue;
    const id = it.id as HomeModuleId;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, visible: it.visible !== false });
  }
  for (const d of DEFAULT_HOME_LAYOUT) {
    if (!seen.has(d.id)) out.push({ ...d });
  }
  return out;
}

export function setHomeLayout(list: HomeLayoutItem[]) {
  write('homeLayout', list);
}

export function getSettings(): AppSettings {
  const raw = read<Partial<AppSettings>>('settings', {});
  const merged = { ...DEFAULT_SETTINGS, ...raw };
  // v0.19 迁移：两个滑块从旧的倍率语义（面板厚度 0.5–1.4 / 背景氛围 0.5–1.2）改为 0–1 的百分比语义，
  // 0.5 即默认观感。旧值里 0.5 的渲染结果与新 0.5 完全一致，所以 ≤1 的值原样保留；
  // 大于 1 的旧值（旧默认 1.0 及更厚/更亮）按比例折到新刻度，避免升级后突然跳到「最透 / 最浓」。
  if ((raw as { matVersion?: number }).matVersion !== 1) {
    const g = Number(merged.glassIntensity);
    const d = Number(merged.backdropIntensity);
    if (Number.isFinite(g) && g > 1) merged.glassIntensity = Math.min(1, g / 2);
    if (Number.isFinite(d) && d > 1) merged.backdropIntensity = Math.min(1, d / 2);
    merged.glassIntensity = Math.min(1, Math.max(0, merged.glassIntensity));
    merged.backdropIntensity = Math.min(1, Math.max(0, merged.backdropIntensity));
    // 落盘迁移结果，避免每次启动重复换算
    write('settings', { ...merged, matVersion: 1 });
  }
  const scale = Number(merged.uiScale);
  merged.uiScale = Number.isFinite(scale) ? Math.min(1.25, Math.max(0.8, Math.round(scale * 20) / 20)) : 1;
  return merged;
}

export function setSettings(s: AppSettings) {
  write('settings', { ...s, matVersion: 1 });
}

export function getSearchHistory(): string[] {
  const raw = read<unknown[]>('searchHistory', []);
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const it of raw) {
    if (typeof it !== 'string') continue;
    const k = it.trim();
    // 过滤只有标点/空白的无效历史（例如误输入的「、」）
    if (!k || !/[\p{L}\p{N}]/u.test(k) || out.includes(k)) continue;
    out.push(k);
  }
  return out;
}

export function pushSearchHistory(keyword: string): string[] {
  const cur = getSearchHistory().filter((k) => k !== keyword);
  const next = [keyword, ...cur].slice(0, 12);
  write('searchHistory', next);
  return next;
}

export function getLastSong(): Song | undefined {
  const song = read<Song | undefined>('lastSong', undefined);
  return song ? fixStoredSongAudioId(song) : undefined;
}

export function setLastSong(song: Song | undefined) {
  write('lastSong', song);
}

/** 退出前播放队列（含当前歌曲所在列表）；返回 undefined 表示从未保存过 */
export function getLastQueue(): Song[] | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + 'lastQueue');
    if (raw === null) return undefined;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return undefined;
    return list.filter(Boolean).map(fixStoredSongAudioId);
  } catch (e) {
    return undefined;
  }
}

export function setLastQueue(list: Song[]) {
  // 超大歌单只保留前 2000 首，避免撑爆 localStorage 配额
  write('lastQueue', list.slice(0, 2000));
}

export function getLastVolume(): number {
  return read<number>('volume', 0.85);
}

export function setLastVolume(v: number) {
  write('volume', v);
}

export interface EqualizerState {
  enabled: boolean;
  preset: string;
  gains: number[]; // 5 bands: 60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz (-12 ~ +12 dB)
}

export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];

export const EQ_PRESETS: Array<{ id: string; label: string; gains: number[] }> = [
  { id: 'flat', label: '原声', gains: [0, 0, 0, 0, 0] },
  { id: 'pop', label: '流行', gains: [-1, 2, 4, 3, 1] },
  { id: 'rock', label: '摇滚', gains: [4, 2, -1, 2, 4] },
  { id: 'jazz', label: '爵士', gains: [3, 1, 0, 1, 3] },
  { id: 'vocal', label: '人声', gains: [-2, 0, 4, 4, 1] },
  { id: 'classical', label: '古典', gains: [3, 1, -1, 1, 3] },
  { id: 'bass', label: '低音增强', gains: [6, 4, 1, 0, 0] },
  { id: 'electronic', label: '电子', gains: [4, 2, 0, 2, 5] },
];

export const DEFAULT_EQUALIZER: EqualizerState = {
  enabled: false,
  preset: 'flat',
  gains: [0, 0, 0, 0, 0],
};

export function getEqualizer(): EqualizerState {
  const saved = read<Partial<EqualizerState>>('equalizer', {});
  const gains = Array.isArray(saved.gains) && saved.gains.length === 5 ? saved.gains.map((g) => Number(g) || 0) : [0, 0, 0, 0, 0];
  return {
    enabled: Boolean(saved.enabled),
    preset: typeof saved.preset === 'string' ? saved.preset : 'flat',
    gains,
  };
}

export function setEqualizer(eq: EqualizerState) {
  write('equalizer', eq);
}

export function getPlaybackRate(): number {
  const rate = Number(read<number>('playbackRate', 1));
  return [0.75, 1, 1.25, 1.5, 2].includes(rate) ? rate : 1;
}

export function setPlaybackRate(rate: number) {
  write('playbackRate', rate);
}

// ---------------- 调音（音量平衡 / 均衡 / 空间效果 / 混响 / 专业调音 / 蝰蛇音效） ----------------

export type ReverbType = 'room' | 'stage' | 'hall' | 'cathedral';
export type ViperStyle = 'clear' | 'atmos' | 'bass' | 'tape';

export interface ToneSettings {
  /** 左右声道平衡：-1（偏左）~ 0（居中）~ +1（偏右） */
  balance: number;
  /** 声场宽度 0~100（50 = 原声） */
  width: number;
  /** 环绕感 0~100 */
  spatial: number;
  reverbType: ReverbType;
  /** 混响湿声量 0~60（%） */
  reverbMix: number;
  /** 混响空间大小 0~100（%） */
  reverbSize: number;
  /** 专业：低音增强 0~12 dB */
  bassBoost: number;
  /** 专业：人声清晰度 -6~9 dB */
  clarity: number;
  /** 专业：高频空气感 0~9 dB */
  air: number;
  /** 专业：动态压缩 0~100（%） */
  compressor: number;
  /** 专业：响度补偿 0~100（%） */
  loudness: number;
  /** 接入酷狗概念版蝰蛇音效（本地模拟） */
  viperEnabled: boolean;
  viperStyle: ViperStyle;
  /** 蝰蛇强度 0~100 */
  viperAmount: number;
}

export const DEFAULT_TONE: ToneSettings = {
  balance: 0,
  width: 50,
  spatial: 0,
  reverbType: 'hall',
  reverbMix: 0,
  reverbSize: 50,
  bassBoost: 0,
  clarity: 0,
  air: 0,
  compressor: 0,
  loudness: 0,
  viperEnabled: false,
  viperStyle: 'clear',
  viperAmount: 60,
};

export const REVERB_TYPE_OPTIONS: Array<{ id: ReverbType; label: string; hint: string }> = [
  { id: 'room', label: '房间', hint: '小空间、干净近场' },
  { id: 'stage', label: '舞台', hint: '中等空间、清晰有弹性' },
  { id: 'hall', label: '音乐厅', hint: '宽广大厅、自然尾音' },
  { id: 'cathedral', label: '教堂', hint: '大空间、悠长空灵' },
];

export const VIPER_STYLE_OPTIONS: Array<{ id: ViperStyle; label: string; hint: string }> = [
  { id: 'clear', label: '丽音', hint: '提亮人声与细节，声场更通透' },
  { id: 'atmos', label: '全景声', hint: '扩展声场并叠加空间混响，包围感更强' },
  { id: 'bass', label: '超重低音', hint: '强化下潜与鼓点冲击力' },
  { id: 'tape', label: '磁带', hint: '温暖中低频、柔化高频的模拟味' },
];

const clampNum = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export function normalizeTone(input: Partial<ToneSettings> | undefined | null): ToneSettings {
  const s = input || {};
  const d = DEFAULT_TONE;
  const reverbType = REVERB_TYPE_OPTIONS.some((o) => o.id === s.reverbType) ? (s.reverbType as ReverbType) : d.reverbType;
  const viperStyle = VIPER_STYLE_OPTIONS.some((o) => o.id === s.viperStyle) ? (s.viperStyle as ViperStyle) : d.viperStyle;
  return {
    balance: clampNum(s.balance, -1, 1, d.balance),
    width: clampNum(s.width, 0, 100, d.width),
    spatial: clampNum(s.spatial, 0, 100, d.spatial),
    reverbType,
    reverbMix: clampNum(s.reverbMix, 0, 60, d.reverbMix),
    reverbSize: clampNum(s.reverbSize, 0, 100, d.reverbSize),
    bassBoost: clampNum(s.bassBoost, 0, 12, d.bassBoost),
    clarity: clampNum(s.clarity, -6, 9, d.clarity),
    air: clampNum(s.air, 0, 9, d.air),
    compressor: clampNum(s.compressor, 0, 100, d.compressor),
    loudness: clampNum(s.loudness, 0, 100, d.loudness),
    viperEnabled: Boolean(s.viperEnabled),
    viperStyle,
    viperAmount: clampNum(s.viperAmount, 0, 100, d.viperAmount),
  };
}

export function getToneSettings(): ToneSettings {
  return normalizeTone(read<Partial<ToneSettings>>('toneSettings', {}));
}

export function setToneSettings(t: ToneSettings) {
  write('toneSettings', normalizeTone(t));
}

/** 人声 / 伴奏平衡：0 = 纯伴奏（消除人声），0.5 = 原曲，1 = 纯人声（消除伴奏） */
export function getVocalBalance(): number {
  const v = Number(read<number>('vocalBalance', 0.5));
  if (!Number.isFinite(v)) return 0.5;
  return Math.min(1, Math.max(0, v));
}

export function setVocalBalance(v: number) {
  write('vocalBalance', Math.min(1, Math.max(0, v)));
}

// ---------------- 听歌统计 ----------------

export interface SongStat {
  song: Song;
  plays: number;
  seconds: number;
}

export interface ListeningStats {
  totalSeconds: number;
  /** 'YYYY-MM-DD' -> 聆听秒数 */
  days: Record<string, number>;
  /** 24 小时分布（0-23 时） */
  hours: number[];
  songs: Record<string, SongStat>;
  /** 艺人 -> 聆听秒数 */
  artists: Record<string, number>;
}

export function emptyListeningStats(): ListeningStats {
  return { totalSeconds: 0, days: {}, hours: Array.from({ length: 24 }, () => 0), songs: {}, artists: {} };
}

export function getListeningStats(): ListeningStats {
  const saved = read<Partial<ListeningStats>>('listeningStats', {});
  const base = emptyListeningStats();
  const hours = Array.isArray(saved.hours) && saved.hours.length === 24
    ? saved.hours.map((h) => Math.max(0, Number(h) || 0))
    : base.hours;
  return {
    totalSeconds: Math.max(0, Number(saved.totalSeconds) || 0),
    days: saved.days && typeof saved.days === 'object' ? saved.days : {},
    hours,
    songs: saved.songs && typeof saved.songs === 'object' ? saved.songs : {},
    artists: saved.artists && typeof saved.artists === 'object' ? saved.artists : {},
  };
}

export function setListeningStats(stats: ListeningStats) {
  // 只保留最近 400 天的日记录，避免 localStorage 无限增长
  const keys = Object.keys(stats.days).sort();
  if (keys.length > 400) {
    const nextDays: Record<string, number> = {};
    for (const k of keys.slice(-400)) nextDays[k] = stats.days[k];
    stats = { ...stats, days: nextDays };
  }
  write('listeningStats', stats);
}

// ---------------- 自定义均衡器预设 ----------------

export interface CustomEqPreset {
  id: string;
  label: string;
  gains: number[];
}

const MAX_CUSTOM_EQ_PRESETS = 20;

export function getCustomEqPresets(): CustomEqPreset[] {
  const raw = read<unknown>('eqCustomPresets', []);
  if (!Array.isArray(raw)) return [];
  const out: CustomEqPreset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<CustomEqPreset>;
    if (typeof p.id !== 'string' || typeof p.label !== 'string') continue;
    if (!Array.isArray(p.gains) || p.gains.length !== 5) continue;
    out.push({
      id: p.id,
      label: p.label.slice(0, 16) || '自定义',
      gains: p.gains.map((g) => Math.max(-12, Math.min(12, Number(g) || 0))),
    });
    if (out.length >= MAX_CUSTOM_EQ_PRESETS) break;
  }
  return out;
}

export function setCustomEqPresets(list: CustomEqPreset[]) {
  const clean = list.slice(0, MAX_CUSTOM_EQ_PRESETS).map((p) => ({
    id: String(p.id),
    label: String(p.label || '自定义').slice(0, 16),
    gains: p.gains.slice(0, 5).map((g) => Math.max(-12, Math.min(12, Number(g) || 0))),
  }));
  write('eqCustomPresets', clean);
}

// ---------------- 数据备份：歌单 / 收藏 / 设置一键导出与导入 ----------------

export interface BackupPayload {
  app: 'Motify';
  version: 1;
  exportedAt: string;
  data: Record<string, unknown>;
}

/** 不进入备份的键：登录 Cookie 属于敏感凭据，不随备份文件导出 */
const BACKUP_EXCLUDED = new Set(['cookie', 'lastQueue', 'lastSong']);

export function exportAllData(): BackupPayload {
  const data: Record<string, unknown> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const full = localStorage.key(i);
    if (!full || !full.startsWith(PREFIX)) continue;
    const key = full.slice(PREFIX.length);
    if (BACKUP_EXCLUDED.has(key)) continue;
    try {
      const raw = localStorage.getItem(full);
      if (raw === null) continue;
      data[key] = JSON.parse(raw);
    } catch (e) {
      /* 跳过损坏的条目 */
    }
  }
  return { app: 'Motify', version: 1, exportedAt: new Date().toISOString(), data };
}

export function importAllData(input: unknown): { ok: boolean; imported: number; error?: string } {
  if (!input || typeof input !== 'object') return { ok: false, imported: 0, error: '备份文件格式不正确' };
  const payload = input as Partial<BackupPayload>;
  if (payload.app !== 'Motify' || !payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    return { ok: false, imported: 0, error: '这不是 Motify 的备份文件' };
  }
  if (Number(payload.version) > 1) return { ok: false, imported: 0, error: '备份文件来自更新的版本，请先升级应用' };
  let imported = 0;
  for (const [key, value] of Object.entries(payload.data)) {
    if (!key || BACKUP_EXCLUDED.has(key) || key.length > 64) continue;
    try {
      if (value === undefined) continue;
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      imported += 1;
    } catch (e) {
      /* 忽略单条写入失败（如配额不足） */
    }
  }
  return { ok: true, imported };
}

// ---------------- 响度均衡（ReplayGain）测量缓存 ----------------

const trackGainKey = (key: string) => `sonify.v2.trackGain.${key}`;

export function getTrackGain(key: string): number | null {
  try {
    const raw = localStorage.getItem(trackGainKey(key));
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch (e) {
    return null;
  }
}

export function setTrackGain(key: string, db: number) {
  try {
    localStorage.setItem(trackGainKey(key), String(Math.max(-24, Math.min(24, db))));
  } catch (e) {
    /* ignore */
  }
}
