import React, { useEffect, useRef, useState } from 'react';
import { Heart, Play } from 'lucide-react';
import { Song } from '../types';
import { SongList } from '../components/SongList';
import { JumpToNowPlaying, scrollToSongRow } from '../components/JumpToNowPlaying';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';

interface FavoritesPageProps {
  songs: Song[];
  loading?: boolean;
  synced?: boolean;
  currentSongId?: string;
  isPlaying: boolean;
  onPlaySong: (song: Song) => void;
  onPlayAll: (shuffle: boolean) => void;
  onToggleFavorite: (song: Song) => void;
}

export const FavoritesPage: React.FC<FavoritesPageProps> = ({
  songs,
  loading = false,
  synced = false,
  currentSongId,
  isPlaying,
  onPlaySong,
  onPlayAll,
  onToggleFavorite,
}) => {
  const ids = new Set(songs.map((s) => s.id));
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const playingInList = Boolean(currentSongId && songs.some((s) => s.id === currentSongId));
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
  return (
    <div ref={rootRef} className="pb-8">
      {playingInList && scrolled && (
        <div className="sticky top-5 z-30 h-0 flex justify-end -mr-1 xl:-mr-3 pointer-events-none">
          <JumpToNowPlaying compact onClick={jumpToCurrent} />
        </div>
      )}
      <PageHeader
        icon={Heart}
        iconBg="bg-gradient-to-br from-[#ff5a6e] to-[#e01b45]"
        title="我喜欢"
        subtitle={
          loading
            ? '正在同步酷狗「我喜欢」歌单…'
            : songs.length > 0
              ? `${songs.length} 首歌曲 · ${synced ? '已与酷狗「我喜欢」歌单合并同步' : '保存在本机，登录后同步到酷狗账号'}`
              : undefined
        }
        actions={
          songs.length > 0 ? (
            <>
              <button
                onClick={() => onPlayAll(false)}
                className="btn-accent h-9 px-4 rounded-full flex items-center gap-1.5 text-[13px] font-bold"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                播放全部
              </button>
              {playingInList && !scrolled && <JumpToNowPlaying compact onClick={jumpToCurrent} />}
            </>
          ) : undefined
        }
      />

      <div>
        {loading && songs.length === 0 ? (
          <div className="lg lg-edge rounded-[28px] py-6 px-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-3 h-[54px]">
                <div className="w-7 h-4 rounded-full skeleton" />
                <div className="w-[42px] h-[42px] rounded-[9px] skeleton" />
                <div className="flex-1">
                  <div className="h-3.5 w-1/3 rounded-full skeleton" />
                  <div className="mt-2 h-3 w-1/5 rounded-full skeleton" />
                </div>
              </div>
            ))}
          </div>
        ) : songs.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="还没有喜爱的歌曲"
            desc={
              synced
                ? '在歌曲列表、播放栏或歌词页点击 ♥，喜欢的歌会直接加入这里，并同步到酷狗概念版的「我喜欢」歌单。'
                : '在歌曲列表或播放栏点击 ♥，把喜欢的歌收藏到这里；登录酷狗账号后会自动与「我喜欢」歌单合并。'
            }
          />
        ) : (
          <>
            <SongList
              songs={songs}
              currentSongId={currentSongId}
              isPlaying={isPlaying}
              favorites={ids}
              onPlay={(s) => onPlaySong(s)}
              onToggleFavorite={onToggleFavorite}
              showHeader
            />
          </>
        )}
      </div>
    </div>
  );
};
