/**
 * One-off generator for the search benchmark corpus. Run it once and commit the
 * output; the benchmark reads the committed file, never the model.
 *
 *   pnpm --filter @knowvault/api benchmark:corpus
 */
import 'dotenv/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { GeminiProvider } from '../src/modules/ai/providers/gemini.provider.js';

type Article = {
  id: string;
  slug: string;
  title: string;
  url: string;
  content: string;
};

/** Below this an article yields one chunk, which drops the ranking-dilution case. */
const MIN_CHARS = 4_000;
const OUT = new URL('../test/benchmark/corpus.json', import.meta.url);
/**
 * Eight clusters of six. Topics inside a cluster are deliberately close, so a
 * retriever has to separate neighbours rather than just find the right field.
 */
const TOPICS: { slug: string; title: string }[] = [
  { slug: 'b-tree-index', title: 'How B-tree indexes work in PostgreSQL' },
  { slug: 'hash-index', title: 'Hash indexes and when they beat B-trees' },
  { slug: 'gin-index', title: 'GIN indexes for full-text and array columns' },
  { slug: 'brin-index', title: 'BRIN indexes for naturally ordered data' },
  { slug: 'partial-index', title: 'Partial indexes and index-only scans' },
  { slug: 'lsm-tree', title: 'LSM trees compared with B-trees' },

  { slug: 'cache-invalidation', title: 'Strategies for cache invalidation' },
  { slug: 'http-caching', title: 'HTTP caching headers in practice' },
  { slug: 'cache-stampede', title: 'Preventing cache stampedes' },
  {
    slug: 'write-through-cache',
    title: 'Write-through versus write-back caches',
  },
  { slug: 'redis-eviction', title: 'Redis eviction policies explained' },
  { slug: 'cdn-edge-cache', title: 'How CDN edge caches decide what to keep' },

  { slug: 'tf-idf', title: 'TF-IDF and why term frequency is not enough' },
  { slug: 'bm25', title: 'BM25 and document length normalisation' },
  { slug: 'text-embeddings', title: 'What text embeddings actually encode' },
  { slug: 'ann-search', title: 'Approximate nearest neighbour search' },
  { slug: 'hnsw-index', title: 'HNSW graphs for vector indexes' },
  {
    slug: 'rank-fusion',
    title: 'Reciprocal rank fusion for combining rankers',
  },

  { slug: 'spaced-repetition', title: 'The case for spaced repetition' },
  { slug: 'sm2-algorithm', title: 'The SM-2 scheduling algorithm' },
  { slug: 'leitner-system', title: 'The Leitner box system' },
  { slug: 'forgetting-curve', title: 'Ebbinghaus and the forgetting curve' },
  { slug: 'testing-effect', title: 'The testing effect and active recall' },
  {
    slug: 'interleaved-practice',
    title: 'Interleaving versus blocked practice',
  },

  {
    slug: 'consistent-hashing',
    title: 'Consistent hashing for sharded stores',
  },
  { slug: 'raft-consensus', title: 'The Raft consensus algorithm' },
  { slug: 'two-phase-commit', title: 'Two-phase commit and its failure modes' },
  { slug: 'cap-theorem', title: 'What the CAP theorem does and does not say' },
  { slug: 'idempotency-keys', title: 'Idempotency keys for safe retries' },
  { slug: 'exactly-once', title: 'Why exactly-once delivery is a fiction' },

  { slug: 'event-loop', title: 'The JavaScript event loop' },
  { slug: 'backpressure', title: 'Backpressure in streaming systems' },
  {
    slug: 'http2-multiplexing',
    title: 'HTTP/2 multiplexing and head-of-line blocking',
  },
  { slug: 'tls-handshake', title: 'What happens during a TLS handshake' },
  { slug: 'cors', title: 'CORS and the same-origin policy' },
  {
    slug: 'content-security-policy',
    title: 'Writing a strict Content Security Policy',
  },

  {
    slug: 'optimistic-locking',
    title: 'Optimistic locking with version columns',
  },
  { slug: 'mvcc', title: 'Multi-version concurrency control' },
  { slug: 'deadlocks', title: 'How deadlocks arise and how to avoid them' },
  { slug: 'isolation-levels', title: 'Read committed versus repeatable read' },
  { slug: 'advisory-locks', title: 'PostgreSQL advisory locks' },
  { slug: 'serializable-snapshot', title: 'Serializable snapshot isolation' },

  {
    slug: 'ddd-aggregates',
    title: 'Aggregates and invariants in domain-driven design',
  },
  { slug: 'hexagonal-architecture', title: 'Ports and adapters in practice' },
  { slug: 'event-sourcing', title: 'Event sourcing and rebuilding state' },
  { slug: 'cqrs', title: 'CQRS and separate read models' },
  { slug: 'outbox-pattern', title: 'The transactional outbox pattern' },
  { slug: 'saga-pattern', title: 'Sagas for long-running transactions' },
];

const SYSTEM = `You write technical articles for experienced software engineers.
Write in Markdown. Use ## headings, short paragraphs, and at most one short code
block. Between 900 and 1200 words. Explain the mechanism, not just the name.
Do not include a title heading: the title is stored separately.
Do not mention that you are an AI or that this text was generated.`;

async function loadExisting(): Promise<Map<string, Article>> {
  try {
    const raw = await readFile(OUT, 'utf8');
    const parsed = JSON.parse(raw) as { articles: Article[] };
    return new Map(
      parsed.articles
        .filter((a) => a.content.length >= MIN_CHARS)
        .map((a) => [a.slug, a]),
    );
  } catch {
    return new Map();
  }
}

/** Gemini returns 503 under load; the run is long enough that one hit is likely. */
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
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

async function main() {
  const provider = new GeminiProvider(process.env.GEMINI_API_KEY!);
  const done = await loadExisting();
  const articles: Article[] = [];

  await mkdir(new URL('.', OUT), { recursive: true });

  for (const [i, topic] of TOPICS.entries()) {
    const label = `[${i + 1}/${TOPICS.length}] ${topic.slug}`;
    const kept = done.get(topic.slug);

    if (kept) {
      articles.push(kept);
      console.log(`${label} — kept (${kept.content.length} chars)`);
      continue;
    }

    let content = '';
    for (
      let attempt = 1;
      attempt <= 3 && content.length < MIN_CHARS;
      attempt++
    ) {
      const result = await withRetry(() =>
        provider.generateText(
          `${SYSTEM}\n\nWrite the article titled: ${topic.title}`,
          {
            temperature: 0.7,
            maxTokens: 4096,
          },
        ),
      );
      content = result.text.trim();
      if (content.length < MIN_CHARS) {
        console.log(`${label} — short (${content.length} chars), retrying`);
      }
    }

    if (content.length < MIN_CHARS) {
      throw new Error(
        `${topic.slug}: still ${content.length} chars after 3 attempts`,
      );
    }

    articles.push({
      id: `art-${topic.slug}`,
      slug: topic.slug,
      title: topic.title,
      url: `https://benchmark.invalid/${topic.slug}`,
      content,
    });
    console.log(`${label} — ${content.length} chars`);

    // Written every article: a 503 at number 40 must not discard the first 39.
    await writeFile(
      OUT,
      `${JSON.stringify({ version: 1, model: provider.name, articles }, null, 2)}\n`,
      'utf8',
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
