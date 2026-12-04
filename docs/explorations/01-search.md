# Exploration 1: Search Architecture

**Status:** Complete (Phase 6, PR 1–5)
**Decision:** [ADR-0018](../adr/0018-search-architecture.md)
**Reports:** `docs/explorations/data/01-search-*.json`

Three approaches to retrieval — lexical, semantic, and their fusion — plus an
LLM reranker on top of the best of them, each measured against the same judged
corpus and the same metrics.

---

## What was measured

**Corpus.** 48 generated articles (`apps/api/test/benchmark/corpus.json`), in 8
clusters of 6 deliberately confusable neighbours — six index types, six caching
strategies, six consistency mechanisms, and so on. The clustering is the point:
a corpus of 48 unrelated articles would make top-k trivially correct, and every
approach would score near 1.000.

**Queries.** 48 hand-judged queries (`queries.json`), in three kinds:

| Kind       | n   | Example                                      | What it tests                               |
| ---------- | --- | -------------------------------------------- | ------------------------------------------- |
| keyword    | 19  | `pending list`, `TinyLFU`                    | exact rare-token matching                   |
| paraphrase | 17  | `table enormous rows arrive date order`      | semantic matching with no shared vocabulary |
| mixed      | 12  | `snapshot isolation anomalies in PostgreSQL` | both at once                                |

Every article is judged relevant for at least one query, and
`judgedAgainstArticleCount` makes the suite throw if the corpus grows without
the judgements being revisited.

**Metrics.** Recall@{1,5,10}, MRR and nDCG@10 over binary relevance, each
implemented in `apps/api/src/common/retrieval/metrics.ts` with its own unit
tests. The cases that make a metric lie — an empty relevant set, a duplicate id
in the ranking — throw rather than scoring zero.

**Harness.** `apps/api/test/benchmark/search-benchmark.int-spec.ts`, against a
real `pgvector/pgvector:pg16` container via Testcontainers. Every approach runs
in one process against one seeded database, so the variants are comparable to
each other rather than across commits. Chunk and query embeddings are committed
(`embeddings.json`), so the benchmark measures SQL and never calls the
embedding API.

Every approach sits behind one interface:

```ts
export interface Retriever {
  readonly name: string;
  retrieve(params: RetrievalParams): Promise<RetrievalHit[]>;
  count(params: RetrievalParams): Promise<number>;
}
```

That seam exists so the benchmark measures the code that ships. A benchmark
holding its own copy of the SQL would be measuring something nobody runs.

---

## Approaches implemented

### Approach A — PostgreSQL full-text search

**Implementation:** `fts.retriever.ts`, `mode: 'all'` (PR 1)

```sql
WHERE to_tsvector('english', title || ' ' || content)
      @@ plainto_tsquery('english', $1)
ORDER BY ts_rank(...) DESC
```

| MRR   | R@1   | R@5   | R@10  | nDCG@10 | empty     | p50     | p95     |
| ----- | ----- | ----- | ----- | ------- | --------- | ------- | ------- |
| 0.552 | 0.458 | 0.521 | 0.521 | 0.522   | **20/48** | 41.0 ms | 49.0 ms |

Per kind (MRR / R@10): keyword **1.000 / 1.000**, paraphrase **0.000 / 0.000**,
mixed 0.625 / 0.500.

**Worked well for:** exact terms. Every one of the 19 keyword queries returns
its relevant article at rank 1. For a query like `TinyLFU` or `pending list`,
lexical search is not merely adequate — it is the only approach in this
exploration that was correct on the first attempt.

**Struggled with:** everything else, and in a way the aggregate hides. MRR
0.552 looks like a mediocre retriever. It is not: 16 of 17 paraphrase queries
returned **zero rows**. `plainto_tsquery` conjoins every term with `&`, so
`table enormous rows arrive date order` demands all six lexemes in one
document. That is a query-parser failure, not a semantic one.

This is why `emptyResults` is in the report. An average over zeros is a number
that reads like partial success and means total failure, and the ranking
metrics could not see the difference.

