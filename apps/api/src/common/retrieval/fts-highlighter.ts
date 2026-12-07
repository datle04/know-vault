import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { ftsQuery, type FtsMode, type FtsSource } from './fts-source.js';

/**
 * Plain characters, not `<b>`: ts_headline defaults to HTML tags, and the
 * snippet is user content rendered as markdown. See ADR-0020.
 */
export const SNIPPET_MARK_START = '«';
export const SNIPPET_MARK_END = '»';

const SNIPPET_OPTIONS = [
  `StartSel=${SNIPPET_MARK_START}`,
  `StopSel=${SNIPPET_MARK_END}`,
  'MaxWords=35',
  'MinWords=15',
  'ShortWord=3',
  'HighlightAll=FALSE',
  'MaxFragments=1',
].join(', ');

/**
 * Builds the excerpt around the terms that matched. Separate from `Retriever`
 * because it runs on one hydrated page, never on a whole result set: unlike
 * everything else in search, its cost scales with document length.
 */
@Injectable()
export class FtsHighlighter {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaClient) {}

  /**
   * Same `mode` as the retriever that produced the ids, or the snippet would
   * emphasise terms other than the ones that matched.
   */
  async snippets(opts: {
    source: FtsSource;
    userId: string;
    ids: string[];
    query: string;
    mode: FtsMode;
  }): Promise<Map<string, string>> {
    if (opts.ids.length === 0) return new Map();

    // userId is redundant against a user-scoped retriever, and cheap enough
    // that the isolation test can assert it directly.
    const rows = await this.prisma.$queryRaw<{ id: string; snippet: string }[]>(
      Prisma.sql`
        SELECT id, ts_headline(
          'english',
          ${opts.source.text},
          ${ftsQuery(opts.query, opts.mode)},
          ${SNIPPET_OPTIONS}
        ) AS snippet
        FROM ${opts.source.from}
        WHERE "userId" = ${opts.userId}
          AND id IN (${Prisma.join(opts.ids)})
      `,
    );

    return new Map(rows.map((row) => [row.id, row.snippet]));
  }
}
