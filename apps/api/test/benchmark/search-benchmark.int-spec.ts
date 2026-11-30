/* eslint-disable no-console -- a benchmark's numbers are its output */
import { mkdir, writeFile } from 'node:fs/promises';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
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

const K_VALUES = [1, 5, 10] as const;
const LIMIT = Math.max(...K_VALUES);
const REPORT_DIR = new URL(
  '../../../../docs/explorations/data/',
  import.meta.url,
);

let prisma: PrismaClient;
let queries: BenchmarkQuery[];

async function measure(retriever: Retriever) {
  const rows = [];

  for (const query of queries) {
    const start = performance.now();
    const hits = await retriever.retrieve({
      query: query.text,
      userId: BENCH_USER_ID,
      limit: LIMIT,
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

    const [corpus, querySet, embeddings] = await Promise.all([
      loadCorpus(),
      loadQueries(),
      loadEmbeddings(),
    ]);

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

  it('measures Approach A (PostgreSQL FTS)', async () => {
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
});
