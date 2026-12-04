# ADR-0019: Cache Only the Embeddings No Table Owns

**Status:** Accepted
**Date:** 2026-12-04
**Deciders:** Đạt
**Context:** Phase 6 PR 7, Exploration 1 (Search) follow-up, Exploration 3 (AI Cost & Quality)

## Context

ADR-0018 shipped `HybridRetriever`, whose semantic side embeds the query before
it can score anything. Every search is therefore an HTTP round trip to
`gemini-embedding-001` that the Exploration 1 benchmark never measured — the
harness reads vectors already committed to `ArticleChunk`, so its 33 ms p50 for
Approach C excludes the call a real request has to make.

Database rule #7 already decided the shape of the answer: "Embeddings cached
forever — they're deterministic for given input + model. Never re-embed unless
model changes." What it did not say is _where_, and that turns out to be the
whole question. There are four callers of `AI_EMBEDDING_PROVIDER`:

| Caller                    | Text embedded             | Where the vector ends up |
| ------------------------- | ------------------------- | ------------------------ |
| `ArticleProcessorService` | article chunks            | `ArticleChunk.embedding` |
| `ConceptEmbeddingService` | concept names             | `Concept.embedding`      |
| `VectorRetriever`         | the search query          | nowhere                  |
| `NoteConceptSuggester`    | note text (≤ 4 000 chars) | nowhere                  |

Two of them already have a cache: a column on the aggregate that owns the text.
Two of them throw the vector away.

One thing this does **not** buy is money. `GeminiEmbeddingProvider` returns
`costUsd: 0` and writes no `AICallLog` row, because embeddings are free tier.
What repetition costs is request quota and user-visible latency. An ADR claiming
a cost saving here would be claiming a number that is zero.

## Decision

Add a persistent, content-addressed embedding cache and put it in front of
**only the two callers whose vectors no table owns**, via a separate DI token:

- `CachingEmbeddingProvider implements AIProvider` decorates the real provider
  and memoises `generateEmbedding` on `sha256(text) + model`.
- `EmbeddingCacheStore` is an interface beside the provider;
  `PrismaEmbeddingCacheStore` implements it over a new `EmbeddingCache` table.
- `AiModule` provides and exports `CACHED_EMBEDDING_PROVIDER` alongside the
  untouched `AI_EMBEDDING_PROVIDER`. `VectorRetriever` (through the
  `SEARCH_RETRIEVER` factory) and `NoteConceptSuggester` inject the cached
  token; the article pipeline and concept embedding keep the raw one.

Six properties are deliberate:

1. **The key is the exact text, unnormalised.** Trimming or lowercasing would
   change what the pipeline sends for the same logical input and silently
   invalidate every vector already stored, and a normaliser is a second place
   where two callers can disagree about what "the same text" means. The cost is
   that `"pgvector index"` and `"pgvector index "` are two rows.
2. **No TTL.** The function is deterministic in `(text, model)`, so an entry
   can only become wrong if the model changes — and the model name is part of
   the key, so that case is a different row, not a stale one.
3. **The model's output size is stored, not inferred.** A provider that changes
   `outputDimensionality` without changing its name would otherwise hand a
   wrong-length vector to pgvector, which reports it as a dimension error in
   the middle of an unrelated query. A row whose `dimensions` disagrees with
   `EMBEDDING_DIMENSIONS` is ignored and logged.
4. **Fail open.** A read or write that throws is logged and swallowed: a broken
   cache must degrade to the uncached behaviour, never fail the search it was
   meant to speed up.
5. **Single-flight.** Concurrent identical calls share one promise, checked
   before the store read. A debounced search box fires the same query twice
   before either request reaches the database, and the point is to make one
   model call, not two.
6. **Reading records the hit.** `get` is a single
   `UPDATE … SET hits = hits + 1, "lastUsedAt" = now() … RETURNING`, so the hit
   rate is measurable without a second round trip on the request path.

The table is **content-addressed and not user-scoped**: two users who type the
same query share one row. This is safe only because of what the row contains —
a hash and a vector, never the text. A `sha256` of a short query is not a
one-way function in any useful sense (the query space is enumerable), so the
hash is treated as the text for privacy purposes: it is never logged, and the
table is never joined to `User`. What a reader of the table can learn is that
_somebody_ embedded a string whose hash they can guess; they cannot learn who.

## Alternatives Considered

### Alternative A: cache inside `GeminiEmbeddingProvider`

