import { describe, expect, it } from 'vitest';
import type { LyricLine } from '../../types';
import { convertLyricLines, isHanziLoaded, toHanziScript } from '../hanzi';

describe('hanzi conversion', () => {
  it('keeps text unchanged for simplified Chinese', () => {
    const lines: LyricLine[] = [{ time: 0, text: '我们在这里' }];
    expect(convertLyricLines(lines, 'sc')).toBe(lines);
    expect(toHanziScript('我们在这里', 'sc')).toBe('我们在这里');
    expect(isHanziLoaded('sc')).toBe(true);
  });

  it('returns the original lines before the dictionary is loaded', () => {
    const lines: LyricLine[] = [{ time: 0, text: '我们在这里' }];
    // 字典未加载时不应抛错，也不应改动内容
    expect(isHanziLoaded('tw')).toBe(false);
    expect(convertLyricLines(lines, 'tw')).toBe(lines);
    expect(convertLyricLines([], 'tw')).toEqual([]);
  });

  it('returns text unchanged for empty input', () => {
    expect(toHanziScript('', 'tw')).toBe('');
  });
});
