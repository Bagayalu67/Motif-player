import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Copy,
  Crown,
  Headphones,
  Loader2,
  LogOut,
  Music2,
  Plus,
  RefreshCw,
  SkipForward,
  UserPlus,
  UsersRound,
  Vote,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Playlist, Song } from '../types';
import { AlbumArt } from '../components/AlbumArt';
import { MediaCard } from '../components/MediaCard';
import { LtUiState, normalizeRoomCode } from '../hooks/useListenTogether';

interface ListenTogetherPageProps {
  ui: LtUiState;
  me: { id: string; name: string; avatar?: string };
  currentSong?: Song;
  /** 听众：房主快照里的当前歌曲（房主没播歌时为空；本地 currentSong 可能是旧歌） */
  guestTrack?: Song | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onCreate: () => void;
  onJoin: (code: string) => void;
  onLeave: () => void;
  onCopyCode: (code: string) => void;
  playlists: Playlist[];
  playlistsLoading: boolean;
  onRefreshPlaylists: () => void;
  onOpenPlaylist: (pl: Playlist) => void;
  /** 房主：直接跳到下一首 */
  onSkip: () => void;
  /** 听众：投票 / 取消投票切歌 */
  onVoteSkip: () => void;
  /** 房主：把房主移交给某个听众 */
  onTransferHost: (memberId: string) => void;
}

const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
};

const Avatar: React.FC<{ name: string; src?: string; size?: number }> = ({ name, src, size = 36 }) => {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [src]);
  const ch = (name || '?').trim().charAt(0).toUpperCase() || '?';
  if (src && !broken) {
    return (
      <img
        src={src}
        alt=""
        draggable={false}
        onError={() => setBroken(true)}
        className="rounded-full object-cover shrink-0 ring-1 ring-white/15"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className="keep-white rounded-full shrink-0 flex items-center justify-center font-bold text-white bg-gradient-to-br from-[#ff5a6e] via-[#fa2d48] to-[#7a3fe0] ring-1 ring-white/15"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
    >
      {ch}
    </span>
  );
};

/** 一排圆形头像：房间一般最多 4 人，直接并排展示全部成员；超过 max 时才折叠为 +N */
const AvatarRow: React.FC<{
  people: { id: string; name: string; avatar?: string }[];
  size?: number;
  max?: number;
}> = ({ people, size = 30, max = 4 }) => {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {shown.map((p) => (
        <span key={p.id} title={p.name} className="shrink-0">
          <Avatar name={p.name} src={p.avatar} size={size} />
        </span>
      ))}
      {rest > 0 && (
        <span
          className="keep-white rounded-full shrink-0 flex items-center justify-center font-bold text-white/70 bg-white/10 ring-1 ring-white/15"
          style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}
          title={people.slice(max).map((p) => p.name).join('、')}
        >
          +{rest}
        </span>
      )}
    </div>
  );
};

