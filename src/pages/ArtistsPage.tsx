import React from 'react';
import { Sparkles, UserRound } from 'lucide-react';
import { AlbumArt } from '../components/AlbumArt';
import type { FollowedArtist } from '../services/kugou';
import type { NewArtistAlbum } from '../types';

interface ArtistsPageProps {
  artists: FollowedArtist[];
  loading: boolean;
  onOpenArtist: (artist: FollowedArtist) => void;
  /** 关注的艺人新发行的专辑 */
  newAlbums?: NewArtistAlbum[];
  newAlbumsChecking?: boolean;
  onOpenNewAlbum?: (album: NewArtistAlbum) => void;
  onDismissAllNewAlbums?: () => void;
}

export const ArtistsPage: React.FC<ArtistsPageProps> = ({
  artists,
  loading,
  onOpenArtist,
  newAlbums = [],
  newAlbumsChecking,
  onOpenNewAlbum,
  onDismissAllNewAlbums,
}) => {
  const newArtistIds = new Set(newAlbums.map((a) => String(a.artistId)));
  return (
    <div className="pb-8 anim-fade-up">
      <div className="pt-0.5 pb-6">
        <h1 className="text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none text-white">关注的艺人</h1>
        <div className="mt-2.5 text-[12.5px] font-medium text-white/42">
          {loading
            ? '正在同步关注的艺人…'
            : `共 ${artists.length} 位已关注的艺人${newAlbumsChecking ? ' · 正在检查新专辑…' : ''}`}
        </div>
      </div>

      {newAlbums.length > 0 && (
        <section className="mb-8" data-artists-new-albums>
          <div className="flex items-center justify-between gap-3 mb-4 px-1">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-[19px] font-extrabold tracking-[-0.02em] text-white">新专辑</h3>
              <span className="inline-flex items-center gap-1.5 h-6 pl-2 pr-2.5 rounded-full bg-[#ff3b5c]/16 border border-[#ff3b5c]/35 text-[11px] font-bold text-[#ff8a9b]">
                <span className="w-[6px] h-[6px] rounded-full bg-[#ff3b5c] shadow-[0_0_6px_rgba(255,59,92,0.9)]" />
                {newAlbums.length} 张
              </span>
            </div>
            {onDismissAllNewAlbums && (
              <button
                type="button"
                onClick={onDismissAllNewAlbums}
                className="text-[12px] font-semibold text-white/45 hover:text-white transition"
              >
                全部已读
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8 gap-x-5 gap-y-6">
            {newAlbums.map((a) => (
              <button
                key={a.albumId}
                type="button"
                onClick={() => onOpenNewAlbum?.(a)}
                className="group text-left min-w-0"
                title={`${a.albumName} · ${a.artistName}${a.publishDate ? ` · ${a.publishDate}` : ''}`}
              >
                <div className="relative w-full aspect-square rounded-[16px] overflow-hidden ring-1 ring-white/12 group-hover:ring-white/40 transition cover-shadow">
                  <AlbumArt src={a.coverUrl} seed={a.albumId} className="w-full h-full" iconClassName="w-8 h-8" />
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
        </section>
      )}

      {loading && artists.length === 0 ? (
        <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-6 2xl:grid-cols-8 gap-x-5 gap-y-7">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="flex flex-col items-center">
              <div className="w-full aspect-square rounded-full skeleton" />
              <div className="mt-3 h-3 w-3/5 rounded-full skeleton" />
            </div>
          ))}
        </div>
      ) : artists.length === 0 ? (
        <div className="lg lg-edge rounded-[26px] py-16 flex flex-col items-center justify-center text-center px-6">
          <div className="w-14 h-14 rounded-full bg-white/8 border border-white/12 flex items-center justify-center">
            <UserRound className="w-6 h-6 text-white/40" />
          </div>
          <div className="text-[17px] font-bold mt-4">还没有关注的艺人</div>
          <div className="text-[13px] text-white/45 mt-1.5">在酷狗概念版关注喜欢的歌手后，会显示在这里。</div>
        </div>
      ) : (
        <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-6 2xl:grid-cols-8 gap-x-5 gap-y-7">
          {artists.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onOpenArtist(a)}
              className="group flex flex-col items-center text-center min-w-0"
              title={newArtistIds.has(String(a.id)) ? `${a.name} · 有新专辑` : a.name}
            >
              <div className="relative w-full aspect-square rounded-full">
                <div className="w-full h-full rounded-full overflow-hidden ring-1 ring-white/15 group-hover:ring-white/40 transition cover-shadow">
                  <AlbumArt
                    src={a.avatar}
                    seed={a.id}
                    className="w-full h-full rounded-full"
                    iconClassName="w-8 h-8"
                  />
                </div>
                {newArtistIds.has(String(a.id)) && (
                  <span
                    className="absolute top-[4%] right-[4%] w-3 h-3 rounded-full bg-[#ff3b5c] ring-2 ring-[#17171b] shadow-[0_0_8px_rgba(255,59,92,0.9)]"
                    title="有新专辑"
                  />
                )}
              </div>
              <div className="mt-3 w-full text-[13px] font-semibold text-white/85 group-hover:text-white truncate transition-colors">
                {a.name}
              </div>
              <div className="mt-0.5 text-[10.5px] font-medium text-white/38">歌手</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
