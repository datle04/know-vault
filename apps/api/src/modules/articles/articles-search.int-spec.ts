import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
  vi,
} from 'vitest';
import { Test } from '@nestjs/testing';
import type { PrismaClient } from '@prisma/client';
import { createTestPrisma, resetDatabase } from '../../../test/db.js';
import { FtsRetriever } from '../../common/retrieval/fts.retriever.js';
import { VectorRetriever } from '../../common/retrieval/vector.retriever.js';
import { HybridRetriever } from '../../common/retrieval/hybrid.retriever.js';
import { SEARCH_RETRIEVER } from '../../common/retrieval/retriever.js';
import type { AIProvider } from '../../modules/ai/providers/ai-provider.interface.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { ARTICLE_REPOSITORY } from '../../domain/article/article.repository.js';
import { CONCEPT_REPOSITORY } from '../../domain/concept/concept.repository.js';
import { HIGHLIGHT_REPOSITORY } from '../../domain/highlight/highlight.repository.js';
import { ArticleProcessorService } from './article-processor.service.js';
import { ArticlesService } from './articles.service.js';
import { getQueueToken } from '@nestjs/bullmq';
import { ARTICLE_PROCESSING_QUEUE } from '../jobs/article-processing.queue.js';

const DIMENSIONS = 768;
const RRF_K = 10;
const RRF_WEIGHTS = [1, 4] as const;

const OWNER = 'owner-user';
const OTHER = 'other-user';

/**
 * Cosine against the query (`[1, 0, …]`) is `s / sqrt(s² + (1-s)²)`, strictly
 * increasing in `s`. Distinct values therefore give a deterministic ranking —
 * equal distances would leave the order to the planner.
 */
function vector(similarity: number): number[] {
  const v = Array.from({ length: DIMENSIONS }, () => 0);
  v[0] = similarity;
  v[1] = 1 - similarity;
  return v;
}

const QUERY_VECTOR = vector(1);

/** Returns the query vector; the real provider is an HTTP call per search. */
function fakeEmbedder(embedding: number[]): AIProvider {
  return {
    name: 'fake-embedder',
    generateEmbedding: vi.fn(async () => ({
      embedding,
      inputTokens: 1,
      costUsd: 0,
      latencyMs: 0,
    })),
    generateText: () => {
      throw new Error('not an embedding call');
    },
    generateJSON: () => {
      throw new Error('not an embedding call');
    },
  };
}

function failingEmbedder(message: string): AIProvider {
  return {
    ...fakeEmbedder(QUERY_VECTOR),
    generateEmbedding: vi.fn(async () => {
      throw new Error(message);
    }),
  };
}

