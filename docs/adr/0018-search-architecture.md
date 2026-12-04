# ADR-0018: Search Architecture — Hybrid Retrieval with Weighted RRF

**Status:** Accepted
**Date:** 2026-12-03
**Deciders:** Đạt
**Context:** Phase 6, Exploration 1 (Search) — concludes the exploration

## Context

Exploration 1 measured four retrievers and an LLM reranker against one judged
corpus of 48 clustered articles and 48 hand-judged queries. The full write-up,
with per-query data and the reports, is
[`docs/explorations/01-search.md`](../explorations/01-search.md).

|                            | MRR       | R@1       | R@10      | nDCG@10   | empty | p50        | $/search |
| -------------------------- | --------- | --------- | --------- | --------- | ----- | ---------- | -------- |
| A — FTS, AND               | 0.552     | 0.458     | 0.521     | 0.522     | 20/48 | 41 ms      | 0        |
| A+ — FTS, OR + GIN         | 0.837     | 0.656     | 0.958     | 0.851     | 0     | 37 ms      | 0        |
| B — pgvector               | 0.927     | 0.792     | 0.979     | 0.936     | 0     | **1.1 ms** | 0        |
| C — hybrid, k=10, w 1:4    | 0.934     | 0.792     | **1.000** | 0.945     | 0     | 33 ms      | 0        |
| C + rerank (nearest chunk) | **0.979** | **0.844** | **1.000** | **0.975** | 0     | 883 ms     | $0.00225 |

Four facts constrain the decision.

**The two retrievers fail on disjoint query classes.** FTS in OR mode scores
1.000 MRR on keyword queries and 0.541 on paraphrase. Vector scores 0.922 on
paraphrase and misses `q-kw-02 "pending list"` entirely — two common English
words naming GIN's unmerged insert buffer, which no embedding places near index
internals. Neither failure is a tuning problem; they are properties of what each
method measures.

**C's measured advantage over B is thin.** One query of 48 on recall, plus
0.007 MRR, for 33 ms against 1.1 ms. On this corpus, "hybrid wins" is not a
conclusion the table supports on its own.

**Rerank is the largest quality gain available and is bounded by quota, not by
quality.** It takes MRR to 0.979 and keyword MRR to 1.000, stable across three
runs. It also costs one generation call per search out of roughly 500 per day,
shared with the article pipeline's two calls per article (ADR-0017).

**Neither index earns its keep at 48 articles.** The GIN index cuts AND-mode
p50 from 41 ms to 1.6 ms but gives almost nothing in OR mode, where nearly every
row matches a lexeme. HNSW is never chosen: both Approach B plans are a
`Seq Scan` over 112 chunks, where a sequential scan costs 23.

## Decision

**`/api/search` ships Approach C — `HybridRetriever` over `FtsRetriever` in
`any` mode and `VectorRetriever` in `exact` mode, fused with RRF at k = 10 and
weights `[1, 4]`. The reranker is implemented and measured but not wired into
the request path.**

Six parts:

1. **Fusion, not a single retriever.** Keyword and paraphrase queries fail on
   different sides, and a personal technical library receives both — a
   half-remembered API name and a description of a concept whose name the reader
   has forgotten. Approach B's single miss is not a rounding error: `pending
