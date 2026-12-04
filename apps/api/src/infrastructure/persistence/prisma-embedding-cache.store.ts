import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CachedEmbedding,
  EmbeddingCacheStore,
} from '../../modules/ai/providers/embedding-cache.store.js';
import { PrismaService } from './prisma.service.js';

@Injectable()
export class PrismaEmbeddingCacheStore implements EmbeddingCacheStore {
  constructor(private readonly prisma: PrismaService) {}

  async get(hash: string, model: string): Promise<CachedEmbedding | null> {
    // One statement: reading and recording the hit must not cost two round
    // trips on the request path.
    const rows = await this.prisma.$queryRaw<CachedEmbedding[]>(Prisma.sql`
      UPDATE "EmbeddingCache"
      SET hits = hits + 1, "lastUsedAt" = now()
      WHERE hash = ${hash} AND model = ${model}
      RETURNING vector, dimensions
    `);
    return rows[0] ?? null;
  }

  async set(hash: string, model: string, vector: number[]): Promise<void> {
    // Concurrent identical misses across instances both write; last one wins
    // and the value is identical either way.
    await this.prisma.embeddingCache.upsert({
      where: { hash_model: { hash, model } },
      create: { hash, model, vector, dimensions: vector.length },
      update: {},
    });
  }
}