### Approach A+ — GIN index, and OR semantics

**Implementation:** `20261202000000_article_fts_gin_index`, `mode: 'any'` (PR 2)

Two independent changes, measured as two variables so each is attributable.

**The index.** A GIN expression index matching the query predicate exactly:

```sql
CREATE INDEX "Article_fts_idx" ON "Article"
  USING GIN (to_tsvector('english', title || ' ' || content));
```

| variant           | MRR   | R@10  | empty | p50        | p95     |
| ----------------- | ----- | ----- | ----- | ---------- | ------- |
| A — AND, no index | 0.552 | 0.521 | 20/48 | 41.0 ms    | 49.0 ms |
| A+ — AND, GIN     | 0.552 | 0.521 | 20/48 | **1.6 ms** | 41.5 ms |

Every ranking digit is identical, which is the proof that the index changed
latency and nothing else. p50 fell 25x. p95 barely moved, so the tail is not an
index problem.

**The query mode.** The plan recorded in the debt register was to swap
`plainto_tsquery` for `websearch_to_tsquery`. That plan was wrong, and checking
it cost one throwaway container:

```
# websearch_to_tsquery('english', 'table enormous rows arrive date order')
'tabl' & 'enorm' & 'row' & 'arriv' & 'date' & 'order'
# plainto_tsquery('english', 'table enormous rows arrive date order')
'tabl' & 'enorm' & 'row' & 'arriv' & 'date' & 'order'
```

Byte-identical. `websearch_to_tsquery` adds `"quoted phrases"`, `or` and
`-negation` and never raises a syntax error, but for plain prose it conjoins
exactly like `plainto_tsquery`. Shipping it would have measured nothing.

The real fix flips the operator on the parsed output:

```ts
Prisma.sql`replace(websearch_to_tsquery('english', ${query})::text, '&', '|')::tsquery`;
```

Parsing and escaping still go through `websearch_to_tsquery`, so the input
stays parameterised; only the connective changes. Phrase operators survive
(`'index' <2> 'scan' | 'huge'`), and an all-stopword query still yields an
empty tsquery rather than an error.

| variant       | MRR       | R@1   | R@10      | nDCG@10 | empty | p50     | p95     |
| ------------- | --------- | ----- | --------- | ------- | ----- | ------- | ------- |
| A+ — AND, GIN | 0.552     | 0.458 | 0.521     | 0.522   | 20/48 | 1.6 ms  | 41.5 ms |
| A+ — OR, GIN  | **0.837** | 0.656 | **0.958** | 0.851   | **0** | 37.1 ms | 48.9 ms |

Per kind (MRR / R@10): keyword 1.000 / 1.000, paraphrase **0.541 / 0.882**,
mixed **1.000 / 1.000**.

Paraphrase recall went from nothing to 0.882 with no embeddings involved. Half
of what looked like a semantic gap was a parser bug.

**The index becomes nearly worthless in OR mode** — p50 37.1 ms against 1.6 ms —
because almost every row matches at least one lexeme, so the bitmap scan
degenerates. The index is therefore a trade-off, not a win: it is valuable for
conjunctive queries and close to free in disjunctive ones.

### Approach B — pgvector semantic search

**Implementation:** `vector.retriever.ts`, `gemini-embedding-001` at 768
dimensions (PR 3)

```sql
WITH q AS (SELECT $1::vector AS v)
SELECT a.id, 1 - MIN(c.embedding <=> (SELECT v FROM q)) AS score
FROM "ArticleChunk" c JOIN "Article" a ON a.id = c."articleId"
WHERE a."userId" = $2 AND c.embedding IS NOT NULL
GROUP BY a.id ORDER BY score DESC
```

Scoring is chunk-level and reduced to the article with `1 - MIN(distance)`, so a
long article does not win by having more chances to match.

