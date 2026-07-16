import { describe, it, expect } from 'vitest';
import { coOccurrenceStrength } from './co-occurrence.js';

describe('coOccurrenceStrength', () => {
  it('saturates toward 1 without reaching it', () => {
    expect(coOccurrenceStrength(1)).toBeCloseTo(0.5);
    expect(coOccurrenceStrength(2)).toBeCloseTo(0.667, 2);
    expect(coOccurrenceStrength(9)).toBeCloseTo(0.9);
    expect(coOccurrenceStrength(1_000_000)).toBeLessThan(1);
  });

  it('is monotonically increasing', () => {
    expect(coOccurrenceStrength(3)).toBeGreaterThan(coOccurrenceStrength(2));
  });

  it('returns 0 for no shared articles', () => {
    expect(coOccurrenceStrength(0)).toBe(0);
    expect(coOccurrenceStrength(-1)).toBe(0);
  });
});
