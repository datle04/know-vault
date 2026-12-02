import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import type { RetrievalHit, RetrievalParams, Retriever } from './retriever.js';

/** 'all' requires every lexeme, 'any' requires one. */
export type FtsMode = 'all' | 'any';

/**
 * Exploration 1 Approach A. The tsvector is computed per row at query time;
 * the Approach A+ migration adds an expression index matching it.
 */
@Injectable()
export class FtsRetriever implements Retriever {
  readonly name: string;

  // Typed as PrismaClient so a benchmark can pass a plain client.
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaClient,
    @Optional() private readonly mode: FtsMode = 'all',
  ) {
    this.name = mode === 'any' ? 'fts-any' : 'fts';
  }

  /** websearch_to_tsquery parses and escapes; replace flips its implicit AND. */
  private tsquery(query: string): Prisma.Sql {
    return this.mode === 'any'
      ? Prisma.sql`replace(websearch_to_tsquery('english', ${query})::text, '&', '|')::tsquery`
      : Prisma.sql`plainto_tsquery('english', ${query})`;
  }

  private tsvector(): Prisma.Sql {
    return Prisma.sql`to_tsvector('english', title || ' ' || content)`;
  }

  async retrieve({
    query,
    userId,
    limit,
    offset = 0,
  }: RetrievalParams): Promise<RetrievalHit[]> {
    const tsv = this.tsvector();
    const tsq = this.tsquery(query);
    return this.prisma.$queryRaw<RetrievalHit[]>(Prisma.sql`
      SELECT id, ts_rank(${tsv}, ${tsq}) AS score
      FROM "Article"
      WHERE "userId" = ${userId}
        AND ${tsv} @@ ${tsq}
      ORDER BY score DESC
      LIMIT ${limit} OFFSET ${offset}
    `);
  }

  async count({
    query,
    userId,
  }: Omit<RetrievalParams, 'limit' | 'offset'>): Promise<number> {
    const rows = await this.prisma.$queryRaw<[{ count: bigint }]>(Prisma.sql`
      SELECT COUNT(*) as count FROM "Article"
      WHERE "userId" = ${userId}
        AND ${this.tsvector()} @@ ${this.tsquery(query)}
    `);
    return Number(rows[0]?.count ?? 0);
  }
}
