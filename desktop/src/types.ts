export type NavPage = 'home' | 'search' | 'together' | 'favorites' | 'library' | 'stats' | 'artists';

export type AudioQuality = '128' | '320' | 'flac' | 'high';

export const QUALITY_LABELS: Record<AudioQuality, string> = {
  '128': '标准',
  '320': '高品',
  flac: '无损',
  high: 'Hi-Res',
};

export const QUALITY_ORDER: AudioQuality[] = ['128', '320', 'flac', 'high'];

export interface LyricWord {
  text: string;
  start: number;
  end: number;
}

export interface ClimaxSegment {
  /** 高潮开始时间（秒） */
  start: number;
  /** 高潮结束时间（秒） */
  end: number;
}

export interface LyricLine {
  time: number;
  duration?: number;
  text: string;
  translation?: string;
  words?: LyricWord[];
}

export interface Song {
  id: string;
  hash: string;
  hash320?: string;
  hashFlac?: string;
  hashHigh?: string;
  albumAudioId?: number | string;
  albumId?: string | number;
  artistId?: number | string;
  mixSongId?: number | string;
  mvHash?: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  coverUrl?: string;
  /** 备用封面地址（主地址加载失败时依次尝试） */
  coverUrls?: string[];
  quality?: AudioQuality;
  payType?: number;
  privilege?: number;
  lyrics?: LyricLine[];
  /** 酷狗云盘歌曲：取流走云盘地址接口，不使用普通 tracker */
  cloud?: boolean;
  /** 云盘原始文件名（取流时传给云盘地址接口） */
  cloudName?: string;
  /** 云盘文件 ID（删除云盘歌曲时传给云盘删除接口） */
  cloudFileId?: number | string;
  /** 响度标签（ReplayGain / R128）：当前曲目的响度补偿 dB，用于响度均衡 */
  replayGainDb?: number;
  /** CUE 分轨：在整轨镜像文件中的起止秒数（相对音频文件本身） */
  cueStart?: number;
  cueEnd?: number;
  /** 本地音乐：磁盘音频文件绝对路径（走 localmedia 协议直接播放，不请求酷狗接口） */
  localFile?: string;
}

export interface Playlist {
  id: string;
  title: string;
  coverUrl?: string;
  creator?: string;
  count?: number;
  playCount?: number;
  description?: string;
  kind: 'user' | 'top';
  listid?: number | string;
  /** 酷狗账号歌单：0 = 自建，1 = 收藏 */
  listType?: number;
  /** 酷狗系统默认歌单：1 = 默认收藏，2 = 我喜欢 */
  isDef?: number;
  /** 收藏歌单对应的原歌单 global_collection_id（仅云端收藏歌单有，用于判断是否已收藏过） */
  createGid?: string;
}

/** 本机歌单：保存在这台电脑上，不依赖酷狗账号，可新建 / 重命名 / 排序 / 删除 */

/** 本机歌单：保存在这台电脑上，不依赖酷狗账号，可新建 / 重命名 / 排序 / 删除 */
export interface LocalPlaylist {
  id: string;
  title: string;
  songs: Song[];
  createdAt: number;
}

/** 收藏的在线歌单：把浏览到的歌单 / 排行榜收藏到本机资料库（元数据存本地，点开时再在线取歌） */
export interface SavedPlaylist {
  id: string;
  title: string;
  coverUrl?: string;
  creator?: string;
  description?: string;
  count?: number;
  kind: 'playlist' | 'rank' | 'album';
  listid?: number | string;
  rankid?: number | string;
  rankCid?: number | string;
  /** 收藏的专辑：专辑 id 与歌手 id（重新打开 / 查看歌手用） */
  albumId?: number | string;
  artistId?: number | string;
  savedAt: number;
  /** 已同步到酷狗云端时，云端收藏歌单的 listid（取消收藏时据此同步删云端） */
  cloudListid?: number | string;
}

/** 歌单歌曲排序字段 */
export type ColSortField = 'default' | 'name' | 'artist';
/** 歌单歌曲排序方向 */
export type ColSortDir = 'asc' | 'desc';

