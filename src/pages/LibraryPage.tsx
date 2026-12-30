import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock3,
  Cloud,
  HardDrive,
  Library,
  LogIn,
  Play,
  RefreshCw,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { NewArtistAlbum, Playlist, Song, UserProfile } from '../types';
import { AlbumArt } from '../components/AlbumArt';
import { MediaCard } from '../components/MediaCard';
import type { FollowedArtist } from '../services/kugou';

interface LibraryPageProps {
  user: UserProfile | null;
  playlists: Playlist[];
  playlistsLoading: boolean;
  recent: Song[];
  cloudSongs: Song[];
  cloudLoading: boolean;
  cloudMeta?: { usedSize?: number; maxSize?: number } | null;
  followedArtists: FollowedArtist[];
  artistsLoading: boolean;
  /** 本地音乐（默认扫描结果） */
  localMusicCount: number;
  localMusicLoading?: boolean;
  onOpenLocalMusic: () => void;
  /** 关注的艺人新发行的专辑 */
  newAlbums: NewArtistAlbum[];
  newAlbumsChecking?: boolean;
  onOpenNewAlbum: (album: NewArtistAlbum) => void;
  onDismissAllNewAlbums: () => void;
  onOpenLogin: () => void;
  onRefreshPlaylists: () => void;
  onOpenPlaylist: (playlist: Playlist) => void;
  onOpenRecent: () => void;
  onOpenCloud: () => void;
  onOpenArtists: () => void;
  onOpenArtist: (artist: FollowedArtist) => void;
}

