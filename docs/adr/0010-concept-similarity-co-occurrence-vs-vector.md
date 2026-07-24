# ADR-0010: Concept Relatedness — Co-occurrence vs Vector Similarity

**Status:** Accepted  
**Date:** 2026-07-21  
**Deciders:** Đạt  
**Context:** Phase 4 — Concept Linking, Approach A vs Approach B

## Context

The knowledge graph needs to answer "which concepts are related?". Two very
different signals can answer it:

- **Co-occurrence (Approach A, ADR-0009):** two concepts are related if they
  appear in the same articles. Pure SQL self-join over `ArticleConcept`, $0,
  derived at read time.
- **Vector similarity (Approach B, this ADR):** two concepts are related if
  their meanings are close. Each concept is embedded (Gemini, 768-dim, cached
  on `Concept.embedding`); relatedness is cosine distance via pgvector `<=>`.

They fail and succeed on _different_ pairs, so this is a genuine trade-off to
document, not a "better one wins" choice.

## Decision

**Keep both, exposed as separate endpoints; compute vector edges at read time
(no persistence).**

- `GET /concepts/:id/related` — co-occurrence + user links (Approach A), unchanged.
- `GET /concepts/:id/similar` — vector cosine neighbours (Approach B), new.
- Vector neighbours are computed on demand with `<=>` (`similarity = 1 - distance`).
  Embeddings are cached on the concept; only the distance query runs per request.

**This revises ADR-0009**, which planned to _persist_ Approach B links as
`AI_SUGGESTED` rows. On reflection, only the _embeddings_ are expensive — the
distance query is cheap at this scale. Deriving vector edges at read time keeps
the A/B comparison clean (both read-time, only the signal differs), avoids a
backfill/sync job, and defers persistence until read latency is measured to be
a problem (measure first, per CLAUDE.md). `AI_SUGGESTED` remains unused for now.

## Comparison

| Criterion                | A: Co-occurrence              | B: Vector                        |
| ------------------------ | ----------------------------- | -------------------------------- |
| Signal                   | Statistical (shared articles) | Semantic (meaning)               |
| Cross-context synonyms\* | ❌ misses                     | ✅ catches                       |
| Needs shared articles    | Yes                           | No                               |
| Cost                     | $0                            | 1 embedding per concept (cached) |
| Cold start (1 article)   | Weak — few pairs              | Works immediately                |
| Interpretability         | High ("share N articles")     | Low (a distance)                 |
| Infra                    | Plain SQL                     | pgvector extension + `<=>`       |

\*Cross-context synonyms = same idea in different articles, e.g. "Memoization"
(frontend) ↔ "Caching" (backend). This is exactly where B beats A.

## Alternatives Considered

### Persist vector links as AI_SUGGESTED rows (the ADR-0009 plan)

- Pros: cheap graph reads at large scale; rows can be user-confirmed/rejected;
  symmetric with future link types.
- Cons: needs an incremental + backfill sync job; edges drift as concepts
  change; premature caching of data that is cheap to derive at current scale.

### Merge vector into the existing `/related` endpoint

- Pros: one endpoint for "related".
- Cons: destroys the clean A/B comparison; forces reconciling two incomparable
  strength scales into one ranking.

## Consequences

**Easier:** clean side-by-side comparison of the two signals; semantic
relatedness works from the first article; no sync/backfill machinery.

**Known limitations (accepted):**

- **No pgvector index** on `Concept.embedding` yet — queries are a full scan.
  Fine for hundreds of concepts; add IVFFlat/HNSW when the corpus grows
  (an index needs enough rows to be worthwhile anyway).
- **Similarity threshold is not tuned** — `/similar` returns top-K by distance
  without a hard cutoff, so with few concepts the tail may be only loosely
  related. Tuning belongs with the AI quality work (Phase 8).
- **Strength scales differ** — co-occurrence `n/(n+1)` and cosine similarity are
  both in [0,1] but not directly comparable; do not rank across sources.
- **Graph readability:** the circular layout places every node on the perimeter,
  so edges cut across the centre — at ~25 concepts the graph reads as a hairball.
  Mitigated for now by a higher graph-only threshold and a legend that doubles as
  an edge-type toggle; the real fix is a force-directed layout. All levers stay
  local to `ConceptGraph.tsx` thanks to the encapsulation boundary. Tracked in #18.
- **The graph threshold is stricter than the observed gap:** the signal/noise gap
  measured above was ~0.63, but the graph uses similarity >= 0.68
  (`MAX_VECTOR_DISTANCE = 0.32`) purely for legibility. `/similar` still uses the
  unfiltered top-K — a display decision, not a change to what counts as related.

## Observed example (real corpus, 2026-07-21)

Target: `Type Extension/Composition` (a TypeScript type concept).

**`/related` (co-occurrence)** returned **4** neighbours, all strength 0.5,
all from the _same article_ (shared id prefix `cmqthh…`): Static Typing,
Interfaces (Type Contracts), Compile-time Type Checking, Polymorphism.

**`/similar` (vector)** returned **20** neighbours and recovered **all four**
co-occurrence hits, **plus** ~8 more type concepts from _different articles_
(id prefixes `cmqth9…`, `cmqxj3…`): Type Aliases (0.70), Generics (0.68),
Union and Intersection Types (0.66), Abstract Classes (0.69), Declaration
Merging (0.72). Co-occurrence was blind to these — they never shared an article.

**Recall vs precision:** co-occurrence = high precision, low recall (4 exact,
same-article hits). Vector = high recall, lower precision — a clear gradient:
type concepts cluster at 0.66–0.73, then a **gap around 0.60–0.63**, then loosely
related data-structure concepts (Heap, Priority Queue) trail at 0.51–0.57.

**Threshold, now with evidence:** the 0.60–0.63 gap is a natural cutoff. A
`similarity >= 0.63` filter on `/similar` would keep the type concepts and drop
the data-structure noise — confirming the tuning limitation noted below with a
concrete number rather than a guess.

## References

- ADR-0009 — co-occurrence edges (revised here re: persistence)
- PRD Section 6.3, 7.1 Stage 6, Section 8 (vector search, Phase 6)
- `apps/api/src/infrastructure/persistence/prisma-concept.repository.ts` (`findSimilar`)
- `apps/api/src/modules/concepts/concept-embedding.service.ts`