describe('article search (wired as ADR-0018 ships it)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(() => prisma.$disconnect());

  async function seedArticle(opts: {
    id: string;
    userId: string;
    title: string;
    content: string;
    similarity: number;
  }) {
    await prisma.article.create({
      data: {
        id: opts.id,
        userId: opts.userId,
        url: `https://example.com/${opts.id}`,
        urlHash: `hash-${opts.id}`,
        title: opts.title,
        content: opts.content,
        contentHash: `content-hash-${opts.id}`,
        wordCount: opts.content.split(/\s+/).length,
        readingTimeMin: 1,
        status: 'PROCESSED',
      },
    });

    const chunkId = `${opts.id}-c0`;
    await prisma.articleChunk.create({
      data: {
        id: chunkId,
        articleId: opts.id,
        order: 0,
        content: opts.content,
        tokenCount: opts.content.split(/\s+/).length,
      },
    });
    await prisma.$executeRaw`
      UPDATE "ArticleChunk"
      SET embedding = ${`[${vector(opts.similarity).join(',')}]`}::vector
      WHERE id = ${chunkId}
    `;
  }

  beforeEach(async () => {
    await resetDatabase(prisma);
    await prisma.user.createMany({
      data: [
        { id: OWNER, email: 'owner@example.invalid', passwordHash: 'x' },
        { id: OTHER, email: 'other@example.invalid', passwordHash: 'x' },
      ],
    });

    // Lexical-only: carries the rare term, embedding points away from the query.
    await seedArticle({
      id: 'a-lexical',
      userId: OWNER,
      title: 'GIN internals',
      content: 'The pending list buffers inserts before they are merged.',
      similarity: 0.02,
    });

    // Semantic-only: shares no query term, embedding is the query itself.
    await seedArticle({
      id: 'a-semantic',
      userId: OWNER,
      title: 'Deferred write buffering',
      content: 'Writes accumulate before a background merge takes place.',
      similarity: 0.99,
    });

    // Noise: matches one common lexeme in OR mode and nothing else.
    await seedArticle({
      id: 'a-noise',
      userId: OWNER,
      title: 'Shopping list',
      content: 'A list of groceries, unrelated to databases.',
      similarity: 0.01,
    });

    // Another user's article, identical to the strongest semantic match.
    await seedArticle({
      id: 'a-other-user',
      userId: OTHER,
      title: 'Deferred write buffering',
      content: 'Writes accumulate before a background merge takes place.',
      similarity: 0.99,
    });

    // Filler. Cosine scores every embedded article, so without a tail the two
    // lexical matches would sit at semantic ranks 2 and 3 — where 4/13 still
    // outweighs anything the weight can discriminate. In the 48-article
    // benchmark that tail is ranks 20-48, which is what this reproduces.
    for (let i = 0; i < 8; i++) {
      await seedArticle({
        id: `a-filler-${i}`,
        userId: OWNER,
        title: `Unrelated note ${i}`,
        content: `Vacuum thresholds and autovacuum tuning, part ${i}.`,
        similarity: 0.1 + i * 0.1,
      });
    }
  });

  function buildRetriever(
    embedder: AIProvider,
    logger?: { warn(m: string): void },
  ) {
    return new HybridRetriever(
      new FtsRetriever(prisma, 'any'),
      new VectorRetriever(prisma, 'exact', embedder),
      RRF_K,
      RRF_WEIGHTS,
      logger,
    );
  }

  const query = 'pending list';

  it('returns hits neither side would have found alone', async () => {
    const hits = await buildRetriever(fakeEmbedder(QUERY_VECTOR)).retrieve({
      query,
      userId: OWNER,
      limit: 10,
    });
    const ids = hits.map((h) => h.id);

    // a-lexical is unreachable by the vector side, a-semantic by the lexical one.
    expect(ids).toContain('a-lexical');
    expect(ids).toContain('a-semantic');
  });

  it('ranks the weighted semantic match first', async () => {
    const hits = await buildRetriever(fakeEmbedder(QUERY_VECTOR)).retrieve({
      query,
      userId: OWNER,
      limit: 10,
    });
    const ids = hits.map((h) => h.id);

    expect(ids[0]).toBe('a-semantic');
    // Both are lexical matches; the one that is also a better vector match wins.
    expect(ids.indexOf('a-lexical')).toBeLessThan(ids.indexOf('a-noise'));
  });

  // The ANN variant cannot do this while keeping its index, which is why
  // production ships 'exact' (ADR-0018).
  it('never returns another user article, even on an identical embedding', async () => {
    const hits = await buildRetriever(fakeEmbedder(QUERY_VECTOR)).retrieve({
      query,
      userId: OWNER,
      limit: 10,
    });

    expect(hits.map((h) => h.id)).not.toContain('a-other-user');
  });

  it('isolates by user on the vector side specifically', async () => {
    const vector = new VectorRetriever(
      prisma,
      'exact',
      fakeEmbedder(QUERY_VECTOR),
    );

    const hits = await vector.retrieve({ query, userId: OTHER, limit: 10 });

    // OTHER owns exactly one article; OWNER's identical vector must not leak.
    expect(hits.map((h) => h.id)).toEqual(['a-other-user']);
  });

  it('serves the lexical side when the embedding call fails', async () => {
    const logger = { warn: vi.fn() };
    const hits = await buildRetriever(
      failingEmbedder('429 quota exceeded'),
      logger,
    ).retrieve({ query, userId: OWNER, limit: 10 });
    const ids = hits.map((h) => h.id);

    expect(ids).toContain('a-lexical');
    expect(ids).not.toContain('a-semantic');
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  describe('through ArticlesService.findAll', () => {
    async function buildService(embedder: AIProvider) {
      const module = await Test.createTestingModule({
        providers: [
          ArticlesService,
          { provide: PrismaService, useValue: prisma },
          { provide: SEARCH_RETRIEVER, useValue: buildRetriever(embedder) },
          // findAll touches neither the command side nor these repositories.
          { provide: ARTICLE_REPOSITORY, useValue: {} },
          { provide: CONCEPT_REPOSITORY, useValue: {} },
          { provide: HIGHLIGHT_REPOSITORY, useValue: {} },
          { provide: ArticleProcessorService, useValue: {} },
          // findAll never enqueues; save() is covered elsewhere.
          {
            provide: getQueueToken(ARTICLE_PROCESSING_QUEUE),
            useValue: {},
          },
        ],
      }).compile();

      return module.get(ArticlesService);
    }

    it('keeps the fused ranking that findMany would have reordered', async () => {
      const service = await buildService(fakeEmbedder(QUERY_VECTOR));

      const result = await service.findAll(OWNER, {
        search: query,
        page: 1,
        limit: 10,
      });

      // was inserted before the fillers
      expect(result.articles[0]?.id).toBe('a-semantic');
      expect(result.articles.map((a) => a.id)).not.toContain('a-other-user');
      expect(result.total).toBeUndefined();
    });

    it('reports hasMore false when the page covers every hit', async () => {
      const service = await buildService(fakeEmbedder(QUERY_VECTOR));

      const result = await service.findAll(OWNER, {
        search: query,
        page: 1,
        limit: 50,
      });

      expect(result.hasMore).toBe(false);
      expect(result.articles.length).toBeGreaterThan(0);
    });

    it('reports hasMore without serving the extra row', async () => {
      const service = await buildService(fakeEmbedder(QUERY_VECTOR));

      const result = await service.findAll(OWNER, {
        search: query,
        page: 1,
        limit: 2,
      });

      expect(result.articles).toHaveLength(2);
      expect(result.hasMore).toBe(true);
    });
  });
});
