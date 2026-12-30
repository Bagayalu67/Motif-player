import { useCallback, useEffect, useRef, useState } from 'react';
import { Song } from '../types';
import { LtConnStatus, LtTransport } from '../services/ltTransport';

/**
 * 一起听（Listen Together）
 *
 * 房主是播放状态的唯一来源：每隔约 2 秒以及每次切歌 / 播放暂停 / 拖动进度时，
 * 把「当前歌曲 + 播放态 + 进度 + 成员列表 + 歌词行 + 投票状态」广播到房间主题；
 * 听众收到后加载同一首歌，并持续按房主快照校正播放状态与进度（偏差 > 1.5 秒才 seek）。
 * 传输层见 services/ltTransport.ts（公共 MQTT Broker 上的房间主题）。
 */

export type LtRole = 'host' | 'guest';
export type LtPhase = 'idle' | 'in-room';

export interface LtMember {
  id: string;
  name: string;
  avatar?: string;
  isHost?: boolean;
  joinedAt: number;
}

export interface LtTrack {
  song: Song;
  playing: boolean;
  positionMs: number;
  updatedAt: number;
}

export interface LtSnapshot {
  host: { id: string; name: string; avatar?: string };
  members: LtMember[];
  track: LtTrack | null;
}

export interface LtVoteState {
  /** 当前同意票数 */
  count: number;
  /** 通过所需票数 */
  needed: number;
  /** 投票目标歌曲 ID */
  songId: string;
  /** 已投同意票的成员 ID */
  voters: string[];
}

export interface LtUiState {
  phase: LtPhase;
  role: LtRole | null;
  code: string;
  conn: LtConnStatus;
  hostId: string;
  hostName: string;
  hostAvatar?: string;
  members: LtMember[];
  /** 听众：是否已收到过房主的状态（房间是否真实存在） */
  hasHost: boolean;
  /** 听众：房主当前是否有歌在播（房主没播歌时页面展示等待态） */
  hasHostTrack: boolean;
  /** 听众：房主是否仍在广播（超过 12 秒没收到状态视为暂时离线） */
  hostOnline: boolean;
  /** 歌词同步：当前歌词行（房主广播，听众实时显示） */
  lyric: string;
  lyricTranslation: string;
  /** 听众：本人是否已对当前歌曲投了同意切歌票 */
  mySkipVote: boolean;
  /** 当前歌曲的听众投票切歌状态 */
  votes: { skip: LtVoteState };
}

const EMPTY_SKIP_VOTE: LtVoteState = { count: 0, needed: 1, songId: '', voters: [] };

const IDLE_UI: LtUiState = {
  phase: 'idle',
  role: null,
  code: '',
  conn: 'offline',
  hostId: '',
  hostName: '',
  members: [],
  hasHost: false,
  hasHostTrack: false,
  hostOnline: false,
  lyric: '',
  lyricTranslation: '',
  mySkipVote: false,
  votes: { skip: EMPTY_SKIP_VOTE },
};

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOPIC_PREFIX = 'motif/lt/1/';

export function genRoomCode(len = 6): string {
  let out = '';
  for (let i = 0; i < len; i++) out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  return out;
}

