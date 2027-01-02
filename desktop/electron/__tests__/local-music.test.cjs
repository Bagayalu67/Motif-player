const fs = require('fs');
const os = require('os');
const path = require('path');
const { createLocalMusic } = require('../local-music.cjs');

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch (e) {
      /* ignore */
    }
  }
});

/** 写一个 1 秒的 16-bit 单声道静音 WAV */
function writeWav(file, seconds = 1) {
  const sr = 44100;
  const dataLen = sr * seconds * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataLen, 40);
  fs.writeFileSync(file, buf);
}

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motif-localmusic-'));
  roots.push(root);
  const userData = path.join(root, 'user');
  const libDir = path.join(root, 'lib');
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(libDir, { recursive: true });
  const handlers = new Map();
  const deps = {
    app: { getPath: () => userData },
    ipcMain: {
      handle: (channel, fn) => handlers.set(channel, fn),
      on: () => undefined,
    },
    dialog: {},
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    getMainWindow: () => null,
    resolveDownloadDir: () => libDir,
  };
  return { root, userData, libDir, handlers, deps };
}

describe('本地音乐扫描', () => {
  it('注册 localmusic:scan 与 localmusic:choose-folder 通道', () => {
    const { deps, handlers } = setup();
    const local = createLocalMusic(deps);
    expect(handlers.has('localmusic:scan')).toBe(true);
    expect(handlers.has('localmusic:choose-folder')).toBe(true);
    local.stopLocalMusicWatchers();
  });

  it('扫描 WAV 与 CUE 分轨，结果按歌手/专辑/标题排序并写入缓存', async () => {
    const { root, userData, libDir, handlers, deps } = setup();
    writeWav(path.join(libDir, 'Singer - Song.wav'));
    fs.writeFileSync(path.join(libDir, 'album.flac'), Buffer.alloc(32));
    fs.writeFileSync(
      path.join(libDir, 'album.cue'),
      ['PERFORMER "Cue Artist"', 'TITLE "Cue Album"', 'FILE "album.flac" WAVE', '  TRACK 01 AUDIO', '    TITLE "Cue One"', '    INDEX 01 00:00:00', '  TRACK 02 AUDIO', '    TITLE "Cue Two"', '    INDEX 01 00:30:00'].join('\r\n')
    );

    const local = createLocalMusic(deps);
    try {
      const res = await handlers.get('localmusic:scan')(null, { folders: [libDir], downloadDir: libDir });
      expect(res.ok).toBe(true);
      expect(res.total).toBe(4); // 2 首 CUE 分轨 + 分轨镜像文件本身 + WAV
      expect(res.truncated).toBe(false);

      const cueOne = res.tracks.find((t) => t.title === 'Cue One');
      expect(cueOne).toMatchObject({ artist: 'Cue Artist', album: 'Cue Album', cueStart: 0, cueEnd: 30, duration: 30 });
      const cueTwo = res.tracks.find((t) => t.title === 'Cue Two');
      expect(cueTwo).toMatchObject({ cueStart: 30, duration: 0 });
      expect(cueTwo.cueEnd).toBeUndefined();

      const wav = res.tracks.find((t) => t.title === 'Song');
      expect(wav).toMatchObject({ artist: 'Singer', duration: 1, size: fs.statSync(path.join(libDir, 'Singer - Song.wav')).size });
      expect(wav.id).toHaveLength(16);

      // 缓存经防抖后落盘（原子写）
      await new Promise((r) => setTimeout(r, 1400));
      const cacheFile = path.join(userData, 'local-music', 'cache.json');
      expect(fs.existsSync(cacheFile)).toBe(true);
      const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      const wavKey = Object.keys(cache).find((k) => k.endsWith('Singer - Song.wav'));
      expect(wavKey).toBeTruthy();
      expect(cache[wavKey].v).toBe(3);
      expect(cache[wavKey].meta.title).toBe('Song');

      // 再次扫描：命中缓存，结果保持一致
      const again = await local.scanLocalMusic({ folders: [libDir], downloadDir: libDir });
      expect(again.total).toBe(res.total);
      expect(again.tracks.map((t) => t.id).sort()).toEqual(res.tracks.map((t) => t.id).sort());
    } finally {
      local.stopLocalMusicWatchers();
    }
  });

  it('已删除的文件不会残留在缓存中', async () => {
    const { userData, libDir, deps } = setup();
    const removedFile = path.join(libDir, 'Old Artist - Gone.wav');
    writeWav(removedFile);
    const local = createLocalMusic(deps);
    try {
      const first = await local.scanLocalMusic({ folders: [libDir], downloadDir: libDir });
      expect(first.tracks.some((t) => t.title === 'Gone')).toBe(true);
      fs.rmSync(removedFile);
      const second = await local.scanLocalMusic({ folders: [libDir], downloadDir: libDir });
      expect(second.tracks.some((t) => t.title === 'Gone')).toBe(false);
      await new Promise((r) => setTimeout(r, 1400));
      const cache = JSON.parse(fs.readFileSync(path.join(userData, 'local-music', 'cache.json'), 'utf8'));
      expect(Object.keys(cache).some((k) => k.endsWith('Old Artist - Gone.wav'))).toBe(false);
    } finally {
      local.stopLocalMusicWatchers();
    }
  });

  it('parseLocalMusicFileName 从文件名拆分歌手与标题', () => {
    const { deps } = setup();
    const local = createLocalMusic(deps);
    expect(local.parseLocalMusicFileName('C:/music/周杰伦 - 晴天.mp3')).toEqual({ artist: '周杰伦', title: '晴天' });
    expect(local.parseLocalMusicFileName('C:/music/晴天.flac')).toEqual({ artist: '', title: '晴天' });
    expect(local.parseLocalMusicFileName('C:/music/  A  –  B  .wav')).toEqual({ artist: 'A', title: 'B' });
  });
});
