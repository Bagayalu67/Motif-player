import { describe, expect, it } from 'vitest';
import { moveByGap } from '../reorder';

describe('moveByGap', () => {
  it('moves an item down to a later gap', () => {
    // 把第 0 项「A」移到 gap=2 的间隙（下标 2 之前，即 B 和 C 之间）
    expect(moveByGap(['A', 'B', 'C', 'D'], 0, 2)).toEqual(['B', 'A', 'C', 'D']);
  });

  it('moves an item up to an earlier gap', () => {
    // 把第 3 项「D」移到 gap=1 的间隙（下标 1 之前，即 A 和 B 之间）
    expect(moveByGap(['A', 'B', 'C', 'D'], 3, 1)).toEqual(['A', 'D', 'B', 'C']);
  });

  it('does not mutate the original array', () => {
    const list = ['A', 'B', 'C'];
    moveByGap(list, 0, 2);
    expect(list).toEqual(['A', 'B', 'C']);
  });

  it('returns the same list when target equals source', () => {
    expect(moveByGap(['A', 'B', 'C'], 1, 1)).toEqual(['A', 'B', 'C']);
  });

  it('handles out-of-range indices safely', () => {
    expect(moveByGap(['A', 'B'], -1, 1)).toEqual(['A', 'B']);
    expect(moveByGap(['A', 'B'], 5, 1)).toEqual(['A', 'B']);
  });

  it('clamps gap to valid range', () => {
    // gap 超出末尾 → 落到最后
    expect(moveByGap(['A', 'B', 'C'], 0, 99)).toEqual(['B', 'C', 'A']);
  });
});
