import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clapperboard, ExternalLink, Film, RefreshCw } from 'lucide-react';
import { Song } from '../../types';
import { fetchMvUrl, resolveFreshSong } from '../../services/kugou';
import { ModalShell } from './ModalShell';

interface MvModalProps {
  open: boolean;
  onClose: () => void;
  song?: Song;
  /** MV 视频真正开始播放时触发（用于暂停底层歌曲，避免双声道叠加） */
  onVideoPlayStart?: () => void;
}

export const MvModal: React.FC<MvModalProps> = ({ open, onClose, song, onVideoPlayStart }) => {
  const [url, setUrl] = useState('');
  const [proxyUrl, setProxyUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [useDirect, setUseDirect] = useState(false);
  const [ready, setReady] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const triedDirectRef = useRef(false);

  const resolveMv = useCallback(async () => {
    setReady(false);
    setUseDirect(false);
    triedDirectRef.current = false;
    setError('');
    setUrl('');
    setProxyUrl('');
    if (!song) return;
    setLoading(true);
    try {
      let mvHash = song.mvHash;
      if (!mvHash) {
        const fresh = await resolveFreshSong(song);
        mvHash = fresh?.mvHash;
      }
      if (!mvHash) {
        setError('这首歌暂无 MV');
        return;
      }
      const res = await fetchMvUrl(mvHash);
      setUrl(res.url);
      setProxyUrl(res.proxyUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : '获取 MV 失败');
    } finally {
      setLoading(false);
    }
  }, [song]);

  useEffect(() => {
    if (!open) return;
    resolveMv();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, song?.id, reloadTick]);

  const src = useDirect ? url : proxyUrl;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={<Clapperboard className="w-[19px] h-[19px]" />}
      title="MV 播放"
      subtitle={song ? `${song.title} · ${song.artist}` : ''}
      widthClass="w-[940px]"
      bodyClassName="!px-3 !pb-3"
    >
      <div className="keep-white relative w-full aspect-video rounded-[18px] overflow-hidden bg-black/70 border border-white/10 flex items-center justify-center">
        {loading ? (
          <div className="flex flex-col items-center gap-3 text-white/55">
            <Film className="w-10 h-10 animate-pulse" />
            <div className="text-[13.5px] font-semibold">正在获取 MV…</div>
          </div>
        ) : error ? (
          <div className="text-center px-8">
            <Clapperboard className="w-11 h-11 mx-auto text-white/25" />
            <div className="text-[15px] font-semibold text-white/80 mt-3">{error}</div>
            <div className="text-[12.5px] text-white/40 mt-1.5">部分歌曲因版权原因未提供 MV，或 MV 资源暂不可用</div>
            {error !== '这首歌暂无 MV' && (
              <button onClick={() => setReloadTick((n) => n + 1)} className="chip mt-4 h-9 px-5">
                <RefreshCw className="w-3.5 h-3.5" />
                重试
              </button>
            )}
          </div>
        ) : (
          <>
            <video
              key={src}
              src={src}
              poster={song?.coverUrl}
              controls
              autoPlay
              playsInline
              preload="metadata"
              className="absolute inset-0 w-full h-full object-contain"
              onLoadedData={() => setReady(true)}
              onPlaying={() => onVideoPlayStart?.()}
              onError={() => {
                if (!triedDirectRef.current && url && !useDirect) {
                  triedDirectRef.current = true;
                  setUseDirect(true);
                } else {
                  setError('MV 加载失败，请检查网络后重试');
                }
              }}
            />
            {!ready && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-11 h-11 rounded-full border-2 border-white/25 border-t-white animate-spin" />
              </div>
            )}
            {url && ready && (
              <button
                onClick={() => window.electronAPI?.openExternal(url.replace(/^http:\/\//i, 'https://'))}
                className="absolute top-3 right-3 h-8 px-3 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-[12px] font-semibold text-white/85 hover:text-white hover:bg-black/70 flex items-center gap-1.5"
                title="在浏览器中打开"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                浏览器打开
              </button>
            )}
          </>
        )}
      </div>
    </ModalShell>
  );
};
