import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createTestPrisma, resetDatabase } from '../../../test/db.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { FtsRetriever } from '../../common/retrieval/fts.retriever.js';
import { FtsHighlighter } from '../../common/retrieval/fts-highlighter.js';
import { CONCEPT_FTS, NOTE_FTS } from '../../common/retrieval/fts-source.js';
import { SearchService } from './search.service.js';

const OWNER = 'owner-user';
const OTHER = 'other-user';
const TERM = 'pending list';

describe('search (wired over real SQL)', () => {
  let prisma: PrismaClient;
  let service: SearchService;

  beforeAll(() => {
    prisma = createTestPrisma();
    const asService = prisma as unknown as PrismaService;
    const lexical = new FtsRetriever(prisma, 'any');
    service = new SearchService(
      lexical,
      new FtsRetriever(prisma, 'any', NOTE_FTS),
      new FtsRetriever(prisma, 'any', CONCEPT_FTS),
      asService,
      new FtsHighlighter(asService),
    );
  });

  afterAll(() => prisma.$disconnect());

  beforeEach(async () => {
    await resetDatabase(prisma);
    await prisma.user.createMany({
      data: [
        { id: OWNER, email: 'owner@example.invalid', passwordHash: 'x' },
        { id: OTHER, email: 'other@example.invalid', passwordHash: 'x' },
      ],
    });
  });

  async function seed(userId: string, suffix: string) {
    await prisma.article.create({
      data: {
        id: `a-${suffix}`,
        userId,
        url: `https://example.com/${suffix}`,
        urlHash: `hash-${suffix}`,
        title: 'GIN internals',
        content: `A GIN index defers work to the ${TERM}.`,
        contentHash: `content-hash-${suffix}`,
        wordCount: 9,
        readingTimeMin: 1,
        status: 'PROCESSED',
      },
    });
    await prisma.note.create({
      data: {
        id: `n-${suffix}`,
        userId,
        articleId: `a-${suffix}`,
        content: `The ${TERM} is why.`,
      },
    });
    await prisma.concept.create({
      data: {
        id: `c-${suffix}`,
        userId,
        name: TERM,
        nameSlug: `pending-list-${suffix}`,
        // Null on purpose: CONCEPT_FTS must coalesce it or this row vanishes.
        description: null,
      },
    });
  }

  it('returns a group per type, each with a marked snippet', async () => {
    await seed(OWNER, 'mine');

    const result = await service.search(OWNER, { q: TERM, type: 'all' });

    expect(result.articles?.results.map((row) => row.id)).toEqual(['a-mine']);
    expect(result.notes?.results.map((row) => row.id)).toEqual(['n-mine']);
    expect(result.concepts?.results.map((row) => row.id)).toEqual(['c-mine']);
    for (const group of [result.articles, result.notes, result.concepts]) {
      expect(group?.results[0]?.snippet).toContain('«');
    }
  });

  it('never returns another user rows in any group', async () => {
    await seed(OTHER, 'theirs');

    const result = await service.search(OWNER, { q: TERM, type: 'all' });

    expect(result.articles?.results).toEqual([]);
    expect(result.notes?.results).toEqual([]);
    expect(result.concepts?.results).toEqual([]);
  });

  it('identifies a note by its parent article title', async () => {
    await seed(OWNER, 'mine');

    const result = await service.search(OWNER, { q: TERM, type: 'notes' });

    expect(result.notes?.results[0]?.articleTitle).toBe('GIN internals');
  });
});
