# ADR-0016: Tagging Notes with Concepts, and Suggesting Them

**Status:** Accepted
**Date:** 2026-11-30
**Deciders:** Đạt
**Context:** Phase 5 — Notes + Highlights, PR 4 (note-to-concept tagging)

## Context

A note is only findable later if it is attached to something. `NoteConcept`
already existed from the notes API (PR 2), with a `source` column of type
`LinkSource` — `USER_CREATED`, `AI_SUGGESTED`, `USER_CONFIRMED` — but nothing
ever wrote `AI_SUGGESTED`, so the column had two live values and a third that
was decoration.

Four constraints were fixed before this decision:

- PRD §6.5 lists five note endpoints and none of them is a suggestion or a
  confirmation endpoint. Anything added here has to fit inside `POST /notes` and
  `PATCH /notes/:id`.
- Concepts already carry an embedding. `ConceptEmbeddingService` fills it during
  article processing, and `PrismaConceptRepository` already queries it with
  pgvector for the graph's semantic edges.
- `PrismaNoteRepository.save()` replaces a note's tag rows wholesale inside one
  transaction, and `referencesBelongToUser` already confirms every concept id on
  a note belongs to the caller.
- `Note.replaceUserTags()`, as merged in PR 2, filtered out any incoming id that
  was currently `AI_SUGGESTED` and then re-added every AI tag unchanged. A
  suggestion could therefore be neither confirmed nor rejected — the feature the
  column was there for was unreachable.

## Decision

**Concept suggestions are the pgvector nearest neighbours of the note's own
embedding, preferring the concepts of the article the note is on, computed
synchronously while the note is created. `PATCH /notes/:id` treats `conceptIds`
as the complete concept set, which is how a suggestion is confirmed or
rejected.**

Six decisions follow from that sentence.

### Vector similarity, not a generation prompt

The alternative was asking Gemini "which of these concepts fit this note?". The
embedding path wins on four counts: the concept embeddings already exist and are
cached forever, so the marginal cost is one embedding call rather than a
generation call with every candidate concept in the prompt; there is no prompt
to version, no JSON to parse and no schema to validate; the ranking is a number
that can be thresholded; and the answer cannot name a concept that does not
exist, because the candidates come out of a `WHERE "userId" = $1` query rather
than out of the model.

It loses where embeddings always lose: a note about _why_ an approach failed and
a concept describing that approach sit close together in vector space, so the
suggestion cannot distinguish agreement from disagreement. Suggestions are
therefore never auto-confirmed.

### The note's own article first

`findNearestToVector` takes an optional `articleId`, and the service calls it
scoped first, widening to all of the user's concepts only when the scoped query
returns nothing. A note written while reading an article is almost always about
that article, and the unscoped query would happily rank a concept from an
unrelated article above a slightly-less-similar one from the article in hand.

The widening matters for the other case: a note on an article whose concepts are
not embedded yet, and a standalone note with no article at all, which skips the
scoped query entirely.

Both queries use `MAX_VECTOR_DISTANCE = 0.32`, the same cutoff the graph's
semantic edges use. One definition of "semantically close" per project. The cost
is coupling: loosening the suggester's threshold would loosen the graph too, and
splitting them later means splitting the constant.

### Synchronous, and allowed to fail quietly

`POST /notes` returns the note already carrying its `AI_SUGGESTED` tags. It costs
200–500 ms, needs no queue, no job state, no polling, and no second request from
the client.

`NoteConceptSuggester.suggest()` catches everything and returns `[]`. The note is
the user's writing; a suggestion is a convenience. Trading the former for the
latter would be the wrong failure. The same `try` also covers the `AICallLog`
write, so a logging failure loses the suggestion — accepted, in exchange for one
error path instead of two.

The note content is never written to a log, only the error.

### Suggestions link, they never create

A suggestion can only point at a concept the user already has. Letting the
suggester create concepts would put a second concept-creating path next to the
article pipeline, and the two would disagree: "B-tree" from an article and
"B-trees" from a note are different rows with near-identical embeddings, and the
graph would show them as two nodes joined by a very short edge. The article
pipeline stays the only thing that creates concepts.

### `conceptIds` is the complete set, and provenance is sticky

`PATCH /notes/:id` with `conceptIds` means "these are all the concepts of this
note":

| Current state    | In the payload | Result           |
| ---------------- | -------------- | ---------------- |
| untagged         | yes            | `USER_CREATED`   |
| `USER_CREATED`   | yes            | `USER_CREATED`   |
| `AI_SUGGESTED`   | yes            | `USER_CONFIRMED` |
| `USER_CONFIRMED` | yes            | `USER_CONFIRMED` |
| anything         | no             | removed          |

Rejection has no endpoint and no flag: it is a suggestion left out of the set.
`conceptIds` stays optional, so editing only a note's content leaves its tags
untouched.

A tag that was ever AI-originated never returns to `USER_CREATED`. That is not
bookkeeping for its own sake: `count(USER_CONFIRMED) / count(AI_SUGGESTED ever
offered)` is the precision of the suggester, measurable from the rows the feature
already writes, with no separate metrics table. Collapsing the two states would
delete that measurement.

