import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import {
  ARTICLE_FTS,
  ftsQuery,
  ftsVector,
  type FtsMode,
  type FtsSource,
} from './fts-source.js';
import type { RetrievalHit, RetrievalParams, Retriever } from './retriever.js';

export type { FtsMode };

/**
 * Exploration 1 Approach A, parameterised by table. Approach A+ adds one
 * expression index per source, matching `ftsVector` exactly.
 */
@Injectable()
export class FtsRetriever implements Retriever {
  readonly name: string;

  // Typed as PrismaClient so a benchmark can pass a plain client.
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaClient,
    @Optional() private readonly mode: FtsMode = 'all',
    @Optional() private readonly source: FtsSource = ARTICLE_FTS,
  ) {
    this.name = mode === 'any' ? `${source.label}-any` : source.label;
  }

  async retrieve({
    query,
    userId,
    limit,
    offset = 0,
  }: RetrievalParams): Promise<RetrievalHit[]> {
    const tsv = ftsVector(this.source);
    const tsq = ftsQuery(query, this.mode);
    return this.prisma.$queryRaw<RetrievalHit[]>(Prisma.sql`
      SELECT id, ts_rank(${tsv}, ${tsq}) AS score
      FROM ${this.source.from}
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
    const tsv = ftsVector(this.source);
    const tsq = ftsQuery(query, this.mode);
    const rows = await this.prisma.$queryRaw<[{ count: bigint }]>(Prisma.sql`
      SELECT COUNT(*) as count FROM ${this.source.from}
      WHERE "userId" = ${userId}
        AND ${tsv} @@ ${tsq}
    `);
    return Number(rows[0]?.count ?? 0);
  }
}
