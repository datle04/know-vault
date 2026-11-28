import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { segmentTextNode, type HighlightRef } from './highlight-segments';

const hl = (startPos: number, endPos: number, id = 'h'): HighlightRef => ({
  id,
  startPos,
  endPos,
  color: 'yellow',
});

const arbHighlights = fc
  .array(fc.tuple(fc.integer({ min: 0, max: 200 }), fc.integer({ min: 1, max: 40 })), {
    maxLength: 6,
  })
  .map((pairs) =>
    pairs
      .map(([s, len], i) => hl(s, s + len, `h${i}`))
      .sort((a, b) => a.startPos - b.startPos)
      // Keep them disjoint, as the server guarantees.
      .filter((h, i, all) => i === 0 || all[i - 1]!.endPos <= h.startPos),
  );

describe('segmentTextNode', () => {
  it('returns one plain segment when nothing overlaps', () => {
    expect(segmentTextNode(10, 20, [hl(30, 40)])).toEqual([
      { start: 10, end: 20, highlight: null },
    ]);
  });

  it('splits a node partly covered at its start', () => {
    const h = hl(10, 15);
    expect(segmentTextNode(10, 20, [h])).toEqual([
      { start: 10, end: 15, highlight: h },
      { start: 15, end: 20, highlight: null },
    ]);
  });

  it('clips a highlight that extends past the node', () => {
    const h = hl(5, 100);
    expect(segmentTextNode(10, 20, [h])).toEqual([{ start: 10, end: 20, highlight: h }]);
  });

  it('keeps two highlights in the same node separate', () => {
    const a = hl(11, 13, 'a');
    const b = hl(16, 18, 'b');
    expect(segmentTextNode(10, 20, [a, b])).toEqual([
      { start: 10, end: 11, highlight: null },
      { start: 11, end: 13, highlight: a },
      { start: 13, end: 16, highlight: null },
      { start: 16, end: 18, highlight: b },
      { start: 18, end: 20, highlight: null },
    ]);
  });

  it('returns nothing for an empty node', () => {
    expect(segmentTextNode(10, 10, [hl(0, 100)])).toEqual([]);
  });

  it('covers the node exactly, in order, with no empty segment', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 1, max: 120 }),
        arbHighlights,
        (nodeStart, len, highlights) => {
          const nodeEnd = nodeStart + len;
          const segments = segmentTextNode(nodeStart, nodeEnd, highlights);

          expect(segments[0]!.start).toBe(nodeStart);
          expect(segments[segments.length - 1]!.end).toBe(nodeEnd);
          for (const s of segments) expect(s.end).toBeGreaterThan(s.start);
          for (let i = 1; i < segments.length; i++) {
            expect(segments[i]!.start).toBe(segments[i - 1]!.end);
          }
        },
      ),
    );
  });
});
