# Skills Evidence Mapping

> **Purpose:** This document maps each engineering skill claimed in my CV and portfolio to specific evidence in this codebase. If you're a recruiter or engineer evaluating my work, this is your guide to "show me the code."
>
> **Status:** Living document. Updated as features are implemented.
> **Last updated:** [Will be updated each phase]

---

## How to read this document

For each skill, you'll find:

- **Evidence locations** — Specific files, folders, or commits
- **What to look for** — Concrete things demonstrating the skill
- **Related documents** — ADRs, postmortems, or explorations that elaborate

If a skill is listed but evidence shows "⏳ Planned for Phase X", that means I'm being honest about what isn't built yet rather than overclaiming.

---

## Category 1: Backend Engineering

### Skill: Domain-Driven Design (DDD)

**Status:** ✅ Evidenced (Phase 1; expanded Phase 4 — repository pattern + aggregate <-> persistence mapping)

**Evidence locations:**

- `apps/api/src/domain/` — Pure domain layer with no framework dependencies
- `apps/api/src/domain/article/article.entity.ts` — Aggregate root with invariants and domain events
- `apps/api/src/domain/review/sm2.service.ts` — Domain service with pure business logic
- `apps/api/src/domain/review/review.entity.ts` — Aggregate that delegates to the SM-2 domain service and queues child ReviewAttempts
- `apps/api/src/domain/review/review.repository.ts` — Repository interface with ownership baked into signatures (Review -> Question -> Article -> userId)
- `apps/api/src/domain/shared/domain-event.ts` — Domain event infrastructure
- `apps/api/src/domain/article/article.repository.ts` — Repository interface + DI token (port; lives in domain)
- `apps/api/src/infrastructure/persistence/prisma-article.repository.ts` — Adapter with toDomain/toPersistence mappers
- `apps/api/src/domain/concept/` — ConceptLink invariants, LinkRelation VO
- `apps/api/src/domain/note/note.entity.ts` — invariants the schema cannot express: content non-empty after trim, and a note on a highlight must name its article
- `apps/api/src/domain/note/note.repository.ts` — `NoteSaveResult` union so permission and uniqueness failures stay distinct (ADR-0013)
- `apps/api/src/domain/note/note-tag.ts` + `note.entity.ts` — the three-state tag provenance (`USER_CREATED`, `AI_SUGGESTED`, `USER_CONFIRMED`) kept in the entity rather than inferred in a service, argued in ADR-0016
- `apps/api/src/domain/highlight/highlight-range.vo.ts` — half-open interval value object; the overlap rule exists in exactly one place
- `apps/api/src/domain/highlight/highlight.entity.ts` — invariants split by what the entity can know: it owns `text.length === range.length`, exposes `matchesContent()` and `overlaps()` as predicates, and leaves the decisions to the caller

**What to look for:**

- `article.entity.ts` — `markAsProcessing()` throws if not PENDING (invariant enforcement)
- `pullEvents()` pattern — clears array after return (prevents double-dispatch)
- `Article.create()` vs `Article.reconstitute()` — new (computes derived fields, emits event) vs rebuild-from-DB (trusts data, no event)
- `prisma-article.repository.ts` mappers — the only place that knows both entity and Prisma shapes (anti-corruption boundary)
- `article-status.vo.ts` — static singletons, private constructor, equality by value
- Zero `@Injectable()` decorators in `apps/api/src/domain/` (verified)
- Zero Prisma imports in `apps/api/src/domain/` (verified)
- `note.entity.ts` `replaceConcepts()` — `conceptIds` is the complete set, and provenance is sticky: a concept the AI suggested becomes `USER_CONFIRMED` when kept and is deleted when left out, so confirmation and rejection are the same operation and suggestion precision stays measurable from the rows
- `note.entity.ts` `suggestConcepts()` — a separate method rather than a loop over `tag()`, because `tag()` upgrades a tag's source and would therefore let a suggestion overwrite a concept the user chose themselves
- `note.entity.ts` `tags` getter returns a copy — the entity's collection cannot be mutated from outside
- `highlight-color.ts` is a plain union with a type guard, not a class, while `article-status.vo.ts` is a class — behaviour decides the shape: `ArticleStatus.isPending()` guards a transition, a colour only has to be a member of a set
- `highlight.entity.ts` deliberately does **not** check "no overlap": that invariant spans a set the entity does not hold, so it is enforced at the repository boundary and the deviation is argued in ADR-0015

**Related ADRs:**

- `docs/adr/0001-initial-stack-choices.md` — Stack rationale including NestJS (DDD-friendly module system)
- `docs/adr/0003-vitest-over-jest.md` — Testing framework for domain layer tests
- `docs/adr/0006-repository-pattern.md` — Exploration 4-B: direct Prisma → repository, CQRS-lite split
- `docs/adr/0013-cross-aggregate-reference-validation.md` — foreign ids in a request body confirmed at the repository boundary before any write
- `docs/adr/0015-highlight-anchoring.md` — why the overlap invariant sits at the repository boundary rather than on an `Article` aggregate

---

### Skill: REST API Design with NestJS

**Status:** ✅ Evidenced (Phase 1)

**Evidence locations:**

- `apps/api/src/modules/` — Feature modules organized by domain
- `apps/api/src/modules/articles/articles.controller.ts` — Example RESTful controller
- `apps/api/src/modules/reviews/reviews.controller.ts` — Spaced-repetition queue + attempt endpoints
- `apps/api/src/common/decorators/current-user.decorator.ts` — Custom decorator
- `apps/api/src/common/filters/http-exception.filter.ts` — Global exception handling
- `apps/api/src/common/pipes/validation.pipe.ts` — Input validation

**What to look for:**

- Consistent REST conventions (GET/POST/PATCH/DELETE)
- Thin controllers, business logic in services
- DTOs with class-validator at every endpoint
- Global ValidationPipe with whitelist + forbidNonWhitelisted
- HTTP status codes used correctly
- Error responses formatted consistently
- userId always from JWT via @CurrentUser() — never from request body.
- `ts_headline` defaults to `StartSel=<b>`, `StopSel=</b>`, which returns HTML assembled from user content; notes and articles are rendered as markdown, so the markers were changed to `«` and `»` and composed from exported constants so the options string cannot drift from them (ADR-0020)
- A response field is dropped when it cannot be computed honestly: `total` is absent from a search result because fusion has no total, and `hasMore` takes its place (ADR-0018). The unsearched list keeps `total`, where it is a real count
- `SEARCH_RETRIEVER` is a token bound by factory, not a class injected by type — the shipped retriever is a composition of three objects, so the wiring has to name its parts
- `/api/search` distinguishes three states a REST response usually blurs: a type with results, a type searched with no results (`{ results: [], hasMore: false }`), and a type not searched at all (key absent)
- `POST /reviews/:questionId/evaluate` is a POST that writes nothing. It is not idempotent — it spends AI quota and logs a call — but it commits no domain state, because two endpoints that both advanced the schedule meant one recall could be graded twice (ADR-0014 D4)
- The queue response stopped exposing raw SM-2 state when the preview replaced it. Returning both would have let a client compute a schedule two ways and disagree with the server
- `SearchQueryDto.q` caps at 200 characters because `websearch_to_tsquery` parses whatever it is handed and `ts_headline` then rescans every matched document against it. Finding that bound missing on the older `ListArticlesQueryDto.search` is how it got into the debt list

---

### Skill: Authentication & JWT Implementation

**Status:** ✅ Evidenced (Phase 1)

**Evidence locations:**

- `apps/api/src/modules/auth/` — Auth module
- `apps/api/src/modules/auth/auth.service.ts` — Login, register, refresh logic
- `apps/api/src/modules/auth/strategies/jwt.strategy.ts` — Passport strategy
- `apps/api/src/common/guards/jwt-auth.guard.ts` — Global guard

**What to look for:**

- Dual token system (access + refresh)
- Refresh token rotation (each use invalidates old token)
- Refresh tokens hashed in database, not stored plaintext
- HttpOnly cookies for refresh tokens
- bcrypt with 12 salt rounds
- Generic 401 messages (no info leak about user existence)
- Tests covering refresh rotation edge cases

**Related ADRs:**

- `docs/adr/0007-jwt-vs-session-auth.md` ⏳ — Auth strategy decision (planned)

---

### Skill: Background Job Processing with BullMQ

**Status:** 🟡 Partially evidenced (Phase 2 — Approach A + B implemented; BullMQ in Phase 7)

**Evidence locations (Phase 2):**

- `apps/api/src/modules/articles/articles.service.ts` — Approach A (sync) in git history, Approach B (fire-and-forget) current
- `apps/api/src/modules/articles/article-processor.service.ts` — 5-stage processing pipeline

**Evidence locations (after Phase 7):**

- `apps/api/src/modules/jobs/` — All queue processors
- `apps/api/src/infrastructure/queue/` — BullMQ setup
- `apps/api/src/modules/jobs/article-processing.processor.ts` — Main pipeline
- `docs/runbooks/queue-operations.md` — Operational guide ⏳

**What to look for:**

- Exponential backoff retry strategies
- Dead letter queue for failed jobs
- Job progress tracking with `updateProgress()`
- Worker concurrency control
- Idempotency keys for at-least-once delivery
- BullMQ board integration for monitoring

**Multi-perspective evidence:**

- `docs/explorations/02-background-processing.md` ⏳ — Sync vs fire-and-forget vs BullMQ comparison
- Git history showing evolution across phases

---

### Skill: Database Design & Optimization (PostgreSQL)

**Status:** 🟡 Partially evidenced (Phase 1 — schema + migrations; Phase 6 PR 2 — first measured index win; optimization in Phase 9)

**Evidence locations:**