| variant    | MRR   | R@1   | R@5   | R@10  | nDCG@10 | p50     | p95     |
| ---------- | ----- | ----- | ----- | ----- | ------- | ------- | ------- |
| exact      | 0.927 | 0.792 | 0.979 | 0.979 | 0.936   | 1.07 ms | 1.48 ms |
| ANN (HNSW) | 0.927 | 0.792 | 0.979 | 0.979 | 0.936   | 1.13 ms | 1.48 ms |

Per kind (MRR / R@10): keyword 0.947 / 0.947, paraphrase **0.922 / 1.000**,
mixed 0.903 / 1.000.

**Worked well for:** paraphrase, as expected, but also almost everything else.
It beats the best lexical variant on every aggregate metric while being 35x
faster, because the vector index is irrelevant at this size and the whole table
fits in memory.

**Struggled with:** rare exact tokens. `q-kw-02 "pending list"` — the name
PostgreSQL gives GIN's unmerged insert buffer — misses entirely. The phrase is
two common English words whose embedding lands nowhere near an article about
index internals, while FTS finds it immediately. One query of 48, and the one
that matters most for the argument that follows.

**Two findings from this approach are worth more than its score:**

_The query vector must be bound once._ The first measurement said ANN was
slower than exact — 11.0 ms against 6.2 ms. `EXPLAIN (ANALYZE)` disagreed:

```
Execution Time: 0.366 ms   (exact)
Execution Time: 0.491 ms   (ann)
```

A two-order-of-magnitude gap between server time and measured time is not a
property of ANN. The ANN query interpolated the 768-float literal in two
places, and PostgreSQL re-parsed it per row. Hoisting it into
`WITH q AS (SELECT $1::vector AS v)` took both branches to 1.0 ms with
byte-identical rankings. No number from the first version was published.

_HNSW is unused, and the report says so._ Both plans are a `Seq Scan` over
`ArticleChunk` at 112 rows, where the sequential scan costs 23 — the planner
would not choose the index even for a query shaped to permit it. `exact` and
`ann` are consequently indistinguishable. The index ships for the production
scale target; nothing in this repository proves it works.

There is also a correctness constraint hiding in the ANN variant. HNSW only
serves `ORDER BY embedding <=> v LIMIT k` directly on the table, and the join
to `Article` pushes the sort above the scan. Removing the join would restore
the index and let another user's chunks consume the candidate budget — a
cross-user data leak, not a tuning choice.

### Approach C — hybrid with weighted Reciprocal Rank Fusion

**Implementation:** `rrf.ts`, `hybrid.retriever.ts` (PR 4)

```
score(d) = Σᵢ wᵢ / (k + rankᵢ(d))
```

RRF reads ranks, not scores, so `ts_rank` and cosine distance never need a
shared scale — which is the whole reason it is the standard fusion for
lexical + semantic. k = 60 is the Cormack et al. (2009) default. Both sides are
retrieved at `depth = max(3 × limit, 30)` and fused.

| variant               | MRR       | R@1       | R@5       | R@10      | nDCG@10   | p50     | p95     |
| --------------------- | --------- | --------- | --------- | --------- | --------- | ------- | ------- |
| B — exact (reference) | 0.927     | 0.792     | 0.979     | 0.979     | 0.936     | 1.1 ms  | 1.5 ms  |
| k=60                  | 0.915     | 0.771     | 0.979     | **1.000** | 0.933     | 39.8 ms | 52.1 ms |
| k=10                  | 0.922     | 0.771     | **1.000** | 1.000     | 0.939     | 33.1 ms | 45.0 ms |
| k=10, w 1:2           | 0.917     | 0.750     | **1.000** | 1.000     | 0.936     | 31.6 ms | 44.0 ms |
| **k=10, w 1:4**       | **0.934** | **0.792** | 0.979     | **1.000** | **0.945** | 33.2 ms | 45.5 ms |

**Unweighted fusion is worse than pure vector.** 0.915 against 0.927. The
per-query data says why:

```
q-pp-10  B rank 1  →  hybrid rank 5
q-pp-08  B rank 3  →  hybrid rank 8
```

