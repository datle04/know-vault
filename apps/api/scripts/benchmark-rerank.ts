/* eslint-disable no-console -- a benchmark's numbers are its output */
/**
 * Measures an LLM reranker over Approach C's best configuration, so the
 * Exploration 1 ADR can accept or reject it with a number. Two excerpt
 * strategies in one run; commit the report.
 *
 *   pnpm --filter @knowvault/api benchmark:rerank
 */
import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import { chunkContent } from '../src/common/content/chunk-content.js';
import {
  mean,
  ndcgAt,
  recallAt,
  reciprocalRank,
  type RankedResult,
} from '../src/common/retrieval/metrics.js';
import { GeminiProvider } from '../src/modules/ai/providers/gemini.provider.js';
import {
  rerankResultsV1,
  type RerankCandidate,
} from '../src/modules/ai/prompt-templates/rerank-results.v1.js';
import type {
  ChunkEmbeddings,
  Corpus,
  QueryKind,
  QuerySet,
} from '../test/benchmark/types.js';

/** The configuration Approach C ships; reranking anything else measures nothing. */
const BASELINE = 'hybrid-k10-w1:4';
const HEAD_CHARS = 300;
const K_VALUES = [1, 5, 10] as const;
/** 96 calls on the free tier; 4 s holds the run under 15 RPM. */
const DELAY_MS = 4_000;
/** `temperature: 0` is not deterministic: one run cannot tell a win from noise. */
const RUNS = 3;

/**
 * article-head was measured first and loses on keyword queries, because a
 * term at offset 2115 is outside the window. nearest-chunk sends the unit the
 * retriever actually scored instead.
 */
const STRATEGIES = ['article-head', 'nearest-chunk'] as const;
type ExcerptStrategy = (typeof STRATEGIES)[number];

const BENCH = new URL('../test/benchmark/', import.meta.url);
const DATA = new URL('../../../docs/explorations/data/', import.meta.url);
const OUT = new URL('01-search-rerank.json', DATA);

type Baseline = {
  variants: {
    retriever: string;
    perQuery: {
      queryId: string;
      kind: QueryKind;
      result: { ranked: string[]; relevant: string[] };
    }[];
  }[];
};

type PerQuery = {
  /** 1-based run index. The same query appears once per run. */
  run: number;
  queryId: string;
  kind: QueryKind;
  relevant: string[];
  rankedBefore: string[];
  rankedAfter: string[];
  /** The model returned a valid permutation that differs from the input order. */
  reordered: boolean;
  /** Not a permutation: the baseline order was kept, so the row still counts. */
  invalid: boolean;
  generation: {
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    latencyMs: number;
  };
};

type Variant = { excerptStrategy: ExcerptStrategy; perQuery: PerQuery[] };

type Report = {
  measuredAt: string;
  model: string;
  promptVersion: string;
  baseline: string;
  variants: Variant[];
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readJson<T>(url: URL): Promise<T> {
  return JSON.parse(await readFile(url, 'utf8')) as T;
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (i >= attempts || (status !== 503 && status !== 429)) throw err;
      const wait = 2 ** i * 5_000;
      console.log(
        `  ${status} — retry ${i}/${attempts - 1} in ${wait / 1000}s`,
      );
      await sleep(wait);
    }
  }
}

/** Resume: a 429 at call 80 must not spend the first 79 again. */
async function loadExisting(model: string): Promise<Report> {
  try {
    const existing = await readJson<Report>(OUT);
    if (
      existing.baseline === BASELINE &&
      existing.model === model &&
      existing.promptVersion === rerankResultsV1.version &&
      Array.isArray(existing.variants)
    ) {
      // Rows measured before RUNS existed are run 1.
      for (const v of existing.variants) {
        for (const row of v.perQuery) {
          if (typeof row.run !== 'number') row.run = 1;
        }
      }
      return existing;
    }
  } catch {
    // No report yet, or unreadable.
  }
  return {
    measuredAt: new Date().toISOString(),
    model,
    promptVersion: rerankResultsV1.version,
    baseline: BASELINE,
    variants: [],
  };
}

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function isPermutation(order: readonly number[], size: number): boolean {
  if (order.length !== size) return false;
  const distinct = new Set(order);
  return (
    distinct.size === size &&
    order.every((n) => Number.isInteger(n) && n >= 1 && n <= size)
  );
}

function aggregate(rows: readonly RankedResult[]) {
  return {
    mrr: mean(rows.map((r) => reciprocalRank(r))),
    recall: Object.fromEntries(
      K_VALUES.map((k) => [k, mean(rows.map((r) => recallAt(k, r)))]),
    ),
    ndcg: Object.fromEntries(
      K_VALUES.map((k) => [k, mean(rows.map((r) => ndcgAt(k, r)))]),
    ),
  };
}

