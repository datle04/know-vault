import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createTestPrisma, resetDatabase } from '../../../test/db.js';
import type { PrismaService } from './prisma.service.js';
import { PrismaEmbeddingCacheStore } from './prisma-embedding-cache.store.js';

const MODEL = 'gemini-embedding-001';
const DIMENSIONS = 768;

/** 1/3 and 0.1 are inexact in binary: they prove the column is not `real`. */
function vector(): number[] {
  const v = Array.from({ length: DIMENSIONS }, (_, i) => i / 1000);
  v[0] = 1 / 3;
  v[1] = -0.1;
  return v;
}

describe('PrismaEmbeddingCacheStore', () => {
  let prisma: PrismaClient;
  let store: PrismaEmbeddingCacheStore;

  beforeAll(() => {
    prisma = createTestPrisma();
    store = new PrismaEmbeddingCacheStore(prisma as unknown as PrismaService);
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('returns null for a hash it has never seen', async () => {
    expect(await store.get('absent', MODEL)).toBeNull();
  });

  it('round-trips 768 doubles without losing precision', async () => {
    const expected = vector();
    await store.set('hash-a', MODEL, expected);

    const row = await store.get('hash-a', MODEL);

    expect(row?.dimensions).toBe(DIMENSIONS);
    expect(row?.vector).toEqual(expected);
  });

  it('records the hit it serves, so the cache can be measured', async () => {
    await store.set('hash-a', MODEL, vector());

    await store.get('hash-a', MODEL);
    await store.get('hash-a', MODEL);

    const row = await prisma.embeddingCache.findUniqueOrThrow({
      where: { hash_model: { hash: 'hash-a', model: MODEL } },
    });
    expect(row.hits).toBe(2);
    expect(row.lastUsedAt.getTime()).toBeGreaterThanOrEqual(
      row.createdAt.getTime(),
    );
  });

  it('keeps the existing row when the same text is embedded again', async () => {
    await store.set('hash-a', MODEL, vector());
    await store.get('hash-a', MODEL);
    await store.set('hash-a', MODEL, vector());

    const row = await prisma.embeddingCache.findUniqueOrThrow({
      where: { hash_model: { hash: 'hash-a', model: MODEL } },
    });
    // The value is deterministic, so a second write has nothing to correct —
    // and overwriting would discard the hit counter.
    expect(row.hits).toBe(1);
  });

  it('separates two models that embedded the same text', async () => {
    await store.set('hash-a', MODEL, vector());
    await store.set('hash-a', 'some-other-model', [1, 2, 3]);

    const other = await store.get('hash-a', 'some-other-model');
    expect(other?.vector).toEqual([1, 2, 3]);
    expect((await store.get('hash-a', MODEL))?.dimensions).toBe(DIMENSIONS);
  });
});
