import { useCallback, useEffect, useRef } from 'react';
import { Song } from '../types';
import { fetchListenGradeInfo, reportListenEvent, uploadListenHistory } from '../services/kugou';
import { isLoggedInCookie } from '../services/storage';
import { log } from '../services/logger';

/** 少于 5 秒的播放不上报，避免误触 / 试听刷云端记录 */
const MIN_REPORT_MS = 5000;
const TAG = 'cloudlisten';

interface Session {
  songId: string;
  mixSongId: number;
  durationSec: number;
  lastTick: number;
  elapsedMs: number;
}

/** 供自动化验证读取的上报计数器（不影响功能） */
const debugState = {
  starts: 0,
  ends: 0,
  history: 0,
  historyFail: 0,
  historyCode: null as number | string | null,
  gradeBase: null as number | null,
  lastEnd: null as Record<string, unknown> | null,
};

export function cloudListenDebug() {
  return { ...debugState };
}

/** 只有酷狗在线歌曲才有可上报的 MixSongID；本地音乐与云盘歌曲不在酷狗统计体系内 */
function mixIdOf(song?: Song | null): number {
  if (!song || song.localFile || song.cloud) return 0;
  const n = Number(song.mixSongId ?? song.albumAudioId ?? song.id);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

/** 从等级查询响应里解析服务端累计听歌秒数（作为 d_sec 基线） */
function gradeSeconds(body: any): number | null {
  const scopes = [body?.data, body?.data?.grade_info, body?.data?.user_grade_info, body];
  for (const obj of scopes) {
    if (!obj || typeof obj !== 'object') continue;
    for (const key of ['d_sec', 'listen_time', 'listen_seconds', 'total_time', 'total_seconds', 'duration', 'listen_duration', 'grade_time']) {
      const v = Number(obj[key]);
      if (obj[key] != null && Number.isFinite(v) && v >= 0) return Math.floor(v);
    }
  }
  return null;
}

/**
 * 把本机真实播放同步到酷狗云端：
 * - 听歌统计：概念版云端听歌历史（youth/playhistory/upload）
 * - 听歌时长：CSCC 播放上报 start/end（end 携带真实播放毫秒数），
 *   并在可用时同步账号听歌等级累计时长（d_sec / diff_sec）
 * 全部为后台静默上报，失败只记日志，不影响播放。
 */
export function useCloudListenSync(song: Song | null | undefined, isPlaying: boolean, enabled = true) {
  const sessionRef = useRef<Session | null>(null);
  const gradeRef = useRef<number | null>(null);
  const tailRef = useRef<Promise<unknown>>(Promise.resolve());
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  // 取一次服务端累计时长基线，之后每次成功上报按本次新增秒数累加
  useEffect(() => {
    if (!enabled || !isLoggedInCookie()) return;
    let alive = true;
    fetchListenGradeInfo()
      .then((body) => {
        if (!alive) return;
        const sec = gradeSeconds(body);
        if (sec != null) {
          gradeRef.current = sec;
          debugState.gradeBase = sec;
        }
      })
      .catch((e) => log.warn(TAG, 'grade baseline failed', { error: e instanceof Error ? e.message : String(e) }));
    return () => {
      alive = false;
    };
  }, [enabled]);

  const finish = useCallback((reason: 'pause' | 'switch' | 'unmount') => {
    const s = sessionRef.current;
    sessionRef.current = null;
    if (!enabledRef.current || !s || s.elapsedMs < MIN_REPORT_MS || !isLoggedInCookie()) return;
    const dSec = gradeRef.current;
    const diffSec = Math.floor(s.elapsedMs / 1000);
    const complete = s.durationSec > 0 && s.elapsedMs >= (s.durationSec - 5) * 1000;
    const state = complete ? '完整播放' : '中途退出';
    const task = reportListenEvent({
      mixSongId: s.mixSongId,
      event: 'end',
      duration: s.elapsedMs,
      state,
      ...(dSec != null && diffSec > 0 ? { dSec, diffSec } : {}),
    }).then((res) => {
      if (res.ok && dSec != null) {
        gradeRef.current = dSec + diffSec;
        debugState.gradeBase = gradeRef.current;
      }
      debugState.ends += 1;
      debugState.lastEnd = { songId: s.songId, ms: s.elapsedMs, reason, ok: res.ok, grade: dSec != null, diffSec };
      log.info(TAG, 'listen end', { songId: s.songId, ms: s.elapsedMs, reason, ok: res.ok, grade: dSec != null });
    });
    tailRef.current = tailRef.current.then(() => task).catch(() => undefined);
  }, []);

  const start = useCallback((s: Session) => {
    if (!enabledRef.current) return;
    const now = Math.floor(Date.now() / 1000);
    // 云端听歌历史（听歌统计）与 CSCC 播放开始事件（听歌时长）互不阻塞
    void uploadListenHistory([{ mxid: s.mixSongId, ot: now, pc: 1, op: 1 }]).then((res) => {
      if (res.ok) {
        debugState.history += 1;
      } else {
        debugState.historyFail += 1;
        debugState.historyCode = res.body?.error_code ?? res.body?.errcode ?? res.error ?? null;
      }
    });
    void reportListenEvent({ mixSongId: s.mixSongId, event: 'start' }).then((res) => {
      if (res.ok) debugState.starts += 1;
    });
    log.info(TAG, 'listen start', { songId: s.songId, mxid: s.mixSongId });
  }, []);

  useEffect(() => {
    if (!enabled) {
      sessionRef.current = null;
      return;
    }
    const mixId = mixIdOf(song);
    if (isPlaying && song && mixId > 0) {
      const cur = sessionRef.current;
      if (!cur || cur.songId !== song.id) {
        if (cur) finish('switch');
        const now = Date.now();
        const next: Session = {
          songId: song.id,
          mixSongId: mixId,
          durationSec: Number(song.duration) || 0,
          lastTick: now,
          elapsedMs: 0,
        };
        sessionRef.current = next;
        start(next);
      }
    } else if (sessionRef.current) {
      finish(isPlaying ? 'switch' : 'pause');
    }
  }, [song?.id, isPlaying, enabled, finish, start]);

  // 按真实时间累计播放毫秒（后台标签页被节流时最多补 3 秒，避免休眠时间计入）
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      const s = sessionRef.current;
      if (!s) return;
      const now = Date.now();
      s.elapsedMs += Math.min(3000, Math.max(0, now - s.lastTick));
      s.lastTick = now;
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  useEffect(() => () => finish('unmount'), [finish]);
}
