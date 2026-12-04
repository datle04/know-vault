import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CachingEmbeddingProvider } from './caching-embedding.provider.js';
import type {
  CachedEmbedding,
  EmbeddingCacheStore,
} from './embedding-cache.store.js';
import type { AIProvider, EmbeddingResult } from './ai-provider.interface.js';

const DIMENSIONS = 4;
const VECTOR = [0.1, 0.2, 0.3, 0.4];

function innerProvider(vector = VECTOR) {
  const generateEmbedding = vi.fn(
    async (): Promise<EmbeddingResult> => ({
      embedding: vector,
      inputTokens: 7,
      costUsd: 0,
      latencyMs: 120,
    }),
  );
  const provider = {
    name: 'gemini-embedding-001',
    generateEmbedding,
    generateText: vi.fn(),
    generateJSON: vi.fn(),
  } as unknown as AIProvider;
  return { provider, generateEmbedding };
}

/** An in-memory store, so the decorator is tested without a database. */
function memoryStore(seed: Record<string, CachedEmbedding> = {}) {
  const rows = new Map(Object.entries(seed));
  return {
    rows,
    get: vi.fn(async (hash: string) => rows.get(hash) ?? null),
    set: vi.fn(async (hash: string, _model: string, vector: number[]) => {
      rows.set(hash, { vector, dimensions: vector.length });
    }),
  } satisfies EmbeddingCacheStore & { rows: Map<string, CachedEmbedding> };
}

describe('CachingEmbeddingProvider', () => {
  const logger = { warn: vi.fn<(message: string) => void>() };

  beforeEach(() => {
    logger.warn.mockClear();
  });

  it('reports the inner provider name, because that is what keys the cache', () => {
    const { provider } = innerProvider();
    const cached = new CachingEmbeddingProvider(
      provider,
      memoryStore(),
      DIMENSIONS,
    );

    expect(cached.name).toBe('gemini-embedding-001');
  });

  it('calls the model on a miss and writes the vector through', async () => {
    const { provider, generateEmbedding } = innerProvider();
    const store = memoryStore();
    const cached = new CachingEmbeddingProvider(provider, store, DIMENSIONS);

    const result = await cached.generateEmbedding('pgvector index');

    expect(result.embedding).toEqual(VECTOR);
    expect(generateEmbedding).toHaveBeenCalledTimes(1);
    expect(store.set).toHaveBeenCalledTimes(1);
    expect(store.rows.size).toBe(1);
  });

  it('serves a hit without calling the model, and charges nothing for it', async () => {
    const { provider, generateEmbedding } = innerProvider();
    const store = memoryStore();
    const cached = new CachingEmbeddingProvider(provider, store, DIMENSIONS);

    await cached.generateEmbedding('pgvector index');
    generateEmbedding.mockClear();
    const second = await cached.generateEmbedding('pgvector index');

    expect(generateEmbedding).not.toHaveBeenCalled();
    expect(second.embedding).toEqual(VECTOR);
    expect(second.inputTokens).toBe(0);
    expect(second.costUsd).toBe(0);
  });

  it('keys on the exact text, so whitespace is a different query', async () => {
    const { provider, generateEmbedding } = innerProvider();
    const cached = new CachingEmbeddingProvider(
      provider,
      memoryStore(),
      DIMENSIONS,
    );

    await cached.generateEmbedding('pgvector index');
    await cached.generateEmbedding('pgvector index ');

    expect(generateEmbedding).toHaveBeenCalledTimes(2);
  });

  it('ignores a cached row whose dimensions no longer match the configuration', async () => {
    const { provider, generateEmbedding } = innerProvider();
    // Same model name, output size changed underneath: the row would otherwise
    // surface as a pgvector dimension error deep inside a query.
    const store = memoryStore();
    store.get.mockResolvedValueOnce({ vector: [1, 2, 3], dimensions: 3 });
    const cached = new CachingEmbeddingProvider(
      provider,
      store,
      DIMENSIONS,
      logger,
    );

    const result = await cached.generateEmbedding('pgvector index');

    expect(result.embedding).toEqual(VECTOR);
    expect(generateEmbedding).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('3 dimensions'),
    );
  });

  it('does not cache a vector of the wrong length', async () => {
    const { provider } = innerProvider([0.1, 0.2]);
    const store = memoryStore();
    const cached = new CachingEmbeddingProvider(
      provider,
      store,
      DIMENSIONS,
      logger,
    );

    const result = await cached.generateEmbedding('pgvector index');

    expect(result.embedding).toEqual([0.1, 0.2]);
    expect(store.set).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('survives a store that cannot be read', async () => {
    const { provider, generateEmbedding } = innerProvider();
    const store = memoryStore();
    store.get.mockRejectedValueOnce(new Error('connection terminated'));
    const cached = new CachingEmbeddingProvider(
      provider,
      store,
      DIMENSIONS,
      logger,
    );

    const result = await cached.generateEmbedding('pgvector index');

    expect(result.embedding).toEqual(VECTOR);
    expect(generateEmbedding).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('read failed'),
    );
  });

  it('survives a store that cannot be written', async () => {
    const { provider } = innerProvider();
    const store = memoryStore();
    store.set.mockRejectedValueOnce(new Error('disk full'));
    const cached = new CachingEmbeddingProvider(
      provider,
      store,
      DIMENSIONS,
      logger,
    );

    const result = await cached.generateEmbedding('pgvector index');

    expect(result.embedding).toEqual(VECTOR);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('write failed'),
    );
  });

  it('collapses concurrent identical calls into one model call', async () => {
    let release!: (value: EmbeddingResult) => void;
    const pending = new Promise<EmbeddingResult>((resolve) => {
      release = resolve;
    });
    const generateEmbedding = vi.fn(() => pending);
    const provider = {
      name: 'gemini-embedding-001',
      generateEmbedding,
      generateText: vi.fn(),
      generateJSON: vi.fn(),
    } as unknown as AIProvider;
    const cached = new CachingEmbeddingProvider(
      provider,
      memoryStore(),
      DIMENSIONS,
    );

    // A debounced search box can fire the same query twice before either
    // request has reached the store.
    const both = Promise.all([
      cached.generateEmbedding('pgvector index'),
      cached.generateEmbedding('pgvector index'),
    ]);
    release({ embedding: VECTOR, inputTokens: 7, costUsd: 0, latencyMs: 120 });

    const [first, second] = await both;
    expect(generateEmbedding).toHaveBeenCalledTimes(1);
    expect(first.embedding).toEqual(VECTOR);
    expect(second.embedding).toEqual(VECTOR);
  });

  it('delegates generation, which it does not cache', async () => {
    const { provider } = innerProvider();
    const cached = new CachingEmbeddingProvider(
      provider,
      memoryStore(),
      DIMENSIONS,
    );

    await cached.generateText('prompt', { temperature: 0 });

    expect(provider.generateText).toHaveBeenCalledWith('prompt', {
      temperature: 0,
    });
  });
});