export function normalizeRoomCode(input: string): string {
  return String(input || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

const topicOf = (code: string) => TOPIC_PREFIX + code;

/** 房间消息只需要播放所需的歌曲字段，歌词 / 完整封面列表等大字段不带 */
function stripSong(song: Song): Song {
  return {
    id: song.id,
    hash: song.hash,
    hash320: song.hash320,
    hashFlac: song.hashFlac,
    hashHigh: song.hashHigh,
    albumAudioId: song.albumAudioId,
    albumId: song.albumId,
    artistId: song.artistId,
    mixSongId: song.mixSongId,
    mvHash: song.mvHash,
    title: song.title,
    artist: song.artist,
    album: song.album,
    duration: Number(song.duration) || 0,
    coverUrl: song.coverUrl,
    coverUrls: Array.isArray(song.coverUrls) ? song.coverUrls.slice(0, 2) : undefined,
    quality: song.quality,
    payType: song.payType,
    privilege: song.privilege,
    ...((song as any).__testUrl ? ({ __testUrl: (song as any).__testUrl } as any) : {}),
  };
}

function parseVotes(raw: any): LtVoteState {
  const skip = raw && raw.skip ? raw.skip : null;
  if (!skip || typeof skip !== 'object') return EMPTY_SKIP_VOTE;
  return {
    count: Math.max(0, Number(skip.count) || 0),
    needed: Math.max(1, Number(skip.needed) || 1),
    songId: String(skip.songId || ''),
    voters: Array.isArray(skip.voters) ? skip.voters.map((v: any) => String(v)) : [],
  };
}

interface UseListenTogetherOptions {
  me: { id: string; name: string; avatar?: string };
  currentSong?: Song;
  isPlaying: boolean;
  currentTime: number;
  isLoading: boolean;
  isBuffering: boolean;
  /** 当前歌曲的歌词行（用于房主向听众同步歌词；由 App 计算） */
  lyric?: { text: string; translation?: string; next?: string; songId?: string };
  /** 房主收到投票通过 / 手动切歌时调用（App 传入 player.next） */
  onSkipCurrent?: () => void;
  playSong: (song: Song) => void;
  play: () => void;
  pause: () => void;
  seek: (t: number) => void;
  /** 通知外部：自己是否处于「听众跟随」模式（用于禁用本地自动续播 / 交叉淡化） */
  onFollowingChange: (following: boolean) => void;
  onNotice?: (msg: string) => void;
}

export function useListenTogether(opts: UseListenTogetherOptions) {
  const optionsRef = useRef(opts);
  optionsRef.current = opts;

  const [ui, setUi] = useState<LtUiState>(IDLE_UI);
  const uiRef = useRef<LtUiState>(IDLE_UI);
  uiRef.current = ui;

  const transportRef = useRef<LtTransport | null>(null);
  const roleRef = useRef<LtRole | null>(null);
  const codeRef = useRef('');
  const membersRef = useRef<Map<string, LtMember>>(new Map());
  const lastSeenRef = useRef<Map<string, number>>(new Map());
  const hostRef = useRef<{ id: string; name: string; avatar?: string } | null>(null);
  const seqRef = useRef(0);
  const hostJoinedAtRef = useRef(0);
  const lastHostPubRef = useRef<{ songId: string; playing: boolean; posMs: number; atMs: number } | null>(null);
  const lastStateRef = useRef<LtSnapshot | null>(null);
  const lastHostSeenAtRef = useRef(0);
  const lastUiSigRef = useRef('');
  const lastHostMembersSigRef = useRef('');
  const timersRef = useRef<number[]>([]);
  const lastSeekAtRef = useRef(0);
  const lastControlAtRef = useRef(0);
  const lastLoadRef = useRef<{ id: string; at: number }>({ id: '', at: 0 });
  const stoppingRef = useRef(false);
  // 投票切歌：voterId -> songId（只对当前歌曲有效）
  const skipVotesRef = useRef<Map<string, string>>(new Map());
  const lastSkipTriggeredSongRef = useRef('');
  const lastLyricSigRef = useRef('');
  const lastGuestTrackIdRef = useRef('');
  /** 听众端：房主快照里的当前歌曲（房主没播歌时为空）。页面与投票用它，而不是本地 currentSong（本地可能是上一首或曾经播过的歌） */
  const [guestTrack, setGuestTrack] = useState<Song | null>(null);

  const updateUi = useCallback((patch: Partial<LtUiState>) => {
    setUi((prev) => {
      const next = { ...prev, ...patch };
      uiRef.current = next;
      return next;
    });
  }, []);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearInterval(id);
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const stopRoom = useCallback(
    (reset: boolean) => {
      clearTimers();
      const t = transportRef.current;
      transportRef.current = null;
      if (t) t.close();
      roleRef.current = null;
      codeRef.current = '';
      membersRef.current.clear();
      lastSeenRef.current.clear();
      hostRef.current = null;
      lastHostPubRef.current = null;
      lastStateRef.current = null;
      lastUiSigRef.current = '';
      lastHostMembersSigRef.current = '';
      lastLoadRef.current = { id: '', at: 0 };
      lastSeekAtRef.current = 0;
      lastControlAtRef.current = 0;
      skipVotesRef.current.clear();
      lastSkipTriggeredSongRef.current = '';
      lastLyricSigRef.current = '';
      lastGuestTrackIdRef.current = '';
      lastHostSeenAtRef.current = 0;
      setGuestTrack(null);
      optionsRef.current.onFollowingChange(false);
      if (reset) {
        uiRef.current = IDLE_UI;
        setUi(IDLE_UI);
      }
    },
    [clearTimers]
  );

  useEffect(() => {
    return () => {
      stoppingRef.current = true;
      stopRoom(false);
    };
  }, [stopRoom]);

  const publish = useCallback((msg: Record<string, any>) => {
    const t = transportRef.current;
    const code = codeRef.current;
    if (!t || !code) return;
    const me = optionsRef.current.me;
    t.publish(topicOf(code), JSON.stringify({ v: 1, ...msg, from: me.id, mname: me.name, mavatar: me.avatar, ts: Date.now() }));
  }, []);

  const publishState = useCallback(() => {
    const o = optionsRef.current;
    const now = Date.now();
    const me = o.me;
    const members = Array.from(membersRef.current.values())
      .map((m) => ({ ...m, name: m.id === me.id ? me.name : m.name, avatar: m.id === me.id ? me.avatar : m.avatar }))
      .sort((a, b) => (a.isHost ? -1 : 0) - (b.isHost ? -1 : 0) || a.joinedAt - b.joinedAt);
    const song = o.currentSong ? stripSong(o.currentSong) : null;
    const trackSongId = song?.id || '';
    const posMs = Math.max(0, Math.round((o.currentTime || 0) * 1000));
    const track = song ? { song, playing: Boolean(o.isPlaying), positionMs: posMs, updatedAt: now } : null;
    lastHostPubRef.current = { songId: song?.id || '', playing: Boolean(o.isPlaying), posMs, atMs: now };

    // 清理过期投票（只保留当前歌曲的票），按听众人数计算通过票数
    for (const [voterId, songId] of skipVotesRef.current.entries()) {
      if (songId !== trackSongId) skipVotesRef.current.delete(voterId);
    }
    const guestCount = members.filter((m) => m.id !== me.id).length;
    const needed = Math.max(1, Math.floor(guestCount / 2) + 1);
    const voters = trackSongId
      ? [...skipVotesRef.current.entries()].filter(([, sid]) => sid === trackSongId).map(([id]) => id)
      : [];
    const votes = { skip: { count: voters.length, needed, songId: trackSongId, voters } };

    const lyr = o.lyric;
    const lyric = {
      songId: lyr?.songId || trackSongId,
      text: lyr?.text || '',
      translation: lyr?.translation || '',
      next: lyr?.next || '',
    };

    // 房主端成员 / 投票状态变化时同步刷新界面
    const msig = `${members.map((m) => `${m.id}:${m.name}:${m.avatar || ''}:${m.isHost ? 1 : 0}`).join('|')}#${votes.skip.count}:${votes.skip.needed}:${trackSongId}`;
    if (msig !== lastHostMembersSigRef.current) {
      lastHostMembersSigRef.current = msig;
      updateUi({ members, votes });
    }
    publish({
      t: 'state',
      role: 'host',
      host: { id: me.id, name: me.name, avatar: me.avatar },
      members,
      track,
      lyric,
      votes,
      seq: ++seqRef.current,
    });

    // 投票达到门槛：房主自动切到下一首（同一首歌只触发一次）
    if (trackSongId && voters.length >= needed && lastSkipTriggeredSongRef.current !== trackSongId) {
      lastSkipTriggeredSongRef.current = trackSongId;
      const skipFn = optionsRef.current.onSkipCurrent;
      if (skipFn) window.setTimeout(() => skipFn(), 0);
    }
  }, [publish, updateUi]);

  // ---------- 定时器：房主 / 听众 ----------
  const startHostTimers = useCallback(() => {
    // 每 250ms 比对一次本地播放状态 / 歌词行，变化立刻广播
    timersRef.current.push(
      window.setInterval(() => {
        if (roleRef.current !== 'host') return;
        const o = optionsRef.current;
        const prev = lastHostPubRef.current;
        const songId = o.currentSong?.id || '';
        const playing = Boolean(o.isPlaying);
        const posMs = Math.max(0, Math.round((o.currentTime || 0) * 1000));
        const now = Date.now();
        if (!prev) {
          publishState();
        } else {
          const expected = prev.posMs + (prev.playing ? now - prev.atMs : 0);
          const drift = Math.abs(posMs - expected);
          if (prev.songId !== songId || prev.playing !== playing || drift > 1300) publishState();
        }
        // 歌词同步：行变化时单独广播
        const lyr = o.lyric;
        const lSig = `${songId}|${lyr?.text || ''}|${lyr?.translation || ''}|${lyr?.next || ''}`;
        if (lSig !== lastLyricSigRef.current) {
          lastLyricSigRef.current = lSig;
          publish({
            t: 'lyric',
            role: 'host',
            songId,
            text: lyr?.text || '',
            translation: lyr?.translation || '',
            next: lyr?.next || '',
          });
          if (uiRef.current.lyric !== (lyr?.text || '') || uiRef.current.lyricTranslation !== (lyr?.translation || '')) {
            updateUi({ lyric: lyr?.text || '', lyricTranslation: lyr?.translation || '' });
          }
        }
      }, 250)
    );
    // 2 秒心跳：带上最新进度与投票信息，听众据此做轻微漂移校正，同时维持房主在线状态
    timersRef.current.push(
      window.setInterval(() => {
        if (roleRef.current === 'host') publishState();
      }, 2000)
    );
    // 成员超时（听众 13 秒没有任何 beat / hello）
    timersRef.current.push(
      window.setInterval(() => {
        if (roleRef.current !== 'host') return;
        const now = Date.now();
        let changed = false;
        for (const [id, seen] of lastSeenRef.current.entries()) {
          if (now - seen > 13000) {
            lastSeenRef.current.delete(id);
            if (membersRef.current.delete(id)) changed = true;
            skipVotesRef.current.delete(id);
          }
        }
        if (changed) publishState();
      }, 3000)
    );
  }, [publish, publishState, updateUi]);

  const startGuestTimers = useCallback(() => {
    lastHostSeenAtRef.current = Date.now();
    const sendHello = () => {
      if (roleRef.current === 'guest') publish({ t: 'hello', role: 'guest' });
    };
    timersRef.current.push(
      window.setInterval(() => {
        if (roleRef.current !== 'guest') return;
        publish({ t: 'beat', role: 'guest' });
        // 房主静默超过 12 秒：标记为暂时离线（可能退出了或网络断开）
        const alive = Date.now() - lastHostSeenAtRef.current < 12000;
        if (alive !== uiRef.current.hostOnline) updateUi({ hostOnline: alive });
      }, 3000)
    );
    timersRef.current.push(window.setTimeout(sendHello, 50));
    timersRef.current.push(
      window.setTimeout(() => {
        if (roleRef.current === 'guest' && !lastStateRef.current) {
          optionsRef.current.onNotice?.('还没有收到房主的回应，请确认房间码，或让房主检查网络');
        }
      }, 9000)
    );
    // 跟随校正：每 400ms 把本地播放对齐到最新的房主快照
    timersRef.current.push(
      window.setInterval(() => {
        if (roleRef.current !== 'guest') return;
        const st = lastStateRef.current;
        const tr = st?.track;
        if (!tr) return;
        const o = optionsRef.current;
        const remoteId = tr.song.id;
        const localId = o.currentSong?.id || '';
        const now = Date.now();
        if (remoteId !== localId) {
          if (lastLoadRef.current.id === remoteId && now - lastLoadRef.current.at < 6000) return;
          lastLoadRef.current = { id: remoteId, at: now };
          o.playSong(tr.song);
          return;
        }
        // 本地还在加载 / 缓冲时不干预，避免把进行中的 startPlayback 顶掉
        if (o.isLoading || o.isBuffering) return;
        const expectedMs = tr.positionMs + (tr.playing ? now - tr.updatedAt : 0);
        const localMs = Math.max(0, (o.currentTime || 0) * 1000);
        const drift = Math.abs(expectedMs - localMs);
        const wantPlay = Boolean(tr.playing);
        if (wantPlay !== Boolean(o.isPlaying)) {
          if (!wantPlay) {
            if (now - lastControlAtRef.current > 1200) {
              lastControlAtRef.current = now;
              o.pause();
            }
            return;
          }
          // 本地刚播完同一首，房主还没来得及切下一首：先别重播，等新状态
          const durMs = (Number(o.currentSong?.duration) || 0) * 1000;
          const localEnded = durMs > 0 && localMs >= durMs - 1200;
          if (localEnded && expectedMs > 2000) return;
          if (now - lastControlAtRef.current > 1200) {
            lastControlAtRef.current = now;
            o.play();
          }
          return;
        }
        if (drift > 1500 && now - lastLoadRef.current.at > 900 && now - lastSeekAtRef.current > 2600) {
          lastSeekAtRef.current = now;
          o.seek(Math.max(0, expectedMs / 1000));
        }
      }, 400)
    );
  }, [publish, updateUi]);

  // ---------- 角色切换（房主移交） ----------
  const becomeHostRef = useRef<(newHost: { id: string; name: string; avatar?: string }, nextMembers?: LtMember[]) => void>(() => undefined);

  const becomeHost = useCallback(
    (newHost: { id: string; name: string; avatar?: string }, nextMembers?: LtMember[]) => {
      clearTimers();
      const me = optionsRef.current.me;
      roleRef.current = 'host';
      hostRef.current = { id: me.id, name: me.name, avatar: me.avatar };
      hostJoinedAtRef.current = Date.now();
      lastHostPubRef.current = null;
      lastStateRef.current = null;
      lastUiSigRef.current = '';
      lastHostMembersSigRef.current = '';
      lastLyricSigRef.current = '';
      lastSkipTriggeredSongRef.current = '';
      skipVotesRef.current.clear();
      lastHostSeenAtRef.current = 0;
      const baseMembers = (nextMembers && nextMembers.length ? nextMembers : uiRef.current.members) || [];
      const membersMap = new Map<string, LtMember>();
      const now = Date.now();
      for (const m of baseMembers) {
        if (!m || !m.id) continue;
        membersMap.set(m.id, {
          ...m,
          isHost: m.id === me.id,
          joinedAt: m.joinedAt || now,
        });
      }
      membersMap.set(me.id, { id: me.id, name: me.name, avatar: me.avatar, isHost: true, joinedAt: now });
      membersRef.current = membersMap;
      lastSeenRef.current = new Map(Array.from(membersMap.keys()).map((id) => [id, now]));
      const members = Array.from(membersMap.values());
      updateUi({
        role: 'host',
        hostId: me.id,
        hostName: me.name,
        hostAvatar: me.avatar,
        members,
        hasHost: true,
        hostOnline: true,
        votes: { skip: EMPTY_SKIP_VOTE },
        mySkipVote: false,
      });
      optionsRef.current.onFollowingChange(false);
      startHostTimers();
      publishState();
    },
    [clearTimers, publishState, startHostTimers, updateUi]
  );
  becomeHostRef.current = becomeHost;

  const becomeGuest = useCallback(
    (newHost: { id: string; name: string; avatar?: string }) => {
      clearTimers();
      roleRef.current = 'guest';
      hostRef.current = { ...newHost };
      lastHostSeenAtRef.current = Date.now();
      lastStateRef.current = null;
      lastLoadRef.current = { id: '', at: 0 };
      lastSeekAtRef.current = 0;
      lastControlAtRef.current = 0;
      lastUiSigRef.current = '';
      lastLyricSigRef.current = '';
      lastSkipTriggeredSongRef.current = '';
      skipVotesRef.current.clear();
      const members = uiRef.current.members.map((m) => ({ ...m, isHost: m.id === newHost.id }));
      updateUi({
        role: 'guest',
        hostId: newHost.id,
        hostName: newHost.name,
        hostAvatar: newHost.avatar,
        members,
        hasHost: true,
        hostOnline: true,
        lyric: '',
        lyricTranslation: '',
        votes: { skip: EMPTY_SKIP_VOTE },
        mySkipVote: false,
      });
      optionsRef.current.onFollowingChange(true);
      startGuestTimers();
    },
    [clearTimers, startGuestTimers, updateUi]
  );

  // ---------- 消息处理 ----------
  const handleHostMessageRef = useRef<(msg: any) => void>(() => undefined);
  handleHostMessageRef.current = (msg: any) => {
    if (msg.role === 'host') return;
    const id = String(msg.from || '');
    if (!id) return;
    if (msg.t === 'hello' || msg.t === 'beat') {
      lastSeenRef.current.set(id, Date.now());
      const prev = membersRef.current.get(id);
      const next: LtMember = {
        id,
        name: String(msg.mname || '听众'),
        avatar: msg.mavatar || undefined,
        isHost: false,
        joinedAt: prev?.joinedAt || Date.now(),
      };
      const changed = !prev || prev.name !== next.name || prev.avatar !== next.avatar;
      membersRef.current.set(id, next);
      if (msg.t === 'hello' || changed) publishState();
    } else if (msg.t === 'bye') {
      const existed = membersRef.current.delete(id);
      lastSeenRef.current.delete(id);
      skipVotesRef.current.delete(id);
      if (existed) publishState();
    } else if (msg.t === 'vote' && msg.kind === 'skip') {
      if (!membersRef.current.has(id)) return;
      lastSeenRef.current.set(id, Date.now());
      const currentSongId = optionsRef.current.currentSong?.id || '';
      if (!currentSongId) return;
      if (msg.action === 'vote') {
        if (String(msg.targetSongId || '') === currentSongId) skipVotesRef.current.set(id, currentSongId);
      } else if (msg.action === 'unvote') {
        skipVotesRef.current.delete(id);
      }
      publishState();
    }
  };

  const handleGuestMessageRef = useRef<(msg: any) => void>(() => undefined);
  handleGuestMessageRef.current = (msg: any) => {
    if (msg.t === 'state' && msg.host) {
      const host = {
        id: String(msg.host.id || ''),
        name: String(msg.host.name || '房主'),
        avatar: msg.host.avatar || undefined,
      };
      if (!host.id) return;
      // 房主移交后忽略旧房主残留的状态广播
      if (hostRef.current && msg.from && String(msg.from) !== hostRef.current.id) return;
      hostRef.current = host;
      lastHostSeenAtRef.current = Date.now();
      const members: LtMember[] = (Array.isArray(msg.members) ? msg.members : [])
        .filter((m: any) => m && m.id)
        .map((m: any) => ({
          id: String(m.id),
          name: String(m.name || '听众'),
          avatar: m.avatar || undefined,
          isHost: Boolean(m.isHost || m.id === host.id),
          joinedAt: Number(m.joinedAt) || 0,
        }));
      if (!members.some((m) => m.id === host.id)) {
        members.unshift({ id: host.id, name: host.name, avatar: host.avatar, isHost: true, joinedAt: 0 });
      }
      let track: LtTrack | null = null;
      const rt = msg.track;
      if (rt && rt.song && rt.song.id) {
        track = {
          song: rt.song as Song,
          playing: Boolean(rt.playing),
          positionMs: Math.max(0, Number(rt.positionMs) || 0),
          updatedAt: Number(rt.updatedAt) || Date.now(),
        };
      }
      const voteSkip = parseVotes(msg.votes);
      const lyricObj = msg.lyric && typeof msg.lyric === 'object' ? msg.lyric : null;
      const lyricText = lyricObj ? String(lyricObj.text || '') : '';
      const lyricTr = lyricObj ? String(lyricObj.translation || '') : '';
      const trackId = track?.song.id || '';
      const trackChanged = trackId !== lastGuestTrackIdRef.current;
      if (trackChanged) lastGuestTrackIdRef.current = trackId;
      lastStateRef.current = { host, members, track };
      setGuestTrack((prev) => {
        if (!track) return prev ? null : prev;
        if (prev && prev.id === track.song.id) return prev;
        return track.song;
      });
      const sig = JSON.stringify({
        h: host,
        m: members,
        id: track?.song.id || '',
        p: track?.playing ?? false,
        l: lyricText,
        tr: lyricTr,
        v: voteSkip.count,
        vn: voteSkip.needed,
        vs: voteSkip.songId,
        vt: voteSkip.voters.join(','),
      });
      if (sig !== lastUiSigRef.current) {
        lastUiSigRef.current = sig;
        const patch: Partial<LtUiState> = {
          hostId: host.id,
          hostName: host.name,
          hostAvatar: host.avatar,
          members,
          hasHost: true,
          hasHostTrack: Boolean(track),
          hostOnline: true,
          lyric: lyricText,
          lyricTranslation: lyricTr,
          votes: { skip: voteSkip },
        };
        if (trackChanged) patch.mySkipVote = false;
        updateUi(patch);
      }
      return;
    }
    if (msg.t === 'lyric' && msg.role === 'host') {
      if (hostRef.current && msg.from && String(msg.from) !== hostRef.current.id) return;
      lastHostSeenAtRef.current = Date.now();
      const curId = lastStateRef.current?.track?.song.id || '';
      if (msg.songId && curId && String(msg.songId) !== curId) return;
      const text = String(msg.text || '');
      const tr = String(msg.translation || '');
      if (uiRef.current.lyric !== text || uiRef.current.lyricTranslation !== tr) {
        updateUi({ lyric: text, lyricTranslation: tr });
      }
      return;
    }
    if (msg.t === 'transfer' && msg.to) {
      const oldHostId = hostRef.current?.id || '';
      if (oldHostId && msg.from && String(msg.from) !== oldHostId) return;
      const newHost = {
        id: String(msg.to),
        name: String(msg.toName || '房主'),
        avatar: msg.toAvatar || undefined,
      };
      if (!newHost.id) return;
      hostRef.current = newHost;
      lastHostSeenAtRef.current = Date.now();
      const members = uiRef.current.members.map((m) => ({ ...m, isHost: m.id === newHost.id }));
      if (newHost.id === optionsRef.current.me.id) {
        becomeHostRef.current(newHost, members);
      } else {
        updateUi({ hostId: newHost.id, hostName: newHost.name, hostAvatar: newHost.avatar, members, hostOnline: true });
      }
      return;
    }
    if (msg.t === 'bye' && msg.role === 'host') {
      if (hostRef.current && msg.from && String(msg.from) !== hostRef.current.id) return;
      optionsRef.current.onNotice?.('房主已结束一起听');
      stopRoom(true);
    }
  };

  const startTransport = useCallback(
    (code: string) => {
      const me = optionsRef.current.me;
      const transport = new LtTransport({
        clientId: `motif_${me.id}_${Math.random().toString(36).slice(2, 8)}`,
        onStatus: (status) => {
          if (transportRef.current !== transport) return;
          updateUi({ conn: status });
        },
        onOnline: () => {
          if (transportRef.current !== transport) return;
          if (roleRef.current === 'host') {
            publishState();
          } else if (roleRef.current === 'guest') {
            publish({ t: 'hello', role: 'guest' });
          }
        },
        onMessage: (_topic, text) => {
          if (transportRef.current !== transport) return;
          let msg: any;
          try {
            msg = JSON.parse(text);
          } catch (e) {
            return;
          }
          if (!msg || msg.v !== 1) return;
          if (msg.from === optionsRef.current.me.id) return; // 自己发出去的回声
          if (roleRef.current === 'host') handleHostMessageRef.current(msg);
          else if (roleRef.current === 'guest') handleGuestMessageRef.current(msg);
        },
      });
      transportRef.current = transport;
      transport.subscribe(topicOf(code));
      transport.start();
    },
    [publish, publishState, updateUi]
  );

  const createRoom = useCallback((codeOverride?: string) => {
    if (roleRef.current) return;
    const me = optionsRef.current.me;
    const fixed = normalizeRoomCode(codeOverride || '');
    const code = fixed.length === 6 ? fixed : genRoomCode(6);
    codeRef.current = code;
    roleRef.current = 'host';
    seqRef.current = 0;
    lastHostPubRef.current = null;
    lastStateRef.current = null;
    hostRef.current = { id: me.id, name: me.name, avatar: me.avatar };
    hostJoinedAtRef.current = Date.now();
    membersRef.current = new Map([[me.id, { id: me.id, name: me.name, avatar: me.avatar, isHost: true, joinedAt: hostJoinedAtRef.current }]]);
    lastSeenRef.current = new Map();
    lastUiSigRef.current = '';
    lastHostMembersSigRef.current = '';
    lastLyricSigRef.current = '';
    skipVotesRef.current.clear();
    lastSkipTriggeredSongRef.current = '';
    lastGuestTrackIdRef.current = '';
    const lyr = optionsRef.current.lyric;
    uiRef.current = {
      ...IDLE_UI,
      phase: 'in-room',
      role: 'host',
      code,
      conn: 'connecting',
      hostId: me.id,
      hostName: me.name,
      hostAvatar: me.avatar,
      members: Array.from(membersRef.current.values()),
      hasHost: true,
      hasHostTrack: Boolean(optionsRef.current.currentSong),
      hostOnline: true,
      lyric: lyr?.text || '',
      lyricTranslation: lyr?.translation || '',
    };
    setUi(uiRef.current);
    optionsRef.current.onFollowingChange(false);
    startTransport(code);
    startHostTimers();
  }, [startHostTimers, startTransport]);

  const joinRoom = useCallback(
    (rawCode: string) => {
      const code = normalizeRoomCode(rawCode);
      if (code.length !== 6) {
        optionsRef.current.onNotice?.('请输入 6 位房间码');
        return;
      }
      if (roleRef.current) stopRoom(true);
      codeRef.current = code;
      roleRef.current = 'guest';
      hostRef.current = null;
      lastStateRef.current = null;
      membersRef.current.clear();
      lastSeenRef.current.clear();
      lastUiSigRef.current = '';
      lastHostMembersSigRef.current = '';
      lastLoadRef.current = { id: '', at: 0 };
      lastSeekAtRef.current = 0;
      lastControlAtRef.current = 0;
      skipVotesRef.current.clear();
      lastSkipTriggeredSongRef.current = '';
      lastLyricSigRef.current = '';
      lastGuestTrackIdRef.current = '';
      setGuestTrack(null);
      uiRef.current = { ...IDLE_UI, phase: 'in-room', role: 'guest', code, conn: 'connecting', hasHost: false };
      setUi(uiRef.current);
      optionsRef.current.onFollowingChange(true);
      startTransport(code);
      startGuestTimers();
    },
    [startGuestTimers, startTransport, stopRoom]
  );

  const leaveRoom = useCallback(() => {
    if (!roleRef.current) return;
    const role = roleRef.current;
    publish({ t: 'bye', role });
    stopRoom(true);
  }, [publish, stopRoom]);

  /** 听众：投票 / 取消投票切歌 */
  const voteSkip = useCallback(() => {
    if (roleRef.current !== 'guest') return;
    const targetSongId = lastStateRef.current?.track?.song.id || optionsRef.current.currentSong?.id || '';
    if (!targetSongId) return;
    const prevTrack = lastStateRef.current?.track?.song.id || '';
    if (!prevTrack) return;
    const nextVal = !uiRef.current.mySkipVote;
    publish({ t: 'vote', kind: 'skip', action: nextVal ? 'vote' : 'unvote', targetSongId, role: 'guest' });
    updateUi({ mySkipVote: nextVal });
  }, [publish, updateUi]);

  /** 房主：直接切到下一首 */
  const skipNow = useCallback(() => {
    if (roleRef.current !== 'host') return;
    optionsRef.current.onSkipCurrent?.();
  }, []);

  /** 房主：把房主移交给指定成员 */
  const transferHost = useCallback(
    (targetId: string) => {
      if (roleRef.current !== 'host') return;
      const id = String(targetId || '');
      const meId = optionsRef.current.me.id;
      if (!id || id === meId) return;
      const target = membersRef.current.get(id);
      if (!target) return;
      publish({ t: 'transfer', role: 'host', to: target.id, toName: target.name, toAvatar: target.avatar });
      becomeGuest({ id: target.id, name: target.name, avatar: target.avatar });
    },
    [becomeGuest, publish]
  );

  return {
    state: ui,
    /** 听众：房主当前在播的歌曲（本地可能还没切过去或房主没播歌） */
    guestTrack,
    createRoom,
    joinRoom,
    leaveRoom,
    voteSkip,
    skipNow,
    transferHost,
    debug: () => ({
      role: roleRef.current,
      code: codeRef.current,
      lastState: lastStateRef.current,
      lastLoad: lastLoadRef.current,
      lastSeekAt: lastSeekAtRef.current,
      lastControlAt: lastControlAtRef.current,
      votes: Array.from(skipVotesRef.current.entries()),
    }),
  };
}
