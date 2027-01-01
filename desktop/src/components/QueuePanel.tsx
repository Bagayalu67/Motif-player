import React from 'react';
import { ListMusic, X } from 'lucide-react';
import { BroomIcon } from './BroomIcon';
import { Song } from '../types';
import { AlbumArt } from './AlbumArt';
import { formatTime } from '../utils/format';
import { registerSong } from './SongList';
import { useOverlaySpring } from '../motion/useOverlaySpring';

interface QueuePanelProps {
  open: boolean;
  queue: Song[];
  currentSongId?: string;
  isPlaying: boolean;
  onClose: () => void;
  onPlay: (song: Song, index: number) => void;
  onRemove: (songId: string) => void;
  onClear: () => void;
  /** 在歌词页里打开时抬高层级，盖在歌词浮层之上 */
  elevated?: boolean;
}

export const QueuePanel: React.FC<QueuePanelProps> = ({
  open,
  queue,
  currentSongId,
  isPlaying,
  onClose,
  onPlay,
  onRemove,
  onClear,
  elevated,
}) => {
  // 右侧面板：从右缘 30px 滑入，关闭原路退回；只动位移与透明度
  const { mounted, ref } = useOverlaySpring(open, { preset: 'heavy', enterX: 30 });
  if (!mounted) return null;
  return (
    <div
      ref={ref}
      // .lg 玻璃材质自带 position: relative，会覆盖 Tailwind 的 fixed；用内联样式保证浮层相对视口定位
      style={{ position: 'fixed' }}
      className={`fixed right-3 top-[70px] bottom-[110px] w-[388px] ${elevated ? 'z-[70]' : 'z-40'} lg lg-float rounded-[12px] flex flex-col overflow-hidden`}
    >
      <div className="flex items-center gap-2.5 px-5 pt-5 pb-3">
        <div className="w-9 h-9 rounded-[12px] bg-white/10 border border-white/12 flex items-center justify-center">
          <ListMusic className="w-[18px] h-[18px] text-white/85" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[17px] font-extrabold tracking-[-0.02em]">播放队列</div>
          <div className="text-[12px] text-white/45">{queue.length} 首歌曲</div>
        </div>
        <button
          onClick={onClear}
          className="icon-btn w-8 h-8"
          title="清空队列"
        >
          <BroomIcon className="w-[17px] h-[17px]" />
        </button>
        <button onClick={onClose} className="icon-btn w-8 h-8" title="关闭">
          <X className="w-[18px] h-[18px]" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto lg-scroll px-2.5 pb-3">
        {queue.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-white/40 gap-2">
            <ListMusic className="w-10 h-10 opacity-40" />
            <div className="text-[13px]">队列是空的，去挑几首歌吧</div>
          </div>
        ) : (
          queue.map((song, i) => {
            const current = song.id === currentSongId;
            registerSong(song);
            return (
              <div
                key={`${song.id}-${i}`}
                data-song-id={song.id}
                onClick={() => onPlay(song, i)}
                className={`group flex items-center gap-3 px-2.5 py-2 rounded-[15px] cursor-pointer row-hover ${
                  current ? 'bg-white/[0.1]' : ''
                }`}
              >
                <div className="w-5 shrink-0 flex justify-center">
                  {current && isPlaying ? (
                    <div className="flex items-end gap-[2.5px] h-[13px]">
                      {[0, 1, 2].map((n) => (
                        <span
                          key={n}
                          className="eq-bar w-[2.5px] rounded-full bg-[#ff5068]"
                          style={{ height: '100%', animationDelay: `${n * 0.15}s` }}
                        />
                      ))}
                    </div>
                  ) : (
                    <span className="text-[12px] font-semibold text-white/35 tabular-nums">{i + 1}</span>
                  )}
                </div>
                <AlbumArt
                  src={song.coverUrl}
                  fallbackSrcs={song.coverUrls}
                  seed={song.id}
                  className="w-10 h-10 rounded-[10px] shrink-0 ring-1 ring-white/10"
                  iconClassName="w-4 h-4"
                />
                <div className="min-w-0 flex-1">
                  <div className={`text-[13.5px] font-semibold truncate ${current ? 'text-[#ff6b7f]' : 'text-white/92'}`}>
                    {song.title}
                  </div>
                  <div className="text-[11.5px] text-white/45 truncate mt-0.5">{song.artist}</div>
                </div>
                <span className="text-[11px] tabular-nums text-white/35 group-hover:hidden">{formatTime(song.duration)}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(song.id);
                  }}
                  className="hidden group-hover:flex w-7 h-7 rounded-full items-center justify-center text-white/50 hover:text-white hover:bg-white/10 transition"
                  title="移出队列"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
