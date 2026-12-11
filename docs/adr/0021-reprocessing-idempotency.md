# ADR-0021: Make Article Reprocessing Idempotent Before Enabling Retry

**Status:** Accepted
**Date:** 2026-12-11
**Deciders:** Đạt
**Context:** Phase 7 prerequisite, Exploration 2 (Background Processing)

## Context

Phase 7 moves article processing from fire-and-forget (`articles.service.ts`
calls `processor.process()` and discards the promise) to BullMQ with
`attempts: 3` and exponential backoff. That change makes a second execution of
`ArticleProcessorService.process()` for the same `articleId` an ordinary event
rather than a thing that never happens.

The pipeline as written was not safe to run twice. Three of its five stages
accumulated state:

- **Stage 2** called `articleChunk.createMany()` with no prior delete. A second
  run left `2N` chunks for an `N`-chunk article.
- **Stage 4** upserted `Concept` and `ArticleConcept`, so it was safe, but left
  behind `ArticleConcept` rows from a previous extraction that the new
  extraction no longer produced.
- **Stage 5** called `question.create()` in a loop. A second run doubled the
  question set, and with it the review queue.

The chunk duplication is the one that corrupts a feature rather than merely
inflating a table. `VectorRetriever` ranks articles by their nearest chunk and
`HybridRetriever` fuses that ranking with FTS. Duplicate chunks give an article
multiple entries at the same distance, which changes its position in both
lists. Exploration 1's measured numbers — vector MRR 0.927, hybrid 0.934 —
describe a corpus where every article was processed exactly once. A retry that
duplicated chunks would silently invalidate them.

So retry cannot be enabled first and cleaned up after. Idempotency is the
precondition.

## Decision

Make each stage idempotent on its own terms, choosing per stage between
recomputation and preservation according to whether the stage's output contains
user state.

**Stage 2 upserts chunks on a stable key.** `ArticleChunk` gains
`@@unique([articleId, order])`, replacing the plain index on the same pair (a
unique index serves lookups equally well, so nothing is lost). The stage
compares each new chunk's text against the stored text at that `order`, writes
only the ones that differ, clears the `embedding` of exactly those, and deletes
any row whose `order` is now past the end. All of it runs in one
`$transaction`, so no reader ever observes an article with zero chunks.

**Stage 3 embeds only chunks whose `embedding` is NULL.** The select is raw,
because Prisma cannot filter on an `Unsupported` column. A retry of an article
whose content has not changed therefore makes no embedding call at all.

**Stage 4 deletes stale links.** After the upsert loop, `ArticleConcept` rows
for this article whose `conceptId` is not in the current extraction are removed.
The `Concept` rows themselves are kept: they are user-scoped and may be linked
from other articles. The delete is guarded by `conceptIds.length > 0`, because
an extraction that returns nothing is far more likely to be an AI failure than
an article that genuinely has no concepts, and the guard makes that failure
lossless.

**Stage 5 is skipped when questions already exist**, and its writes are wrapped
in one interactive `$transaction`.

## Alternatives Considered

### Alternative A: Stage 2 deletes and recreates every chunk

- Pros: fewer lines, no migration, no content comparison.
- Cons: every retry re-embeds the whole article. The pipeline's embedder is
  `AI_EMBEDDING_PROVIDER`, not the cached decorator from ADR-0019, so those
  calls are real quota. A 20-chunk article retried three times costs 60
  embedding requests for text that never changed. On a free tier that is the
  scarce resource.

This was the first proposal and was rejected in favour of the stable key. The
migration is the whole price, and it buys a stage that costs nothing on the
common retry path.

### Alternative B: Stage 5 deletes existing questions and regenerates them

- Pros: a retry always reflects the newest prompt version and the newest
  extraction, with no stale questions.
- Cons: `Question` cascades to `Review`, which cascades to `ReviewAttempt`.
  Deleting a question destroys its SM-2 state and its entire attempt history.
  A transient Gemini 503 on stage 5's second attempt would wipe a user's
  progress on that article.