- Pros: one construction point, every caller benefits, no new token.
- Cons: the pipeline's embeddings are already stored on the aggregate that owns
  them, so this would write every article chunk vector twice — once to
  `ArticleChunk.embedding`, once to the cache — for a hit rate near zero, since
  a chunk is embedded once in its life. It would also mean a re-embedding after
  a model change silently reads the old vector back out of the cache unless the
  key is right, turning a deliberate backfill into a no-op.

### Alternative B: wrap at the two call sites instead of providing a token

- Pros: no new token in `ai-provider.interface.ts`; the wrapping is visible
  where it is used.
- Cons: two construction points to keep in step, and the second one is easy to
  forget when a third transient caller appears. The token has the same effect —
  only the consumers that ask for it are cached — with one place to change.

### Alternative C: in-memory LRU instead of a table

- Pros: no migration, no round trip on a hit, trivially fast.
- Cons: Render's free tier restarts the API regularly and may run more than one
  instance; a cache that empties on deploy buys nothing for the long tail of
  queries, which is where the repetition actually is. Single-flight is kept as
  the in-memory part, because it solves a different problem (concurrency, not
  recurrence).

### Alternative D: store the vector as `vector(768)` instead of `Float[]`

- Pros: consistent with `ArticleChunk.embedding`; smaller on disk.
- Cons: nothing ever computes a distance against this column — it is looked up
  by primary key and handed back to the caller as `number[]`. Using
  `Unsupported("vector(768)")` would mean raw SQL for both reads and writes and
  another index Prisma cannot model, for no query it enables. `Float[]` maps to
  `DOUBLE PRECISION[]`, which round-trips a JS double exactly; `real` would not.

### Alternative E: cache the query embedding in Redis

- Pros: Upstash is already a dependency for BullMQ; built-in expiry.
- Cons: the free Upstash tier is budgeted for the job queue, and a 768-float
  vector is roughly 6 KB of JSON per entry. Postgres is already on the request
  path for the search itself, so a keyed lookup there adds no new failure mode.

### Why we chose what we chose

The decisive observation is the table above: "cache embeddings" sounds like one
decision but is two. For `ArticleChunk` and `Concept` the cache already exists
and is called a column; adding a second copy is duplication dressed as
optimisation. The only embeddings without a home are the transient ones, and
those are exactly the ones that repeat — the same query typed twice, the same
note edited and re-saved. Scoping the cache to them is what makes the write
rate low enough that no eviction policy is needed.

## Consequences

**Easier.** A repeated search skips the embedding API entirely, which removes
the one unmeasured network hop from the search path. The daily
embedding-request quota now scales with _distinct_ queries rather than with
traffic. `NoteConceptSuggester` stops re-embedding an unchanged note body every
time the note is saved.

**Harder.** There is one more table whose growth nobody is watching: a row per
distinct query, written on every miss, never evicted. `lastUsedAt` is indexed
so that an eviction job is cheap to add later, but there is no job, and no
measurement of how large this gets. The honest statement is that the table is
unbounded by design and bounded in practice only by how many distinct things
this project's users type.

The hit rate is recorded per row and nowhere aggregated, so "did this help?" is
currently a manual query, not a number in any report. Until that exists, this
ADR's justification rests on the shape of the workload, not on measured hits —
it is a decision about determinism, not an optimisation backed by data.

Two callers now read embeddings through a different object than the two that
write the stored vectors. That asymmetry is the point, but it is also a thing
to remember: adding a transient caller means choosing a token, and choosing the
wrong one is silent. The dimension check is the only automated guard, and it
guards a different mistake.

Finally, this is the first migration applied while `prisma migrate dev` cannot
run against the dev branch at all — Neon moved pgvector's default available
version to 0.8.7 while the branch has 0.8.1, so the shadow database disagrees
with reality and Prisma offers to reset a schema holding the judged corpus.
`20261204000000_embedding_cache` is therefore hand-written SQL applied with
`prisma migrate deploy`, verified with `prisma migrate diff` against the live
datasource. See `TECH_DEBT.md`.

## References

- ADR-0018 — search architecture; why the query is embedded on the request path
- ADR-0004 — Gemini embeddings, free tier and 768 dimensions
- `CLAUDE.md` database rule #7 — embeddings cached forever
- `apps/api/src/modules/ai/providers/caching-embedding.provider.ts`
- `apps/api/src/infrastructure/persistence/prisma-embedding-cache.store.ts`
- `apps/api/prisma/migrations/20261204000000_embedding_cache/migration.sql`