/** Mean and spread of one metric across runs: the floor for any claim. */
function spread(values: readonly number[]) {
  const avg = mean(values);
  // Sample variance: the runs are a sample of the model's behaviour, not all of it.
  const variance =
    values.length < 2
      ? 0
      : values.reduce((sum, v) => sum + (v - avg) ** 2, 0) /
        (values.length - 1);
  return {
    mean: avg,
    stdev: Math.sqrt(variance),
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * p)] ?? 0;
}

function summarise(perQuery: readonly PerQuery[]) {
  const latencies = perQuery.map((r) => r.generation.latencyMs);
  const byKind = Object.fromEntries(
    [...new Set(perQuery.map((r) => r.kind))].map((kind) => {
      const rows = perQuery.filter((r) => r.kind === kind);
      return [
        kind,
        {
          queryCount: rows.length,
          mrrBefore: mean(
            rows.map((r) =>
              reciprocalRank({ ranked: r.rankedBefore, relevant: r.relevant }),
            ),
          ),
          mrrAfter: mean(
            rows.map((r) =>
              reciprocalRank({ ranked: r.rankedAfter, relevant: r.relevant }),
            ),
          ),
        },
      ];
    }),
  );

  return {
    queryCount: perQuery.length,
    generationCalls: perQuery.length,
    invalidReorders: perQuery.filter((r) => r.invalid).length,
    unchangedOrders: perQuery.filter((r) => !r.reordered && !r.invalid).length,
    costUsd: perQuery.reduce((sum, r) => sum + r.generation.costUsd, 0),
    inputTokens: perQuery.reduce((sum, r) => sum + r.generation.inputTokens, 0),
    // The reranker's own call only. Retrieval latency is in 01-search-hybrid.
    latencyMs: {
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
    },
    before: aggregate(
      perQuery.map((r) => ({ ranked: r.rankedBefore, relevant: r.relevant })),
    ),
    after: aggregate(
      perQuery.map((r) => ({ ranked: r.rankedAfter, relevant: r.relevant })),
    ),
    byKind,
  };
}

