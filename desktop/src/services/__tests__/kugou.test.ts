import { describe, expect, it } from 'vitest';
import { fixImageUrl, normalizeSong } from '../kugou';

describe('fixImageUrl', () => {
  it('fills the size placeholder and upgrades to https', () => {
    expect(fixImageUrl('http://imge.kugou.com/{size}/abc.jpg')).toBe('https://imge.kugou.com/400/abc.jpg');
    expect(fixImageUrl('//imge.kugou.com/abc.jpg', 240)).toBe('https://imge.kugou.com/abc.jpg');
  });

  it('returns undefined for empty input', () => {
    expect(fixImageUrl('')).toBeUndefined();
    expect(fixImageUrl(undefined)).toBeUndefined();
    expect(fixImageUrl('   ')).toBeUndefined();
  });
});

describe('normalizeSong', () => {
  it('returns null when no hash is available', () => {
    expect(normalizeSong(null)).toBeNull();
    expect(normalizeSong({ songname: 'x' })).toBeNull();
    expect(normalizeSong({ hash: '   ' })).toBeNull();
  });

  it('reads the hash from audio_info for rank style payloads', () => {
    const song = normalizeSong({
      audio_info: { hash_128: 'HASH128', hash_320: 'HASH320' },
      songname: '晴天',
      author_name: '周杰伦',
    });
    expect(song).not.toBeNull();
    expect(song!.hash).toBe('HASH128');
    expect(song!.hash320).toBe('HASH320');
    expect(song!.title).toBe('晴天');
  });

  it('falls back to 未知歌手 and picks quality hashes from relate_goods', () => {
    const song = normalizeSong({
      hash: 'H1',
      songname: 'Test',
      relate_goods: [
        { hash: 'H320', level: 4, bitrate: 320000 },
        { hash: 'HFLAC', level: 5, bitrate: 900000 },
      ],
    });
    expect(song).not.toBeNull();
    expect(song!.artist).toBe('未知歌手');
    expect(song!.hash320).toBe('H320');
    expect(song!.hashFlac).toBe('HFLAC');
  });

  it('maps cloud disc data using the disk path as id', () => {
    const song = normalizeSong({
      hash: 'CLOUDHASH',
      name: '云盘歌曲',
      filename: '云盘歌曲.mp3',
      singername: '歌手',
      audio_info: { hash_128: 'CLOUDHASH' },
      cloud_file_id: 'CF1',
    });
    expect(song).not.toBeNull();
    expect(song!.title).toBe('云盘歌曲');
    expect(song!.artist).toBe('歌手');
  });
});