### Suggestions are answered as a batch

This falls out of the previous decision rather than being chosen: because any id
in the payload that is currently `AI_SUGGESTED` becomes `USER_CONFIRMED`, and any
tag missing from the payload is deleted, there is no payload that keeps a
suggestion pending. One PATCH therefore resolves every pending suggestion on that
note at once.

The UI is shaped to match: suggested concepts render as dashed, unticked chips,
the user ticks the ones that fit, and one save sends the set. Per-chip instant
confirmation is not possible without either a new endpoint or a third state in
the payload.

## Alternatives Considered

### Alternative A: Ask the generation model to pick concepts

Send the note plus the user's concept list to Gemini and parse the chosen names.

- Pros: can read intent, so it could tell a note agreeing with a concept from one
  rejecting it; handles a note that references a concept without using its words.
- Cons: a prompt template to version and a response to validate; cost grows with
  the number of concepts in the prompt, where the embedding path's cost is flat;
  the model can return a name that matches no row, so every answer needs
  resolution and a fallback. For a ranking problem against vectors that are
  already computed and stored, this is paying a generation call to do a
  comparison.

Worth revisiting if the measured confirmation rate is poor, which is exactly what
the `USER_CONFIRMED` state makes visible.

### Alternative B: Suggest asynchronously in a job

Enqueue the suggestion, have the client poll or refetch.

- Pros: `POST /notes` stays fast and has no AI dependency at all.
- Cons: the note appears untagged and then changes under the user, so the UI
  needs a pending state and a refetch strategy for a 300 ms operation. Phase 5
  still runs the fire-and-forget processing of Exploration 2 Approach B; adding
  a queue here would be Approach C arriving early, in the wrong feature, and
  ahead of the exploration that is supposed to motivate it.

### Alternative C: Dedicated confirm and reject endpoints

`POST /notes/:id/concepts/:conceptId/confirm` and a matching `DELETE`.

- Pros: per-suggestion actions, no batching constraint; the request says exactly
  what the user meant, so no state has to be inferred by comparing sets.
- Cons: two endpoints outside PRD §6.5, and two more code paths that write
  `NoteConcept` rows alongside the one in `save()`. Deviating from the PRD's API
  surface needs more justification than "the UI would be slightly nicer".

This is the alternative to revisit first if batch confirmation proves annoying in
use.

### Alternative D: Let suggestions create missing concepts

Have the model propose concepts that do not exist yet and create them.

- Pros: a note about something no article covered would still be tagged.
- Cons: near-duplicate concepts, as described above, plus a second creation path
  with no extraction prompt behind it and no `ArticleConcept` row to justify the
  concept's existence — `deleteOrphaned` would then be the only thing keeping the
  concept table honest.

## Consequences

**What becomes easier:** `LinkSource` finally has all three states in use, so
suggestion quality is measurable from production rows. The notes page is the
first screen where a note is visible outside the highlight popover, which is the
"Notes searchable" half of the Phase 5 deliverable starting to exist.

**Accepted limitations:**

- **The note is truncated to 4,000 characters before embedding.**
  `gemini-embedding-001` caps input at 2,048 tokens and the provider does not
  truncate, while a note may be 50,000 characters. The cut is by character, not
  by token, so 4,000 is deliberately conservative — code tokenizes far worse than
  prose. A long note is suggested against its opening, where its subject almost
  always is.
- **A concept without an embedding is invisible to the suggester.** Embeddings
  are filled during article processing, so concepts from articles processed
  before that step existed will never be suggested until re-embedded.
- **Editing a note does not re-run suggestion.** Suggestion happens once, at
  creation. A note rewritten into a different subject keeps whatever it was
  tagged with.
- **One embedding call per note created**, including notes the user already
  tagged by hand. Skipping the call when `conceptIds` is present was considered
  and rejected: a user naming one concept has not claimed to have found them all.
- **The overlap with the graph's threshold is a shared constant, not a shared
  intent.** Both uses happen to want 0.32 today.

**Deviation from the aggregate rule:** none. The suggester is an application
service that produces ids; the decision about what to do with them is
`Note.suggestConcepts()`, which refuses to downgrade a tag the user already owns.
The entity, not the service, is where "a suggestion must never overwrite a user's
choice" is enforced.

## References

- ADR-0010 (concept similarity: co-occurrence vs vector — why `<=>` and why 0.32)
- ADR-0013 (cross-aggregate reference validation — ownership checked before the
  write, which is why suggested ids need no extra check)
- ADR-0012 (orphan concept cleanup — why a second concept-creating path is a
  problem)
- ADR-0004 (Gemini embeddings — the provider and its limits)
- PRD §4.2 (`NoteConcept`, `LinkSource`), §6.5 (note endpoints)
- `apps/api/src/domain/note/note.entity.ts` — `replaceConcepts`, `suggestConcepts`
- `apps/api/src/modules/notes/note-concept-suggester.service.ts` — the suggester
- `apps/api/src/infrastructure/persistence/prisma-concept.repository.ts` —
  `findNearestToVector`
- `apps/web/src/components/notes/NoteConceptTags.tsx` — the batch confirm UI
