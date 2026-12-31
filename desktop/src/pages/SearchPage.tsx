import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Clock, Disc3, Flame, Loader2, Music2, Search, UserRound, X } from 'lucide-react';
import { Song } from '../types';
import { SongList } from '../components/SongList';
import { fetchSearchSuggestions } from '../services/kugou';
import type { SearchAlbum, SearchArtist } from '../services/kugou';
import { Overlay } from '../components/Overlay';
import { AlbumArt } from '../components/AlbumArt';
import { MediaCard } from '../components/MediaCard';
import { PageHeader } from '../components/PageHeader';

export type SearchTab = 'song' | 'artist' | 'album';

interface SearchPageProps {
  query: string;
  keyword: string;
  onQueryChange: (v: string) => void;
  onSubmit: (kw?: string) => void;
  results: Song[];
  total: number;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error?: string;
  hotWords: string[];
  history: string[];
  onClearHistory: () => void;
  onLoadMore: () => void;
  currentSongId?: string;
  isPlaying: boolean;
  favorites: Set<string>;
  onPlaySong: (song: Song) => void;
  onToggleFavorite: (song: Song) => void;
  /** 搜索结果 歌曲 / 艺人 / 专辑 三个标签 */
  tab: SearchTab;
  onTabChange: (tab: SearchTab) => void;
  artists: SearchArtist[];
  artistsTotal: number;
  artistsLoading: boolean;
  artistsLoadingMore: boolean;
  artistsHasMore: boolean;
  artistsError?: string;
  onLoadMoreArtists: () => void;
  albums: SearchAlbum[];
  albumsTotal: number;
  albumsLoading: boolean;
  albumsLoadingMore: boolean;
  albumsHasMore: boolean;
  albumsError?: string;
  onLoadMoreAlbums: () => void;
  onOpenArtist: (artist: SearchArtist) => void;
  onOpenAlbum: (album: SearchAlbum) => void;
}

