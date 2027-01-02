import { describe, expect, it } from 'vitest';
import type { LyricLine } from '../../types';
import { charLit, charStyle, computeCharTimings, sweepPosition } from '../lyricKaraoke';

describe('computeCharTimings', () => {
  it('spreads word-level timings evenly across characters', () => {
    const line: LyricLine = {
      time: 1,
      text: '你好吗',
      words: [
        { text: '你', start: 1, end: 1.5 },
        { text: '好吗', start: 1.5, end: 2.5 },
      ],
    };
    const spans = computeCharTimings(line, undefined);
    expect(spans).toHaveLength(3);
    expect(spans[0]).toMatchObject({ ch: '你', start: 1, end: 1.5 });
    expect(spans[1].ch).toBe('好');
    expect(spans[1].start).toBeCloseTo(1.5, 5);
    expect(spans[1].end).toBeCloseTo(2.0, 5);
    expect(spans[2].ch).toBe('吗');
    expect(spans[2].end).toBeCloseTo(2.5, 5);
  });

  it('falls back to an even sweep when there are no word timings', () => {
    const line: LyricLine = { time: 10, text: 'abcd' };
    const spans = computeCharTimings(line, { time: 14, text: 'next' });
    expect(spans).toHaveLength(4);
    expect(spans[0].start).toBeCloseTo(10, 5);
    // 兜底时长 = min(到下句的间隔, max(0.9, 字数 * 0.26))，每个字均分
    expect(spans[3].end).toBeCloseTo(11.04, 5);
    expect(spans[0].end).toBeCloseTo(spans[1].start, 5);
    expect(spans[1].start).toBeCloseTo(10.26, 5);
  });

  it('uses the explicit duration when provided', () => {
    const line: LyricLine = { time: 0, text: 'abcd', duration: 2 };
    const spans = computeCharTimings(line, { time: 10, text: 'next' });
    expect(spans[3].end).toBeCloseTo(2, 5);
    expect(spans[1].start).toBeCloseTo(0.5, 5);
  });

  it('returns an empty list for empty text', () => {
    expect(computeCharTimings({ time: 0, text: '' }, undefined)).toEqual([]);
  });
});

describe('sweepPosition', () => {
  const spans = [
    { ch: 'a', start: 0, end: 1 },
    { ch: 'b', start: 1, end: 2 },
  ];

  it('clamps before the first and after the last span', () => {
    expect(sweepPosition(spans, -1)).toBe(0);
    expect(sweepPosition(spans, 99)).toBe(2);
    expect(sweepPosition([], 1)).toBe(0);
  });

  it('interpolates inside a span', () => {
    expect(sweepPosition(spans, 0.5)).toBeCloseTo(0.5, 5);
    expect(sweepPosition(spans, 1.25)).toBeCloseTo(1.25, 5);
  });
});

describe('charLit / charStyle', () => {
  it('charLit is 0 before the edge and 1 well after it', () => {
    expect(charLit(0, 0)).toBe(0);
    expect(charLit(0, 5)).toBe(1);
    expect(charLit(0, 1)).toBeGreaterThan(0);
    expect(charLit(0, 1)).toBeLessThan(1);
  });

  it('charStyle returns color only when unlit, and a glow when lit', () => {
    const dim = charStyle(0, 0);
    expect(dim.color).toContain('var(--ly-fg-rgb)');
    expect(dim.textShadow).toBe('none');
    const lit = charStyle(1, 0.5);
    expect(lit.textShadow).toContain('var(--ly-glow-rgb)');
  });
});