- `apps/api/prisma/schema.prisma` — Complete schema with indexes
- `apps/api/prisma/migrations/` — Migration history showing schema evolution
- `apps/api/prisma/migrations/20261202000000_article_fts_gin_index/migration.sql` — GIN expression index whose expression matches the `FtsRetriever` predicate exactly, which is the condition for the planner to use it at all. Measured p50 43.4 ms → 1.7 ms at 48 articles; p95 52.3 ms → 42.4 ms, so the tail is explicitly not fixed. Hand-written because Prisma cannot model an expression index, and `migrate dev` will try to drop it
- `apps/api/src/infrastructure/persistence/prisma-article.repository.ts` — Repository pattern (Exploration 4-B); CQRS-lite: commands via repo, list/FTS reads via direct Prisma
- `docs/performance/database-benchmarks.md` ⏳ — Before/after query optimization
- `prisma-concept.repository.ts` — co-occurrence self-join with parameterized $queryRaw, read-time derived edges (ADR-0009)
- `prisma-concept.repository.ts` `deleteOrphaned()` — referential-garbage predicate across five relations; `AI_SUGGESTED` links excluded from liveness so AI-linked orphan cycles are collectable (ADR-0012)
- `apps/api/scripts/backfill-article-markdown.ts`, `cleanup-orphan-concepts.ts` — data-repair scripts with `--dry-run`, written to preserve what cascades would have destroyed
- `docs/runbook.md` — cascade map and the pre-delete check for SM-2 progress

**What to look for:**

- Composite indexes on `(userId, timestampField)` patterns
- Strategic use of `select` to avoid over-fetching
- Eager loading with `include` to prevent N+1
- Use of `findUnique` over `findFirst` where appropriate
- Migration safety (backward compatible, no destructive changes)
- pgvector extension for semantic search
- Materialized views for analytics aggregations
- Cascade design reasoned about deliberately: `Concept` intentionally does not
  cascade from `Article` (concepts are user-scoped and shared), which is what
  creates orphans and why a sweep exists rather than a cascade rule
- `Note.articleId` as `SetNull` so a note outlives the article it was taken on —
  the reason `articleCount === 0` is the wrong orphan predicate

**Related ADRs:**

- `docs/adr/0010-indexing-strategy.md` ⏳ — Index decisions with EXPLAIN data
- `docs/adr/0015-materialized-views.md` ⏳ — When to use materialized views
- `docs/adr/0002-local-development-strategy.md` — Migration safety workflow (dev → test → main)
- `docs/adr/0011-article-content-as-markdown.md` — stored-format defect found by measuring real rows, and its four downstream consumers
- `docs/adr/0012-orphan-concept-cleanup.md` — orphan predicate, reference cycles, delete-time sweep vs periodic job vs read-time filter

---

## Category 2: AI & Machine Learning Engineering

### Skill: RAG (Retrieval-Augmented Generation)

**Status:** ⭐ Strong evidence (Phase 6 PR 1-6 — lexical, vector, hybrid and LLM rerank each measured on the same judged corpus, then the measured winner wired into the request path)

**Evidence locations:**

- `apps/api/src/modules/ai/` — Complete AI module
- `apps/api/src/modules/ai/providers/` — Provider abstractions
- `apps/api/src/modules/articles/article-chunking.service.ts` — Chunking strategy
- `apps/api/src/common/retrieval/retriever.ts` — the seam: `name`, `retrieve`, `count`. A benchmark holding its own copy of the SQL would measure code nobody runs
- `apps/api/src/common/retrieval/fts.retriever.ts` — Approach A behind that interface, lifted out of `ArticlesService`
- `apps/api/src/common/retrieval/metrics.ts` — Recall@k, MRR and nDCG@k over binary relevance; IDCG capped at `min(|relevant|, k)`, throws on an empty relevant set and on duplicate ids
- `apps/api/src/common/retrieval/metrics.spec.ts` — the metrics have their own unit tests, because a benchmark whose scoring is wrong is worse than no benchmark
- `apps/api/test/benchmark/corpus.json` — 48 articles in 8 clusters of 6 deliberately confusable neighbours, so top-k is discriminative rather than merely topical
- `apps/api/test/benchmark/queries.json` — 48 hand-judged queries (19 keyword, 17 paraphrase, 12 mixed), every article judged relevant by at least one
- `docs/explorations/data/01-search-fts.json` — the Approach A numbers
- `docs/explorations/data/01-search-fts-plus.json` — Approach A+ as three variants measured in one run, so the index and the query-mode change are attributable separately
- `apps/api/src/common/retrieval/fts.retriever.ts` — `mode: 'all' | 'any'`; the `any` branch flips the implicit AND on `websearch_to_tsquery`'s parsed output rather than building a tsquery from the raw input, which keeps it escaped and parameterised
- `apps/api/scripts/generate-benchmark-embeddings.ts` + `apps/api/test/benchmark/embeddings.json` — 112 chunk vectors and 48 query vectors committed, so the benchmark measures SQL and never calls the embedding API
- `apps/api/src/common/retrieval/vector.retriever.ts` — Approach B, `mode: 'exact' | 'ann'`; both branches hoist the query vector into `WITH q AS (SELECT $vector::vector AS v)` so a 768-float literal is bound once instead of re-parsed per row
- `apps/api/src/common/retrieval/rrf.ts` — Reciprocal Rank Fusion as a pure function, `score(d) = Σ wᵢ/(k + rankᵢ(d))`, with per-list weights
- `apps/api/src/common/retrieval/rrf.spec.ts` — unit tests plus fast-check properties: scores descend, the result does not depend on the order the lists are passed in, every score is bounded by `lists.length / (k + 1)`, and promoting an id never lowers its score
- `apps/api/src/common/retrieval/hybrid.retriever.ts` — Approach C, composing the two retrievers at `depth = max(3 × limit, 30)` and fusing their ranks
- `apps/api/src/modules/ai/prompt-templates/rerank-results.v1.ts` — the reranker prompt, returning a permutation of opaque candidate labels
- `apps/api/scripts/benchmark-rerank.ts` — the rerank measurement: two excerpt strategies, three runs each, resumable on `<run>:<queryId>` because 288 calls on a free tier will meet a 429
- `docs/explorations/data/01-search-vector.json` — Approach B as exact and ANN, carrying the `EXPLAIN (ANALYZE)` plans with the vector literal redacted
- `docs/explorations/data/01-search-hybrid.json` — four RRF configurations measured in one run
- `docs/explorations/data/01-search-rerank.json` — 288 rerank calls: 2 excerpt strategies × 3 runs × 48 queries
- `apps/api/src/modules/articles/articles.module.ts` — the binding that ships the measured configuration: `HybridRetriever(FtsRetriever 'any', VectorRetriever 'exact', k=10, [1, 4])` behind a `SEARCH_RETRIEVER` token, so changing approach is a provider factory rather than a rewrite
- `apps/api/src/modules/articles/articles.service.ts` — `searchArticles`: requests one row past the page to answer `hasMore`, then reapplies the fused ranking that `findMany` does not preserve
- `apps/api/src/modules/articles/articles-search.int-spec.ts` — the wired retriever against real PostgreSQL: fusion, user isolation, and the fail-open path
- `docs/explorations/01-search.md` — the full exploration: five approaches, trade-off matrix, recommendation per context, seven stated limitations
- `docs/adr/0018-search-architecture.md` — the decision, including why it is not the one the table alone would make
- `apps/api/src/modules/search/search.service.ts` — `/api/search` across all three types, grouped per type rather than fused. A type that was not requested is absent from the response, not empty: an empty array would claim it was searched
- `apps/api/src/common/retrieval/fts-highlighter.ts` — `ts_headline` excerpts, deliberately outside the `Retriever` interface because its cost scales with document length rather than corpus size
- `docs/adr/0020-search-endpoint-shape.md` — why cross-type fusion was refused, including what RRF degenerates into when the lists are disjoint

**What to look for:**