At depth 30 the lexical side still returns the correct article around rank 25,
contributing `1/(60+25)`, while articles it ranked highly for containing a
stray lexeme like `date` contribute `1/61`. RRF cannot distinguish "rank 25
because relevant" from "rank 25 because it shares one common word", so OR-mode
noise actively demotes correct results.

**Weighting the semantic side 4x fixes it.** The lexical list keeps its
_presence_ signal — the thing that rescues `pending list` — and loses most of
its _ordering_ signal, which is what was doing the damage. Per kind for w 1:4
(MRR / R@10): keyword 0.955 / 1.000, paraphrase 0.931 / 1.000, mixed 0.903 /
1.000. That is at or above Approach B on every aggregate metric and every query
kind.

**The margin is one query wide.** `hybrid-k10-w1:4` beats B on recall by
exactly `q-kw-02` (B misses it; C puts it at rank 7) and on MRR by 0.007. It
costs 33 ms against 1.1 ms, all of it the FTS side. At 48 articles that is a
thin result, and the ADR has to argue it rather than point at the table.

### Rerank — Gemini over the fused top 10

**Implementation:** `rerank-results.v1.ts`, `scripts/benchmark-rerank.ts` (PR 5)

Approach C reaches R@10 = 1.000 with MRR 0.934, which means the candidate set is
already perfect and all remaining headroom is ordering inside the top 10 —
exactly the shape a reranker addresses.

Candidates are presented as `[1]..[10]` with a title and an excerpt. **The
labels are opaque on purpose:** this corpus uses slug-derived ids, so
`art-gin-index` in a prompt about GIN indexes would hand the model the answer
and inflate every number measured with it.

Two excerpt strategies, three runs each, 288 generation calls. Mean ± sample
standard deviation:

|                                    | MRR              | R@1              | nDCG@10          | keyword MRR      | $/search | p50    | invalid |
| ---------------------------------- | ---------------- | ---------------- | ---------------- | ---------------- | -------- | ------ | ------- |
| C — k=10, w 1:4                    | 0.934            | 0.792            | 0.945            | 0.955            | 0        | 33 ms  | —       |
| + rerank, article head (300 chars) | 0.951 ±0.008     | 0.826 ±0.012     | 0.955 ±0.006     | 0.902 ±0.019     | $0.00035 | 611 ms | 0/144   |
| **+ rerank, nearest chunk**        | **0.979 ±0.000** | **0.844 ±0.000** | **0.975 ±0.001** | **1.000 ±0.000** | $0.00225 | 850 ms | 3/144   |

**The excerpt decides the outcome.** The first version sent the first 300
characters of each article and appeared to damage keyword queries, dropping
their MRR from 0.955 to 0.902. That was a defect in the harness, not a property
of reranking:

```
art-cdn-edge-cache   "TinyLFU"        at offset 2115 of 7981
art-gin-index        "pending list"   at offset 2624 of 7814
art-redis-eviction   "TinyLFU"        never appears
```

Both decisive terms sit outside the window, so the model ranked on topical
plausibility instead of evidence — and promoted `art-redis-eviction` for
`TinyLFU`, an article that does not contain the term. Sending the chunk the
vector side actually scored (argmax cosine, which the retriever already
computes) raises keyword MRR to **1.000**, and `q-kw-02 "pending list"` goes
from rank 7 to **rank 1**. The reranker fixes the single query that justified
hybrid over pure vector in the first place.

**`temperature: 0` is not deterministic, and where that matters depends on the
prompt.** Across three runs the reranker returned a different order for 44 of
48 queries with the nearest chunk and 40 of 48 with the article head — the model
is equally unstable either way. What differs is where the instability lands:

- _nearest chunk:_ the first relevant document holds the same rank in all three
  runs. MRR, R@1 and keyword MRR have stdev 0.000; only nDCG@10 moves, by
  ±0.001. The reshuffling happens below the position that decides the metric.
- _article head:_ the model is guessing at rank 1. `q-kw-18` alternates between
  rank 1 and rank 9 across runs, and keyword MRR carries a stdev of **0.019** —
  wider than the k=10-to-w1:4 gap (0.012) and wider than the C-over-B gap
  (0.007).

