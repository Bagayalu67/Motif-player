import React from 'react';
import { ListMusic, Loader2 } from 'lucide-react';
import { Playlist } from '../types';
import { MediaCard } from '../components/MediaCard';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';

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
    <div className="pb-8">
      <PageHeader
        icon={ListMusic}
        iconBg="bg-gradient-to-br from-[#38bdf8] to-[#0284c7]"
        title={title}
        subtitle={
          loading
            ? '正在加载歌单…'
            : error && playlists.length === 0
              ? '歌单加载失败'
              : `共 ${playlists.length}${hasMore ? '+' : ''} 个歌单`
        }
      />

      {loading && playlists.length === 0 ? (
        <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-4 gap-y-6">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="aspect-[4/3] rounded-[12px] skeleton" />
          ))}
        </div>
      ) : error && playlists.length === 0 ? (
        <EmptyState icon={ListMusic} title="歌单加载失败" desc={error}>
          <button onClick={onRetry} className="chip h-9 px-3.5 text-[12.5px] font-semibold">
            重试
          </button>
        </EmptyState>
      ) : playlists.length === 0 ? (
        <EmptyState icon={ListMusic} title="暂时没有获取到推荐歌单" desc="稍后再试，或点右上角刷新。" />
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
