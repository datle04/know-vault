/* eslint-disable no-console -- a benchmark's numbers are its output */
import { mkdir, writeFile } from 'node:fs/promises';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { Prisma, type PrismaClient } from '@prisma/client';
import { FtsRetriever } from '../../src/common/retrieval/fts.retriever.js';
import {
  mean,
  ndcgAt,
  recallAt,
  reciprocalRank,
} from '../../src/common/retrieval/metrics.js';
import type { Retriever } from '../../src/common/retrieval/retriever.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import {
  BENCH_USER_ID,
  assertQueriesMatchCorpus,
  loadCorpus,
  loadEmbeddings,
  loadQueries,
  seedCorpus,
} from './seed.js';
import type { BenchmarkQuery } from './types.js';
import { VectorRetriever } from '../../src/common/retrieval/vector.retriever.js';
import type { ChunkEmbeddings } from './types.js';
import { HybridRetriever } from '../../src/common/retrieval/hybrid.retriever.js';

const K_VALUES = [1, 5, 10] as const;
const LIMIT = Math.max(...K_VALUES);
const REPORT_DIR = new URL(
  '../../../../docs/explorations/data/',
  import.meta.url,
);

let prisma: PrismaClient;
let queries: BenchmarkQuery[];
let embeddings: ChunkEmbeddings | null;

const FTS_INDEX = 'Article_fts_idx';

// DDL cannot be parameterized; the identifier is a constant here, not input.
async function dropFtsIndex() {
  await prisma.$executeRawUnsafe(`DROP INDEX IF EXISTS "${FTS_INDEX}"`);
}