So "one run is enough" is a claim about the quality of evidence in the prompt,
not about the model. A/A+/B/C rankings reproduce digit for digit because they
are pure SQL; only the reranked numbers need repeated runs. (Latency does not
reproduce to the digit even for SQL: the A+ index measurement read 43.4 → 1.7 ms
in PR 2 and 41.0 → 1.6 ms when re-measured in PR 4.)

**A 7,000-token prompt returns malformed output more often.** The nearest-chunk
variant produced something that is not a permutation on 3 of 144 calls
(`q-pp-05` twice, `q-pp-12` once) against 0 of 144 for the short prompt.
Outputs were 43–54 tokens, so nothing was truncated. The fallback keeps the
baseline order _and still counts the query_, so the reported gain includes the
reranker's own failures — excluding those rows would have measured the reranker
only on the queries where it worked. Both affected queries already had their
relevant document at rank 1, so the metric absorbed it; that is luck, not
design.

---

## Trade-off matrix

| Criterion         | A (FTS AND)          | A+ (FTS OR)       | B (vector)                 | C (hybrid)         | C + rerank     |
| ----------------- | -------------------- | ----------------- | -------------------------- | ------------------ | -------------- |
| MRR               | 0.552                | 0.837             | 0.927                      | 0.934              | 0.979          |
| R@10              | 0.521                | 0.958             | 0.979                      | 1.000              | 1.000          |
| Empty results     | 20/48                | 0                 | 0                          | 0                  | 0              |
| p50 latency       | 41 ms                | 37 ms             | **1.1 ms**                 | 33 ms              | 883 ms         |
| Marginal cost     | 0                    | 0                 | 0                          | 0                  | $0.00225       |
| Daily ceiling     | none                 | none              | none                       | none               | ~500 searches  |
| Rare exact tokens | **best**             | **best**          | weakest                    | good               | **best**       |
| Paraphrase        | unusable             | weak              | good                       | **best**           | **best**       |
| Moving parts      | 1 query              | 1 query + index   | 1 query + embedder         | 2 queries + fusion | + a model call |
| Reproducible      | exact                | exact             | exact                      | exact              | ranking only   |
| Index needed      | GIN (helps AND only) | GIN (nearly idle) | HNSW (unused at this size) | both               | —              |
| Write-path cost   | none                 | none              | embed every chunk          | embed every chunk  | —              |

---

## Recommendation per context

**For KnowVault as specified (one user's personal library, free tier,
sub-second search): Approach C, `hybrid-k10-w1:4`, with the lexical side in OR
mode and the vector side in exact mode.** Reasoning and the alternatives in
[ADR-0018](../adr/0018-search-architecture.md).

**If the corpus were a few hundred articles and latency budget were tight:
Approach B alone.** It is 30x faster for 0.007 MRR less, and its one failure
mode — rare exact tokens — can be mitigated far more cheaply than by running a
second retriever, for example by routing quoted queries to FTS.

**If the queries were known to be mostly keyword lookups: Approach A+ in OR
mode alone.** It scores 1.000 MRR on keyword queries with no embedding
infrastructure, no write-path cost, and no model dependency. Vector search earns
nothing on that traffic.

**If a paid quota existed: C + rerank with nearest-chunk excerpts.** It is the
best retrieval in this exploration by a margin wider than the noise, and 883 ms
is still inside the latency a user tolerates for a search they typed.

**Rerank is a quota decision, not a quality one.** At $0.00225 and one
generation call per search out of ~500 a day shared with the article pipeline's
two calls per article, running it on every search would starve the pipeline —
and the pipeline is the product's core loop while search is a way to find what
the pipeline produced.

---

## What these numbers do not establish

1. **The corpus is synthetic and uniform.** 48 articles generated by one model
   in one session, so vocabulary, length and register are far more consistent
   than a real reading list. 6 of the 48 carry no `##` headings because
   Flash-Lite ignored that instruction, which makes their chunking coarser than
   the rest.
