import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import type { RetrievalHit, RetrievalParams, Retriever } from './retriever.js';

/**
 * Exploration 1 Approach A. The tsvector is computed per row at query time:
 * no stored column and no GIN index, which is what the benchmark measures.
 */
@Injectable()
export class FtsRetriever implements Retriever {
  readonly name = 'fts';

  // Typed as PrismaClient so a benchmark can pass a plain client.
  constructor(@Inject(PrismaService) private readonly prisma: PrismaClient) {}

  async retrieve({
    query,
    userId,
    limit,
    offset = 0,
  }: RetrievalParams): Promise<RetrievalHit[]> {
    return this.prisma.$queryRaw<RetrievalHit[]>`
      SELECT id,
        ts_rank(
          to_tsvector('english', title || ' ' || content),
          plainto_tsquery('english', ${query})
        ) AS score
      FROM "Article"
      WHERE "userId" = ${userId}
        AND to_tsvector('english', title || ' ' || content)
            @@ plainto_tsquery('english', ${query})
      ORDER BY score DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
  }

  async count({
    query,
    userId,
  }: Omit<RetrievalParams, 'limit' | 'offset'>): Promise<number> {
    const rows = await this.prisma.$queryRaw<[{ count: bigint }]>`
      SELECT COUNT(*) as count FROM "Article"
      WHERE "userId" = ${userId}
        AND to_tsvector('english', title || ' ' || content)
            @@ plainto_tsquery('english', ${query})
    `;
    return Number(rows[0]?.count ?? 0);
  }
}