Rejected. The asymmetry is decisive: chunks and concept links are derived data
that can be recomputed at will, while questions are the anchor for data the user
produced by doing work. Idempotency for derived data means "recompute to the
same value"; for user-anchored data it means "do not touch what is already
there".

### Alternative C: A `processingAttempt` counter deciding what to redo

- Pros: distinguishes a first run from a retry explicitly, instead of inferring
  it from row counts.
- Cons: a second source of truth about the same thing, which can disagree with
  the rows it describes. Row counts cannot drift from themselves.

Rejected as state that buys nothing the data does not already say.

### Alternative D: Route the pipeline embedder through `CACHED_EMBEDDING_PROVIDER`

- Pros: Alternative A's re-embedding cost collapses, because chunk text is
  unchanged and the cache is keyed on `sha256(text) + model`. No migration.
- Cons: ADR-0019 deliberately scoped the cache to transient consumers — search
  queries and note suggestions — on the grounds that pipeline embeddings are
  written once and stored in a column, so a cache row would be a second copy of
  something already persisted. Reversing that for the retry path alone would
  make the token choice depend on a condition the injection site cannot see.

Not rejected on merit, and worth revisiting when the cache's hit-rate data
exists. It is recorded as open question 13 rather than decided here.

### Why we chose what we chose

Stage by stage, the question "what does a second run mean?" has a different
answer, and forcing one mechanism across all five would have to be wrong
somewhere. Chunks are a pure function of content, so the right behaviour is
"converge to the function's value as cheaply as possible". Questions are the
root of the user's review history, so the right behaviour is "leave them
alone". Concept links are derived but shared, so the right behaviour is
"reconcile the links, keep the nodes".

## Consequences

**Retry becomes safe to enable**, which unblocks Phase 7's `attempts: 3`.

**Reprocessing becomes nearly free when content is unchanged.** Stage 3 makes
zero AI calls and stage 5 makes zero generation calls, so a retry that failed at
stage 4 costs one concept-extraction call rather than a full pipeline.

**`Article.aiCost` changed meaning.** It is now written with `{ increment }`
rather than assignment. Under the old assignment a retry would have overwritten
the first run's recorded cost with the near-zero cost of the second, erasing it.
Incrementing makes the field the article's cumulative spend across every run,
which is also the figure Exploration 3 will want. The field has `@default(0)`,
so first-run values are unchanged.

**Stage 5 cannot refresh questions.** Once an article has questions, no code
path regenerates them — not a prompt-template upgrade, not a better concept
extraction. A deliberate "regenerate questions for this article" action, which
would have to warn the user that review history is lost, is a separate feature
and is not in Phase 7's scope.

**A partial stage 5 is now impossible but was not before.** The transaction
makes the question set all-or-nothing, which is what makes the "already has
questions" check trustworthy. The transaction carries `timeout: 15_000`,
because Prisma's 5 s default is tight for ten questions at three writes each
over PgBouncer. A slower run will fail the transaction rather than commit half
of it.

**One behaviour is not covered by tests.** A failure partway through stage 5's
transaction cannot be provoked without mocking `$transaction` itself, at which
point the test asserts on the mock rather than on Postgres. The rollback is left
to Postgres's own guarantee. Recorded in `OPEN_QUESTIONS.md`.

## References

- ADR-0019 — embedding cache, and why the pipeline was left on the uncached
  provider
- ADR-0018 — the retrieval wiring whose measured numbers duplicate chunks would
  invalidate
- `docs/explorations/01-search.md` — vector MRR 0.927, hybrid 0.934
- `apps/api/src/modules/articles/article-processor.service.ts`
- `apps/api/src/modules/articles/article-processor.int-spec.ts`
- `apps/api/prisma/migrations/20261211000000_article_chunk_order_unique/`