/** 侧边栏歌单条目：在本机歌单 / 酷狗账号歌单 / 收藏的在线歌单之上附带的展示与管理标记 */
export interface SidebarPlaylist extends Playlist {
  /** 本机歌单 */
  local?: boolean;
  /** 收藏的在线歌单（资料库收藏，非账号歌单） */
  saved?: boolean;
  /** 已置顶（排在歌单列表最前） */
  pinned?: boolean;
  /** 默认歌单（如「默认收藏」）：允许置顶 / 排序，但不可删除 */
  protected?: boolean;
}

/** 「添加到歌单」的目标 */
export type PlaylistAddTarget = 'favorites' | Playlist | { localId: string };

export interface RankRef {
  id: number | string;
  rankid: number | string;
  rankCid?: number | string;
  title: string;
  coverUrl?: string;
  description?: string;
}

export interface CollectionRef {
  kind: 'playlist' | 'rank' | 'everyday' | 'artist' | 'albums' | 'album' | 'playlists' | 'local' | 'style' | 'cloud' | 'recent' | 'localmusic' | 'downloads';
  id: string;
  title: string;
  coverUrl?: string;
  creator?: string;
  description?: string;
  rankid?: number | string;
  rankCid?: number | string;
  listid?: number | string;
  artistId?: number | string;
  albumId?: number | string;
  total?: number;
}

/** 主进程扫描到的本地音乐音轨（磁盘文件 + 标签信息） */
export interface LocalMusicTrack {
  id: string;
  file: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  coverFile?: string;
  size?: number;
  /** 文件里的响度标签（ReplayGain / R128）dB，用于响度均衡 */
  replayGainDb?: number;
  /** CUE 分轨：虚拟曲目在同音频文件中的起止秒数 */
  cueStart?: number;
  cueEnd?: number;
}

/** 关注的艺人新发布的专辑（由本地基线比对得到，保存在本机） */
export interface NewArtistAlbum {
  artistId: string;
  artistName: string;
  artistAvatar?: string;
  albumId: string;
  albumName: string;
  coverUrl?: string;
  publishDate?: string;
  songCount?: number;
  detectedAt: number;
}

/** 某个艺人已见过的专辑基线（用于判断之后出现的新专辑） */
export interface ArtistAlbumSeen {
  ids: string[];
  checkedAt: number;
}

/** 下载中心任务记录（本地持久化） */
export interface DownloadRecord {
  id: string;
  title: string;
  artist: string;
  coverUrl?: string;
  quality?: string;
  status: 'downloading' | 'done' | 'error';
  received?: number;
  total?: number;
  path?: string;
  error?: string;
  dirLabel?: string;
  startedAt: number;
  finishedAt?: number;
  /** 原始歌曲信息：下载失败后用于「重试」，以及已下载文件直接播放 */
  song?: Song;
}

/** 云盘上传任务状态（仅当前会话，不持久化） */
export type CloudUploadStatus = 'waiting' | 'reading' | 'matching' | 'uploading' | 'finishing' | 'done' | 'error';

export interface CloudUploadTask {
  id: string;
  path: string;
  name: string;
  size: number;
  status: CloudUploadStatus;
  /** 0-100 */
  progress?: number;
  stageText?: string;
  error?: string;
}

export interface UserProfile {
  userid: string;
  nickname: string;
  avatar?: string;
  vipType?: number;
  token: string;
}

export interface ApiResult<T = any> {
  status: number;
  body: T;
  cookies: Record<string, string>;
  headers?: Record<string, string>;
}

export interface CaptchaResult {
  ok: boolean;
  ticket?: string;
  randstr?: string;
  error?: string;
  ret?: number;
}

