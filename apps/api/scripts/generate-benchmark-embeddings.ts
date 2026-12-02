/**
 * One-off embedder for the search benchmark. Run it once and commit the output;
 * the benchmark reads the committed file, never the model.
 *
 *   pnpm --filter @knowvault/api benchmark:embed
 */
import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import { chunkContent } from '../src/common/content/chunk-content.js';
import { GeminiEmbeddingProvider } from '../src/modules/ai/providers/gemini-embedding.provider.js';
import type {
  ChunkEmbeddings,
  Corpus,
  QuerySet,
} from '../test/benchmark/types.js';

const DIMENSIONS = 768;
/** Free tier allows 100 RPM; 700 ms holds the run under ~86. */
const DELAY_MS = 700;
const BENCH = new URL('../test/benchmark/', import.meta.url);
const OUT = new URL('embeddings.json', BENCH);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readJson<T>(url: URL): Promise<T> {
  return JSON.parse(await readFile(url, 'utf8')) as T;
}

/** Resume: a 429 at vector 140 must not discard the first 139. */
async function loadExisting(): Promise<ChunkEmbeddings> {
  try {
    const existing = await readJson<ChunkEmbeddings>(OUT);
    if (existing.dimensions === DIMENSIONS) return existing;
  } catch {
    // No file yet, or unreadable.
  }
  return {
    model: 'gemini-embedding-001',
    dimensions: DIMENSIONS,
    vectors: {},
    queryVectors: {},
  };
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

async function main() {
  const provider = new GeminiEmbeddingProvider(process.env.GEMINI_API_KEY!);
  const [corpus, querySet, out] = await Promise.all([
    readJson<Corpus>(new URL('corpus.json', BENCH)),
    readJson<QuerySet>(new URL('queries.json', BENCH)),
    loadExisting(),
  ]);

  type Job = { key: string; text: string; into: 'vectors' | 'queryVectors' };
  const jobs: Job[] = [];

  // Same chunkContent the seed uses, so the `<articleId>:<order>` keys line up.
  for (const article of corpus.articles) {
    for (const [order, content] of chunkContent(article.content).entries()) {
      jobs.push({
        key: `${article.id}:${order}`,
        text: content,
        into: 'vectors',
      });
    }
  }
  for (const query of querySet.queries) {
    jobs.push({ key: query.id, text: query.text, into: 'queryVectors' });
  }

  const todo = jobs.filter((job) => !out[job.into][job.key]);
  console.log(`${jobs.length} vectors total, ${todo.length} to embed`);

  for (const [i, job] of todo.entries()) {
    const { embedding } = await withRetry(() =>
      provider.generateEmbedding(job.text),
    );
    if (embedding.length !== DIMENSIONS) {
      throw new Error(
        `${job.key}: ${embedding.length} dims, expected ${DIMENSIONS}`,
      );
    }
    // 6 decimals: cosine shifts by ~1e-6 and the committed file halves.
    out[job.into][job.key] = embedding.map((v) => Number(v.toFixed(6)));

    if ((i + 1) % 10 === 0 || i === todo.length - 1) {
      await writeFile(OUT, `${JSON.stringify(out)}\n`, 'utf8');
      console.log(`[${i + 1}/${todo.length}] ${job.key} — saved`);
    }
    await sleep(DELAY_MS);
  }

  console.log(
    `done: ${Object.keys(out.vectors).length} chunks, ${Object.keys(out.queryVectors).length} queries`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
