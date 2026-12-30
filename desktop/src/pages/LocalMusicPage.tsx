import React, { useEffect, useRef, useState } from 'react';
import { FolderPlus, HardDrive, Music2, Play, RefreshCw, X } from 'lucide-react';
import { Song } from '../types';
import { SongList } from '../components/SongList';
import { JumpToNowPlaying, scrollToSongRow } from '../components/JumpToNowPlaying';

interface LocalMusicPageProps {
  songs: Song[];
  loading: boolean;
  error?: string;
  /** 实际参与扫描的目录（音乐目录 / 下载目录 / 自定义文件夹） */
  dirs: string[];
  /** 用户额外添加的文件夹 */
  folders: string[];
  truncated?: boolean;
  currentSongId?: string;
  isPlaying: boolean;
  onPlaySong: (song: Song) => void;
  onPlayAll: (shuffle: boolean) => void;
  onToggleFavorite: (song: Song) => void;
  onRescan: () => void;
  onAddFolder: () => void;
  onRemoveFolder: (folder: string) => void;
}

export const LocalMusicPage: React.FC<LocalMusicPageProps> = ({
  songs,
  loading,
  error,
  dirs,
  folders,
  truncated,
  currentSongId,
  isPlaying,
  onPlaySong,
  onPlayAll,
  onToggleFavorite,
  onRescan,
  onAddFolder,
  onRemoveFolder,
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
      <div className="pt-0.5 pb-2 flex items-end justify-between gap-6">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-[16px] bg-gradient-to-br from-[#ff7a59] to-[#e0245e] flex items-center justify-center shadow-[0_10px_26px_rgba(224,36,94,0.35),inset_0_1px_0_rgba(255,255,255,0.35)]">
              <HardDrive className="w-6 h-6 text-white" />
            </div>
            <h1 className="text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none text-white">本地音乐</h1>
          </div>
          <div className="text-[12.5px] font-medium text-white/45 mt-2.5">
            {loading && songs.length === 0
              ? '正在扫描本机音乐…'
              : songs.length > 0
                ? `${songs.length} 首本机歌曲 · 来自音乐文件夹、下载目录与自定义文件夹`
                : '扫描这台电脑上的音频文件，支持 MP3 / FLAC / WAV / M4A / AAC / OGG / OPUS'}
          </div>
        </div>
        <div className="flex items-center gap-2 pb-1 shrink-0">
          <button
            onClick={onAddFolder}
            className="chip h-9 px-3.5 text-[12.5px] font-semibold"
            title="添加一个要扫描的本地文件夹"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            添加文件夹
          </button>
          <button
            onClick={onRescan}
            disabled={loading}
            className="chip h-9 px-3.5 text-[12.5px] font-semibold disabled:opacity-60"
            title="重新扫描本机音乐（会读取新增或修改的文件）"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin-slow' : ''}`} />
            {loading ? '扫描中…' : '重新扫描'}
          </button>
          {songs.length > 0 && (
            <button
              onClick={() => onPlayAll(false)}
              className="btn-accent h-9 px-4 rounded-full flex items-center gap-1.5 text-[13px] font-bold"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              播放全部
            </button>
          )}
          {playingInList && !scrolled && <JumpToNowPlaying compact onClick={jumpToCurrent} />}
        </div>
      </div>

      {(folders.length > 0 || dirs.length > 0) && (
        <div className="mt-3 mb-5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-white/35 mr-1">扫描目录</span>
          {folders.map((f) => (
            <span
              key={f}
              className="group inline-flex items-center gap-1.5 h-6 pl-2.5 pr-1 rounded-full bg-white/[0.07] border border-white/10 text-[11px] font-medium text-white/65 max-w-[300px]"
              title={f}
            >
              <span className="truncate">{f}</span>
              <button
                type="button"
                onClick={() => onRemoveFolder(f)}
                className="w-4 h-4 rounded-full flex items-center justify-center text-white/40 hover:text-white hover:bg-white/15 transition shrink-0"
                title="不再扫描这个文件夹"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
          {dirs
            .filter(
              (d) =>
                !folders.some(
                  (f) =>
                    f.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() ===
                    d.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
                )
            )
            .map((d) => (
              <span
                key={d}
                className="inline-flex items-center h-6 px-2.5 rounded-full bg-white/[0.04] border border-white/[0.07] text-[11px] font-medium text-white/42 max-w-[300px]"
                title={d}
              >
                <span className="truncate">{d}</span>
              </span>
            ))}
          {truncated && (
            <span className="text-[11px] font-medium text-amber-300/80">文件过多，仅扫描了前 4000 个音频</span>
          )}
        </div>
      )}

      <div className="mt-6">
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
        ) : error && songs.length === 0 ? (
          <div className="lg lg-edge rounded-[28px] py-16 flex flex-col items-center justify-center text-center px-8">
            <div className="w-16 h-16 rounded-full bg-white/8 border border-white/12 flex items-center justify-center">
              <HardDrive className="w-7 h-7 text-white/40" />
            </div>
            <div className="text-[18px] font-extrabold mt-5">扫描本地音乐失败</div>
            <div className="text-[13px] text-white/45 mt-2 max-w-[420px] leading-relaxed">{error}</div>
            <button onClick={onRescan} className="btn-accent h-10 px-5 rounded-full text-[13.5px] font-bold mt-5">
              重新扫描
            </button>
          </div>
        ) : songs.length === 0 ? (
          <div className="lg lg-edge rounded-[28px] py-16 flex flex-col items-center justify-center text-center px-8">
            <div className="w-16 h-16 rounded-full bg-white/8 border border-white/12 flex items-center justify-center">
              <Music2 className="w-7 h-7 text-white/40" />
            </div>
            <div className="text-[20px] font-extrabold mt-5">还没有找到本机歌曲</div>
            <div className="text-[13.5px] text-white/45 mt-2 max-w-[460px] leading-relaxed">
              默认会扫描系统「音乐」文件夹（含 Motify 下载目录）里的音频文件，也可以点「添加文件夹」把其他位置的歌曲目录加进来，扫描后可直接播放、收藏或加入本机歌单。
            </div>
            <div className="flex items-center gap-2.5 mt-6">
              <button onClick={onAddFolder} className="chip h-10 px-4 text-[13px] font-semibold">
                <FolderPlus className="w-4 h-4" />
                添加文件夹
              </button>
              <button onClick={onRescan} disabled={loading} className="btn-accent h-10 px-5 rounded-full text-[13.5px] font-bold disabled:opacity-60">
                {loading ? '扫描中…' : '重新扫描'}
              </button>
            </div>
          </div>
        ) : (
          <SongList
            songs={songs}
            currentSongId={currentSongId}
            isPlaying={isPlaying}
            favorites={ids}
            onPlay={(s) => onPlaySong(s)}
            onToggleFavorite={onToggleFavorite}
            showHeader
          />
        )}
      </div>
    </div>
  );
};