- The metrics are implemented, not imported, and the edge cases that make a metric lie are the ones that throw
- Ids derive from the slug (`art-<slug>`) and not `cuid()`, because relevance judgements point at them and have to survive a reseed
- `searchFTS` reapplies the retriever's ranking after `findMany`, which does not preserve `ts_rank` order — covered by a test written for exactly that, since the set would be right and only the ranking wrong
- The first measurement is read honestly: keyword MRR 1.000 against paraphrase 0.000, with 16 of 17 paraphrase queries returning zero rows, is diagnosed as `plainto_tsquery` conjoining every term with AND — a query-parser failure, not a semantic one, so it had to be fixed before vector search could be credited with the difference
- The planned fix was wrong and the commit history says so. `websearch_to_tsquery` produces output byte-identical to `plainto_tsquery` for plain prose (verified against PostgreSQL 16), so swapping to it would have measured nothing. OR semantics took paraphrase R@10 from 0.000 to 0.882 and empty results from 20/48 to 0/48 with no embeddings involved
- `emptyResults` was added to the report because Approach A's actual failure — 20 of 48 queries returning nothing at all — is invisible in MRR, which averages those zeros into a respectable-looking 0.552
- The index is reported as a trade-off, not a win: it is near-worthless in `any` mode (p50 36.5 ms against 1.7 ms) because almost every row matches one lexeme, so production is deliberately left on `all` until the Exploration 1 ADR decides
- Semantic chunking strategy (not naive character splits)
- Reciprocal Rank Fusion for result merging — rank-based, so `ts_rank` and cosine never need a shared scale; k=60 is the Cormack et al. default and k=10 measured better on this corpus
- A measured number is only as good as the harness: "ANN is slower than exact" was never published, because `EXPLAIN (ANALYZE)` reported 0.37 ms server time against 11.0 ms measured. The query vector was inlined twice and paid for per row; binding it once took both branches to 1.0 ms with byte-identical rankings
- Unweighted RRF scores _below_ pure vector (MRR 0.915 against 0.927). Down-weighting the lexical side to a quarter keeps FTS's presence signal — the thing that rescues `pending list` — while discarding most of its ordering signal, which is noise in OR mode: MRR 0.934
- Approach C's advantage over B is stated at its real size: one query of 48 on recall plus 0.007 MRR, bought with 33 ms against 1.1 ms
- Rerank candidates are labelled `[1]..[10]` rather than by id, because an id like `art-gin-index` contains the answer and would inflate every number measured with it
- The rerank excerpt is the chunk the retriever actually scored, not the first 300 characters of the article. With the article head, keyword MRR fell to 0.902 — the decisive terms sit at offsets 2115 and 2624, outside the window, so the model ranked on plausibility; with the nearest chunk it is 1.000 and `q-kw-02` goes from rank 7 to rank 1
- `temperature: 0` is not deterministic: 44 of 48 queries come back in a different order across three runs. What the nearest chunk changes is where that instability lands — the first relevant document holds its rank, so MRR stdev is 0.000, while the article head gives keyword MRR a stdev of 0.019, wider than the differences being ranked
- A 7,000-token prompt returns a non-permutation on 3 of 144 calls against 0 of 144 for the short one; the fallback keeps the baseline order and still counts the query, so the reported gain includes the reranker's own failures
- Context injection into LLM prompts with citations ⏳
- The endpoint deviates from PRD 6.7 (`SearchResult[]`) on purpose, and the ADR argues it rather than quietly complying: with disjoint lists every document appears in exactly one input list, so RRF has no agreement term and reduces to "interleave by rank, weighted by type" — the weights would be the entire ranking, chosen by taste
- `SearchModule` imports `ArticlesModule` for `SEARCH_RETRIEVER` instead of building a second article retriever, so the endpoint cannot drift from the configuration Exploration 1 measured
- Notes and concepts get FTS only, and the ADR says plainly that this is unmeasured for them: there is no judged corpus for either, so "FTS is enough here" is a claim about effort, not about quality
- Fusion fails open. The semantic side embeds the query over HTTP first, so `Promise.allSettled` lets a 429 there degrade search to lexical instead of failing the request; both sides down throws an `AggregateError`. A degraded search logs a warning, because silent degradation makes a half-broken search look healthy
- The response contract followed the retrieval architecture rather than resisting it: a fused search has no meaningful total, since cosine scores every embedded article, so `total` was replaced by `hasMore`. Keeping it would have rendered the whole library count for every query
- The integration fixture seeds another user’s article with an embedding **identical to the query vector**, so a missing `userId` filter puts it at rank 1 and the test fails. A random fixture would pass with the filter removed — and this is the same trap ADR-0018 cites for refusing ANN mode

**Multi-perspective evidence:**

- `docs/explorations/01-search.md` — A, A+, B, C and rerank measured on one corpus, with the trade-off matrix, a recommendation per context (Approach B is named the better answer _for this corpus_), and what the numbers do not establish

---

### Skill: Vector Search (pgvector)

**Status:** 🟡 Partially evidenced (Phase 4 — concept similarity; Phase 5 — text-to-concept suggestion; Phase 6 PR 3 — article semantic search measured against lexical retrieval). Index configuration is still unevidenced, deliberately: see below

**Evidence locations:**

- `apps/api/prisma/schema.prisma` — Vector columns with `vector(768)` type
- `apps/api/src/common/retrieval/vector.retriever.ts` — article semantic search: chunk-level `<=>` reduced to an article score with `1 - MIN(distance)`, so a long article does not win by having more chunks
- `apps/api/prisma/migrations/20261202120000_article_chunk_hnsw_index/migration.sql` — HNSW over `vector_cosine_ops`, hand-written because Prisma cannot model an index on an `Unsupported` column
- `apps/api/prisma/migrations/` — Migration adding pgvector extension
- `docs/explorations/data/01-search-vector.json` — exact and ANN measured side by side, with both query plans committed
- `findGraph` semantic edges — all-pairs pgvector similarity above a threshold, added only for pairs co-occurrence misses, so the graph shows what the semantic layer adds
- `prisma-concept.repository.ts` `findNearestToVector()` — arbitrary-text-to-concept ranking: the query vector is a parameter, so the repository stays free of any AI dependency
- `apps/api/src/modules/notes/note-concept-suggester.service.ts` — the note side of that query: embed, rank the note article's concepts first, widen only when that returns nothing

**What to look for:**

- pgvector extension enabled correctly
- Use of `<=>` operator for cosine distance
- The HNSW index exists and is provably unused: both Approach B plans are a `Seq Scan` at 112 chunks, where a sequential scan costs 23, so the planner would not pick it even for a query shaped to allow it. `exact` and `ann` are therefore indistinguishable (p50 1.0 ms each). The index ships for the production scale target and the report says plainly that nothing here proves it works — `Concept.embedding` still has no index at all
- ANN cannot be filtered by `userId` and keep the index: HNSW only serves `ORDER BY embedding <=> v LIMIT k` directly on the table, and the join to `Article` pushes the sort above the scan. Dropping the join would let another user's chunks consume the candidate budget, which is a correctness bug rather than a tuning choice — the classic ANN-with-filter problem, recorded instead of papered over
- The query vector is bound once in a CTE, never interpolated into a row expression; the measured difference was 11.0 ms against 1.0 ms for identical rankings
- `articles-search.int-spec.ts` proves the `userId` filter holds against an embedding identical to the query vector, which is the only way to tell a working filter from an absent one
- `Note.embedding` is declared and never written by any code path, so note search is lexical because the vectors do not exist, not because semantic search lost a measurement. Recorded as a decision to make rather than a gap to paper over (ADR-0020)
- `taskType` is unused: `gemini-embedding-001` accepts `RETRIEVAL_DOCUMENT` and `RETRIEVAL_QUERY`, chunks and queries are embedded identically, and adopting it would move the vector space and force a backfill of every stored `Concept.embedding`
- Matryoshka truncation to 768 dimensions leaves vectors off unit norm (~0.575); harmless here only because `<=>` is scale-invariant
- Embedding dimension matched to model (768 for `gemini-embedding-001`)
- Query patterns: WHERE userId AND ORDER BY embedding distance
- Cache hit ratio tracking for embeddings
- `findNearestToVector` builds its optional article filter with `Prisma.sql` / `Prisma.empty`, not string concatenation, so a conditional clause in a raw query stays fully parameterised
- `MAX_VECTOR_DISTANCE = 0.32` is shared with the graph's semantic edges — one definition of "semantically close", with the coupling stated in ADR-0016 rather than left implicit
- The suggester never creates a concept, so vector search cannot introduce near-duplicate rows the graph would then draw as two nodes a very short edge apart

---

### Skill: Prompt Engineering & Versioning

**Status:** 🟡 Partially evidenced

**Evidence locations:**

- `apps/api/src/modules/ai/prompt-templates/` — All prompts as versioned code
- `apps/api/src/modules/ai/prompt-templates/extract-concept.v1.ts`
- `apps/api/src/modules/ai/prompt-templates/extract-concept.v2.ts` — Iteration after evaluation
- `apps/api/src/modules/ai/evaluation/` — AI quality evaluation framework
- `apps/api/src/modules/ai/prompt-templates/evaluate-answer.v1.ts` — Grades a free-text answer to an SM-2 quality; `parseResponse` strips fences, rounds, and clamps to 0-5 (untrusted LLM output containment)
- `apps/api/src/modules/ai/prompt-templates/rerank-results.v1.ts` — reorders retrieved results; the template returns labels and leaves the permutation check to the caller, which is the only party that knows how many candidates were sent

**What to look for:**

- Prompts stored as code with version tracking
- Each version preserved (no in-place edits)
- Structured prompt templates with system/user separation
- Few-shot examples in advanced prompts
- JSON schema enforcement for structured outputs
- Output parsers handling LLM response variations
- Identifiers are kept out of a prompt when they carry the answer: rerank candidates are numbered, because `art-gin-index` in a prompt about GIN indexes is a leak, not an input
- The same prompt measured three times gives three different orders, so a prompt change worth under ~0.02 MRR cannot be distinguished from run-to-run noise without repeated runs
- Evaluation framework comparing prompt versions

**Related explorations:**

- `docs/explorations/03-ai-quality.md` ⏳ — Quality evaluation across prompt versions

---

### Skill: AI Cost Optimization

**Status:** 🟡 Partially evidenced, peaks at Phase 8

**Evidence locations:**

- `apps/api/src/modules/ai/cost-tracking/` ⏳
- `apps/api/src/modules/ai/providers/caching-embedding.provider.ts` — a persistent cache in front of the embedding provider, keyed on `sha256(exact text) + model`. Written up in ADR-0019, which opens by stating that it saves no money: `GeminiEmbeddingProvider` returns `costUsd: 0` because embeddings are free tier, so what repetition costs is request quota and user-visible latency
- `apps/api/src/infrastructure/persistence/prisma-embedding-cache.store.ts` — the store behind it; `get` is one `UPDATE … RETURNING` so recording the hit costs no extra round trip, which is what makes the hit rate measurable at all
- `apps/api/src/modules/ai/cache/` ⏳ — layered generation caching, Phase 8
- `docs/performance/ai-cost-benchmarks.md` ⏳
- `apps/api/src/modules/reviews/answer-evaluation.service.ts` — Every Gemini call logged to `AICallLog` (tokens, costUsd, latency, success) on both success and failure paths
- `docs/adr/0017-generation-model-gemini-3-5-flash-lite.md` — the free tier fell from the PRD's claimed 1500 req/day to 20, which sizes the problem: 2 generation calls per article and 1 per graded answer meant ~10 articles per day across all users
- `docs/explorations/data/01-search-rerank.json` — a feature priced before it shipped: reranking costs $0.00225 and 850 ms per search against $0 and 33 ms for SQL, on a quota of ~500 generation calls a day shared with the pipeline. The 0.046 MRR it buys is real and measured; whether it is affordable is a separate question, and the ADR answers it with these numbers rather than a guess

