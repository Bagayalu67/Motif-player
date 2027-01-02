import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowUp,
  Check,
  ChevronDown,
  Clock,
  Cloud,
  CloudUpload,
  Disc3,
  Download,
  HardDrive,
  Images,
  ListMusic,
  ListPlus,
  Mic2,
  MoreHorizontal,
  Play,
  Shuffle,
  TrendingUp,
  UserMinus,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import { ColSortDir, ColSortField, CollectionRef, Song } from '../types';
import { AlbumArt } from '../components/AlbumArt';
import { SongList } from '../components/SongList';
import { ContextMenu, CtxMenuItem } from '../components/ContextMenu';
import { JumpToNowPlaying, scrollToSongRow } from '../components/JumpToNowPlaying';
import { useDockTitle } from '../components/PageHeader';
import icoCloud from '../assets/icons/cloud.png';
import icoDefaultFav from '../assets/icons/default-fav.png';

interface CollectionViewProps {
  collection: CollectionRef;
  songs: Song[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error?: string;
  currentSongId?: string;
  isPlaying: boolean;
  favorites: Set<string>;
  onLoadMore: () => void;
  onPlaySong: (song: Song, index: number) => void;
  onPlayAll: (shuffle: boolean) => void;
  onToggleFavorite: (song: Song) => void;
  /** 排序字段（默认 / 名称 / 艺人） */
  sortField: ColSortField;
  /** 排序方向（升序 / 降序） */
  sortDir: ColSortDir;
  onSortFieldChange: (field: ColSortField) => void;
  onSortDirChange: (dir: ColSortDir) => void;
  /** 当前是否可收藏（歌单 / 排行榜） */
  canSave: boolean;
  /** 当前是否已收藏到资料库 */
  saved: boolean;
  onSave: () => void;
  /** 艺人页：是否已关注 / 关注请求进行中 / 切换关注状态 */
  artistFollowed?: boolean;
  artistFollowBusy?: boolean;
  onToggleArtistFollow?: () => void;
  /** 专辑页：三个点菜单里的「查看歌手」 */
  canViewArtist?: boolean;
  onViewArtist?: () => void;
  /** 艺人页：三个点菜单里的「查看专辑」 */
  canViewArtistAlbums?: boolean;
  onViewArtistAlbums?: () => void;
  /** 云盘页：三个点菜单里的「上传歌曲」 */
  onUploadCloud?: () => void;
  /** 三个点菜单里的「音乐画报模式」：用当前歌单的封面拼成整屏画报 */
  onOpenPosterWall?: () => void;
  /** 三个点菜单里的「下载当前列表」：把当前歌单的在线歌曲加入批量下载队列 */
  onDownloadAll?: () => void;
}

const KIND_LABEL: Record<CollectionRef['kind'], string> = {
  playlist: '歌单',
  rank: '排行榜',
  everyday: '每日推荐',
  artist: '艺人',
  albums: '艺人专辑',
  album: '专辑',
  playlists: '推荐歌单',
  local: '本机歌单',
  style: '曲风盲盒',
  cloud: '酷狗云盘',
  recent: '最近播放',
  localmusic: '本地音乐',
  downloads: '下载中心',
};

const KIND_ICON: Record<CollectionRef['kind'], typeof ListMusic> = {
  playlist: ListMusic,
  rank: TrendingUp,
  everyday: ListMusic,
  artist: Mic2,
  albums: Disc3,
  album: Disc3,
  playlists: ListMusic,
  local: ListMusic,
  style: Shuffle,
  cloud: Cloud,
  recent: Clock,
  localmusic: HardDrive,
  downloads: Download,
};

/** 吸顶标题里的小徽章底色（按合集类型区分，与侧栏 / 列表页同一套品牌渐变色） */
const KIND_BG: Record<CollectionRef['kind'], string> = {
  playlist: 'bg-gradient-to-br from-[#38bdf8] to-[#0284c7]',
  rank: 'bg-gradient-to-br from-[#fb923c] to-[#ea580c]',
  everyday: 'bg-gradient-to-br from-[#f472b6] to-[#db2777]',
  artist: 'bg-gradient-to-br from-[#f472b6] to-[#db2777]',
  albums: 'bg-gradient-to-br from-[#fb923c] to-[#ea580c]',
  album: 'bg-gradient-to-br from-[#fb923c] to-[#ea580c]',
  playlists: 'bg-gradient-to-br from-[#38bdf8] to-[#0284c7]',
  local: 'bg-gradient-to-br from-[#38bdf8] to-[#0284c7]',
  style: 'bg-gradient-to-br from-[#7c6cff] to-[#4f46e5]',
  cloud: 'bg-gradient-to-br from-[#4f8df7] to-[#5e63e8]',
  recent: 'bg-gradient-to-br from-[#38bdf8] to-[#0284c7]',
  localmusic: 'bg-gradient-to-br from-[#ff7a59] to-[#e0245e]',
  downloads: 'bg-gradient-to-br from-[#4f8df7] to-[#5e63e8]',
};

function totalDurationLabel(seconds: number) {
  if (!seconds || seconds < 60) return '';
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
}

export const CollectionView: React.FC<CollectionViewProps> = ({
  collection,
  songs,
  loading,
  loadingMore,
  hasMore,
  error,
  currentSongId,
  isPlaying,
  favorites,
  onLoadMore,
  onPlaySong,
  onPlayAll,
  onToggleFavorite,
  sortField,
  sortDir,
  onSortFieldChange,
  onSortDirChange,
  canSave,
  saved,
  onSave,
  artistFollowed = false,
  artistFollowBusy = false,
  onToggleArtistFollow,
  canViewArtist = false,
  onViewArtist,
  canViewArtistAlbums = false,
  onViewArtistAlbums,
  onUploadCloud,
  onOpenPosterWall,
  onDownloadAll,
}) => {
  const Icon = KIND_ICON[collection.kind];
  useDockTitle(collection.title, Icon, KIND_BG[collection.kind]);
  // 云盘歌曲 / 默认收藏 没有真实封面，头图大图改用与侧栏同款的自定义图标（而非渐变占位）
  const isCloud = collection.kind === 'cloud';
  const isDefaultFav = collection.kind === 'playlist' && collection.title === '默认收藏';
  const heroIconSrc = isCloud ? icoCloud : isDefaultFav ? icoDefaultFav : undefined;
  const totalSeconds = songs.reduce((sum, s) => sum + (s.duration || 0), 0);
  const durationLabel = totalDurationLabel(totalSeconds);
  const countLabel = songs.length
    ? `${songs.length}${hasMore ? '+' : ''} 首`
    : collection.total
      ? `${collection.total} 首`
      : '';
  const metaLine = [countLabel, durationLabel].filter(Boolean).join(' · ');

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const playingInList = Boolean(currentSongId && songs.some((s) => s.id === currentSongId));

  // 艺人 / 专辑简介：默认显示三行，超出时右下角出现「展开」，点击弹出菜单式浮层显示完整简介
  const isArtist = collection.kind === 'artist';
  const isAlbum = collection.kind === 'album';
  const bioText = isArtist || isAlbum ? (collection.description || '').trim() : '';
  const bioLabel = isAlbum ? '专辑简介' : '艺人简介';
  const bioRef = useRef<HTMLParagraphElement | null>(null);
  const bioBtnRef = useRef<HTMLButtonElement | null>(null);
  const bioPopRef = useRef<HTMLDivElement | null>(null);
  const [bioOpen, setBioOpen] = useState(false);
  const [bioOverflow, setBioOverflow] = useState(false);

  useEffect(() => {
    setBioOpen(false);
    setBioOverflow(false);
  }, [collection.id, collection.kind, bioText]);

  useEffect(() => {
    const el = bioRef.current;
    if (!el || !bioText) {
      setBioOverflow(false);
      return;
    }
    const measure = () => {
      const line = parseFloat(window.getComputedStyle(el).lineHeight || '') || 22;
      setBioOverflow(el.scrollHeight > el.clientHeight + 2 || el.scrollHeight > line * 3 + 4);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [bioText, collection.id, songs.length]);

  useEffect(() => {
    if (!bioOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (bioPopRef.current?.contains(t)) return;
      if (bioBtnRef.current?.contains(t)) return;
      setBioOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBioOpen(false);
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [bioOpen]);
  useEffect(() => {
    const scroller = rootRef.current?.closest('.lg-scroll') as HTMLElement | null;
    if (!scroller) return;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const next = scroller.scrollTop > 140;
        setScrolled((prev) => (prev === next ? prev : next));
      });
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);
  const jumpToCurrent = () => {
    const scroller = rootRef.current?.closest('.lg-scroll') as HTMLElement | null;
    if (scroller && currentSongId) scrollToSongRow(scroller, currentSongId);
  };

  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const openMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: r.right - 240, y: r.bottom + 6 });
  };

  const menuItems = useMemo<CtxMenuItem[]>(() => {
    const items: CtxMenuItem[] = [];
    const isArtist = collection.kind === 'artist';
    const canUploadCloud = collection.kind === 'cloud' && Boolean(onUploadCloud);
    if (onOpenPosterWall) {
      items.push({
        key: 'poster-wall',
        label: '音乐画报',
        icon: <Images className="w-[15px] h-[15px]" />,
        disabled: !songs.length,
        onClick: onOpenPosterWall,
      });
    }
    if (canUploadCloud) {
      items.push({
        key: 'upload-cloud',
        label: '上传歌曲',
        icon: <CloudUpload className="w-[15px] h-[15px]" />,
        hint: '本机音乐',
        onClick: onUploadCloud,
      });
    }
    if (onDownloadAll && collection.kind !== 'localmusic' && collection.kind !== 'downloads') {
      items.push({
        key: 'download-all',
        label: '下载当前列表',
        icon: <Download className="w-[15px] h-[15px]" />,
        hint: songs.length ? `${songs.length} 首` : undefined,
        disabled: !songs.length,
        onClick: onDownloadAll,
      });
    }
    if (isArtist) {
      if (onToggleArtistFollow) {
        items.push({
          key: 'follow-artist',
          label: artistFollowed ? '取消关注' : '关注',
          icon: artistFollowed ? <UserMinus className="w-[15px] h-[15px]" /> : <UserPlus className="w-[15px] h-[15px]" />,
          sectionLabel: '艺人',
          hint: artistFollowed ? '已关注' : undefined,
          disabled: artistFollowBusy,
          onClick: onToggleArtistFollow,
        });
      }
      if (canViewArtistAlbums && onViewArtistAlbums) {
        items.push({
          key: 'view-artist-albums',
          label: '查看专辑',
          icon: <Disc3 className="w-[15px] h-[15px]" />,
          onClick: onViewArtistAlbums,
        });
      }
    }
    if (canSave) {
      items.push({
        key: 'save',
        label: saved ? '已在资料库' : '收藏歌单',
        icon: saved ? <Check className="w-[15px] h-[15px] text-[#ff6b80]" /> : <ListPlus className="w-[15px] h-[15px]" />,
        disabled: saved,
        onClick: onSave,
      });
    }
    if (canViewArtist && onViewArtist) {
      items.push({
        key: 'view-artist',
        label: '查看歌手',
        icon: <Mic2 className="w-[15px] h-[15px]" />,
        separatorBefore: !canSave,
        onClick: onViewArtist,
      });
    }
    items.push({
      key: 'sort-default',
      label: '默认',
      icon: sortField === 'default' ? <Check className="w-[15px] h-[15px] text-[#ff6b80]" /> : <Clock className="w-[15px] h-[15px]" />,
      separatorBefore: canSave || isArtist || canUploadCloud || Boolean(onOpenPosterWall) || Boolean(onDownloadAll),
      sectionLabel: '排序',
      onClick: () => onSortFieldChange('default'),
    });
    items.push({
      key: 'sort-name',
      label: '名称',
      icon: sortField === 'name' ? <Check className="w-[15px] h-[15px] text-[#ff6b80]" /> : <ArrowDownAZ className="w-[15px] h-[15px]" />,
      onClick: () => onSortFieldChange('name'),
    });
    items.push({
      key: 'sort-artist',
      label: '艺人',
      icon: sortField === 'artist' ? <Check className="w-[15px] h-[15px] text-[#ff6b80]" /> : <UserRound className="w-[15px] h-[15px]" />,
      onClick: () => onSortFieldChange('artist'),
    });
    items.push({
      key: 'dir-asc',
      label: '升序',
      icon: sortDir === 'asc' ? <Check className="w-[15px] h-[15px] text-[#ff6b80]" /> : <ArrowUp className="w-[15px] h-[15px]" />,
      separatorBefore: true,
      onClick: () => onSortDirChange('asc'),
    });
    items.push({
      key: 'dir-desc',
      label: '降序',
      icon: sortDir === 'desc' ? <Check className="w-[15px] h-[15px] text-[#ff6b80]" /> : <ArrowDown className="w-[15px] h-[15px]" />,
      onClick: () => onSortDirChange('desc'),
    });
    return items;
  }, [
    collection.kind,
    canSave,
    saved,
    sortField,
    sortDir,
    onSave,
    onSortFieldChange,
    onSortDirChange,
    canViewArtist,
    onViewArtist,
    artistFollowed,
    artistFollowBusy,
    onToggleArtistFollow,
    canViewArtistAlbums,
    onViewArtistAlbums,
    onUploadCloud,
    onOpenPosterWall,
    onDownloadAll,
    songs.length,
  ]);

  return (
    <div ref={rootRef} className="pb-8">
      {playingInList && scrolled && (
        <div className="sticky top-5 z-30 h-0 flex justify-end -mr-1 xl:-mr-3 pointer-events-none">
          <JumpToNowPlaying compact onClick={jumpToCurrent} />
        </div>
      )}
      {/* Album-style header (macOS Music reference)：滚动时标题收进顶栏，封面（头图）按「收伞」节奏滞后折叠 */}
      <div className="relative pt-0.5 pb-6" data-hero-range="220">
        <div className="relative flex flex-col md:flex-row items-start gap-7 xl:gap-9">
          <div
            data-collection-cover
            data-vt-shared={`m:${collection.id}`}
            data-hero-art
            className={`collection-hero-art w-[200px] xl:w-[236px] aspect-square shrink-0 cover-shadow ring-1 ring-white/10 overflow-hidden ${
              heroIconSrc ? 'rounded-[22%]' : 'rounded-[14px]'
            }`}
          >
            {heroIconSrc ? (
              <img
                src={heroIconSrc}
                alt=""
                draggable={false}
                className="w-full h-full object-cover select-none"
              />
            ) : (
              <AlbumArt
                src={collection.coverUrl}
                seed={collection.id}
                className="w-full h-full"
                iconClassName="w-14 h-14"
              />
            )}
          </div>

          <div className="collection-hero-info min-w-0 flex-1 md:pb-1">
            {!isArtist && !isAlbum && (
              <div className="inline-flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-[0.16em] text-white/50">
                <Icon className="w-3.5 h-3.5" />
                {KIND_LABEL[collection.kind]}
              </div>
            )}
            <h1
              className={`text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none line-clamp-2 text-shadow-soft ${
                isArtist || isAlbum ? 'mt-0' : 'mt-2'
              }`}
            >
              {collection.title}
            </h1>
            {collection.creator && (
              <div className="flex items-center gap-2 min-w-0 text-[15px] font-semibold text-white/85 mt-2.5 tracking-[-0.01em]">
                {isAlbum && (
                  <>
                    <span className="inline-flex items-center gap-1.5 shrink-0 text-[11.5px] font-bold uppercase tracking-[0.16em] text-white/50">
                      <Icon className="w-3.5 h-3.5" />
                      专辑
                    </span>
                    <span className="shrink-0 text-white/35">·</span>
                  </>
                )}
                <span className="truncate">{collection.creator}</span>
              </div>
            )}
            {metaLine && <div className="text-[13.5px] font-medium text-white/45 mt-1 truncate">{metaLine}</div>}
            {collection.description &&
              (bioText ? (
                <div className="relative mt-3 max-w-[660px]">
                  <p
                    ref={bioRef}
                    className="text-[13.5px] text-white/50 leading-relaxed line-clamp-3"
                    data-artist-bio
                  >
                    “{bioText}”
                  </p>
                  {bioOverflow && (
                    <div className="flex justify-end mt-1.5">
                      <button
                        ref={bioBtnRef}
                        type="button"
                        onClick={() => setBioOpen((v) => !v)}
                        aria-haspopup="dialog"
                        aria-expanded={bioOpen}
                        data-artist-bio-toggle
                        className="chip h-7 px-3 text-[12px]"
                      >
                        展开
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  {bioOpen && bioText && (
                    <div
                      ref={bioPopRef}
                      role="dialog"
                      aria-label={bioLabel}
                      data-artist-bio-pop
                      className="ly-menu anim-pop absolute left-0 top-full mt-2 z-50 w-[min(560px,calc(100vw-150px))] max-h-[min(320px,50vh)] overflow-hidden rounded-[20px] flex flex-col"
                    >
                      <div className="flex items-center justify-between gap-3 pl-4 pr-3 pt-3.5 pb-2 shrink-0">
                        <span className="text-[11.5px] font-bold uppercase tracking-[0.16em] text-white/45">{bioLabel}</span>
                        <button
                          type="button"
                          onClick={() => setBioOpen(false)}
                          className="w-6 h-6 rounded-full flex items-center justify-center text-white/55 hover:text-white hover:bg-white/10 transition"
                          title="收起"
                          aria-label="收起"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="bio-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pl-4 pr-2 pb-4">
                        <p className="text-[13.5px] leading-relaxed text-white/80 whitespace-pre-line">“{bioText}”</p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[13.5px] text-white/50 mt-3 leading-relaxed line-clamp-3 max-w-[660px]">
                  “{collection.description}”
                </p>
              ))}
            <div className="flex items-center gap-3 mt-5">
              <button
                onClick={() => onPlayAll(false)}
                disabled={!songs.length}
                className="btn-accent h-11 px-7 rounded-full flex items-center gap-2 text-[14.5px] font-bold disabled:opacity-50"
              >
                <Play className="w-[17px] h-[17px] fill-current" />
                播放
              </button>
              {playingInList && !scrolled && <JumpToNowPlaying onClick={jumpToCurrent} />}
              <button
                onClick={openMenu}
                className="lg-pill lg-hover w-11 h-11 rounded-full flex items-center justify-center text-white/90 hover:text-white transition"
                title="更多选项"
                aria-haspopup="menu"
                aria-expanded={Boolean(menu)}
              >
                <MoreHorizontal className="w-[20px] h-[20px]" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Track table */}
      <div className="mt-1">
        {loading ? (
          <div className="flex flex-col gap-2 mt-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-[50px] rounded-[10px] skeleton" />
            ))}
          </div>
        ) : error ? (
          <div className="py-16 text-center">
            <div className="text-[15px] font-semibold text-white/75">{error}</div>
            <button onClick={onLoadMore} className="chip mt-4 h-9 px-5">
              重试
            </button>
          </div>
        ) : (
          <SongList
            songs={songs}
            currentSongId={currentSongId}
            isPlaying={isPlaying}
            favorites={favorites}
            onPlay={onPlaySong}
            onToggleFavorite={onToggleFavorite}
            onLoadMore={onLoadMore}
            hasMore={hasMore}
            loadingMore={loadingMore}
            showHeader
            emptyText={
              collection.kind === 'cloud'
                ? '云盘里还没有歌曲，点右上角「⋯」→「上传歌曲」上传本机音乐'
                : '这个歌单里还没有歌曲'
            }
          />
        )}
      </div>

      <ContextMenu
        open={Boolean(menu)}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        width={240}
        items={menuItems}
        onClose={() => setMenu(null)}
      />
    </div>
  );
};
