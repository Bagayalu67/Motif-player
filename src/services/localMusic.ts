import { LocalMusicTrack, Song } from '../types';
import { getLocalMusicFolders } from './storage';

/** 本地音频 / 内嵌封面缓存：由主进程 localmedia 协议提供（支持 Range 与 CORS） */
export const localAudioUrl = (file: string) => `localmedia://audio/?path=${encodeURIComponent(file)}`;
export const localImageUrl = (file?: string) => (file ? `localmedia://image/?path=${encodeURIComponent(file)}` : undefined);

export function isLocalMediaUrl(url?: string) {
  return Boolean(url && url.startsWith('localmedia://'));
}

export function localTrackToSong(track: LocalMusicTrack): Song {
  const cover = localImageUrl(track.coverFile);
  return {
    id: `local-${track.id}`,
    hash: `local-${track.id}`,
    title: track.title,
    artist: track.artist,
    album: track.album,
    duration: track.duration || 0,
    coverUrl: cover,
    coverUrls: cover ? [cover] : undefined,
    localFile: track.file,
    quality: '320',
  };
}

export interface LocalMusicScanResult {
  songs: Song[];
  /** 实际参与扫描的目录（系统音乐目录、下载目录与自定义文件夹） */
  dirs: string[];
  truncated: boolean;
}

/** 让主进程扫描磁盘上的本地音乐（音乐目录 + 下载目录 + 自定义文件夹）并读取标签 / 封面 / 时长 */
export async function scanLocalMusic(downloadDir?: string): Promise<LocalMusicScanResult> {
  const api = window.electronAPI;
  if (!api?.scanLocalMusic) return { songs: [], dirs: [], truncated: false };
  const folders = getLocalMusicFolders();
  const res = await api.scanLocalMusic({ folders, downloadDir: downloadDir || undefined });
  if (!res || !res.ok) throw new Error(res?.error || '扫描本地音乐失败');
  const songs = (res.tracks || []).map(localTrackToSong);
  return { songs, dirs: res.dirs || [], truncated: Boolean(res.truncated) };
}

export async function chooseLocalMusicFolder(): Promise<string | null> {
  const api = window.electronAPI;
  if (!api?.chooseLocalMusicFolder) return null;
  const res = await api.chooseLocalMusicFolder();
  return res && res.ok && res.path ? res.path : null;
}