async function createFtsIndex() {
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "${FTS_INDEX}" ON "Article"
     USING GIN (to_tsvector('english', title || ' ' || content))`,
  );
  await prisma.$executeRawUnsafe('ANALYZE "Article"');
}

/** "HNSW made it slower" is not a claim to make without the plan. */
async function explain(sql: Prisma.Sql): Promise<string> {
  const rows = await prisma.$queryRaw<{ 'QUERY PLAN': string }[]>(
    Prisma.sql`EXPLAIN (ANALYZE, FORMAT TEXT) ${sql}`,
  );
  return (
    rows
      .map((r) => r['QUERY PLAN'])
      .join('\n')
      // The query vector prints as a 768-float literal, twice per plan.
      .replace(/'\[[-0-9.,e+ ]+\]'::vector/g, "'[redacted]'::vector")
  );
}

async function measure(retriever: Retriever, withVectors = false) {
  const rows = [];

  for (const query of queries) {
    const queryVector = withVectors
      ? embeddings?.queryVectors[query.id]
      : undefined;
    if (withVectors && !queryVector) {
      throw new Error(`No query vector for ${query.id}. Run benchmark:embed.`);
    }

    const start = performance.now();
    const hits = await retriever.retrieve({
      query: query.text,
      userId: BENCH_USER_ID,
      limit: LIMIT,
      queryVector,
    });
    const latencyMs = performance.now() - start;

    rows.push({
      queryId: query.id,
      kind: query.kind,
      latencyMs,
      result: {
        ranked: hits.map((h) => h.id),
        relevant: query.relevantArticleIds,
      },
    });
  }

  const results = rows.map((r) => r.result);
  const latencies = rows.map((r) => r.latencyMs).sort((a, b) => a - b);

  return {
    retriever: retriever.name,
    queryCount: rows.length,
    mrr: mean(results.map((r) => reciprocalRank(r))),
    recall: Object.fromEntries(
      K_VALUES.map((k) => [k, mean(results.map((r) => recallAt(k, r)))]),
    ),
    ndcg: Object.fromEntries(
      K_VALUES.map((k) => [k, mean(results.map((r) => ndcgAt(k, r)))]),
    ),
    emptyResults: rows.filter((r) => r.result.ranked.length === 0).length,
    latencyMs: {
      // p50 and p95 over this query set: a mean hides the tail that users feel.
      p50: latencies[Math.floor(latencies.length * 0.5)],
      p95: latencies[Math.floor(latencies.length * 0.95)],
    },
    perQuery: rows,
  };
}

describe('search benchmark', () => {
  beforeAll(async () => {
    prisma = createTestPrisma();
    await resetDatabase(prisma);

    const [corpus, querySet, loaded] = await Promise.all([
      loadCorpus(),
      loadQueries(),
      loadEmbeddings(),
    ]);
    embeddings = loaded;

    assertQueriesMatchCorpus(querySet, corpus);
    queries = querySet.queries;

    const seeded = await seedCorpus(prisma, corpus, embeddings);
    console.log(
      `seeded ${seeded.articles} articles, ${seeded.chunks} chunks, ${seeded.embedded} embedded`,
    );
  }, 300_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('measures Approach A (PostgreSQL FTS, sequential scan)', async () => {
    // Approach A was measured before the index existed; drop it to match.
    await dropFtsIndex();
    const report = await measure(new FtsRetriever(prisma));

    await mkdir(REPORT_DIR, { recursive: true });
    await writeFile(
      new URL('01-search-fts.json', REPORT_DIR),
      `${JSON.stringify({ measuredAt: new Date().toISOString(), ...report }, null, 2)}\n`,
      'utf8',
    );

    console.table({
      [report.retriever]: {
        mrr: report.mrr.toFixed(3),
        'recall@5': report.recall[5]?.toFixed(3),
        'ndcg@10': report.ndcg[10]?.toFixed(3),
        'p95 ms': report.latencyMs.p95?.toFixed(1),
      },
    });

    // A harness that measures nothing would still write a tidy report of zeros.
    expect(report.queryCount).toBeGreaterThan(0);
    expect(report.recall[10]).toBeGreaterThan(0);
  }, 120_000);

  it('measures Approach A+ (GIN index, AND and OR query modes)', async () => {
    await createFtsIndex();

    const variants = [
      await measure(new FtsRetriever(prisma, 'all')),
      await measure(new FtsRetriever(prisma, 'any')),
    ];

    await mkdir(REPORT_DIR, { recursive: true });
    await writeFile(
      new URL('01-search-fts-plus.json', REPORT_DIR),
      `${JSON.stringify({ measuredAt: new Date().toISOString(), variants }, null, 2)}\n`,
      'utf8',
    );

    console.table(
      Object.fromEntries(
        variants.map((v) => [
          v.retriever,
          {
            mrr: v.mrr.toFixed(3),
            'recall@10': v.recall[10]?.toFixed(3),
            empty: v.emptyResults,
            'p95 ms': v.latencyMs.p95?.toFixed(1),
          },
        ]),
      ),
    );

    for (const v of variants) expect(v.recall[10]).toBeGreaterThan(0);
  }, 120_000);

  it('measures Approach B (pgvector cosine, exact and ANN)', async () => {
    const variants = [
      await measure(new VectorRetriever(prisma, 'exact'), true),
      await measure(new VectorRetriever(prisma, 'ann'), true),
    ];

    const vector = `[${embeddings!.queryVectors['q-kw-02']!.join(',')}]`;
    const plans = {
      exact: await explain(Prisma.sql`
        WITH q AS (SELECT ${vector}::vector AS v)
        SELECT a.id, 1 - MIN(c.embedding <=> (SELECT v FROM q)) AS score
        FROM "ArticleChunk" c
        JOIN "Article" a ON a.id = c."articleId"
        WHERE a."userId" = ${BENCH_USER_ID}
          AND c.embedding IS NOT NULL
        GROUP BY a.id
        ORDER BY score DESC
        LIMIT 10
      `),
      ann: await explain(Prisma.sql`
        WITH q AS (SELECT ${vector}::vector AS v),
        nearest AS (
          SELECT c."articleId",
                 c.embedding <=> (SELECT v FROM q) AS distance
          FROM "ArticleChunk" c
          JOIN "Article" a ON a.id = c."articleId"
          WHERE a."userId" = ${BENCH_USER_ID}
          ORDER BY distance
          LIMIT 50
        )
        SELECT "articleId" AS id, 1 - MIN(distance) AS score
        FROM nearest
        GROUP BY "articleId"
        ORDER BY score DESC LIMIT 10
      `),
    };

    await mkdir(REPORT_DIR, { recursive: true });
    await writeFile(
      new URL('01-search-vector.json', REPORT_DIR),
      `${JSON.stringify({ measuredAt: new Date().toISOString(), plans, variants }, null, 2)}\n`,
      'utf8',
    );

    console.table(
      Object.fromEntries(
        variants.map((v) => [
          v.retriever,
          {
            mrr: v.mrr.toFixed(3),
            'recall@10': v.recall[10]?.toFixed(3),
            empty: v.emptyResults,
            'p95 ms': v.latencyMs.p95?.toFixed(1),
          },
        ]),
      ),
    );

    // Vector search scores every article, so an empty result means a bug.
    for (const v of variants) expect(v.emptyResults).toBe(0);
  }, 180_000);

  it('measures Approach C (hybrid, reciprocal rank fusion)', async () => {
    const lexical = new FtsRetriever(prisma, 'any');
    const semantic = new VectorRetriever(prisma, 'exact');

    const variants = [
      await measure(new HybridRetriever(lexical, semantic), true),
      await measure(new HybridRetriever(lexical, semantic, 10), true),
      await measure(new HybridRetriever(lexical, semantic, 10, [1, 2]), true),
      await measure(new HybridRetriever(lexical, semantic, 10, [1, 4]), true),
    ];

    await mkdir(REPORT_DIR, { recursive: true });
    await writeFile(
      new URL('01-search-hybrid.json', REPORT_DIR),
      `${JSON.stringify({ measuredAt: new Date().toISOString(), variants }, null, 2)}\n`,
      'utf8',
    );

    console.table(
      Object.fromEntries(
        variants.map((v) => [
          v.retriever,
          {
            mrr: v.mrr.toFixed(3),
            'recall@10': v.recall[10]?.toFixed(3),
            empty: v.emptyResults,
            'p95 ms': v.latencyMs.p95?.toFixed(1),
          },
        ]),
      ),
    );

    // Fusion of two non-empty rankers cannot return nothing.
    for (const v of variants) expect(v.emptyResults).toBe(0);
  }, 180_000);
});
