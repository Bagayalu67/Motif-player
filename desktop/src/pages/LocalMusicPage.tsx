import React, { useEffect, useRef, useState } from 'react';
import { FolderPlus, HardDrive, Music2, Play, RefreshCw, X } from 'lucide-react';
import { Song } from '../types';
import { SongList } from '../components/SongList';
import { JumpToNowPlaying, scrollToSongRow } from '../components/JumpToNowPlaying';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';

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
    <div ref={rootRef} className="pb-8">
      {playingInList && scrolled && (
        <div className="sticky top-5 z-30 h-0 flex justify-end -mr-1 xl:-mr-3 pointer-events-none">
          <JumpToNowPlaying compact onClick={jumpToCurrent} />
        </div>
      )}
      <PageHeader
        icon={HardDrive}
        iconBg="bg-gradient-to-br from-[#ff7a59] to-[#e0245e]"
        title="本地音乐"
        subtitle={
          loading && songs.length === 0
            ? '正在扫描本机音乐…'
            : songs.length > 0
              ? `${songs.length} 首本机歌曲 · 来自音乐文件夹、下载目录与自定义文件夹`
              : undefined
        }
        actions={
          <>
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
          </>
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
        ) : error && songs.length === 0 ? (
          <EmptyState
            icon={HardDrive}
            title="扫描本地音乐失败"
            desc={error}
          >
            <button onClick={onRescan} className="btn-accent h-9 px-4 rounded-full text-[13px] font-bold">
              重新扫描
            </button>
          </EmptyState>
        ) : songs.length === 0 ? (
          <EmptyState icon={Music2} title="还没有找到本机歌曲">
            <button onClick={onAddFolder} className="chip h-9 px-3.5 text-[12.5px] font-semibold">
              <FolderPlus className="w-3.5 h-3.5" />
              添加文件夹
            </button>
            <button
              onClick={onRescan}
              disabled={loading}
              className="btn-accent h-9 px-4 rounded-full text-[13px] font-bold disabled:opacity-60"
            >
              {loading ? '扫描中…' : '重新扫描'}
            </button>
          </EmptyState>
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
      {(folders.length > 0 || dirs.length > 0) && (
        <div className="mt-5 flex flex-wrap items-center gap-1.5">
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

    </div>
  );
};