**What to look for:**

- Cost tracked per call in `AICallLog` table
- The correction worth reading: the cost constants carried `gemini-2.0-flash` prices while the code called `gemini-2.5-flash`, so every row before commit `ac51d62` understates cost ~4x on input and ~8x on output. There is no honest backfill, because the rows do not record which model answered — Exploration 3 takes its baseline from after that commit and says so
- Thinking tokens bill as output, so suppressing them is a cost decision and not a quality one (`ThinkingLevel.MINIMAL`; `thinkingBudget: -1` spent 244 thinking tokens on a 9-token prompt)
- Content hash for deduplication (same article URL → reuse processing)
- The scoping decision is the interesting part of ADR-0019: "cache embeddings" sounds like one decision but is two. `ArticleChunk.embedding` and `Concept.embedding` are already caches — a column on the aggregate that owns the text — so a second copy would write every chunk vector twice for a hit rate near zero. Only the transient callers (a search query, note-suggestion text) have nowhere to put a vector, and those are exactly the ones that repeat
- No TTL and no eviction, because the function is deterministic in `(text, model)` and the model name is part of the key: a model change is a different row, not a stale one. The honest cost is a table nobody is watching, recorded as such in the ADR
- The key is the exact text, deliberately unnormalised. A normaliser is a second place where two callers can disagree about what "the same text" means, and changing it later invalidates every vector already stored
- Response caching for common prompt patterns
- Batch processing where API supports it
- Token counting before sending requests
- Prompt size is a cost lever with a quality edge: the rerank excerpt had to grow from 300 characters to a full ~3,800-character chunk (805 to 7,059 input tokens, 6.4x) to stop the model guessing, so the cheaper prompt was also the wrong one
- Cost dashboards showing optimization impact

**Multi-perspective evidence:**

- `docs/explorations/03-ai-quality.md` ⏳ — Cost vs quality trade-offs documented

---

### Skill: Multi-Provider AI Architecture

**Status:** 🟡 Partially evidenced — the abstraction exists and is used, but only ever by one vendor. Second live provider in Phase 8 (Exploration 3)

**Evidence locations:**

- `apps/api/src/modules/ai/providers/ai-provider.interface.ts` — Provider abstraction
- `apps/api/src/modules/ai/providers/gemini.provider.ts` — Gemini implementation
- `apps/api/src/modules/ai/providers/gemini-embedding.provider.ts` — Gemini implementation
- `apps/api/src/modules/ai/ai-orchestrator.service.ts` — Routes calls per operation
- `docs/adr/0017-generation-model-gemini-3-5-flash-lite.md` — swapping the generation model touched one `MODEL` constant and no consumer, which is the abstraction doing its job

**What to look for:**

- Clean interface independent of any specific provider
- Consistent error handling across providers
- Cost tracking abstracted to provider level
- The interface is load-bearing in a second way: `CachingEmbeddingProvider` is a decorator, not a subclass or a service wrapper, so the cache is a provider like any other and consumers that inject `CACHED_EMBEDDING_PROVIDER` cannot tell. Two tokens for one vendor is what lets the pipeline keep the raw provider while search gets the cached one (ADR-0019)
- The honest gap: `openai.provider.ts` has zero references anywhere, so nothing proves a second vendor fits the interface. Until Exploration 3 wires one, "provider-agnostic" is a design claim, not a measured property
- The second honest gap: no integration test calls a provider against the live API. That is how `thinkingBudget: 0`, invalid on `gemini-3.5-flash-lite`, broke answer grading while the unit suite stayed green — every provider is mocked (ADR-0017)

---

## Category 3: Testing & Quality

### Skill: Property-Based Testing

**Status:** ✅ Evidenced (Phase 4 — SM-2 algorithm; expanded Phase 5 — highlight interval algebra, backend and frontend); knowledge graph traversals still ⏳ (later in Phase 4)

**Evidence locations:**

- `apps/api/src/domain/review/sm2.service.ts` — Pure SM-2 implementation under test
- `apps/api/src/domain/review/sm2.service.spec.ts` — 6 example-based + 11 property-based tests (fast-check), the last six covering `previewAll`
- `apps/api/src/domain/highlight/highlight-range.vo.spec.ts` — half-open interval algebra: overlap is symmetric, reflexive, and false for separated **or merely adjacent** ranges
- `apps/web/src/lib/markdown/highlight-segments.spec.ts` — splitting a text node at highlight boundaries always covers the node exactly, in order, with no empty segment
- `apps/api/src/common/retrieval/rrf.spec.ts` — rank fusion: scores descend, the result is independent of the order the ranked lists are passed in, every score lies in `(0, lists.length / (k + 1)]`, and promoting an id in one list never lowers its fused score
- `apps/api/src/domain/concept/knowledge-graph.service.spec.ts` ⏳ (later in Phase 4)

**What to look for:**

- Use of `fast-check` library
- Generators for domain types (quality 0-5, easiness 1.3-2.5, intervals, repetitions)
- 5 invariants asserted: interval ≥ 1; EF ≥ 1.3 floor; quality < 3 hard-resets interval & repetitions; quality ≥ 3 increments repetitions by 1; quality ≥ 4 never lowers EF
- Properties verified for all valid inputs (not just examples)
- Shrinking to minimal failing case when tests fail
- `highlight-range.vo.spec.ts` `arbDisjointPair` — the generator produces `gap === 0` regularly, so the adjacency boundary is sampled on purpose; changing the overlap predicate from `<` to `<=` turns it red
- `highlight-segments.spec.ts` — a property chosen so that a rendering bug cannot hide: if segments ever fail to tile the node, characters would be lost or duplicated on screen
- "contains implies overlaps" uses an `if` rather than `fc.pre`, because independently generated ranges rarely satisfy the premise and a precondition would discard nearly every sample
- `rrf.spec.ts` asserts order-independence, which is the property that makes fusion safe to parallelise — `Promise.all` over the two retrievers may resolve either way round
- The monotonicity property (promoting an id never lowers its score) is the one that would catch a sign error or an off-by-one in `k + index + 1`, which example-based tests on three ids would pass over
- `previewAll` is tested against `calculateSM2` rather than against expected numbers: a preview that disagrees with what grading actually does is worse than no preview, because the user picks a button on the strength of it
- One property asserts `easinessFactor + easinessDelta === easinessFactor` of the preview, exactly and not approximately. That is why the delta is returned raw instead of rounded — rounding in the domain would break the identity, and rounding is a presentation concern
- Another encodes a claim ADR-0014 Addendum 1 had to correct: for `repetitions` 0 and 1 every passing grade yields the _same_ interval, not merely a similar one, so the ease delta is all that distinguishes the passing buttons on a card’s first two reviews. The property fails the moment that stops being true

**Example property:**

```typescript
// Always-true property: SM-2 never produces interval < 1
fc.assert(
  fc.property(/* generators */, (input) => {
    expect(calculateSM2(input).interval).toBeGreaterThanOrEqual(1);
  })
);
```

---

### Skill: Integration Testing with Testcontainers

**Status:** ✅ Evidenced (Phase 6 PR 1 — PostgreSQL harness; Redis for queue tests still ⏳ Phase 7)

**Evidence locations:**

- `apps/api/test/integration-setup.ts` — one `pgvector/pgvector:pg16` container per run, started in Vitest `globalSetup` and handed to the suites via `TestProject.provide` / `inject`
- `apps/api/vitest.integration.config.ts` — `fileParallelism: false`, because one container means one shared database
- `apps/api/test/db.ts` — truncation between suites; table names come from `pg_tables`, which is why `$executeRawUnsafe` is correct here and nowhere else
- `apps/api/src/infrastructure/persistence/prisma.int-spec.ts` — repository SQL against real PostgreSQL
- `apps/api/test/benchmark/search-benchmark.int-spec.ts` — the Exploration 1 harness runs on the same container
- `apps/api/src/modules/articles/articles-search.int-spec.ts` — the shipped search path end to end: `HybridRetriever` over real SQL, then the same thing through `ArticlesService.findAll` with a Nest testing module
- `apps/api/src/infrastructure/persistence/prisma-embedding-cache.store.int-spec.ts` — the embedding cache against real PostgreSQL: the `UPDATE … RETURNING` hit path, upsert that preserves the hit counter, and 768 doubles round-tripping exactly
- `apps/api/src/common/retrieval/fts-highlighter.int-spec.ts` — `ts_headline` against real PostgreSQL: a term past any fixed prefix, the no-match fallback, a concept with `description: null`, and an id belonging to another user
- `apps/api/src/modules/search/search.int-spec.ts` — all three groups in one call over real SQL, plus cross-user isolation for each

**What to look for:**

- Real PostgreSQL with pgvector, not mocks — the image is chosen for the extension, so vector SQL is exercised rather than stubbed
- `globalSetup` over per-file setup: booting Postgres per file costs more than the tests
- The guards in `test/benchmark/seed.ts`: a judged article missing from the corpus throws, and so does a corpus whose article count no longer matches `judgedAgainstArticleCount` — a benchmark that silently shrinks its own query set reports better numbers than it earned
- Repository specs that still mock `$queryRaw` are listed as debt, not claimed as covered
- The search fixture uses vectors of the form `[s, 1-s, 0, …]`: cosine against the query is strictly increasing in `s`, so the ranking is decided by construction. Real embeddings would make the test fail when the model changes, which says nothing about the code; equal distances would leave the order to the planner
- The fixture carries eight filler articles because the first version of the test asserted the wrong thing. With three articles, an irrelevant document still sits at semantic rank 3, where `4/13` outweighs what the weight can discriminate — the filler reproduces the rank-20-to-48 tail the benchmark corpus has
- The cache fixture embeds `1/3` and `-0.1` on purpose: both are inexact in binary, so the assertion fails if the column is ever changed from `DOUBLE PRECISION[]` to `real[]`. A vector of round numbers would pass either way
- The highlighter fixture puts the decisive term in the last sentence of a long note and asserts the snippet does **not** contain the opening words. That is the PR 5 excerpt bug written as a regression test: a fixed prefix would have cut the term off

