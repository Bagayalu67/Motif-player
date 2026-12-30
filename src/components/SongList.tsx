import React from 'react';
import { Heart, Play } from 'lucide-react';
import { Song } from '../types';
import { AlbumArt } from './AlbumArt';
import { formatTime } from '../utils/format';

/** 最近渲染过的歌曲对象缓存：供全局右键菜单按 data-song-id 取回完整 Song */
const songRegistry = new Map<string, Song>();
export function getRegisteredSong(id: string): Song | undefined {
  return songRegistry.get(id);
}
/** 任意渲染歌曲的地方（播放条 / 歌词页 / 队列）登记一下，右键点击 [data-song-id] 时即可取回完整对象 */
export function registerSong(song: Song) {
  songRegistry.set(song.id, song);
}

interface SongListProps {
  songs: Song[];
  currentSongId?: string;
  isPlaying: boolean;
  favorites: Set<string>;
  onPlay: (song: Song, index: number) => void;
  onToggleFavorite: (song: Song) => void;
  showAlbum?: boolean;
  showCover?: boolean;
  showHeader?: boolean;
  startIndex?: number;
  onLoadMore?: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  emptyText?: string;
}

export const SongList: React.FC<SongListProps> = ({
  songs,
  currentSongId,
  isPlaying,
  favorites,
  onPlay,
  onToggleFavorite,
  showAlbum = false,
  showCover = true,
  showHeader = false,
  startIndex = 1,
  onLoadMore,
  hasMore,
  loadingMore,
  emptyText = '这里还没有歌曲',
}) => {
  if (!songs.length) {
    return <div className="py-16 text-center text-[14px] text-white/40">{emptyText}</div>;
  }

  // 列：序号 / 封面 / 标题（歌名 + 音质徽标 + 歌手） / [专辑] / 时长 / 喜爱
  // 音质只在歌名后的徽标里显示，右侧不再重复一列音质文字
  const template = [
    '34px',
    showCover ? '44px' : null,
    'minmax(0,1fr)',
    showAlbum ? 'minmax(0,0.9fr)' : null,
    '50px',
    '32px',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex flex-col">
      {showHeader && (
        <div
          className="hidden md:grid items-center gap-3 px-3 h-9 text-[11.5px] font-bold uppercase tracking-[0.1em] text-white/32 border-b border-white/[0.07]"
          style={{ gridTemplateColumns: template }}
        >
          <span className="text-center">#</span>
          {showCover && <span />}
          <span>标题</span>
          {showAlbum && <span>专辑</span>}
          <span className="text-right">时长</span>
          <span />
        </div>
      )}

      <div className="flex flex-col">
        {songs.map((song, i) => {
          const current = song.id === currentSongId;
          registerSong(song);
          const fav = favorites.has(song.id);
          const badge =
            song.quality === 'high'
              ? 'Hi-Res'
              : song.quality === 'flac'
                ? '无损'
                : song.quality === '320'
                  ? 'HQ'
                  : '';
          return (
            <div
              key={`${song.id}-${i}`}
              data-song-id={song.id}
              onClick={() => onPlay(song, i)}
              className={`group relative grid items-center gap-3 px-3 ${showCover ? 'h-[54px]' : 'h-[50px]'} rounded-[10px] cursor-pointer transition-colors duration-150 ${
                current ? 'bg-white/[0.08]' : 'hover:bg-white/[0.055]'
              }`}
              style={{ gridTemplateColumns: template }}
            >
              {/* Index / equalizer */}
              <div className="flex items-center justify-center">
                {current && isPlaying ? (
                  <div className="flex items-end gap-[3px] h-[15px]">
                    {[0, 1, 2].map((n) => (
                      <span
                        key={n}
                        className="eq-bar w-[3px] rounded-full bg-[#ff5068]"
                        style={{ height: '100%', animationDelay: `${n * 0.16}s` }}
                      />
                    ))}
                  </div>
                ) : (
                  <span
                    className={`text-[14px] tabular-nums font-medium ${
                      current ? 'text-[#ff5068]' : 'text-white/38 group-hover:text-white/70'
                    }`}
                  >
                    {i + startIndex}
                  </span>
                )}
              </div>

              {/* Cover (optional) */}
              {showCover && (
                <div className="relative w-[42px] h-[42px] shrink-0">
                  <AlbumArt
                    src={song.coverUrl}
                    fallbackSrcs={song.coverUrls}
                    seed={song.id}
                    className="w-full h-full rounded-[7px] cover-shadow"
                    iconClassName="w-4 h-4"
                  />
                  <div className="keep-white absolute inset-0 rounded-[7px] bg-black/35 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                    <Play className="w-4 h-4 text-white fill-current translate-x-[1px]" />
                  </div>
                </div>
              )}

              {/* Title + artist + badge */}
              <div className="min-w-0 flex items-center gap-2">
                <span
                  className={`text-[15px] font-semibold truncate tracking-[-0.012em] ${
                    current ? 'text-[#ff6b7f]' : 'text-white'
                  }`}
                >
                  {song.title}
                </span>
                {badge && (
                  <span
                    className={`shrink-0 text-[9px] font-bold px-1.5 py-[1.5px] rounded-[4px] tracking-wide leading-none ${
                      badge === 'Hi-Res'
                        ? 'text-amber-200 bg-amber-400/15 border border-amber-300/25'
                        : badge === '无损'
                          ? 'text-sky-200 bg-sky-400/15 border border-sky-300/25'
                          : 'text-white/55 bg-white/10 border border-white/10'
                    }`}
                  >
                    {badge}
                  </span>
                )}
                <span className="text-[13px] font-medium text-white/42 truncate hidden sm:block">
                  {song.artist}
                </span>
              </div>

              {/* Album */}
              {showAlbum && <div className="text-[13px] text-white/42 truncate">{song.album}</div>}

              {/* Duration */}
              <div className="text-[13px] tabular-nums text-white/45 text-right">
                {formatTime(song.duration)}
              </div>

              {/* Favorite */}
              <div className="flex justify-end">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite(song);
                  }}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition ${
                    fav
                      ? 'text-[#ff5068]'
                      : 'text-white/45 opacity-0 group-hover:opacity-100 hover:text-white hover:bg-white/10'
                  }`}
                  title={fav ? '取消喜爱' : '添加到喜爱'}
                >
                  <Heart className={`w-[16px] h-[16px] ${fav ? 'fill-current' : ''}`} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {onLoadMore && hasMore && (
        <div className="flex justify-center pt-5 pb-1">
          <button onClick={onLoadMore} disabled={loadingMore} className="chip h-9 px-5 text-[13px]">
            {loadingMore ? '加载中…' : '加载更多'}
          </button>
        </div>
      )}
    </div>
  );
};
