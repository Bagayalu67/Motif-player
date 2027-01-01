import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DockTitleContext } from './components/PageHeader';
import type { DockTitle } from './components/PageHeader';
import { umbrellaProgress } from './motion/umbrella';
import { PlayerBar } from './components/PlayerBar';
import { BackdropEcho } from './components/BackdropEcho';
import { prefersReducedMotion } from './motion/reducedMotion';
import { installPressFeedback } from './motion/press';
import { QueuePanel } from './components/QueuePanel';
import { setOverlayHost } from './components/Overlay';
import { SongContextMenu } from './components/SongContextMenu';
import { ContextMenu, CtxMenuItem } from './components/ContextMenu';
import { ArrowUp, ClipboardPaste, Copy, ListChecks, Scissors } from 'lucide-react';
import { getRegisteredSong } from './components/SongList';
import { AddToPlaylistModal } from './components/lyrics/AddToPlaylistModal';
import { SongInfoModal } from './components/lyrics/SongInfoModal';
import { CloudUploadModal } from './components/CloudUploadModal';
import { LyricsView } from './components/LyricsView';
import { LoginModal } from './components/LoginModal';
import { SettingsModal } from './components/SettingsModal';
import { HomePage } from './pages/HomePage';
import { SearchPage } from './pages/SearchPage';
import type { SearchTab } from './pages/SearchPage';
import { FavoritesPage } from './pages/FavoritesPage';
import { LibraryPage } from './pages/LibraryPage';
import { ArtistsPage } from './pages/ArtistsPage';
import { ArtistAlbumsPage } from './pages/ArtistAlbumsPage';
import { PlaylistsPage } from './pages/PlaylistsPage';
import { ListenTogetherPage } from './pages/ListenTogetherPage';
import { StatsPage } from './pages/StatsPage';
import { LocalMusicPage } from './pages/LocalMusicPage';
import { DownloadsPage } from './pages/DownloadsPage';
import { CollectionView } from './pages/CollectionView';
import { PosterWall } from './components/poster-wall/PosterWall';
import { usePlayer } from './hooks/usePlayer';
import { useListenTogether } from './hooks/useListenTogether';
import { cloudListenDebug, useCloudListenSync } from './hooks/useCloudListenSync';
import {
  AudioQuality,
  ClimaxSegment,
  CloudUploadTask,
  ColSortDir,
  ColSortField,
  CollectionRef,
  DesktopLyricsState,
  DownloadRecord,
  LocalPlaylist,
  LyricLine,
  MiniPlayerState,
  NavPage,
  NewArtistAlbum,
  Playlist,
  PlaylistAddTarget,
  QUALITY_LABELS,
  QUALITY_ORDER,
  RankRef,
  SavedPlaylist,
  SidebarPlaylist,
  Song,
  TaskbarLyricsState,
  UserProfile,
} from './types';
import { convertLyricLines } from './utils/hanzi';
import { copyToClipboard } from './utils/clipboard';
import { applyCoverColors, CoverColors, extractCoverColors } from './utils/coverColor';
import {
  addSongToPlaylist,
  AlbumInfo,
  ArtistAlbum,
  ArtistInfo,
  collectionFromPlaylist,
  collectCloudPlaylist,
  createCloudPlaylist,
  deleteCloudPlaylist,
  deleteCloudSong,
  fetchAlbumDetail,
  fetchAlbumSongs,
  fetchArtistDetail,
  fetchArtistAlbums,
  fetchArtistSongs,
  fetchCheckInState,
  fetchConceptVipEnd,
  fetchSongClimax,
  fetchEveryday,
  fetchHotSearch,
  fetchLikedSongs,
  fetchLyric,
  fetchStyleBoxes,
  fetchStyleBoxSongs,
  fetchVipRecommend,
  fetchCloudSongs,
  fetchFollowedArtists,
  fetchListeningHistory,
  fetchNewSongs,
  NewSongTab,
  followArtist,
  unfollowArtist,
  fetchTogetherPlaylists,
  fetchPlaylistTracks,
  fetchRankSongs,
  fetchRanks,
  fetchTopPlaylists,
  StyleBoxItem,
  FollowedArtist,
  fetchUserDetail,
  fetchUserPlaylists,
  isLikedPlaylist,
  NeedLoginError,
  fetchSongUrl,
  performDailyCheckIn,
  removeLikedSong,
  renameCloudPlaylist,
  resolveFreshSong,
  searchAlbums,
  searchArtists,
  searchSongs,
  SearchAlbum,
  SearchArtist,
} from './services/kugou';
import { log } from './services/logger';
import { chooseLocalMusicFolder, scanLocalMusic } from './services/localMusic';
import {
  pickCloudUploadFiles,
  uploadCloudFileToApi,
  type CloudUploadPickFile,
} from './services/cloudUpload';
import { detectNewArtistAlbums } from './services/newAlbums';
import {
  AppSettings,
  BuiltinPlaylistId,
  clearCookie,
  getBuiltinPlaylistOrder,
  getDownloadRecords,
  getFavorites,
  getHomeLayout,
  getLastSong,
  getLibraryPrefs,
  getListeningStats,
  getLocalMusicFolders,
  getLocalPlaylists,
  getNewArtistAlbums,
  getRecent,
  getSavedPlaylists,
  getSearchHistory,
  getSettings,
  HomeLayoutItem,
  isLoggedInCookie,
  LibraryPrefs,
  ListeningStats,
  pushSearchHistory,
  setDownloadRecords as persistDownloadRecordsStorage,
  setFavorites as persistFavorites,
  setBuiltinPlaylistOrder as persistBuiltinPlaylistOrder,
  setHomeLayout as persistHomeLayout,
  setLastSong,
  setLibraryPrefs,
  setListeningStats,
  setLocalMusicFolders as persistLocalMusicFoldersStorage,
  setLocalPlaylists,
  setNewArtistAlbums as persistNewArtistAlbumsStorage,
  setRecent as persistRecent,
  setSavedPlaylists,
  setSettings as persistSettings,
} from './services/storage';

function dayKeyOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function snapshotStats(st: ListeningStats): ListeningStats {
  return {
    totalSeconds: st.totalSeconds,
    days: { ...st.days },
    hours: [...st.hours],
    songs: { ...st.songs },
    artists: { ...st.artists },
  };
}

interface Loc {
  page: NavPage;
  collection: CollectionRef | null;
}

/** 导航位置的稳定标识（同一页面 / 同一集合视为同一位置），用于记住滚动位置与集合缓存 */
function locScrollKey(l: Loc): string {
  return `${l.page}|${l.collection ? `${l.collection.kind}:${l.collection.id}` : ''}`;
}

function collectionCacheKey(c: CollectionRef): string {
  return `${c.kind}:${c.id}`;
}

interface Toast {
  id: number;
  text: string;
}

const PAGE_SIZE = 30;
const ALBUMS_PAGE_SIZE = 30;
const ARTISTS_PAGE_SIZE = 36;
const SEARCH_ALBUMS_PAGE_SIZE = 30;

type TextMenuState =
  | {
      kind: 'edit';
      x: number;
      y: number;
      target: HTMLInputElement | HTMLTextAreaElement;
      canCopy: boolean;
      canCut: boolean;
      canPaste: boolean;
    }
  | { kind: 'selection'; x: number; y: number; text: string };

function insertIntoField(el: HTMLInputElement | HTMLTextAreaElement, text: string) {
  try {
    el.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }
  let start = el.value.length;
  let end = start;
  try {
    start = el.selectionStart ?? start;
    end = el.selectionEnd ?? start;
  } catch {
    /* number 等输入框不支持 selection API */
  }
  const next = el.value.slice(0, start) + text + el.value.slice(end);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  if (desc?.set) desc.set.call(el, next);
  else el.value = next;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  const pos = start + text.length;
  try {
    el.setSelectionRange(pos, pos);
  } catch {
    /* ignore */
  }
}

async function readClipboardText(): Promise<string> {
  try {
    if (window.electronAPI?.readText) {
      const t = await window.electronAPI.readText();
      if (typeof t === 'string') return t;
    }
  } catch {
    /* fall through */
  }
  try {
    return await navigator.clipboard.readText();
  } catch {
    return '';
  }
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (cb: () => void | Promise<void>) => { finished: Promise<void> };
};

/** 导航方向：同级切 tab / 进入集合 / 返回上一层，对应三套转场语言 */
type NavDir = 'tab' | 'forward' | 'back';

let vtToken = 0;
/** 当前已应用到 <html data-theme> 的外观（'dark' | 'light'）；首次应用/相同外观不做圆形过渡 */
let appliedTheme: string | null = null;
/** 最近一次 pointerdown 命中的带 key 模块（卡片 / 集合头图），用于页面切换时让两页共有的模块平滑过渡 */
let pendingShared: { el: HTMLElement; key: string } | null = null;
/** 最近一次「进入集合页」实际命中的来源卡片（供返回时精确 FLIP 回原位，避免同名卡片误匹配到顶部大卡） */
let lastForwardSrc: { el: HTMLElement; key: string } | null = null;

export function rememberVtCover(target: EventTarget | null): void {
  const t = target as Element | null;
  if (!t || typeof t.closest !== 'function') {
    pendingShared = null;
    return;
  }
  if (t.closest('[data-no-vt]')) {
    pendingShared = null;
    return;
  }
  const host = t.closest('[data-vt-key], [data-vt-shared]') as HTMLElement | null;
  // 卡片内部的功能按钮（播放 / 收藏等）不触发共享元素过渡；
  // 只有按钮自身就是卡片入口（带 data-vt-key，如艺人卡片）时才允许
  const btn = t.closest('button') as HTMLElement | null;
  if (!host || (btn && !btn.hasAttribute('data-vt-key'))) {
    pendingShared = null;
    return;
  }
  const key = host.getAttribute('data-vt-key') || host.getAttribute('data-vt-shared');
  const el = (host.matches('[data-vt-shared]') ? host : host.querySelector('[data-vt-shared]')) as HTMLElement | null;
  pendingShared = key && el ? { el, key } : null;
}

/** 在文档里按 key 找共享元素（取第一个可见的；同名元素只命名一个，避免 view-transition-name 冲突） */
function findSharedByKey(key: string, exclude?: Element | null): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>('[data-vt-shared]'));
  for (const el of all) {
    if (el === exclude) continue;
    if (el.getAttribute('data-vt-shared') !== key) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    return el;
  }
  return null;
}

/** 集合页 ↔ 集合页（艺人页 → 专辑页 / 专辑页 → 艺人页）时头图位置不变，直接让旧头图 FLIP 成新头图 */
const COLLECTION_CARRY = '\u0000collection-cover';

/** 页面切换统一走 View Transitions API，并按方向区分：
 *  - tab：新页 6px 上浮淡入 + 旧页后段淡出（主滚动区命名快照，侧栏 / 播放条不动）；
 *  - forward（进集合）：整屏交叉 + 两页共有的模块（被点中的卡片封面 ↔ 集合头图，按 data-vt-shared 的 key 匹配）FLIP 过去；
 *  - back：新页自左滑入、旧页向右退出 + 集合头图 FLIP 回来源页的卡片封面（来源页也是集合页时 FLIP 到它的头图）。
 *  连续点击时新转场会自动跳过旧的（skipTransition），不会排队卡顿。 */
function withPageTransition(run: () => void, dir: NavDir = 'tab', carryCover = false): void {
  const doc = document as ViewTransitionDocument;
  const root = document.documentElement;
  if (!doc.startViewTransition || prefersReducedMotion()) {
    run();
    return;
  }
  const token = ++vtToken;
  let srcEl: HTMLElement | null = null;
  let sharedKey: string | null = null;
  if (dir === 'forward') {
    const hit = pendingShared as { el: HTMLElement; key: string } | null;
    if (hit && hit.el.isConnected && hit.el.getBoundingClientRect().width >= 4) {
      srcEl = hit.el;
      sharedKey = hit.key;
      // 记录实际点击的卡片，返回时精确回到它，而不是按 key 重新找（顶部大卡可能与下排卡同名）
      lastForwardSrc = { el: hit.el, key: hit.key };
    } else if (carryCover) {
      const el = document.querySelector('[data-collection-cover]') as HTMLElement | null;
      if (el && el.getBoundingClientRect().width >= 4) {
        srcEl = el;
        sharedKey = COLLECTION_CARRY;
        lastForwardSrc = null;
      }
    } else {
      lastForwardSrc = null;
    }
  } else if (dir === 'back') {
    // 从集合页返回：旧页的集合头图与来源页的卡片封面（或另一个集合页的头图）共享过渡
    const el = document.querySelector('[data-collection-cover]') as HTMLElement | null;
    const k = el?.getAttribute('data-vt-shared');
    if (el && k) {
      srcEl = el;
      sharedKey = k;
    }
  }
  pendingShared = null;
  let namedDest: HTMLElement | null = null;

  const cleanup = () => {
    if (vtToken === token && root.dataset.vt === dir) delete root.dataset.vt;
    if (srcEl) srcEl.style.viewTransitionName = '';
    if (namedDest) namedDest.style.viewTransitionName = '';
  };

  try {
    root.dataset.vt = dir;
    if (srcEl) srcEl.style.viewTransitionName = 'vt-cover';
    const transition = doc.startViewTransition(() => {
      flushSync(run);
      if (sharedKey) {
        let dest: HTMLElement | null = null;
        if (sharedKey === COLLECTION_CARRY) {
          dest = document.querySelector('[data-collection-cover]') as HTMLElement | null;
        } else {
          // 返回时优先用进入集合页实际点击的那张卡（精确回到原位），再回退到按 key 查找
          if (
            dir === 'back' &&
            lastForwardSrc &&
            lastForwardSrc.key === sharedKey &&
            lastForwardSrc.el.isConnected &&
            lastForwardSrc.el.getBoundingClientRect().width >= 4 &&
            lastForwardSrc.el !== srcEl
          ) {
            dest = lastForwardSrc.el;
          } else {
            dest = findSharedByKey(sharedKey, srcEl);
          }
          if (!dest && dir === 'back') dest = document.querySelector('[data-collection-cover]') as HTMLElement | null;
        }
        if (dest && dest !== srcEl) {
          namedDest = dest;
          dest.style.viewTransitionName = 'vt-cover';
        }
      }
    });
    transition.finished.finally(cleanup);
  } catch {
    cleanup();
    run();
  }
}

/** 深浅模式切换：整窗一张快照，新主题从屏幕正中心以圆形范围（clip-path circle）扩展铺满全屏。
 *  圆半径按窗口对角线取（中心到最远角），写在 --vt-reveal-r 上交给 CSS 关键帧；所有命名快照关掉，
 *  让侧栏 / 播放条 / 弹窗和主内容一起被圆形裁切。方向（转深 / 转浅）由新主题快照本身决定。 */
let themeVtToken = 0;
function withThemeTransition(apply: () => void): void {
  const doc = document as ViewTransitionDocument;
  const root = document.documentElement;
  if (!doc.startViewTransition || prefersReducedMotion()) {
    apply();
    return;
  }
  const token = ++themeVtToken;
  const radius = Math.ceil(Math.hypot(window.innerWidth, window.innerHeight) / 2) + 2;
  root.style.setProperty('--vt-reveal-r', `${radius}px`);
  const cleanup = () => {
    root.style.removeProperty('--vt-reveal-r');
    if (themeVtToken === token && root.dataset.vt === 'theme') delete root.dataset.vt;
  };
  try {
    root.dataset.vt = 'theme';
    const transition = doc.startViewTransition(() => {
      apply();
    });
    transition.finished.finally(cleanup);
  } catch {
    cleanup();
    apply();
  }
}