export const SearchPage: React.FC<SearchPageProps> = ({
  query,
  keyword,
  onQueryChange,
  onSubmit,
  results,
  total,
  loading,
  loadingMore,
  hasMore,
  error,
  hotWords,
  history,
  onClearHistory,
  onLoadMore,
  currentSongId,
  isPlaying,
  favorites,
  onPlaySong,
  onToggleFavorite,
  tab,
  onTabChange,
  artists,
  artistsTotal,
  artistsLoading,
  artistsLoadingMore,
  artistsHasMore,
  artistsError,
  onLoadMoreArtists,
  albums,
  albumsTotal,
  albumsLoading,
  albumsLoadingMore,
  albumsHasMore,
  albumsError,
  onLoadMoreAlbums,
  onOpenArtist,
  onOpenAlbum,
}) => {
  const [focused, setFocused] = useState(false);
  // 默认不弹出联想：只有用户主动在输入框里输入时才显示，避免进入 / 返回搜索页自动弹出遮挡内容
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [remote, setRemote] = useState<string[]>([]);
  const [remoteFor, setRemoteFor] = useState('');

  // 输入时防抖拉取酷狗搜索联想词
  useEffect(() => {
    const q = query.trim();
    if (!q || !focused || !suggestOpen) {
      setRemote([]);
      setRemoteFor('');
      return;
    }
    let cancelled = false;
    const id = window.setTimeout(async () => {
      const list = await fetchSearchSuggestions(q);
      if (!cancelled) {
        setRemote(list);
        setRemoteFor(q);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [query, focused, suggestOpen]);

  // 接口暂时没结果时，用历史 / 热搜里包含当前输入的词兜底
  const localFallback = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const w of [...history, ...hotWords]) {
      const key = w.toLowerCase();
      if (key === q || !key.includes(q) || seen.has(w)) continue;
      seen.add(w);
      out.push(w);
      if (out.length >= 6) break;
    }
    return out;
  }, [query, history, hotWords]);

  // 只采用与当前输入匹配的远端结果，避免防抖期间短暂展示上一个关键词的旧词条
  const freshRemote = query.trim() && remoteFor === query.trim() ? remote : [];
  const words = freshRemote.length ? freshRemote : localFallback;
  const showSuggest = focused && suggestOpen && words.length > 0;

  // 下拉联想挂在顶层的弹层宿主里（fixed 定位跟随搜索框），这样菜单自身能把与它重叠的背景模糊掉
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [menuRect, setMenuRect] = useState<{ left: number; top: number; width: number } | null>(null);
  useLayoutEffect(() => {
    if (!showSuggest) return;
    const update = () => {
      const r = boxRef.current?.getBoundingClientRect();
      if (!r) return;
      setMenuRect({ left: r.left, top: r.bottom + 8, width: r.width });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [showSuggest]);

  const pick = (w: string) => {
    onQueryChange(w);
    onSubmit(w);
    setSuggestOpen(false);
    setFocused(false);
    setActiveIdx(-1);
    setRemote([]);
  };

  return (
    <div className="pb-8">
      <PageHeader title="搜索" subtitle="搜索歌曲、艺人、专辑与歌单" />

      {/* Search field + suggestions */}
      <div ref={boxRef} className="relative">
        <div
          className={`glass-input h-[56px] rounded-[22px] px-5 flex items-center gap-3 transition-all ${
            focused ? 'ring-4 ring-white/10' : ''
          }`}
        >
          <Search className="w-[21px] h-[21px] text-white/50 shrink-0" />
          <input
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value);
              setSuggestOpen(true);
              setActiveIdx(-1);
            }}
            onFocus={() => {
              // 只记录聚焦，不主动弹出联想；用户继续输入时再显示
              setFocused(true);
            }}
            onBlur={() => {
              window.setTimeout(() => {
                setFocused(false);
                setActiveIdx(-1);
              }, 140);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && showSuggest) {
                e.preventDefault();
                setActiveIdx((i) => Math.min(words.length - 1, i + 1));
              } else if (e.key === 'ArrowUp' && showSuggest) {
                e.preventDefault();
                setActiveIdx((i) => Math.max(-1, i - 1));
              } else if (e.key === 'Escape') {
                setSuggestOpen(false);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const chosen = showSuggest && activeIdx >= 0 ? words[activeIdx] : '';
                if (chosen) pick(chosen);
                else {
                  setSuggestOpen(false);
                  onSubmit();
                }
              }
            }}
            placeholder="搜索歌曲、歌手、专辑"
            spellCheck={false}
            className="flex-1 min-w-0 bg-transparent outline-none text-[17px] font-semibold text-white placeholder:text-white/35 placeholder:font-medium"
          />
          {query && (
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onQueryChange('');
                setRemote([]);
                setActiveIdx(-1);
              }}
              className="icon-btn w-8 h-8 shrink-0"
              title="清空"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setSuggestOpen(false);
              onSubmit();
            }}
            disabled={!query.trim()}
            className="btn-accent h-9 px-5 rounded-full text-[13.5px] font-bold disabled:opacity-40 shrink-0"
          >
            搜索
          </button>
        </div>

        {showSuggest && menuRect && (
          <Overlay>
          <div
            className="ly-menu fixed z-30 rounded-[20px] p-2 anim-pop"
            style={{ left: menuRect.left, top: menuRect.top, width: menuRect.width }}
          >
            <div className="px-3 pt-1.5 pb-1 text-[11.5px] font-semibold text-white/45">联想搜索</div>
            {words.map((w, i) => (
              <button
                key={w}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(w)}
                className={`w-full h-10 px-3 rounded-[12px] flex items-center gap-2.5 text-left transition ${
                  i === activeIdx ? 'bg-white/14 text-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Search className="w-[15px] h-[15px] text-white/40 shrink-0" />
                <span className="text-[14px] font-semibold truncate">{w}</span>
                <span className="ml-auto text-[11px] font-medium text-white/30 shrink-0">搜索</span>
              </button>
            ))}
          </div>
          </Overlay>
        )}
      </div>

      {/* 输入框清空后（或仅剩空白）回到「最近搜索 / 热门搜索」首页，不再停留在旧关键词的结果上 */}
      {!keyword || !query.trim() ? (
        <>
          {history.length > 0 && (
            <section className="mt-8">
              <div className="flex items-center justify-between mb-3 px-1">
                <div className="flex items-center gap-2 text-[19px] font-extrabold tracking-[-0.02em]">
                  <Clock className="w-[18px] h-[18px] text-white/50" />
                  最近搜索
                </div>
                <button onClick={onClearHistory} className="text-[12.5px] font-semibold text-white/45 hover:text-white transition">
                  清空
                </button>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {history.map((h) => (
                  <button key={h} onClick={() => onSubmit(h)} className="lg-pill lg-hover h-10 px-4 rounded-full text-[13.5px] font-semibold text-white/80 hover:text-white">
                    {h}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="mt-8">
            <div className="flex items-center gap-2 mb-4 px-1">
              <Flame className="w-5 h-5 text-[#ff6b3d]" />
              <div className="text-[21px] font-extrabold tracking-[-0.02em]">热门搜索</div>
            </div>
            {hotWords.length === 0 ? (
              <div className="text-[13.5px] text-white/40">正在获取热搜…</div>
            ) : (
              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                {hotWords.map((w, i) => (
                  <button
                    key={w}
                    onClick={() => onSubmit(w)}
                    className="group flex items-center gap-3.5 h-[46px] px-3 rounded-[14px] row-hover text-left"
                  >
                    <span
                      className={`w-6 text-[17px] font-extrabold italic tabular-nums ${
                        i < 3 ? 'text-[#ff5068]' : 'text-white/30'
                      }`}
                    >
                      {i + 1}
                    </span>
                    <span className="text-[15px] font-semibold text-white/85 group-hover:text-white truncate">{w}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      ) : (
        <section className="mt-7">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-2 px-1">
            <div>
              <div className="text-[21px] font-extrabold tracking-[-0.02em]">
                「{keyword}」的搜索结果
              </div>
              <div className="text-[13px] text-white/45 mt-1">
                {tab === 'song'
                  ? loading
                    ? '正在搜索…'
                    : `共 ${total || results.length} 首歌曲`
                  : tab === 'artist'
                    ? artistsLoading && artists.length === 0
                      ? '正在搜索艺人…'
                      : `共 ${artistsTotal || artists.length} 位艺人`
                    : albumsLoading && albums.length === 0
                      ? '正在搜索专辑…'
                      : `共 ${albumsTotal || albums.length} 张专辑`}
              </div>
            </div>
            <div className="flex items-center gap-2" role="tablist" aria-label="搜索结果类型">
              {(
                [
                  { key: 'song', label: '歌曲', icon: Music2 },
                  { key: 'artist', label: '艺人', icon: UserRound },
                  { key: 'album', label: '专辑', icon: Disc3 },
                ] as const
              ).map(({ key, label, icon: Icon }) => {
                const active = tab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-search-tab={key}
                    onClick={() => onTabChange(key)}
                    className={`h-9 px-4 rounded-full flex items-center gap-1.5 text-[13px] font-bold transition ${
                      active
                        ? 'btn-accent'
                        : 'lg-pill lg-hover text-white/70 hover:text-white'
                    }`}
                  >
                    <Icon className="w-[15px] h-[15px]" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {tab === 'song' ? (
            loading ? (
              <div className="flex flex-col gap-2 mt-3">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-[60px] rounded-[16px] skeleton" />
                ))}
              </div>
            ) : error ? (
              <div className="py-16 text-center">
                <div className="text-[15px] font-semibold text-white/75">{error}</div>
                <button onClick={() => onSubmit()} className="chip mt-4 h-9 px-5">
                  重试
                </button>
              </div>
            ) : (
              <SongList
                songs={results}
                currentSongId={currentSongId}
                isPlaying={isPlaying}
                favorites={favorites}
                onPlay={(s) => onPlaySong(s)}
                onToggleFavorite={onToggleFavorite}
                onLoadMore={onLoadMore}
                hasMore={hasMore}
                loadingMore={loadingMore}
                emptyText={`没有找到与「${keyword}」相关的歌曲，换个关键词试试`}
              />
            )
          ) : tab === 'artist' ? (
            artistsLoading && artists.length === 0 ? (
              <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-6 2xl:grid-cols-8 gap-x-5 gap-y-7 mt-4">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="flex flex-col items-center">
                    <div className="w-full aspect-square rounded-full skeleton" />
                    <div className="mt-3 h-3 w-3/5 rounded-full skeleton" />
                  </div>
                ))}
              </div>
            ) : artistsError && artists.length === 0 ? (
              <div className="py-16 text-center">
                <div className="text-[15px] font-semibold text-white/75">{artistsError}</div>
                <button onClick={() => onSubmit()} className="chip mt-4 h-9 px-5">
                  重试
                </button>
              </div>
            ) : artists.length === 0 ? (
              <div className="mt-4 lg-soft rounded-[18px] px-5 py-10 text-center text-[13px] text-white/45">
                没有找到与「{keyword}」相关的艺人，换个关键词试试
              </div>
            ) : (
              <>
                <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-6 2xl:grid-cols-8 gap-x-5 gap-y-7 mt-4">
                  {artists.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onOpenArtist(a)}
                      data-vt-key={`m:artist-${a.id}`}
                      className="group flex flex-col items-center text-center min-w-0"
                      title={a.name}
                    >
                      <div
                        data-vt-shared={`m:artist-${a.id}`}
                        className="w-full aspect-square rounded-full overflow-hidden ring-1 ring-white/15 group-hover:ring-white/40 transition cover-shadow"
                      >
                        <AlbumArt
                          src={a.avatar}
                          seed={`artist-${a.id}`}
                          className="w-full h-full rounded-full"
                          iconClassName="w-8 h-8"
                        />
                      </div>
                      <div className="mt-3 w-full text-[13px] font-semibold text-white/85 group-hover:text-white truncate transition-colors">
                        {a.name}
                      </div>
                      <div className="mt-0.5 text-[10.5px] font-medium text-white/38">
                        {a.songCount ? `歌手 · ${a.songCount} 首` : '歌手'}
                      </div>
                    </button>
                  ))}
                </div>
                {(artistsHasMore || artistsLoadingMore) && (
                  <div className="mt-7 flex justify-center">
                    <button
                      onClick={onLoadMoreArtists}
                      disabled={artistsLoadingMore}
                      className="chip h-9 px-5 text-[12.5px] font-semibold disabled:opacity-50"
                    >
                      {artistsLoadingMore ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          加载中…
                        </>
                      ) : (
                        '加载更多艺人'
                      )}
                    </button>
                  </div>
                )}
              </>
            )
          ) : albumsLoading && albums.length === 0 ? (
            <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-5 gap-y-7 mt-4">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i}>
                  <div className="aspect-square rounded-[12px] skeleton" />
                  <div className="mt-3 h-4 w-4/5 rounded-full skeleton" />
                  <div className="mt-2 h-3 w-1/2 rounded-full skeleton" />
                </div>
              ))}
            </div>
          ) : albumsError && albums.length === 0 ? (
            <div className="py-16 text-center">
              <div className="text-[15px] font-semibold text-white/75">{albumsError}</div>
              <button onClick={() => onSubmit()} className="chip mt-4 h-9 px-5">
                重试
              </button>
            </div>
          ) : albums.length === 0 ? (
            <div className="mt-4 lg-soft rounded-[18px] px-5 py-10 text-center text-[13px] text-white/45">
              没有找到与「{keyword}」相关的专辑，换个关键词试试
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-5 gap-y-7 mt-4">
                {albums.map((al) => (
                  <MediaCard
                    key={al.id}
                    id={al.id}
                    vtKey={`album-${al.id}`}
                    title={al.name}
                    subtitle={[al.artist, al.publishDate].filter(Boolean).join(' · ')}
                    coverUrl={al.coverUrl}
                    onOpen={() => onOpenAlbum(al)}
                    onPlay={() => onOpenAlbum(al)}
                  />
                ))}
              </div>
              {(albumsHasMore || albumsLoadingMore) && (
                <div className="mt-7 flex justify-center">
                  <button
                    onClick={onLoadMoreAlbums}
                    disabled={albumsLoadingMore}
                    className="chip h-9 px-5 text-[12.5px] font-semibold disabled:opacity-50"
                  >
                    {albumsLoadingMore ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        加载中…
                      </>
                    ) : (
                      '加载更多专辑'
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
};