function formatBytes(n?: number) {
  if (!n || !Number.isFinite(n)) return '';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(0)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

/** 可折叠分组标题（参考截图的箭头 + 名称 + 数量样式，材质与 Motify 保持一致） */
const GroupHeader: React.FC<{
  open: boolean;
  onToggle: () => void;
  title: string;
  count?: number;
  right?: React.ReactNode;
}> = ({ open, onToggle, title, count, right }) => (
  <div className="flex items-center justify-between gap-3 mb-4 px-1">
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="group flex items-center gap-2 text-left min-w-0"
    >
      <span className="w-6 h-6 rounded-full flex items-center justify-center text-white/45 group-hover:text-white group-hover:bg-white/10 transition">
        <ChevronDown className={`w-[18px] h-[18px] transition-transform duration-200 ${open ? '' : '-rotate-90'}`} />
      </span>
      <h3 className="text-[20px] font-extrabold tracking-[-0.02em] text-white truncate">{title}</h3>
      {count !== undefined && (
        <span className="text-[13px] font-semibold text-white/35 tabular-nums mt-0.5">{count}</span>
      )}
    </button>
    {right}
  </div>
);

export const LibraryPage: React.FC<LibraryPageProps> = ({
  user,
  playlists,
  playlistsLoading,
  recent,
  cloudSongs,
  cloudLoading,
  cloudMeta,
  followedArtists,
  artistsLoading,
  localMusicCount,
  localMusicLoading,
  onOpenLocalMusic,
  newAlbums,
  newAlbumsChecking,
  onOpenNewAlbum,
  onDismissAllNewAlbums,
  onOpenLogin,
  onRefreshPlaylists,
  onOpenPlaylist,
  onOpenRecent,
  onOpenCloud,
  onOpenArtists,
  onOpenArtist,
}) => {
  const [openPlaylists, setOpenPlaylists] = useState(true);
  const [openCloud, setOpenCloud] = useState(true);
  const recentCover = recent[0]?.coverUrl;
  const usedLabel = formatBytes(cloudMeta?.usedSize);
  const maxLabel = formatBytes(cloudMeta?.maxSize);
  const cloudCount = cloudSongs.length;
  const libraryTotal = (user ? cloudCount : 0) + localMusicCount;

  // 私人乐库：云盘歌曲 + 本地音乐（均可折叠；未登录时只显示本地音乐）
  const privateLibrarySection = (
    <section className="mt-8">
      <GroupHeader
        open={openCloud}
        onToggle={() => setOpenCloud((v) => !v)}
        title="私人乐库"
        count={libraryTotal}
        right={
          <span className="text-[11.5px] font-medium text-white/32 hidden sm:inline">
            {usedLabel && maxLabel ? `云盘已用 ${usedLabel} / ${maxLabel}` : user ? '酷狗云盘 · 本机音乐' : '本机音乐'}
          </span>
        }
      />
      {openCloud && (
        <div className="flex flex-col gap-3" data-private-library>
          {user && cloudLoading && cloudCount === 0 ? (
            <div className="lg-inset rounded-[20px] p-4 flex items-center gap-4">
              <div className="w-[68px] h-[68px] rounded-[16px] skeleton shrink-0" />
              <div className="flex-1">
                <div className="h-4 w-28 rounded-full skeleton" />
                <div className="mt-2.5 h-3 w-44 rounded-full skeleton" />
              </div>
            </div>
          ) : user ? (
            <button
              type="button"
              onClick={onOpenCloud}
              className="group w-full lg-inset rounded-[20px] p-4 flex items-center gap-4 text-left hover:bg-white/[0.05] transition"
              data-library-cloud-card
            >
              <div className="w-[68px] h-[68px] rounded-[16px] shrink-0 bg-gradient-to-br from-[#4f8df7] via-[#5e63e8] to-[#8b5cf6] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_10px_24px_rgba(94,99,232,0.32)]">
                <Cloud className="w-8 h-8 text-white" strokeWidth={2.1} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/40">云盘</div>
                <div className="mt-1 text-[17px] font-extrabold tracking-[-0.02em] text-white">云盘歌曲</div>
                <div className="mt-1.5 text-[12.5px] font-medium text-white/45 truncate">
                  {cloudCount > 0
                    ? `${cloudCount} 首歌曲${usedLabel ? ` · 已用 ${usedLabel}` : ''}`
                    : '云盘里还没有音乐，可在酷狗概念版上传本地歌曲'}
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-white/30 group-hover:text-white/70 transition shrink-0" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={onOpenLocalMusic}
            className="group w-full lg-inset rounded-[20px] p-4 flex items-center gap-4 text-left hover:bg-white/[0.05] transition"
            data-library-local-card
          >
            <div className="w-[68px] h-[68px] rounded-[16px] shrink-0 bg-gradient-to-br from-[#f59e0b] via-[#f97316] to-[#ef4444] flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_10px_24px_rgba(239,68,68,0.3)]">
              <HardDrive className="w-8 h-8 text-white" strokeWidth={2.1} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/40">本机</div>
              <div className="mt-1 text-[17px] font-extrabold tracking-[-0.02em] text-white">本地音乐</div>
              <div className="mt-1.5 text-[12.5px] font-medium text-white/45 truncate">
                {localMusicLoading && localMusicCount === 0
                  ? '正在扫描本机音乐…'
                  : localMusicCount > 0
                    ? `${localMusicCount} 首歌曲 · 音乐、下载目录与自定义文件夹`
                    : '扫描这台电脑里的歌曲，支持 mp3 / flac / wav / m4a 等'}
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-white/30 group-hover:text-white/70 transition shrink-0" />
          </button>
        </div>
      )}
    </section>
  );

  return (
    <div className="pb-8 anim-fade-up">
      <div className="pt-0.5 pb-6 flex items-end justify-between gap-6">
        <div>
          <div className="flex items-center gap-3">
            {/* 与左侧栏「资料库」入口保持完全一致：同一枚 Library 图标、同样的紫色底块 */}
            <div className="w-11 h-11 rounded-[13px] shrink-0 flex items-center justify-center bg-[#5e63e8]">
              <Library className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none text-white">资料库</h1>
          </div>
          <div className="text-[12.5px] font-medium text-white/45 mt-2.5">
            {user ? `${user.nickname} 的歌单、云盘与最近播放` : '登录后同步你的酷狗概念版歌单'}
          </div>
        </div>
        {user && (
          <button
            onClick={onRefreshPlaylists}
            disabled={playlistsLoading || cloudLoading}
            className="chip h-9 px-4 mb-0.5 disabled:opacity-60"
            title="重新同步歌单、云盘与关注"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${playlistsLoading || cloudLoading ? 'animate-spin-slow' : ''}`}
            />
            {playlistsLoading || cloudLoading ? '刷新中…' : '刷新'}
          </button>
        )}
      </div>

      {!user ? (
        <>
        <div className="mt-2 lg lg-edge rounded-[30px] p-10 flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-[22px] bg-gradient-to-br from-[#ff5a6e] to-[#e01b45] flex items-center justify-center shadow-[0_12px_30px_rgba(250,45,72,0.4)]">
            <LogIn className="w-7 h-7 text-white" />
          </div>
          <div className="text-[24px] font-extrabold tracking-[-0.02em] mt-5">登录酷狗概念版，同步你的音乐资料库</div>
          <div className="text-[13.5px] text-white/50 mt-2.5 max-w-[440px] leading-relaxed">
            登录后即可同步「我喜欢」、自建歌单与收藏，同时解锁歌曲播放与高品质音质。
          </div>
          <button onClick={onOpenLogin} className="btn-accent h-11 px-7 rounded-full text-[14.5px] font-bold mt-6">
            立即登录
          </button>
        </div>
          {privateLibrarySection}
        </>
      ) : (
        <>
          {/* 最近播放：歌单入口，点开像歌单一样在右侧展开 */}
          <section>
            <button
              type="button"
              onClick={onOpenRecent}
              className="group w-full lg-inset rounded-[20px] p-4 flex items-center gap-4 text-left hover:bg-white/[0.05] transition"
            >
              <div className="relative w-[84px] h-[84px] rounded-[14px] overflow-hidden ring-1 ring-white/10 cover-shadow shrink-0">
                <AlbumArt
                  src={recentCover}
                  fallbackSrcs={recent[0]?.coverUrls}
                  seed="library-recent"
                  className="w-full h-full"
                  iconClassName="w-8 h-8"
                />
                <span className="absolute right-2 bottom-2 w-7 h-7 rounded-full bg-black/45 backdrop-blur-md border border-white/15 flex items-center justify-center text-white">
                  <Play className="w-3.5 h-3.5 fill-current translate-x-[1px]" />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/40">播放列表</div>
                <div className="mt-1 text-[19px] font-extrabold tracking-[-0.02em] text-white">最近播放</div>
                <div className="mt-1.5 text-[12.5px] font-medium text-white/45 truncate">
                  {recent.length > 0
                    ? `最近听过的 ${recent.length} 首歌曲 · 按播放时间排序`
                    : '还没有播放记录，播放任意歌曲就会出现在这里'}
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-white/30 group-hover:text-white/70 transition shrink-0" />
            </button>
          </section>

          {/* 我创建的歌单（可折叠） */}
          <section className="mt-8">
            <GroupHeader
              open={openPlaylists}
              onToggle={() => setOpenPlaylists((v) => !v)}
              title="我创建的歌单"
              count={playlists.length}
              right={
                <span className="text-[11.5px] font-medium text-white/32 hidden sm:inline">
                  {playlistsLoading ? '正在同步…' : '来自酷狗概念版账号'}
                </span>
              }
            />
            {openPlaylists &&
              (playlistsLoading && playlists.length === 0 ? (
                <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-5 gap-y-7">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i}>
                      <div className="aspect-square rounded-[22px] skeleton" />
                      <div className="mt-3 h-4 w-4/5 rounded-full skeleton" />
                    </div>
                  ))}
                </div>
              ) : playlists.length === 0 ? (
                <div className="lg-soft rounded-[24px] p-8 text-center text-[13.5px] text-white/45">
                  没有获取到歌单，试试点击右上角「刷新」，或在酷狗概念版 App 中创建歌单。
                </div>
              ) : (
                <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-5 gap-y-7">
                  {playlists.map((pl) => (
                    <MediaCard
                      key={pl.id}
                      id={pl.id}
                      title={pl.title}
                      subtitle={`${pl.count ? `${pl.count} 首` : '歌单'}${pl.creator ? ` · ${pl.creator}` : ''}`}
                      coverUrl={pl.coverUrl}
                      onOpen={() => onOpenPlaylist(pl)}
                      onPlay={() => onOpenPlaylist(pl)}
                    />
                  ))}
                </div>
              ))}
          </section>

          {privateLibrarySection}

          {/* 关注的艺人：一行圆形头像 + 展开全部 */}
          <section className="mt-8">
            <div className="flex items-center justify-between gap-3 mb-4 px-1">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-[20px] font-extrabold tracking-[-0.02em] text-white">关注的艺人</h3>
                <span className="text-[13px] font-semibold text-white/35 tabular-nums mt-0.5">{followedArtists.length}</span>
                {newAlbums.length > 0 && (
                  <span
                    className="ml-1 inline-flex items-center gap-1.5 h-6 pl-2 pr-2.5 rounded-full bg-[#ff3b5c]/16 border border-[#ff3b5c]/35 text-[11px] font-bold text-[#ff8a9b] shrink-0"
                    data-library-new-albums-badge
                  >
                    <span className="w-[6px] h-[6px] rounded-full bg-[#ff3b5c] shadow-[0_0_6px_rgba(255,59,92,0.9)]" />
                    新专辑 {newAlbums.length}
                  </span>
                )}
                {newAlbumsChecking && newAlbums.length === 0 && (
                  <span className="text-[11px] font-medium text-white/30">检查新专辑中…</span>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {newAlbums.length > 0 && onDismissAllNewAlbums && (
                  <button
                    type="button"
                    onClick={onDismissAllNewAlbums}
                    className="text-[12px] font-semibold text-white/42 hover:text-white transition"
                    title="把新专辑标记为已读（不删除关注）"
                  >
                    全部已读
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenArtists}
                  disabled={followedArtists.length === 0}
                  className="text-[12.5px] font-semibold text-white/50 hover:text-white transition flex items-center gap-1 shrink-0 disabled:opacity-35 disabled:pointer-events-none"
                  title="查看全部关注的艺人"
                >
                  展开全部
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {newAlbums.length > 0 && (
              <div className="mb-5" data-library-new-albums>
                <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1">
                  {newAlbums.map((a) => (
                    <button
                      key={a.albumId}
                      type="button"
                      onClick={() => onOpenNewAlbum(a)}
                      className="group shrink-0 w-[148px] text-left"
                      title={`${a.albumName} · ${a.artistName}${a.publishDate ? ` · ${a.publishDate}` : ''}`}
                      data-new-album-card={a.albumId}
                    >
                      <div className="relative w-[148px] h-[148px] rounded-[16px] overflow-hidden ring-1 ring-white/12 group-hover:ring-white/40 transition cover-shadow">
                        <AlbumArt
                          src={a.coverUrl}
                          seed={a.albumId}
                          className="w-full h-full"
                          iconClassName="w-9 h-9"
                        />
                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 h-5 px-1.5 rounded-full bg-[#ff3b5c] text-[9.5px] font-extrabold tracking-[0.06em] text-white shadow-[0_4px_10px_rgba(255,59,92,0.45)]">
                          <Sparkles className="w-2.5 h-2.5" />
                          NEW
                        </span>
                        {a.publishDate && (
                          <span className="absolute bottom-2 right-2 h-5 px-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/12 text-[10px] font-bold text-white/85 tabular-nums flex items-center">
                            {String(a.publishDate).slice(5, 10).replace('-', '.')}
                          </span>
                        )}
                      </div>
                      <div className="mt-2 text-[12.5px] font-bold text-white/88 group-hover:text-white truncate">{a.albumName}</div>
                      <div className="mt-0.5 text-[11px] font-medium text-white/42 truncate">
                        {a.artistName}
                        {a.songCount ? ` · ${a.songCount} 首` : ''}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {artistsLoading && followedArtists.length === 0 ? (
              <div className="flex gap-4">
                {Array.from({ length: 7 }).map((_, i) => (
                  <div key={i} className="flex flex-col items-center gap-2.5 shrink-0">
                    <div className="w-[74px] h-[74px] rounded-full skeleton" />
                    <div className="h-3 w-12 rounded-full skeleton" />
                  </div>
                ))}
              </div>
            ) : followedArtists.length === 0 ? (
              <div className="lg-soft rounded-[22px] px-6 py-7 flex items-center gap-3 text-[13px] text-white/45">
                <UserRound className="w-4 h-4 text-white/35" />
                还没有关注的艺人，在酷狗概念版关注喜欢的歌手后会显示在这里。
              </div>
            ) : (
              <div className="flex gap-5 overflow-x-auto no-scrollbar pb-1">
                {followedArtists.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onOpenArtist(a)}
                    className="group shrink-0 w-[84px] flex flex-col items-center text-center"
                    title={a.name}
                  >
                    <div className="w-[78px] h-[78px] rounded-full overflow-hidden ring-1 ring-white/15 group-hover:ring-white/45 transition cover-shadow">
                      <AlbumArt
                        src={a.avatar}
                        seed={a.id}
                        className="w-full h-full rounded-full"
                        iconClassName="w-7 h-7"
                      />
                    </div>
                    <div className="mt-2 w-full text-[12px] font-semibold text-white/78 group-hover:text-white truncate transition-colors">
                      {a.name}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
