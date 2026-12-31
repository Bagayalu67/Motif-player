import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  BellRing,
  CalendarCheck,
  Captions,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  GripVertical,
  Home,
  Images,
  Loader2,
  LogOut,
  type LucideIcon,
  PanelBottom,
  Pencil,
  PictureInPicture2,
  Pin,
  PinOff,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { NavPage, SidebarPlaylist, UserProfile } from '../types';
import { AlbumArt } from './AlbumArt';
import icoApp from '../assets/icons/app.png';
import icoFav from '../assets/icons/fav.png';
import icoDefaultFav from '../assets/icons/default-fav.png';
import icoLibrary from '../assets/icons/library.png';
import icoCloud from '../assets/icons/cloud.png';
import icoLocal from '../assets/icons/local.png';
import { Overlay } from './Overlay';
import { ContextMenu, CtxMenuItem } from './ContextMenu';
import { PlaylistNameDialog } from './PlaylistNameDialog';
import { useOverlaySpring } from '../motion/useOverlaySpring';
import { MENU_ENTER, MENU_ENTER_SCALE, MENU_EXIT } from '../motion/menus';
import { SpringValue } from '../motion/spring';

const PRIMARY_NAV: { id: NavPage; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: '首页', icon: Home },
  { id: 'search', label: '搜索', icon: Search },
  { id: 'together', label: '一起听', icon: UsersRound },
];

