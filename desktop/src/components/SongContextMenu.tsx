import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Copy, Disc3, FolderPlus, Heart, Info, ListPlus, Play, Share2, SkipForward, Trash2, UserRound } from 'lucide-react';
import { Song } from '../types';
import { Overlay } from './Overlay';
import { useOverlaySpring } from '../motion/useOverlaySpring';
import { MENU_ENTER, MENU_ENTER_SCALE, MENU_EXIT } from '../motion/menus';

interface SongContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  song?: Song;
  /** 当前是否处于可删除歌曲的用户歌单页 */
  canRemoveFromPlaylist?: boolean;
  /** 当前处于云盘歌曲页：允许删除云盘歌曲（同步到酷狗云端） */
  canDeleteCloudSong?: boolean;
  isFavorite?: boolean;
  onClose: () => void;
  onPlayNow: () => void;
  onPlayNext: () => void;
  onEnqueue: () => void;
  onToggleFavorite?: () => void;
  onAddTo: () => void;
  onOpenArtist?: () => void;
  onOpenAlbum?: () => void;
  onRemoveFromPlaylist: () => void;
  onDeleteCloudSong?: () => void;
  onShare: () => void;
  onCopyInfo: () => void;
  /** 打开「歌曲信息」弹窗 */
  onShowInfo?: () => void;
}

const WIDTH = 250;

export const SongContextMenu: React.FC<SongContextMenuProps> = ({
  open,
  x,
  y,
  song,
  canRemoveFromPlaylist,
  canDeleteCloudSong,
  isFavorite,
  onClose,
  onPlayNow,
  onPlayNext,
  onEnqueue,
  onToggleFavorite,
  onAddTo,
  onOpenArtist,
  onOpenAlbum,
  onRemoveFromPlaylist,
  onDeleteCloudSong,
  onShare,
  onCopyInfo,
  onShowInfo,
}) => {
  const [pos, setPos] = useState({ left: x, top: y });
  const { mounted, ref } = useOverlaySpring(open && Boolean(song), {
    curve: MENU_ENTER,
    exitCurve: MENU_EXIT,
    enterScale: MENU_ENTER_SCALE,
  });
  // 退场期间父组件会把 song / 坐标清空：缓存最后一次打开时的内容，用来播放退出动画
  const lastRef = useRef<{ song?: Song; x: number; y: number }>({ song, x, y });
  if (open && song) lastRef.current = { song, x, y };
  const shownSong = open ? song : lastRef.current.song;
  const shownX = open ? x : lastRef.current.x;
  const shownY = open ? y : lastRef.current.y;

  useLayoutEffect(() => {
    if (!open) return;
    const h = ref.current?.offsetHeight || 560;
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - WIDTH - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - h - 8)),
    });
  }, [open, x, y, canRemoveFromPlaylist, canDeleteCloudSong, isFavorite, song?.album]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
    };
  }, [open, onClose]);

  if (!mounted || !shownSong) return null;

  const popOrigin = `${Math.max(0, Math.min(WIDTH, shownX - pos.left))}px ${Math.max(0, shownY - pos.top)}px`;

  const run = (fn: () => void) => {
    onClose();
    fn();
  };
  const item = (
    key: string,
    label: string,
    icon: React.ReactNode,
    fn: () => void,
    danger = false
  ) => (
    <button
      key={key}
      className={`ly-menu-item ${danger ? '!text-[#ff6b7f]' : ''}`}
      onClick={() => run(fn)}
      role="menuitem"
    >
      <span className="w-[17px] h-[17px] shrink-0 flex items-center justify-center opacity-85">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );

  return (
    <Overlay>
    <div
      ref={ref}
      className="ly-menu rounded-[20px] p-1.5 select-none"
      style={
        {
          position: 'fixed',
          left: pos.left,
          top: pos.top,
          width: WIDTH,
          zIndex: 90,
          transformOrigin: popOrigin,
        } as React.CSSProperties
      }
      role="menu"
      data-ctx-menu
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="px-3 pt-1.5 pb-2 min-w-0">
        <div className="text-[12.5px] font-semibold text-white/85 truncate">{shownSong.title}</div>
        <div className="text-[11px] text-white/40 truncate mt-0.5">{shownSong.artist}</div>
      </div>
      <div className="ly-menu-sep !my-1" />
      {item('play', '立即播放', <Play className="w-[16px] h-[16px]" />, onPlayNow)}
      {item('next', '下一首播放', <SkipForward className="w-[16px] h-[16px]" />, onPlayNext)}
      {item('enqueue', '排队候播', <ListPlus className="w-[16px] h-[16px]" />, onEnqueue)}
      <div className="ly-menu-sep" />
      {onToggleFavorite &&
        item(
          'fav',
          isFavorite ? '取消收藏' : '收藏到「我喜欢」',
          <Heart className={`w-[16px] h-[16px] ${isFavorite ? 'fill-current text-[#ff6b80]' : ''}`} />,
          onToggleFavorite
        )}
      {item('add', '添加到歌单', <FolderPlus className="w-[16px] h-[16px]" />, onAddTo)}
      {onOpenArtist && item('artist', '查看歌手', <UserRound className="w-[16px] h-[16px]" />, onOpenArtist)}
      {onOpenAlbum && shownSong.album && item('album', '查看专辑', <Disc3 className="w-[16px] h-[16px]" />, onOpenAlbum)}
      <div className="ly-menu-sep" />
      {canDeleteCloudSong && onDeleteCloudSong && (
        <>
          {item('delete-cloud', '删除歌曲', <Trash2 className="w-[16px] h-[16px]" />, onDeleteCloudSong, true)}
          <div className="ly-menu-sep" />
        </>
      )}
      {canRemoveFromPlaylist && (
        <>
          {item('remove', '从歌单删除', <Trash2 className="w-[16px] h-[16px]" />, onRemoveFromPlaylist, true)}
          <div className="ly-menu-sep" />
        </>
      )}
      {onShowInfo && item('info', '歌曲信息', <Info className="w-[16px] h-[16px]" />, onShowInfo)}
      {item('share', '分享', <Share2 className="w-[16px] h-[16px]" />, onShare)}
      {item('copy', '复制信息', <Copy className="w-[16px] h-[16px]" />, onCopyInfo)}
    </div>
    </Overlay>
  );
};
