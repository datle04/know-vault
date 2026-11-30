import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { mean, ndcgAt, recallAt, reciprocalRank } from './metrics.js';

describe('recallAt', () => {
  it('counts the relevant documents inside the cutoff', () => {
    const result = { ranked: ['a', 'b', 'c', 'd'], relevant: ['b', 'd'] };

    expect(recallAt(2, result)).toBe(0.5);
    expect(recallAt(4, result)).toBe(1);
  });

  it('rejects a query with nothing judged relevant', () => {
    expect(() => recallAt(3, { ranked: ['a'], relevant: [] })).toThrow();
  });

  it('rejects a retriever that repeats a document', () => {
    expect(() =>
      recallAt(3, { ranked: ['a', 'a'], relevant: ['a'] }),
    ).toThrow();
  });
});

describe('reciprocalRank', () => {
  it('is 1 when the first result is relevant', () => {
    expect(reciprocalRank({ ranked: ['a', 'b'], relevant: ['a'] })).toBe(1);
  });

  it('is 1/3 when the third result is the first relevant one', () => {
    expect(
      reciprocalRank({ ranked: ['a', 'b', 'c'], relevant: ['c'] }),
    ).toBeCloseTo(1 / 3);
  });

  it('is 0 when nothing relevant was retrieved', () => {
    expect(reciprocalRank({ ranked: ['a', 'b'], relevant: ['z'] })).toBe(0);
  });
});

describe('ndcgAt', () => {
  // One relevant document at rank 2: DCG = 1/log2(3), IDCG = 1/log2(2) = 1.
  it('discounts by position', () => {
    const result = { ranked: ['a', 'b', 'c'], relevant: ['b'] };

    expect(ndcgAt(3, result)).toBeCloseTo(1 / Math.log2(3), 10);
  });

  it('is 1 for a perfect ranking', () => {
    const result = { ranked: ['a', 'b', 'c'], relevant: ['a', 'b'] };

    expect(ndcgAt(3, result)).toBe(1);
  });

  // IDCG is capped at k, so a query with more relevant docs than the cutoff
  // can still score 1 — otherwise the metric would not compare across queries.
  it('normalises against what fits in the cutoff', () => {
    const result = {
      ranked: ['a', 'b', 'c'],
      relevant: ['a', 'b', 'c', 'd', 'e'],
    };

    expect(ndcgAt(2, result)).toBe(1);
  });
});

/** Ranked list of distinct ids, with a non-empty subset marked relevant. */
const arbResult = fc
  .uniqueArray(fc.string({ minLength: 1, maxLength: 4 }), {
    minLength: 1,
    maxLength: 20,
  })
  .chain((ranked) =>
    fc.record({
      ranked: fc.constant(ranked),
      relevant: fc
        .subarray(ranked, { minLength: 1 })
        // Some relevant documents may be missing from the ranking entirely.
        .map((sub) => [...sub, 'unretrieved']),
    }),
  );

describe('properties', () => {
  it('keeps every metric within [0, 1]', () => {
    fc.assert(
      fc.property(arbResult, fc.integer({ min: 1, max: 30 }), (result, k) => {
        for (const value of [
          recallAt(k, result),
          ndcgAt(k, result),
          reciprocalRank(result),
        ]) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
      }),
    );
  });

  it('never lets recall fall as the cutoff grows', () => {
    fc.assert(
      fc.property(arbResult, fc.integer({ min: 1, max: 29 }), (result, k) => {
        expect(recallAt(k + 1, result)).toBeGreaterThanOrEqual(
          recallAt(k, result),
        );
      }),
    );
  });

  // The generator always leaves one relevant document unretrieved, so a perfect
  // recall would mean the metric counted something that was never returned.
  it('never reports perfect recall when a relevant document is missing', () => {
    fc.assert(
      fc.property(arbResult, (result) => {
        expect(recallAt(result.ranked.length, result)).toBeLessThan(1);
      }),
    );
  });
});

describe('mean', () => {
  it('refuses an empty query set', () => {
    expect(() => mean([])).toThrow();
  });
});
