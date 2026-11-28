import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { HighlightRange } from './highlight-range.vo.js';

const arbRange = fc
  .tuple(
    fc.integer({ min: 0, max: 50_000 }),
    fc.integer({ min: 1, max: 5_000 }),
  )
  .map(([start, len]) => HighlightRange.create(start, start + len));

/** Pair with b.start >= a.end. gap 0 makes them adjacent, the overlap edge case. */
const arbDisjointPair = fc
  .tuple(
    fc.integer({ min: 0, max: 10_000 }),
    fc.integer({ min: 1, max: 500 }),
    fc.integer({ min: 0, max: 500 }),
    fc.integer({ min: 1, max: 500 }),
  )
  .map(([start, lenA, gap, lenB]) => {
    const a = HighlightRange.create(start, start + lenA);
    const bStart = a.endPos + gap;
    return [a, HighlightRange.create(bStart, bStart + lenB)] as const;
  });

describe('HighlightRange', () => {
  describe('create', () => {
    it('accepts a valid range', () => {
      const range = HighlightRange.create(10, 25);
      expect(range.startPos).toBe(10);
      expect(range.endPos).toBe(25);
    });

    it('rejects a negative start', () => {
      expect(() => HighlightRange.create(-1, 5)).toThrow('negative');
    });

    it('rejects an empty range', () => {
      expect(() => HighlightRange.create(5, 5)).toThrow('greater than');
    });

    it('rejects a reversed range', () => {
      expect(() => HighlightRange.create(9, 4)).toThrow('greater than');
    });

    it('rejects non-integer offsets', () => {
      expect(() => HighlightRange.create(0, 2.5)).toThrow('integers');
      expect(() => HighlightRange.create(Number.NaN, 5)).toThrow('integers');
    });

    it('rejects a range longer than the limit', () => {
      expect(() => HighlightRange.create(0, 10_001)).toThrow(
        '10000 characters',
      );
    });
  });

  describe('overlaps', () => {
    it('is false for adjacent ranges', () => {
      const a = HighlightRange.create(0, 5);
      const b = HighlightRange.create(5, 10);
      expect(a.overlaps(b)).toBe(false);
      expect(b.overlaps(a)).toBe(false);
    });

    it('is true when they share one character', () => {
      const a = HighlightRange.create(0, 6);
      const b = HighlightRange.create(5, 10);
      expect(a.overlaps(b)).toBe(true);
    });

    it('is symmetric', () => {
      fc.assert(
        fc.property(arbRange, arbRange, (a, b) => {
          expect(a.overlaps(b)).toBe(b.overlaps(a));
        }),
      );
    });

    it('always holds for a range against itself', () => {
      fc.assert(
        fc.property(arbRange, (a) => {
          expect(a.overlaps(a)).toBe(true);
        }),
      );
    });

    it('never holds for ranges separated or merely adjacent', () => {
      fc.assert(
        fc.property(arbDisjointPair, ([a, b]) => {
          expect(a.overlaps(b)).toBe(false);
        }),
      );
    });

    it('holds whenever one range contains another', () => {
      fc.assert(
        fc.property(arbRange, arbRange, (a, b) => {
          if (a.contains(b)) expect(a.overlaps(b)).toBe(true);
        }),
      );
    });
  });

  it('length is end minus start', () => {
    fc.assert(
      fc.property(arbRange, (a) => {
        expect(a.length).toBe(a.endPos - a.startPos);
      }),
    );
  });

  it('slice returns exactly length characters of content', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200 }),
        fc.integer({ min: 1, max: 200 }),
        (start, len) => {
          const content = 'x'.repeat(start + len);
          const range = HighlightRange.create(start, start + len);
          expect(range.slice(content)).toHaveLength(len);
        },
      ),
    );
  });
});