export interface ElectronAPI {
  isElectron: boolean;
  minimize: () => void;
  toggleMaximize: () => Promise<boolean>;
  isMaximized: () => Promise<boolean>;
  onMaximizedChanged: (callback: (isMaximized: boolean) => void) => () => void;
  close: () => void;
  toggleFullscreen: () => Promise<boolean>;
  isFullscreen: () => Promise<boolean>;
  onFullscreenChanged: (callback: (isFullscreen: boolean) => void) => () => void;
  kgInvoke: (route: string, params?: Record<string, any>, cookie?: Record<string, string>) => Promise<ApiResult>;
  getDevice: () => Promise<Record<string, string>>;
  kgStats?: () => Promise<{
    uptimeMs: number;
    cacheEntries: number;
    inflight: number;
    routes: Array<{
      route: string;
      calls: number;
      failures: number;
      cacheHits: number;
      staleHits: number;
      avgMs: number;
      maxMs: number;
      lastError?: string;
      lastAt?: number;
    }>;
  }>;
  kgClearCache?: () => Promise<boolean>;
  openCaptcha: (appid: string) => Promise<CaptchaResult>;
  openExternal: (url: string) => void;
  copyText: (text: string) => Promise<boolean>;
  readText: () => Promise<string>;
  copyImageToClipboard: (dataUrl: string) => Promise<{ ok: boolean; error?: string }>;
  setUiScale: (scale: number) => Promise<number>;
  log: (level: 'debug' | 'info' | 'warn' | 'error', scope: string, message: string, data?: unknown) => void;
  getLogInfo: () => Promise<{ dir: string; file: string }>;
  openLogDir: () => Promise<boolean>;
  readLogs: (limit?: number) => Promise<string[]>;
  toggleDesktopLyrics: () => Promise<boolean>;
  getDesktopLyricsState: () => Promise<{ open: boolean; state: DesktopLyricsState | null }>;
  sendLyricsState: (state: DesktopLyricsState) => void;
  onLyricsState: (callback: (state: DesktopLyricsState) => void) => () => void;
  sendLyricsCommand: (command: DesktopLyricsCommand) => void;
  onLyricsCommand: (callback: (command: string) => void) => () => void;
  onDesktopLyricsClosed: (callback: () => void) => () => void;
  setDesktopLyricsIgnoreMouse: (ignore: boolean) => Promise<boolean>;
  getDesktopLyricsConfig: () => Promise<DesktopLyricsConfig>;
  setDesktopLyricsConfig: (patch: Partial<DesktopLyricsConfig>) => Promise<DesktopLyricsConfig>;
  onLyricsConfig: (callback: (config: DesktopLyricsConfig) => void) => () => void;
  toggleMiniPlayer: () => Promise<boolean>;
  getMiniPlayerState: () => Promise<{ open: boolean; state: MiniPlayerState | null }>;
  sendMiniState: (state: MiniPlayerState) => void;
  onMiniState: (callback: (state: MiniPlayerState) => void) => () => void;
  sendMiniCommand: (command: string) => void;
  onMiniCommand: (callback: (command: string) => void) => () => void;
  sendPlayerState?: (state: { hasTrack: boolean; playing: boolean; liked: boolean }) => void;
  onPlayerCommand?: (callback: (command: string) => void) => () => void;
  onMiniPlayerClosed: (callback: () => void) => () => void;
  toggleTaskbarLyrics: () => Promise<boolean>;
  getTaskbarLyricsState: () => Promise<{ open: boolean; state: TaskbarLyricsState | null }>;
  sendTaskbarState: (state: TaskbarLyricsState) => void;
  onTaskbarState: (callback: (state: TaskbarLyricsState) => void) => () => void;
  sendTaskbarCommand: (command: string) => void;
  onTaskbarCommand: (callback: (command: string) => void) => () => void;
  onTaskbarLyricsClosed: (callback: () => void) => () => void;
  setMinimizeToTray: (enabled: boolean) => Promise<boolean>;
  setGlobalMediaKeys: (enabled: boolean) => Promise<boolean>;
  setAlwaysOnTop: (enabled: boolean) => Promise<boolean>;
  setRememberWindowBounds: (enabled: boolean) => Promise<boolean>;
  onMediaKey: (callback: (command: string) => void) => () => void;
  onTrayCommand: (callback: (command: string) => void) => () => void;
  setPlaybackState: (state: {
    playing: boolean;
    hasSong?: boolean;
    title?: string;
    artist?: string;
    album?: string;
    cover?: string;
    duration?: number;
    currentTime?: number;
  }) => void;
  saveShareImage: (payload: {
    dataUrl: string;
    defaultName?: string;
  }) => Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
  downloadSong: (payload: {
    id: string;
    url: string;
    fileName: string;
    dir?: string;
    /** 下载完成后写入的标签与内嵌封面（仅 MP3 生效） */
    meta?: { title?: string; artist?: string; album?: string; coverUrl?: string };
  }) => Promise<{ ok: boolean; path?: string; error?: string; bytes?: number }>;
  onDownloadProgress: (
    callback: (info: { id: string; received?: number; total?: number; done?: boolean; path?: string; error?: string }) => void
  ) => () => void;
  openDownloadFolder: (dir?: string) => Promise<string>;
  getDownloadFolder: (dir?: string) => Promise<string>;
  chooseDownloadFolder: (currentDir?: string) => Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
  showDownloadItem: (filePath: string) => Promise<boolean>;
  onLocalMusicChanged?: (callback: (payload: { dir?: string }) => void) => () => void;
  scanLocalMusic: (payload?: {
    folders?: string[];
    downloadDir?: string;
  }) => Promise<{
    ok: boolean;
    tracks?: LocalMusicTrack[];
    dirs?: string[];
    total?: number;
    truncated?: boolean;
    error?: string;
  }>;
  chooseLocalMusicFolder: () => Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
  pickCloudUploadFiles: () => Promise<{
    ok: boolean;
    canceled?: boolean;
    files: Array<{ path: string; name: string; size: number }>;
    error?: string;
  }>;
  uploadCloudFile: (payload: {
    id: string;
    path: string;
    cookie?: Record<string, string>;
  }) => Promise<{
    ok: boolean;
    id?: string;
    needLogin?: boolean;
    matched?: boolean;
    error?: string;
    file?: { name: string; title?: string; artist?: string; size: number; duration?: number };
  }>;
  onCloudUploadProgress: (
    callback: (info: {
      id: string;
      stage: 'reading' | 'matching' | 'uploading' | 'completing' | 'adding' | 'done';
      percent?: number;
      matched?: boolean;
      part?: number;
      parts?: number;
    }) => void
  ) => () => void;
  vocalSeparate: (payload: {
    cacheKey: string;
    left: ArrayBuffer;
    right: ArrayBuffer;
    sampleRate: number;
  }) => Promise<{ cancelled?: boolean; error?: string; samples?: number; vocals?: ArrayBuffer }>;
  vocalCancel: (payload: { cacheKey: string }) => void;
  vocalCacheGet: (payload: { cacheKey: string; samples: number }) => Promise<{ samples: number; vocals: ArrayBuffer } | null>;
  vocalStatus: () => Promise<{ modelReady: boolean; engineReady?: boolean; warmup?: string }>;
  onVocalProgress: (callback: (info: { cacheKey: string; stage: 'model' | 'separate'; progress: number }) => void) => () => void;
}

