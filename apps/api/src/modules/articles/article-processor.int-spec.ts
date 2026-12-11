import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
  vi,
} from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createTestPrisma, resetDatabase } from '../../../test/db.js';
import type { AIProvider } from '../ai/providers/ai-provider.interface.js';
import { extractConceptsV1 } from '../ai/prompt-templates/extract-concept.v1.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { ConceptEmbeddingService } from '../concepts/concept-embedding.service.js';
import { ArticleProcessorService } from './article-processor.service.js';

const DIMENSIONS = 768;
const USER = 'owner-user';
const ARTICLE = 'article-1';

/**
 * chunkContent flushes as soon as a block would push the running chunk past 600
 * words, so one 400-word block is exactly one chunk. Each word names its chunk.
 */
function contentOf(...words: string[]): string {
  return words
    .map((w) => Array.from({ length: 400 }, () => w).join(' '))
    .join('\n\n');
}

function countingEmbedder() {
  const embedding = Array.from({ length: DIMENSIONS }, (_, i) =>
    i === 0 ? 1 : 0,
  );
  const generateEmbedding = vi.fn(async () => ({
    embedding,
    inputTokens: 1,
    costUsd: 0.001,
    latencyMs: 0,
  }));
  const provider = {
    name: 'fake-embedder',
    generateEmbedding,
    generateText: () => {
      throw new Error('not an embedding call');
    },
    generateJSON: () => {
      throw new Error('not an embedding call');
    },
  } as unknown as AIProvider;
  return { provider, generateEmbedding };
}

/** Routes by system prompt, because stage 5 may be skipped on a rerun. */
function fakeGenerator(responses: {
  concepts: () => unknown;
  questions: () => unknown;
}) {
  const generateJSON = vi.fn(async (prompt: string) =>
    prompt.startsWith(extractConceptsV1.systemPrompt)
      ? responses.concepts()
      : responses.questions(),
  );
  const provider = {
    name: 'fake-generator',
    generateJSON,
    generateText: () => {
      throw new Error('not a JSON call');
    },
    generateEmbedding: () => {
      throw new Error('not a JSON call');
    },
  } as unknown as AIProvider;
  return { provider, generateJSON };
}

const ONE_CONCEPT = [{ name: 'Alpha', description: 'first', confidence: 0.9 }];
const TWO_CONCEPTS = [
  ...ONE_CONCEPT,
  { name: 'Beta', description: 'second', confidence: 0.9 },
];
const TWO_QUESTIONS = [
  {
    text: 'q1',
    expectedAnswer: 'a1',
    difficulty: 'EASY',
    conceptName: 'Alpha',
  },
  {
    text: 'q2',
    expectedAnswer: 'a2',
    difficulty: 'NONSENSE',
    conceptName: 'Alpha',
  },
];

