import React from 'react';
import { Disc3, Loader2 } from 'lucide-react';
import { MediaCard } from '../components/MediaCard';
import type { ArtistAlbum } from '../services/kugou';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';

interface ArtistAlbumsPageProps {
  title: string;
  artistName?: string;
  albums: ArtistAlbum[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error?: string;
  onOpenAlbum: (album: ArtistAlbum) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

export const ArtistAlbumsPage: React.FC<ArtistAlbumsPageProps> = ({
  title,
  artistName,
  albums,
  loading,
  loadingMore,
  hasMore,
  error,
  onOpenAlbum,
  onLoadMore,
  onRetry,
}) => {
  return (
    <div className="pb-8">
      <PageHeader
        icon={Disc3}
        iconBg="bg-gradient-to-br from-[#fb923c] to-[#ea580c]"
        title={title}
        subtitle={loading ? '正在加载专辑…' : error ? '专辑加载失败' : `共 ${albums.length}${hasMore ? '+' : ''} 张专辑`}
      />

      {loading && albums.length === 0 ? (
        <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-5 gap-y-7">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i}>
              <div className="aspect-square rounded-[22px] skeleton" />
              <div className="mt-3 h-4 w-4/5 rounded-full skeleton" />
              <div className="mt-2 h-3 w-1/2 rounded-full skeleton" />
            </div>
          ))}
        </div>
      ) : error && albums.length === 0 ? (
        <EmptyState icon={Disc3} title="专辑加载失败" desc={error}>
          <button onClick={onRetry} className="chip h-9 px-3.5 text-[12.5px] font-semibold">
            重试
          </button>
        </EmptyState>
      ) : albums.length === 0 ? (
        <EmptyState icon={Disc3} title="这位艺人还没有专辑数据" desc="稍后再来看看，或去酷狗概念版查看这位艺人的发行记录。" />
      ) : (
        <>
          <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-5 gap-y-7">
            {albums.map((album) => {
              const subtitle =
                [album.songCount ? `${album.songCount} 首` : album.publishDate, artistName]
                  .filter(Boolean)
                  .join(' · ') || '专辑';
              return (
                <MediaCard
                  key={album.id}
                  id={album.id}
                  vtKey={`album-${album.id}`}
                  title={album.name}
                  subtitle={subtitle}
                  coverUrl={album.coverUrl}
                  onOpen={() => onOpenAlbum(album)}
                  onPlay={() => onOpenAlbum(album)}
                />
              );
            })}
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
                  '加载更多专辑'
                )}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