export interface DesktopLyricsConfig {
  /** 单行：只显示当前歌词；双行：当前歌词 + 翻译或下一句 */
  mode: 'single' | 'double';
  /** 锁定位置（不可拖动） */
  locked: boolean;
  /** 鼠标穿透（点击穿过歌词窗口） */
  mouseThrough: boolean;
  bounds?: { x: number; y: number; width: number; height: number } | null;
}

export interface DesktopLyricsState {
  title: string;
  artist: string;
  current: string;
  translation?: string;
  next?: string;
  nextTranslation?: string;
  playing: boolean;
  hasLyrics: boolean;
}

export type DesktopLyricsCommand = 'toggle-play' | 'next' | 'prev' | 'open-settings';

export interface TaskbarLyricsState {
  title: string;
  artist: string;
  coverUrl?: string;
  coverUrls?: string[];
  songId?: string;
  current: number;
  duration: number;
  playing: boolean;
  /** 当前歌词行（无歌词时为空字符串） */
  lyric: string;
  nextLyric?: string;
  hasLyrics: boolean;
}

export interface MiniPlayerState {
  title: string;
  artist: string;
  coverUrl?: string;
  coverUrls?: string[];
  songId?: string;
  current: number;
  duration: number;
  playing: boolean;
  favorite?: boolean;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