describe('article reprocessing is idempotent (P2)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(() => prisma.$disconnect());

  beforeEach(async () => {
    await resetDatabase(prisma);
    await prisma.user.create({
      data: { id: USER, email: 'owner@example.invalid', passwordHash: 'x' },
    });
  });

  async function seedArticle(content: string) {
    await prisma.article.create({
      data: {
        id: ARTICLE,
        userId: USER,
        url: 'https://example.com/a',
        urlHash: 'hash-a',
        title: 'Article',
        content,
        contentHash: 'content-hash-a',
        wordCount: content.split(/\s+/).length,
        readingTimeMin: 1,
        status: 'PENDING',
      },
    });
  }

  async function setContent(content: string) {
    await prisma.article.update({
      where: { id: ARTICLE },
      data: { content },
    });
  }

  function build(opts?: {
    concepts?: () => unknown;
    questions?: () => unknown;
  }) {
    const chunkEmbedder = countingEmbedder();
    // Its own instance, so concept embeddings do not pollute the chunk counts.
    const conceptEmbedder = new ConceptEmbeddingService(
      countingEmbedder().provider,
      prisma as unknown as PrismaService,
    );
    const generator = fakeGenerator({
      concepts: opts?.concepts ?? (() => TWO_CONCEPTS),
      questions: opts?.questions ?? (() => TWO_QUESTIONS),
    });

    const service = new ArticleProcessorService(
      prisma as unknown as PrismaService,
      conceptEmbedder,
      generator.provider,
      chunkEmbedder.provider,
    );

    return { service, chunkEmbedder, generator };
  }

  function chunkRows() {
    return prisma.$queryRaw<
      { id: string; order: number; hasEmbedding: boolean }[]
    >`
      SELECT id, "order", embedding IS NOT NULL AS "hasEmbedding"
      FROM "ArticleChunk"
      WHERE "articleId" = ${ARTICLE}
      ORDER BY "order" ASC
    `;
  }

  it('does not duplicate chunks when the content is unchanged', async () => {
    await seedArticle(contentOf('alpha', 'beta'));

    const first = build();
    await first.service.process(ARTICLE, USER);
    const afterFirst = await chunkRows();

    const second = build();
    await second.service.process(ARTICLE, USER);
    const afterSecond = await chunkRows();

    expect(afterFirst).toHaveLength(2);
    expect(afterSecond.map((c) => c.id)).toEqual(afterFirst.map((c) => c.id));
  });

  it('re-embeds nothing when the content is unchanged', async () => {
    await seedArticle(contentOf('alpha', 'beta'));

    const first = build();
    await first.service.process(ARTICLE, USER);
    expect(first.chunkEmbedder.generateEmbedding).toHaveBeenCalledTimes(2);

    const second = build();
    await second.service.process(ARTICLE, USER);
    expect(second.chunkEmbedder.generateEmbedding).not.toHaveBeenCalled();
  });

  it('re-embeds only the chunk whose text changed', async () => {
    await seedArticle(contentOf('alpha', 'beta'));
    await build().service.process(ARTICLE, USER);
    const before = await chunkRows();

    await setContent(contentOf('gamma', 'beta'));
    const second = build();
    await second.service.process(ARTICLE, USER);

    expect(second.chunkEmbedder.generateEmbedding).toHaveBeenCalledTimes(1);
    const after = await chunkRows();
    // The untouched chunk kept its row, so its embedding was never cleared.
    expect(after[1]?.id).toBe(before[1]?.id);
    expect(after.every((c) => c.hasEmbedding)).toBe(true);
  });

  it('deletes chunks the shorter content no longer produces', async () => {
    await seedArticle(contentOf('alpha', 'beta', 'gamma'));
    await build().service.process(ARTICLE, USER);
    expect(await chunkRows()).toHaveLength(3);

    await setContent(contentOf('alpha'));
    await build().service.process(ARTICLE, USER);

    const after = await chunkRows();
    expect(after).toHaveLength(1);
    expect(after[0]?.order).toBe(0);
  });

  it('keeps questions and SM-2 state across a rerun', async () => {
    await seedArticle(contentOf('alpha'));
    await build().service.process(ARTICLE, USER);

    const question = await prisma.question.findFirstOrThrow({
      where: { articleId: ARTICLE },
    });
    await prisma.review.update({
      where: { questionId: question.id },
      data: { repetitions: 4, interval: 15, easinessFactor: 2.8 },
    });

    const second = build();
    await second.service.process(ARTICLE, USER);

    expect(await prisma.question.count({ where: { articleId: ARTICLE } })).toBe(
      2,
    );
    const review = await prisma.review.findUniqueOrThrow({
      where: { questionId: question.id },
    });
    expect(review.repetitions).toBe(4);
    expect(review.interval).toBe(15);
    // Stage 5 was skipped, so the generator was asked for concepts only.
    expect(second.generator.generateJSON).toHaveBeenCalledTimes(1);
  });

  it('drops concept links a later extraction no longer yields', async () => {
    await seedArticle(contentOf('alpha'));
    await build().service.process(ARTICLE, USER);
    expect(
      await prisma.articleConcept.count({ where: { articleId: ARTICLE } }),
    ).toBe(2);

    await build({ concepts: () => ONE_CONCEPT }).service.process(ARTICLE, USER);

    const links = await prisma.articleConcept.findMany({
      where: { articleId: ARTICLE },
      include: { concept: { select: { name: true } } },
    });
    expect(links.map((l) => l.concept.name)).toEqual(['Alpha']);
    // The Concept row survives: it may be linked from another article.
    expect(await prisma.concept.count({ where: { userId: USER } })).toBe(2);
  });
});
