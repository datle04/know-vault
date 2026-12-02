import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  AI_EMBEDDING_PROVIDER,
  type AIProvider,
} from '../../modules/ai/providers/ai-provider.interface.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import type { RetrievalHit, RetrievalParams, Retriever } from './retriever.js';

/** 'exact' scans every chunk; 'ann' takes top-N chunks so HNSW applies. */
export type VectorMode = 'exact' | 'ann';

/** Chunks per article in the corpus average 2.3, so 5x covers the top-k. */
const CANDIDATE_FACTOR = 5;

/**
 * Exploration 1 Approach B. Scores an article by its best-matching chunk:
 * averaging would penalise long articles for their off-topic chunks.
 */
@Injectable()
export class VectorRetriever implements Retriever {
  readonly name: string;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaClient,
    @Optional() private readonly mode: VectorMode = 'exact',
    @Optional()
    @Inject(AI_EMBEDDING_PROVIDER)
    private readonly embedder?: AIProvider,
  ) {
    this.name = mode === 'ann' ? 'vector-ann' : 'vector';
  }

  private async vectorLiteral(params: RetrievalParams): Promise<string> {
    if (params.queryVector) return `[${params.queryVector.join(',')}]`;
    if (!this.embedder) {
      throw new Error('VectorRetriever needs an embedder or a queryVector');
    }
    const { embedding } = await this.embedder.generateEmbedding(params.query);
    return `[${embedding.join(',')}]`;
  }

  async retrieve(params: RetrievalParams): Promise<RetrievalHit[]> {
    const { userId, limit, offset = 0 } = params;
    const vector = await this.vectorLiteral(params);

    if (this.mode === 'ann') {
      // ORDER BY ... LIMIT on `<=>` alone is what HNSW can serve. The vector is
      // bound once: as a repeated literal its parse cost dwarfs the distance.
      const candidates = (limit + offset) * CANDIDATE_FACTOR;
      return this.prisma.$queryRaw<RetrievalHit[]>(Prisma.sql`
        WITH q AS (SELECT ${vector}::vector AS v),
        nearest AS (
          SELECT c."articleId",
                 c.embedding <=> (SELECT v FROM q) AS distance
          FROM "ArticleChunk" c
          JOIN "Article" a ON a.id = c."articleId"
          WHERE a."userId" = ${userId}
          ORDER BY distance
          LIMIT ${candidates}
        )
        SELECT "articleId" AS id, 1 - MIN(distance) AS score
        FROM nearest
        GROUP BY "articleId"
        ORDER BY score DESC
        LIMIT ${limit} OFFSET ${offset}
      `);
    }
    // Same single binding as the ann branch: with the vector inline the
    // measured latency is 6x the server execution time.
    return this.prisma.$queryRaw<RetrievalHit[]>(Prisma.sql`
      WITH q AS (SELECT ${vector}::vector AS v)
      SELECT a.id, 1 - MIN(c.embedding <=> (SELECT v FROM q)) AS score
      FROM "ArticleChunk" c
      JOIN "Article" a ON a.id = c."articleId"
      WHERE a."userId" = ${userId}
        AND c.embedding IS NOT NULL
      GROUP BY a.id
      ORDER BY score DESC
      LIMIT ${limit} OFFSET ${offset}
    `);
  }

  async count(
    params: Omit<RetrievalParams, 'limit' | 'offset'>,
  ): Promise<number> {
    // Every article with an embedded chunk has a cosine score, so a vector
    // search has no natural total. Callers get the page, not a count.
    const rows = await this.prisma.$queryRaw<[{ count: bigint }]>(Prisma.sql`
      SELECT COUNT(DISTINCT c."articleId") as count
      FROM "ArticleChunk" c
      JOIN "Article" a ON a.id = c."articleId"
      WHERE a."userId" = ${params.userId}
        AND c.embedding IS NOT NULL
    `);
    return Number(rows[0]?.count ?? 0);
  }
}