list` is exactly the kind of query this product exists to answer, and
   embeddings will not start answering it at larger corpus sizes. They will get
   worse, because more candidates compete.
2. **`k = 10`, weights `[1, 4]`.** Measured best of four configurations. The
   weight matters more than k: unweighted fusion scores _below_ pure vector
   (0.915 against 0.927), because at depth 30 the lexical side's stray-lexeme
   matches outrank nothing but still contribute enough to demote correct
   results. Down-weighting it to a quarter keeps the _presence_ signal that
   rescues `pending list` and discards most of the _ordering_ signal that was
   doing the damage.
3. **FTS runs in `any` mode in production, including the existing
   `/articles/search`.** `all` mode returns zero rows for 20 of 48 queries. No
   latency argument outweighs a retriever that silently finds nothing.
4. **The vector side runs `exact`, not `ann`.** The two are indistinguishable
   here (p50 1.07 against 1.13 ms), and `exact` carries no caveat. The ANN
   variant cannot keep the HNSW index and filter by `userId` in the same query:
   the join to `Article` pushes the sort above the index scan, and dropping the
   join would let another user's chunks consume the candidate budget. That is a
   cross-user data leak, so `ann` stays measurable but unshipped.
5. **`ArticleChunk_embedding_hnsw_idx` stays.** It costs one migration and is
   correct for the scale target. It is recorded as unevidenced rather than
   claimed as a win.
6. **Rerank is not in the request path.** The pipeline is the product's core
   loop; search is how a user finds what the pipeline produced. Spending the
   shared daily generation budget on search would starve the thing search exists
   to serve. The measurement is committed so the decision can be revisited
   against a number rather than re-argued.

The `Retriever` interface stays the seam. Switching the shipped approach is a
provider binding in `articles.module.ts`, not a rewrite — `HybridRetriever`
takes its two sides as constructor arguments and carries no `@Injectable()`
precisely so the wiring must name them explicitly.

## Alternatives Considered

### Alternative A: Ship Approach B alone (pgvector only)

- **Pros:** 30x faster (1.1 ms against 33 ms). One query instead of two. No
  fusion code, no weights to defend, no FTS index to keep in step with the
  predicate. 0.007 MRR behind C, which is inside the margin a 48-query corpus
  can resolve.
- **Cons:** Loses `pending list`, and that failure class is structural. It also
  makes search depend entirely on the embedding write path: an article whose
  chunks failed to embed becomes unfindable, whereas FTS indexes the stored
  Markdown directly. Hides a latency cost the benchmark does not show — every
  query needs an embedding API round trip first, which FTS does not.
- **Why not:** the saving is 32 ms on a user-initiated search, well under the
  threshold where a person notices. The loss is a whole query class and a
  single point of failure on the write path.

### Alternative B: Ship Approach A+ alone (FTS in OR mode)

- **Pros:** No embedding infrastructure in the read path, no write-path
  embedding cost, no model dependency, no vector column to migrate. 1.000 MRR on
  keyword queries. Simplest thing that could work.
- **Cons:** Paraphrase MRR 0.541 and R@10 0.882 — materially worse on the
  traffic KnowVault is most likely to receive, since a reader searching their
  own library is often reaching for a concept whose exact wording they have
  forgotten. The GIN index is nearly idle in this mode, so the simplicity does
  not even buy speed: 37 ms.
- **Why not:** the embeddings already exist for the concept graph (Phase 4) and
  the chunk embeddings for the pipeline. Declining to use them to serve the
  weakest retriever would be a decision to be worse for free.

### Alternative C: Ship C + rerank on every search

- **Pros:** The best retrieval measured — MRR 0.979, keyword MRR 1.000, R@1
  0.844 — and stable across three runs. Fixes the single query that motivates
  hybrid in the first place, taking `q-kw-02` from rank 7 to rank 1.
- **Cons:** $0.00225 and 883 ms per search, and a hard ceiling of roughly 500
  searches per day **shared with the pipeline**. Thirty searches would cost the
  processing of fifteen articles. It also adds a failure mode the SQL path does
  not have: 3 of 144 calls returned a non-permutation, absorbed only because the
  fallback keeps the baseline order.
- **Why not:** the quota. Not the quality, not the latency, and the ADR should
  be read as deferring it rather than rejecting it.

### Alternative D: Route by query shape — rerank only paraphrase-looking queries

- **Pros:** An oracle that skips reranking on keyword queries reached MRR 0.972
  with the article-head excerpt, so routing has real headroom. Would cut rerank
  volume by roughly 40%.
- **Cons:** Needs a classifier that does not exist, and with nearest-chunk
  excerpts the premise evaporated — rerank no longer hurts keyword queries at
  all (MRR 1.000), so there is nothing to route away from. Building the
  classifier would now be solving a problem the excerpt fix already solved.
- **Why not:** the measurement that motivated it was a harness artifact. Worth
  recording so the idea is not re-derived from the same stale number.

### Alternative E: Keep `mode: 'all'` for FTS and let the vector side cover recall

- **Pros:** Preserves the GIN index's 1.6 ms p50. The fused result would still
  find paraphrase matches through the vector side.
- **Cons:** Reduces the lexical side to near-nothing on 20 of 48 queries, which
  is most of what it was fused in to provide. The weighted configuration was
  fitted with OR mode on both sides; `all` mode would make `[1, 4]` meaningless
  without re-measuring.
- **Why not:** it optimises the part of the latency budget that does not matter
  by disabling the signal that does.

### Why we chose what we chose

Approach B is the better engineering answer _for this corpus_, and the write-up
says so under "Recommendation per context". The decision goes to C because the
two retrievers fail on classes that do not overlap, the failure B exhibits is
the one this product most needs to get right, and the cost of carrying both is
32 ms on an action the user initiated and waits for. Carrying a second retriever
is cheap; discovering at a thousand articles that exact-token search was never
wired in is not.

The reranker is excluded for a reason that is written down and has a number
attached, so turning it on later is a quota conversation rather than a new
investigation.

## Consequences

**Easier**

- Switching the shipped retriever is a module binding. All four live behind the
  same interface, and the benchmark measures that interface.
- Turning rerank on is a wiring change plus a quota decision; the prompt, the
  excerpt strategy and the numbers are already committed.
- Adding a new approach means a new `Retriever` and one benchmark variant.

**Harder**

- Two queries per search, so two things can be slow and two can fail. `count`
  delegates to the semantic side, which bounds the union rather than measuring
  it — pagination past the fused depth is approximate.
- The FTS predicate and the GIN expression index must stay byte-identical or the
  planner silently stops using the index. Prisma cannot model an expression
  index, so `prisma migrate dev` will generate a `DROP INDEX` for
  `Article_fts_idx` unless every generated migration is checked.
- Search now depends on the embedding write path for half its quality. An
  article whose chunks are unembedded is served by the lexical side alone.
- The weights `[1, 4]` are fitted on the same 48 queries they are evaluated on.
  Any corpus change invalidates them, and nothing currently detects that.

**Committed to**

- Keeping the benchmark runnable: it is now the only thing that would catch a
  retrieval regression, since there is no production relevance signal.
- Re-measuring before changing the weights, k, the chunking, or the embedding
  model — chunking and the model both move the vector space.
- Revisiting ANN with either pgvector iterative scans or a denormalised `userId`
  on `ArticleChunk` when the corpus is large enough for the index to be chosen.
- Repeated runs for any future claim that involves a model in the loop. Two
  runs of one identical rerank configuration differed by 0.019 MRR, which is
  wider than the gaps this ADR relies on; SQL-only rankings reproduce exactly.

## References

- [`docs/explorations/01-search.md`](../explorations/01-search.md) — the full
  exploration, per-query data, limitations
- ADR-0017 — generation model and the ~500 RPD quota bounding the rerank decision
- ADR-0004 — `gemini-embedding-001` as the embedding provider
- ADR-0006 — the repository pattern the retrievers sit alongside
- PRD Section 6.7 — the search API this decision implements
- `apps/api/src/common/retrieval/` — `retriever.ts`, `fts.retriever.ts`,
  `vector.retriever.ts`, `rrf.ts`, `hybrid.retriever.ts`
- `docs/explorations/data/01-search-{fts,fts-plus,vector,hybrid,rerank}.json`
- Cormack, Clarke, Büttcher (2009), _Reciprocal Rank Fusion outperforms
  Condorcet and individual Rank Learning Methods_