async function main() {
  const provider = new GeminiProvider(process.env.GEMINI_API_KEY!);
  const [corpus, querySet, embeddings, baselineReport, report] =
    await Promise.all([
      readJson<Corpus>(new URL('corpus.json', BENCH)),
      readJson<QuerySet>(new URL('queries.json', BENCH)),
      readJson<ChunkEmbeddings>(new URL('embeddings.json', BENCH)),
      readJson<Baseline>(new URL('01-search-hybrid.json', DATA)),
      loadExisting(provider.name),
    ]);

  const variant = baselineReport.variants.find((v) => v.retriever === BASELINE);
  if (!variant) {
    throw new Error(`No "${BASELINE}" variant in 01-search-hybrid.json`);
  }

  const kinds = new Map(querySet.queries.map((q) => [q.id, q.kind]));
  const texts = new Map(querySet.queries.map((q) => [q.id, q.text]));
  const heads = new Map(
    corpus.articles.map((a) => [a.id, a.content.slice(0, HEAD_CHARS)]),
  );
  const titles = new Map(corpus.articles.map((a) => [a.id, a.title]));
  // Same chunkContent the embedder used, so `<articleId>:<order>` keys line up.
  const chunks = new Map(
    corpus.articles.map((a) => [a.id, chunkContent(a.content)]),
  );

  /** The chunk the vector side scored this article on: argmax cosine. */
  function nearestChunk(queryId: string, articleId: string): string {
    const queryVector = embeddings.queryVectors[queryId];
    if (!queryVector) throw new Error(`No query vector for ${queryId}`);
    const texts = chunks.get(articleId);
    if (!texts) throw new Error(`${articleId} is ranked but not in the corpus`);

    let best = -2;
    let at = 0;
    for (const [order, text] of texts.entries()) {
      const vector = embeddings.vectors[`${articleId}:${order}`];
      // A missing key means the corpus was re-chunked after embedding.
      if (!vector) {
        throw new Error(
          `No vector for ${articleId}:${order}. Re-run benchmark:embed.`,
        );
      }
      const score = cosine(queryVector, vector);
      if (score > best) {
        best = score;
        at = order;
      }
      void text;
    }
    return texts[at]!;
  }

  function excerptFor(
    strategy: ExcerptStrategy,
    queryId: string,
    articleId: string,
  ): string {
    if (strategy === 'article-head') {
      const head = heads.get(articleId);
      if (!head)
        throw new Error(`${articleId} is ranked but not in the corpus`);
      return head;
    }
    return nearestChunk(queryId, articleId);
  }

  for (const strategy of STRATEGIES) {
    let measured = report.variants.find((v) => v.excerptStrategy === strategy);
    if (!measured) {
      measured = { excerptStrategy: strategy, perQuery: [] };
      report.variants.push(measured);
    }

    const done = new Set(measured.perQuery.map((r) => `${r.run}:${r.queryId}`));
    const todo = Array.from({ length: RUNS }, (_, i) => i + 1).flatMap((run) =>
      variant.perQuery
        .filter((row) => !done.has(`${run}:${row.queryId}`))
        .map((row) => ({ run, row })),
    );
    console.log(
      `${strategy}: ${todo.length} of ${RUNS * variant.perQuery.length} to rerank`,
    );

    for (const [i, { run, row }] of todo.entries()) {
      const query = texts.get(row.queryId);
      if (!query) throw new Error(`No query text for ${row.queryId}`);

      const candidates: RerankCandidate[] = row.result.ranked.map(
        (id, index) => ({
          label: index + 1,
          title: titles.get(id) ?? id,
          excerpt: excerptFor(strategy, row.queryId, id),
        }),
      );

      const generation = await withRetry(() =>
        provider.generateText(
          `${rerankResultsV1.systemPrompt}\n\n${rerankResultsV1.buildUserPrompt({ query, candidates })}`,
          { temperature: 0, json: true },
        ),
      );

      let order: number[] = [];
      try {
        order = rerankResultsV1.parseResponse(generation.text);
      } catch (err) {
        console.log(`  ${row.queryId}: ${(err as Error).message}`);
      }

      // An unusable answer must not drop the query: keep the baseline order and
      // count it, so the measured gain includes the reranker's own failures.
      const valid = isPermutation(order, candidates.length);
      const rankedAfter = valid
        ? order.map((label) => row.result.ranked[label - 1]!)
        : [...row.result.ranked];

      measured.perQuery.push({
        run,
        queryId: row.queryId,
        kind: kinds.get(row.queryId) ?? row.kind,
        relevant: row.result.relevant,
        rankedBefore: row.result.ranked,
        rankedAfter,
        reordered:
          valid && rankedAfter.some((id, at) => id !== row.result.ranked[at]),
        invalid: !valid,
        generation: {
          inputTokens: generation.inputTokens,
          outputTokens: generation.outputTokens,
          costUsd: generation.costUsd,
          latencyMs: generation.latencyMs,
        },
      });

      if ((i + 1) % 5 === 0 || i === todo.length - 1) {
        await writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
      }
      console.log(
        `  [${i + 1}/${todo.length}] run ${run} ${row.queryId}${valid ? '' : ' — INVALID, order kept'}`,
      );
      await sleep(DELAY_MS);
    }
  }

  const summarised = report.variants.map((v) => {
    const runs = [...new Set(v.perQuery.map((r) => r.run))]
      .sort((a, b) => a - b)
      .map((run) => ({
        run,
        summary: summarise(v.perQuery.filter((r) => r.run === run)),
      }));

    return {
      excerptStrategy: v.excerptStrategy,
      perQuery: v.perQuery,
      runs,
      across: {
        runCount: runs.length,
        mrr: spread(runs.map((r) => r.summary.after.mrr)),
        recall1: spread(runs.map((r) => r.summary.after.recall[1]!)),
        ndcg10: spread(runs.map((r) => r.summary.after.ndcg[10]!)),
        keywordMrr: spread(
          runs.map((r) => r.summary.byKind.keyword?.mrrAfter ?? 0),
        ),
        invalidReorders: runs.reduce(
          (sum, r) => sum + r.summary.invalidReorders,
          0,
        ),
        costUsd: runs.reduce((sum, r) => sum + r.summary.costUsd, 0),
      },
    };
  });

  await writeFile(
    OUT,
    `${JSON.stringify(
      {
        ...report,
        measuredAt: new Date().toISOString(),
        variants: summarised,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  const baseline = summarised[0]!.runs[0]!.summary.before;
  console.table({
    [BASELINE]: {
      mrr: baseline.mrr.toFixed(3),
      'r@1': baseline.recall[1]!.toFixed(3),
      'ndcg@10': baseline.ndcg[10]!.toFixed(3),
      '$/search': '0',
      'p50 ms': 0,
    },
    ...Object.fromEntries(
      summarised.map((v) => [
        `+ rerank (${v.excerptStrategy})`,
        {
          mrr: `${v.across.mrr.mean.toFixed(3)} ±${v.across.mrr.stdev.toFixed(3)}`,
          'r@1': `${v.across.recall1.mean.toFixed(3)} ±${v.across.recall1.stdev.toFixed(3)}`,
          'ndcg@10': `${v.across.ndcg10.mean.toFixed(3)} ±${v.across.ndcg10.stdev.toFixed(3)}`,
          '$/search': (v.across.costUsd / v.perQuery.length).toFixed(6),
          'p50 ms': Math.round(
            mean(v.runs.map((r) => r.summary.latencyMs.p50)),
          ),
        },
      ]),
    ),
  });

  for (const v of summarised) {
    console.log(
      `${v.excerptStrategy}: ${v.across.runCount} runs, ` +
        `MRR ${v.across.mrr.min.toFixed(3)}–${v.across.mrr.max.toFixed(3)}, ` +
        `keyword MRR ${v.across.keywordMrr.mean.toFixed(3)} ±${v.across.keywordMrr.stdev.toFixed(3)}, ` +
        `${v.across.invalidReorders} invalid, $${v.across.costUsd.toFixed(5)}`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
