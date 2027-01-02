import { beforeEach, describe, expect, it, vi } from 'vitest';

class MemoryStorage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return Array.from(this.map.keys())[i] ?? null;
  }
  getItem(k: string) {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', new MemoryStorage());
});

describe('数据备份导出 / 导入', () => {
  it('exports persisted keys and skips session cookies', async () => {
    const store = await import('../storage');
    localStorage.setItem('sonify.v2.favorites', JSON.stringify([{ id: '1', title: 'A' }]));
    localStorage.setItem('sonify.v2.cookie', JSON.stringify({ token: 'secret' }));
    localStorage.setItem('other.app', '1');

    const backup = store.exportAllData();
    expect(backup.app).toBe('Motify');
    expect(backup.version).toBe(1);
    expect(backup.data.favorites).toEqual([{ id: '1', title: 'A' }]);
    expect(backup.data.cookie).toBeUndefined();
    expect(backup.data).not.toHaveProperty('other');
  });

  it('round-trips a backup into an empty store', async () => {
    const store = await import('../storage');
    localStorage.setItem('sonify.v2.favorites', JSON.stringify([{ id: '1' }]));
    const backup = JSON.parse(JSON.stringify(store.exportAllData()));

    localStorage.clear();
    const res = store.importAllData(backup);
    expect(res.ok).toBe(true);
    expect(res.imported).toBe(1);
    expect(JSON.parse(localStorage.getItem('sonify.v2.favorites') || '[]')).toEqual([{ id: '1' }]);
  });

  it('rejects malformed or too-new backups', async () => {
    const store = await import('../storage');
    expect(store.importAllData(null).ok).toBe(false);
    expect(store.importAllData({ app: 'Other', version: 1, data: {} }).ok).toBe(false);
    expect(store.importAllData({ app: 'Motify', version: 2, data: {} }).ok).toBe(false);
  });

  it('never imports the cookie key', async () => {
    const store = await import('../storage');
    const res = store.importAllData({
      app: 'Motify',
      version: 1,
      data: { cookie: { token: 'x' }, favorites: [] },
    });
    expect(res.ok).toBe(true);
    expect(localStorage.getItem('sonify.v2.cookie')).toBeNull();
  });
});

describe('自定义均衡器预设', () => {
  it('clamps gains and label length', async () => {
    const store = await import('../storage');
    store.setCustomEqPresets([
      { id: 'u1', label: 'This label is way too long to keep', gains: [99, -99, 0, 3, 4] },
    ]);
    const list = store.getCustomEqPresets();
    expect(list).toHaveLength(1);
    expect(list[0].label.length).toBeLessThanOrEqual(16);
    expect(list[0].gains).toEqual([12, -12, 0, 3, 4]);
  });

  it('drops invalid entries and caps the list at 20', async () => {
    const store = await import('../storage');
    store.setCustomEqPresets([{ id: 'bad', label: 'x', gains: [1, 2] } as never]);
    expect(store.getCustomEqPresets()).toEqual([]);

    const many = Array.from({ length: 30 }, (_, i) => ({
      id: `p${i}`,
      label: `P${i}`,
      gains: [0, 0, 0, 0, 0],
    }));
    store.setCustomEqPresets(many);
    expect(store.getCustomEqPresets()).toHaveLength(20);
  });
});

describe('响度均衡测量缓存', () => {
  it('stores and clamps gain values', async () => {
    const store = await import('../storage');
    expect(store.getTrackGain('a')).toBeNull();
    store.setTrackGain('a', -6.5);
    expect(store.getTrackGain('a')).toBe(-6.5);
    store.setTrackGain('b', -100);
    expect(store.getTrackGain('b')).toBe(-24);
  });
});
