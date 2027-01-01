import React, { useEffect, useState } from 'react';
import { ChevronRight, Loader2, Play, RefreshCw, Shuffle } from 'lucide-react';
import { NewArtistAlbum, Playlist, RankRef, Song } from '../types';
import { AlbumArt } from '../components/AlbumArt';
import { SongList } from '../components/SongList';
import { MediaCard } from '../components/MediaCard';
import { PageHeader } from '../components/PageHeader';
import { NEW_SONG_TABS, type NewSongTab, type StyleBoxItem } from '../services/kugou';
import type { HomeLayoutItem, HomeModuleId } from '../services/storage';

interface HomePageProps {
  today: string;
  everyday: Song[];
  everydayLoading: boolean;
  playlists: Playlist[];
  playlistsLoading: boolean;
  ranks: RankRef[];
  ranksLoading: boolean;
  styleBoxes: StyleBoxItem[];
  styleLoading: boolean;
  vipSongs: Song[];
  vipLoading: boolean;
  layout: HomeLayoutItem[];
  currentSongId?: string;
  isPlaying: boolean;
  favorites: Set<string>;
  onPlaySong: (song: Song, list: Song[]) => void;
  onPlayAll: (songs: Song[], shuffle?: boolean) => void;
  onOpenEveryday: () => void;
  onOpenPlaylist: (playlist: Playlist) => void;
  onOpenRank: (rank: RankRef) => void;
  onOpenStyleBox: (box: StyleBoxItem) => void;
  onRefreshStyleBox: () => void;
  /** 推荐歌单：换一换（刷新一批） / 查看全部（新开一页） */
  onRefreshPlaylists: () => void;
  onOpenAllPlaylists: () => void;
  /** 新歌速递模块 */
  newSongs: Song[];
  newSongsLoading: boolean;
  newSongsTab: NewSongTab;
  newSongsError?: string;
  onNewSongsTabChange: (tab: NewSongTab) => void;
  onRefreshNewSongs: () => void;
  /** 关注艺人的新专辑（待查看） */
  newArtistAlbums: NewArtistAlbum[];
  newAlbumsChecking?: boolean;
  onOpenNewAlbum: (album: NewArtistAlbum) => void;
  onDismissNewAlbum: (albumId: string) => void;
  onDismissAllNewAlbums: () => void;
  onToggleFavorite: (song: Song) => void;
}

function formatPlayCount(n?: number) {
  if (!n) return '';
  if (n >= 100000000) return `${(n / 100000000).toFixed(1)} 亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 万`;
  return String(n);
}

const SkeletonCard: React.FC<{ overlay?: boolean }> = ({ overlay }) => (
  <div>
    <div className={`${overlay ? 'aspect-[4/3] rounded-[12px]' : 'aspect-square rounded-[12px]'} skeleton`} />
    {!overlay && (
      <>
        <div className="mt-2.5 h-3.5 w-4/5 rounded-full skeleton" />
        <div className="mt-2 h-3 w-1/2 rounded-full skeleton" />
      </>
    )}
  </div>
);