2. **48 articles is not a scale test.** Both indexes are irrelevant at this
   size: the GIN index helps only in AND mode, and HNSW is never chosen. Every
   latency figure here is "the whole table fits in memory" latency.
3. **The RRF weights are fitted to the test set.** `[1, 4]` beat `[1, 1]` and
   `[1, 2]` on these 48 judged queries and on nothing else. With one judged
   corpus there is no held-out split, so treat the weight as a starting point,
   not a measured optimum.
4. **Vector latency excludes the query-embedding call.** The benchmark reads a
   committed query vector; production must embed the query first, which is a
   network round trip FTS does not have. Approach B's 1.1 ms is the SQL, not
   the user-visible latency.
5. **`taskType` is unused.** `gemini-embedding-001` accepts
   `RETRIEVAL_DOCUMENT` and `RETRIEVAL_QUERY`; chunks and queries are embedded
   identically. Asymmetric embedding is a known, unmeasured upside, and
   adopting it moves the vector space, so every stored `Concept.embedding` from
   Phase 4 would need a backfill first.
6. **Only one reranker prompt and one model were measured.** `rerank-results.v1`
   on `gemini-3.5-flash-lite`, three runs. No prompt iteration, no second
   model, no measurement of how the gain scales with candidate count.
7. **Relevance is binary and judged by one person.** Graded relevance would
   change nDCG, and a second judge would change the query set.

---

## Lessons

**Measure the failure, not just the score.** Approach A's MRR of 0.552 reads
like a mediocre retriever. Its actual behaviour was returning nothing at all
for a third of the query set. The ranking metrics averaged those zeros into a
respectable-looking number, and `emptyResults` had to be added before the report
described reality.

**Verify the claim that the work depends on.** The planned A+ fix was in the
debt register, agreed and about to be implemented. One throwaway PostgreSQL
container showed it would have changed nothing. The cheapest thing in this
exploration was checking the assumption; the most expensive would have been
shipping on it.

**Separate the variables or the measurement cannot attribute anything.** A+ was
two changes. Measuring them together would have produced "A+ is better" and no
knowledge. Measured apart, the index is attributable to latency only — proven by
the ranking digits being identical — and OR mode to ranking only.

**Distrust your own harness before you trust a finding about a system.** "ANN is
slower than exact" is a plausible claim about small datasets, and it was wrong:
a 0.37 ms server execution time against 11.0 ms measured was a harness bug,
not a property of HNSW. `EXPLAIN (ANALYZE)` is what distinguished them, and the
same instinct applied later to the rerank keyword regression — also the harness.

**The cheapest fix is often not a different algorithm.** When hybrid came in
below pure vector, the available moves were an LLM reranker (money, latency,
quota) or a weight (nothing). The weight recovered more than the gap. Reaching
for the model first would have bought a worse result at a real price.

**With an LLM in the loop, a single run is an anecdote.** Two runs of an
identical configuration differed by 0.019 MRR — more than the differences being
ranked. Three runs revealed the useful part: the instability is constant, but
with real evidence in the prompt it lands below the rank that decides the
metric. That distinction is invisible at n=1.

**Prompt cost and prompt quality are not a trade-off here.** The 300-character
excerpt was 9x cheaper and actively wrong — it made the model guess. The
expensive prompt was the correct one, so "optimise the prompt size" would have
been optimising the defect.

---

## References

- ADR-0018 — the resulting decision
- ADR-0017 — the generation model this exploration runs on, and the quota that
  bounds the rerank decision
- ADR-0004 — why `gemini-embedding-001` provides the embeddings
- PRD Section 6.7 (search API), Section 4.2 (schema)
- Cormack, Clarke, Büttcher (2009), _Reciprocal Rank Fusion outperforms Condorcet
  and individual Rank Learning Methods_
- `apps/api/src/common/retrieval/` — all four retrievers, the metrics and RRF
- `apps/api/test/benchmark/` — corpus, queries, embeddings, harness
- `docs/explorations/data/01-search-{fts,fts-plus,vector,hybrid,rerank}.json`
