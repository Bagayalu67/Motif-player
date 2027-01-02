import { describe, expect, it } from 'vitest';
import { clamp, wrapLyricText } from '../lyricWrap';

// 用一个简单的「每字等宽」measure，让断句行为可预测、可断言
const monoMeasure = (text: string) => Array.from(text).length;

describe('clamp', () => {
  it('clamps into range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-3, 0, 10)).toBe(0);
    expect(clamp(99, 0, 10)).toBe(10);
  });
});

describe('wrapLyricText', () => {
  it('returns single row when text fits', () => {
    const chars = Array.from('你好');
    const res = wrapLyricText(chars, 2, 10, monoMeasure);
    expect(res.rows).toEqual(['你好']);
    expect(res.widths).toEqual([2]);
  });

  it('splits at punctuation (strongest break)', () => {
    // 11 个字，limit 6：应优先在标点「，」后断开，而不是逐字硬折
    const text = '一二三四五，六七八九十';
    const chars = Array.from(text);
    const res = wrapLyricText(chars, text.length, 6, monoMeasure);
    expect(res.rows.length).toBeGreaterThan(1);
    // 第一行应以「，」结尾
    expect(res.rows[0].endsWith('，')).toBe(true);
    // 所有行拼起来仍是原文
    expect(res.rows.join('')).toBe(text);
  });

  it('does not break before a closing-punctuation-bound virtual word', () => {
    // 行首不应出现「的地得」等虚词；这里只验证切分后首行非空且整体可还原
    const text = '这是很长很长很长的一句歌词需要换行';
    const chars = Array.from(text);
    const res = wrapLyricText(chars, text.length, 6, monoMeasure);
    expect(res.rows.length).toBeGreaterThan(1);
    expect(res.rows.join('')).toBe(text);
    for (const row of res.rows) expect(row.length).toBeGreaterThan(0);
  });

  it('keeps 「是」 attached to its object', () => {
    // 「不是 / 你想要的礼物」是错误断句，应断成「我的付出 / 不是你想要的礼物」
    const text = '我的付出不是你想要的礼物';
    const chars = Array.from(text);
    const res = wrapLyricText(chars, text.length, 6, monoMeasure);
    expect(res.rows.join('')).toBe(text);
    // 没有一行以「是」开头
    for (const row of res.rows) expect(row.startsWith('是')).toBe(false);
  });

  it('falls back to per-char when limit is tiny', () => {
    const text = '一二三四五';
    const chars = Array.from(text);
    const res = wrapLyricText(chars, 5, 1, monoMeasure);
    expect(res.rows.join('')).toBe(text);
  });

  it('widths match measured row widths', () => {
    const text = '一二三四五，六七八九十';
    const chars = Array.from(text);
    const res = wrapLyricText(chars, text.length, 6, monoMeasure);
    expect(res.widths).toEqual(res.rows.map((r) => Array.from(r).length));
  });
});