export const ListenTogetherPage: React.FC<ListenTogetherPageProps> = ({
  ui,
  me,
  currentSong: localSong,
  guestTrack,
  isPlaying,
  currentTime,
  duration,
  onCreate,
  onJoin,
  onLeave,
  onCopyCode,
  playlists,
  playlistsLoading,
  onRefreshPlaylists,
  onOpenPlaylist,
  onSkip,
  onVoteSkip,
  onTransferHost,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [transferConfirmId, setTransferConfirmId] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);
  useEffect(() => {
    setTransferConfirmId(null);
  }, [ui.role, ui.hostId, ui.code]);
  useEffect(() => {
    return () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const inRoom = ui.phase === 'in-room';
  const isHost = ui.role === 'host';
  const code = ui.code || '';
  // 房间成员头像：进房后取房间内全部成员，未开一起听时只有自己
  const memberPeople = (ui.members.length ? ui.members : [{ id: me.id, name: me.name, avatar: me.avatar }]).map((m) => ({
    id: m.id,
    name: m.name,
    avatar: m.avatar,
  }));

  const handleCopy = () => {
    if (!code) return;
    onCopyCode(code);
    setCopied(true);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
  };

  const connPill =
    ui.conn === 'online' ? (
      <span className="inline-flex items-center gap-1.5 px-2 py-[3px] rounded-full ok-badge text-[10.5px] font-semibold">
        <Wifi className="w-3 h-3" />
        已连接
      </span>
    ) : ui.conn === 'connecting' ? (
      <span className="inline-flex items-center gap-1.5 px-2 py-[3px] rounded-full bg-white/10 border border-white/15 text-[10.5px] font-semibold text-white/70">
        <Loader2 className="w-3 h-3 animate-spin" />
        连接中…
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 px-2 py-[3px] rounded-full bg-rose-400/15 border border-rose-400/30 text-[10.5px] font-semibold text-rose-300">
        <WifiOff className="w-3 h-3" />
        正在重连…
      </span>
    );

  if (!inRoom) {
    const canJoin = codeInput.length === 6;
    return (
      <div className="pb-8 anim-fade-up">
        <div className="pt-0.5 pb-6 flex items-baseline gap-3 flex-wrap">
          <h1 className="text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none text-white">一起听</h1>
        </div>

        {/* 操作卡片 */}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* 创建房间 */}
          <div className="rounded-[20px] lg-inset p-5 flex flex-col">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-[12px] bg-white/[0.08] border border-white/10 flex items-center justify-center shrink-0">
                <Plus className="w-[18px] h-[18px] text-white/85" />
              </span>
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-white/92">发起一起听</div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2.5 rounded-[14px] bg-white/[0.045] border border-white/10 px-3 py-2.5 min-h-[54px]">
            <AvatarRow people={memberPeople} size={30} />
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-white/85 truncate">
                {memberPeople.length > 1 ? memberPeople.map((m) => m.name).join('、') : me.name}
              </div>
            </div>
          </div>
            <button
              onClick={onCreate}
              className="btn-accent mt-4 h-11 rounded-[14px] flex items-center justify-center gap-2 text-[14px] font-bold w-full"
            >
              <UsersRound className="w-[17px] h-[17px]" />
              创建房间
            </button>
          </div>

          {/* 加入房间 */}
          <div className="rounded-[20px] lg-inset p-5 flex flex-col">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-[12px] bg-white/[0.08] border border-white/10 flex items-center justify-center shrink-0">
                <UserPlus className="w-[18px] h-[18px] text-white/85" />
              </span>
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-white/92">加入房间</div>
              </div>
            </div>
            <div className="relative mt-4">
              <input
                value={codeInput}
                onChange={(e) => setCodeInput(normalizeRoomCode(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canJoin) onJoin(codeInput);
                }}
                placeholder=" "
                spellCheck={false}
                autoComplete="off"
                aria-label="房间码"
                maxLength={6}
                className="glass-input w-full h-12 rounded-[14px] text-center text-[22px] font-extrabold uppercase text-white/92 outline-none pl-[0.4em] tracking-[0.4em]"
              />
              {!codeInput && (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] font-medium text-white/32">
                  输入房间码
                </span>
              )}
            </div>
            <button
              onClick={() => onJoin(codeInput)}
              disabled={!canJoin}
              className="btn-accent mt-4 h-11 rounded-[14px] flex items-center justify-center gap-2 text-[14px] font-bold w-full disabled:opacity-40"
            >
              <Headphones className="w-[17px] h-[17px]" />
              加入一起听
            </button>
          </div>
        </div>

        {/* 适合一起听的歌单：挑一个对唱 / 合唱 / 轻音乐歌单，播放后发起或加入一起听 */}
        <section className="mt-8">
          <div className="flex items-end justify-between gap-3 mb-3">
            <div>
              <h2 className="text-[19px] font-extrabold tracking-[-0.02em] text-white">适合一起听的歌单</h2>
              <div className="text-[12.5px] text-white/42 mt-1">对唱、合唱、轻音乐…挑一个歌单，播放后发起或加入一起听</div>
            </div>
            <button
              onClick={onRefreshPlaylists}
              disabled={playlistsLoading}
              className="chip h-8 px-3.5 text-[12px] font-semibold disabled:opacity-50 shrink-0"
              title="换一批歌单"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${playlistsLoading ? 'animate-spin-slow' : ''}`} />
              换一批
            </button>
          </div>
          {playlistsLoading && playlists.length === 0 ? (
            <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-4 gap-y-6">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="aspect-[4/3] rounded-[12px] skeleton" />
              ))}
            </div>
          ) : playlists.length === 0 ? (
            <div className="lg-soft rounded-[18px] px-5 py-6 text-[12.5px] text-white/45">
              暂时没有获取到歌单，点「换一批」再试试。
            </div>
          ) : (
            <div className="grid grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-x-4 gap-y-6">
              {playlists.map((pl) => (
                <MediaCard
                  key={pl.id}
                  id={pl.id}
                  title={pl.title}
                  subtitle={`${pl.creator || '酷狗音乐'}${pl.count ? ` · ${pl.count} 首` : ''}`}
                  coverUrl={pl.coverUrl}
                  variant="overlay"
                  onOpen={() => onOpenPlaylist(pl)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  // ---------- 房间内 ----------
  const isGuest = ui.role === 'guest';
  // 听众看到的是房主在播的歌（来自房主快照），不是本地 currentSong：本地可能还没切过去，或者房主根本没播歌
  const currentSong = isGuest ? guestTrack || undefined : localSong;
  const showGuestWaiting = isGuest && !ui.hasHost;
  const showHostEmpty = isGuest && ui.hasHost && !ui.hasHostTrack;
  const showTrack = !showGuestWaiting && !showHostEmpty && Boolean(currentSong);
  const dur = Math.max(0, Number(duration) || 0);
  const cur = Math.min(Math.max(0, Number(currentTime) || 0), dur || Number(currentTime) || 0);
  const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
  const hostName = ui.hostName || '房主';
  const members = ui.members.length ? ui.members : [{ id: 'me', name: me.name, avatar: me.avatar, isHost, joinedAt: 0 }];
  const onlineCount = members.length;

  return (
    <div className="pb-8 anim-fade-up">
      {/* 顶栏 */}
      <div className="pt-1 pb-4 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-[32px] xl:text-[36px] font-extrabold tracking-[-0.035em] leading-none text-white">一起听</h1>
          <AvatarRow people={memberPeople} size={28} />
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-[4px] rounded-full text-[11px] font-bold ${
              isHost ? 'ok-badge' : 'bg-white/[0.08] border border-white/12 text-white/70'
            }`}
          >
            {isHost && <Crown className="w-3 h-3" />}
            {isHost ? '房主' : '听众'}
          </span>
          {connPill}
          <button
            onClick={onLeave}
            className="chip h-8 px-3.5 text-[12px] font-semibold hover:text-rose-300"
            title={isHost ? '结束房间，所有人都会退出一起听' : '离开房间，不影响本地继续播放'}
          >
            <LogOut className="w-3.5 h-3.5" />
            {isHost ? '结束一起听' : '离开房间'}
          </button>
        </div>
      </div>

      {/* 房间码 */}
      <section className="relative overflow-hidden rounded-[22px] lg-inset p-5 flex flex-col md:flex-row md:items-center gap-4 md:gap-6">
        <div className="pointer-events-none absolute -right-12 -top-16 w-52 h-52 rounded-full bg-[#fa2d48]/18 blur-3xl" />
        <div className="relative min-w-0 flex-1">
          <div className="text-[11.5px] font-bold uppercase tracking-[0.16em] text-white/45">房间码 · Room Code</div>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-[38px] leading-none font-extrabold tracking-[0.22em] text-shadow-soft font-mono select-all">
              {code}
            </span>
          </div>
        </div>
        <div className="relative flex items-center gap-2 shrink-0">
          <button onClick={handleCopy} className="chip h-10 px-4 text-[12.5px] font-semibold">
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? '已复制' : '复制房间码'}
          </button>
        </div>
      </section>

      {isGuest && ui.hasHost && !ui.hostOnline && (
        <div className="mt-3 rounded-[14px] px-4 py-2.5 bg-amber-400/12 border border-amber-400/25 text-[12px] font-medium text-amber-200 flex items-center gap-2">
          <WifiOff className="w-3.5 h-3.5" />
          房主暂时离线了，正在等待对方重新连接…
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.12fr_0.88fr]">
        {/* 正在播放 */}
        <section className="rounded-[20px] lg-inset p-5 flex flex-col min-h-[176px]">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-white/45">正在播放</div>
            {showTrack && (
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                  isPlaying ? 'text-white/70' : 'text-white/40'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isPlaying ? 'bg-[#ff5068]' : 'bg-white/30'}`} />
                {isPlaying ? '播放中' : '已暂停'}
              </span>
            )}
          </div>

          {showTrack && currentSong ? (
            <>
              <div className="mt-3 flex items-center gap-4 min-w-0">
                <div className="w-[86px] h-[86px] rounded-[14px] overflow-hidden ring-1 ring-white/10 cover-shadow shrink-0">
                  <AlbumArt
                    src={currentSong.coverUrl}
                    fallbackSrcs={currentSong.coverUrls}
                    seed={currentSong.id}
                    className="w-full h-full"
                    iconClassName="w-8 h-8"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[17px] font-bold tracking-[-0.01em] truncate text-white/92">{currentSong.title}</div>
                  <div className="mt-1 text-[12.5px] font-medium text-white/55 truncate">{currentSong.artist || '未知歌手'}</div>
                  {currentSong.album && (
                    <div className="mt-0.5 text-[11.5px] font-medium text-white/38 truncate">{currentSong.album}</div>
                  )}
                </div>
              </div>
              <div className="mt-4">
                <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-white/75 transition-[width] duration-500 ease-linear"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] font-medium text-white/40 tabular-nums">
                  <span>{fmtTime(cur)}</span>
                  <span>{fmtTime(dur)}</span>
                </div>
              </div>

              {/* 歌词同步：房主把当前歌词行广播给房间内所有人 */}
              <div
                data-lt-lyric
                className="mt-3 rounded-[14px] bg-white/[0.04] border border-white/[0.07] px-4 py-2.5 min-h-[72px] flex flex-col justify-center"
              >
                <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/38">
                  <Music2 className="w-3 h-3" />
                  歌词同步
                </div>
                <div data-lt-lyric-text className="mt-1 text-[15px] font-bold text-white/92 truncate">
                  {ui.lyric || '暂无歌词'}
                </div>
                {ui.lyricTranslation && (
                  <div className="mt-0.5 text-[11.5px] font-medium text-white/50 truncate">{ui.lyricTranslation}</div>
                )}
              </div>

              {/* 切歌：房主直接下一首，听众投票切歌 */}
              <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                {isHost ? (
                  <button
                    type="button"
                    data-lt-skip
                    onClick={onSkip}
                    className="chip h-8 px-3.5 text-[12px] font-semibold"
                    title="直接播放下一首"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    跳过这首
                  </button>
                ) : (
                  <button
                    type="button"
                    data-lt-vote
                    onClick={onVoteSkip}
                    className={`h-8 px-3.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5 transition ${
                      ui.mySkipVote
                        ? 'btn-accent'
                        : 'chip hover:!bg-white/20'
                    }`}
                    title="听众投票切歌：同意票数过半后房主自动切到下一首"
                  >
                    <Vote className="w-3.5 h-3.5" />
                    {ui.mySkipVote ? '已同意切歌 · 点击取消' : '投票切歌'}
                  </button>
                )}
                <span className="text-[11px] font-medium text-white/42 tabular-nums" data-lt-vote-status>
                  {ui.votes.skip.count > 0
                    ? `已有 ${ui.votes.skip.count}/${ui.votes.skip.needed} 位听众同意切歌`
                    : isHost
                      ? `听众投票达到 ${ui.votes.skip.needed} 票自动切歌`
                      : `过半听众（${ui.votes.skip.needed} 票）同意即切歌`}
                </span>
              </div>
              {ui.votes.skip.count > 0 && ui.votes.skip.songId === (currentSong?.id || '') && (
                <div className="mt-3">
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#ff6b80] to-[#fa2d48] transition-[width] duration-300"
                      style={{ width: `${Math.min(100, Math.round((ui.votes.skip.count / Math.max(1, ui.votes.skip.needed)) * 100))}%` }}
                    />
                  </div>
                </div>
              )}
            </>
          ) : showGuestWaiting ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
              <Loader2 className="w-6 h-6 text-white/45 animate-spin" />
              <div className="mt-3 text-[13px] font-semibold text-white/70">正在等待房主回应…</div>
            </div>
          ) : showHostEmpty ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
              <Headphones className="w-6 h-6 text-white/40" />
              <div className="mt-3 text-[13px] font-semibold text-white/70">房主还没有开始播放</div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
              <Headphones className="w-6 h-6 text-white/40" />
              <div className="mt-3 text-[13px] font-semibold text-white/70">还没有开始播放</div>
            </div>
          )}
        </section>

        {/* 房间成员 */}
        <section className="rounded-[20px] lg-inset p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-white/45">房间成员</div>
            <span className="text-[11px] font-semibold text-white/40 tabular-nums">{onlineCount} 人</span>
          </div>
          {showGuestWaiting ? (
            <div className="mt-4 flex flex-col gap-2.5">
              {[0, 1].map((i) => (
                <div key={i} className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-full bg-white/[0.07] animate-pulse" />
                  <span className="h-3 rounded-full bg-white/[0.07] animate-pulse" style={{ width: i === 0 ? 96 : 72 }} />
                </div>
              ))}
            </div>
          ) : (
            <ul className="mt-3 space-y-1.5 max-h-[240px] overflow-y-auto no-scrollbar -mr-1 pr-1">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-2.5 rounded-[12px] px-2 py-2 bg-white/[0.04] border border-white/[0.06]">
                  <Avatar name={m.name} src={m.avatar} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13px] font-semibold text-white/88 truncate">{m.name}</span>
                      {m.id === ui.hostId || m.isHost ? (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-full ok-badge text-[9.5px] font-bold shrink-0">
                          <Crown className="w-2.5 h-2.5" />
                          房主
                        </span>
                      ) : null}
                      {m.id === me.id && (
                        <span className="text-[10px] font-semibold text-white/38 ml-0.5 shrink-0">（我）</span>
                      )}
                    </div>
                  </div>
                  {isHost && !m.isHost && m.id !== me.id && m.id !== ui.hostId && (
                    <div className="ml-auto flex items-center gap-1 shrink-0">
                      {transferConfirmId === m.id ? (
                        <>
                          <button
                            type="button"
                            data-lt-transfer-confirm={m.id}
                            onClick={() => {
                              onTransferHost(m.id);
                              setTransferConfirmId(null);
                            }}
                            className="h-7 px-2.5 rounded-full text-[10.5px] font-bold bg-rose-500/85 text-white hover:brightness-110 transition"
                            title={`确认把房主移交给 ${m.name}`}
                          >
                            确认移交
                          </button>
                          <button
                            type="button"
                            onClick={() => setTransferConfirmId(null)}
                            className="w-7 h-7 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 transition"
                            title="取消"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          data-lt-transfer={m.id}
                          onClick={() => setTransferConfirmId(m.id)}
                          className="chip h-7 px-2.5 text-[10.5px] font-semibold"
                          title={`把房主移交给 ${m.name}，移交后你将成为听众`}
                        >
                          <ArrowRightLeft className="w-3 h-3" />
                          移交
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
