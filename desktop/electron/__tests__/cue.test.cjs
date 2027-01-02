const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseCueSheet, decodeCueBuffer, unquoteCue } = require('../lib/cue.cjs');

const dirs = [];
function makeDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motif-cue-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) {
      /* ignore */
    }
  }
});

describe('cue 解析', () => {
  it('decodeCueBuffer 去掉 BOM 并识别 GBK', () => {
    const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('TITLE "x"', 'utf8')]);
    expect(decodeCueBuffer(bom)).toBe('TITLE "x"');
    // GBK 编码的「专辑」：D7 A8 BC AD
    const gbk = Buffer.from([0xd7, 0xa8, 0xbc, 0xad]);
    expect(decodeCueBuffer(gbk)).toBe('专辑');
  });

  it('unquoteCue 去除成对引号', () => {
    expect(unquoteCue('"Hello"')).toBe('Hello');
    expect(unquoteCue("'World'")).toBe('World');
    expect(unquoteCue('  plain  ')).toBe('plain');
    expect(unquoteCue('')).toBe('');
  });

  it('parseCueSheet 计算分轨起止时间并沿用专辑演出者', () => {
    const dir = makeDir();
    fs.writeFileSync(path.join(dir, 'album.flac'), Buffer.alloc(16));
    const cue = [
      'PERFORMER "Cue Artist"',
      'TITLE "Cue Album"',
      'FILE "album.flac" WAVE',
      '  TRACK 01 AUDIO',
      '    TITLE "Track One"',
      '    PERFORMER "Singer A"',
      '    INDEX 01 00:00:00',
      '  TRACK 02 AUDIO',
      '    TITLE "Track Two"',
      '    INDEX 01 01:30:50',
      '  TRACK 03 AUDIO',
      '    INDEX 01 03:00:00',
    ].join('\r\n');
    const cuePath = path.join(dir, 'album.cue');
    fs.writeFileSync(cuePath, cue);

    const tracks = parseCueSheet(cuePath);
    expect(tracks).toHaveLength(3);
    expect(tracks[0]).toMatchObject({ title: 'Track One', artist: 'Singer A', album: 'Cue Album', cueStart: 0, cueEnd: 90.5, duration: 91 });
    expect(tracks[1]).toMatchObject({ title: 'Track Two', artist: 'Cue Artist', cueStart: 90.5, cueEnd: 180, duration: 90 });
    expect(tracks[2]).toMatchObject({ title: 'Track 03', artist: 'Cue Artist', cueStart: 180, duration: 0 });
    expect(tracks[2].cueEnd).toBeUndefined();
    expect(tracks[0].id).toHaveLength(16);
    expect(tracks[0].file.toLowerCase()).toBe(path.join(dir, 'album.flac').toLowerCase());
    expect(tracks[0].coverFile).toBe('');
  });

  it('parseCueSheet 跳过不存在的音频与不支持的扩展名', () => {
    const dir = makeDir();
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    const cuePath = path.join(dir, 'broken.cue');
    fs.writeFileSync(
      cuePath,
      ['FILE "missing.flac" WAVE', '  TRACK 01 AUDIO', '    INDEX 01 00:00:00', 'FILE "notes.txt" WAVE', '  TRACK 02 AUDIO', '    INDEX 01 00:00:00'].join('\n')
    );
    expect(parseCueSheet(cuePath)).toEqual([]);
    expect(parseCueSheet(path.join(dir, 'not-exists.cue'))).toEqual([]);
  });

  it('parseCueSheet 支持自定义扩展名集合', () => {
    const dir = makeDir();
    fs.writeFileSync(path.join(dir, 'album.dsf'), Buffer.alloc(4));
    const cuePath = path.join(dir, 'x.cue');
    fs.writeFileSync(cuePath, ['FILE "album.dsf" WAVE', '  TRACK 01 AUDIO', '    INDEX 01 00:00:00'].join('\n'));
    expect(parseCueSheet(cuePath)).toEqual([]);
    expect(parseCueSheet(cuePath, new Set(['.dsf']))).toHaveLength(1);
  });
});
