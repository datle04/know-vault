import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { RRF_K, reciprocalRankFusion } from './rrf.js';

const ids = fc.uniqueArray(fc.string({ minLength: 1, maxLength: 4 }), {
  minLength: 1,
  maxLength: 12,
});

describe('reciprocalRankFusion', () => {
  it('rejects a duplicate id inside one list', () => {
    expect(() => reciprocalRankFusion([['a', 'a']])).toThrow(/Duplicate/);
  });

  it('rejects a non-positive k', () => {
    expect(() => reciprocalRankFusion([['a']], 0)).toThrow(/positive/);
  });

  it('ranks an id that is first everywhere above everything else', () => {
    const fused = reciprocalRankFusion([
      ['a', 'b', 'c'],
      ['a', 'c', 'b'],
    ]);
    expect(fused[0]?.id).toBe('a');
  });

  it('surfaces an id only one ranker found', () => {
    const fused = reciprocalRankFusion([['x'], ['a', 'b']]);
    expect(fused.map((h) => h.id)).toContain('x');
  });

  it('always returns descending scores', () => {
    fc.assert(
      fc.property(fc.array(ids, { maxLength: 4 }), (lists) => {
        const fused = reciprocalRankFusion(lists);
        for (let i = 1; i < fused.length; i++) {
          expect(fused[i - 1]!.score).toBeGreaterThanOrEqual(fused[i]!.score);
        }
      }),
    );
  });

  it('is independent of the order the lists arrive in', () => {
    fc.assert(
      fc.property(ids, ids, (a, b) => {
        const forward = reciprocalRankFusion([a, b]);
        const reverse = reciprocalRankFusion([b, a]);
        expect(reverse).toEqual(forward);
      }),
    );
  });

  it('never scores an id above the maximum one list can give it', () => {
    fc.assert(
      fc.property(fc.array(ids, { minLength: 1, maxLength: 4 }), (lists) => {
        const max = lists.length / (RRF_K + 1);
        for (const hit of reciprocalRankFusion(lists)) {
          expect(hit.score).toBeGreaterThan(0);
          expect(hit.score).toBeLessThanOrEqual(max);
        }
      }),
    );
  });

  it("never lowers an id's score when its rank improves", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string({ minLength: 1, maxLength: 4 }), {
          minLength: 2,
          maxLength: 8,
        }),
        (list) => {
          const target = list[list.length - 1]!;
          const scoreOf = (l: string[]) =>
            reciprocalRankFusion([l]).find((h) => h.id === target)!.score;
          const promoted = [target, ...list.filter((id) => id !== target)];
          expect(scoreOf(promoted)).toBeGreaterThanOrEqual(scoreOf(list));
        },
      ),
    );
  });
  it('rejects a weight list of the wrong length', () => {
    expect(() => reciprocalRankFusion([['a'], ['b']], RRF_K, [1])).toThrow(
      /1 weights for 2 lists/,
    );
  });

  it('rejects a non-positive weight', () => {
    expect(() => reciprocalRankFusion([['a']], RRF_K, [0])).toThrow(
      /must be positive/,
    );
  });

  it('a heavier list decides the order when the ranks conflict', () => {
    const lexical = ['a', 'b'];
    const semantic = ['b', 'a'];
    expect(
      reciprocalRankFusion([lexical, semantic], RRF_K, [1, 3])[0]?.id,
    ).toBe('b');
  });
});
