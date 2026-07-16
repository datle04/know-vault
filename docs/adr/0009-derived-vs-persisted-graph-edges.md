# ADR-0009: Knowledge Graph Edges — Derived at Read Time vs Persisted

**Status:** Accepted  
**Date:** 2026-07-16  
**Deciders:** Đạt  
**Context:** Phase 4 — Concept Linking, Approach A (co-occurrence)

## Context

The knowledge graph needs concept↔concept edges. The processing pipeline
creates `Concept` rows and `ArticleConcept` (article↔concept) rows, but no
`ConceptLink` had ever been created — the graph had nodes and no edges.

Two very different edge sources exist: **co-occurrence** (two concepts appear
in the same articles — pure SQL over data we already have, $0) and **vector
similarity** (cosine distance between concept embeddings — requires embedding
every concept, incl. a backfill, and costs AI calls). Following the exploration
methodology, co-occurrence ships first as Approach A; vector similarity is
Approach B (next PR).

The design question for Approach A: should co-occurrence edges be persisted as
`ConceptLink` rows, or computed at read time?

## Decision

**Co-occurrence edges are derived at read time and never persisted.**

- `findRelated` / `findGraph` compute edges with a self-join on
  `ArticleConcept` (`ac1.conceptId < ac2.conceptId` removes self-pairs and
  de-duplicates A-B/B-A). Shared-article counts map to a bounded strength via
  the saturating function `n / (n + 1)`.
- The `ConceptLink` table stores **only user-created links** (`USER_CREATED`).
  A user link overrides a derived edge for the same pair — an explicit
  statement beats a statistical hint.
- `AI_SUGGESTED` is reserved for Approach B, whose embedding-based links WILL
  be persisted (embeddings are expensive → results are worth caching as rows).
- No schema migration needed.

## Alternatives Considered

### Alternative A: Persist co-occurrence links during article processing

- Pros: Graph reads become a simple select; rows exist for users to confirm or
  reject; symmetric with the planned vector links.
- Cons: Requires a backfill job for every already-processed article; edges go
  stale whenever a new article lands (update logic + eventual drift); stores
  data that is fully derivable from `ArticleConcept` — a denormalisation with
  none of the usual performance pressure to justify it.

### Alternative B: Compute at read time (chosen)

- Pros: Zero backfill — works on all existing data immediately; always fresh;
  no staleness management; the simplest thing that works (the point of an
  Approach A).
- Cons: A self-join on every graph read (fine at personal scale, hundreds of
  concepts); derived edges have no identity, so they cannot be individually
  confirmed/rejected; strength is recomputed per read.

## Consequences

**Easier:** no backfill, no drift, instant correctness on existing data; the
exploration comparison in Approach B gets a clean, honest baseline.

**Harder / accepted limitations:**

- The strength function is a naive saturating count; Jaccard or PMI would be
  more principled refinements.
- If graph reads ever become hot, the query can be materialised — measure
  first (CLAUDE.md: no premature optimization).
- Users cannot dismiss a derived edge; that capability arrives only for
  persisted links.

## References

- PRD Section 6.3, Section 7.1 Stage 6
- ADR-0006 (repository pattern), upcoming Approach B ADR
- `apps/api/src/infrastructure/persistence/prisma-concept.repository.ts`
- `apps/api/src/domain/concept/co-occurrence.ts`
