import React, { useState } from 'react';
import { Check, Heart, ListMusic, ListPlus, LogIn } from 'lucide-react';
import { LocalPlaylist, Playlist, PlaylistAddTarget, Song, UserProfile } from '../../types';
import { AlbumArt } from '../AlbumArt';
import { ModalShell } from './ModalShell';

interface AddToPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  song?: Song;
  user: UserProfile | null;
  playlists: Playlist[];
  /** 本机歌单（不登录也能添加） */
  localPlaylists?: LocalPlaylist[];
  favoritesCount: number;
  isFavorite: boolean;
  onAdd: (song: Song, target: PlaylistAddTarget) => Promise<boolean>;
  onOpenLogin: () => void;
}

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({
  open,
  onClose,
  song,
  user,
  playlists,
  localPlaylists = [],
  favoritesCount,
  isFavorite,
  onAdd,
  onOpenLogin,
}) => {
  const [busy, setBusy] = useState<string>('');
  const [added, setAdded] = useState<string>('');

  const handle = async (target: PlaylistAddTarget) => {
    if (!song || busy) return;
    const key = target === 'favorites' ? 'favorites' : 'kind' in target ? target.id : `local:${target.localId}`;
    setBusy(key);
    try {
      const ok = await onAdd(song, target);
      if (ok) {
        setAdded(key);
        window.setTimeout(() => {
          setAdded('');
          onClose();
        }, 520);
      }
    } finally {
      setBusy('');
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={<ListPlus className="w-[19px] h-[19px]" />}
      title="添加至歌单"
      subtitle="选择要添加到的歌单"
      widthClass="w-[470px]"
    >
      {song && (
        <div className="flex items-center gap-3 rounded-[16px] bg-white/[0.05] border border-white/10 p-3 mb-4">
          <AlbumArt
            src={song.coverUrl}
            fallbackSrcs={song.coverUrls}
            seed={song.id}
            className="w-[50px] h-[50px] rounded-[12px] shrink-0 ring-1 ring-white/10"
            iconClassName="w-5 h-5"
          />
          <div className="min-w-0 flex-1">
            <div className="text-[14.5px] font-semibold truncate">{song.title}</div>
            <div className="text-[12.5px] text-white/48 truncate mt-0.5">{song.artist}</div>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-1.5 max-h-[320px] ly-modal-scroll pr-0.5">
        <button
          onClick={() => handle('favorites')}
          disabled={Boolean(busy)}
          className="group flex items-center gap-3 rounded-[15px] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.09] disabled:opacity-70"
        >
          <div className="w-11 h-11 rounded-[12px] bg-gradient-to-br from-[#ff5068] to-[#f5233f] flex items-center justify-center shrink-0 shadow-[0_8px_18px_rgba(250,45,72,0.32)]">
            <Heart className="w-5 h-5 text-white fill-current" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-semibold">我喜欢</div>
            <div className="text-[12px] text-white/42 mt-0.5">歌单 · {favoritesCount} 首</div>
          </div>
          {added === 'favorites' || isFavorite ? (
            <span className="text-[12px] font-semibold text-white/55 flex items-center gap-1">
              <Check className="w-4 h-4" />
              {added === 'favorites' ? '已添加' : '已收藏'}
            </span>
          ) : (
            <span className="text-[12px] font-semibold text-white/35 group-hover:text-white/70">
              {busy === 'favorites' ? '添加中…' : '添加'}
            </span>
          )}
        </button>

        {localPlaylists.length > 0 && (
          <div className="px-1 pt-1 pb-0.5 text-[11px] font-semibold text-white/38 tracking-[0.02em]">本机歌单</div>
        )}
        {localPlaylists.map((lp) => {
          const key = `local:${lp.id}`;
          const isBusy = busy === key;
          const isAdded = added === key;
          return (
            <button
              key={key}
              onClick={() => handle({ localId: lp.id })}
              disabled={Boolean(busy)}
              className="group flex items-center gap-3 rounded-[15px] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.09] disabled:opacity-70"
            >
              <AlbumArt
                src={lp.songs[0]?.coverUrl}
                seed={lp.id}
                className="w-11 h-11 rounded-[12px] shrink-0 ring-1 ring-white/10"
                iconClassName="w-5 h-5"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold truncate">{lp.title}</div>
                <div className="text-[12px] text-white/42 mt-0.5 truncate">本机歌单 · {lp.songs.length} 首</div>
              </div>
              {isAdded ? (
                <span className="text-[12px] font-semibold text-white/60 flex items-center gap-1">
                  <Check className="w-4 h-4" />
                  已添加
                </span>
              ) : (
                <span className="text-[12px] font-semibold text-white/35 group-hover:text-white/70">
                  {isBusy ? '添加中…' : '添加'}
                </span>
              )}
            </button>
          );
        })}

        {user && playlists.length > 0 && (
          <div className="px-1 pt-1.5 pb-0.5 text-[11px] font-semibold text-white/38 tracking-[0.02em]">酷狗账号歌单</div>
        )}
        {user &&
          playlists.map((pl) => {
            const key = pl.id;
            const isBusy = busy === key;
            const isAdded = added === key;
            return (
              <button
                key={key}
                onClick={() => handle(pl)}
                disabled={Boolean(busy)}
                className="group flex items-center gap-3 rounded-[15px] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.09] disabled:opacity-70"
              >
                <AlbumArt
                  src={pl.coverUrl}
                  seed={pl.id}
                  className="w-11 h-11 rounded-[12px] shrink-0 ring-1 ring-white/10"
                  iconClassName="w-5 h-5"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold truncate">{pl.title}</div>
                  <div className="text-[12px] text-white/42 mt-0.5 truncate">
                    {pl.count ? `${pl.count} 首歌曲` : '歌单'}
                    {pl.listid !== undefined ? ` · ID ${pl.listid}` : ''}
                  </div>
                </div>
                {isAdded ? (
                  <span className="text-[12px] font-semibold text-white/60 flex items-center gap-1">
                    <Check className="w-4 h-4" />
                    已添加
                  </span>
                ) : (
                  <span className="text-[12px] font-semibold text-white/35 group-hover:text-white/70">
                    {isBusy ? '添加中…' : '添加'}
                  </span>
                )}
              </button>
            );
          })}
      </div>

      {!user ? (
        <div className="mt-4 rounded-[16px] bg-white/[0.045] border border-white/10 px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ListMusic className="w-4 h-4 text-white/50 shrink-0" />
            <div className="text-[12.5px] text-white/55 leading-snug">登录酷狗概念版后，可添加到你的账号歌单</div>
          </div>
          <button
            onClick={onOpenLogin}
            className="btn-accent h-9 px-4 rounded-full text-[12.5px] font-bold flex items-center gap-1.5 shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" />
            去登录
          </button>
        </div>
      ) : playlists.length === 0 && localPlaylists.length === 0 ? (
        <div className="mt-4 text-center text-[12.5px] text-white/40">还没有自建歌单，先添加到「我喜欢」吧</div>
      ) : null}
    </ModalShell>
  );
};