interface SidebarProps {
  activePage: NavPage;
  activePlaylistId?: string | null;
  /** 当前是否打开了某个合集（云盘 / 本地音乐 / 专辑 / 最近播放等，含歌单）：为 true 时页面级入口不再高亮 */
  collectionOpen?: boolean;
  onSelectPage: (page: NavPage) => void;
  favoritesCount: number;
  favoritesSynced?: boolean;
  playlists: SidebarPlaylist[];
  playlistsLoading?: boolean;
  onOpenPlaylist: (playlist: SidebarPlaylist) => void;
  /** 打开音乐画报模式（全屏封面拼贴画报，使用该歌单的歌曲） */
  onOpenPosterWall: (playlist: SidebarPlaylist) => void;
  /** 默认歌单（我喜欢 / 资料库）右键菜单的「音乐画报模式」 */
  onOpenPosterBuiltin?: (id: 'favorites' | 'library') => void;
  onRefreshPlaylists: () => void;
  /** 新建本机歌单 */
  onCreatePlaylist: (title: string) => void;
  /** 重命名歌单（本机歌单直接改名；酷狗歌单只在 Motify 内改名） */
  onRenamePlaylist: (playlist: SidebarPlaylist, title: string) => void;
  /** 删除本机歌单 / 从侧栏移除酷狗歌单 */
  onDeletePlaylist: (playlist: SidebarPlaylist) => void;
  /** 置顶 / 取消置顶 */
  onTogglePinPlaylist: (id: string) => void;
  /** 保存拖动排序后的歌单顺序 */
  onReorderPlaylists: (orderedIds: string[]) => void;
  user: UserProfile | null;
  onOpenLogin: () => void;
  onLogout: () => void;
  onOpenSettings: () => void;
  miniOpen?: boolean;
  desktopLyricsOpen?: boolean;
  taskbarOpen?: boolean;
  onToggleMiniPlayer?: () => void;
  onToggleDesktopLyrics?: () => void;
  onToggleTaskbarLyrics?: () => void;
  /** 图标菜单 → 下载中心 */
  onOpenDownloadCenter?: () => void;
  downloadActive?: boolean;
  onOpenStats?: () => void;
  checkin?: { signedToday: boolean; streak: number; vipEnd?: string } | null;
  checkinBusy?: boolean;
  autoCheckIn?: boolean;
  onCheckIn?: () => void;
  onToggleAutoCheckIn?: () => void;
  /** 侧栏三个默认歌单（我喜欢 / 资料库 / 默认收藏）的顺序 */
  builtinOrder?: string[];
  onReorderBuiltin?: (ids: string[]) => void;
  /** 私人乐库：云盘歌曲 / 本地音乐 */
  cloudCount?: number;
  cloudLoading?: boolean;
  onOpenCloud?: () => void;
  cloudActive?: boolean;
  localMusicCount?: number;
  localMusicLoading?: boolean;
  localMusicActive?: boolean;
  onOpenLocalMusic?: () => void;
  /** 资料库有新专辑（关注的艺人）→ 「资料库」入口红点 */
  libraryHasNew?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  activePlaylistId,
  collectionOpen,
  onSelectPage,
  favoritesCount,
  favoritesSynced,
  playlists,
  playlistsLoading,
  onOpenPlaylist,
  onOpenPosterWall,
  onOpenPosterBuiltin,
  onRefreshPlaylists,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onTogglePinPlaylist,
  onReorderPlaylists,
  user,
  onOpenLogin,
  onLogout,
  onOpenSettings,
  miniOpen,
  desktopLyricsOpen,
  taskbarOpen,
  onToggleMiniPlayer,
  onToggleDesktopLyrics,
  onToggleTaskbarLyrics,
  onOpenDownloadCenter,
  downloadActive,
  onOpenStats,
  checkin,
  checkinBusy,
  autoCheckIn,
  onCheckIn,
  onToggleAutoCheckIn,
  builtinOrder,
  onReorderBuiltin,
  cloudCount = 0,
  cloudLoading,
  onOpenCloud,
  cloudActive,
  localMusicCount = 0,
  localMusicLoading,
  localMusicActive,
  onOpenLocalMusic,
  libraryHasNew,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [appMenuOpen, setAppMenuOpen] = useState(false);
  const appMenuMotion = useOverlaySpring(appMenuOpen, {
    curve: MENU_ENTER,
    exitCurve: MENU_EXIT,
    enterScale: MENU_ENTER_SCALE,
  });
  const avatarMenuMotion = useOverlaySpring(menuOpen, {
    curve: MENU_ENTER,
    exitCurve: MENU_EXIT,
    enterScale: MENU_ENTER_SCALE,
  });
  const [appMenuPos, setAppMenuPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 250 });
  const brandRef = useRef<HTMLButtonElement | null>(null);
  const appMenuRef = useRef<HTMLDivElement | null>(null);
  const [plGroupOpen, setPlGroupOpen] = useState(true);
  const [cloudGroupOpen, setCloudGroupOpen] = useState(true);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 252 });
  const avatarRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // ---------- 歌单管理：右键菜单 / 新建改名弹窗 / 编辑排序 ----------
  type PlaylistMenuTarget = { kind: 'builtin'; id: 'favorites' | 'library' | 'default' } | { kind: 'playlist'; playlist: SidebarPlaylist };
  // 「默认收藏」是账号的系统默认歌单：固定排在 我喜欢 / 资料库 之后（三者按顺序默认置顶、不可删除）
  const fixedDefault = playlists.find((p) => p.protected) || null;
  const listPlaylists = playlists.filter((p) => p !== fixedDefault);
  const [plMenu, setPlMenu] = useState<{ x: number; y: number; target: PlaylistMenuTarget } | null>(null);
  const [plDialog, setPlDialog] = useState<{ mode: 'create'; hint?: string } | { mode: 'rename'; playlist: SidebarPlaylist; hint?: string } | null>(null);
  // 排序模式：进入时拷贝一份顺序作为草稿，确认后提交
  const [sortIds, setSortIds] = useState<string[] | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const [sortDropIndex, setSortDropIndex] = useState<number | null>(null);
  const sortListRef = useRef<HTMLDivElement | null>(null);
  const [builtinDropIndex, setBuiltinDropIndex] = useState<number | null>(null);
  const builtinListRef = useRef<HTMLDivElement | null>(null);
  /** 把 from 位置的项插入到 gap 间隙（0 = 最前，length = 最后），后续项顺延而不是相邻互换 */
  const moveByGap = <T,>(list: T[], from: number, gap: number): T[] => {
    if (from < 0 || from >= list.length) return list;
    let to = gap;
    if (from < to) to -= 1;
    to = Math.max(0, Math.min(list.length - 1, to));
    if (to === from) return list;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
  };
  const playlistMap = React.useMemo(() => new Map(listPlaylists.map((p) => [p.id, p])), [listPlaylists]);
  const orderedPlaylists = React.useMemo(() => {
    if (!sortIds) return listPlaylists;
    const seen = new Set<string>();
    const out: SidebarPlaylist[] = [];
    for (const id of sortIds) {
      const p = playlistMap.get(id);
      if (p) {
        out.push(p);
        seen.add(id);
      }
    }
    for (const p of listPlaylists) if (!seen.has(p.id)) out.push(p);
    return out;
  }, [listPlaylists, sortIds, playlistMap]);

  // ---------- 三个默认歌单（我喜欢 / 资料库 / 默认收藏）的排序：仅在这三个之间 ----------
  type BuiltinId = 'favorites' | 'library' | 'default';
  const builtinIds = React.useMemo<BuiltinId[]>(() => {
    const all: BuiltinId[] = ['favorites', 'library', 'default'];
    const out: BuiltinId[] = [];
    for (const raw of builtinOrder || []) {
      if (all.includes(raw as BuiltinId) && !out.includes(raw as BuiltinId)) out.push(raw as BuiltinId);
    }
    for (const id of all) if (!out.includes(id)) out.push(id);
    return out;
  }, [builtinOrder]);
  const [builtinSort, setBuiltinSort] = useState(false);
  const [builtinDraft, setBuiltinDraft] = useState<BuiltinId[] | null>(null);
  const builtinDragRef = useRef<BuiltinId | null>(null);
  const orderedBuiltins = (builtinSort && builtinDraft ? builtinDraft : builtinIds).filter(
    (id) => id !== 'default' || Boolean(fixedDefault)
  );
  const beginBuiltinSort = () => {
    setPlMenu(null);
    setBuiltinSort(true);
    setBuiltinDraft(builtinIds.filter((id) => id !== 'default' || Boolean(fixedDefault)));
  };
  const finishBuiltinSort = () => {
    if (builtinDraft) onReorderBuiltin?.(builtinDraft);
    setBuiltinSort(false);
    setBuiltinDraft(null);
    builtinDragRef.current = null;
    setBuiltinDropIndex(null);
  };
  const moveBuiltinSort = (id: BuiltinId, dir: -1 | 1) => {
    setBuiltinDraft((prev) => {
      if (!prev) return prev;
      const i = prev.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };
  const handleBuiltinDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!builtinSort || !builtinDragRef.current) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = 'move';
    } catch {
      /* ignore */
    }
    const rows = builtinListRef.current
      ? (Array.from(builtinListRef.current.querySelectorAll('[data-builtin-row]')) as HTMLElement[])
      : [];
    let idx = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        idx = i;
        break;
      }
    }
    setBuiltinDropIndex((prev) => (prev === idx ? prev : idx));
  };
  const handleBuiltinDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const fromId = builtinDragRef.current;
    if (builtinSort && fromId && builtinDropIndex !== null) {
      setBuiltinDraft((prev) => {
        if (!prev) return prev;
        return moveByGap(prev, prev.indexOf(fromId), builtinDropIndex);
      });
    }
    builtinDragRef.current = null;
    setBuiltinDropIndex(null);
  };
  const resetBuiltinDrag = () => {
    builtinDragRef.current = null;
    setBuiltinDropIndex(null);
  };

  const openPlMenu = (e: React.MouseEvent, target: PlaylistMenuTarget) => {
    e.preventDefault();
    e.stopPropagation();
    if (sortIds || builtinSort) return;
    setPlMenu({ x: e.clientX, y: e.clientY, target });
  };
  const beginSort = () => {
    setSortIds(listPlaylists.map((p) => p.id));
    setPlMenu(null);
  };
  const finishSort = () => {
    if (sortIds) onReorderPlaylists(sortIds);
    setSortIds(null);
    dragIdRef.current = null;
    setSortDropIndex(null);
  };
  const moveSort = (id: string, dir: -1 | 1) => {
    setSortIds((prev) => {
      if (!prev) return prev;
      const i = prev.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };
  const handleSortDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!sortIds || !dragIdRef.current) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = 'move';
    } catch {
      /* ignore */
    }
    const rows = sortListRef.current
      ? (Array.from(sortListRef.current.querySelectorAll('[data-sort-row]')) as HTMLElement[])
      : [];
    let idx = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        idx = i;
        break;
      }
    }
    setSortDropIndex((prev) => (prev === idx ? prev : idx));
  };
  const handleSortDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const fromId = dragIdRef.current;
    if (sortIds && fromId && sortDropIndex !== null) {
      setSortIds((prev) => {
        if (!prev) return prev;
        return moveByGap(prev, prev.indexOf(fromId), sortDropIndex);
      });
    }
    dragIdRef.current = null;
    setSortDropIndex(null);
  };
  const resetSortDrag = () => {
    dragIdRef.current = null;
    setSortDropIndex(null);
  };

  const plMenuItems = ((): CtxMenuItem[] => {
    if (!plMenu) return [];
    const t = plMenu.target;
    if (t.kind === 'builtin') {
      // 系统歌单（我喜欢 / 资料库 / 默认收藏）右键菜单：音乐画报模式 + 排序（仅排序这三个默认歌单）
      const builtinCount = ['favorites', 'library', 'default'].filter((id) => id !== 'default' || Boolean(fixedDefault)).length;
      const items: CtxMenuItem[] = [];
      if (t.id === 'default') {
        if (fixedDefault) {
          items.push({
            key: 'builtin-poster',
            label: '音乐画报',
            icon: <Images className="w-[15px] h-[15px]" />,
            onClick: () => {
              setPlMenu(null);
              onOpenPosterWall(fixedDefault);
            },
          });
        }
      } else if (onOpenPosterBuiltin) {
        const builtinId = t.id;
        items.push({
          key: 'builtin-poster',
          label: '音乐画报',
          icon: <Images className="w-[15px] h-[15px]" />,
          onClick: () => {
            setPlMenu(null);
            onOpenPosterBuiltin(builtinId);
          },
        });
      }
      items.push({
        key: 'builtin-sort',
        label: '排序',
        icon: <ArrowUpDown className="w-[15px] h-[15px]" />,
        separatorBefore: items.length > 0,
        disabled: builtinCount < 2,
        onClick: () => beginBuiltinSort(),
      });
      return items;
    }
    const pl = t.playlist;
    return [
      {
        key: 'poster',
        label: '音乐画报',
        icon: <Images className="w-[15px] h-[15px]" />,
        onClick: () => {
          setPlMenu(null);
          onOpenPosterWall(pl);
        },
      },
      {
        key: 'pin',
        label: pl.pinned ? '取消置顶' : '置顶',
        icon: pl.pinned ? <PinOff className="w-[15px] h-[15px]" /> : <Pin className="w-[15px] h-[15px]" />,
        onClick: () => {
          setPlMenu(null);
          onTogglePinPlaylist(pl.id);
        },
      },
      {
        key: 'rename',
        label: '重命名',
        icon: <Pencil className="w-[15px] h-[15px]" />,
        onClick: () => {
          setPlMenu(null);
          setPlDialog({
            mode: 'rename',
            playlist: pl,
            hint: pl.local ? '修改本机歌单名称' : '同时修改酷狗云端歌单名称，酷狗概念版 App 里也会更新',
          });
        },
      },
      {
        key: 'sort',
        label: '编辑排序',
        icon: <ArrowUpDown className="w-[15px] h-[15px]" />,
        disabled: listPlaylists.length < 2,
        hint: listPlaylists.length < 2 ? '歌单不足' : undefined,
        onClick: () => {
          setPlMenu(null);
          beginSort();
        },
      },
      {
        key: 'del',
        label: '删除歌单',
        icon: <Trash2 className="w-[15px] h-[15px]" />,
        danger: true,
        separatorBefore: true,
        disabled: Boolean(pl.protected),
        hint: pl.protected ? '默认歌单不可删除' : undefined,
        onClick: () => {
          setPlMenu(null);
          if (pl.protected) return;
          onDeletePlaylist(pl);
        },
      },
    ];
  })();

  const placeMenu = useCallback(() => {
    const r = avatarRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 252;
    setMenuPos({ top: r.bottom + 8, left: Math.max(10, Math.min(r.right - width + 8, window.innerWidth - width - 10)), width });
  }, []);

  // ---------- 图标菜单（点击左下角 / 左上角 app 图标） ----------
  const placeAppMenu = useCallback(() => {
    const r = brandRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 236;
    setAppMenuPos({
      top: Math.min(r.bottom + 10, Math.max(10, window.innerHeight - 300)),
      left: Math.max(10, Math.min(r.left, window.innerWidth - width - 10)),
      width,
    });
  }, []);

  const toggleAppMenu = () => {
    if (appMenuOpen) {
      setAppMenuOpen(false);
      return;
    }
    setMenuOpen(false);
    placeAppMenu();
    setAppMenuOpen(true);
  };

  useEffect(() => {
    if (!appMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (appMenuRef.current?.contains(t) || brandRef.current?.contains(t)) return;
      setAppMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAppMenuOpen(false);
      }
    };
    const onResize = () => setAppMenuOpen(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, [appMenuOpen]);

  const runAppMenuAction = (fn?: () => void) => {
    setAppMenuOpen(false);
    fn?.();
  };

  const toggleMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    setAppMenuOpen(false);
    placeMenu();
    setMenuOpen(true);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (menuRef.current?.contains(t) || avatarRef.current?.contains(t)) return;
      setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    const onResize = () => setMenuOpen(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, [menuOpen]);

  const runMenuAction = (fn?: () => void) => {
    setMenuOpen(false);
    fn?.();
  };

  const menuItemClass =
    'w-full flex items-center gap-2.5 h-[36px] px-2.5 rounded-[11px] text-[13px] font-semibold text-white/82 hover:bg-white/12 hover:text-white transition-colors text-left';

  // 主栏目（首页 / 搜索 / 一起听）当前是否有选中项：打开歌单 / 云盘等合集时没有选中项，指示器需隐藏
  const pageFocused = !activePlaylistId && !collectionOpen;
  const primaryIndex = PRIMARY_NAV.findIndex((i) => i.id === activePage && pageFocused);
  // 选中指示条：位移交给弹簧驱动（快速上下切换时从当前位置继续，不会跳），透明度仍走 CSS 过渡
  const indRef = useRef<HTMLSpanElement | null>(null);
  const indSpringRef = useRef<SpringValue | null>(null);
  useLayoutEffect(() => {
    const el = indRef.current;
    if (!el) return;
    const writeY = (y: number) => {
      if (indRef.current) indRef.current.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    };
    let sv = indSpringRef.current;
    if (!sv) {
      const initial = primaryIndex >= 0 ? primaryIndex * 38 : 0;
      sv = new SpringValue(initial, writeY);
      indSpringRef.current = sv;
      writeY(initial);
    } else if (primaryIndex >= 0) {
      sv.animateTo(primaryIndex * 38, { preset: 'snap' });
    }
    el.style.opacity = primaryIndex >= 0 ? '1' : '0';
  }, [primaryIndex]);

  const avatarNode = user ? (
    <AlbumArt
      src={user.avatar}
      seed={user.userid}
      className="w-[30px] h-[30px] rounded-full ring-1 ring-white/15"
      iconClassName="w-3.5 h-3.5"
    />
  ) : (
    <span className="w-[30px] h-[30px] rounded-full bg-white/10 flex items-center justify-center text-white/70">
      <UserRound className="w-4 h-4" />
    </span>
  );

  return (
    <aside className="w-[222px] shrink-0 h-full">
      <div className="lg lg-side rounded-[10px] h-full flex flex-col overflow-hidden">
        {/* Brand + avatar */}
        <div className="flex items-center gap-2.5 px-3.5 pt-3.5 pb-3">
          <button
            ref={brandRef}
            type="button"
            onClick={toggleAppMenu}
            className={`relative w-[30px] h-[30px] rounded-[9px] flex items-center justify-center overflow-hidden shrink-0 transition ${
              appMenuOpen ? 'ring-2 ring-white/45' : 'hover:brightness-110'
            }`}
            title="Motify 菜单：设置、迷你播放器、桌面歌词、任务栏歌词与下载中心"
            aria-haspopup="menu"
            aria-expanded={appMenuOpen}
            data-sidebar-app-icon
          >
            <img src={icoApp} alt="" draggable={false} className="w-full h-full rounded-[9px] object-cover select-none" />
          </button>
          <div className="min-w-0 flex-1 flex items-center">
            <span className="brand-logo select-none" role="img" aria-label="Motify" />
          </div>
          <button
            ref={avatarRef}
            onClick={toggleMenu}
            className={`relative w-[34px] h-[34px] rounded-full flex items-center justify-center shrink-0 transition ${
              menuOpen ? 'bg-white/14' : 'hover:bg-white/10'
            }`}
            title={user ? `${user.nickname} · 账号` : '账号'}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            {avatarNode}
          </button>
        </div>

        {/* Primary navigation: Home / Search / FM —— 选中态为淡白圆角底（Apple Music 侧栏式） */}
        <nav className="side-nav mx-2 flex flex-col">
          <span
            ref={indRef}
            aria-hidden
            className="side-nav-ind"
            style={{ opacity: primaryIndex >= 0 ? 1 : 0 }}
          />
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id && pageFocused;
            return (
              <button
                key={item.id}
                onClick={() => onSelectPage(item.id)}
                className={`relative z-[1] flex items-center gap-2.5 h-[38px] pl-4 pr-3 rounded-[10px] text-[13.5px] font-medium bg-transparent transition-colors duration-150 ${
                  active ? 'text-white' : 'text-white/62 hover:text-white'
                }`}
              >
                <Icon
                  className={`w-[17px] h-[17px] transition-colors ${active ? 'text-[#ff5b72]' : 'text-white/58'}`}
                  strokeWidth={2.1}
                />
                <span className="flex-1 text-left tracking-[-0.005em]">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Library section */}
        <div className="px-4 pt-5 pb-1.5 flex items-center justify-between">
          <span className="text-[11.5px] font-semibold tracking-[0.02em] text-white/42">
            {sortIds || builtinSort ? '拖动或点箭头调整顺序' : '我的资料库'}
          </span>
          {sortIds || builtinSort ? (
            <button
              onClick={() => {
                if (builtinSort) finishBuiltinSort();
                else finishSort();
              }}
              className="h-6 px-3 rounded-full bg-white/16 hover:bg-white/24 text-[11.5px] font-bold text-white transition"
              title="保存排序"
            >
              完成
            </button>
          ) : (
            <div className="flex items-center gap-0.5">
              <button
                onClick={() => setPlDialog({ mode: 'create' })}
                className="w-6 h-6 rounded-md flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 transition"
                title="新建歌单"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                onClick={onRefreshPlaylists}
                disabled={playlistsLoading}
                className="w-6 h-6 rounded-md flex items-center justify-center text-white/40 hover:text-white hover:bg-white/10 transition disabled:opacity-70"
                title="刷新歌单、云盘与关注"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${playlistsLoading ? 'animate-spin-slow' : ''}`} />
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto lg-scroll px-2 pb-2">
          {/* 固定入口：我喜欢 / 资料库 / 默认收藏（系统歌单，不可删除；右键可排序默认歌单或我创建的歌单） */}
          <div
            ref={builtinListRef}
            className="flex flex-col gap-0.5"
            onDragOver={handleBuiltinDragOver}
            onDrop={handleBuiltinDrop}
          >
            {orderedBuiltins.map((id, idx) => {
              const isFav = id === 'favorites';
              const isLib = id === 'library';
              const iconNode = isFav ? (
                <img
                  src={icoFav}
                  alt=""
                  draggable={false}
                  className="w-[34px] h-[34px] rounded-[8px] shrink-0 object-cover select-none"
                />
              ) : isLib ? (
                <img
                  src={icoLibrary}
                  alt=""
                  draggable={false}
                  className="w-[34px] h-[34px] rounded-[8px] shrink-0 object-cover select-none"
                />
              ) : fixedDefault ? (
                <img
                  src={icoDefaultFav}
                  alt=""
                  draggable={false}
                  className="w-[34px] h-[34px] rounded-[8px] shrink-0 object-cover select-none"
                />
              ) : null;
              const title = isFav ? '我喜欢' : isLib ? '资料库' : fixedDefault?.title || '';
              const sub = isFav
                ? favoritesCount > 0
                  ? `歌单 · ${favoritesCount} 首${favoritesSynced ? ' · 已同步' : ''}`
                  : favoritesSynced
                    ? '歌单 · 已同步酷狗账号'
                    : '歌单 · 本机收藏'
                : isLib
                  ? '歌单 · 最近播放'
                  : `歌单 · ${fixedDefault?.count || 0} 首`;
              const active = isFav
                ? activePage === 'favorites' && pageFocused && !sortIds && !builtinSort
                : isLib
                  ? activePage === 'library' && pageFocused && !sortIds && !builtinSort
                  : activePlaylistId === fixedDefault?.id && !sortIds && !builtinSort;
              const onPick = () => {
                if (isFav) onSelectPage('favorites');
                else if (isLib) onSelectPage('library');
                else if (fixedDefault) onOpenPlaylist(fixedDefault);
              };
              if (builtinSort) {
                return (
                  <div
                    key={id}
                    data-builtin-row={id}
                    draggable
                    onDragStart={(e) => {
                      builtinDragRef.current = id;
                      setBuiltinDropIndex(idx);
                      e.dataTransfer.effectAllowed = 'move';
                      try {
                        e.dataTransfer.setData('text/plain', id);
                      } catch (err) {
                        /* ignore */
                      }
                    }}
                    onDragEnd={resetBuiltinDrag}
                    className="side-item relative flex items-center gap-1.5 p-1.5 rounded-[10px] cursor-grab active:cursor-grabbing select-none"
                    title="拖动调整顺序"
                  >
                    {builtinSort && (builtinDropIndex === idx || (builtinDropIndex === orderedBuiltins.length && idx === orderedBuiltins.length - 1)) && (
                      <div
                        className={`pointer-events-none absolute left-2 right-2 h-[3px] rounded-full bg-[#fa2d48] shadow-[0_0_8px_rgba(250,45,72,0.8)] ${
                          builtinDropIndex === idx ? '-top-[2.5px]' : '-bottom-[2.5px]'
                        }`}
                      >
                        <span className="absolute -left-1 -top-[2.5px] w-2 h-2 rounded-full bg-[#fa2d48]" />
                      </div>
                    )}
                    <GripVertical className="w-3.5 h-3.5 text-white/35 shrink-0" />
                    {iconNode}
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-white truncate tracking-[-0.005em]">{title}</div>
                      <div className="text-[10.5px] text-white/42 truncate mt-0.5">{sub}</div>
                    </div>
                    <div className="flex flex-col shrink-0 -my-1">
                      <button
                        disabled={idx === 0}
                        onClick={() => moveBuiltinSort(id, -1)}
                        className="w-6 h-[17px] flex items-center justify-center rounded-md text-white/55 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition"
                        title="上移"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        disabled={idx === orderedBuiltins.length - 1}
                        onClick={() => moveBuiltinSort(id, 1)}
                        className="w-6 h-[17px] flex items-center justify-center rounded-md text-white/55 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition"
                        title="下移"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }
              return (
                <button
                  key={id}
                  data-sidebar-ctx
                  onContextMenu={(e) => openPlMenu(e, { kind: 'builtin', id })}
                  onClick={onPick}
                  className={`side-item flex items-center gap-2.5 p-1.5 rounded-[10px] text-left ${active ? 'is-active' : ''}`}
                >
                  {iconNode}
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-white truncate tracking-[-0.005em] flex items-center gap-1.5">
                      <span className="truncate">{title}</span>
                      {isLib && libraryHasNew && (
                        <span
                          className="w-[7px] h-[7px] rounded-full bg-[#ff3b5c] shrink-0 shadow-[0_0_6px_rgba(255,59,92,0.9)]"
                          title="关注的艺人发布了新专辑"
                          data-library-new-dot
                        />
                      )}
                    </div>
                    <div className="text-[10.5px] text-white/42 truncate mt-0.5">{sub}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 歌单分组：可折叠（参考截图样式） */}
          <div className="mt-2 mb-1 px-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                if (!sortIds) setPlGroupOpen((v) => !v);
              }}
              className="flex items-center gap-1.5 text-[11.5px] font-semibold text-white/42 hover:text-white/72 transition"
              aria-expanded={plGroupOpen || Boolean(sortIds)}
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${plGroupOpen || sortIds ? '' : '-rotate-90'}`}
              />
              我创建的歌单
              <span className="text-white/28 font-medium tabular-nums">{orderedPlaylists.length}</span>
            </button>
            {sortIds && <span className="text-[10px] font-semibold text-[#ff8a9b]">排序中</span>}
          </div>

          {/* 歌单列表（本机歌单 + 酷狗账号歌单）：右键重命名 / 置顶 / 编辑排序 / 删除 */}
          {(plGroupOpen || sortIds) && orderedPlaylists.length > 0 && (
            <div
              ref={sortListRef}
              className="flex flex-col gap-0.5"
              onDragOver={handleSortDragOver}
              onDrop={handleSortDrop}
            >
              {orderedPlaylists.map((pl, idx) => {
                const active = activePlaylistId === pl.id && !sortIds;
                if (sortIds) {
                  return (
                    <div
                      key={pl.id}
                      data-sort-row={pl.id}
                      draggable
                      onDragStart={(e) => {
                        dragIdRef.current = pl.id;
                        setSortDropIndex(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        try {
                          e.dataTransfer.setData('text/plain', pl.id);
                        } catch (err) {
                          /* ignore */
                        }
                      }}
                      onDragEnd={resetSortDrag}
                      className="side-item relative flex items-center gap-1.5 p-1.5 rounded-[10px] cursor-grab active:cursor-grabbing select-none"
                      title="拖动调整顺序"
                    >
                      {(sortDropIndex === idx || (sortDropIndex === orderedPlaylists.length && idx === orderedPlaylists.length - 1)) && (
                        <div
                          className={`pointer-events-none absolute left-2 right-2 h-[3px] rounded-full bg-[#fa2d48] shadow-[0_0_8px_rgba(250,45,72,0.8)] ${
                            sortDropIndex === idx ? '-top-[2.5px]' : '-bottom-[2.5px]'
                          }`}
                        >
                          <span className="absolute -left-1 -top-[2.5px] w-2 h-2 rounded-full bg-[#fa2d48]" />
                        </div>
                      )}
                      <GripVertical className="w-3.5 h-3.5 text-white/35 shrink-0" />
                      <AlbumArt
                        src={pl.coverUrl}
                        seed={pl.id}
                        className="w-[34px] h-[34px] rounded-[8px] shrink-0"
                        iconClassName="w-3.5 h-3.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold text-white truncate tracking-[-0.005em]">{pl.title}</div>
                        <div className="text-[10.5px] text-white/42 truncate mt-0.5">
                          {pl.local ? '本机歌单' : '酷狗歌单'}
                          {pl.pinned ? ' · 已置顶' : ''}
                        </div>
                      </div>
                      <div className="flex flex-col shrink-0 -my-1">
                        <button
                          disabled={idx === 0}
                          onClick={() => moveSort(pl.id, -1)}
                          className="w-6 h-[17px] flex items-center justify-center rounded-md text-white/55 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition"
                          title="上移"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          disabled={idx === orderedPlaylists.length - 1}
                          onClick={() => moveSort(pl.id, 1)}
                          className="w-6 h-[17px] flex items-center justify-center rounded-md text-white/55 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition"
                          title="下移"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                }
                return (
                  <button
                    key={pl.id}
                    data-sidebar-ctx
                    onClick={() => onOpenPlaylist(pl)}
                    onContextMenu={(e) => openPlMenu(e, { kind: 'playlist', playlist: pl })}
                    className={`side-item flex items-center gap-2.5 p-1.5 rounded-[10px] text-left ${
                      active ? 'is-active' : ''
                    }`}
                  >
                    <AlbumArt
                      src={pl.coverUrl}
                      seed={pl.id}
                      className="w-[34px] h-[34px] rounded-[8px] shrink-0"
                      iconClassName="w-3.5 h-3.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-white truncate tracking-[-0.005em] flex items-center gap-1.5">
                        <span className="truncate">{pl.title}</span>
                        {pl.pinned && <Pin className="w-3 h-3 text-white/45 shrink-0" />}
                      </div>
                      <div className="text-[10.5px] text-white/42 truncate mt-0.5">
                        {pl.local
                          ? `本机歌单 · ${pl.count || 0} 首`
                          : `歌单 · ${pl.count ? `${pl.count} 首` : pl.creator || '酷狗概念版'}`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {user && playlistsLoading && playlists.length === 0 && (
            <div className="px-3 py-3 text-[11.5px] text-white/35">正在加载歌单…</div>
          )}

          {playlists.length === 0 && !(user && playlistsLoading) && (
            <div className="px-3 py-3 text-[11.5px] text-white/35 leading-relaxed">
              {user ? '还没有歌单，点右上角「+」新建一个本机歌单吧。' : '还没有歌单，点右上角「+」新建一个本机歌单吧。'}
            </div>
          )}

          {/* 私人乐库：可折叠分组（云盘歌曲 + 本地音乐），点开像歌单一样在右侧展开 */}
          {(onOpenCloud || onOpenLocalMusic) && (
            <div className="mt-2">
              <div className="mb-1 px-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setCloudGroupOpen((v) => !v)}
                  className="flex items-center gap-1.5 text-[11.5px] font-semibold text-white/42 hover:text-white/72 transition"
                  aria-expanded={cloudGroupOpen}
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${cloudGroupOpen ? '' : '-rotate-90'}`}
                  />
                  私人乐库
                  <span className="text-white/28 font-medium tabular-nums">
                    {(cloudLoading || localMusicLoading) && cloudCount + localMusicCount === 0
                      ? '…'
                      : (user ? cloudCount : 0) + localMusicCount}
                  </span>
                </button>
              </div>
              {cloudGroupOpen && (
                <div className="flex flex-col gap-0.5">
                  {user && onOpenCloud && (
                    <button
                      type="button"
                      onClick={onOpenCloud}
                      className={`side-item w-full flex items-center gap-2.5 p-1.5 rounded-[10px] text-left ${
                        cloudActive ? 'is-active' : ''
                      }`}
                      title="云盘歌曲：保存在酷狗云盘的歌曲，像歌单一样在右侧展开"
                      data-sidebar-cloud
                    >
                      <img
                        src={icoCloud}
                        alt=""
                        draggable={false}
                        className="w-[34px] h-[34px] rounded-[8px] shrink-0 object-cover select-none"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold text-white truncate tracking-[-0.005em]">云盘歌曲</div>
                        <div className="text-[10.5px] text-white/42 truncate mt-0.5">
                          {cloudLoading && cloudCount === 0 ? '正在加载…' : `云盘 · ${cloudCount} 首`}
                        </div>
                      </div>
                    </button>
                  )}
                  {onOpenLocalMusic && (
                    <button
                      type="button"
                      onClick={onOpenLocalMusic}
                      className={`side-item w-full flex items-center gap-2.5 p-1.5 rounded-[10px] text-left ${
                        localMusicActive ? 'is-active' : ''
                      }`}
                      title="本地音乐：扫描并播放这台电脑里的歌曲"
                      data-sidebar-local-music
                    >
                      <img
                        src={icoLocal}
                        alt=""
                        draggable={false}
                        className="w-[34px] h-[34px] rounded-[8px] shrink-0 object-cover select-none"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold text-white truncate tracking-[-0.005em]">本地音乐</div>
                        <div className="text-[10.5px] text-white/42 truncate mt-0.5">
                          {localMusicLoading && localMusicCount === 0
                            ? '正在扫描本机…'
                            : `本机 · ${localMusicCount} 首`}
                        </div>
                      </div>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {!user && (
            <div className="mt-2 space-y-2">
              <button
                onClick={() => setPlDialog({ mode: 'create' })}
                className="w-full text-left rounded-[12px] bg-white/[0.04] border border-white/[0.07] px-3 py-2.5 hover:bg-white/[0.08] transition flex items-center gap-2.5"
              >
                <span className="w-7 h-7 rounded-[8px] bg-white/10 flex items-center justify-center text-white/70 shrink-0">
                  <Plus className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-white/78 leading-tight">新建歌单</div>
                  <div className="text-[10.5px] text-white/38 mt-1 leading-relaxed">保存在本机，随时把喜欢的歌加进来</div>
                </div>
              </button>
              <button
                onClick={onOpenLogin}
                className="w-full text-left rounded-[12px] bg-white/[0.035] border border-white/[0.06] px-3 py-2.5 hover:bg-white/[0.07] transition"
              >
                <div className="text-[12px] font-semibold text-white/72">登录后同步你的歌单</div>
                <div className="text-[10.5px] text-white/38 mt-1 leading-relaxed">支持扫码、验证码与账号密码登录。</div>
              </button>
            </div>
          )}

        </div>
      </div>

      {/* 歌单右键菜单（始终保持挂载，关闭时由菜单自己播放退场动画） */}
      <ContextMenu
        open={Boolean(plMenu)}
        x={plMenu?.x ?? 0}
        y={plMenu?.y ?? 0}
        width={214}
        items={plMenuItems}
        onClose={() => setPlMenu(null)}
      />

      {/* 新建 / 重命名歌单弹窗 */}
      <PlaylistNameDialog
        open={Boolean(plDialog)}
        mode={plDialog?.mode === 'rename' ? 'rename' : 'create'}
        initial={plDialog?.mode === 'rename' ? plDialog.playlist.title : ''}
        hint={
          plDialog?.hint ||
          (plDialog?.mode === 'create'
            ? user
              ? '歌单会同步到酷狗云端，在酷狗概念版 App 里也能看到'
              : '未登录：歌单只保存在本机；登录后新建的歌单会同步到酷狗云端'
            : undefined)
        }
        onClose={() => setPlDialog(null)}
        onSubmit={(title) => {
          if (!plDialog) return;
          if (plDialog.mode === 'create') onCreatePlaylist(title);
          else onRenamePlaylist(plDialog.playlist, title);
        }}
      />

      {/* 图标菜单：点击 app 图标弹出（设置 / 下载中心 / 迷你播放器 / 桌面歌词 / 任务栏歌词） */}
      {appMenuMotion.mounted && (
        <Overlay>
          <div
            ref={appMenuRef}
            role="menu"
            data-app-menu
            className="fixed z-[72]"
            style={{ top: appMenuPos.top, left: appMenuPos.left, width: appMenuPos.width }}
          >
            <div ref={appMenuMotion.ref} className="avatar-menu lg-edge rounded-[18px] p-1.5 origin-top-left">
              <div className="px-2.5 pt-1.5 pb-1.5 flex items-center gap-2">
                <img src={icoApp} alt="" draggable={false} className="w-[18px] h-[18px] rounded-[6px] object-cover shrink-0 select-none" />
                <span className="text-[11px] font-bold tracking-[0.04em] text-white/45">Motify 菜单</span>
              </div>

              <button
                type="button"
                role="menuitem"
                data-app-menu-item="settings"
                className={menuItemClass}
                onClick={() => runAppMenuAction(onOpenSettings)}
                title="打开设置"
              >
                <Settings2 className="w-[16px] h-[16px] text-white/60" />
                <span className="flex-1">设置</span>
              </button>

              {onOpenDownloadCenter && (
                <button
                  type="button"
                  role="menuitem"
                  data-app-menu-item="downloads"
                  className={menuItemClass}
                  onClick={() => runAppMenuAction(onOpenDownloadCenter)}
                  title="下载中心：查看下载任务与已下载文件"
                >
                  <Download className="w-[16px] h-[16px] text-white/60" />
                  <span className="flex-1">下载中心</span>
                  {downloadActive ? (
                    <span className="text-[10.5px] font-bold text-[#ff8a9b] flex items-center gap-1 shrink-0">
                      <Check className="w-3 h-3" />
                      当前
                    </span>
                  ) : (
                    <span className="text-[11px] text-white/32">任务 · 文件</span>
                  )}
                </button>
              )}

              {(onToggleMiniPlayer || onToggleDesktopLyrics || onToggleTaskbarLyrics) && (
                <div className="h-px bg-white/10 mx-1.5 my-1" />
              )}

              {onToggleMiniPlayer && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={Boolean(miniOpen)}
                  data-app-menu-item="mini"
                  className={menuItemClass}
                  onClick={() => runAppMenuAction(onToggleMiniPlayer)}
                  title="迷你播放器"
                >
                  <PictureInPicture2 className="w-[16px] h-[16px] text-white/60" />
                  <span className="flex-1">迷你播放器</span>
                  {miniOpen ? <Check className="w-3.5 h-3.5 text-[#ff6b80]" /> : <span className="text-[11px] text-white/32">关</span>}
                </button>
              )}

              {onToggleDesktopLyrics && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={Boolean(desktopLyricsOpen)}
                  data-app-menu-item="desktop-lyrics"
                  className={menuItemClass}
                  onClick={() => runAppMenuAction(onToggleDesktopLyrics)}
                  title="桌面歌词"
                >
                  <Captions className="w-[16px] h-[16px] text-white/60" />
                  <span className="flex-1">桌面歌词</span>
                  {desktopLyricsOpen ? <Check className="w-3.5 h-3.5 text-[#ff6b80]" /> : <span className="text-[11px] text-white/32">关</span>}
                </button>
              )}

              {onToggleTaskbarLyrics && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={Boolean(taskbarOpen)}
                  data-app-menu-item="taskbar-lyrics"
                  className={menuItemClass}
                  onClick={() => runAppMenuAction(onToggleTaskbarLyrics)}
                  title="在屏幕左下角（任务栏位置）显示歌词模块：封面、歌词、进度条与切歌控制"
                >
                  <PanelBottom className="w-[16px] h-[16px] text-white/60" />
                  <span className="flex-1">任务栏歌词</span>
                  {taskbarOpen ? <Check className="w-3.5 h-3.5 text-[#ff6b80]" /> : <span className="text-[11px] text-white/32">关</span>}
                </button>
              )}
            </div>
          </div>
        </Overlay>
      )}

      {/* Avatar menu (secondary settings menu) */}
      {avatarMenuMotion.mounted && (
        <Overlay>
          <div
            ref={menuRef}
            role="menu"
            className="fixed z-[72]"
            style={{ top: menuPos.top, left: menuPos.left, width: menuPos.width }}
          >
            <div ref={avatarMenuMotion.ref} className="avatar-menu lg-edge rounded-[20px] p-1.5 origin-top-right">
              {/* Account header */}
              {user ? (
                <div className="flex items-center gap-2.5 px-2.5 pt-2 pb-2.5">
                  <AlbumArt
                    src={user.avatar}
                    seed={user.userid}
                    className="w-10 h-10 rounded-full shrink-0 ring-1 ring-white/25"
                    iconClassName="w-4 h-4"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-bold text-white truncate flex items-center gap-1.5">
                      <span className="truncate">{user.nickname}</span>
                      {user.vipType ? <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" /> : null}
                    </div>
                    <div className="text-[11px] text-white/45 truncate mt-0.5">
                      {user.vipType ? 'VIP 会员 · 酷狗概念版账号' : '酷狗概念版账号'}
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => runMenuAction(onOpenLogin)}
                  className="w-full flex items-center gap-2.5 px-2.5 pt-2 pb-2.5 rounded-[14px] hover:bg-white/10 transition text-left"
                >
                  <span className="w-10 h-10 rounded-full bg-white/10 border border-white/12 flex items-center justify-center text-white/70 shrink-0">
                    <UserRound className="w-[18px] h-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-bold text-white">未登录</div>
                    <div className="text-[11px] text-white/45 mt-0.5">点击登录酷狗概念版账号</div>
                  </div>
                  <QrCode className="w-4 h-4 text-white/45 shrink-0" />
                </button>
              )}

              {(onOpenStats || onCheckIn || onToggleAutoCheckIn) && (
                <div className="h-px bg-white/10 mx-1.5 my-1" />
              )}

              {onOpenStats && (
                <button
                  role="menuitem"
                  className={menuItemClass}
                  onClick={() => runMenuAction(onOpenStats)}
                  title="查看听歌统计：足迹、常听歌曲与时段分布"
                >
                  <BarChart3 className="w-[16px] h-[16px] text-white/60" />
                  <span className="flex-1">听歌统计</span>
                  {activePage === 'stats' && pageFocused ? (
                    <span className="text-[10.5px] font-bold text-emerald-300/90 flex items-center gap-1 shrink-0">
                      <Check className="w-3 h-3" />
                      当前
                    </span>
                  ) : (
                    <span className="text-[11px] text-white/32">足迹 · 常听</span>
                  )}
                </button>
              )}

              {onCheckIn && (
                <button
                  role="menuitem"
                  className="w-full flex items-center gap-2.5 h-[46px] px-2.5 rounded-[11px] hover:bg-white/12 transition-colors text-left"
                  onClick={() => runMenuAction(onCheckIn)}
                  title={
                    checkin?.vipEnd
                      ? `概念版 VIP 有效期至 ${checkin.vipEnd}`
                      : '每日签到领取概念版 VIP（听歌奖励 + 当天会员）'
                  }
                >
                  <CalendarCheck className="w-[16px] h-[16px] text-white/60 shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] font-semibold text-white/88 leading-tight">每日签到</span>
                    <span className="block text-[10.5px] text-white/42 truncate mt-1">
                      {checkin?.signedToday
                        ? `连续 ${checkin.streak || 1} 天${checkin.vipEnd ? ` · VIP 至 ${String(checkin.vipEnd).slice(5, 10)}` : ''}`
                        : user
                          ? '听歌领 1 天概念版 VIP，点击立即签到'
                          : '登录后每日领取概念版 VIP'}
                    </span>
                  </span>
                  {checkinBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-white/60 shrink-0" />
                  ) : checkin?.signedToday ? (
                    <span className="text-[10.5px] font-bold text-emerald-300/90 flex items-center gap-1 shrink-0">
                      <Check className="w-3 h-3" />
                      已签到
                    </span>
                  ) : (
                    <span className="checkin-pill h-6 px-2.5 rounded-full text-[11px] font-bold flex items-center shrink-0">签到</span>
                  )}
                </button>
              )}

              {onToggleAutoCheckIn && (
                <button
                  role="menuitemcheckbox"
                  aria-checked={Boolean(autoCheckIn)}
                  className={menuItemClass}
                  onClick={() => runMenuAction(onToggleAutoCheckIn)}
                  title="开启后每次启动 Motify（或跨天）会自动签到领取当日概念版 VIP"
                >
                  <BellRing className="w-[16px] h-[16px] text-white/60" />
                  <span className="flex-1">自动签到</span>
                  {autoCheckIn ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <span className="text-[11px] text-white/32">关</span>}
                </button>
              )}

              <div className="h-px bg-white/10 mx-1.5 my-1" />

              {user ? (
                <button
                  role="menuitem"
                  className="w-full flex items-center gap-2.5 h-[36px] px-2.5 rounded-[11px] text-[13px] font-semibold text-rose-200/90 hover:bg-rose-500/20 hover:text-rose-100 transition-colors text-left"
                  onClick={() => runMenuAction(onLogout)}
                >
                  <LogOut className="w-[16px] h-[16px]" />
                  <span className="flex-1">退出登录</span>
                </button>
              ) : (
                <button
                  role="menuitem"
                  className="w-full flex items-center gap-2.5 h-[36px] px-2.5 rounded-[11px] text-[13px] font-semibold text-white hover:bg-white/12 transition-colors text-left"
                  onClick={() => runMenuAction(onOpenLogin)}
                >
                  <QrCode className="w-[16px] h-[16px] text-white/70" />
                  <span className="flex-1">登录酷狗概念版</span>
                </button>
              )}
            </div>
          </div>
        </Overlay>
      )}
    </aside>
  );
};
