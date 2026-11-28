# ADR-0013: Validating Cross-Aggregate References at the Repository Boundary

**Status:** Accepted  
**Date:** 2026-11-28  
**Deciders:** Đạt  
**Context:** Phase 5 — Notes + Highlights, PR 2 (notes API)

## Context

`POST /api/notes` is the first endpoint whose body carries ids belonging to
**other** aggregates: `articleId`, `highlightId` and `conceptIds`. ADR-0006
established that ownership is checked at the repository boundary, but it was
written for the aggregate being loaded — `findByIdForUser` returning `null` when
the row is somebody else's.

A write that references foreign ids is a different problem. `userId` comes from
the JWT and cannot be forged, yet nothing stops user A from posting a note whose
`articleId` belongs to user B. The note row itself would be A's, so every later
ownership check passes, while the note hangs off B's article — visible in B's
`GET /notes?articleId=...` results. The leak is created by a correct-looking
write.

`highlightId` adds a second, non-security condition: `Note.highlightId` is
`@unique` and `Highlight.note` is a 1-1 relation, so a highlight can hold at most
one note. A second note on the same highlight is a conflict, not a permission
problem, and the client needs to be able to tell the two apart.

## Decision

**Every foreign id on a write is confirmed to belong to the authenticated user
inside the repository, before anything is written. The repository returns a
result union rather than a boolean so distinct failures stay distinct.**

```ts
export type NoteSaveResult =
  | { ok: true }
  | { ok: false; reason: 'FORBIDDEN_REFERENCE' | 'HIGHLIGHT_ALREADY_ANNOTATED' };
```

- `PrismaNoteRepository.referencesBelongToUser` checks `articleId` against
  `article.count({ id, userId })`, `highlightId` through its article
  (`Highlight` has no `userId` of its own), and `conceptIds` by comparing the
  owned count to the requested count — a partial match fails.
- The checks run before the `$transaction`, so a rejected write touches nothing.
- `NotesService` maps `FORBIDDEN_REFERENCE` to **404**, not 403, and
  `HIGHLIGHT_ALREADY_ANNOTATED` to 409.
- At the HTTP boundary, the global `ValidationPipe` runs with
  `forbidNonWhitelisted: true`, so a body carrying `userId` is rejected with 400
  before the service is reached.

404 rather than 403 is deliberate: answering 403 for an id that exists but is
somebody else's confirms that the id exists. That turns the endpoint into an
enumeration oracle over other users' article and concept ids.

## Alternatives Considered

### Alternative A: Check in the application service

- Pros: keeps the repository a pure persistence adapter; the rule is visible in
  the service alongside the error mapping.
- Cons: the service would need its own queries against three tables, so it ends
  up doing persistence work anyway; and the check becomes easy to forget in the
  next service that accepts foreign ids. Putting it in the repository makes the
  guarantee a property of the write itself.

### Alternative B: Database-level enforcement

Add a composite foreign key so a note can only reference an article of the same
user.

- Pros: impossible to bypass, from any code path.
- Cons: requires `userId` denormalised into every referencing row and composite
  keys across four tables; a migration for a problem that application code can
  solve; and the error surfaces as a constraint violation that still has to be
  translated into an error code.

### Alternative C: Boolean return (initially chosen, then rejected)

- Pros: matches the existing `IConceptRepository.saveLink` signature.
- Cons: collapses a permission failure and a uniqueness conflict into one value,
  so the service cannot produce the right status code. The alternative was to
  catch Prisma's `P2002` in the service, which would push a persistence detail up
  into the application layer.

## Consequences

**Easier:** PR 3 (highlights) and PR 4 (note-concept tagging) have a pattern to
copy for any body field that names another aggregate. The failure modes map
cleanly onto error codes the frontend can translate, per golden rule #4.

**Harder / accepted limitations:**

- `referencesBelongToUser` issues up to three queries. Each runs only when its
  field is present, and a typical note has just `articleId`, so in practice it is
  one. Collapsing them into a single query would cost readability and buy
  nothing.
- `IConceptRepository.saveLink` still returns a boolean. It has only one failure
  mode, so there is nothing to disambiguate; it is left alone rather than
  churned for symmetry.
- The checks are not inside the same transaction as the write, so a concept
  deleted between the check and the insert would surface as a foreign-key error
  rather than a clean `FORBIDDEN_REFERENCE`. At single-user scale this race is
  not reachable; a serialisable transaction would be the fix if it ever is.
- Tests assert the predicate against a mocked Prisma and assert that
  `$transaction` is **not** called on rejection. They prove the control flow, not
  the SQL. Proving "a concept belonging to another user is rejected" against a
  real database needs testcontainers, which remains open test debt.

## References

- CLAUDE.md golden rule #3 (userId from JWT), rule #4 (error codes)
- ADR-0006 (repository pattern — ownership at the boundary)
- ADR-0012 (orphan concept cleanup — the sweep `NotesService.delete` calls)
- `apps/api/src/domain/note/note.repository.ts`
- `apps/api/src/infrastructure/persistence/prisma-note.repository.ts`
- `apps/api/src/modules/notes/notes.service.ts`
