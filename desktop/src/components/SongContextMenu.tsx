import React from 'react';
import { Copy, Disc3, Download, FolderPlus, Heart, Info, ListPlus, Play, Share2, SkipForward, Trash2, UserRound } from 'lucide-react';
import { Song } from '../types';
import { ContextMenu, CtxMenuItem } from './ContextMenu';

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
  /** 下载到本地（本地音乐 / 正在下载时不传） */
  onDownload?: () => void;
}

const ICON = 'w-[16px] h-[16px]';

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
  onDownload,
}) => {
  const items: CtxMenuItem[] = [];
  if (song) {
    items.push({ key: 'play', label: '立即播放', icon: <Play className={ICON} />, onClick: onPlayNow });
    items.push({ key: 'next', label: '下一首播放', icon: <SkipForward className={ICON} />, onClick: onPlayNext });
    items.push({ key: 'enqueue', label: '排队候播', icon: <ListPlus className={ICON} />, onClick: onEnqueue });
    if (onToggleFavorite) {
      items.push({ key: 'fav', label: isFavorite ? '取消收藏' : '收藏到「我喜欢」', icon: <Heart className={`${ICON} ${isFavorite ? 'fill-current text-[#ff6b80]' : ''}`} />, onClick: onToggleFavorite, separatorBefore: true });
    }
    items.push({ key: 'add', label: '添加到歌单', icon: <FolderPlus className={ICON} />, onClick: onAddTo });
    if (onDownload) items.push({ key: 'download', label: '下载到本地', icon: <Download className={ICON} />, onClick: onDownload });
    if (onOpenArtist) items.push({ key: 'artist', label: '查看歌手', icon: <UserRound className={ICON} />, onClick: onOpenArtist });
    if (onOpenAlbum && song.album) items.push({ key: 'album', label: '查看专辑', icon: <Disc3 className={ICON} />, onClick: onOpenAlbum });
    if (canDeleteCloudSong && onDeleteCloudSong) {
      items.push({ key: 'delete-cloud', label: '删除歌曲', icon: <Trash2 className={ICON} />, onClick: onDeleteCloudSong, danger: true, separatorBefore: true });
    }
    if (canRemoveFromPlaylist) {
      items.push({ key: 'remove', label: '从歌单删除', icon: <Trash2 className={ICON} />, onClick: onRemoveFromPlaylist, danger: true, separatorBefore: true });
    }
    if (onShowInfo) items.push({ key: 'info', label: '歌曲信息', icon: <Info className={ICON} />, onClick: onShowInfo });
    items.push({ key: 'share', label: '分享', icon: <Share2 className={ICON} />, onClick: onShare });
    items.push({ key: 'copy', label: '复制信息', icon: <Copy className={ICON} />, onClick: onCopyInfo });
  }

  return (
    <ContextMenu
      open={open}
      x={x}
      y={y}
      items={items}
      onClose={onClose}
      width={250}
      title={song?.title}
      subtitle={song?.artist}
      zIndex={90}
    />
  );
};
