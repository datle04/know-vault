# ADR-0006: Repository Pattern for the Article Data Layer

**Status:** Accepted  
**Date:** 2026-07-02  
**Deciders:** Đạt  
**Context:** Phase 4 — Exploration 4 (Data Layer), Approach B

## Context

Phases 1–3 used **Exploration 4 Approach A**: services talked to Prisma
directly. `ArticlesService` mixed business logic (dedup, fire-and-forget
processing) with persistence detail (`prisma.article.findUnique`, raw
`$queryRaw` SQL). A domain `Article` entity existed from Phase 1 but was
**orphaned** — no code used it; the service worked on raw Prisma records.

Approach A served us well at small scale, but the exploration plan (PRD
Section 13) calls for migrating to a repository pattern to develop judgment
on the trade-off. The migration also surfaced two pre-existing problems:

- The `Article` entity had **drifted** from the schema (modelled a
  `htmlContent`/`textContent` split the DB never had; missing `content`,
  `author`, `siteName`, `wordCount`, `readingTimeMin`, `contentHash`,
  `aiCost`, and the language fields).
- A latent bug: `get textContent()` returned `this.textContent` (itself),
  an infinite recursion that never fired only because nothing called it.

So Approach B is not just "add a repository" — it forces the entity and the
schema back into alignment, which is itself part of the lesson.

## Decision

**Adopt the repository pattern for the article command side, keep direct
Prisma for the read side (CQRS-lite).**

1. **Interface in domain, implementation in infrastructure.**
   `IArticleRepository` (+ DI token `ARTICLE_REPOSITORY`) lives in
   `domain/article/`; `PrismaArticleRepository` lives in
   `infrastructure/persistence/`. Dependency points inward — the domain
   never imports Prisma.

2. **Mappers are the anti-corruption boundary.** `toDomain` rebuilds an
   `Article` via `reconstitute()` (no events, no recompute); `toPersistence`
   flattens the entity and its value objects into Prisma columns. Prisma
   detail never leaks past the repository.

3. **CQRS-lite split.** Commands and entity-centric reads
   (`save`, `findById`, `findByUrlHash`, `delete`) go through the
   repository. Read-model queries (paginated list, full-text search) stay
   as direct Prisma in the service, because forcing them through full-entity
   hydration would over-fetch (e.g. loading `content` just to list titles)
   and does not fit `$queryRaw` FTS.

4. **Domain-generated identity.** The entity now owns its id from birth
   (`createId()` from `@paralleldrive/cuid2`), so `ArticleSavedEvent` carries
   a real id and `save()` is a clean insert. Previously Prisma generated the
   id via `@default(cuid())`.

5. **Presentation mappers.** The service maps entities to plain
   `toSummary`/`toDetail` objects; domain entities are never serialized to
   HTTP directly.

## Alternatives Considered

### Alternative A: Direct Prisma everywhere (status quo, Phases 1–3)

- Pros: Least code; no mapper layer; Prisma's types flow straight to the
  service; fast to write.
- Cons: Business logic entangled with persistence; the domain entity and its
  invariants (status state machine) go unused; unit-testing the service needs
  a Prisma mock; swapping ORM touches every service.

### Alternative B (full): Repository for _everything_, including reads

- Pros: One consistent access path; the service never sees Prisma.
- Cons: List/search must hydrate full `Article` entities → over-fetch and
  wasted work; FTS ranking via `$queryRaw` does not map cleanly to entities;
  pushes read-model shapes into the domain where they do not belong.

### Why the hybrid (Approach B, CQRS-lite)

The Decisions Catalog (CLAUDE.md) already states the rule: _read-heavy
queries → direct Prisma; complex domain logic → repository_. The hybrid
follows that literally. It gives the command side the benefits of the
pattern (pure domain, testable without a DB, ORM-swappable) without paying
the over-fetch tax on reads. The split is deliberate, not an oversight.

## Consequences

**Easier:**

- `ArticlesService` command logic is unit-testable with a mocked
  `IArticleRepository` — no Prisma, no DB.
- The `Article` aggregate is finally the single home of its invariants and
  derived-field rules (`contentHash`, `wordCount`, `readingTimeMin`),
  removing logic previously copy-pasted across services.
- Swapping Prisma for another ORM later touches only the mapper.

**Harder:**

- More moving parts: interface + implementation + two mapper layers
  (DB boundary and presentation boundary).
- Two id formats now coexist in the `Article` table — legacy rows use
  Prisma's cuid v1, new rows use cuid2. Cosmetic only; both are unique
  strings.
- The service depends on both the repository and Prisma, which looks
  inconsistent until the CQRS-lite rationale above is understood.

**Deferred (explicit scope boundary):**

- `ArticleProcessorService` still updates status via direct Prisma; the
  entity's `markAsProcessing/Processed/Failed` transitions are implemented
  and tested but not yet wired to it. Processor adoption is a follow-up.
- `ExtensionService` still creates articles via direct Prisma; it should
  adopt the repository next.
- Domain events are emitted by `Article.create()` but not dispatched (no
  event bus yet).

## References

- PRD Section 13 (Phase 4), Section 4.3 (domain layer purity)
- CLAUDE.md — Decisions Catalog (data access), Domain layer rules
- `apps/api/src/domain/article/article.repository.ts` — interface + token
- `apps/api/src/infrastructure/persistence/prisma-article.repository.ts` — impl + mappers
- `apps/api/src/modules/articles/articles.service.ts` — CQRS-lite split
- ADR-0001 — initial stack choices (Prisma, NestJS)
