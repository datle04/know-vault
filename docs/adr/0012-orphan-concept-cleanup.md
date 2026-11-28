# ADR-0012: Orphan Concept Cleanup at Delete Time

**Status:** Accepted  
**Date:** 2026-11-28  
**Deciders:** Đạt  
**Context:** Phase 5 — addition outside the PRD

## Context

Deleting an article cascades its `ArticleConcept` and `Question` rows (and
`QuestionConcept` through those), but `Concept` itself does not cascade — and
correctly so, since concepts are user-scoped and shared across articles.

The result is concepts that nothing points at any more. Deleting three broken
articles left 9 of 24 concepts in that state. They would sit in
`/dashboard/concepts` with `articleCount: 0`, appear as isolated nodes in the
graph, and keep surfacing in `/concepts/:id/similar` through their embeddings —
which would also skew the comparison ADR-0010 records.

The PRD says nothing about orphan concepts, so this is an addition to spec rather
than an implementation of it.

The first problem is the predicate. `articleCount === 0` is wrong, because a
concept is reachable from five places:

| Reference                     | Created by | Survives article delete? |
| ----------------------------- | ---------- | ------------------------ |
| `ArticleConcept`              | AI         | no — cascades            |
| `QuestionConcept`             | AI         | no — `Question` cascades |
| `NoteConcept`                 | user or AI | **yes**                  |
| `ConceptLink` source / target | user or AI | **yes**                  |
| `customColor`                 | user       | **yes**                  |

The two rows in bold are why a count of articles is not enough. In Phase 5 a user
can tag a note with concept X and then delete the article X came from; deleting X
would then destroy something the user authored. The same holds for a
`ConceptLink` the user created by hand.

`customColor` is treated differently: a concept with no references appears
nowhere in the UI, so keeping it alive for its colour preserves nothing.

The second problem is reference cycles. Counting references cannot collect a
cycle — the classic reason garbage collectors mark and sweep instead of counting.
Two orphaned concepts linked to each other would keep each other alive forever.

## Decision

**Orphans are deleted synchronously, in the same operation that creates them,
using a predicate that distinguishes user intent from AI derivation.**

A concept belonging to user `U` is garbage when it has:

- no `ArticleConcept` rows, and
- no `QuestionConcept` rows, and
- no `NoteConcept` rows, and
- no `ConceptLink` (as source or target) whose `source_type` is `USER_CREATED`
  or `USER_CONFIRMED`.

`AI_SUGGESTED` links are excluded from liveness on purpose. That is what breaks
the cycle: a pair the pipeline linked to each other is collectable, while a pair
the user linked by hand is kept, because it is an artifact the user authored.

Shape of the implementation:

- `IConceptRepository.deleteOrphaned(userId): Promise<number>` — the contract and
  the predicate are documented on the domain interface.
- `PrismaConceptRepository.deleteOrphaned` implements it as a single
  `deleteMany` with five nested `none` filters. Prisma parameterises it; no
  `$queryRaw`.
- `ArticlesService.delete` calls it after `articles.delete(id)` and logs the
  count when non-zero.
- `scripts/cleanup-orphan-concepts.ts` runs the same predicate as a one-off
  sweep, with `--dry-run`.

The sweep is **scoped to one `userId`** on the runtime path. The operational
script is not, because it is a hand-run tool; keeping the two different is
deliberate.

## Alternatives Considered

### Alternative A: Synchronous cleanup at delete time (chosen)

- Pros: orphans are created by a specific event, so handling them at that event
  is the smallest correct thing; no job infrastructure; deterministic and
  testable; no window in which orphans are visible.
- Cons: couples article deletion to concept cleanup; adds one query to the delete
  path.

### Alternative B: Periodic sweep job

- Pros: decoupled; catches orphans from paths we have not thought of, and from
  past bugs — exactly the 9 that already existed.
- Cons: needs BullMQ repeatable jobs, which arrive in Phase 7; orphans stay
  visible until the sweep runs; harder to test.

### Alternative C: Never delete, filter at read time (`articleCount > 0`)

- Pros: nothing is ever destroyed.
- Cons: every query must remember the filter — `/concepts`, `/concepts/graph`,
  `findSimilar`. Forgetting one puts a dead concept's embedding back into
  `/concepts/:id/similar`. The table grows forever. CLAUDE.md's database rule #8
  also makes hard delete the default.

### Why A

Orphan creation is an event, not a background condition, so it belongs at the
event. B is worth having as a safety net rather than as the primary mechanism,
and its infrastructure does not exist yet. C was rejected for fragility: a
correctness rule spread across every read query is one that will be broken by
the next query somebody adds.

## Consequences

**Easier:** the concept list and the graph stay honest without any read-side
filter; ADR-0010's similarity comparison is not polluted by dead rows; deleting a
`Concept` cascades `ArticleConcept`, `QuestionConcept`, `NoteConcept` and
`ConceptLink` in both directions, so nothing dangles.

**Harder / accepted limitations:**

- `deleteOrphaned` is **not** in a transaction with `articles.delete(id)`. The
  repository interfaces take no transaction context, and adding one is a Unit of
  Work refactor. If the sweep fails the article is gone and the orphans remain —
  harmless, and the Phase 7 job or the script collects them later.
- The predicate lives in SQL inside the Prisma repository rather than as a pure
  domain function. A reachability question is what a database is for, and the
  alternative (fetch reference counts per concept, decide in domain) is an N+1.
  The contract on the domain interface is where the rule is recorded.
- `scripts/cleanup-orphan-concepts.ts` duplicates the predicate instead of
  importing the repository, because that class needs Nest DI to construct and the
  script runs under `tsx` without emitted decorator metadata — the same reason
  `backfill-concept-embeddings.ts` is self-contained. If the predicate grows,
  lift it into a shared query module.
- Tests assert the shape of the `deleteMany` filter against a mocked Prisma, and
  that `delete` calls the sweep only after the ownership check passes. They
  cannot prove the SQL semantics — "a concept still tagged by a note is kept"
  needs testcontainers, which remains open test debt.
- **Phase 5 PR 2 must call the same sweep from `NotesService.delete`.** Deleting a
  note removes `NoteConcept` rows and can orphan concepts the same way.
- A periodic sweep should be added as a BullMQ repeatable job in Phase 7.

## References

- PRD Section 6.3 (concepts endpoints) — silent on orphans
- ADR-0006 (repository pattern), ADR-0009 (derived vs persisted edges),
  ADR-0010 (co-occurrence vs vector similarity)
- CLAUDE.md database rule #8 (no soft deletes by default)
- `apps/api/src/domain/concept/concept.repository.ts`
- `apps/api/src/infrastructure/persistence/prisma-concept.repository.ts`
- `apps/api/src/modules/articles/articles.service.ts`
- `apps/api/scripts/cleanup-orphan-concepts.ts`
