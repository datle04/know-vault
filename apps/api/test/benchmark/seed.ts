import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { PrismaClient } from '@prisma/client';
import { chunkContent } from '../../src/common/content/chunk-content.js';
import type { ChunkEmbeddings, Corpus, QuerySet } from './types.js';

/** Fixed so a seeded database is reproducible and queries can be re-run. */
export const BENCH_USER_ID = 'bench-user';

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

async function readJson<T>(name: string): Promise<T> {
  const raw = await readFile(new URL(name, import.meta.url), 'utf8');
  return JSON.parse(raw) as T;
}

export const loadCorpus = () => readJson<Corpus>('./corpus.json');
export const loadQueries = () => readJson<QuerySet>('./queries.json');
export async function loadEmbeddings(): Promise<ChunkEmbeddings | null> {
  try {
    return await readJson<ChunkEmbeddings>('./embeddings.json');
  } catch {
    return null;
  }
}

/**
 * Loads the committed corpus into a database. Chunking runs through the same
 * `chunkContent` the pipeline uses, so chunk boundaries match production.
 */
export async function seedCorpus(
  prisma: PrismaClient,
  corpus: Corpus,
  // FTS needs no vectors, so a corpus can be seeded before embeddings exist.
  embeddings: ChunkEmbeddings | null,
): Promise<{ articles: number; chunks: number; embedded: number }> {
  await prisma.user.create({
    data: {
      id: BENCH_USER_ID,
      email: 'bench@benchmark.invalid',
      // A fixed non-functional hash: this user is never authenticated.
      passwordHash: null,
      name: 'Benchmark',
    },
  });

  let chunkCount = 0;
  let embeddedCount = 0;

  for (const article of corpus.articles) {
    const wordCount = article.content.split(/\s+/).length;

    await prisma.article.create({
      data: {
        id: article.id,
        userId: BENCH_USER_ID,
        url: article.url,
        urlHash: sha256(article.url),
        title: article.title,
        content: article.content,
        contentHash: sha256(article.content),
        wordCount,
        readingTimeMin: Math.ceil(wordCount / 200),
        status: 'PROCESSED',
        processedAt: new Date('2026-12-01T00:00:00Z'),
      },
    });

    const chunks = chunkContent(article.content);

    for (const [order, content] of chunks.entries()) {
      const id = `${article.id}-c${order}`;
      await prisma.articleChunk.create({
        data: {
          id,
          articleId: article.id,
          order,
          content,
          tokenCount: content.split(/\s+/).length,
        },
      });
      chunkCount++;

      if (!embeddings) continue;

      const key = `${article.id}:${order}`;
      const vector = embeddings.vectors[key];
      if (!vector) {
        throw new Error(`No embedding for ${key}. Re-run benchmark:embed.`);
      }
      if (vector.length !== embeddings.dimensions) {
        throw new Error(
          `${key}: ${vector.length} dims, expected ${embeddings.dimensions}`,
        );
      }

      await prisma.$executeRaw`
        UPDATE "ArticleChunk"
        SET embedding = ${`[${vector.join(',')}]`}::vector
        WHERE id = ${id}
      `;
      embeddedCount++;
    }
  }

  return {
    articles: corpus.articles.length,
    chunks: chunkCount,
    embedded: embeddedCount,
  };
}

/**
 * Every judged article must exist, or recall is computed against a ground truth
 * the corpus cannot satisfy and the number is meaningless.
 */
export function assertQueriesMatchCorpus(
  queries: QuerySet,
  corpus: Corpus,
): void {
  // Judgements are made by reading the corpus. A new article may be relevant to
  // an existing query, so a changed corpus invalidates them until re-read.
  if (queries.judgedAgainstArticleCount !== corpus.articles.length) {
    throw new Error(
      `Queries were judged against ${queries.judgedAgainstArticleCount} articles, ` +
        `corpus now has ${corpus.articles.length}. Re-judge, then bump the count.`,
    );
  }

  const known = new Set(corpus.articles.map((a) => a.id));
  const missing = queries.queries.flatMap((q) =>
    q.relevantArticleIds
      .filter((id) => !known.has(id))
      .map((id) => `${q.id} → ${id}`),
  );
  if (missing.length > 0) {
    throw new Error(
      `Queries judge articles absent from the corpus:\n  ${missing.join('\n  ')}`,
    );
  }
}
