import { NewArtistAlbum } from '../types';
import { fetchArtistAlbums, FollowedArtist } from './kugou';
import { log } from './logger';
import {
  getArtistAlbumSeen,
  getNewArtistAlbums,
  setArtistAlbumSeen,
  setNewArtistAlbums,
} from './storage';

/** 每个艺人最多保留的已见专辑 id 数（前几页的最近专辑即可） */
const SEEN_IDS_LIMIT = 60;
/** 同一艺人两次检查的最小间隔（6 小时） */
const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
/** 单次最多检查的艺人数（按关注列表顺序） */
const MAX_ARTISTS = 80;
/** 并发请求数 */
const CONCURRENCY = 4;

export interface DetectNewAlbumsResult {
  pending: NewArtistAlbum[];
  /** 本次实际请求并比对的艺人数 */
  checked: number;
  /** 是否首次建立基线（没有发现新专辑） */
  baselineOnly: boolean;
}

/**
 * 关注艺人的新专辑检测：
 * - 第一次见到某个艺人时只记录其当前最近专辑作为基线，不算「新专辑」（避免初次登录把历史专辑全标成新）；
 * - 之后再次检查时，比基线多出来的专辑记为「新专辑」并进入待查看列表；
 * - 结果持久化在 localStorage（sonify.v2.artistAlbumSeen / newArtistAlbums）。
 */
export async function detectNewArtistAlbums(
  artists: FollowedArtist[],
  opts?: { force?: boolean }
): Promise<DetectNewAlbumsResult> {
  const seen = getArtistAlbumSeen();
  const pending = getNewArtistAlbums();
  const now = Date.now();
  const targets = artists
    .filter((a) => a && a.singerId !== undefined && a.singerId !== null && String(a.singerId) !== '')
    .slice(0, MAX_ARTISTS)
    .filter((a) => {
      if (opts?.force) return true;
      const rec = seen[String(a.singerId)];
      return !rec || now - (rec.checkedAt || 0) > CHECK_INTERVAL;
    });

  if (targets.length === 0) return { pending, checked: 0, baselineOnly: false };

  let cursor = 0;
  let checked = 0;
  let foundAnyBaseline = false;
  let foundNew = false;
  const pendingByAlbum = new Map<string, NewArtistAlbum>();
  for (const it of pending) pendingByAlbum.set(it.albumId, it);

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, targets.length) }, async () => {
      while (cursor < targets.length) {
        const a = targets[cursor++];
        const artistId = String(a.singerId);
        try {
          const { albums } = await fetchArtistAlbums(artistId, 1, 12);
          checked += 1;
          const curIds = albums.map((al) => al.id).filter(Boolean);
          const rec = seen[artistId];
          if (!rec) {
            seen[artistId] = { ids: curIds.slice(0, SEEN_IDS_LIMIT), checkedAt: Date.now() };
            foundAnyBaseline = true;
            continue;
          }
          const known = new Set(rec.ids);
          for (const al of albums) {
            if (!al.id || known.has(al.id)) continue;
            if (pendingByAlbum.has(al.id)) continue;
            const item: NewArtistAlbum = {
              artistId,
              artistName: a.name,
              artistAvatar: a.avatar,
              albumId: al.id,
              albumName: al.name,
              coverUrl: al.coverUrl,
              publishDate: al.publishDate,
              songCount: al.songCount,
              detectedAt: Date.now(),
            };
            pendingByAlbum.set(al.id, item);
            foundNew = true;
          }
          const merged = [...curIds, ...rec.ids.filter((id) => !curIds.includes(id))].slice(0, SEEN_IDS_LIMIT);
          seen[artistId] = { ids: merged, checkedAt: Date.now() };
        } catch (e) {
          // 单个艺人失败不影响其他艺人，也不更新它的检查时间（下次还会重试）
          log.warn('newalbums', 'check artist albums failed', {
            artistId,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }
    })
  );

  if (checked > 0) setArtistAlbumSeen(seen);
  let nextPending = pending;
  if (foundNew) {
    nextPending = Array.from(pendingByAlbum.values())
      .sort((x, y) => (y.detectedAt || 0) - (x.detectedAt || 0))
      .slice(0, 60);
    setNewArtistAlbums(nextPending);
  }
  return {
    pending: foundNew ? nextPending : pending,
    checked,
    baselineOnly: foundAnyBaseline && !foundNew,
  };
}
