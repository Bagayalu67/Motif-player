import React, { useEffect, useRef, useState } from 'react';
import { Heart, Play } from 'lucide-react';
import { Song } from '../types';
import { SongList } from '../components/SongList';
import { JumpToNowPlaying, scrollToSongRow } from '../components/JumpToNowPlaying';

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
    <div ref={rootRef} className="pb-8 anim-fade-up">
      {playingInList && scrolled && (
        <div className="sticky top-5 z-30 h-0 flex justify-end -mr-1 xl:-mr-3 pointer-events-none">
          <JumpToNowPlaying compact onClick={jumpToCurrent} />
        </div>
      )}
      <div className="pt-2 flex items-end justify-between gap-6">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-[16px] bg-gradient-to-br from-[#ff5a6e] to-[#e01b45] flex items-center justify-center shadow-[0_10px_26px_rgba(250,45,72,0.4),inset_0_1px_0_rgba(255,255,255,0.4)]">
              <Heart className="w-6 h-6 text-white fill-current" />
            </div>
            <h1 className="text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none text-white">我喜欢</h1>
          </div>
          <div className="text-[14px] font-medium text-white/50 mt-3">
            {loading
              ? '正在同步酷狗「我喜欢」歌单…'
              : songs.length > 0
                ? `${songs.length} 首歌曲 · ${synced ? '已与酷狗「我喜欢」歌单合并同步' : '保存在本机，登录后同步到酷狗账号'}`
                : synced
                  ? '把心动的旋律收藏在这里，会自动同步到酷狗「我喜欢」歌单'
                  : '把心动的旋律收藏在这里'}
          </div>
        </div>
        {songs.length > 0 && (
          <div className="flex items-center gap-3 pb-1">
            <button
              onClick={() => onPlayAll(false)}
              className="btn-accent h-11 px-6 rounded-full flex items-center gap-2 text-[14.5px] font-bold"
            >
              <Play className="w-[17px] h-[17px] fill-current" />
              播放全部
            </button>
            {playingInList && !scrolled && <JumpToNowPlaying onClick={jumpToCurrent} />}
          </div>
        )}
      </div>

      <div className="mt-7">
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
          <div className="lg lg-edge rounded-[28px] py-20 flex flex-col items-center justify-center text-center px-8">
            <div className="w-16 h-16 rounded-full bg-white/8 border border-white/12 flex items-center justify-center">
              <Heart className="w-7 h-7 text-white/40" />
            </div>
            <div className="text-[20px] font-extrabold mt-5">还没有喜爱的歌曲</div>
            <div className="text-[13.5px] text-white/45 mt-2 max-w-[380px] leading-relaxed">
              {synced
                ? '在歌曲列表、播放栏或歌词页点击 ♥，喜欢的歌会直接加入这里，并同步到酷狗概念版的「我喜欢」歌单。'
                : '在歌曲列表或播放栏点击 ♥，把喜欢的歌收藏到这里；登录酷狗账号后会自动与「我喜欢」歌单合并。'}
            </div>
          </div>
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
