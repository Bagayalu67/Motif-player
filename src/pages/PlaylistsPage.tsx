import React from 'react';
import { ListMusic, Loader2 } from 'lucide-react';
import { Playlist } from '../types';
import { MediaCard } from '../components/MediaCard';

interface PlaylistsPageProps {
  title?: string;
  playlists: Playlist[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error?: string;
  onOpenPlaylist: (playlist: Playlist) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

function formatPlayCount(n?: number) {
  if (!n) return '';
  if (n >= 100000000) return `${(n / 100000000).toFixed(1)} 亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 万`;
  return String(n);
}

/** 推荐歌单「查看全部」页：与艺人专辑网格页同款布局，展示全部推荐歌单并支持加载更多 */
export const PlaylistsPage: React.FC<PlaylistsPageProps> = ({
  title = '推荐歌单',
  playlists,
  loading,
  loadingMore,
  hasMore,
  error,
  onOpenPlaylist,
  onLoadMore,
  onRetry,
}) => {
  return (
    <div className="pb-8 anim-fade-up">
      <div className="pt-0.5 pb-6">
        <h1 className="text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none text-white line-clamp-2">
          {title}
        </h1>
        <div className="mt-2.5 text-[12.5px] font-medium text-white/42">
          {loading ? '正在加载歌单…' : error && playlists.length === 0 ? '歌单加载失败' : `共 ${playlists.length}${hasMore ? '+' : ''} 个歌单`}
        </div>
      </div>

      {loading && playlists.length === 0 ? (
        <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-4 gap-y-6">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="aspect-[4/3] rounded-[12px] skeleton" />
          ))}
        </div>
      ) : error && playlists.length === 0 ? (
        <div className="lg-soft rounded-[24px] p-8 flex flex-col items-center text-center">
          <ListMusic className="w-7 h-7 text-white/35" />
          <div className="mt-3 text-[13.5px] font-semibold text-white/75">{error}</div>
          <button onClick={onRetry} className="chip mt-4 h-9 px-5 text-[12.5px] font-semibold">
            重试
          </button>
        </div>
      ) : playlists.length === 0 ? (
        <div className="lg-soft rounded-[24px] p-8 text-center text-[13.5px] text-white/45">
          暂时没有获取到推荐歌单，稍后再试。
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-4 gap-y-6">
            {playlists.map((pl) => (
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
          {(hasMore || loadingMore) && (
            <div className="mt-7 flex justify-center">
              <button
                onClick={onLoadMore}
                disabled={loadingMore}
                className="chip h-9 px-5 text-[12.5px] font-semibold disabled:opacity-50"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    加载中…
                  </>
                ) : (
                  '加载更多歌单'
                )}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