---

### Skill: E2E Testing with Playwright

**Status:** ⏳ Planned for Phase 4+

**Evidence locations:**

- `apps/web/e2e/` ⏳
- `apps/web/e2e/critical-flows/save-and-review.spec.ts` ⏳

**What to look for:**

- Page Object pattern for maintainability
- Tests focused on critical flows only (not exhaustive coverage)
- Visual regression where appropriate
- Network interception for AI calls (tests stable without spending API quota)
- Accessibility checks integrated

---

### Skill: Mutation Testing

**Status:** ⏳ Planned for Phase 5+

**Evidence locations:**

- `stryker.conf.json` ⏳
- `docs/performance/mutation-testing-report.md` ⏳

**What to look for:**

- Stryker configuration for domain layer
- Mutation score reports
- Tests improved after mutation testing revealed gaps
- Documented in commits: "test: improve coverage for X after mutation testing"

---

### Skill: AI Output Quality Evaluation

**Status:** ⏳ Deferred to Phase 8
**Note:** Deferred from Phase 2 — evaluation framework requires ground truth data
and at least one prompt iteration to compare. See `docs/explorations/03-ai-quality.md`.

**Evidence locations:**

- `apps/api/src/modules/ai/evaluation/` ⏳
- `apps/api/test/ai-quality/` ⏳ — Test set with ground truth
- `docs/explorations/03-ai-quality.md` ⏳

**What to look for:**

- Manual rating workflow for AI outputs
- Test set of articles with manually-labeled ideal outputs
- Automated regression testing for prompt changes
- LLM-as-judge evaluation for subjective qualities
- Quality metrics tracked over time per prompt version

---

## Category 4: Security

### Skill: OWASP Top 10 Application

**Status:** 🟡 Partially evidenced (baseline: rate limiting + security headers shipped; full audit in Phase 11)

**Evidence locations:**

- `docs/security/owasp-audit.md` ⏳ — Item-by-item verification
- `docs/security/threat-model.md` ⏳ — STRIDE analysis
- `apps/api/src/common/guards/` — Access control implementations
- `.github/workflows/security.yml` ⏳ — Automated scanning
- `apps/api/src/common/guards/user-throttler.guard.ts` — Per-user / per-IP rate limit tracker (A07)
- `apps/api/src/common/rate-limits.ts` — Declarative per-route limits (auth brute-force, AI quota)
- `apps/api/src/main.ts` — Helmet security headers + production-only `trust proxy` (A05)
- `apps/api/src/infrastructure/persistence/prisma-note.repository.ts` `referencesBelongToUser()` — foreign ids in a request body confirmed against the token user before any write; a cross-user `articleId` is rejected with 404, not 403, so the endpoint is not an enumeration oracle (A01, ADR-0013)
- `apps/api/src/modules/notes/notes.controller.spec.ts` — asserts `forbidNonWhitelisted` rejects a body carrying `userId` at the HTTP boundary (A01)
- `apps/api/src/infrastructure/persistence/prisma-highlight.repository.ts` — `Highlight` has no `userId`, so every read, write and delete joins through `article: { userId }`; the ownership check and the content needed to validate the anchor come from one query (A01)
- `apps/api/src/modules/highlights/article-highlights.controller.spec.ts` — asserts a body smuggling `userId` **or** `articleId` is rejected 400; `articleId` comes only from the path (A01)
- `apps/web/src/components/markdown/MarkdownContent.tsx` — `rehype-raw` deliberately absent so stored Markdown can never render raw HTML; the highlight plugin injects `mark`/`span` into the hast tree instead of into the content string (A03). Renamed from `ArticleContent` in Phase 5 PR 5 when notes started rendering through it — note bodies are typed by the user and stored unsanitised, so this is the path where the omission matters most

**What to look for (per OWASP item):**

| OWASP Item                     | Evidence                                                           |
| ------------------------------ | ------------------------------------------------------------------ |
| A01: Broken Access Control     | `IsOwnerGuard`, integration tests verifying user isolation         |
| A02: Cryptographic Failures    | bcrypt for passwords, JWT secrets in env, TLS enforcement          |
| A03: Injection                 | Prisma parameterized queries, XSS protection in markdown rendering |
| A04: Insecure Design           | Threat model docs, security ADRs                                   |
| A05: Security Misconfiguration | Helmet headers, CORS whitelist, secure cookie flags                |
| A06: Vulnerable Components     | Dependabot, npm audit in CI, Snyk integration                      |
| A07: Authentication Failures   | JWT rotation, rate limiting on auth, account lockout               |
| A08: Data Integrity Failures   | AI call logs immutable, audit trail for sensitive changes          |
| A09: Logging Failures          | Structured logging, PII redaction                                  |
| A10: SSRF                      | URL validation for article fetching, allowlist patterns            |

---

### Skill: Threat Modeling (STRIDE)

**Status:** ⏳ Planned for Phase 11

**Evidence locations:**

- `docs/security/threat-model-save-flow.md` ⏳
- `docs/security/threat-model-ai-processing.md` ⏳
- `docs/security/threat-model-extension.md` ⏳

**What to look for:**

- STRIDE applied to each major flow
- Specific threats identified, not generic
- Mitigations linked to code
- Risk assessment (likelihood × impact)
- Residual risks acknowledged

---

### Skill: AI-Specific Security (Prompt Injection)

**Status:** ⏳ Planned for Phase 11

**Evidence locations:**

- `apps/api/src/modules/ai/sanitization/` ⏳
- `docs/security/prompt-injection-mitigation.md` ⏳

**What to look for:**

