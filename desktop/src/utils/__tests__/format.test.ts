import { describe, expect, it } from 'vitest';
import { coverStyle, formatCount, formatTime } from '../format';

describe('formatTime', () => {
  it('formats seconds as m:ss', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(5)).toBe('0:05');
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3599.9)).toBe('59:59');
  });

  it('falls back to 0:00 for invalid input', () => {
    expect(formatTime(NaN)).toBe('0:00');
    expect(formatTime(-3)).toBe('0:00');
    expect(formatTime(Infinity)).toBe('0:00');
  });
});

describe('formatCount', () => {
  it('uses 万 / 亿 / k units', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(-10)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1500)).toBe('1.5k');
    expect(formatCount(12000)).toBe('1.2万');
    expect(formatCount(20000)).toBe('2万');
    expect(formatCount(230000000)).toBe('2.3亿');
  });
});

describe('coverStyle', () => {
  it('embeds the three colors into the gradient', () => {
    const s = coverStyle(['#111111', '#222222', '#333333']);
    expect(s.backgroundImage).toContain('#111111');
    expect(s.backgroundImage).toContain('#222222');
    expect(s.backgroundImage).toContain('#333333');
  });
});
