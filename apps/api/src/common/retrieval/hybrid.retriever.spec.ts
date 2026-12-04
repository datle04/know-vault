import { describe, expect, it, vi } from 'vitest';
import { HybridRetriever } from './hybrid.retriever.js';
import type { RetrievalHit, Retriever } from './retriever.js';

function stub(name: string, ids: string[]): Retriever {
  return {
    name,
    retrieve: vi.fn(async () =>
      ids.map((id, i): RetrievalHit => ({ id, score: 1 - i / 100 })),
    ),
    count: vi.fn(async () => ids.length),
  };
}

function failing(name: string, message: string): Retriever {
  return {
    name,
    retrieve: vi.fn(async () => {
      throw new Error(message);
    }),
    count: vi.fn(async () => 0),
  };
}

const params = { query: 'gin index', userId: 'user-1', limit: 3 };

describe('HybridRetriever', () => {
  it('names itself after its configuration', () => {
    expect(
      new HybridRetriever(stub('a', []), stub('b', []), 10, [1, 4]).name,
    ).toBe('hybrid-k10-w1:4');
  });

  it('fuses both sides', async () => {
    const hybrid = new HybridRetriever(
      stub('fts-any', ['x', 'y']),
      stub('vector', ['y', 'z']),
      10,
    );

    const ids = (await hybrid.retrieve(params)).map((h) => h.id);
    expect(ids).toEqual(['y', 'x', 'z']);
  });

  it('weights the semantic side above the lexical one', async () => {
    const hybrid = new HybridRetriever(
      stub('fts-any', ['lexical-first']),
      stub('vector', ['semantic-first']),
      10,
      [1, 4],
    );

    const ids = (await hybrid.retrieve(params)).map((h) => h.id);
    expect(ids[0]).toBe('semantic-first');
  });

  // The semantic side embeds the query first, so a 429 there is expected.
  it('serves the lexical side alone when the semantic side fails', async () => {
    const logger = { warn: vi.fn() };
    const hybrid = new HybridRetriever(
      stub('fts-any', ['a', 'b']),
      failing('vector', '429 quota exceeded'),
      10,
      [1, 4],
      logger,
    );

    const ids = (await hybrid.retrieve(params)).map((h) => h.id);
    expect(ids).toEqual(['a', 'b']);
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.warn.mock.calls[0]?.[0]).toContain('semantic');
  });

  it('serves the semantic side alone when the lexical side fails', async () => {
    const hybrid = new HybridRetriever(
      failing('fts-any', 'syntax error in tsquery'),
      stub('vector', ['a', 'b']),
      10,
      [1, 4],
    );

    expect((await hybrid.retrieve(params)).map((h) => h.id)).toEqual([
      'a',
      'b',
    ]);
  });

  it('throws only when both sides fail', async () => {
    const hybrid = new HybridRetriever(
      failing('fts-any', 'lexical down'),
      failing('vector', 'semantic down'),
      10,
      [1, 4],
    );

    await expect(hybrid.retrieve(params)).rejects.toThrow(
      'Both retrievers failed',
    );
  });

  it('applies offset after fusing, not before', async () => {
    const hybrid = new HybridRetriever(
      stub('fts-any', ['a', 'b', 'c', 'd']),
      stub('vector', ['a', 'b', 'c', 'd']),
      10,
    );

    const ids = (await hybrid.retrieve({ ...params, limit: 2, offset: 2 })).map(
      (h) => h.id,
    );
    expect(ids).toEqual(['c', 'd']);
  });
});