- Input sanitization before sending to LLMs
- Output validation (LLM shouldn't be able to make unauthorized API calls via "ignore previous instructions" attacks)
- Prompt segregation (system vs user content clearly delimited)
- Tests with adversarial article content

---

## Category 5: Frontend Engineering

### Skill: Next.js App Router

**Status:** 🟡 Partially evidenced (Phase 1 — basic routes, i18n, auth flow)

**Evidence locations:**

- `apps/web/src/app/` — App Router pages
- `apps/web/src/app/(auth)/` — Public route group
- `apps/web/src/app/(dashboard)/` — Authenticated route group
- `apps/web/src/app/layout.tsx` — Root layout
- `apps/web/src/app/(dashboard)/dashboard/review/page.tsx` — client review flow with loading/error/empty/done states
- `apps/web/src/app/(dashboard)/dashboard/concepts/page.tsx` + `[id]/page.tsx` — list + dynamic-route detail (debounced search, parallel queries via useParams)
- `apps/web/src/app/(dashboard)/dashboard/concepts/graph/page.tsx` — graph route (static segment resolves ahead of `[id]` automatically)
- `apps/web/src/app/(dashboard)/dashboard/notes/page.tsx` — filter state read from the URL (`?articleId=`, `?conceptId=`) rather than held in React, so a filtered list is linkable from the concept and article pages

**What to look for:**

- Server Components by default, `'use client'` only when needed
- Route groups for layout separation
- Loading and error boundaries per route
- Metadata API for SEO
- Proper async patterns
- The notes page splits into a `Suspense` wrapper and an inner component because `useSearchParams()` fails the production build without a boundary — the URL is the filter's single source of truth, and the composer is hidden while a filter is active since a standalone note could not match one

---

### Skill: State Management Architecture

**Status:** 🟡 Partially evidenced (Exploration 5 — Approach B: TanStack Query server state + local UI state split, review flow)

**Evidence locations:**

- `apps/web/src/stores/auth-store.ts` — Zustand for auth state
- `apps/web/src/hooks/` — TanStack Query hooks for server state
- `apps/web/src/lib/api.ts` — Axios with auto-refresh interceptors
- `apps/web/src/hooks/useReviews.ts` — review queue (useQuery) + self-grade / AI grading (useMutation); page iterates a session snapshot via local useState (server-vs-local state split)
- `apps/web/src/components/reviews/ReviewCard.tsx` — small UI state machine; `key={reviewId}` resets card state per question
- `apps/web/src/hooks/useConcepts.ts` — debounced list query + dependent detail/related/similar queries (`enabled: !!id`)
- `apps/web/src/components/reviews/ReviewCard.spec.tsx` + `.../review/page.spec.tsx` — component + page tests (Vitest + Testing Library); mock hook/child to isolate logic state.
- `apps/web/src/components/concepts/graph-layout.spec.ts` — pure layout/edge-style functions extracted from the React Flow component
- `apps/web/src/lib/api.spec.ts` — axios interceptor: 401 → refresh → retry, and refresh-fail → clear + redirect (axios-mock-adapter)
- `apps/web/src/components/articles/HighlightableArticle.tsx` — ephemeral DOM-derived state (pending selection, open popover) kept in local `useState` while everything persisted goes through mutations; two server caches invalidated from one action because deleting a highlight also changes its note
- `apps/web/src/hooks/useHighlights.ts`, `apps/web/src/hooks/useNotes.ts` — mutation hooks whose invalidation keys are chosen from what the write actually changes, not from where it was called
- `apps/web/src/components/notes/NoteConceptTags.tsx` — chip state is a local draft of a server set; the mutation sends the whole set, and the component is remounted from the refetched tags rather than reconciling them
- `apps/web/src/components/notes/NoteCard.tsx` — `draft: string | null` is both the edit buffer and the "is editing" flag, so the invalid state `editing && draft === null` cannot be represented; the draft is filled on the Edit click rather than from a prop, which is why this component needs no remount key
- `apps/web/src/components/notes/NoteComposer.tsx` — the draft survives a failed mutation; clearing happens in `onSuccess`, never optimistically

**What to look for:**

- Clear separation: server state (TanStack Query) vs client state (Zustand) vs local state (useState)
- Query keys following consistent patterns
- Mutations with proper cache invalidation
- Optimistic updates where UX benefits
- Auto-refresh of access tokens on 401
- `useDeleteHighlight` invalidates `['notes']` as well as the article: `Note.highlightId` is `SetNull`, so a note the user never touched changes shape
- `useNotes` invalidates the whole `['notes']` prefix rather than one filtered key, because the same note appears in several differently filtered lists
- `HighlightPopover` is remounted with `key={active.id}` — the honest fix for state initialised from a prop, instead of syncing it in an effect
- `HighlightPopover` measures itself in `useLayoutEffect` to stay inside the viewport instead of estimating its height, and closes on a `mousedown` listener at the window — React's `stopPropagation` does not reach a natively registered listener, so the toolbar and dialog are excluded by role instead
- `NoteConceptTags` uses the same fix with a derived key (`id:source` of every tag), so a saved change to the tag set remounts the draft instead of leaving it stale — the key is the data, not an id, because the id does not change when the tags do

**Multi-perspective evidence:**

- `docs/explorations/05-frontend-state.md` ⏳ — Comparison of state management approaches

---

### Skill: Design System

**Status:** ⏳ Planned for Phase 10

**Evidence locations:**

- `apps/web/src/components/ui/` ⏳ — Base primitives
- `apps/web/.storybook/` ⏳ — Storybook configuration
- `apps/web/src/styles/tokens.css` ⏳ — Design tokens
- `docs/explorations/05-frontend-state.md` ⏳ — Final approach documentation

**What to look for:**

- Design tokens (colors, spacing, typography) as CSS variables
- Reusable primitives (Button, Input, Card, Modal)
- Storybook documentation for each component
- Variants and states documented
- Accessibility built-in (keyboard, ARIA, focus management)
- Dark mode support

---

### Skill: Browser Extension Development (Manifest V3)

**Status:** ✅ Evidenced (Phase 3)

**Evidence locations:**

- `apps/extension/public/manifest.json` — Manifest V3 config
- `apps/extension/src/shared/messages.ts` — Type-safe discriminated union message contracts
- `apps/extension/src/shared/api-client.ts` — Auth token management via chrome.storage.session
- `apps/extension/src/background/service-worker.ts` — Orchestrates save flow, owns auth state
- `apps/extension/src/content/content-script.ts` — DOM extraction with Readability.js, document clone pattern
- `apps/extension/src/popup/App.tsx` — Popup UI with login form + save flow + duplicate detection
- `docs/adr/0005-browser-extension-architecture.md` — Architecture rationale

**What to look for:**

- Manifest V3 compliance — `service_worker` (not `background.page`), `"type": "module"`
- `document.cloneNode(true)` before Readability — prevents page mutation
- `return true` in content script listener — keeps async message channel open
- `chrome.storage.session` for token — not localStorage (inaccessible in service worker)
- Discriminated union in `messages.ts` — TypeScript narrows payload per message type
- 3 separate execution contexts with single responsibility each

---

## Category 6: DevOps & Production Engineering

### Skill: CI/CD with GitHub Actions

**Status:** 🟡 Partially evidenced (Phase 1 — test job added, prisma generate step, cross-platform lockfile)

**Evidence locations:**

- `.github/workflows/ci.yml` — Parallel typecheck/lint jobs, build gated on both passing
- `.github/workflows/security.yml` ⏳ — Security scanning
- `.github/workflows/deploy.yml` ⏳ — Deploy on merge

**What to look for:**

- Parallel jobs (typecheck, lint) with build depending on both — `needs: [typecheck, lint]`
- pnpm caching via `actions/setup-node` cache option
- Node version read from `.nvmrc` (single source of truth)
- `--frozen-lockfile` for reproducible CI installs
- Matrix builds for multiple Node versions ⏳
- Coverage uploaded to Codecov ⏳
- Deploy gates ⏳
- pnpm.json for cross-platform supportedArchitectures (win32 + linux x64)

---

### Skill: Monorepo Management (pnpm workspaces)

**Status:** 🟡 Partially evidenced (Phase 0 — foundation complete; cross-package imports evidenced in Phase 1+)

**Evidence locations:**

- `pnpm-workspace.yaml` — Workspace config + `allowBuilds` for approved packages
- Root `package.json` — Cross-workspace scripts (`--recursive`, `--filter`, `--parallel`)
- `packages/shared/` — Internal package referenced via `workspace:*` protocol
- `packages/eslint-config/` — Shared ESLint config consumed by both apps
- `tsconfig.base.json` — Shared TypeScript config inherited by all apps
- `.gitattributes` — Line ending normalization across workspace

**What to look for:**

- `pnpm-workspace.yaml` with `allowBuilds` entries (pnpm security model)
- `workspace:*` protocol in `apps/api/package.json` and `apps/web/package.json`
- `tsconfig.json` per app extends `../../tsconfig.base.json` — single source of truth for strict settings
- ESLint shared config package (`@knowvault/eslint-config`) consumed across apps

---

### Skill: Containerization & Deployment

**Status:** ⏳ Phase 0 (Dockerfile.api planned for Phase 12 — Polish)

**Evidence locations:**

- `infra/docker/Dockerfile.api` ⏳ — Multi-stage production image for Render deployment
- `apps/api/test/setup/testcontainers.ts` ⏳ — Integration test container management

**What to look for:**

- Multi-stage Dockerfile for production (build stage → runtime stage)
- Layer caching optimization in production image
- Non-root user in production images (security baseline)
- Health check endpoints
- Testcontainers setup for integration tests (PostgreSQL + Redis ephemeral containers)
- Explicit absence of docker-compose.yml for dev databases (cloud-first per ADR-0002)

**Related ADRs:**

- `docs/adr/0002-local-development-strategy.md` — Why Docker is NOT used for local dev databases

---

### Skill: Database Branching Workflows (Neon)

**Status:** ⏳ Phase 0 setup → 🟡 Partially evidenced after Phase 0 (ADR + setup done, ongoing throughout project)

**Evidence locations:**

- `docs/adr/0002-local-development-strategy.md` — Decision rationale for cloud-first dev
- `apps/api/.env.example` ⏳ — Per-branch connection string patterns (DATABASE_URL vs DIRECT_DATABASE_URL)
- `README.md` — Neon branch setup instructions (Getting Started section)
- `.github/workflows/ci.yml` ⏳ — CI uses `test` branch connection strings
- `apps/api/prisma/migrations/20261204000000_embedding_cache/migration.sql` — hand-written SQL applied with `prisma migrate deploy`, because `prisma migrate dev` cannot run against this dev branch at all (below)

**What to look for:**

- Three-branch strategy: `main` (production), `dev` (local dev), `test` (CI)
- Distinction between pooled URL (PgBouncer, runtime) vs direct URL (migrations only)
- Migration safety workflow: run against `dev` first, validate, then `test`, then `main`
- Never running untested migrations against production `main` branch
- Neon branching as isolation mechanism (replacing Docker volume resets)
- The failure worth reading: `prisma migrate dev` reports ``Drift detected: [*] Changed the `vector` extension`` and offers to reset the schema. The dev branch has pgvector 0.8.1 installed while Neon now reports 0.8.7 as the default available version, so the shadow database replays `CREATE EXTENSION IF NOT EXISTS "vector"` from the init migration, gets 0.8.7 and compares it against 0.8.1. Accepting the reset would have dropped the 48-article judged corpus Exploration 1 measures against
- The procedure that replaced it: hand-write the migration SQL, apply it with `prisma migrate deploy` (no shadow database, no drift check), then prove the result with `prisma migrate diff --from-schema-datasource --to-schema-datamodel`. An empty diff for the new table is the evidence the hand-written SQL matches what Prisma would have generated
- That same diff still prints `DROP INDEX "ArticleChunk_embedding_hnsw_idx"`, because Prisma cannot model an index on an `Unsupported("vector(768)")` column. Piping its output into a migration would silently delete the HNSW index — the drift report is a diagnostic here, never a source of SQL

**Related ADRs:**

- `docs/adr/0002-local-development-strategy.md` — Full rationale and alternatives considered

---

### Skill: Observability (when triggered)

**Status:** ⏳ OPTIONAL — Phase 12 if triggered by genuine need

**Evidence locations (if implemented):**

- `apps/api/src/common/logger/` ⏳ — Pino structured logging
- `apps/api/src/instrumentation.ts` ⏳ — OpenTelemetry setup
- `docs/runbooks/debugging-with-traces.md` ⏳

**What to look for:**

- Structured JSON logs (Pino)
- Correlation IDs for request tracing
- Sentry for error tracking with context
- OpenTelemetry for distributed traces (if implemented)
- Metrics exposed (Prometheus format)

**Note:** This skill is marked optional and only implemented if a real need emerges during the project. The decision will be documented in an ADR.

---

## Category 7: Architecture & Documentation

### Skill: Architecture Decision Records (ADRs)

**Status:** ⭐ Strong evidence (20 ADRs: stack choices, local dev strategy, Vitest over Jest, Gemini embeddings, extension architecture, repository pattern, AI answer evaluation, rate limiting strategy, derived co-occurrence edges, concept similarity vector, markdown content format, orphan concept cleanup, cross-aggregate reference validation, gamification layer, highlight anchoring, note-concept tagging, generation model move, search architecture, embedding cache, search endpoint shape)

**Evidence locations:**

- `docs/adr/0001-initial-stack-choices.md` — Full stack rationale with alternatives rejected
- `docs/adr/0002-local-development-strategy.md` — Hybrid cloud/Docker dev strategy
- `docs/adr/0003-vitest-over-jest.md` — Testing framework decision with ESM rationale
- `docs/adr/0004-gemini-embeddings-over-openai.md` — Gemini-only AI decision (no OpenAI billing required)
- `docs/adr/0005-browser-extension-architecture.md` — MV3 architecture decision, 3 execution contexts rationale
- `docs/adr/0006-repository-pattern.md` — Exploration 4-B: repository vs direct Prisma, honest Deferred-scope section
- `docs/adr/0007-ai-answer-evaluation.md` — AI grading alongside self-grading; honest Deferred section (rate limiting gap, provider usage limitation)
- `docs/adr/0008-rate-limiting-strategy.md` — Per-user vs per-IP keys; honest limitations (fixed window, in-memory store, per-route buckets)
- `docs/adr/0009-derived-vs-persisted-graph-edges.md` — Co-occurrence edges derived at read time vs persisted links; zero-backfill trade-off, user links override derived edges
- `docs/adr/0010-concept-similarity-co-occurrence-vs-vector.md` — A/B: statistical vs semantic relatedness; revises ADR-0009 (derive vector at read time, don't persist)
- `docs/adr/0011-article-content-as-markdown.md` — stored-format defect found by measuring real rows, with the four downstream consumers it was already breaking
- `docs/adr/0012-orphan-concept-cleanup.md` — referential garbage: the predicate, reference cycles, delete-time sweep vs periodic job vs read-time filter
- `docs/adr/0013-cross-aggregate-reference-validation.md` — foreign ids in a request body; why 404 and not 403
- `docs/adr/0014-gamification-layer.md` — reward layer over SM-2; three recommendations reversed by an audit of the real code
- `docs/adr/0015-highlight-anchoring.md` — anchoring in a Markdown coordinate space; four alternatives weighed, including W3C `TextQuoteSelector`, and the exact edge where the 1:1 offset mapping breaks
- `docs/adr/0016-note-concept-tagging.md` — vector ranking over a generation prompt for suggestions; documents a defect in already-merged code that made the feature unreachable, and derives the batch-confirmation UI from the API semantics rather than presenting it as a design choice
- `docs/adr/0017-generation-model-gemini-3-5-flash-lite.md` — a stale PRD row and a retired model family; sizes the free-tier quota against what the pipeline actually spends per article
- `docs/adr/0018-search-architecture.md` — concludes Exploration 1 against its own measurements: ships hybrid retrieval although pure vector is 30x faster and within the margin 48 queries can resolve, and says so in Alternative A rather than burying it
- `docs/adr/0019-embedding-cache.md` — opens by removing the obvious justification: the cache saves no money, because embeddings are free tier, so the decision rests on quota and latency. Five alternatives, and the consequences name a table with no eviction policy and a hit rate recorded per row but aggregated nowhere
- `docs/adr/0020-search-endpoint-shape.md` — a documented deviation from the PRD, not a silent one. Rejects cross-type fusion by showing what RRF reduces to when the input lists are disjoint, and states that two of the three types are unmeasured rather than implying the whole endpoint inherits Exploration 1 evidence
- `docs/proposals/GAMIFICATION_PROPOSAL.md` §11 — the audit itself: 12 assumptions checked against the code, 3 found wrong, 2 found already solved

**What to look for:**

- ADR-0001: Genuine alternatives section (Supabase, tRPC, Drizzle, Turso all considered and rejected with specific reasons)
- ADR-0002: Three patterns compared (Docker-only, Cloud-only, Hybrid) with pros/cons matrix
- Consistent format (Context, Decision, Alternatives, Consequences)
- Cross-references between related ADRs
- Consequences section honest about trade-offs (both easier AND harder)
- ADR-0018: five alternatives, one of which (routing by query shape) is recorded as rejected _because the measurement that motivated it turned out to be a harness artifact_ — kept so the idea is not re-derived from the same stale number
- ADR-0014: a proposal audited before being accepted — D3, D7 and D8 all went
  against the proposal's own recommendation because the code disagreed with its
  assumptions; D5 was settled by stating a principle (the user must not decide
  their own reward) that eliminated two of three options
- ADR-0011 and ADR-0014 both separate pre-existing debt the new work merely
  exposed (P1–P3) from the new work itself, rather than bundling the fixes in
- ADR-0015 names the correct fix it did **not** apply — a PostgreSQL
  `EXCLUDE USING gist` constraint for the overlap race — with the reason it is
  unreachable at this scale, rather than leaving the race undocumented or
  over-building for it
- ADR-0016 separates a decision from its consequence: batch confirmation of
  suggestions is not presented as a UX preference but derived from the PATCH
  semantics, with the endpoint pair that would remove the constraint named as
  the first alternative to revisit

**Target:** 15+ ADRs by project completion. Quality over quantity.

---

### Skill: Postmortem Writing

**Status:** ⏳ As incidents occur

**Evidence locations:**

- `docs/postmortems/` — All postmortems

**What to look for:**

- Blameless tone (focus on systems, not people)
- Clear timeline of events
- Root cause analysis (5 whys or similar)
- Specific action items
- Lessons learned articulated
- Updates if action items are completed/blocked

**Target:** 3+ postmortems by project completion. These are valuable artifacts — failures honestly examined are often more impressive than successes.

---

### Skill: Technical Writing

**Status:** ⏳ Ongoing

**Evidence locations:**

- `README.md` — Project overview
- `VISION.md` — Product vision
- `PRD.md` — Technical specifications
- `CLAUDE.md` — Working conventions
- `docs/runbooks/` — Operational guides
- `docs/explorations/` — Multi-approach comparisons

**What to look for:**

- Clear structure with appropriate headings
- Code examples that compile and run
- Honest acknowledgment of limitations
- Audience-appropriate (some docs for engineers, others for product context)
- Updated as project evolves (not stale)

---

## Cross-cutting evidence

### Git history quality

**Evidence:** Commit log

**What to look for:**

- Conventional commits (feat, fix, docs, test, refactor, chore)
- Atomic commits (one logical change per commit)
- Meaningful commit messages with context, not just "fix bug"
- No "WIP" or "asdf" commits in main branch
- Clean linear history (rebased, not merged from feature branches in messy ways)

### PR description quality

**Evidence:** Pull request history

**What to look for:**

- Detailed PR descriptions even on solo project
- Linked issues or ADRs
- Self-review comments highlighting concerns
- Before/after screenshots for UI changes
- Performance data for optimization changes

### Documentation evolution

**Evidence:** Documentation git history

**What to look for:**

- README updated as features ship
- ADRs marked Superseded when decisions change
- Postmortems added when failures occur
- No "TODO" stubs left in main branch documentation

---

## Honesty addendum

This document is a commitment, not a claim. Skills marked ⏳ are not yet demonstrated — I'm being transparent about what's planned vs delivered.

If you're evaluating this codebase before all skills are evidenced:

- Look at the **methodology** (Multi-Perspective Exploration, ADR discipline)
- Look at the **completed phases** for evidence of skills they covered
- Look at the **quality of in-progress work** vs the polish of completed work
- Look at **postmortems and ADRs** — they reveal how I think, not just what I built

If you find skills claimed without evidence, or evidence that doesn't actually demonstrate the skill, please open an issue. Honesty about gaps is more valuable to me than appearing complete.

---

## Update log

| Date          | What changed                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project start | Initial document created                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-06-18    | Renamed "Container & Local Development" → "Containerization & Deployment"; removed incorrect docker-compose.yml reference per ADR-0002 and PRD Section 3.3; added "Database Branching Workflows (Neon)" skill entry; added cross-reference from "Database Design & Optimization" to ADR-0002                                                                                                                                                             |
| 2026-06-19    | Phase 0 complete — marked CI/CD, Monorepo Management, ADRs as 🟡 Partially evidenced with specific evidence locations from Phase 0 commits                                                                                                                                                                                                                                                                                                               |
| 2026-06-24    | Phase 1 complete — marked DDD, REST API, Auth/JWT as ✅ Evidenced; updated CI/CD, Database, Next.js, State Management, ADRs                                                                                                                                                                                                                                                                                                                              |
| 2026-06-28    | Browser Extension skill ✅ Evidenced after Phase 3 completion; ADR-0005 added                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-07-01    | Property-Based Testing ✅ Evidenced (Phase 4 PR-1) — SM-2 algorithm with 5 fast-check invariants                                                                                                                                                                                                                                                                                                                                                         |
| 2026-07-02    | Repository pattern (Exploration 4-B) — expanded DDD + Database Design evidence; ADR-0006 added                                                                                                                                                                                                                                                                                                                                                           |
| 2026-07-04    | Review loop (Phase 4) — Review aggregate delegates to SM-2, ownership at repo boundary; queue + self-graded attempt endpoints                                                                                                                                                                                                                                                                                                                            |
| 2026-07-07    | AI answer evaluation (Phase 4) — versioned evaluate-answer.v1 prompt with output clamping, AICallLog cost tracking; ADR-0007 added                                                                                                                                                                                                                                                                                                                       |
| 2026-07-13    | Rate limiting + Helmet — closed the security-baseline gap flagged in ADR-0007; per-user throttle tracker with cross-user isolation test; ADR-0008                                                                                                                                                                                                                                                                                                        |
| 2026-07-16    | Concept graph API (Phase 4) — derived co-occurrence edges, route-order regression test; ADR-0009                                                                                                                                                                                                                                                                                                                                                         |
| 2026-07-21    | Concept vector similarity (Phase 4 Approach B) — pgvector `<=>`, `/similar` endpoint, concept embedding + backfill; ADR-0010 (revises 0009)                                                                                                                                                                                                                                                                                                              |
| 2026-07-23    | Review UI (Phase 4, Exploration 5-B) — TanStack Query + local snapshot iteration, self-grade + AI grading; fixed Gemini thinking-token truncation in eval                                                                                                                                                                                                                                                                                                |
| 2026-07-23    | Concepts UI (Phase 4) — list + detail showing co-occurrence /related vs vector /similar side by side; debounced search, dependent queries                                                                                                                                                                                                                                                                                                                |
| 2026-07-23    | Knowledge graph viz (Phase 4 complete) — React Flow behind a `<ConceptGraph />` boundary, semantic edges for pairs co-occurrence misses, legend-as-toggle; readability tracked in #18                                                                                                                                                                                                                                                                    |
| 2026-07-29    | Frontend test suite (Vitest + Testing Library) — closed the 0-test gap on Phase 4 UI (ReviewCard, review page, graph-layout, api interceptor; 20 tests). passWithNoTests off so a wiped suite fails CI.                                                                                                                                                                                                                                                  |
| 2026-11-28    | Phase 5 PR 1 — article reader; found and fixed a stored-content defect (Readability `textContent` glued words across block boundaries, breaking FTS tokens, wordCount, chunking and AI prompts). Content now Markdown; ADR-0011. Orphan concept cleanup at delete time; ADR-0012. Added `docs/runbook.md`. Expanded Database Design evidence.                                                                                                            |
| 2026-11-28    | Phase 5 PR 2 — notes API (5 endpoints, PRD 6.5). Note aggregate with invariants the schema cannot express; cross-aggregate reference validation at the repository boundary with 404-not-403 to avoid an enumeration oracle; ADR-0013. Expanded DDD + OWASP A01 evidence.                                                                                                                                                                                 |
| 2026-11-28    | Gamification G0 — audited 12 assumptions in `docs/proposals/GAMIFICATION_PROPOSAL.md` against the code (3 wrong, 2 already solved), settled 11 decisions, wrote ADR-0014. Found a pre-existing double-commit of SM-2 attempts (P1). ADR skill moved 🟡 → ✅ (14 ADRs).                                                                                                                                                                                   |
| 2026-11-28    | Phase 5 PR 3 — highlights (PRD 6.6). Anchoring in Markdown source offsets via hast `position.start.offset`, one rehype plugin serving both rendering and selection capture; ADR-0015. Property-Based Testing expanded to the frontend. ADR skill ✅ → ⭐ (15 ADRs).                                                                                                                                                                                      |
| 2026-11-30    | Phase 5 PR 4 — note-to-concept tagging with AI suggestions. pgvector ranking of the note's own embedding against the article's concepts; `LinkSource` finally uses all three states, making suggestion precision measurable. Fixed `replaceUserTags()`, merged in PR 2, which made a suggestion impossible to confirm or reject. First notes page. ADR-0016 (16 ADRs).                                                                                   |
| 2026-11-30    | Phase 5 PR 5 — notes UI completed (composer for standalone notes, inline edit, two-step delete, filtered links from concepts and articles). Paid four recorded frontend debts; the `errorCodeOf` retrofit surfaced a live bug — `login/page.tsx` used the key `erros.invalidCredentials`, so a failed sign-in rendered a broken string. `ArticleContent` renamed to `MarkdownContent`. No ADR: every decision followed the API settled in PR 2 and PR 4. |

| 2026-12-02 | Phase 6 PR 1 — Exploration 1 harness. Testcontainers ⏳ → ✅ (one pgvector container per run via Vitest `globalSetup`). FTS query extracted behind a `Retriever` seam so the benchmark measures shipped code; RAG ⏳ → 🟡 with hand-written metrics, a 48-article clustered corpus and 48 judged queries. Approach A measured: keyword MRR 1.000, paraphrase 0.000 (16 of 17 return zero rows), diagnosed as `plainto_tsquery`'s AND conjunction, so `websearch_to_tsquery` must be measured before Approach B. Generation model moved to `gemini-3.5-flash-lite` after the 2.5 free tier fell to 20 req/day and the 2.5 models were retired; ADR-0017 (17 ADRs). Multi-Provider AI ✅ → 🟡, deliberately: `openai.provider.ts` has zero references, and no test calls a provider against the live API — which is why `thinkingBudget: 0` broke answer grading on a green suite. |

| 2026-12-02 | Phase 6 PR 2 — Exploration 1 Approach A+. GIN expression index: AND-mode p50 43.4 ms → 1.7 ms, p95 barely moved. `mode: 'any'` flips the implicit AND: MRR 0.552 → 0.837, R@10 0.521 → 0.958, empty results 20/48 → 0/48, paraphrase R@10 0.000 → 0.882. Recorded that the planned `websearch_to_tsquery` fix was wrong (identical output to `plainto_tsquery`). Vector Search what-to-look-for corrected: no HNSW index exists yet, and the embedding model is `gemini-embedding-001`, not `text-embedding-004`. |

| 2026-12-02 | Phase 6 PR 3 — Exploration 1 Approach B. 112 chunk and 48 query vectors committed, so the benchmark measures SQL and never the embedding API. Vector retrieval beats the best lexical variant on every metric: MRR 0.837 → 0.927, R@10 0.958 → 0.979, p50 37.1 ms → 1.1 ms. "ANN is slower than exact" was caught before publication — `EXPLAIN (ANALYZE)` showed 0.37 ms server time against 11.0 ms measured, because the query vector was inlined twice and paid for per row; binding it once gave 1.0 ms for both with identical rankings. HNSW shipped but recorded as unevidenced: both plans are a `Seq Scan` at 112 chunks. |

| 2026-12-02 | Phase 6 PR 4 — Exploration 1 Approach C. RRF as a pure function with fast-check properties (order-independence, bounded score, monotonicity); `HybridRetriever` composes the two sides. Unweighted fusion scores _below_ pure vector (0.915 against 0.927), because OR-mode lexical noise demotes correct results; down-weighting the lexical side to a quarter gives MRR 0.934, R@10 1.000. The win over B is stated at its real size — one query of 48 plus 0.007 MRR, for 33 ms against 1.1 ms. Property-Based Testing evidence expanded. |

| 2026-12-03 | Phase 6 PR 5 — LLM rerank measured, RAG 🟡 → ✅. `rerank-results.v1` with opaque candidate labels, because an id like `art-gin-index` would hand the model the answer. The first harness sent 300 characters and appeared to damage keyword queries (MRR 0.955 → 0.902); the decisive terms sit at offsets 2115 and 2624, so the model was guessing. Sending the chunk the retriever actually scored gives keyword MRR 1.000 and total MRR 0.979. Three runs per strategy showed `temperature: 0` is not deterministic — 44 of 48 orders differ — but with real evidence in the prompt the instability stays below the rank that decides the metric (stdev 0.000 against 0.019). Priced at $0.00225 and 850 ms a search, which is what the ADR will weigh. |

| 2026-12-04 | Phase 6 PR 6 — Exploration 1 shipped and closed. RAG ✅ → ⭐: `SEARCH_RETRIEVER` binds the measured configuration, production FTS leaves `mode: 'all'` (zero rows for 20 of 48 queries). Fusion now fails open, because the semantic side embeds the query over HTTP and a 429 there must degrade search rather than break it. `total` dropped from a search response — fusion has no total, so the old code would have rendered the whole library count for every query; `hasMore` replaces it. Integration test seeds another user's article with an embedding identical to the query vector, the only fixture that can tell a working `userId` filter from an absent one. Found that `apps/api/scripts/` was in neither the typecheck include nor the lint glob, and that `tsc --noEmit` hides TS6059, so adding it passed locally and failed the CI build. ADR-0018 (18 ADRs). |

| 2026-12-04 | Phase 6 PR 7 — query embedding cache. `CACHED_EMBEDDING_PROVIDER` decorates the embedding provider for the two callers whose vectors no table owns; the pipeline keeps the raw token, because `ArticleChunk.embedding` and `Concept.embedding` are already caches. ADR-0019 states up front that this saves no money — embeddings are free tier and `costUsd` is 0 — so the decision is about request quota and latency. Found that `prisma migrate dev` cannot run against the dev branch: Neon moved pgvector's default available version to 0.8.7 while the branch has 0.8.1, so Prisma calls it drift and offers to reset the schema holding the judged corpus; migrations are hand-written SQL applied with `migrate deploy` from here on. 19 ADRs. |

| 2026-12-07 | Phase 6 PR 8 — `GET /api/search`. Results grouped per type instead of the PRD's flat `SearchResult[]`, because fusing disjoint lists gives RRF no agreement term and turns the type weights into the whole ranking. `FtsRetriever` parameterised by table; the generalisation was verified by re-running the benchmark and matching every quality digit (fts 0.552, fts-any 0.837, vector 0.927, hybrid-k10-w1:4 0.934). `ts_headline` snippets with `«` `»` instead of the `<b>` default, which would return HTML built from user content. Found `Concept.description` is nullable, so the index expression has to coalesce it or such a concept vanishes from search; and `Note.embedding` is declared but written by nothing, so note search is lexical for want of vectors. ADR-0020 (20 ADRs). |

| 2026-12-11 | P1 — `evaluate` no longer commits an SM-2 attempt (ADR-0014 D4). Grading through the Oracle and then confirming used to write two `ReviewAttempt` rows and apply two easiness updates to one recall. `evaluate` is read-only now, and the AI path ends in the same six grade buttons as self-grading, with the suggested grade highlighted but not committed. Ships with N2: `previewAll` shows the interval and ease delta each grade would produce, six property-based tests holding it to what `calculateSM2` actually does. Unblocks N1. |

[Each phase completion will add an entry here documenting which skills moved from ⏳ to evidenced]