interface FeatureCard {
  key: string;
  label: string;
  title: string;
  meta: string;
  coverUrl?: string;
  coverUrls?: string[];
  seed: string;
  /** 与集合页头图共享的元素 key（m:<collection id>） */
  vtKey: string;
  onOpen: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  today,
  everyday,
  everydayLoading,
  playlists,
  playlistsLoading,
  ranks,
  ranksLoading,
  styleBoxes,
  styleLoading,
  vipSongs,
  vipLoading,
  layout,
  currentSongId,
  isPlaying,
  favorites,
  onPlaySong,
  onPlayAll,
  onOpenEveryday,
  onOpenPlaylist,
  onOpenRank,
  onOpenStyleBox,
  onRefreshStyleBox,
  onRefreshPlaylists,
  onOpenAllPlaylists,
  newSongs,
  newSongsLoading,
  newSongsTab,
  newSongsError,
  onNewSongsTabChange,
  onRefreshNewSongs,
  newArtistAlbums,
  newAlbumsChecking,
  onOpenNewAlbum,
  onDismissNewAlbum,
  onDismissAllNewAlbums,
  onToggleFavorite,
}) => {
  const totalSeconds = everyday.reduce((sum, s) => sum + (s.duration || 0), 0);
  const mins = Math.round(totalSeconds / 60);

  // 推荐歌单固定展示三行：列数随宽度变化（3 / 4 / 5 列），其余藏进「展开全部」
  const [cols, setCols] = useState(() => {
    if (typeof window === 'undefined') return 4;
    return window.innerWidth >= 1536 ? 5 : window.innerWidth >= 1024 ? 4 : 3;
  });
  useEffect(() => {
    const onResize = () => {
      const next = window.innerWidth >= 1536 ? 5 : window.innerWidth >= 1024 ? 4 : 3;
      setCols((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const playlistLimit = cols * 3;
  // 「为你精选」大卡已展示前两个推荐歌单，下方推荐歌单网格从剩下的歌单开始，避免同一歌单重复出现
  const featurePlaylists = playlists.slice(0, 2);
  const featureIds = new Set(featurePlaylists.map((p) => p.id));
  const restPlaylists = playlists.filter((p) => !featureIds.has(p.id));
  const visiblePlaylists = restPlaylists.slice(0, playlistLimit);

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 6) return '夜深了';
    if (h < 12) return '早上好';
    if (h < 18) return '下午好';
    return '晚上好';
  })();

  const dateLabel = (() => {
    const d = new Date();
    const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
    return `${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
  })();

  const heroMeta = [
    `${dateLabel}${today ? ' · 已更新' : ''}`,
    everyday.length ? `${everyday.length} 首` : '',
    mins ? `约 ${mins} 分钟` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  // 「为你精选」大卡片：每日推荐 + 推荐歌单（不足 3 张用排行榜补齐）—— 版式对齐 Apple Music 主页的三张大卡
  const features: FeatureCard[] = [
    {
      key: 'everyday',
      label: '每日推荐',
      title: `为你精选的 ${everyday.length || 30} 首歌`,
      meta: heroMeta,
      coverUrl: everyday[0]?.coverUrl,
      coverUrls: everyday[0]?.coverUrls,
      seed: everyday[0]?.id || 'everyday',
      vtKey: 'everyday',
      onOpen: onOpenEveryday,
    },
  ];
  featurePlaylists.forEach((pl) => {
    features.push({
      key: `playlist-${pl.id}`,
      label: '推荐歌单',
      title: pl.title,
      meta: `${pl.creator || '酷狗音乐'}${pl.playCount ? ` · ${formatPlayCount(pl.playCount)} 播放` : ''}`,
      coverUrl: pl.coverUrl,
      seed: pl.id,
      vtKey: pl.id,
      onOpen: () => onOpenPlaylist(pl),
    });
  });
  if (features.length < 3) {
    ranks.slice(0, 3 - features.length).forEach((rk) => {
      features.push({
        key: `rank-${rk.id}`,
        label: '排行榜',
        title: rk.title,
        meta: rk.description || '酷狗官方榜单',
        coverUrl: rk.coverUrl,
        seed: String(rk.id),
        vtKey: String(rk.rankid),
        onOpen: () => onOpenRank(rk),
      });
    });
  }

  const renderFeatured = () => (
    <section>
      <div className="flex items-end justify-between mb-3">
        <div>
          <h2 className="text-[19px] font-extrabold tracking-[-0.02em] text-white">为你精选</h2>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-4">
        {features.map((f) => {
          const isEveryday = f.key === 'everyday';
          return (
            <div
              key={f.key}
              data-vt-key={`m:${f.vtKey}`}
              data-vt-shared={`m:${f.vtKey}`}
              onClick={f.onOpen}
              className="group keep-white relative aspect-[1/0.98] rounded-[14px] overflow-hidden cursor-pointer select-none"
            >
              <AlbumArt
                src={f.coverUrl}
                fallbackSrcs={f.coverUrls}
                seed={f.seed}
                className="absolute inset-0 w-full h-full rounded-[inherit] transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                iconClassName="w-10 h-10"
              />
              <div className="absolute inset-0 transform-gpu bg-gradient-to-t from-black/85 via-black/25 to-black/10" />
              <span className="absolute top-3 left-3 h-6 px-2.5 rounded-full bg-black/40 backdrop-blur-md border border-white/10 text-[10.5px] font-semibold text-white/85 flex items-center">
                {f.label}
              </span>
              <div className="absolute inset-x-0 bottom-0 p-3.5 xl:p-4">
                <div className="text-[18px] xl:text-[21px] font-extrabold tracking-[-0.025em] leading-[1.2] text-white line-clamp-2 text-shadow-soft">
                  {f.title}
                </div>
                {f.meta && <div className="text-[11.5px] text-white/62 mt-1.5 truncate">{f.meta}</div>}
                <div className="flex items-center gap-2 mt-3">
                  {isEveryday ? (
                    <>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayAll(everyday, false);
                        }}
                        disabled={!everyday.length}
                        className="btn-accent h-8 px-3.5 rounded-full flex items-center gap-1.5 text-[12.5px] font-bold disabled:opacity-50"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        立即播放
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayAll(everyday, true);
                        }}
                        disabled={!everyday.length}
                        className="h-8 px-3 rounded-full flex items-center gap-1.5 text-[12.5px] font-semibold text-white bg-white/14 hover:bg-white/24 backdrop-blur-md transition disabled:opacity-50"
                      >
                        <Shuffle className="w-3.5 h-3.5" />
                        随机播放
                      </button>
                    </>
                  ) : (
                    <span className="h-8 px-3.5 rounded-full flex items-center gap-1.5 text-[12.5px] font-semibold text-white bg-white/14 group-hover:bg-white/24 backdrop-blur-md transition">
                      <Play className="w-3.5 h-3.5 fill-current" />
                      播放
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  const renderEveryday = () => (
    <section>
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-[19px] font-extrabold tracking-[-0.02em] text-white">今日推荐曲目</h2>
        <button
          onClick={onOpenEveryday}
          className="text-[12.5px] font-semibold text-white/45 hover:text-white transition disabled:opacity-40"
          disabled={!everyday.length}
        >
          查看全部 →
        </button>
      </div>
      {everydayLoading ? (
        <div className="flex flex-col gap-2 mt-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-[50px] rounded-[10px] skeleton" />
          ))}
        </div>
      ) : (
        <SongList
          songs={everyday.slice(0, 8)}
          currentSongId={currentSongId}
          isPlaying={isPlaying}
          favorites={favorites}
          onPlay={(s) => onPlaySong(s, everyday)}
          onToggleFavorite={onToggleFavorite}
          emptyText="暂时没有获取到每日推荐，请检查网络后重试"
        />
      )}
    </section>
  );

  const renderPlaylists = () => (
    <section>
      <div className="flex items-end justify-between mb-3">
        <div>
          <h2 className="text-[19px] font-extrabold tracking-[-0.02em] text-white">推荐歌单</h2>
          <div className="text-[12.5px] text-white/42 mt-1">来自酷狗概念版编辑与达人的精选</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onRefreshPlaylists}
            disabled={playlistsLoading}
            className="chip h-8 px-3.5 text-[12px] font-semibold disabled:opacity-50"
            title="换一批推荐歌单"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${playlistsLoading ? 'animate-spin-slow' : ''}`} />
            换一换
          </button>
          <button
            onClick={onOpenAllPlaylists}
            className="chip h-8 px-3.5 text-[12px] font-semibold"
            title="查看全部推荐歌单"
          >
            查看全部
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-4 gap-y-6">
        {playlistsLoading && playlists.length === 0
          ? Array.from({ length: cols * 2 }).map((_, i) => <SkeletonCard key={i} overlay />)
          : visiblePlaylists.map((pl) => (
              <MediaCard
                key={pl.id}
                id={pl.id}
                title={pl.title}
                subtitle={`${pl.creator || '酷狗音乐'}${pl.playCount ? ` · ${formatPlayCount(pl.playCount)} 播放` : ''}`}
                coverUrl={pl.coverUrl}
                variant="overlay"
                onOpen={() => onOpenPlaylist(pl)}
                onPlay={() => onOpenPlaylist(pl)}
              />
            ))}
      </div>
    </section>
  );

  const renderNewSongs = () => (
    <section>
      <div className="flex items-end justify-between mb-3">
        <div>
          <h2 className="text-[19px] font-extrabold tracking-[-0.02em] text-white">新歌速递</h2>
          <div className="text-[12.5px] text-white/42 mt-1">最新发行的新歌，以及你关注艺人的新专辑</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onRefreshNewSongs}
            disabled={newSongsLoading}
            className="chip h-8 px-3.5 text-[12px] font-semibold disabled:opacity-50"
            title="换一批新歌"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${newSongsLoading ? 'animate-spin-slow' : ''}`} />
            换一换
          </button>
          {newSongs.length > 0 && (
            <button
              onClick={() => onPlayAll(newSongs, false)}
              className="chip h-8 px-3.5 text-[12px] font-semibold"
              title="播放这一批新歌"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              播放全部
            </button>
          )}
        </div>
      </div>

      {/* 关注艺人的新专辑：基线比对发现的新专辑，点开进入专辑页并标为已读 */}
      {newArtistAlbums.length > 0 && (
        <div className="mb-6 rounded-[18px] border border-[#ff5b72]/20 bg-[#ff375f]/[0.07] p-3.5">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-[#ff4b66] shadow-[0_0_8px_rgba(255,75,102,0.8)] shrink-0" />
              <span className="text-[13.5px] font-bold text-white truncate">关注艺人的新专辑</span>
              <span className="text-[11.5px] font-semibold text-white/45 tabular-nums shrink-0">{newArtistAlbums.length} 张</span>
              {newAlbumsChecking && <Loader2 className="w-3.5 h-3.5 animate-spin text-white/40 shrink-0" />}
            </div>
            <button
              onClick={onDismissAllNewAlbums}
              className="text-[11.5px] font-semibold text-white/50 hover:text-white transition shrink-0"
              title="把全部新专辑标为已查看"
            >
              全部已读
            </button>
          </div>
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1">
            {newArtistAlbums.map((a) => (
              <button
                key={a.albumId}
                type="button"
                onClick={() => onOpenNewAlbum(a)}
                className="group shrink-0 w-[128px] text-left"
                title={`${a.albumName} · ${a.artistName}${a.publishDate ? ` · 发行 ${a.publishDate}` : ''}`}
              >
                <div className="relative aspect-square rounded-[12px] overflow-hidden cover-shadow">
                  <AlbumArt
                    src={a.coverUrl}
                    seed={a.albumId}
                    className="w-full h-full rounded-[inherit] transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                    iconClassName="w-8 h-8"
                  />
                  {a.publishDate && (
                    <span className="absolute left-1.5 top-1.5 text-[9.5px] font-bold px-1.5 py-0.5 rounded-full bg-black/50 backdrop-blur-md text-white/90">
                      {a.publishDate.slice(5, 10).replace('-', '.')}
                    </span>
                  )}
                  <span className="absolute right-1.5 top-1.5 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-[#ff375f] text-white shadow">
                    NEW
                  </span>
                </div>
                <div className="mt-2 text-[12.5px] font-semibold text-white/90 group-hover:text-white truncate transition-colors">
                  {a.albumName}
                </div>
                <div className="text-[11px] text-white/42 truncate mt-0.5">
                  {a.artistName}
                  {a.songCount ? ` · ${a.songCount} 首` : ''}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 新歌分类 Tab */}
      <div className="flex items-center gap-1.5 mb-3.5">
        {NEW_SONG_TABS.map((t) => {
          const active = newSongsTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onNewSongsTabChange(t.id)}
              className={`h-7 px-3 rounded-full text-[11.5px] font-semibold transition ${
                active
                  ? 'bg-white text-[#0a0a0c] shadow-[0_4px_12px_rgba(0,0,0,0.25)]'
                  : 'bg-white/[0.06] text-white/60 hover:bg-white/[0.12] hover:text-white border border-white/10'
              }`}
            >
              {t.label}
            </button>
          );
        })}
        <span className="ml-1 text-[11px] font-medium text-white/32">每天更新</span>
      </div>

      <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-x-4 gap-y-6">
        {newSongsLoading && newSongs.length === 0 ? (
          Array.from({ length: cols * 2 }).map((_, i) => <SkeletonCard key={i} overlay />)
        ) : newSongsError && newSongs.length === 0 ? (
          <div className="col-span-full lg-soft rounded-[18px] px-5 py-6 text-[12.5px] text-white/45 flex items-center justify-between gap-4">
            <span>暂时没有获取到新歌：{newSongsError}</span>
            <button onClick={onRefreshNewSongs} className="chip h-8 px-3.5 text-[12px] font-semibold shrink-0">
              <RefreshCw className="w-3.5 h-3.5" />
              重试
            </button>
          </div>
        ) : newSongs.length === 0 ? (
          <div className="col-span-full lg-soft rounded-[18px] px-5 py-6 text-[12.5px] text-white/45">
            暂时没有获取到新歌，点「换一换」再试试。
          </div>
        ) : (
          newSongs.map((song) => (
            <MediaCard
              key={song.id}
              id={song.id}
              title={song.title}
              subtitle={song.artist}
              coverUrl={song.coverUrl}
              badge="新歌"
              variant="overlay"
              onOpen={() => onPlaySong(song, newSongs)}
              onPlay={() => onPlaySong(song, newSongs)}
            />
          ))
        )}
      </div>
    </section>
  );

  const renderRanks = () => (
    <section>
      <div className="flex items-end justify-between mb-3">
        <div>
          <h2 className="text-[19px] font-extrabold tracking-[-0.02em] text-white">排行榜</h2>
          <div className="text-[12.5px] text-white/42 mt-1">酷狗官方实时榜单，每日更新</div>
        </div>
      </div>
      <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-4 gap-y-6">
        {ranksLoading && ranks.length === 0
          ? Array.from({ length: 5 }).map((_, i) => <SkeletonCard key={i} overlay />)
          : ranks.slice(0, 5).map((rk) => (
              <MediaCard
                key={String(rk.id)}
                id={String(rk.id)}
                vtKey={String(rk.rankid)}
                title={rk.title}
                subtitle={rk.description || '酷狗官方榜单'}
                coverUrl={rk.coverUrl}
                badge="TOP 榜"
                variant="overlay"
                onOpen={() => onOpenRank(rk)}
                onPlay={() => onOpenRank(rk)}
              />
            ))}
      </div>
    </section>
  );

  const renderStyleBox = () => (
    <section>
      <div className="flex items-end justify-between mb-3">
        <div>
          <h2 className="text-[19px] font-extrabold tracking-[-0.02em] text-white">曲风盲盒</h2>
          <div className="text-[12.5px] text-white/42 mt-1">随机拆开一种曲风，遇见意想不到的心动</div>
        </div>
        <button
          onClick={onRefreshStyleBox}
          disabled={styleLoading}
          className="chip h-8 px-3.5 text-[12px] font-semibold disabled:opacity-50"
          title="换一批曲风盲盒"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${styleLoading ? 'animate-spin-slow' : ''}`} />
          换一批
        </button>
      </div>
      {styleLoading && styleBoxes.length === 0 ? (
        <div className="grid grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <SkeletonCard key={i} overlay />
          ))}
        </div>
      ) : styleBoxes.length === 0 ? (
        <div className="lg-soft rounded-[18px] px-5 py-6 text-[12.5px] text-white/45">暂时没有获取到曲风盲盒，点「换一批」再试试。</div>
      ) : (
        <div className="grid grid-cols-3 gap-4">
          {styleBoxes.map((box) => (
            <MediaCard
              key={box.id}
              id={`style-${box.id}`}
              vtKey={box.id}
              title={box.title}
              subtitle={box.desc || `${box.songs.length} 首歌曲`}
              coverUrl={box.coverUrl}
              badge="曲风盲盒"
              variant="overlay"
              onOpen={() => onOpenStyleBox(box)}
            />
          ))}
        </div>
      )}
    </section>
  );

  const renderVip = () => (
    <section>
      <div className="flex items-end justify-between mb-3">
        <div>
          <h2 className="text-[19px] font-extrabold tracking-[-0.02em] text-white">VIP专属推荐</h2>
          <div className="text-[12.5px] text-white/42 mt-1">酷狗概念版 VIP 专享好歌</div>
        </div>
        {vipSongs.length > 0 && (
          <button
            onClick={() => onPlayAll(vipSongs, false)}
            className="text-[12.5px] font-semibold text-white/55 hover:text-white transition flex items-center gap-1 shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            播放全部
          </button>
        )}
      </div>
      <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-4 gap-y-6">
        {vipLoading && vipSongs.length === 0 ? (
          Array.from({ length: 5 }).map((_, i) => <SkeletonCard key={i} overlay />)
        ) : vipSongs.length === 0 ? (
          <div className="col-span-full lg-soft rounded-[18px] px-5 py-6 text-[12.5px] text-white/45">暂时没有获取到 VIP 专属推荐，稍后再试。</div>
        ) : (
          vipSongs.slice(0, 10).map((song) => (
            <MediaCard
              key={song.id}
              id={song.id}
              title={song.title}
              subtitle={song.artist}
              coverUrl={song.coverUrl}
              badge="VIP"
              variant="overlay"
              onOpen={() => onPlaySong(song, vipSongs)}
              onPlay={() => onPlaySong(song, vipSongs)}
            />
          ))
        )}
      </div>
    </section>
  );

  const renderModule = (id: HomeModuleId): React.ReactNode => {
    switch (id) {
      case 'featured':
        return renderFeatured();
      case 'everyday':
        return renderEveryday();
      case 'playlists':
        return renderPlaylists();
      case 'newsongs':
        return renderNewSongs();
      case 'ranks':
        return renderRanks();
      case 'stylebox':
        return renderStyleBox();
      case 'vip':
        return renderVip();
      default:
        return null;
    }
  };

  const visibleModules = layout.filter((m) => m.visible);

  return (
    <div className="pb-8">
      <PageHeader title="主页" subtitle={`${greeting} · ${dateLabel}`} />

      {visibleModules.map((m, idx) => (
        <div key={m.id} className={idx === 0 ? '' : 'mt-9'}>
          {renderModule(m.id)}
        </div>
      ))}
    </div>
  );
};