export const App: React.FC = () => {
  // ---------- navigation ----------
  const [loc, setLoc] = useState<Loc>({ page: 'home', collection: null });
  const [past, setPast] = useState<Loc[]>([]);
  const [future, setFuture] = useState<Loc[]>([]);
  const locRef = useRef(loc);
  locRef.current = loc;
  const mainRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  /** 每个导航位置离开时的滚动位置：返回 / 前进时回到原处，而不是回到顶端 */
  const scrollMemRef = useRef<Map<string, number>>(new Map());
  /** 待恢复的滚动位置（集合页内容异步就绪后会再次尝试应用） */
  const pendingScrollRef = useRef<{ key: string; top: number } | null>(null);
  const scrollRestoreTimerRef = useRef<number>(0);
  const rememberScroll = useCallback((l: Loc) => {
    const el = scrollRef.current;
    if (el) scrollMemRef.current.set(locScrollKey(l), el.scrollTop);
  }, []);

  const goto = useCallback((next: Loc) => {
    const cur = locRef.current;
    if (cur.page === next.page && cur.collection === next.collection) return;
    rememberScroll(cur);
    // 侧栏 / 页面导航一律用 tab（右侧滑入淡入）；只有进入新的集合页才用 forward 的封面 FLIP。
    // 返回上一层由 goBack 单独走 back。
    const dir: NavDir = next.collection && next.collection !== cur.collection ? 'forward' : 'tab';
    const carryCover =
      dir === 'forward' && Boolean(cur.collection) && Boolean(next.collection) && next.collection?.kind !== 'albums';
    withPageTransition(() => {
      setPast((p) => [...p.slice(-19), cur]);
      setFuture([]);
      locRef.current = next;
      setLoc(next);
    }, dir, carryCover);
  }, [rememberScroll]);

  const navigate = useCallback(
    (page: NavPage) => {
      goto({ page, collection: null });
    },
    [goto]
  );

  const openCollection = useCallback(
    (collection: CollectionRef) => {
      goto({ page: locRef.current.page, collection });
    },
    [goto]
  );

  const goBack = useCallback(() => {
    if (!past.length) return;
    rememberScroll(locRef.current);
    withPageTransition(() => {
      setPast((p) => {
        if (!p.length) return p;
        const prev = p[p.length - 1];
        setFuture((f) => [locRef.current, ...f].slice(0, 20));
        locRef.current = prev;
        setLoc(prev);
        return p.slice(0, -1);
      });
    }, 'back');
  }, [past.length, rememberScroll]);

  const goForward = useCallback(() => {
    if (!future.length) return;
    const nextLoc = future[0];
    rememberScroll(locRef.current);
    const carryCover = Boolean(locRef.current.collection) && Boolean(nextLoc?.collection) && nextLoc?.collection?.kind !== 'albums';
    withPageTransition(() => {
      setFuture((f) => {
        if (!f.length) return f;
        const next = f[0];
        setPast((p) => [...p, locRef.current]);
        locRef.current = next;
        setLoc(next);
        return f.slice(1);
      });
    }, 'forward', carryCover);
  }, [future.length, rememberScroll]);

  // 全局按压反馈（弹簧下沉 / 回弹）与「点中的封面」记录（进入集合时做 FLIP）
  useEffect(() => {
    installPressFeedback();
    const onDown = (e: PointerEvent) => rememberVtCover(e.target);
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  const activePage = loc.page;
  const collection = loc.collection;

  // ---------- settings / user / library ----------
  const [settings, setSettingsState] = useState<AppSettings>(() => getSettings());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const updateSettings = useCallback((next: AppSettings) => {
    settingsRef.current = next;
    setSettingsState(next);
    persistSettings(next);
  }, []);
  // 局部修改（滑杆连续拖动时同一帧内多次调用也不会互相覆盖）
  const patchSettings = useCallback((patch: Partial<AppSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettingsState(next);
    persistSettings(next);
  }, []);
  // 淡入 / 淡出（调节面板内）的局部修改：面板字段 → AppSettings 字段
  const patchCrossfade = useCallback(
    (p: { enabled?: boolean; duration?: number }) => {
      const next: Partial<AppSettings> = {};
      if (p.enabled !== undefined) next.crossfadeEnabled = p.enabled;
      if (p.duration !== undefined) next.crossfadeDuration = Math.min(12, Math.max(1, Math.round(p.duration)));
      patchSettings(next);
    },
    [patchSettings]
  );

  const [user, setUser] = useState<UserProfile | null>(null);
  const [userPlaylists, setUserPlaylists] = useState<Playlist[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  // 本机歌单（保存在 localStorage）：新建 / 重命名 / 删除 / 加歌都不依赖酷狗账号
  const [localPlaylists, setLocalPlaylistsState] = useState<LocalPlaylist[]>(() => getLocalPlaylists());
  const persistLocalPlaylists = useCallback((next: LocalPlaylist[]) => {
    setLocalPlaylistsState(next);
    setLocalPlaylists(next);
  }, []);
  // 侧边栏歌单偏好：置顶、自定义顺序、从侧栏移除、本地改名
  const [libraryPrefs, setLibraryPrefsState] = useState<LibraryPrefs>(() => getLibraryPrefs());
  const persistLibraryPrefs = useCallback((next: LibraryPrefs) => {
    setLibraryPrefsState(next);
    setLibraryPrefs(next);
  }, []);
  // 收藏的在线歌单（资料库收藏）：浏览歌单 / 排行榜时「收藏歌单」存入本机，元数据持久化，点开再在线取歌
  const [savedPlaylists, setSavedPlaylistsState] = useState<SavedPlaylist[]>(() => getSavedPlaylists());
  const persistSavedPlaylists = useCallback((next: SavedPlaylist[]) => {
    setSavedPlaylistsState(next);
    setSavedPlaylists(next);
  }, []);
  // 「我喜欢」= 本机收藏（未登录/离线兜底）+ 酷狗账号「我喜欢」歌单，合并为一个歌单
  const [localFavorites, setLocalFavorites] = useState<Song[]>(() => getFavorites());
  const [likedSongs, setLikedSongs] = useState<Song[]>([]);
  const [likedLoading, setLikedLoading] = useState(false);
  const [recent, setRecentState] = useState<Song[]>(() => getRecent());
  const likedPlaylist = useMemo(() => userPlaylists.find((p) => isLikedPlaylist(p)) || null, [userPlaylists]);
  const otherPlaylists = useMemo(() => userPlaylists.filter((p) => !isLikedPlaylist(p)), [userPlaylists]);

  // 侧边栏歌单：本机歌单 + 收藏的在线歌单 + 酷狗账号歌单（去掉「我喜欢」及已从侧栏移除的），应用本地改名 / 置顶 / 自定义排序
  const sidebarPlaylists = useMemo<SidebarPlaylist[]>(() => {
    const local: SidebarPlaylist[] = localPlaylists.map((lp) => ({
      id: lp.id,
      title: lp.title,
      coverUrl: lp.songs[0]?.coverUrl,
      creator: '本机歌单',
      count: lp.songs.length,
      kind: 'user' as const,
      local: true,
    }));
    const cloudGids = new Set(userPlaylists.map((p) => p.createGid).filter(Boolean));
    // 已同步到酷狗云端的收藏歌单由云端条目展示，本地条目不再重复出现
    const saved: SidebarPlaylist[] = savedPlaylists
      .filter((sp) => !cloudGids.has(sp.id))
      .map((sp) => ({
        id: sp.id,
        title: sp.title,
        coverUrl: sp.coverUrl,
        creator: sp.creator || '收藏的歌单',
        count: sp.count,
        kind: 'user' as const,
        saved: true,
      }));
    const hidden = new Set(libraryPrefs.hidden || []);
    const remote: SidebarPlaylist[] = otherPlaylists
      .filter((p) => !hidden.has(p.id))
      .map((p) => {
        const title = libraryPrefs.aliases?.[p.id] || p.title;
        return { ...p, title, protected: p.isDef === 1 || p.title === '默认收藏' || title === '默认收藏' };
      });
    const order = libraryPrefs.order || [];
    const pinnedSet = new Set(libraryPrefs.pinned || []);
    const rank = (id: string) => {
      const i = order.indexOf(id);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    return [...local, ...saved, ...remote]
      .map((p, i) => ({ p, i, pinned: pinnedSet.has(p.id) }))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const ra = rank(a.p.id);
        const rb = rank(b.p.id);
        if (ra !== rb) return ra - rb;
        return a.i - b.i;
      })
      .map(({ p, pinned }) => ({ ...p, pinned }));
  }, [localPlaylists, savedPlaylists, otherPlaylists, userPlaylists, libraryPrefs]);
  const likedSynced = Boolean(user && likedPlaylist);
  const favorites = useMemo(() => {
    const seen = new Set<string>();
    const out: Song[] = [];
    for (const s of likedSongs) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
    }
    for (const s of localFavorites) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
    }
    return out;
  }, [likedSongs, localFavorites]);
  const favoritesSet = useMemo(() => new Set(favorites.map((s) => s.id)), [favorites]);

  const [showScrollTop, setShowScrollTop] = useState(false);
  /** 顶栏吸顶标题（当前页面的图标 + 标题，由 PageHeader 登记）与是否已收进顶栏 */
  const [dockTitle, setDockTitle] = useState<DockTitle | null>(null);
  const [heroDocked, setHeroDocked] = useState(false);

  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((text: string) => {
    setToast({ id: Date.now(), text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const [showLogin, setShowLogin] = useState(false);
  const [loginTab, setLoginTab] = useState<'qr' | 'sms' | 'pwd'>('qr');

  // 真·全屏（隐藏系统任务栏）：状态由主进程 enter/leave-full-screen 事件同步
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    api
      .isFullscreen?.()
      .then((v) => setFullscreen(Boolean(v)))
      .catch(() => undefined);
    return api.onFullscreenChanged?.((v) => setFullscreen(Boolean(v)));
  }, []);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    api
      .isMaximized?.()
      .then((v) => setMaximized(Boolean(v)))
      .catch(() => undefined);
    // 双保险：窗口尺寸变化时（最大化 / 还原都会触发 resize）重新校准一次状态
    const onResize = () => {
      api
        .isMaximized?.()
        .then((v) => setMaximized(Boolean(v)))
        .catch(() => undefined);
    };
    window.addEventListener('resize', onResize);
    const off = api.onMaximizedChanged?.((v) => setMaximized(Boolean(v)));
    return () => {
      window.removeEventListener('resize', onResize);
      off?.();
    };
  }, []);
  const [showSettings, setShowSettings] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  /** 音乐画报模式：全屏封面拼贴画报（来自某个歌单的歌曲） */
  const [poster, setPoster] = useState<{ title: string; songs: Song[] } | null>(null);
  const [songMenu, setSongMenu] = useState<{ x: number; y: number; song: Song } | null>(null);
  const [infoSong, setInfoSong] = useState<Song | null>(null);
  const [textMenu, setTextMenu] = useState<TextMenuState | null>(null);
  const [contextAddSong, setContextAddSong] = useState<Song | null>(null);
  const [contextAddOpen, setContextAddOpen] = useState(false);
  const [desktopLyricsOpen, setDesktopLyricsOpen] = useState(false);
  const [miniOpen, setMiniOpen] = useState(false);
  const [taskbarOpen, setTaskbarOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [maximized, setMaximized] = useState(false);

  // ---------- 主页布局（模块显示 / 隐藏与顺序） ----------
  const [homeLayout, setHomeLayoutState] = useState<HomeLayoutItem[]>(() => getHomeLayout());
  const updateHomeLayout = useCallback((next: HomeLayoutItem[]) => {
    setHomeLayoutState(next);
    persistHomeLayout(next);
  }, []);
  const [builtinPlaylistOrder, setBuiltinPlaylistOrderState] = useState<BuiltinPlaylistId[]>(() => getBuiltinPlaylistOrder());
  const updateBuiltinPlaylistOrder = useCallback((next: string[]) => {
    const clean = next.filter((x): x is BuiltinPlaylistId => x === 'favorites' || x === 'library' || x === 'default');
    setBuiltinPlaylistOrderState(clean);
    persistBuiltinPlaylistOrder(clean);
  }, []);

  // ---------- home data ----------
  const [everyday, setEveryday] = useState<Song[]>([]);
  const [everydayDate, setEverydayDate] = useState('');
  const [everydayLoading, setEverydayLoading] = useState(true);
  const [topPlaylists, setTopPlaylists] = useState<Playlist[]>([]);
  const [topLoading, setTopLoading] = useState(true);
  const topPageRef = useRef(1);
  const [ranks, setRanks] = useState<RankRef[]>([]);
  const [ranksLoading, setRanksLoading] = useState(true);
  const [hotWords, setHotWords] = useState<string[]>([]);
  const [styleBoxes, setStyleBoxes] = useState<StyleBoxItem[]>([]);
  const [styleLoading, setStyleLoading] = useState(true);
  const [vipSongs, setVipSongs] = useState<Song[]>([]);
  const [vipLoading, setVipLoading] = useState(true);
  const [homeReady, setHomeReady] = useState(false);

  // 新歌速递（首页模块）：分类 Tab + 按页「换一换」
  const NEW_SONGS_PAGE_SIZE = 12;
  const [newSongs, setNewSongs] = useState<Song[]>([]);
  const [newSongsLoading, setNewSongsLoading] = useState(true);
  const [newSongsTab, setNewSongsTab] = useState<NewSongTab>('all');
  const [newSongsError, setNewSongsError] = useState('');
  const newSongsPageRef = useRef(1);
  const newSongsTotalRef = useRef(0);
  const newSongsSeqRef = useRef(0);

  const loadNewSongs = useCallback(async (tab: NewSongTab, page: number) => {
    const seq = ++newSongsSeqRef.current;
    setNewSongsLoading(true);
    setNewSongsError('');
    try {
      let targetPage = page;
      let res = await fetchNewSongs(tab, targetPage, NEW_SONGS_PAGE_SIZE);
      if (seq !== newSongsSeqRef.current) return;
      if (res.songs.length === 0 && targetPage > 1) {
        // 已经翻到底：回到第一页
        targetPage = 1;
        res = await fetchNewSongs(tab, 1, NEW_SONGS_PAGE_SIZE);
        if (seq !== newSongsSeqRef.current) return;
      }
      newSongsPageRef.current = targetPage;
      newSongsTotalRef.current = res.total;
      setNewSongs(res.songs);
    } catch (e) {
      if (seq !== newSongsSeqRef.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      log.warn('home', 'new songs failed', { tab, page, error: msg });
      setNewSongsError(msg || '获取新歌失败');
      if (page === 1) setNewSongs([]);
    } finally {
      if (seq === newSongsSeqRef.current) setNewSongsLoading(false);
    }
  }, []);

  const changeNewSongsTab = useCallback(
    (tab: NewSongTab) => {
      if (tab === newSongsTab) return;
      setNewSongsTab(tab);
      newSongsPageRef.current = 1;
      void loadNewSongs(tab, 1);
    },
    [loadNewSongs, newSongsTab]
  );

  const refreshNewSongs = useCallback(() => {
    const total = newSongsTotalRef.current;
    const pageCount = Math.max(1, Math.ceil((total || NEW_SONGS_PAGE_SIZE) / NEW_SONGS_PAGE_SIZE));
    const next = newSongsPageRef.current >= pageCount ? 1 : newSongsPageRef.current + 1;
    void loadNewSongs(newSongsTab, next);
  }, [loadNewSongs, newSongsTab]);

  const loadHome = useCallback(async () => {
    setEverydayLoading(true);
    setTopLoading(true);
    setRanksLoading(true);
    setStyleLoading(true);
    setVipLoading(true);
    topPageRef.current = 1;
    const [ev, pl, rk, hot, sb, vip] = await Promise.allSettled([
      fetchEveryday(),
      fetchTopPlaylists(1, 30),
      fetchRanks(),
      fetchHotSearch(),
      fetchStyleBoxes(),
      fetchVipRecommend(),
    ]);
    if (ev.status === 'fulfilled') {
      setEveryday(ev.value.songs);
      setEverydayDate(ev.value.date);
    }
    setEverydayLoading(false);
    if (pl.status === 'fulfilled') setTopPlaylists(pl.value);
    setTopLoading(false);
    if (rk.status === 'fulfilled') setRanks(rk.value);
    setRanksLoading(false);
    if (hot.status === 'fulfilled') setHotWords(hot.value);
    if (sb.status === 'fulfilled') setStyleBoxes(sb.value);
    setStyleLoading(false);
    if (vip.status === 'fulfilled') setVipSongs(vip.value);
    setVipLoading(false);
    setHomeReady(true);
  }, []);

  const reloadStyleBoxes = useCallback(async () => {
    setStyleLoading(true);
    try {
      const boxes = await fetchStyleBoxes();
      if (boxes.length) setStyleBoxes(boxes);
    } finally {
      setStyleLoading(false);
    }
  }, []);

  /** 推荐歌单「换一换」：轮换下一页推荐批次，取完 / 失败时回到第一页 */
  const refreshHomePlaylists = useCallback(async () => {
    setTopLoading(true);
    try {
      let page = topPageRef.current + 1;
      let list = await fetchTopPlaylists(page, 30);
      if (!list.length) {
        page = 1;
        list = await fetchTopPlaylists(1, 30);
      }
      if (list.length) {
        setTopPlaylists(list);
        topPageRef.current = page;
      }
      showToast('已换一批推荐歌单');
    } catch (e) {
      showToast('换一批失败，请稍后重试');
    } finally {
      setTopLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadHome();
  }, [loadHome]);

  useEffect(() => {
    void loadNewSongs('all', 1);
  }, [loadNewSongs]);

  const loadUserPlaylists = useCallback(async (minMs = 0): Promise<{ ok: boolean; count?: number; error?: string }> => {
    if (!isLoggedInCookie()) return { ok: false, error: '请先登录酷狗账号' };
    const started = Date.now();
    setPlaylistsLoading(true);
    try {
      const list = await fetchUserPlaylists();
      setUserPlaylists(list);
      return { ok: true, count: list.length };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : '刷新失败' };
    } finally {
      if (minMs > 0) {
        const remain = minMs - (Date.now() - started);
        if (remain > 0) await new Promise((r) => window.setTimeout(r, remain));
      }
      setPlaylistsLoading(false);
    }
  }, []);

  // 资料库附加数据：云盘 / 关注的艺人 / 云端听歌历史
  const [cloudSongs, setCloudSongs] = useState<Song[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudMeta, setCloudMeta] = useState<{ usedSize?: number; maxSize?: number } | null>(null);
  const [followedArtists, setFollowedArtists] = useState<FollowedArtist[]>([]);
  const [artistsLoading, setArtistsLoading] = useState(false);
  const [artistFollowBusy, setArtistFollowBusy] = useState(false);
  const [historySongs, setHistorySongs] = useState<Song[]>([]);
  // 一起听 · 适合一起听的歌单（对唱 / 合唱 / 轻音乐…）
  const [togetherPlaylists, setTogetherPlaylists] = useState<Playlist[]>([]);
  const [togetherPlaylistsLoading, setTogetherPlaylistsLoading] = useState(false);
  const togetherPlaylistBatchRef = useRef(0);
  const togetherPlaylistsReqRef = useRef(0);
  const togetherPlaylistsLoadedRef = useRef(false);

  const loadTogetherPlaylists = useCallback(async (batch?: number) => {
    const seq = ++togetherPlaylistsReqRef.current;
    const target = batch ?? togetherPlaylistBatchRef.current;
    setTogetherPlaylistsLoading(true);
    try {
      const list = await fetchTogetherPlaylists(target, 10);
      if (seq !== togetherPlaylistsReqRef.current) return;
      if (list.length) {
        setTogetherPlaylists(list);
        togetherPlaylistBatchRef.current = target + 1;
      }
    } catch (e) {
      log.warn('together', 'load playlists failed', { error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (seq === togetherPlaylistsReqRef.current) setTogetherPlaylistsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activePage !== 'together' || togetherPlaylistsLoadedRef.current) return;
    togetherPlaylistsLoadedRef.current = true;
    void loadTogetherPlaylists(0);
  }, [activePage, loadTogetherPlaylists]);

  const loadLibraryExtras = useCallback(async () => {
    if (!isLoggedInCookie()) {
      setCloudSongs([]);
      setCloudMeta(null);
      setFollowedArtists([]);
      setHistorySongs([]);
      return;
    }
    setCloudLoading(true);
    setArtistsLoading(true);
    const [cl, fo, hi] = await Promise.allSettled([
      fetchCloudSongs(1, 100),
      fetchFollowedArtists(),
      fetchListeningHistory(100),
    ]);
    if (cl.status === 'fulfilled') {
      setCloudSongs(cl.value.songs);
      setCloudMeta({ usedSize: cl.value.usedSize, maxSize: cl.value.maxSize });
    }
    setCloudLoading(false);
    if (fo.status === 'fulfilled') setFollowedArtists(fo.value);
    setArtistsLoading(false);
    if (hi.status === 'fulfilled') setHistorySongs(hi.value);
  }, []);

  const restoreUser = useCallback(async () => {
    if (!isLoggedInCookie()) return;
    try {
      const profile = await fetchUserDetail();
      setUser(profile);
      await loadUserPlaylists();
    } catch (e) {
      /* cookie might be expired; keep quiet on startup */
    }
  }, [loadUserPlaylists]);

  useEffect(() => {
    if (user) loadLibraryExtras();
    else {
      setCloudSongs([]);
      setCloudMeta(null);
      setFollowedArtists([]);
      setHistorySongs([]);
    }
  }, [user, loadLibraryExtras]);

  // ---------- 本地音乐（私人乐库 → 本地音乐） ----------
  const [localMusicSongs, setLocalMusicSongs] = useState<Song[]>([]);
  const [localMusicLoading, setLocalMusicLoading] = useState(false);
  const [localMusicError, setLocalMusicError] = useState('');
  const [localMusicDirs, setLocalMusicDirs] = useState<string[]>([]);
  const [localMusicTruncated, setLocalMusicTruncated] = useState(false);
  const [localMusicFolders, setLocalMusicFoldersState] = useState<string[]>(() => getLocalMusicFolders());
  const localScanSeqRef = useRef(0);
  const localScannedRef = useRef(false);

  const rescanLocalMusic = useCallback(
    async (announce = false) => {
      const seq = ++localScanSeqRef.current;
      setLocalMusicLoading(true);
      setLocalMusicError('');
      try {
        const res = await scanLocalMusic(settingsRef.current.downloadDir || undefined);
        if (seq !== localScanSeqRef.current) return;
        setLocalMusicSongs(res.songs);
        setLocalMusicDirs(res.dirs);
        setLocalMusicTruncated(res.truncated);
        if (announce) {
          showToast(res.songs.length ? `本地音乐：找到 ${res.songs.length} 首本机歌曲` : '本地音乐：没有找到音频文件');
        }
      } catch (e) {
        if (seq !== localScanSeqRef.current) return;
        const msg = e instanceof Error ? e.message : String(e);
        setLocalMusicError(msg);
        if (announce) showToast(`扫描本地音乐失败：${msg}`);
      } finally {
        if (seq === localScanSeqRef.current) setLocalMusicLoading(false);
      }
    },
    [showToast]
  );

  // 启动后在后台扫描一次本机音乐（有磁盘缓存，第二次很快）
  useEffect(() => {
    if (localScannedRef.current) return;
    localScannedRef.current = true;
    void rescanLocalMusic(false);
  }, [rescanLocalMusic]);

  const addLocalMusicFolder = useCallback(async () => {
    try {
      const picked = await chooseLocalMusicFolder();
      if (!picked) return;
      const cur = getLocalMusicFolders();
      if (cur.some((f) => f.toLowerCase() === picked.toLowerCase())) {
        showToast('这个文件夹已在扫描列表中');
        return;
      }
      const next = [...cur, picked];
      setLocalMusicFoldersState(next);
      persistLocalMusicFoldersStorage(next);
      showToast('已添加文件夹，正在扫描本地音乐…');
      void rescanLocalMusic(false);
    } catch (e) {
      showToast(`添加文件夹失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [rescanLocalMusic, showToast]);

  const removeLocalMusicFolder = useCallback(
    (folder: string) => {
      const next = getLocalMusicFolders().filter((f) => f !== folder);
      setLocalMusicFoldersState(next);
      persistLocalMusicFoldersStorage(next);
      showToast('已移除该文件夹，正在重新扫描…');
      void rescanLocalMusic(false);
    },
    [rescanLocalMusic, showToast]
  );

  const openLocalMusic = useCallback(() => {
    openCollection({
      kind: 'localmusic',
      id: 'localmusic',
      title: '本地音乐',
      creator: '私人乐库 · 本机歌曲',
      description: '这台电脑上的音频文件。扫描系统音乐目录、下载目录与自定义文件夹；点右上角可添加文件夹或重新扫描。',
      total: localMusicSongs.length,
    });
  }, [openCollection, localMusicSongs.length]);

  // ---------- 下载中心 ----------
  const [downloads, setDownloadsState] = useState<DownloadRecord[]>(() => getDownloadRecords());
  const persistDownloads = useCallback((updater: (prev: DownloadRecord[]) => DownloadRecord[]) => {
    setDownloadsState((prev) => {
      const next = updater(prev).slice(0, 200);
      persistDownloadRecordsStorage(next);
      return next;
    });
  }, []);

  const openDownloads = useCallback(() => {
    openCollection({
      kind: 'downloads',
      id: 'downloads',
      title: '下载中心',
      creator: '本机下载任务',
      total: downloads.length,
    });
  }, [openCollection, downloads.length]);

  const handleDownloadSongRef = useRef<(song: Song) => void>(() => undefined);
  const retryDownload = useCallback(
    (record: DownloadRecord) => {
      if (!record.song) {
        showToast('这条记录缺少歌曲信息，请在歌曲上重新选择下载');
        return;
      }
      persistDownloads((prev) => prev.filter((r) => r.id !== record.id));
      handleDownloadSongRef.current(record.song);
    },
    [persistDownloads, showToast]
  );

  // ---------- 关注艺人的新专辑（本地基线比对） ----------
  const [newArtistAlbums, setNewArtistAlbumsState] = useState<NewArtistAlbum[]>(() => getNewArtistAlbums());
  const [newAlbumsChecking, setNewAlbumsChecking] = useState(false);
  const newAlbumsSeqRef = useRef(0);

  const runNewAlbumCheck = useCallback(async (artists: FollowedArtist[], force = false) => {
    if (!artists.length) return;
    const seq = ++newAlbumsSeqRef.current;
    setNewAlbumsChecking(true);
    try {
      const res = await detectNewArtistAlbums(artists, { force });
      if (seq !== newAlbumsSeqRef.current) return;
      if (res.checked > 0) setNewArtistAlbumsState(res.pending);
      if (force) {
        if (res.pending.length) showToast(`发现 ${res.pending.length} 张关注艺人的新专辑`);
        else showToast(res.checked ? '关注的艺人暂时没有新专辑' : '暂时无法检查关注艺人的专辑');
      }
    } catch (e) {
      log.warn('newalbums', 'detect failed', { error: e instanceof Error ? e.message : String(e) });
      if (force) showToast('检查新专辑失败，请稍后重试');
    } finally {
      if (seq === newAlbumsSeqRef.current) setNewAlbumsChecking(false);
    }
  }, [showToast]);

  // 关注列表加载 / 变化后在后台比对一次（同一艺人 6 小时内不重复请求）
  useEffect(() => {
    if (!user || followedArtists.length === 0) return;
    void runNewAlbumCheck(followedArtists, false);
  }, [user, followedArtists, runNewAlbumCheck]);

  const dismissNewAlbum = useCallback((albumId: string) => {
    setNewArtistAlbumsState((prev) => {
      const next = prev.filter((a) => a.albumId !== albumId);
      persistNewArtistAlbumsStorage(next);
      return next;
    });
  }, []);

  const dismissAllNewAlbums = useCallback(() => {
    setNewArtistAlbumsState([]);
    persistNewArtistAlbumsStorage([]);
  }, []);

  // 手动刷新（侧栏「我的资料库」与资料库页「刷新」）：保证转圈至少可见一段时间，并给出结果提示
  const refreshLibrary = useCallback(async () => {
    if (!isLoggedInCookie()) {
      showToast('请先登录酷狗账号后再刷新');
      void rescanLocalMusic(false);
      return;
    }
    void rescanLocalMusic(false);
    if (followedArtists.length) void runNewAlbumCheck(followedArtists, true);
    const [res] = await Promise.all([loadUserPlaylists(600), loadLibraryExtras()]);
    if (res.ok) showToast(`已刷新：${res.count ?? 0} 个歌单`);
    else showToast(`刷新失败：${res.error || '请稍后重试'}`);
  }, [loadUserPlaylists, loadLibraryExtras, rescanLocalMusic, runNewAlbumCheck, followedArtists, showToast]);

  // 最近播放（资料库歌单，最多 100 首，按时间倒序）：本机记录在前，云端历史补齐
  const recentAll = useMemo(() => {
    const seen = new Set<string>();
    const out: Song[] = [];
    for (const s of [...recent, ...historySongs]) {
      if (!s || seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
      if (out.length >= 100) break;
    }
    return out;
  }, [recent, historySongs]);
  const recentAllRef = useRef<Song[]>(recentAll);
  recentAllRef.current = recentAll;

  // 加载账号「我喜欢」歌单曲目，并入「我喜欢」
  const likedPlaylistId = likedPlaylist?.id;
  const likedListId = likedPlaylist?.listid;
  const likedCount = likedPlaylist?.count;
  useEffect(() => {
    if (!user || !likedPlaylistId) {
      setLikedSongs([]);
      setLikedLoading(false);
      return;
    }
    let cancelled = false;
    setLikedLoading(true);
    fetchLikedSongs({ id: likedPlaylistId, kind: 'user', title: '我喜欢', listid: likedListId })
      .then((songs) => {
        if (!cancelled) setLikedSongs(songs);
      })
      .catch(() => {
        /* 保留上一次的列表 */
      })
      .finally(() => {
        if (!cancelled) setLikedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, likedPlaylistId, likedListId, likedCount]);

  useEffect(() => {
    restoreUser();
  }, [restoreUser]);

  // ---------- player ----------
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [lyricLoading, setLyricLoading] = useState(false);
  const [hasTranslation, setHasTranslation] = useState(false);
  const lyricCacheRef = useRef<Map<string, { lines: LyricLine[]; hasTranslation: boolean }>>(new Map());
  const lyricReqRef = useRef(0);
  // 歌曲高潮片段（进度条节点）：按 hash 缓存，切歌时自动重新拉取
  const [climax, setClimax] = useState<ClimaxSegment[]>([]);
  const climaxCacheRef = useRef<Map<string, ClimaxSegment[]>>(new Map());
  const climaxReqRef = useRef(0);
  const qualityToastRef = useRef<string>('');

  const pendingPlayRef = useRef<Song | null>(null);

  const onNeedLogin = useCallback(
    (message?: string, song?: Song) => {
      if (song) pendingPlayRef.current = song;
      setShowLogin(true);
      if (message) showToast(message);
    },
    [showToast]
  );

  const onPlayerError = useCallback(
    (message: string) => {
      showToast(message);
    },
    [showToast]
  );

  const onQualityResolved = useCallback(
    (song: Song, resolvedQuality: AudioQuality) => {
      if (resolvedQuality === settings.quality) return;
      const key = `${song.id}:${resolvedQuality}:${settings.quality}`;
      if (qualityToastRef.current === key) return;
      qualityToastRef.current = key;
      showToast(`《${song.title}》已切换为 ${QUALITY_LABELS[resolvedQuality]} 音质`);
    },
    [settings.quality, showToast]
  );

  const crossfadeCfg = useMemo(
    () => ({
      enabled: settings.crossfadeEnabled !== false,
      duration: settings.crossfadeDuration || 6,
    }),
    [settings.crossfadeEnabled, settings.crossfadeDuration]
  );

  // 一起听听众模式：为 true 时 usePlayer 不做本地自动切歌 / 自动淡化，完全跟随房主
  const followRef = useRef(false);
  const player = usePlayer({
    quality: settings.quality,
    initialSong: useMemo(() => getLastSong(), []),
    onNeedLogin,
    onError: onPlayerError,
    onNotice: showToast,
    onQualityResolved,
    crossfade: crossfadeCfg,
    isFollowing: () => followRef.current,
  });

  // ---------- 一起听（Listen Together） ----------
  const ltClientIdRef = useRef('lt' + Math.random().toString(36).slice(2, 10));
  const ltAlias = useMemo(() => {
    try {
      const saved = localStorage.getItem('sonify.lt.alias');
      if (saved) return saved;
      const name = `听友${Math.floor(1000 + Math.random() * 9000)}`;
      localStorage.setItem('sonify.lt.alias', name);
      return name;
    } catch (e) {
      return '听友';
    }
  }, []);
  const descOffset = settings.lyricOffset || 0;
  // 歌词字体地区转换（简体 / 台湾正体 / 香港繁体 / 澳门繁体）：统一在源头转换，歌词页、桌面歌词、状态栏歌词、分享图共用
  const lyricLines = useMemo(
    () => convertLyricLines(lyrics, settings.lyricScript || 'sc'),
    [lyrics, settings.lyricScript]
  );
  const ltLyric = useMemo(() => {
    const t = player.currentTime + descOffset;
    let idx = -1;
    if (lyricLines.length) {
      for (let i = 0; i < lyricLines.length; i++) {
        if (lyricLines[i].time <= t + 0.25) idx = i;
        else break;
      }
    }
    const cur = idx >= 0 ? lyricLines[idx] : undefined;
    const nxt = lyricLines[idx + 1];
    return {
      text: cur?.text || '',
      translation: settings.showTranslation && hasTranslation ? cur?.translation : undefined,
      next: nxt?.text || '',
      songId: player.currentSong?.id,
    };
  }, [player.currentTime, player.currentSong?.id, lyricLines, hasTranslation, settings.showTranslation, descOffset]);
  const ltMe = useMemo(
    () => ({ id: ltClientIdRef.current, name: user?.nickname || ltAlias, avatar: user?.avatar }),
    [user?.nickname, user?.avatar, ltAlias]
  );
  const lt = useListenTogether({
    me: ltMe,
    currentSong: player.currentSong,
    isPlaying: player.isPlaying,
    currentTime: player.currentTime,
    isLoading: player.isLoading,
    isBuffering: player.isBuffering,
    lyric: ltLyric,
    onSkipCurrent: player.next,
    playSong: player.playSong,
    play: player.play,
    pause: player.pause,
    seek: player.seek,
    onFollowingChange: (on) => {
      followRef.current = on;
    },
    onNotice: showToast,
  });

  // recent + last song persistence
  useEffect(() => {
    const song = player.currentSong;
    if (!song) return;
    setLastSong(song);
    setRecentState((prev) => {
      if (prev[0]?.id === song.id) return prev;
      const next = [song, ...prev.filter((s) => s.id !== song.id)].slice(0, 100);
      persistRecent(next);
      return next;
    });
  }, [player.currentSong]);

  // lyrics loading
  useEffect(() => {
    const song = player.currentSong;
    if (!song) {
      setLyrics([]);
      setHasTranslation(false);
      return;
    }
    const cached = lyricCacheRef.current.get(song.id);
    if (cached) {
      setLyrics(cached.lines);
      setHasTranslation(cached.hasTranslation);
      setLyricLoading(false);
      return;
    }
    const myReq = ++lyricReqRef.current;
    setLyrics([]);
    setHasTranslation(false);
    setLyricLoading(true);
    fetchLyric(song).then((res) => {
      lyricCacheRef.current.set(song.id, res);
      if (lyricReqRef.current !== myReq) return;
      setLyrics(res.lines);
      setHasTranslation(res.hasTranslation);
      setLyricLoading(false);
    });
  }, [player.currentSong]);

  // 高潮片段：酷狗 concept 版提供的副歌/高潮区间，用于进度条上的可点击节点
  useEffect(() => {
    const song = player.currentSong;
    const key = song?.hash || song?.id || '';
    if (!key) {
      setClimax([]);
      return;
    }
    const cached = climaxCacheRef.current.get(key);
    if (cached) {
      setClimax(cached);
      return;
    }
    setClimax([]);
    const myReq = ++climaxReqRef.current;
    fetchSongClimax(key).then((segments) => {
      climaxCacheRef.current.set(key, segments);
      if (climaxReqRef.current !== myReq) return;
      setClimax(segments);
    });
  }, [player.currentSong]);

  const climaxMarkers = useMemo(
    () => climax.map((c) => ({ time: c.start, end: c.end, label: '高潮' })),
    [climax]
  );

  // ---------- 听歌统计 / 桌面歌词 / 下载 ----------
  const playerRef = useRef(player);
  playerRef.current = player;

  // ----- 听歌统计 -----
  const [stats, setStats] = useState<ListeningStats>(() => getListeningStats());
  const statsRef = useRef<ListeningStats>(stats);
  const statsDirtyRef = useRef(0);
  const statsSongIdRef = useRef('');

  useEffect(() => {
    const song = player.currentSong;
    if (!song || !player.isPlaying || statsSongIdRef.current === song.id) return;
    statsSongIdRef.current = song.id;
    const st = statsRef.current;
    const rec = st.songs[song.id] || { song, plays: 0, seconds: 0 };
    rec.song = song;
    rec.plays += 1;
    st.songs[song.id] = rec;
    if (!(song.artist in st.artists)) st.artists[song.artist] = 0;
    setListeningStats(st);
  }, [player.currentSong, player.isPlaying]);

  useEffect(() => {
    if (!player.isPlaying) {
      if (statsDirtyRef.current > 0) {
        statsDirtyRef.current = 0;
        setListeningStats(statsRef.current);
        setStats(snapshotStats(statsRef.current));
      }
      return;
    }
    const song = player.currentSong;
    const id = window.setInterval(() => {
      const st = statsRef.current;
      const now = new Date();
      const key = dayKeyOf(now);
      st.totalSeconds += 1;
      st.days[key] = (st.days[key] || 0) + 1;
      st.hours[now.getHours()] = (st.hours[now.getHours()] || 0) + 1;
      if (song) {
        const rec = st.songs[song.id] || { song, plays: 0, seconds: 0 };
        rec.song = song;
        rec.seconds += 1;
        st.songs[song.id] = rec;
        st.artists[song.artist] = (st.artists[song.artist] || 0) + 1;
      }
      statsDirtyRef.current += 1;
      if (statsDirtyRef.current >= 5) {
        statsDirtyRef.current = 0;
        setListeningStats(st);
        setStats(snapshotStats(st));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [player.isPlaying, player.currentSong]);

  useEffect(() => {
    return () => {
      setListeningStats(statsRef.current);
    };
  }, []);

  // 酷狗云端听歌同步：听歌统计（云端听歌历史）与听歌时长（CSCC 播放上报 / 等级时长）
  useCloudListenSync(player.currentSong, player.isPlaying, settings.cloudListenSync !== false);

  // ----- 桌面歌词 / 迷你播放器 / 托盘 / 全局媒体键 -----
  const runPlayerCommand = useCallback((cmd: string) => {
    const p = playerRef.current;
    if (cmd === 'toggle-play') p.togglePlay();
    else if (cmd === 'play') p.play();
    else if (cmd === 'pause') p.pause();
    else if (cmd === 'next') p.next();
    else if (cmd === 'prev') p.prev();
    else if (cmd === 'seek-forward') p.seek((p.currentTime || 0) + 10);
    else if (cmd === 'seek-backward') p.seek(Math.max(0, (p.currentTime || 0) - 10));
    else if (cmd === 'open-settings') setShowSettings(true);
    else if (cmd.startsWith('seek:')) {
      const t = Number(cmd.slice(5));
      if (Number.isFinite(t)) p.seek(Math.max(0, t));
    }
  }, []);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    api
      .getDesktopLyricsState?.()
      .then((res) => setDesktopLyricsOpen(Boolean(res && res.open)))
      .catch(() => undefined);
    const offClosed = api.onDesktopLyricsClosed?.(() => setDesktopLyricsOpen(false));
    const offCmd = api.onLyricsCommand?.((cmd) => runPlayerCommand(cmd));
    const offTray = api.onTrayCommand?.((cmd) => runPlayerCommand(cmd));
    const offMedia = api.onMediaKey?.((cmd) => runPlayerCommand(cmd));
    // 任务栏歌词窗口
    api
      .getTaskbarLyricsState?.()
      .then((res) => setTaskbarOpen(Boolean(res && res.open)))
      .catch(() => undefined);
    const offBarClosed = api.onTaskbarLyricsClosed?.(() => setTaskbarOpen(false));
    const offBarCmd = api.onTaskbarCommand?.((cmd) => runPlayerCommand(cmd));
    return () => {
      offClosed?.();
      offCmd?.();
      offTray?.();
      offMedia?.();
      offBarClosed?.();
      offBarCmd?.();
    };
  }, [runPlayerCommand]);

  // 迷你播放器窗口
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    api
      .getMiniPlayerState?.()
      .then((res) => setMiniOpen(Boolean(res && res.open)))
      .catch(() => undefined);
    const offClosed = api.onMiniPlayerClosed?.(() => setMiniOpen(false));
    const offCmd = api.onMiniCommand?.((cmd) => runPlayerCommand(cmd));
    return () => {
      offClosed?.();
      offCmd?.();
    };
  }, [runPlayerCommand]);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.sendMiniState || !miniOpen) return;
    const push = () => {
      const p = playerRef.current;
      const song = p.currentSong;
      const payload: MiniPlayerState = {
        title: song?.title || '',
        artist: song?.artist || '',
        coverUrl: song?.coverUrl,
        coverUrls: song?.coverUrls,
        songId: song?.id,
        current: p.currentTime || 0,
        duration: p.duration || 0,
        playing: Boolean(p.isPlaying),
      };
      api.sendMiniState(payload);
    };
    push();
    const id = window.setInterval(push, 500);
    return () => window.clearInterval(id);
  }, [miniOpen]);

  // 托盘菜单的播放状态 + Windows 系统媒体控件（SMTC）的曲目信息 / 状态 / 进度
  const smtcSecond = Math.floor(player.currentTime || 0);
  useEffect(() => {
    const song = player.currentSong;
    window.electronAPI?.setPlaybackState?.({
      playing: player.isPlaying,
      hasSong: Boolean(song),
      title: song?.title || '',
      artist: song?.artist || '',
      album: song?.album || '',
      cover: song?.coverUrl || '',
      duration: player.duration || song?.duration || 0,
      currentTime: player.currentTime || 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    player.isPlaying,
    player.currentSong?.id,
    player.currentSong?.title,
    player.currentSong?.artist,
    player.currentSong?.album,
    player.currentSong?.coverUrl,
    player.duration,
    smtcSecond,
  ]);

  // 桌面集成设置
  useEffect(() => {
    window.electronAPI?.setMinimizeToTray?.(settings.minimizeToTray);
  }, [settings.minimizeToTray]);

  useEffect(() => {
    window.electronAPI?.setGlobalMediaKeys?.(settings.globalMediaKeys);
  }, [settings.globalMediaKeys]);

  useEffect(() => {
    window.electronAPI?.setAlwaysOnTop?.(settings.alwaysOnTop);
  }, [settings.alwaysOnTop]);

  // 记住窗口位置和大小（主进程持久化窗口 bounds；关闭后不再保存与恢复）
  useEffect(() => {
    window.electronAPI?.setRememberWindowBounds?.(settings.rememberWindowBounds !== false);
  }, [settings.rememberWindowBounds]);

  const lyricStateKeyRef = useRef('');
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.sendLyricsState) return;
    const t = player.currentTime + descOffset;
    let idx = -1;
    if (lyricLines.length) {
      for (let i = 0; i < lyricLines.length; i++) {
        if (lyricLines[i].time <= t + 0.25) idx = i;
        else break;
      }
    }
    const curLine = idx >= 0 ? lyricLines[idx] : undefined;
    const nextLine = lyricLines[idx + 1];
    const payload: DesktopLyricsState = {
      title: player.currentSong?.title || '',
      artist: player.currentSong?.artist || '',
      current: curLine?.text || '',
      translation: settings.showTranslation && hasTranslation ? curLine?.translation : undefined,
      next: nextLine?.text,
      nextTranslation: settings.showTranslation && hasTranslation ? nextLine?.translation : undefined,
      playing: player.isPlaying,
      hasLyrics: lyricLines.length > 0,
    };
    const key = JSON.stringify([
      payload.title,
      payload.artist,
      payload.current,
      payload.translation,
      payload.next,
      payload.playing,
      payload.hasLyrics,
    ]);
    if (key === lyricStateKeyRef.current) return;
    lyricStateKeyRef.current = key;
    api.sendLyricsState(payload);
  }, [player.currentSong, player.currentTime, player.isPlaying, lyricLines, hasTranslation, settings.showTranslation, descOffset]);

  // 任务栏歌词窗口：播放状态 + 当前歌词行
  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.sendTaskbarState || !taskbarOpen) return;
    const push = () => {
      const p = playerRef.current;
      const song = p.currentSong;
      const t = (p.currentTime || 0) + descOffset;
      let idx = -1;
      if (lyricLines.length) {
        for (let i = 0; i < lyricLines.length; i++) {
          if (lyricLines[i].time <= t + 0.25) idx = i;
          else break;
        }
      }
      const payload: TaskbarLyricsState = {
        title: song?.title || '',
        artist: song?.artist || '',
        coverUrl: song?.coverUrl,
        coverUrls: song?.coverUrls,
        songId: song?.id,
        current: p.currentTime || 0,
        duration: p.duration || 0,
        playing: Boolean(p.isPlaying),
        lyric: idx >= 0 ? lyricLines[idx].text : '',
        nextLyric: lyricLines[idx + 1]?.text,
        hasLyrics: lyricLines.length > 0,
      };
      api.sendTaskbarState(payload);
    };
    push();
    const id = window.setInterval(push, 450);
    return () => window.clearInterval(id);
  }, [taskbarOpen, lyricLines, descOffset]);

  const toggleTaskbarLyrics = useCallback(async () => {
    try {
      const open = await window.electronAPI?.toggleTaskbarLyrics?.();
      setTaskbarOpen(Boolean(open));
      showToast(open ? '已开启任务栏歌词（屏幕左下角）' : '已关闭任务栏歌词');
    } catch (e) {
      log.warn('taskbar', 'toggle taskbar lyrics failed', { error: e instanceof Error ? e.message : String(e) });
      showToast('任务栏歌词操作失败');
    }
  }, [showToast]);

  const toggleFullscreen = useCallback(async () => {
    try {
      const next = await window.electronAPI?.toggleFullscreen?.();
      if (typeof next === 'boolean') setFullscreen(next);
    } catch (e) {
      log.warn('window', 'toggle fullscreen failed', { error: e instanceof Error ? e.message : String(e) });
      showToast('全屏切换失败');
    }
  }, [showToast]);

  const toggleDesktopLyrics = useCallback(async () => {
    try {
      const open = await window.electronAPI?.toggleDesktopLyrics?.();
      setDesktopLyricsOpen(Boolean(open));
      showToast(open ? '已开启桌面歌词，可拖动歌词窗口调整位置' : '已关闭桌面歌词');
    } catch (e) {
      log.warn('lyrics', 'toggle desktop lyrics failed', { error: e instanceof Error ? e.message : String(e) });
      showToast('桌面歌词操作失败');
    }
  }, [showToast]);

  const toggleMiniPlayer = useCallback(async () => {
    try {
      const open = await window.electronAPI?.toggleMiniPlayer?.();
      setMiniOpen(Boolean(open));
      showToast(open ? '已开启迷你播放器，可拖动小窗调整位置' : '已关闭迷你播放器');
    } catch (e) {
      log.warn('mini', 'toggle mini player failed', { error: e instanceof Error ? e.message : String(e) });
      showToast('迷你播放器操作失败');
    }
  }, [showToast]);

  // 窗口置顶改由「设置 → 桌面集成 → 主窗口置顶」控制（头像菜单里的开关已移除）

  // ----- 每日签到（听歌领概念版 VIP） -----
  const [checkin, setCheckin] = useState<{ signedToday: boolean; streak: number; vipEnd?: string } | null>(null);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const checkinBusyRef = useRef(false);
  const checkinAutoKeyRef = useRef('');

  const refreshCheckinMeta = useCallback(async () => {
    if (!isLoggedInCookie()) {
      setCheckin(null);
      return;
    }
    try {
      const st = await fetchCheckInState();
      const vipEnd = await fetchConceptVipEnd();
      setCheckin({ signedToday: st.signedToday, streak: st.streak, vipEnd });
    } catch (e) {
      log.debug('checkin', 'status failed', { error: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  const runCheckIn = useCallback(
    async (manual: boolean) => {
      if (checkinBusyRef.current) return;
      if (!isLoggedInCookie()) {
        if (manual) {
          setLoginTab('qr');
          setShowLogin(true);
          showToast('请先登录酷狗概念版账号再签到');
        }
        return;
      }
      checkinBusyRef.current = true;
      setCheckinBusy(true);
      try {
        const res = await performDailyCheckIn(playerRef.current.currentSong?.mixSongId);
        setCheckin({ signedToday: res.signedToday, streak: res.streak, vipEnd: res.vipEnd });
        log.info('checkin', 'result', { ok: res.ok, already: res.already, streak: res.streak, vipEnd: res.vipEnd });
        if (!res.ok) {
          if (manual) showToast(res.needLogin ? '登录已失效，请重新登录后再签到' : res.message);
          return;
        }
        const endTxt = res.vipEnd ? `，VIP 有效期至 ${res.vipEnd.slice(0, 16)}` : '';
        const streakTxt = res.streak > 0 ? `（连续 ${res.streak} 天）` : '';
        if (res.already) {
          if (manual) showToast(`今日已签到${streakTxt}${endTxt}`);
        } else {
          showToast(`每日签到成功：+1 天概念版 VIP${streakTxt}${endTxt}`);
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        log.warn('checkin', 'failed', { error: msg });
        if (manual) showToast(`签到失败：${msg}`);
      } finally {
        checkinBusyRef.current = false;
        setCheckinBusy(false);
      }
    },
    [showToast]
  );

  // 登录后读取签到状态；开启自动签到时，每次启动/切换账号/跨天自动签到一次
  useEffect(() => {
    if (!user?.userid) {
      setCheckin(null);
      return;
    }
    refreshCheckinMeta();
    if (!settings.autoCheckIn) return;
    const key = `${user.userid}:${dayKeyOf(new Date())}`;
    if (checkinAutoKeyRef.current === key) return;
    checkinAutoKeyRef.current = key;
    runCheckIn(false);
  }, [user?.userid, settings.autoCheckIn, refreshCheckinMeta, runCheckIn]);

  // 应用长时间开着跨到第二天时，10 分钟内自动补签
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!user?.userid || !settings.autoCheckIn || !isLoggedInCookie()) return;
      const key = `${user.userid}:${dayKeyOf(new Date())}`;
      if (checkinAutoKeyRef.current === key) return;
      checkinAutoKeyRef.current = key;
      refreshCheckinMeta();
      runCheckIn(false);
    }, 10 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [user?.userid, settings.autoCheckIn, refreshCheckinMeta, runCheckIn]);

  const toggleAutoCheckIn = useCallback(() => {
    const next = !settings.autoCheckIn;
    updateSettings({ ...settings, autoCheckIn: next });
    showToast(next ? '已开启自动签到：启动应用或跨天时自动领取概念版 VIP' : '已关闭自动签到');
  }, [settings, updateSettings, showToast]);

  // ----- 下载当前歌曲（进度与结果同步到下载中心记录） -----
  const downloadMetaRef = useRef<Record<string, { title: string; lastPct: number; dirLabel: string }>>({});
  useEffect(() => {
    const off = window.electronAPI?.onDownloadProgress?.((info) => {
      if (info.error) {
        persistDownloads((prev) =>
          prev.map((r) =>
            r.id === info.id ? { ...r, status: 'error' as const, error: info.error, finishedAt: Date.now() } : r
          )
        );
      } else if (info.done) {
        persistDownloads((prev) =>
          prev.map((r) =>
            r.id === info.id
              ? {
                  ...r,
                  status: 'done' as const,
                  path: info.path || r.path,
                  received: info.received ?? r.received,
                  total: info.total ?? r.total,
                  finishedAt: Date.now(),
                  error: undefined,
                }
              : r
          )
        );
      } else if (typeof info.received === 'number' || typeof info.total === 'number') {
        persistDownloads((prev) =>
          prev.map((r) =>
            r.id === info.id
              ? { ...r, received: info.received ?? r.received, total: info.total ?? r.total }
              : r
          )
        );
      }
      const meta = downloadMetaRef.current[info.id];
      if (!meta) return;
      if (info.error) {
        delete downloadMetaRef.current[info.id];
        showToast(`《${meta.title}》下载失败：${info.error}`);
        return;
      }
      if (info.done) {
        delete downloadMetaRef.current[info.id];
        const name = info.path ? info.path.split(/[\\/]/).pop() : '';
        showToast(`已下载：${name || meta.title}（保存在 ${meta.dirLabel}）`);
        log.info('download', 'completed', { path: info.path });
        return;
      }
      if (info.total && info.total > 0 && info.received) {
        const pct = Math.min(99, Math.floor((info.received / info.total) * 100));
        if (pct >= meta.lastPct + 10) {
          meta.lastPct = pct;
          showToast(`正在下载《${meta.title}》… ${pct}%`);
        }
      }
    });
    return () => {
      if (off) off();
    };
  }, [showToast, persistDownloads]);

  const handleDownloadSong = useCallback(
    async (song: Song) => {
      const api = window.electronAPI;
      if (!api?.downloadSong) {
        showToast('当前环境不支持下载');
        return;
      }
      if (song.localFile) {
        showToast('本地音乐文件无需下载');
        return;
      }
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const dirLabel = settings.downloadDir || '音乐/Motify';
      const baseRecord: DownloadRecord = {
        id,
        title: song.title,
        artist: song.artist,
        coverUrl: song.coverUrl,
        quality: QUALITY_LABELS[settings.quality],
        status: 'downloading',
        received: 0,
        total: 0,
        dirLabel,
        startedAt: Date.now(),
        song,
      };
      persistDownloads((prev) => [baseRecord, ...prev]);
      try {
        showToast(`正在获取《${song.title}》的下载地址…`);
        const resolved = await fetchSongUrl(song, settings.quality);
        downloadMetaRef.current[id] = {
          title: song.title,
          lastPct: -10,
          dirLabel,
        };
        persistDownloads((prev) =>
          prev.map((r) =>
            r.id === id ? { ...r, quality: QUALITY_LABELS[resolved.quality] || resolved.quality } : r
          )
        );
        showToast(`开始下载《${song.title}》（${QUALITY_LABELS[resolved.quality] || resolved.quality}）`);
        log.info('download', 'requested', { song: song.title, quality: resolved.quality });
        const result = await api.downloadSong({
          id,
          url: resolved.url,
          fileName: `${song.artist} - ${song.title}`,
          dir: settings.downloadDir || undefined,
        });
        if (!result?.ok) {
          delete downloadMetaRef.current[id];
          persistDownloads((prev) =>
            prev.map((r) =>
              r.id === id ? { ...r, status: 'error' as const, error: result?.error || '未知错误', finishedAt: Date.now() } : r
            )
          );
          showToast(`《${song.title}》下载失败：${result?.error || '未知错误'}`);
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        log.warn('download', 'resolve failed', { error: msg });
        delete downloadMetaRef.current[id];
        persistDownloads((prev) =>
          prev.some((r) => r.id === id)
            ? prev.map((r) => (r.id === id ? { ...r, status: 'error' as const, error: msg, finishedAt: Date.now() } : r))
            : [{ ...baseRecord, status: 'error' as const, error: msg, finishedAt: Date.now() }, ...prev]
        );
        showToast(`下载失败：${msg}`);
      }
    },
    [settings.quality, settings.downloadDir, showToast, persistDownloads]
  );
  handleDownloadSongRef.current = handleDownloadSong;

  // ---------- favorites / playback handlers ----------
  const persistLocalFavorites = useCallback((updater: (prev: Song[]) => Song[]) => {
    setLocalFavorites((prev) => {
      const next = updater(prev);
      if (next !== prev) persistFavorites(next);
      return next;
    });
  }, []);

  const toggleFavorite = useCallback(
    async (song: Song): Promise<boolean> => {
      const isLiked = favoritesSet.has(song.id);
      const inLocal = localFavorites.some((s) => s.id === song.id);
      const inServer = likedSongs.some((s) => s.id === song.id);
      const serverReady = Boolean(likedPlaylist && isLoggedInCookie());

      if (isLiked) {
        // 取消喜爱：从本机缓存和账号「我喜欢」歌单中一并移除
        if (inLocal) persistLocalFavorites((prev) => prev.filter((s) => s.id !== song.id));
        if (inServer) setLikedSongs((prev) => prev.filter((s) => s.id !== song.id));
        if (inServer && serverReady && likedPlaylist) {
          try {
            await removeLikedSong(song, likedPlaylist);
            showToast('已从「我喜欢」移除');
            loadUserPlaylists();
            return true;
          } catch (e) {
            setLikedSongs((prev) => (prev.some((s) => s.id === song.id) ? prev : [song, ...prev]));
            if (e instanceof NeedLoginError) {
              setUser(null);
              setLoginTab('qr');
              setShowLogin(true);
            }
            showToast(e instanceof Error ? e.message : '从「我喜欢」移除失败');
            return false;
          }
        }
        showToast('已从「我喜欢」移除');
        return true;
      }

      // 添加喜爱：已登录则直接写入账号「我喜欢」歌单，否则先收藏到本机
      if (serverReady && likedPlaylist) {
        try {
          await addSongToPlaylist(song, likedPlaylist);
          setLikedSongs((prev) => (prev.some((s) => s.id === song.id) ? prev : [song, ...prev]));
          showToast('已添加到「我喜欢」');
          loadUserPlaylists();
          return true;
        } catch (e) {
          if (e instanceof NeedLoginError) {
            persistLocalFavorites((prev) => (prev.some((s) => s.id === song.id) ? prev : [song, ...prev]));
            setUser(null);
            setLoginTab('qr');
            setShowLogin(true);
            showToast('登录已失效，已先收藏到本机');
            return true;
          }
          showToast(e instanceof Error ? e.message : '添加到「我喜欢」失败');
          return false;
        }
      }

      persistLocalFavorites((prev) => (prev.some((s) => s.id === song.id) ? prev : [song, ...prev]));
      showToast(likedPlaylist ? '已添加到「我喜欢」' : '已添加到「我喜欢」，登录后可同步到酷狗账号');
      return true;
    },
    [
      favoritesSet,
      localFavorites,
      likedSongs,
      likedPlaylist,
      persistLocalFavorites,
      showToast,
      loadUserPlaylists,
    ]
  );

  const handlePlayFromList = useCallback(
    (song: Song, list: Song[]) => {
      player.playSong(song, list);
    },
    [player]
  );

  const playAllSongs = useCallback(
    (songs: Song[], shuffle = false) => {
      if (!songs.length) {
        showToast('还没有可播放的歌曲');
        return;
      }
      player.playQueue(songs, 0, shuffle);
    },
    [player, showToast]
  );

  // ---------- collection view data ----------
  const [colSongs, setColSongs] = useState<Song[]>([]);
  const [colLoading, setColLoading] = useState(false);
  const [colLoadingMore, setColLoadingMore] = useState(false);
  const [colHasMore, setColHasMore] = useState(false);
  const [colError, setColError] = useState('');
  const [colPage, setColPage] = useState(1);
  const colSeqRef = useRef(0);
  // 歌单排序：默认 = 加入歌单时间（接口原始顺序，降序即原序），名称 / 艺人 + 升序 / 降序
  const [colSortField, setColSortField] = useState<ColSortField>('default');
  const [colSortDir, setColSortDir] = useState<ColSortDir>('desc');

  const sortedColSongs = useMemo<Song[]>(() => {
    if (colSortField === 'default') {
      return colSortDir === 'desc' ? colSongs : [...colSongs].reverse();
    }
    const collator = new Intl.Collator(['zh-Hans-CN', 'zh', 'en'], { numeric: true, sensitivity: 'base' });
    const sorted = [...colSongs].sort((a, b) => {
      const av = (colSortField === 'name' ? a.title : a.artist) || '';
      const bv = (colSortField === 'name' ? b.title : b.artist) || '';
      return collator.compare(av, bv);
    });
    return colSortDir === 'asc' ? sorted : sorted.reverse();
  }, [colSongs, colSortField, colSortDir]);

  // ---------- 云盘上传（云盘歌曲 ⋯ 菜单 → 上传歌曲） ----------
  const [cloudUploadTasks, setCloudUploadTasks] = useState<CloudUploadTask[]>([]);
  const [cloudUploadOpen, setCloudUploadOpen] = useState(false);
  const cloudUploadTasksRef = useRef<CloudUploadTask[]>([]);
  cloudUploadTasksRef.current = cloudUploadTasks;
  const cloudUploadQueueRef = useRef<CloudUploadTask[]>([]);
  const cloudUploadRunningRef = useRef(false);
  const cloudUploadSeqRef = useRef(0);

  const patchCloudUploadTask = useCallback((id: string, patch: Partial<CloudUploadTask>) => {
    setCloudUploadTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }, []);

  // 上传成功后同步刷新资料库云盘卡片与当前打开的云盘歌曲列表
  const reloadCloudAfterUpload = useCallback(async () => {
    if (!isLoggedInCookie()) return;
    try {
      const res = await fetchCloudSongs(1, 100);
      setCloudSongs(res.songs);
      setCloudMeta({ usedSize: res.usedSize, maxSize: res.maxSize });
      if (locRef.current.collection?.kind === 'cloud') {
        setColSongs(res.songs);
        setColError('');
        setColPage(1);
        setColLoading(false);
        setColLoadingMore(false);
        setColHasMore(
          res.songs.length >= PAGE_SIZE && res.songs.length < Math.max(res.total || res.songs.length, res.songs.length + 1)
        );
      }
    } catch (e) {
      log.warn('cloud', 'reload after upload failed', { error: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  const runCloudUploadQueue = useCallback(async () => {
    if (cloudUploadRunningRef.current) return;
    cloudUploadRunningRef.current = true;
    let uploaded = 0;
    let failed = 0;
    let needLoginHit = false;
    try {
      while (cloudUploadQueueRef.current.length) {
        const task = cloudUploadQueueRef.current.shift()!;
        if (!isLoggedInCookie()) {
          needLoginHit = true;
          failed++;
          patchCloudUploadTask(task.id, { status: 'error', error: '请先登录酷狗账号后再上传' });
          continue;
        }
        patchCloudUploadTask(task.id, {
          status: 'reading',
          progress: 0,
          stageText: '正在读取文件…',
          error: undefined,
        });
        try {
          const res = await uploadCloudFileToApi(task.id, task.path);
          if (res.ok) {
            uploaded++;
            patchCloudUploadTask(task.id, {
              status: 'done',
              progress: 100,
              stageText: res.matched ? '已匹配曲库并保存到云盘' : '已上传到云盘',
            });
          } else {
            failed++;
            if (res.needLogin) needLoginHit = true;
            patchCloudUploadTask(task.id, {
              status: 'error',
              stageText: undefined,
              error: res.error || (res.needLogin ? '请先登录酷狗账号后再上传' : '上传失败，请稍后重试'),
            });
          }
        } catch (e) {
          failed++;
          patchCloudUploadTask(task.id, {
            status: 'error',
            stageText: undefined,
            error: e instanceof Error ? e.message : '上传失败，请稍后重试',
          });
        }
      }
    } finally {
      cloudUploadRunningRef.current = false;
    }
    if (uploaded > 0) {
      await reloadCloudAfterUpload();
      showToast(failed > 0 ? `已上传 ${uploaded} 首到云盘，${failed} 首失败` : `已上传 ${uploaded} 首到云盘`);
    } else if (failed > 0) {
      showToast(needLoginHit ? '登录已失效，请重新登录后再上传' : `上传失败：${failed} 首未能上传`);
    }
    if (needLoginHit) {
      clearCookie();
      setUser(null);
      setLoginTab('qr');
      setShowLogin(true);
    }
  }, [patchCloudUploadTask, reloadCloudAfterUpload, showToast]);

  const enqueueCloudUploadFiles = useCallback(
    (files: CloudUploadPickFile[]) => {
      const valid = files.filter((f) => f && f.path);
      if (!valid.length) return;
      const stamp = Date.now().toString(36);
      const tasks: CloudUploadTask[] = valid.map((f, i) => ({
        id: `cu-${stamp}-${cloudUploadSeqRef.current++}-${i}`,
        path: f.path,
        name: f.name,
        size: f.size,
        status: 'waiting',
        stageText: '等待上传',
      }));
      setCloudUploadTasks((prev) => [...prev, ...tasks]);
      cloudUploadQueueRef.current.push(...tasks);
      setCloudUploadOpen(true);
      void runCloudUploadQueue();
    },
    [runCloudUploadQueue]
  );

  const pickAndUploadCloudSongs = useCallback(async () => {
    if (!isLoggedInCookie()) {
      showToast('请先登录酷狗账号后再上传到云盘');
      setLoginTab('qr');
      setShowLogin(true);
      return;
    }
    const picked = await pickCloudUploadFiles();
    if (picked.error) {
      showToast(picked.error);
      return;
    }
    if (!picked.ok || !picked.files.length) return;
    enqueueCloudUploadFiles(picked.files);
  }, [enqueueCloudUploadFiles, showToast]);

  const retryCloudUploadTask = useCallback(
    (id: string) => {
      const task = cloudUploadTasksRef.current.find((t) => t.id === id);
      if (!task) return;
      const next: CloudUploadTask = {
        ...task,
        status: 'waiting',
        progress: 0,
        stageText: '等待上传',
        error: undefined,
      };
      patchCloudUploadTask(id, next);
      cloudUploadQueueRef.current.push(next);
      void runCloudUploadQueue();
    },
    [patchCloudUploadTask, runCloudUploadQueue]
  );

  const removeCloudUploadTask = useCallback((id: string) => {
    cloudUploadQueueRef.current = cloudUploadQueueRef.current.filter((t) => t.id !== id);
    setCloudUploadTasks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearFinishedCloudUploadTasks = useCallback(() => {
    setCloudUploadTasks((prev) => prev.filter((t) => t.status !== 'done' && t.status !== 'error'));
  }, []);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onCloudUploadProgress) return;
    const off = api.onCloudUploadProgress((info) => {
      if (!info || !info.id) return;
      setCloudUploadTasks((prev) =>
        prev.map((t) => {
          if (t.id !== info.id || t.status === 'done' || t.status === 'error') return t;
          const pct =
            typeof info.percent === 'number' ? Math.max(0, Math.min(100, Math.round(info.percent))) : undefined;
          if (info.stage === 'reading') {
            return { ...t, status: 'reading', stageText: '正在读取文件…' };
          }
          if (info.stage === 'matching') {
            return { ...t, status: 'matching', progress: pct ?? t.progress, stageText: '正在匹配曲库…' };
          }
          if (info.stage === 'uploading') {
            return {
              ...t,
              status: 'uploading',
              progress: pct ?? t.progress,
              stageText: pct !== undefined ? `上传中 ${pct}%` : '上传中…',
            };
          }
          if (info.stage === 'completing' || info.stage === 'adding') {
            return { ...t, status: 'finishing', progress: pct ?? t.progress, stageText: '正在保存到云盘…' };
          }
          if (info.stage === 'done') return { ...t, progress: 100 };
          return t;
        })
      );
    });
    return () => {
      try {
        off?.();
      } catch (e) {
        /* ignore */
      }
    };
  }, []);

  // 当前打开的歌单：是否可收藏（歌单 / 排行榜 / 专辑）、是否已收藏
  const collectionCanSave = Boolean(
    collection && (collection.kind === 'playlist' || collection.kind === 'rank' || collection.kind === 'album')
  );
  const collectionSaved = useMemo(() => {
    if (!collection) return false;
    // 云端已收藏（在酷狗 App / 其它设备收藏过）也算已收藏，避免重复提交
    if (userPlaylists.some((p) => p.createGid === collection.id)) return true;
    return savedPlaylists.some((sp) => sp.id === collection.id);
  }, [collection, savedPlaylists, userPlaylists]);
  const saveCollection = useCallback(async () => {
    if (!collection || !collectionCanSave) return;
    if (collectionSaved) {
      showToast('已在资料库中');
      return;
    }
    const sp: SavedPlaylist = {
      id: collection.id,
      title: collection.title,
      coverUrl: collection.coverUrl,
      creator: collection.creator,
      description: collection.description,
      count: collection.total,
      kind: collection.kind as SavedPlaylist['kind'],
      listid: collection.listid,
      rankid: collection.rankid,
      rankCid: collection.rankCid,
      albumId: collection.albumId,
      artistId: collection.artistId,
      savedAt: Date.now(),
    };
    // 先落到本机资料库，保证侧边栏立刻出现；云端同步结果再补上 cloudListid
    persistSavedPlaylists([sp, ...savedPlaylists]);
    if (!isLoggedInCookie()) {
      showToast(
        collection.kind === 'album'
          ? `已收藏「${collection.title}」到资料库`
          : '已收藏到资料库（登录酷狗账号后才会同步到云端）'
      );
      return;
    }
    // 排行榜 / 专辑云端不提供收藏接口，仅保存在本机资料库
    if (collection.kind !== 'playlist') {
      showToast(
        `已收藏「${collection.title}」到资料库（${collection.kind === 'album' ? '专辑' : '排行榜'}仅保存在本机）`
      );
      return;
    }
    try {
      showToast('正在同步到酷狗云端…');
      const result = await collectCloudPlaylist({
        id: collection.id,
        title: collection.title,
        listid: collection.listid,
      });
      // 补记云端 listid，取消收藏时据此同步删云端
      persistSavedPlaylists([{ ...sp, cloudListid: result.listid }, ...savedPlaylists]);
      loadUserPlaylists();
      showToast(`已收藏「${collection.title}」并同步到酷狗云端`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '云端收藏失败';
      log.error('collection', 'cloud collect failed', { id: collection.id, error: msg });
      if (e instanceof NeedLoginError) {
        setLoginTab('qr');
        setShowLogin(true);
      }
      showToast(`已存到资料库；酷狗云端同步失败：${msg}`);
    }
  }, [collection, collectionCanSave, collectionSaved, savedPlaylists, persistSavedPlaylists, loadUserPlaylists, showToast]);

  // 艺人页的关注按钮：歌手 id 取 collection.artistId，老数据可从 artist-<id> 的 id 里解析
  const collectionArtistId = useMemo<number | string | undefined>(() => {
    if (!collection) return undefined;
    if (collection.artistId !== undefined && collection.artistId !== null && collection.artistId !== '') {
      return collection.artistId;
    }
    if (collection.kind === 'artist' && collection.id.startsWith('artist-')) {
      const raw = collection.id.slice('artist-'.length);
      if (/^\d+$/.test(raw)) return raw;
    }
    return undefined;
  }, [collection]);
  const collectionArtistFollowed = useMemo(() => {
    if (!collection || collection.kind !== 'artist' || collectionArtistId === undefined) return false;
    return followedArtists.some((a) => String(a.singerId ?? '') === String(collectionArtistId));
  }, [collection, collectionArtistId, followedArtists]);
  const toggleArtistFollow = useCallback(async () => {
    if (!collection || collection.kind !== 'artist') return;
    const id = collectionArtistId;
    if (id === undefined) {
      showToast('未能识别这位歌手的 ID，暂时无法关注');
      return;
    }
    if (artistFollowBusy) return;
    setArtistFollowBusy(true);
    try {
      if (collectionArtistFollowed) {
        await unfollowArtist(id);
        setFollowedArtists((prev) => prev.filter((a) => String(a.singerId ?? '') !== String(id)));
        showToast(`已取消关注「${collection.title}」`);
      } else {
        await followArtist(id);
        setFollowedArtists((prev) =>
          prev.some((a) => String(a.singerId ?? '') === String(id))
            ? prev
            : [{ id: `singer-${id}`, name: collection.title, avatar: collection.coverUrl, singerId: id }, ...prev]
        );
        showToast(`已关注「${collection.title}」`);
      }
    } catch (e) {
      if (e instanceof NeedLoginError) {
        showToast(e.message);
        setLoginTab('qr');
        setShowLogin(true);
      } else {
        showToast(e instanceof Error ? e.message : '操作失败，请稍后重试');
      }
    } finally {
      setArtistFollowBusy(false);
    }
  }, [collection, collectionArtistId, collectionArtistFollowed, artistFollowBusy, showToast]);

  const fetchCollectionPage = useCallback(async (c: CollectionRef, page: number) => {
    if (c.kind === 'recent') {
      return { songs: recentAllRef.current, total: recentAllRef.current.length };
    }
    if (c.kind === 'cloud') {
      const res = await fetchCloudSongs(page, 100);
      return { songs: res.songs, total: res.total };
    }
    if (c.kind === 'style') {
      return fetchStyleBoxSongs(c.id);
    }
    if (c.kind === 'rank') {
      return fetchRankSongs({ rankid: c.rankid ?? c.id, rankCid: c.rankCid }, page, PAGE_SIZE);
    }
    if (c.kind === 'artist') {
      if (c.artistId !== undefined && c.artistId !== null && c.artistId !== '') {
        return fetchArtistSongs(c.artistId, page, PAGE_SIZE);
      }
      return searchSongs(c.title, page, PAGE_SIZE);
    }
    if (c.kind === 'album') {
      if (c.albumId !== undefined && c.albumId !== null && c.albumId !== '') {
        return fetchAlbumSongs(c.albumId, page, PAGE_SIZE);
      }
      return searchSongs(`${c.title} ${c.creator || ''}`.trim(), page, PAGE_SIZE);
    }
    return fetchPlaylistTracks({ id: c.id, listid: c.listid, kind: c.kind }, page, PAGE_SIZE);
  }, []);

  // 本次运行内已打开过的集合页缓存：再次打开同一歌单直接复用，不再清空重拉（无骨架屏 / 无闪动）
  const colCacheRef = useRef<Map<string, { songs: Song[]; hasMore: boolean; page: number }>>(new Map());

  // everyday collection mirrors home data
  useLayoutEffect(() => {
    if (collection?.kind === 'everyday') {
      setColSongs(everyday);
      setColLoading(false);
      setColLoadingMore(false);
      setColHasMore(false);
      setColError('');
      setColPage(1);
    }
  }, [collection, everyday]);

  // 本机歌单：歌曲直接来自 localStorage 里的歌单数据（实时同步）
  useLayoutEffect(() => {
    if (collection?.kind !== 'local') return;
    const lp = localPlaylists.find((p) => p.id === collection.id);
    setColSongs(lp ? lp.songs : []);
    setColLoading(false);
    setColLoadingMore(false);
    setColHasMore(false);
    setColError('');
    setColPage(1);
  }, [collection, localPlaylists]);

  // playlist / rank detail loading（布局阶段同步切换，避免新页快照里闪出上一页的歌曲 / 骨架屏）
  useLayoutEffect(() => {
    const c = collection;
    if (
      !c ||
      c.kind === 'everyday' ||
      c.kind === 'local' ||
      c.kind === 'albums' ||
      c.kind === 'playlists' ||
      c.kind === 'localmusic' ||
      c.kind === 'downloads'
    ) return;
    const key = collectionCacheKey(c);
    const seq = ++colSeqRef.current;
    setColLoadingMore(false);
    setColError('');
    const cached = colCacheRef.current.get(key);
    if (cached) {
      // 已打开过：直接显示上次加载的内容（含已翻页的部分），不再重新请求
      setColSongs(cached.songs);
      setColHasMore(cached.hasMore);
      setColPage(cached.page);
      setColLoading(false);
      return;
    }
    setColSongs([]);
    setColLoading(true);
    setColPage(1);
    setColHasMore(false);
    fetchCollectionPage(c, 1)
      .then(({ songs, total }) => {
        if (colSeqRef.current !== seq) return;
        setColSongs(songs);
        // 最近播放 / 曲风盲盒为一次性数据，不分页
        const paged = c.kind !== 'recent' && c.kind !== 'style';
        const hasMore = paged && songs.length >= PAGE_SIZE && songs.length < Math.max(total, songs.length + 1);
        setColHasMore(hasMore);
        setColLoading(false);
        colCacheRef.current.set(key, { songs, hasMore, page: 1 });
        if (colCacheRef.current.size > 40) {
          const oldest = colCacheRef.current.keys().next().value;
          if (oldest) colCacheRef.current.delete(oldest);
        }
      })
      .catch((err) => {
        if (colSeqRef.current !== seq) return;
        setColError(err instanceof Error ? err.message : '加载歌单失败');
        setColLoading(false);
      });
  }, [collection, fetchCollectionPage]);

  const loadMoreCollection = useCallback(async () => {
    const c = collection;
    if (
      !c ||
      colLoading ||
      colLoadingMore ||
      c.kind === 'everyday' ||
      c.kind === 'local' ||
      c.kind === 'recent' ||
      c.kind === 'style' ||
      c.kind === 'localmusic' ||
      c.kind === 'downloads'
    ) return;
    if (!colLoadingMore && !colHasMore && !colError) return;
    const nextPage = colPage + 1;
    const seq = colSeqRef.current;
    const key = collectionCacheKey(c);
    setColLoadingMore(true);
    setColError('');
    try {
      const { songs, total } = await fetchCollectionPage(c, nextPage);
      if (colSeqRef.current !== seq) return;
      setColSongs((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        const merged = [...prev, ...songs.filter((s) => !seen.has(s.id))];
        const hasMore = songs.length >= PAGE_SIZE && merged.length < Math.max(total, merged.length + 1);
        setColHasMore(hasMore);
        colCacheRef.current.set(key, { songs: merged, hasMore, page: nextPage });
        return merged;
      });
      setColPage(nextPage);
    } catch (err) {
      if (colSeqRef.current !== seq) return;
      setColError(err instanceof Error ? err.message : '加载更多失败');
    } finally {
      setColLoadingMore(false);
    }
  }, [collection, colLoading, colLoadingMore, colHasMore, colError, colPage, fetchCollectionPage]);

  // ---------- 艺人专辑页（艺人页菜单「查看专辑」） ----------
  const [artistAlbums, setArtistAlbums] = useState<ArtistAlbum[]>([]);
  const [albumsLoading, setAlbumsLoading] = useState(false);
  const [albumsLoadingMore, setAlbumsLoadingMore] = useState(false);
  const [albumsHasMore, setAlbumsHasMore] = useState(false);
  const [albumsError, setAlbumsError] = useState('');
  const [albumsReloadTick, setAlbumsReloadTick] = useState(0);
  const albumsPageRef = useRef(1);
  const albumsSeqRef = useRef(0);

  useEffect(() => {
    if (!collection || collection.kind !== 'albums') return;
    const artistId = collection.artistId;
    const seq = ++albumsSeqRef.current;
    setArtistAlbums([]);
    setAlbumsLoadingMore(false);
    setAlbumsError('');
    setAlbumsHasMore(false);
    albumsPageRef.current = 1;
    if (artistId === undefined || artistId === null || artistId === '') {
      setAlbumsLoading(false);
      setAlbumsError('未能识别这位歌手的 ID，暂时无法查看专辑');
      return;
    }
    setAlbumsLoading(true);
    fetchArtistAlbums(artistId, 1, ALBUMS_PAGE_SIZE)
      .then(({ albums, total }) => {
        if (albumsSeqRef.current !== seq) return;
        setArtistAlbums(albums);
        setAlbumsHasMore(albums.length >= ALBUMS_PAGE_SIZE && albums.length < Math.max(total, albums.length + 1));
        setAlbumsLoading(false);
      })
      .catch((err) => {
        if (albumsSeqRef.current !== seq) return;
        setAlbumsError(err instanceof Error ? err.message : '加载专辑失败');
        setAlbumsLoading(false);
      });
  }, [collection, albumsReloadTick]);

  const loadMoreArtistAlbums = useCallback(async () => {
    if (!collection || collection.kind !== 'albums' || albumsLoading || albumsLoadingMore || !albumsHasMore) return;
    const artistId = collection.artistId;
    if (artistId === undefined || artistId === null || artistId === '') return;
    const seq = albumsSeqRef.current;
    const nextPage = albumsPageRef.current + 1;
    setAlbumsLoadingMore(true);
    try {
      const { albums, total } = await fetchArtistAlbums(artistId, nextPage, ALBUMS_PAGE_SIZE);
      if (albumsSeqRef.current !== seq) return;
      albumsPageRef.current = nextPage;
      setArtistAlbums((prev) => {
        const seen = new Set(prev.map((a) => a.id));
        const merged = [...prev, ...albums.filter((a) => !seen.has(a.id))];
        setAlbumsHasMore(albums.length >= ALBUMS_PAGE_SIZE && merged.length < Math.max(total, merged.length + 1));
        return merged;
      });
    } catch (err) {
      if (albumsSeqRef.current === seq) showToast(err instanceof Error ? err.message : '加载更多专辑失败');
    } finally {
      if (albumsSeqRef.current === seq) setAlbumsLoadingMore(false);
    }
  }, [collection, albumsLoading, albumsLoadingMore, albumsHasMore, showToast]);

  // ---------- 推荐歌单「查看全部」页 ----------
  const [allPlaylists, setAllPlaylists] = useState<Playlist[]>([]);
  const [allPlaylistsLoading, setAllPlaylistsLoading] = useState(false);
  const [allPlaylistsLoadingMore, setAllPlaylistsLoadingMore] = useState(false);
  const [allPlaylistsHasMore, setAllPlaylistsHasMore] = useState(false);
  const [allPlaylistsError, setAllPlaylistsError] = useState('');
  const [allPlaylistsReloadTick, setAllPlaylistsReloadTick] = useState(0);
  const allPlaylistsPageRef = useRef(1);
  const allPlaylistsSeqRef = useRef(0);

  useEffect(() => {
    if (!collection || collection.kind !== 'playlists') return;
    const seq = ++allPlaylistsSeqRef.current;
    setAllPlaylists([]);
    setAllPlaylistsLoading(true);
    setAllPlaylistsLoadingMore(false);
    setAllPlaylistsError('');
    setAllPlaylistsHasMore(false);
    allPlaylistsPageRef.current = 1;
    fetchTopPlaylists(1, PAGE_SIZE)
      .then((list) => {
        if (allPlaylistsSeqRef.current !== seq) return;
        setAllPlaylists(list);
        setAllPlaylistsHasMore(list.length > 0);
        setAllPlaylistsLoading(false);
      })
      .catch((err) => {
        if (allPlaylistsSeqRef.current !== seq) return;
        setAllPlaylistsError(err instanceof Error ? err.message : '加载推荐歌单失败');
        setAllPlaylistsLoading(false);
      });
  }, [collection, allPlaylistsReloadTick]);

  const loadMoreAllPlaylists = useCallback(async () => {
    if (!collection || collection.kind !== 'playlists' || allPlaylistsLoading || allPlaylistsLoadingMore || !allPlaylistsHasMore) return;
    const seq = allPlaylistsSeqRef.current;
    const nextPage = allPlaylistsPageRef.current + 1;
    setAllPlaylistsLoadingMore(true);
    try {
      const list = await fetchTopPlaylists(nextPage, PAGE_SIZE);
      if (allPlaylistsSeqRef.current !== seq) return;
      allPlaylistsPageRef.current = nextPage;
      if (list.length) {
        setAllPlaylists((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...list.filter((p) => !seen.has(p.id))];
        });
      }
      setAllPlaylistsHasMore(list.length > 0);
    } catch (err) {
      if (allPlaylistsSeqRef.current === seq) showToast(err instanceof Error ? err.message : '加载更多歌单失败');
    } finally {
      if (allPlaylistsSeqRef.current === seq) setAllPlaylistsLoadingMore(false);
    }
  }, [collection, allPlaylistsLoading, allPlaylistsLoadingMore, allPlaylistsHasMore, showToast]);

  // ---------- search ----------
  const [searchQuery, setSearchQuery] = useState('');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchTab, setSearchTab] = useState<SearchTab>('song');
  const [searchResults, setSearchResults] = useState<Song[]>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchPage, setSearchPage] = useState(1);
  const [searchArtistResults, setSearchArtistResults] = useState<SearchArtist[]>([]);
  const [searchArtistsTotal, setSearchArtistsTotal] = useState(0);
  const [searchArtistsLoading, setSearchArtistsLoading] = useState(false);
  const [searchArtistsLoadingMore, setSearchArtistsLoadingMore] = useState(false);
  const [searchArtistsHasMore, setSearchArtistsHasMore] = useState(false);
  const [searchArtistsError, setSearchArtistsError] = useState('');
  const searchArtistsPageRef = useRef(1);
  const [searchAlbumResults, setSearchAlbumResults] = useState<SearchAlbum[]>([]);
  const [searchAlbumsTotal, setSearchAlbumsTotal] = useState(0);
  const [searchAlbumsLoading, setSearchAlbumsLoading] = useState(false);
  const [searchAlbumsLoadingMore, setSearchAlbumsLoadingMore] = useState(false);
  const [searchAlbumsHasMore, setSearchAlbumsHasMore] = useState(false);
  const [searchAlbumsError, setSearchAlbumsError] = useState('');
  const searchAlbumsPageRef = useRef(1);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => getSearchHistory());
  const searchSeqRef = useRef(0);

  /** 清空搜索状态：回到搜索首页（最近搜索 / 热门搜索），不再展示上一次关键词的结果 */
  const resetSearchState = useCallback(() => {
    searchSeqRef.current++;
    setSearchKeyword('');
    setSearchTab('song');
    setSearchResults([]);
    setSearchTotal(0);
    setSearchError('');
    setSearchHasMore(false);
    setSearchLoading(false);
    setSearchLoadingMore(false);
    setSearchArtistResults([]);
    setSearchArtistsTotal(0);
    setSearchArtistsError('');
    setSearchArtistsHasMore(false);
    setSearchArtistsLoading(false);
    setSearchArtistsLoadingMore(false);
    setSearchAlbumResults([]);
    setSearchAlbumsTotal(0);
    setSearchAlbumsError('');
    setSearchAlbumsHasMore(false);
    setSearchAlbumsLoading(false);
    setSearchAlbumsLoadingMore(false);
  }, []);

  /** 输入框内容变化：清空时立即回到搜索首页 */
  const handleSearchQueryChange = useCallback(
    (v: string) => {
      setSearchQuery(v);
      if (!v.trim()) resetSearchState();
    },
    [resetSearchState]
  );

  const runSearch = useCallback(
    async (raw?: string) => {
      const kw = (raw ?? searchQuery).trim();
      // 空关键词或只有标点/空白（例如误输入的「、」）时回到搜索首页，不发起搜索也不写入最近搜索
      if (!kw || !/[\p{L}\p{N}]/u.test(kw)) {
        resetSearchState();
        return;
      }
      setSearchQuery(kw);
      setSearchKeyword(kw);
      setSearchHistory(pushSearchHistory(kw));
      if (locRef.current.page !== 'search' || locRef.current.collection) {
        goto({ page: 'search', collection: null });
      }
      const seq = ++searchSeqRef.current;
      setSearchTab('song');
      // 歌曲 / 艺人 / 专辑三路并发，各自完成后直接落到对应标签
      setSearchLoading(true);
      setSearchError('');
      setSearchResults([]);
      setSearchPage(1);
      setSearchHasMore(false);
      setSearchArtistsLoading(true);
      setSearchArtistsError('');
      setSearchArtistResults([]);
      setSearchArtistsTotal(0);
      setSearchArtistsHasMore(false);
      searchArtistsPageRef.current = 1;
      setSearchAlbumsLoading(true);
      setSearchAlbumsError('');
      setSearchAlbumResults([]);
      setSearchAlbumsTotal(0);
      setSearchAlbumsHasMore(false);
      searchAlbumsPageRef.current = 1;

      void (async () => {
        try {
          const { songs, total } = await searchSongs(kw, 1, PAGE_SIZE);
          if (searchSeqRef.current !== seq) return;
          setSearchResults(songs);
          setSearchTotal(total);
          setSearchHasMore(songs.length >= PAGE_SIZE && songs.length < total);
        } catch (err) {
          if (searchSeqRef.current !== seq) return;
          setSearchError(err instanceof Error ? err.message : '搜索失败，请稍后重试');
        } finally {
          if (searchSeqRef.current === seq) setSearchLoading(false);
        }
      })();

      void (async () => {
        try {
          const { artists, total, hasMore } = await searchArtists(kw, 1, ARTISTS_PAGE_SIZE);
          if (searchSeqRef.current !== seq) return;
          setSearchArtistResults(artists);
          setSearchArtistsTotal(total);
          setSearchArtistsHasMore(hasMore);
        } catch (err) {
          if (searchSeqRef.current !== seq) return;
          setSearchArtistsError(err instanceof Error ? err.message : '搜索艺人失败，请稍后重试');
        } finally {
          if (searchSeqRef.current === seq) setSearchArtistsLoading(false);
        }
      })();

      void (async () => {
        try {
          const { albums, total } = await searchAlbums(kw, 1, SEARCH_ALBUMS_PAGE_SIZE);
          if (searchSeqRef.current !== seq) return;
          setSearchAlbumResults(albums);
          setSearchAlbumsTotal(total);
          setSearchAlbumsHasMore(albums.length >= SEARCH_ALBUMS_PAGE_SIZE && albums.length < total);
        } catch (err) {
          if (searchSeqRef.current !== seq) return;
          setSearchAlbumsError(err instanceof Error ? err.message : '搜索专辑失败，请稍后重试');
        } finally {
          if (searchSeqRef.current === seq) setSearchAlbumsLoading(false);
        }
      })();
    },
    [searchQuery, goto, resetSearchState]
  );

  const loadMoreSearch = useCallback(async () => {
    const kw = searchKeyword;
    if (!kw || searchLoading || searchLoadingMore || !searchHasMore) return;
    const nextPage = searchPage + 1;
    const seq = searchSeqRef.current;
    setSearchLoadingMore(true);
    try {
      const { songs, total } = await searchSongs(kw, nextPage, PAGE_SIZE);
      if (searchSeqRef.current !== seq) return;
      setSearchResults((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        const merged = [...prev, ...songs.filter((s) => !seen.has(s.id))];
        setSearchHasMore(songs.length >= PAGE_SIZE && merged.length < total);
        return merged;
      });
      setSearchPage(nextPage);
    } catch (e) {
      showToast('加载更多失败，请稍后重试');
    } finally {
      setSearchLoadingMore(false);
    }
  }, [searchKeyword, searchLoading, searchLoadingMore, searchHasMore, searchPage, showToast]);

  const loadMoreSearchArtists = useCallback(async () => {
    const kw = searchKeyword;
    if (!kw || searchArtistsLoading || searchArtistsLoadingMore || !searchArtistsHasMore) return;
    const nextPage = searchArtistsPageRef.current + 1;
    const seq = searchSeqRef.current;
    setSearchArtistsLoadingMore(true);
    try {
      const { artists, hasMore } = await searchArtists(kw, nextPage, ARTISTS_PAGE_SIZE);
      if (searchSeqRef.current !== seq) return;
      searchArtistsPageRef.current = nextPage;
      setSearchArtistsHasMore(hasMore);
      setSearchArtistResults((prev) => {
        const seen = new Set(prev.map((a) => a.id));
        const merged = [...prev, ...artists.filter((a) => !seen.has(a.id))];
        setSearchArtistsTotal(merged.length);
        return merged;
      });
    } catch (e) {
      if (searchSeqRef.current === seq) showToast('加载更多艺人失败，请稍后重试');
    } finally {
      if (searchSeqRef.current === seq) setSearchArtistsLoadingMore(false);
    }
  }, [searchKeyword, searchArtistsLoading, searchArtistsLoadingMore, searchArtistsHasMore, showToast]);

  const loadMoreSearchAlbums = useCallback(async () => {
    const kw = searchKeyword;
    if (!kw || searchAlbumsLoading || searchAlbumsLoadingMore || !searchAlbumsHasMore) return;
    const nextPage = searchAlbumsPageRef.current + 1;
    const seq = searchSeqRef.current;
    setSearchAlbumsLoadingMore(true);
    try {
      const { albums, total } = await searchAlbums(kw, nextPage, SEARCH_ALBUMS_PAGE_SIZE);
      if (searchSeqRef.current !== seq) return;
      searchAlbumsPageRef.current = nextPage;
      setSearchAlbumResults((prev) => {
        const seen = new Set(prev.map((al) => al.id));
        const merged = [...prev, ...albums.filter((al) => !seen.has(al.id))];
        setSearchAlbumsHasMore(albums.length >= SEARCH_ALBUMS_PAGE_SIZE && merged.length < total);
        return merged;
      });
    } catch (e) {
      if (searchSeqRef.current === seq) showToast('加载更多专辑失败，请稍后重试');
    } finally {
      if (searchSeqRef.current === seq) setSearchAlbumsLoadingMore(false);
    }
  }, [searchKeyword, searchAlbumsLoading, searchAlbumsLoadingMore, searchAlbumsHasMore, showToast]);

  // ---------- login / account handlers ----------
  const handleLoggedIn = useCallback(async () => {
    setShowLogin(false);
    try {
      const profile = await fetchUserDetail();
      setUser(profile);
      showToast(`欢迎回来，${profile.nickname}`);
      await loadUserPlaylists();
      const pending = pendingPlayRef.current;
      if (pending) {
        pendingPlayRef.current = null;
        window.setTimeout(() => player.playSong(pending), 350);
      }
    } catch (e) {
      showToast('登录信息同步失败，请重试');
    }
  }, [loadUserPlaylists, showToast, player]);

  const handleLogout = useCallback(() => {
    clearCookie();
    setUser(null);
    setUserPlaylists([]);
    showToast('已退出登录');
  }, [showToast]);

  // ---------- open helpers ----------
  const openEveryday = useCallback(() => {
    openCollection({
      kind: 'everyday',
      id: 'everyday',
      title: '每日推荐',
      coverUrl: everyday[0]?.coverUrl,
      creator: '为你私人定制',
      description: '根据你的听歌口味每日更新，喜欢的旋律都在这里。',
      total: everyday.length,
    });
  }, [everyday, openCollection]);

  const openLocalPlaylistById = useCallback(
    (lp: { id: string; title: string; songs?: Song[] }) => {
      openCollection({
        kind: 'local',
        id: lp.id,
        title: lp.title,
        coverUrl: lp.songs?.[0]?.coverUrl,
        creator: 'Motify 本机歌单',
        description: '保存在这台电脑上的歌单。在任意歌曲上右键 → 添加到歌单，就能把歌收进来。',
        total: lp.songs?.length || 0,
      });
    },
    [openCollection]
  );

  const openPlaylist = useCallback(
    (pl: SidebarPlaylist) => {
      if (pl.local) {
        const lp = localPlaylists.find((p) => p.id === pl.id);
        openLocalPlaylistById(lp || { id: pl.id, title: pl.title });
        return;
      }
      if (pl.saved) {
        const sp = savedPlaylists.find((p) => p.id === pl.id);
        if (sp) {
          openCollection({
            kind: sp.kind,
            id: sp.id,
            title: sp.title,
            coverUrl: sp.coverUrl,
            creator: sp.creator,
            description: sp.description,
            listid: sp.listid,
            rankid: sp.rankid,
            rankCid: sp.rankCid,
            albumId: sp.albumId,
            artistId: sp.artistId,
            total: sp.count,
          });
          return;
        }
      }
      openCollection(collectionFromPlaylist(pl));
    },
    [openCollection, localPlaylists, savedPlaylists, openLocalPlaylistById]
  );

  // ---------- 音乐画报模式：用歌单歌曲的封面拼成整屏画报 ----------
  const openPoster = useCallback(
    (list: Song[], title: string) => {
      if (!list.length) {
        showToast('这个歌单里还没有歌曲');
        return;
      }
      setShowLyrics(false);
      setShowQueue(false);
      setPoster({ title: title || '音乐画报', songs: list });
    },
    [showToast]
  );

  const openPosterFromBuiltin = useCallback(
    (id: 'favorites' | 'library') => {
      if (id === 'favorites') openPoster(favorites, '我喜欢');
      else openPoster(recentAll, '资料库 · 最近播放');
    },
    [openPoster, favorites, recentAll]
  );

  const openPosterFromSidebarPlaylist = useCallback(
    async (pl: SidebarPlaylist) => {
      const title = pl.title || '音乐画报';
      try {
        let list: Song[] = [];
        if (pl.local) {
          const lp = localPlaylists.find((p) => p.id === pl.id);
          list = lp?.songs || [];
        } else if (pl.saved) {
          const sp = savedPlaylists.find((p) => p.id === pl.id);
          if (sp) {
            const ref: CollectionRef = {
              kind: sp.kind,
              id: sp.id,
              title: sp.title,
              coverUrl: sp.coverUrl,
              creator: sp.creator,
              description: sp.description,
              listid: sp.listid,
              rankid: sp.rankid,
              rankCid: sp.rankCid,
              albumId: sp.albumId,
              artistId: sp.artistId,
              total: sp.count,
            };
            list = (await fetchCollectionPage(ref, 1)).songs;
          }
        } else {
          list = (await fetchCollectionPage(collectionFromPlaylist(pl), 1)).songs;
        }
        if (!list.length) {
          showToast('这个歌单里还没有歌曲');
          return;
        }
        openPoster(list, title);
      } catch (e) {
        showToast(e instanceof Error ? e.message : '打开音乐画报失败');
      }
    },
    [localPlaylists, savedPlaylists, fetchCollectionPage, openPoster, showToast]
  );

  // 全屏歌词页「更多」菜单里的「音乐画报」：用当前播放队列的封面拼成画报
  const openPosterFromLyrics = useCallback(() => {
    const list = player.queue.length ? player.queue : player.currentSong ? [player.currentSong] : [];
    if (!list.length) {
      showToast('还没有可播放的歌曲');
      return;
    }
    openPoster(list, '音乐画报');
  }, [player.queue, player.currentSong, openPoster, showToast]);

  const openStyleBox = useCallback(
    (box: StyleBoxItem) => {
      openCollection({
        kind: 'style',
        id: box.id,
        title: box.title,
        coverUrl: box.coverUrl,
        creator: '曲风盲盒',
        description: box.desc,
        total: box.songs.length,
      });
    },
    [openCollection]
  );

  const openAllPlaylists = useCallback(() => {
    setShowLyrics(false);
    openCollection({
      kind: 'playlists',
      id: 'playlists-all',
      title: '推荐歌单',
      coverUrl: topPlaylists[0]?.coverUrl,
      creator: '酷狗概念版编辑与达人精选',
    });
  }, [openCollection, topPlaylists]);

  const openRecent = useCallback(() => {
    openCollection({
      kind: 'recent',
      id: 'recent',
      title: '最近播放',
      coverUrl: recentAll[0]?.coverUrl,
      creator: '按最近播放时间排序',
      total: recentAll.length,
    });
  }, [openCollection, recentAll]);

  const openCloud = useCallback(() => {
    openCollection({
      kind: 'cloud',
      id: 'cloud',
      title: '云盘歌曲',
      creator: '私人乐库 · 酷狗云盘',
      total: cloudSongs.length,
    });
  }, [openCollection, cloudSongs.length]);

  const openFollowedArtist = useCallback(
    (a: FollowedArtist) => {
      if (!a.singerId) {
        showToast('该关注项不是歌手账号');
        return;
      }
      openCollection({
        kind: 'artist',
        id: `artist-${a.singerId}`,
        artistId: a.singerId,
        title: a.name,
        coverUrl: a.avatar,
        creator: '关注的艺人',
      });
    },
    [openCollection, showToast]
  );

  const openArtistsPage = useCallback(() => {
    navigate('artists');
  }, [navigate]);

  // ---------- 侧边栏歌单管理：新建 / 重命名 / 删除 / 置顶 / 排序 ----------
  /** 新建歌单：已登录时走酷狗云端（同步到账号），未登录或云端失败时兜底保存为本机歌单 */
  const createPlaylist = useCallback(
    async (rawTitle: string) => {
      const title = rawTitle.trim();
      if (!title) return;
      const createLocal = (note?: string) => {
        const lp: LocalPlaylist = {
          id: `lp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
          title,
          songs: [],
          createdAt: Date.now(),
        };
        persistLocalPlaylists([lp, ...localPlaylists]);
        const pinned = libraryPrefs.pinned || [];
        const rest = (libraryPrefs.order || []).filter((id) => id !== lp.id && !pinned.includes(id));
        persistLibraryPrefs({ ...libraryPrefs, order: [...pinned, lp.id, ...rest] });
        showToast(note || `已新建本机歌单「${title}」`);
        openLocalPlaylistById(lp);
      };

      if (!isLoggedInCookie()) {
        createLocal(`已新建本机歌单「${title}」，登录后新建的歌单会同步到酷狗云端`);
        return;
      }

      showToast(`正在创建歌单「${title}」…`);
      try {
        const { list, created } = await createCloudPlaylist(
          title,
          userPlaylists.map((p) => p.id)
        );
        setUserPlaylists(list);
        const pinned = libraryPrefs.pinned || [];
        const rest = (libraryPrefs.order || []).filter((id) => id !== created.id && !pinned.includes(id));
        persistLibraryPrefs({ ...libraryPrefs, order: [...pinned, created.id, ...rest] });
        showToast(`已新建歌单「${title}」，已同步到酷狗云端`);
        openCollection(collectionFromPlaylist(created));
      } catch (e) {
        const msg = e instanceof Error ? e.message : '创建失败';
        // 云端创建失败（网络 / 接口限制）时不阻断用户：兜底保存为本机歌单
        createLocal(`云端创建失败（${msg}），已保存为本机歌单「${title}」`);
      }
    },
    [
      localPlaylists,
      libraryPrefs,
      userPlaylists,
      openCollection,
      persistLocalPlaylists,
      persistLibraryPrefs,
      showToast,
      openLocalPlaylistById,
    ]
  );

  const renameSidebarPlaylist = useCallback(
    async (target: SidebarPlaylist, rawTitle: string) => {
      const title = rawTitle.trim();
      if (!title) return;
      if (target.local) {
        persistLocalPlaylists(localPlaylists.map((lp) => (lp.id === target.id ? { ...lp, title } : lp)));
        if (collection?.kind === 'local' && collection.id === target.id) openCollection({ ...collection, title });
        showToast(`已重命名为「${title}」`);
        return;
      }
      if (target.saved) {
        persistSavedPlaylists(savedPlaylists.map((sp) => (sp.id === target.id ? { ...sp, title } : sp)));
        if (collection && collection.id === target.id) openCollection({ ...collection, title });
        showToast(`已重命名为「${title}」`);
        return;
      }
      // 酷狗账号歌单：优先同步改云端名称，失败时退化为本地显示名
      try {
        await renameCloudPlaylist(target, title);
        const aliases = { ...(libraryPrefs.aliases || {}) };
        delete aliases[target.id];
        persistLibraryPrefs({ ...libraryPrefs, aliases });
        setUserPlaylists((prev) => prev.map((p) => (p.id === target.id ? { ...p, title } : p)));
        if (collection?.kind === 'playlist' && collection.id === target.id) openCollection({ ...collection, title });
        showToast(`已重命名为「${title}」，已同步到酷狗云端`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : '云端改名失败';
        persistLibraryPrefs({ ...libraryPrefs, aliases: { ...(libraryPrefs.aliases || {}), [target.id]: title } });
        if (collection?.kind === 'playlist' && collection.id === target.id) openCollection({ ...collection, title });
        showToast(`云端改名失败（${msg}），仅在 Motify 内显示为「${title}」`);
      }
    },
    [collection, localPlaylists, savedPlaylists, libraryPrefs, openCollection, persistLocalPlaylists, persistSavedPlaylists, persistLibraryPrefs, showToast]
  );

  const deleteSidebarPlaylist = useCallback(
    async (target: SidebarPlaylist) => {
      if (target.protected) return;
      const order = (libraryPrefs.order || []).filter((id) => id !== target.id);
      const pinned = (libraryPrefs.pinned || []).filter((id) => id !== target.id);
      const hidden = (libraryPrefs.hidden || []).filter((id) => id !== target.id);
      const cleanupPrefs = () => {
        const aliases = { ...(libraryPrefs.aliases || {}) };
        delete aliases[target.id];
        persistLibraryPrefs({ ...libraryPrefs, order, pinned, hidden, aliases });
      };
      if (target.local) {
        persistLocalPlaylists(localPlaylists.filter((lp) => lp.id !== target.id));
        cleanupPrefs();
        if (collection?.kind === 'local' && collection.id === target.id) goto({ page: locRef.current.page, collection: null });
        showToast(`已删除歌单「${target.title}」`);
        return;
      }
      if (target.saved) {
        // 若当初已同步到酷狗云端，取消收藏时也要删掉云端那条收藏歌单
        const cloudListid = savedPlaylists.find((sp) => sp.id === target.id)?.cloudListid;
        if (cloudListid !== undefined && isLoggedInCookie()) {
          try {
            await deleteCloudPlaylist({
              id: target.id,
              title: target.title,
              kind: 'user',
              listid: cloudListid,
              listType: 1,
            });
            loadUserPlaylists();
          } catch (e) {
            showToast(`云端取消收藏失败：${e instanceof Error ? e.message : '请稍后重试'}`);
          }
        }
        persistSavedPlaylists(savedPlaylists.filter((sp) => sp.id !== target.id));
        cleanupPrefs();
        if (collection && collection.id === target.id) goto({ page: locRef.current.page, collection: null });
        showToast(`已取消收藏「${target.title}」`);
        return;
      }
      // 酷狗账号歌单：同步删除云端歌单（自建歌单删除 / 收藏歌单取消收藏）
      try {
        showToast(`正在删除歌单「${target.title}」…`);
        await deleteCloudPlaylist(target);
        setUserPlaylists((prev) => prev.filter((p) => p.id !== target.id));
        // 云端收藏歌单被删除时，同时清掉本机资料库里对应的收藏记录
        if (target.createGid && savedPlaylists.some((sp) => sp.id === target.createGid)) {
          persistSavedPlaylists(savedPlaylists.filter((sp) => sp.id !== target.createGid));
        }
        cleanupPrefs();
        if (collection?.kind === 'playlist' && collection.id === target.id) goto({ page: locRef.current.page, collection: null });
        showToast(`已删除歌单「${target.title}」，已同步到酷狗云端`);
        loadUserPlaylists();
      } catch (e) {
        const msg = e instanceof Error ? e.message : '删除歌单失败';
        showToast(msg);
        if (e instanceof NeedLoginError) {
          setLoginTab('qr');
          setShowLogin(true);
        }
      }
    },
    [collection, localPlaylists, savedPlaylists, libraryPrefs, goto, loadUserPlaylists, persistLocalPlaylists, persistSavedPlaylists, persistLibraryPrefs, showToast]
  );

  const togglePinPlaylist = useCallback(
    (id: string) => {
      const cur = libraryPrefs.pinned || [];
      const pinned = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      let order = libraryPrefs.order || [];
      const target = sidebarPlaylists.find((p) => p.id === id);
      if (pinned.includes(id)) {
        // 新置顶的歌单放到置顶组最前
        order = [id, ...order.filter((x) => x !== id)];
      }
      persistLibraryPrefs({ ...libraryPrefs, pinned, order });
      showToast(pinned.includes(id) ? `已置顶「${target?.title || ''}」` : `已取消置顶「${target?.title || ''}」`);
    },
    [libraryPrefs, sidebarPlaylists, persistLibraryPrefs, showToast]
  );

  const reorderSidebarPlaylists = useCallback(
    (orderedIds: string[]) => {
      const pinnedSet = new Set(libraryPrefs.pinned || []);
      const pinned = orderedIds.filter((id) => pinnedSet.has(id));
      const rest = orderedIds.filter((id) => !pinnedSet.has(id));
      persistLibraryPrefs({ ...libraryPrefs, order: [...pinned, ...rest] });
      showToast('歌单顺序已保存');
    },
    [libraryPrefs, persistLibraryPrefs, showToast]
  );

  const openRank = useCallback(
    (rk: RankRef) => {
      openCollection({
        kind: 'rank',
        id: String(rk.rankid),
        rankid: rk.rankid,
        rankCid: rk.rankCid,
        title: rk.title,
        coverUrl: rk.coverUrl,
        creator: '酷狗官方排行榜',
        description: rk.description,
      });
    },
    [openCollection]
  );

  const openArtist = useCallback(
    async (song: Song) => {
      setShowLyrics(false);
      let info: ArtistInfo | null = null;
      let artistId = song.artistId;
      try {
        if (!artistId) {
          const fresh = await resolveFreshSong(song);
          artistId = fresh?.artistId;
        }
        if (artistId) info = await fetchArtistDetail(artistId);
      } catch (e) {
        /* fall back to song metadata */
      }
      openCollection({
        kind: 'artist',
        id: `artist-${artistId || song.artist}`,
        artistId,
        title: info?.name || song.artist || '艺人',
        coverUrl: info?.avatar || song.coverUrl,
        creator: '艺人',
        description: info?.description ? info.description.replace(/\s+/g, ' ').trim() : undefined,
        total: info?.songCount,
      });
    },
    [openCollection]
  );

  /** 按歌手 id（可缺省，仅用名称兜底）打开艺人页：专辑页「查看歌手」等场景 */
  const openArtistById = useCallback(
    async (artistId: number | string | undefined, fallbackName?: string, fallbackCover?: string) => {
      setShowLyrics(false);
      let info: ArtistInfo | null = null;
      try {
        if (artistId) info = await fetchArtistDetail(artistId);
      } catch (e) {
        /* fall back to metadata */
      }
      openCollection({
        kind: 'artist',
        id: `artist-${artistId || fallbackName || 'unknown'}`,
        artistId,
        title: info?.name || fallbackName || '艺人',
        coverUrl: info?.avatar || fallbackCover,
        creator: '艺人',
        description: info?.description ? info.description.replace(/\s+/g, ' ').trim() : undefined,
        total: info?.songCount,
      });
    },
    [openCollection]
  );

  /** 打开某位歌手的全部专辑网格页（艺人页菜单「查看专辑」） */
  const openArtistAlbums = useCallback(
    (artistId: number | string | undefined, artistName: string, coverUrl?: string) => {
      setShowLyrics(false);
      openCollection({
        kind: 'albums',
        id: `albums-${artistId || artistName}`,
        artistId,
        title: /[\u4e00-\u9fa5]$/.test(artistName) ? `${artistName}的专辑` : `${artistName} 的专辑`,
        coverUrl,
        creator: artistName,
      });
    },
    [openCollection]
  );

  /** 按专辑 id 直接打开专辑页（专辑网格卡片点击） */
  const openAlbumById = useCallback(
    async (albumId: number | string, fallback?: { name?: string; coverUrl?: string; artist?: string }) => {
      setShowLyrics(false);
      let info: AlbumInfo | null = null;
      try {
        if (albumId) info = await fetchAlbumDetail(albumId);
      } catch (e) {
        /* fall back to metadata */
      }
      openCollection({
        kind: 'album',
        id: `album-${albumId || info?.id || fallback?.name || 'album'}`,
        albumId: albumId || info?.id,
        artistId: info?.artistId,
        title: info?.name || fallback?.name || '专辑',
        coverUrl: info?.coverUrl || fallback?.coverUrl,
        creator: info?.artist || fallback?.artist,
        description: info?.description ? info.description.replace(/\s+/g, ' ').slice(0, 110) : undefined,
      });
    },
    [openCollection]
  );

  const openAlbum = useCallback(
    async (song: Song) => {
      setShowLyrics(false);
      let info: AlbumInfo | null = null;
      let albumId = song.albumId;
      try {
        if (!albumId) {
          const fresh = await resolveFreshSong(song);
          albumId = fresh?.albumId;
        }
        if (albumId) info = await fetchAlbumDetail(albumId);
      } catch (e) {
        /* fall back to song metadata */
      }
      openCollection({
        kind: 'album',
        id: `album-${albumId || song.album}`,
        albumId,
        artistId: info?.artistId || song.artistId,
        title: info?.name || song.album || '专辑',
        coverUrl: info?.coverUrl || song.coverUrl,
        creator: info?.artist || song.artist,
        description: info?.description ? info.description.replace(/\s+/g, ' ').slice(0, 110) : undefined,
      });
    },
    [openCollection]
  );

  const handleAddToPlaylist = useCallback(
    async (song: Song, target: PlaylistAddTarget): Promise<boolean> => {
      if (target === 'favorites') {
        if (favoritesSet.has(song.id)) {
          showToast('已在「我喜欢」中');
          return true;
        }
        return toggleFavorite(song);
      }
      // 本机歌单
      if (!('kind' in target)) {
        const localId = target.localId;
        const lp = localPlaylists.find((p) => p.id === localId);
        if (!lp) return false;
        if (lp.songs.some((s) => s.id === song.id)) {
          showToast(`已在「${lp.title}」中`);
          return true;
        }
        persistLocalPlaylists(localPlaylists.map((p) => (p.id === localId ? { ...p, songs: [...p.songs, song] } : p)));
        showToast(`已添加到「${lp.title}」`);
        return true;
      }
      try {
        await addSongToPlaylist(song, target);
        showToast(`已添加到歌单「${target.title}」`);
        loadUserPlaylists();
        return true;
      } catch (e) {
        if (e instanceof NeedLoginError) {
          showToast(e.message);
          setLoginTab('qr');
          setShowLogin(true);
        } else {
          showToast(e instanceof Error ? e.message : '添加到歌单失败');
        }
        return false;
      }
    },
    [favoritesSet, toggleFavorite, showToast, loadUserPlaylists, localPlaylists, persistLocalPlaylists]
  );

  // ---------- 歌曲右键菜单（歌单 / 搜索 / 首页等所有歌曲行通用） ----------
  useEffect(() => {
    const onCtx = (e: MouseEvent) => {
      const el = e.target instanceof Element ? (e.target as HTMLElement) : null;
      if (!el) return;
      // 右键落在菜单自身上时不重复弹菜单
      if (el.closest('[data-ctx-menu]')) return;

      // 1) 歌曲区域（列表 / 播放条 / 歌词页封面 / 队列）→ 歌曲菜单
      const songEl = el.closest('[data-song-id]') as HTMLElement | null;
      if (songEl) {
        const song = getRegisteredSong(songEl.getAttribute('data-song-id') || '');
        if (song) {
          e.preventDefault();
          e.stopPropagation();
          setTextMenu(null);
          setSongMenu({ x: e.clientX, y: e.clientY, song });
          return;
        }
      }

      // 2) 输入框 / 文本框 → 剪切 / 复制 / 粘贴 / 全选
      const editEl = el.closest('input, textarea') as HTMLInputElement | HTMLTextAreaElement | null;
      if (editEl && !el.closest('[data-ctx-menu]')) {
        const type = editEl instanceof HTMLInputElement ? (editEl.getAttribute('type') || 'text').toLowerCase() : 'text';
        if (!['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'hidden', 'image'].includes(type)) {
          e.preventDefault();
          e.stopPropagation();
          let start = 0;
          let end = 0;
          try {
            start = editEl.selectionStart ?? editEl.value.length;
            end = editEl.selectionEnd ?? start;
          } catch {
            start = end = editEl.value.length;
          }
          if (document.activeElement !== editEl) {
            try {
              editEl.focus({ preventScroll: true });
            } catch {
              /* ignore */
            }
          }
          const isPwd = type === 'password';
          const editable = !editEl.readOnly && !editEl.disabled;
          setSongMenu(null);
          setTextMenu({
            kind: 'edit',
            x: e.clientX,
            y: e.clientY,
            target: editEl,
            canCopy: end > start && !isPwd,
            canCut: end > start && !isPwd && editable,
            canPaste: editable,
          });
          return;
        }
      }

      // 2.5) 侧边栏歌单行：由 Sidebar 自己弹歌单菜单（这里先收起其它菜单）
      if (el.closest('[data-sidebar-ctx]')) {
        setSongMenu(null);
        setTextMenu(null);
        return;
      }

      // 3) 组件自带右键菜单的区域（歌词页）自己处理
      if (el.closest('[data-native-ctx]')) return;

      // 4) 任意位置选中了文本 → 复制
      const sel = (window.getSelection?.()?.toString() || '').trim();
      if (sel) {
        e.preventDefault();
        e.stopPropagation();
        setSongMenu(null);
        setTextMenu({ kind: 'selection', x: e.clientX, y: e.clientY, text: sel });
      }
    };
    document.addEventListener('contextmenu', onCtx, true);
    return () => document.removeEventListener('contextmenu', onCtx, true);
  }, []);

  /** 当前打开的歌单若是账号自己的歌单，则允许「从歌单删除」 */
  const contextPlaylist = useMemo(() => {
    if (collection?.kind !== 'playlist') return null;
    return userPlaylists.find((p) => String(p.listid ?? p.id) === String(collection.listid ?? collection.id)) || null;
  }, [collection, userPlaylists]);

  /** 当前打开的是本机歌单时，允许「从歌单删除」直接改本地数据 */
  const contextLocalPlaylist = useMemo(() => {
    if (collection?.kind !== 'local') return null;
    return localPlaylists.find((p) => p.id === collection.id) || null;
  }, [collection, localPlaylists]);

  const menuPlayNow = useCallback(
    (song: Song) => {
      playerRef.current.playSong(song);
      showToast(`正在播放：${song.title}`);
    },
    [showToast]
  );
  const menuPlayNext = useCallback(
    (song: Song) => {
      playerRef.current.insertNext(song);
      showToast(`《${song.title}》将在下一首播放`);
    },
    [showToast]
  );
  const menuEnqueue = useCallback(
    (song: Song) => {
      playerRef.current.enqueue(song);
      showToast(`《${song.title}》已加入播放队列`);
    },
    [showToast]
  );
  const menuRemoveFromPlaylist = useCallback(
    async (song: Song) => {
      if (contextLocalPlaylist) {
        persistLocalPlaylists(
          localPlaylists.map((p) =>
            p.id === contextLocalPlaylist.id ? { ...p, songs: p.songs.filter((s) => s.id !== song.id) } : p
          )
        );
        showToast(`已从歌单「${contextLocalPlaylist.title}」移除`);
        return;
      }
      const pl = contextPlaylist;
      if (!pl) return;
      try {
        await removeLikedSong(song, pl);
        setColSongs((prev) => prev.filter((s) => s.id !== song.id));
        showToast(`已从歌单「${pl.title}」移除`);
      } catch (e) {
        showToast(e instanceof Error ? e.message : '从歌单删除失败');
      }
    },
    [contextPlaylist, contextLocalPlaylist, localPlaylists, persistLocalPlaylists, showToast]
  );
  const menuDeleteCloudSong = useCallback(
    async (song: Song) => {
      try {
        await deleteCloudSong(song);
        const drop = (list: Song[]) => list.filter((s) => s.id !== song.id);
        setColSongs(drop);
        setCloudSongs(drop);
        const cacheKey = 'cloud:cloud';
        const cached = colCacheRef.current.get(cacheKey);
        if (cached) colCacheRef.current.set(cacheKey, { ...cached, songs: drop(cached.songs) });
        showToast(`已从云盘删除《${song.title}》，并同步到酷狗云端`);
      } catch (e) {
        showToast(e instanceof Error ? e.message : '删除云盘歌曲失败');
      }
    },
    [showToast]
  );
  const menuShare = useCallback(
    async (song: Song) => {
      const text = `${song.title} - ${song.artist}${song.album ? ` · ${song.album}` : ''}\n来自 Motify · 酷狗概念版`;
      showToast((await copyToClipboard(text)) ? '歌曲信息已复制，可粘贴分享' : '复制失败');
    },
    [showToast]
  );
  const menuCopyInfo = useCallback(
    async (song: Song) => {
      const text = [
        `歌名：${song.title}`,
        `艺人：${song.artist}`,
        `专辑：${song.album || '-'}`,
        `时长：${Math.floor(song.duration / 60)}:${String(Math.floor(song.duration % 60)).padStart(2, '0')}`,
        `音质：${song.quality ? QUALITY_LABELS[song.quality] : '-'}`,
        `Hash：${song.hash}`,
      ].join('\n');
      showToast((await copyToClipboard(text)) ? '歌曲信息已复制' : '复制失败');
    },
    [showToast]
  );

  const cycleQuality = useCallback(() => {
    const idx = QUALITY_ORDER.indexOf(settings.quality);
    const next = QUALITY_ORDER[(idx + 1) % QUALITY_ORDER.length];
    updateSettings({ ...settings, quality: next });
    showToast(`播放音质：${QUALITY_LABELS[next]}`);
  }, [settings, updateSettings, showToast]);
  const selectQuality = useCallback((next: AudioQuality) => {
    if (next === settings.quality) return;
    updateSettings({ ...settings, quality: next });
    showToast(`播放音质：${QUALITY_LABELS[next]}`);
  }, [settings, updateSettings, showToast]);

  const openLyrics = useCallback(() => {
    if (!player.currentSong) {
      if (everyday.length) {
        player.previewSong(everyday[0]);
        setShowLyrics(true);
      } else {
        showToast('先选择一首歌曲吧');
      }
      return;
    }
    setShowLyrics(true);
  }, [player, everyday, showToast]);

  // ---------- theme CSS variables ----------
  useEffect(() => {
    const root = document.documentElement;
    // 材质透光度 t（0 最实 → 1 最透），0.5 = 默认观感（= 旧版「面板厚度 50%」：模糊 20px、底色 alpha 0.620）
    //   t 越小越厚实（模糊重、底色不透明度高）；t 越大越通透（模糊轻、底色透明度高）
    const t = Math.min(1, Math.max(0, Number(settings.glassIntensity) || 0));
    const blur = t <= 0.5 ? 47.6 - 55.2 * t : 20 - 24 * (t - 0.5);
    const alpha = t <= 0.5 ? 0.86 - 0.48 * t : 0.62 - 0.52 * (t - 0.5);
    root.style.setProperty('--glass-blur', `${Math.round(blur)}px`);
    root.style.setProperty('--glass-a', alpha.toFixed(3));

    // 浮层（弹窗 / 右键菜单 / 头像菜单 / 工具栏 / 胶囊 / 提示条）与主面板同一套「材质透光度」：
    //   --fx-scale：浮层模糊乘数。t=0.5 时恰为 1（各处保持自身原始 blur：菜单 42px、弹窗 36px、工具栏 30px…）；
    //               t=0 时 1.35（更厚实：模糊更重），t=1 时 0.70（更通透：模糊更轻），与主面板方向一致；
    //   以下各 alpha 同样以 t=0.5 为原值，t=0 时抬到接近 1（几乎不透），t=1 时压到约 0.5（明显透出背景）。
    const fxScale = t <= 0.5 ? 1.35 - 0.7 * t : 1 - 0.6 * (t - 0.5);
    root.style.setProperty('--fx-scale', fxScale.toFixed(3));
    // 不透明度因子：t=0 为 1（最实），t=1 为 0.38（最透），0.5 处为 0.69
    const opa = 1 - 0.62 * t;
    // 以 0.5 处的原值为基准：新值 = 原值 * (opa / opa@0.5)，保证 t=0.5 时完全等于原值
    const k = opa / (1 - 0.62 * 0.5);
    const setA = (name: string, base: number) => root.style.setProperty(name, Math.min(1, base * k).toFixed(3));
    setA('--menu-a', 0.93);
    setA('--menu-a2', 0.9);
    setA('--lmenu-a', 0.94);
    setA('--lmenu-a2', 0.9);
    setA('--pill-a', 0.5);
    setA('--lpill-a', 0.58);
    setA('--rail-a', 0.4);
    setA('--lrail-a', 0.52);

    // 取色浓度 d（0 最淡 → 1 最浓），0.5 = 默认观感（= 旧版「背景氛围 50%」：亮度 0.5）
    //   --backdrop-brightness 直接等于 d（沿用旧语义）；饱和 / 光晕不透明度以 d=0.5 为 1.0 基准放大或收窄。
    //   光晕不透明度上限取 1.25（底层 opacity 0.74 / 0.9 相乘后刚好到 1），避免滑块顶部一段没有可见变化。
    const d = Math.min(1, Math.max(0, Number(settings.backdropIntensity) || 0));
    const sat = 0.6 + 0.8 * d;
    const tint = d <= 0.5 ? 0.4 + 1.2 * d : 1 + 0.5 * (d - 0.5);
    root.style.setProperty('--backdrop-brightness', d.toFixed(3));
    root.style.setProperty('--cover-sat', sat.toFixed(3));
    root.style.setProperty('--cover-bright', sat.toFixed(3));
    root.style.setProperty('--cover-tint', tint.toFixed(3));
  }, [settings]);

  // ---------- 封面取色：大背景颜色跟随当前播放歌曲封面 ----------
  // 取色浓度同时决定浮层表面的着色强度，所以浓度变化时要按新浓度重算一次
  const menuWash = Math.min(1, Math.max(0, (settings.backdropIntensity || 0) * 2));
  const coverColorsRef = useRef<CoverColors | null>(null);
  useEffect(() => {
    const cover = player.currentSong?.coverUrl;
    if (!cover) {
      coverColorsRef.current = null;
      applyCoverColors(null, menuWash, 600);
      return;
    }
    let cancelled = false;
    extractCoverColors(cover).then((colors) => {
      if (cancelled) return;
      coverColorsRef.current = colors;
      // 换歌：色板用约 0.9s 正弦缓动过渡，像灯光慢慢换色而不是一帧跳变
      applyCoverColors(colors, menuWash, 900);
    });
    return () => {
      cancelled = true;
    };
    // menuWash 不入依赖：浓度变化由下面的 effect 单独重算，避免重复提取封面
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.currentSong?.coverUrl]);

  // 取色浓度变化时，用已缓存的色板重算浮层表面，不重新取色
  useEffect(() => {
    applyCoverColors(coverColorsRef.current, menuWash);
  }, [menuWash]);

  // ---------- 外观主题：深色模式开关（默认跟随系统） ----------
  // 首次应用直接生效；之后每次深浅互换都走「屏幕中心圆形向外扩展」的 View Transition
  useEffect(() => {
    const mode = settings.themeMode || 'system';
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = mode === 'system' ? (mq.matches ? 'dark' : 'light') : mode;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = resolved;
    };
    const run = () => {
      const resolved = mode === 'system' ? (mq.matches ? 'dark' : 'light') : mode;
      const prev = appliedTheme;
      appliedTheme = resolved;
      if (prev === null || prev === resolved) {
        apply();
        return;
      }
      withThemeTransition(apply);
    };
    run();
    if (mode !== 'system') return;
    mq.addEventListener('change', run);
    return () => mq.removeEventListener('change', run);
  }, [settings.themeMode]);

  // ---------- 界面缩放（80%–125%）：主窗口 Chromium 缩放，高分屏可调大 / 调小 ----------
  useEffect(() => {
    const scale = Math.min(1.25, Math.max(0.8, Number(settings.uiScale) || 1));
    window.electronAPI?.setUiScale?.(scale).catch(() => undefined);
  }, [settings.uiScale]);

  // v0.11 起去掉液态涟漪与随指针流动的玻璃高光（不再做玻璃材质，交互动效回归克制的扁平反馈）

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (typing) return;
      if (e.code === 'Space') {
        e.preventDefault();
        player.togglePlay();
      } else if (e.key === 'F11') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'Escape') {
        if (showQueue) setShowQueue(false);
        else if (fullscreen) toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player, showQueue, fullscreen, toggleFullscreen]);

  // ---------- debug hook for automated screenshots ----------
  useEffect(() => {
    const w = window as any;
    w.__sonify = {
      ready: homeReady,
      vocal: () => player.vocalDebug(),
      tone: () => player.toneDebug(),
      audio: () => player.audioDebug(),
      state: () => ({
        song: player.currentSong ? { id: player.currentSong.id, title: player.currentSong.title, duration: player.currentSong.duration } : null,
        time: Math.round(player.currentTime * 10) / 10,
        duration: player.duration,
        isPlaying: player.isPlaying,
        isLoading: player.isLoading,
        isBuffering: player.isBuffering,
        audio: player.audioDebug(),
      }),
      playEveryday: (i: number) => {
        const song = everyday[i];
        if (!song) return null;
        player.playSong(song, everyday);
        return song.title;
      },
      playRecent: (title: string) => {
        const song = recent.find((x) => x.title === title) || recent[0];
        if (!song) return null;
        player.playSong(song, recent);
        return { title: song.title, id: song.id, duration: song.duration, quality: settings.quality };
      },
      setVocalDebug: (v: number) => player.setVocalBalance(v),
      cloudListen: () => cloudListenDebug(),
      ltState: () => lt.state,
      ltDebug: () => lt.debug(),
      ltCreate: (code?: string) => lt.createRoom(code),
      ltJoin: (code: string) => lt.joinRoom(code),
      ltLeave: () => lt.leaveRoom(),
      seekTo: (t: number) => player.seek(t),
      nextTrack: () => player.next(),
      togglePlay: () => player.togglePlay(),
      setToneDebug: (patch: any) => player.setTone(patch),
      // 自动化测试：直接替换当前歌词（验证断句换行 / 歌词排版用，跳过网络取词）
      setLyricsDebug: (lines: Array<{ time: number; text: string; translation?: string }>) => {
        lyricReqRef.current++;
        setLyrics(lines as any);
        setHasTranslation(false);
        setLyricLoading(false);
      },
      setEqDebug: (eq: any) => player.setEqualizer(eq),
      prepareVocal: () => player.prepareVocal(),
      playLocalAudio: (url: string, title?: string) => player.playLocalAudio(url, title || '测试音频'),
      playLocalQueue: (items: Array<{ url: string; title?: string }>, startIndex?: number) =>
        player.playLocalQueue(items, startIndex || 0),
      debug: (action: string) => {
        switch (action) {
          case 'home':
            goto({ page: 'home', collection: null });
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            break;
          case 'search':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            runSearch('周杰伦');
            break;
          case 'favorites':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            goto({ page: 'favorites', collection: null });
            break;
          case 'library':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            goto({ page: 'library', collection: null });
            break;
          case 'stats':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            goto({ page: 'stats', collection: null });
            break;
          case 'together':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            goto({ page: 'together', collection: null });
            break;
          case 'login':
          case 'login-qr':
          case 'login-sms':
          case 'login-pwd':
            setShowLyrics(false);
            setShowSettings(false);
            setShowQueue(false);
            setLoginTab(action === 'login-sms' ? 'sms' : action === 'login-pwd' ? 'pwd' : 'qr');
            setShowLogin(true);
            break;
          case 'settings':
            setShowLyrics(false);
            setShowLogin(false);
            setShowQueue(false);
            setShowSettings(true);
            break;
          case 'theme-light':
            updateSettings({ ...settings, themeMode: 'light' });
            break;
          case 'theme-dark':
            updateSettings({ ...settings, themeMode: 'dark' });
            break;
          case 'theme-system':
            updateSettings({ ...settings, themeMode: 'system' });
            break;
          case 'lyrics': {
            const song = player.currentSong || everyday[3] || everyday[0];
            if (song) {
              player.previewSong(song, song.duration > 80 ? 62 : 20);
              setShowLyrics(true);
            }
            break;
          }
          case 'lyrics-current':
            // 自动化测试：直接打开当前（本地测试音频）歌曲的播放页
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            setShowLyrics(true);
            break;
          case 'mini':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            toggleMiniPlayer();
            break;
          case 'checkin':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            runCheckIn(true);
            break;
          case 'taskbar':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            toggleTaskbarLyrics();
            break;
          case 'fullscreen':
            toggleFullscreen();
            break;
          case 'queue':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(true);
            break;
          case 'playlist':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            if (topPlaylists[0]) openPlaylist(topPlaylists[0]);
            break;
          case 'rank':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            if (ranks[0]) openRank(ranks[0]);
            break;
          case 'everyday':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            openEveryday();
            break;
          case 'artists':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            goto({ page: 'artists', collection: null });
            break;
          case 'recent':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            openRecent();
            break;
          case 'cloud':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            openCloud();
            break;
          case 'style':
            setShowLyrics(false);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            if (styleBoxes[0]) openStyleBox(styleBoxes[0]);
            break;
          case 'lyrics-more':
          case 'lyrics-more-rate':
          case 'lyrics-more-timer':
          case 'lyrics-volume':
          case 'lyrics-vocal':
          case 'lyrics-style':
          case 'lyrics-copy':
          case 'lyrics-comment':
          case 'lyrics-eq':
          case 'lyrics-tone':
          case 'lyrics-tone-root':
          case 'lyrics-tone-pro':
          case 'lyrics-tone-fade':
          case 'lyrics-add':
          case 'lyrics-share':
          case 'lyrics-info': {
            const sub = action.slice('lyrics-'.length);
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            {
              const song = everyday[3] || everyday[0];
              if (song) player.previewSong(song, song.duration > 80 ? 62 : 20);
            }
            setShowLyrics(true);
            window.setTimeout(() => {
              window.dispatchEvent(new CustomEvent('sonify:lyrics-debug', { detail: sub }));
            }, 400);
            break;
          }
          case 'artist':
          case 'album': {
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            setShowLyrics(true);
            const song = everyday[3] || everyday[0];
            if (song) {
              player.previewSong(song, song.duration > 80 ? 62 : 20);
              window.setTimeout(() => {
                if (action === 'artist') openArtist(song);
                else openAlbum(song);
              }, 400);
            }
            break;
          }
          case 'lyrics-en': {
            // 自动化冒烟：搜一首带中文翻译的英文歌并打开歌词页，验证翻译按钮
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            (async () => {
              try {
                const { songs } = await searchSongs('Yesterday Once More Carpenters', 1, 5);
                const song = songs[0];
                if (song) {
                  player.previewSong(song, 20);
                  setShowLyrics(true);
                }
              } catch (e) {
                /* ignore */
              }
            })();
            break;
          }
          case 'lyrics-mv': {
            setShowLogin(false);
            setShowSettings(false);
            setShowQueue(false);
            setShowLyrics(true);
            (async () => {
              let song = player.currentSong;
              if (!song?.mvHash) {
                try {
                  const { songs } = await searchSongs('周杰伦 晴天', 1, 5);
                  song = songs.find((x) => x.mvHash) || songs[0];
                } catch (e) {
                  /* ignore */
                }
              }
              if (song) {
                player.previewSong(song, 0);
                window.setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('sonify:lyrics-debug', { detail: 'mv' }));
                }, 450);
              }
            })();
            break;
          }
          default:
            break;
        }
      },
    };
  }, [homeReady, goto, runSearch, player, everyday, topPlaylists, ranks, openPlaylist, openRank, openEveryday, openArtist, openAlbum, toggleMiniPlayer, runCheckIn, toggleTaskbarLyrics, toggleFullscreen]);

  const syncScrollChrome = useCallback((el: HTMLDivElement) => {
    const st = el.scrollTop;
    // 页头收拢进度：统一页头总高 100px（范围 104），集合页大头图用 data-hero-range 指定更长行程
    const heroEl = el.querySelector<HTMLElement>('[data-hero-range]');
    const range = Math.max(48, Number(heroEl?.dataset.heroRange) || 104);
    const p = Math.min(1, Math.max(0, st / range));
    el.style.setProperty('--hero-p', p.toFixed(4));
    el.style.setProperty('--hero-art', umbrellaProgress(p).toFixed(4));
    const docked = p >= 0.5;
    setHeroDocked((prev) => (prev === docked ? prev : docked));
    const next = st > 360;
    setShowScrollTop((prev) => (prev === next ? prev : next));
  }, []);

  const handleMainScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    syncScrollChrome(el);
  }, [syncScrollChrome]);

  const scrollMainToTop = useCallback(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const clearPendingScroll = useCallback(() => {
    pendingScrollRef.current = null;
    if (scrollRestoreTimerRef.current) {
      window.clearTimeout(scrollRestoreTimerRef.current);
      scrollRestoreTimerRef.current = 0;
    }
  }, []);

  const applyPendingScroll = useCallback(() => {
    const el = scrollRef.current;
    const pending = pendingScrollRef.current;
    if (!el || !pending) return;
    if (locScrollKey(locRef.current) !== pending.key) return;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    const target = Math.min(pending.top, max);
    if (Math.abs(el.scrollTop - target) > 0.5) el.scrollTop = target;
    syncScrollChrome(el);
    if (Math.abs(el.scrollTop - pending.top) <= 1) clearPendingScroll();
  }, [syncScrollChrome, clearPendingScroll]);

  const prevSearchKwRef = useRef(searchKeyword);
  // 导航 / 新搜索：去往历史位置时恢复当时滚动位置，新位置回顶；布局阶段同步应用，新页快照直接落在正确位置
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
    const el = scrollRef.current;
    if (!el) return;
    const cur = locRef.current;
    const key = locScrollKey(cur);
    if (prevSearchKwRef.current !== searchKeyword) {
      prevSearchKwRef.current = searchKeyword;
      scrollMemRef.current.delete(key);
    }
    const saved = scrollMemRef.current.get(key) ?? 0;
    clearPendingScroll();
    pendingScrollRef.current = { key, top: saved };
    applyPendingScroll();
    if (pendingScrollRef.current) {
      scrollRestoreTimerRef.current = window.setTimeout(() => {
        scrollRestoreTimerRef.current = 0;
        pendingScrollRef.current = null;
      }, 1500);
    }
  }, [loc.page, loc.collection, searchKeyword, applyPendingScroll, clearPendingScroll]);

  // 集合页内容就绪（缓存命中 / 异步首屏加载完成）后再校准一次待恢复的滚动位置
  useLayoutEffect(() => {
    applyPendingScroll();
  }, [colLoading, colSongs, loc.page, loc.collection, applyPendingScroll]);

  // ---------- render ----------
  const backdropCover = player.currentSong?.coverUrl;
  const activePlaylistId = collection?.kind === 'playlist' ? collection.id : null;

  return (
    <div className="app-shell relative h-screen w-screen overflow-clip text-white">
      {/* Dynamic immersive backdrop */}
      <div className="backdrop-root">
        {backdropCover ? <BackdropEcho src={backdropCover} /> : <div className="backdrop-fallback" />}
        <div className="backdrop-aurora" />
        <div className="backdrop-veil" />
        <div className="grain" />
      </div>

      {/* Layout: floating glass window with full-width player bar */}
      <div className="relative z-10 flex h-full w-full flex-col p-2 gap-2">
        <div className="flex-1 min-h-0 flex gap-2">
          <Sidebar
            activePage={activePage}
            activePlaylistId={activePlaylistId}
            collectionOpen={Boolean(collection)}
            onSelectPage={navigate}
            favoritesCount={favorites.length}
            favoritesSynced={likedSynced}
            playlists={sidebarPlaylists}
            playlistsLoading={playlistsLoading}
            onOpenPlaylist={openPlaylist}
            onOpenPosterWall={openPosterFromSidebarPlaylist}
            onOpenPosterBuiltin={openPosterFromBuiltin}
            builtinOrder={builtinPlaylistOrder}
            onReorderBuiltin={updateBuiltinPlaylistOrder}
            onRefreshPlaylists={refreshLibrary}
            cloudCount={cloudSongs.length}
            cloudLoading={cloudLoading}
            onOpenCloud={openCloud}
            cloudActive={Boolean(collection && collection.kind === 'cloud')}
            localMusicCount={localMusicSongs.length}
            localMusicLoading={localMusicLoading}
            onOpenLocalMusic={openLocalMusic}
            localMusicActive={Boolean(collection && collection.kind === 'localmusic')}
            onOpenDownloadCenter={openDownloads}
            downloadActive={Boolean(collection && collection.kind === 'downloads')}
            libraryHasNew={newArtistAlbums.length > 0}
            onCreatePlaylist={createPlaylist}
            onRenamePlaylist={renameSidebarPlaylist}
            onDeletePlaylist={deleteSidebarPlaylist}
            onTogglePinPlaylist={togglePinPlaylist}
            onReorderPlaylists={reorderSidebarPlaylists}
            user={user}
            onOpenLogin={() => setShowLogin(true)}
            onLogout={handleLogout}
            onOpenSettings={() => setShowSettings(true)}
            miniOpen={miniOpen}
            desktopLyricsOpen={desktopLyricsOpen}
            taskbarOpen={taskbarOpen}
            onToggleMiniPlayer={toggleMiniPlayer}
            onToggleDesktopLyrics={toggleDesktopLyrics}
            onToggleTaskbarLyrics={toggleTaskbarLyrics}
            onOpenStats={() => navigate('stats')}
            checkin={checkin}
            checkinBusy={checkinBusy}
            autoCheckIn={settings.autoCheckIn !== false}
            onCheckIn={() => runCheckIn(true)}
            onToggleAutoCheckIn={toggleAutoCheckIn}
          />

          <main ref={mainRef} className="flex-1 min-w-0 lg lg-main rounded-[10px] overflow-hidden flex flex-col">
            {collection?.coverUrl && (
              <div
                className="collection-cover-wash pointer-events-none absolute inset-x-0 top-0 h-[400px] -z-10 opacity-40 bg-cover bg-center"
                style={{
                  backgroundImage: `url("${collection.coverUrl}")`,
                  filter: 'blur(84px) saturate(190%)',
                  maskImage: 'linear-gradient(180deg, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.35) 55%, transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(180deg, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.35) 55%, transparent 100%)',
                }}
              />
            )}
            <TopBar
              canGoBack={past.length > 0}
              onGoBack={goBack}
              canGoForward={future.length > 0}
              onGoForward={goForward}
              isFullscreen={fullscreen}
              onToggleFullscreen={toggleFullscreen}
              isMaximized={maximized}
              dock={dockTitle}
              docked={heroDocked}
            />

            <div className="relative flex-1 min-h-0 flex flex-col">
            <DockTitleContext.Provider value={setDockTitle}>
            <div
              ref={scrollRef}
              onScroll={handleMainScroll}
              onWheel={() => {
                pendingScrollRef.current = null;
              }}
              onTouchStart={() => {
                pendingScrollRef.current = null;
              }}
              className="main-scroll flex-1 min-h-0 overflow-y-auto lg-scroll px-5 xl:px-7 pb-4"
            >
            {collection?.kind === 'albums' ? (
              <ArtistAlbumsPage
                title={collection.title}
                artistName={collection.creator || ''}
                albums={artistAlbums}
                loading={albumsLoading}
                loadingMore={albumsLoadingMore}
                hasMore={albumsHasMore}
                error={albumsError}
                onOpenAlbum={(album) => {
                  void openAlbumById(album.id, {
                    name: album.name,
                    coverUrl: album.coverUrl,
                    artist: collection.creator,
                  });
                }}
                onLoadMore={() => void loadMoreArtistAlbums()}
                onRetry={() => setAlbumsReloadTick((t) => t + 1)}
              />
            ) : collection?.kind === 'playlists' ? (
              <PlaylistsPage
                title={collection.title}
                playlists={allPlaylists}
                loading={allPlaylistsLoading}
                loadingMore={allPlaylistsLoadingMore}
                hasMore={allPlaylistsHasMore}
                error={allPlaylistsError}
                onOpenPlaylist={openPlaylist}
                onLoadMore={() => void loadMoreAllPlaylists()}
                onRetry={() => setAllPlaylistsReloadTick((t) => t + 1)}
              />
            ) : collection?.kind === 'localmusic' ? (
              <LocalMusicPage
                songs={localMusicSongs}
                loading={localMusicLoading}
                error={localMusicError}
                dirs={localMusicDirs}
                folders={localMusicFolders}
                truncated={localMusicTruncated}
                currentSongId={player.currentSong?.id}
                isPlaying={player.isPlaying}
                onPlaySong={(song) => handlePlayFromList(song, localMusicSongs)}
                onPlayAll={(shuffle) => playAllSongs(localMusicSongs, shuffle)}
                onToggleFavorite={toggleFavorite}
                onRescan={() => void rescanLocalMusic(true)}
                onAddFolder={() => void addLocalMusicFolder()}
                onRemoveFolder={removeLocalMusicFolder}
              />
            ) : collection?.kind === 'downloads' ? (
              <DownloadsPage
                records={downloads}
                folderLabel={settings.downloadDir || '音乐/Motify'}
                onOpenFolder={() => void window.electronAPI?.openDownloadFolder?.(settings.downloadDir || undefined)}
                onShowItem={(filePath) => void window.electronAPI?.showDownloadItem?.(filePath)}
                onRetry={retryDownload}
                onPlayFile={(record) => {
                  if (!record.path) return;
                  const localSong: Song = {
                    id: `local-file-${record.id}`,
                    hash: `local-file-${record.id}`,
                    title: record.title,
                    artist: record.artist,
                    album: '本地下载',
                    duration: record.song?.duration || 0,
                    coverUrl: record.coverUrl,
                    localFile: record.path,
                    quality: '320',
                  };
                  handlePlayFromList(localSong, [localSong]);
                }}
                onRemove={(id) => persistDownloads((prev) => prev.filter((r) => r.id !== id))}
                onClearFinished={() => persistDownloads((prev) => prev.filter((r) => r.status === 'downloading'))}
              />
            ) : collection ? (
              <CollectionView
                collection={collection}
                songs={sortedColSongs}
                loading={colLoading}
                loadingMore={colLoadingMore}
                hasMore={colHasMore}
                error={colError}
                currentSongId={player.currentSong?.id}
                isPlaying={player.isPlaying}
                favorites={favoritesSet}
                onLoadMore={loadMoreCollection}
                onPlaySong={(song) => handlePlayFromList(song, sortedColSongs)}
                onPlayAll={(shuffle) => playAllSongs(sortedColSongs, shuffle)}
                onToggleFavorite={toggleFavorite}
                sortField={colSortField}
                sortDir={colSortDir}
                onSortFieldChange={setColSortField}
                onSortDirChange={setColSortDir}
                canSave={collectionCanSave}
                saved={collectionSaved}
                onSave={saveCollection}
                artistFollowed={collectionArtistFollowed}
                artistFollowBusy={artistFollowBusy}
                onToggleArtistFollow={collection.kind === 'artist' ? toggleArtistFollow : undefined}
                canViewArtistAlbums={collection.kind === 'artist'}
                onViewArtistAlbums={
                  collection.kind === 'artist'
                    ? () => openArtistAlbums(collectionArtistId, collection.title, collection.coverUrl)
                    : undefined
                }
                canViewArtist={collection.kind === 'album'}
                onViewArtist={
                  collection.kind === 'album'
                    ? () => {
                        void openArtistById(collectionArtistId, collection.creator, collection.coverUrl);
                      }
                    : undefined
                }
                onUploadCloud={collection.kind === 'cloud' ? () => void pickAndUploadCloudSongs() : undefined}
                onOpenPosterWall={() => openPoster(sortedColSongs, collection.title)}
              />
            ) : activePage === 'home' ? (
              <HomePage
                today={everydayDate}
                everyday={everyday}
                everydayLoading={everydayLoading}
                playlists={topPlaylists}
                playlistsLoading={topLoading}
                ranks={ranks}
                ranksLoading={ranksLoading}
                styleBoxes={styleBoxes}
                styleLoading={styleLoading}
                vipSongs={vipSongs}
                vipLoading={vipLoading}
                layout={homeLayout}
                currentSongId={player.currentSong?.id}
                isPlaying={player.isPlaying}
                favorites={favoritesSet}
                onPlaySong={(song, list) => handlePlayFromList(song, list)}
                onPlayAll={(songs, shuffle) => playAllSongs(songs, shuffle)}
                onOpenEveryday={openEveryday}
                onOpenPlaylist={openPlaylist}
                onOpenRank={openRank}
                onOpenStyleBox={openStyleBox}
                onRefreshStyleBox={reloadStyleBoxes}
                onRefreshPlaylists={() => void refreshHomePlaylists()}
                onOpenAllPlaylists={openAllPlaylists}
                newSongs={newSongs}
                newSongsLoading={newSongsLoading}
                newSongsTab={newSongsTab}
                newSongsError={newSongsError}
                onNewSongsTabChange={changeNewSongsTab}
                onRefreshNewSongs={refreshNewSongs}
                newArtistAlbums={newArtistAlbums}
                newAlbumsChecking={newAlbumsChecking}
                onOpenNewAlbum={(a) => {
                  dismissNewAlbum(a.albumId);
                  void openAlbumById(a.albumId, { name: a.albumName, coverUrl: a.coverUrl, artist: a.artistName });
                }}
                onDismissNewAlbum={dismissNewAlbum}
                onDismissAllNewAlbums={dismissAllNewAlbums}
                onToggleFavorite={toggleFavorite}
              />
            ) : activePage === 'search' ? (
              <SearchPage
                query={searchQuery}
                keyword={searchKeyword}
                onQueryChange={handleSearchQueryChange}
                onSubmit={runSearch}
                results={searchResults}
                total={searchTotal}
                loading={searchLoading}
                loadingMore={searchLoadingMore}
                hasMore={searchHasMore}
                error={searchError}
                hotWords={hotWords}
                history={searchHistory}
                onClearHistory={() => {
                  setSearchHistory([]);
                  try {
                    localStorage.removeItem('sonify.v2.searchHistory');
                  } catch (e) {
                    /* ignore */
                  }
                }}
                onLoadMore={loadMoreSearch}
                currentSongId={player.currentSong?.id}
                isPlaying={player.isPlaying}
                favorites={favoritesSet}
                onPlaySong={(song) => handlePlayFromList(song, searchResults)}
                onToggleFavorite={toggleFavorite}
                tab={searchTab}
                onTabChange={setSearchTab}
                artists={searchArtistResults}
                artistsTotal={searchArtistsTotal}
                artistsLoading={searchArtistsLoading}
                artistsLoadingMore={searchArtistsLoadingMore}
                artistsHasMore={searchArtistsHasMore}
                artistsError={searchArtistsError}
                onLoadMoreArtists={() => void loadMoreSearchArtists()}
                albums={searchAlbumResults}
                albumsTotal={searchAlbumsTotal}
                albumsLoading={searchAlbumsLoading}
                albumsLoadingMore={searchAlbumsLoadingMore}
                albumsHasMore={searchAlbumsHasMore}
                albumsError={searchAlbumsError}
                onLoadMoreAlbums={() => void loadMoreSearchAlbums()}
                onOpenArtist={(artist) => {
                  void openArtistById(artist.id, artist.name, artist.avatar);
                }}
                onOpenAlbum={(album) => {
                  void openAlbumById(album.id, {
                    name: album.name,
                    coverUrl: album.coverUrl,
                    artist: album.artist,
                  });
                }}
              />
            ) : activePage === 'together' ? (
              <ListenTogetherPage
                ui={lt.state}
                me={ltMe}
                currentSong={player.currentSong}
                isPlaying={player.isPlaying}
                currentTime={player.currentTime}
                duration={player.duration}
                onCreate={lt.createRoom}
                onJoin={lt.joinRoom}
                onLeave={lt.leaveRoom}
                onCopyCode={(code) => {
                  void copyToClipboard(code).then((ok) => showToast(ok ? '房间码已复制，发给好友加入吧' : '房间码复制失败，请手动复制'));
                }}
                playlists={togetherPlaylists}
                playlistsLoading={togetherPlaylistsLoading}
                onRefreshPlaylists={() => {
                  void loadTogetherPlaylists();
                }}
                onOpenPlaylist={openPlaylist}
                onSkip={lt.skipNow}
                onVoteSkip={lt.voteSkip}
                onTransferHost={lt.transferHost}
                guestTrack={lt.guestTrack}
              />
            ) : activePage === 'favorites' ? (
              <FavoritesPage
                songs={favorites}
                loading={likedLoading}
                synced={likedSynced}
                currentSongId={player.currentSong?.id}
                isPlaying={player.isPlaying}
                onPlaySong={(song) => handlePlayFromList(song, favorites)}
                onPlayAll={(shuffle) => playAllSongs(favorites, shuffle)}
                onToggleFavorite={toggleFavorite}
              />
            ) : activePage === 'stats' ? (
              <StatsPage
                stats={stats}
                currentSongId={player.currentSong?.id}
                isPlaying={player.isPlaying}
                onPlaySong={(song, list) => handlePlayFromList(song, list)}
                onToast={showToast}
                coverUrl={player.currentSong?.coverUrl}
              />
            ) : activePage === 'artists' ? (
              <ArtistsPage
                artists={followedArtists}
                loading={artistsLoading}
                onOpenArtist={openFollowedArtist}
                newAlbums={newArtistAlbums}
                newAlbumsChecking={newAlbumsChecking}
                onOpenNewAlbum={(a) => {
                  dismissNewAlbum(a.albumId);
                  void openAlbumById(a.albumId, { name: a.albumName, coverUrl: a.coverUrl, artist: a.artistName });
                }}
                onDismissAllNewAlbums={dismissAllNewAlbums}
              />
            ) : (
              <LibraryPage
                user={user}
                playlists={otherPlaylists.filter((p) => !(p.isDef === 1 || p.title === '默认收藏'))}
                playlistsLoading={playlistsLoading}
                recent={recentAll}
                cloudSongs={cloudSongs}
                cloudLoading={cloudLoading}
                cloudMeta={cloudMeta}
                followedArtists={followedArtists}
                artistsLoading={artistsLoading}
                localMusicCount={localMusicSongs.length}
                localMusicLoading={localMusicLoading}
                onOpenLocalMusic={openLocalMusic}
                newAlbums={newArtistAlbums}
                newAlbumsChecking={newAlbumsChecking}
                onOpenNewAlbum={(a) => {
                  dismissNewAlbum(a.albumId);
                  void openAlbumById(a.albumId, { name: a.albumName, coverUrl: a.coverUrl, artist: a.artistName });
                }}
                onDismissAllNewAlbums={dismissAllNewAlbums}
                onOpenLogin={() => setShowLogin(true)}
                onRefreshPlaylists={refreshLibrary}
                onOpenPlaylist={openPlaylist}
                onOpenRecent={openRecent}
                onOpenCloud={openCloud}
                onOpenArtists={openArtistsPage}
                onOpenArtist={openFollowedArtist}
              />
            )}
            </div>
            </DockTitleContext.Provider>
            {showScrollTop && (Boolean(collection) || activePage === 'favorites') && (
              <button
                type="button"
                onClick={scrollMainToTop}
                title="回到顶部"
                aria-label="回到顶部"
                className="scroll-top-btn absolute right-6 bottom-5 z-30 w-10 h-10 rounded-full flex items-center justify-center"
              >
                <ArrowUp className="w-[18px] h-[18px]" strokeWidth={2.4} />
              </button>
            )}
            </div>
          </main>
        </div>

        {/* Full-width liquid glass player bar */}
        <PlayerBar
          song={player.currentSong}
          isPlaying={player.isPlaying}
          isLoading={player.isLoading}
          currentTime={player.currentTime}
          duration={player.duration}
          volume={player.volume}
          muted={player.muted}
          playMode={player.playMode}
          isFavorite={player.currentSong ? favoritesSet.has(player.currentSong.id) : false}
          quality={settings.quality}
          queueOpen={showQueue}
          desktopLyricsOpen={desktopLyricsOpen}
          miniOpen={miniOpen}
          lyrics={lyricLines}
          lyricOffset={settings.lyricOffset || 0}
          markers={climaxMarkers}
          onTogglePlay={player.togglePlay}
          onPrev={player.prev}
          onNext={player.next}
          onSeek={player.seek}
          onVolumeChange={player.setVolume}
          onToggleMute={player.toggleMute}
          onToggleFavorite={() => player.currentSong && toggleFavorite(player.currentSong)}
          onCyclePlayMode={player.cyclePlayMode}
          onToast={showToast}
          onOpenLyrics={openLyrics}
          onToggleQueue={() => setShowQueue((q) => !q)}
          onCycleQuality={cycleQuality}
          onSelectQuality={selectQuality}
          onToggleDesktopLyrics={toggleDesktopLyrics}
          onToggleMiniPlayer={toggleMiniPlayer}
        />
      </div>


      <QueuePanel
        open={showQueue}
        elevated={showLyrics}
        queue={player.queue}
        currentSongId={player.currentSong?.id}
        isPlaying={player.isPlaying}
        onClose={() => setShowQueue(false)}
        onPlay={(song) => player.playSong(song)}
        onRemove={player.removeFromQueue}
        onClear={player.clearQueue}
      />

      <LyricsView
        open={showLyrics}
        song={player.currentSong}
        lines={lyricLines}
        loading={lyricLoading}
        hasTranslation={hasTranslation}
        showTranslation={settings.showTranslation}
        isPlaying={player.isPlaying}
        currentTime={player.currentTime}
        duration={player.duration}
        isFavorite={player.currentSong ? favoritesSet.has(player.currentSong.id) : false}
        quality={settings.quality}
        volume={player.volume}
        muted={player.muted}
        playbackRate={player.playbackRate}
        sleepTimer={player.sleepTimer}
        equalizer={player.equalizer}
        vocalBalance={player.vocalBalance}
        tone={player.tone}
        vocalAi={player.vocalAi}
        playMode={player.playMode}
        onCyclePlayMode={player.cyclePlayMode}
        onPrepareVocal={player.prepareVocal}
        lyricFontScale={settings.lyricFontScale || 1}
        lyricSpacing={settings.lyricSpacing || 1}
        lyricWeight={settings.lyricWeight || 700}
        lyricScript={settings.lyricScript || 'sc'}
        lyricOffset={settings.lyricOffset || 0}
        markers={climaxMarkers}
        user={user}
        userPlaylists={otherPlaylists}
        favoritesCount={favorites.length}
        onClose={() => setShowLyrics(false)}
        onTogglePlay={player.togglePlay}
        onPrev={player.prev}
        onNext={player.next}
        onSeek={player.seek}
        onToggleFavorite={() => player.currentSong && toggleFavorite(player.currentSong)}
        onToggleTranslation={() => {
          const next = !settings.showTranslation;
          updateSettings({ ...settings, showTranslation: next });
          showToast(next ? '已显示歌词翻译' : '已隐藏歌词翻译');
        }}
        onVolumeChange={player.setVolume}
        onToggleMute={player.toggleMute}
        onSetPlaybackRate={player.setPlaybackRate}
        onSetSleepTimer={player.setSleepTimer}
        onSetEqualizer={player.setEqualizer}
        onSetVocalBalance={player.setVocalBalance}
        onSetTone={player.setTone}
        crossfadeEnabled={crossfadeCfg.enabled}
        crossfadeDuration={crossfadeCfg.duration}
        onChangeCrossfade={patchCrossfade}
        onUpdateLyricSettings={(patch) => updateSettings({ ...settings, ...patch })}
        onDownloadSong={handleDownloadSong}
        onOpenArtist={openArtist}
        onOpenAlbum={openAlbum}
        onOpenPoster={openPosterFromLyrics}
        onOpenQueue={() => setShowQueue(true)}
        onAddToPlaylist={handleAddToPlaylist}
        localPlaylists={localPlaylists}
        onOpenLogin={() => {
          setLoginTab('qr');
          setShowLogin(true);
        }}
        onToast={showToast}
      />

      {poster && (
        <PosterWall
          title={poster.title}
          songs={poster.songs}
          currentSong={player.currentSong ?? null}
          isPlaying={player.isPlaying}
          currentTime={player.currentTime}
          duration={player.duration}
          volume={player.volume}
          muted={player.muted}
          playMode={player.playMode}
          favoriteIds={favoritesSet}
          lyricLines={lyricLines}
          lyricLoading={lyricLoading}
          lyricOffset={settings.lyricOffset || 0}
          playbackRate={player.playbackRate}
          isFullscreen={fullscreen}
          onClose={() => setPoster(null)}
          onPlaySong={(song, list) => player.playSong(song, list)}
          onTogglePlay={player.togglePlay}
          onPrev={player.prev}
          onNext={player.next}
          onSeek={player.seek}
          onSetPlayMode={player.setPlayMode}
          onSetVolume={player.setVolume}
          onToggleMute={player.toggleMute}
          onToggleFavorite={(song) => void toggleFavorite(song)}
          onToggleFullscreen={() => void toggleFullscreen()}
          onOpenLyrics={() => {
            setPoster(null);
            openLyrics();
          }}
          quality={settings.quality}
          onSelectQuality={selectQuality}
        />
      )}

      <LoginModal open={showLogin} initialTab={loginTab} onClose={() => setShowLogin(false)} onSuccess={handleLoggedIn} />

      <SongContextMenu
        open={Boolean(songMenu)}
        x={songMenu?.x || 0}
        y={songMenu?.y || 0}
        song={songMenu?.song}
        canRemoveFromPlaylist={Boolean(contextPlaylist || contextLocalPlaylist)}
        canDeleteCloudSong={Boolean(collection && collection.kind === 'cloud')}
        isFavorite={songMenu ? favoritesSet.has(songMenu.song.id) : false}
        onClose={() => setSongMenu(null)}
        onPlayNow={() => songMenu && menuPlayNow(songMenu.song)}
        onPlayNext={() => songMenu && menuPlayNext(songMenu.song)}
        onEnqueue={() => songMenu && menuEnqueue(songMenu.song)}
        onToggleFavorite={() => {
          if (songMenu) toggleFavorite(songMenu.song);
        }}
        onOpenArtist={() => songMenu && openArtist(songMenu.song)}
        onOpenAlbum={() => songMenu && openAlbum(songMenu.song)}
        onAddTo={() => {
          if (songMenu) {
            setContextAddSong(songMenu.song);
            setContextAddOpen(true);
          }
        }}
        onRemoveFromPlaylist={() => songMenu && menuRemoveFromPlaylist(songMenu.song)}
        onDeleteCloudSong={() => songMenu && menuDeleteCloudSong(songMenu.song)}
        onShare={() => songMenu && menuShare(songMenu.song)}
        onCopyInfo={() => songMenu && menuCopyInfo(songMenu.song)}
        onShowInfo={() => songMenu && setInfoSong(songMenu.song)}
      />
      <SongInfoModal
        open={Boolean(infoSong)}
        onClose={() => setInfoSong(null)}
        song={infoSong || undefined}
        onToast={showToast}
      />
      <AddToPlaylistModal
        open={contextAddOpen}
        onClose={() => setContextAddOpen(false)}
        song={contextAddSong || undefined}
        user={user}
        playlists={otherPlaylists}
        localPlaylists={localPlaylists}
        favoritesCount={favorites.length}
        isFavorite={contextAddSong ? favoritesSet.has(contextAddSong.id) : false}
        onAdd={handleAddToPlaylist}
        onOpenLogin={() => {
          setContextAddOpen(false);
          setLoginTab('qr');
          setShowLogin(true);
        }}
      />

      <CloudUploadModal
        open={cloudUploadOpen}
        tasks={cloudUploadTasks}
        onClose={() => setCloudUploadOpen(false)}
        onPickMore={() => void pickAndUploadCloudSongs()}
        onRetry={retryCloudUploadTask}
        onRemove={removeCloudUploadTask}
        onClearFinished={clearFinishedCloudUploadTasks}
      />

      <ContextMenu
        open={Boolean(textMenu)}
        x={textMenu?.x || 0}
        y={textMenu?.y || 0}
        width={textMenu?.kind === 'edit' ? 210 : 160}
        items={(() => {
          if (!textMenu) return [] as CtxMenuItem[];
          if (textMenu.kind === 'selection') {
            const text = textMenu.text;
            return [
              {
                key: 'copy',
                label: '复制',
                hint: 'Ctrl+C',
                icon: <Copy className="w-[15px] h-[15px]" />,
                onClick: async () => {
                  const ok = await copyToClipboard(text);
                  showToast(ok ? '已复制' : '复制失败');
                },
              },
            ] as CtxMenuItem[];
          }
          const target = textMenu.target;
          const items: CtxMenuItem[] = [
            {
              key: 'cut',
              label: '剪切',
              hint: 'Ctrl+X',
              icon: <Scissors className="w-[15px] h-[15px]" />,
              disabled: !textMenu.canCut,
              onClick: async () => {
                if (!textMenu.canCut) return;
                let text = '';
                try {
                  text = target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0);
                } catch {
                  /* ignore */
                }
                if (!text) return;
                const ok = await copyToClipboard(text);
                if (ok) insertIntoField(target, '');
                showToast(ok ? '已剪切' : '复制失败');
              },
            },
            {
              key: 'copy',
              label: '复制',
              hint: 'Ctrl+C',
              icon: <Copy className="w-[15px] h-[15px]" />,
              disabled: !textMenu.canCopy,
              onClick: async () => {
                if (!textMenu.canCopy) return;
                let text = '';
                try {
                  text = target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0);
                } catch {
                  /* ignore */
                }
                if (!text) return;
                const ok = await copyToClipboard(text);
                showToast(ok ? '已复制' : '复制失败');
              },
            },
            {
              key: 'paste',
              label: '粘贴',
              hint: 'Ctrl+V',
              icon: <ClipboardPaste className="w-[15px] h-[15px]" />,
              disabled: !textMenu.canPaste,
              onClick: async () => {
                if (!textMenu.canPaste) return;
                const text = await readClipboardText();
                if (!text) {
                  showToast('剪贴板为空');
                  return;
                }
                insertIntoField(target, text);
              },
            },
            {
              key: 'select-all',
              label: '全选',
              hint: 'Ctrl+A',
              icon: <ListChecks className="w-[15px] h-[15px]" />,
              separatorBefore: true,
              onClick: () => {
                try {
                  target.focus({ preventScroll: true });
                  target.select();
                } catch {
                  /* ignore */
                }
              },
            },
          ];
          return items;
        })()}
        onClose={() => setTextMenu(null)}
      />

      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        settings={settings}
        onChangeSettings={updateSettings}
        user={user}
        onOpenLogin={() => {
          setShowSettings(false);
          setShowLogin(true);
        }}
        onLogout={() => {
          handleLogout();
          setShowSettings(false);
        }}
        onToast={showToast}
        homeLayout={homeLayout}
        onChangeHomeLayout={updateHomeLayout}
      />

      {/* Toast */}
      {toast && (
        // 用 flex 容器负责水平居中，动画放在内层：避免 popIn 的 transform 覆盖 -translate-x-1/2 导致提示偏右
        <div className="fixed top-5 inset-x-0 z-[80] flex justify-center pointer-events-none">
          <div className="anim-pop">
            <div className="lg rounded-full px-5 h-10 flex items-center text-[13.5px] font-semibold text-white shadow-2xl">
              {toast.text}
            </div>
          </div>
        </div>
      )}

      {/* Anti-banding dither layer (also masks gradient banding inside glass panels) */}
      <div className="dither-layer z-[76]" />

      {/* Rounded glass window frame: same rim as the inner glass panels.
          Hidden on the immersive lyrics page (v0.7.0): the bright corner arc looks out of place there. */}
      {!showLyrics && <div className="pointer-events-none absolute inset-0 z-[78] rounded-[inherit] lg-edge" />}

      {/* 弹层宿主：挂在最高层，弹层（下拉联想 / 二级菜单等）通过 Overlay 渲染到这里，
          脱离主面板的 backdrop-filter / overflow 嵌套，自身 backdrop-filter 才能模糊背后内容 */}
      <div ref={setOverlayHost} className="app-overlay" />

    </div>
  );
};

export default App;
