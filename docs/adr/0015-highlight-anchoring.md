# ADR-0015: Anchoring Highlights to Markdown Source Offsets

**Status:** Accepted  
**Date:** 2026-11-28  
**Deciders:** Đạt  
**Context:** Phase 5 — Notes + Highlights, PR 3 (highlights)

## Context

A highlight has to survive a page reload and point at the same words. That means
storing a position, and the only question that matters is _a position in what_.

ADR-0011 made `Article.content` a Markdown string, which splits the problem in
two. The user selects in rendered HTML, where `**B-tree**` is six characters.
The stored text has eleven. No amount of counting characters in the DOM produces
an offset into the source, because the two strings are different lengths at every
point after the first piece of inline markup.

Three further constraints:

- The schema already has `Highlight.startPos` / `endPos` as `Int` and a cached
  `text` column (PRD §4.2, §6.6), so the shape was fixed before this decision.
- `Highlight` has no `userId`. Ownership runs through its article, as
  `PrismaNoteRepository.referencesBelongToUser` already assumed.
- Article content is not immutable. Reprocessing replaces it, and the markdown
  backfill rewrote it for three articles in this very phase. An anchor must be
  able to notice that the ground moved.

## Decision

**A highlight is a half-open character range `[startPos, endPos)` into the stored
Markdown, with the covered source text cached alongside it and verified on write.
Both directions of the mapping go through the hast tree's
`position.start.offset`, in a single rehype plugin.**

Five decisions follow from that sentence.

### Half-open intervals

`[start, end)` matches `String.prototype.slice`, matches DOM `Range`, makes
`length` equal `end - start` with no `+1`, and — the reason that actually earns
its place — makes _adjacent_ and _overlapping_ different things without any
arithmetic. `[0,5)` and `[5,10)` touch and do not overlap. The predicate is

```
a.start < b.end && b.start < a.end
```

Writing `<=` there would stop a user highlighting two consecutive sentences. The
rule lives in exactly one place, `HighlightRange`, with a property test whose
generator produces adjacent pairs on purpose
(`apps/api/src/domain/highlight/highlight-range.vo.spec.ts`).

### The cached text is a check, not just a convenience

PRD already specified `text` in the request body. Rather than treat it as display
data, it is used as an optimistic-concurrency check on the anchor, the same shape
as an ETag but keyed on the content being anchored instead of a version number:

- The entity requires `text.length === range.length`. This is cheap, needs no
  content, and catches the most likely bug in the feature — offsets measured in
  the source and text taken from the rendered DOM.
- The repository requires `content.slice(startPos, endPos) === text`, which also
  subsumes a bounds check, and returns `ANCHOR_MISMATCH` otherwise.

Without the second check, a client holding stale content would silently store a
highlight over the wrong words.

### One rehype plugin owns both directions

`rehypeHighlights` runs after remark-rehype, where every text node still carries
`position.start.offset` into the original Markdown. It wraps each text node in a
`span` with `data-src-start`, and emits `mark` for the parts a highlight covers.

Rendering falls out of that. So does reading a selection back: because each
anchor holds exactly one text node, `selection.startOffset` is already an offset
within that node, so `data-src-start + offset` is the source offset — no counting
of siblings, no assumption that rendered length matches source length.

`Range.startContainer` / `endContainer` are used rather than
`Selection.anchorNode` / `focusNode`, because a right-to-left drag puts the anchor
after the focus while a Range is always in document order.

### Overlaps are rejected

A highlight may not overlap another on the same article; the API answers 409
`HIGHLIGHT_OVERLAPS_EXISTING`. Nested `<mark>` elements would complicate both the
rendering and the offset mapping, and a user who wants a wider passage can delete
and re-select. The cost is that two colors cannot be layered on one phrase.

The check reads the article's existing highlights and runs the domain predicate
rather than expressing the condition in SQL, so the `<` versus `<=` decision is
not duplicated into a query string that no property test covers.

### Errors are distinguishable

| Failure                              | Status | Code                          |
| ------------------------------------ | ------ | ----------------------------- |
| Article missing or another user's    | 404    | `ARTICLE_NOT_FOUND`           |
| Content no longer spans the text     | 409    | `HIGHLIGHT_ANCHOR_MISMATCH`   |
| Range overlaps an existing highlight | 409    | `HIGHLIGHT_OVERLAPS_EXISTING` |
| Entity invariant violated            | 400    | `HIGHLIGHT_INVALID`           |

Two different 409s because the client does different things: a mismatch means
refetch the article and recompute, an overlap means tell the user. 404 rather
than 403 for an article that exists but is not the caller's, per ADR-0013 — a 403
would confirm the id exists and turn the endpoint into an enumeration oracle.

## Alternatives Considered

### Alternative A: Offsets into a derived plaintext projection

Render the Markdown to plain text, anchor against that, and re-derive the
projection whenever rendering.

- Pros: one coordinate space for both the UI and storage; no inline-markup
  arithmetic anywhere.
- Cons: the projection is not stored, so it must be reproduced identically
  forever. Any change to the renderer — a remark plugin, a GFM option, how a
  table or a code fence flattens — shifts every stored offset at once, silently.
  Correctness would depend on a function nobody is allowed to edit.

This was the direction chosen earlier in the phase, before the content format
moved to Markdown. Storing Markdown made the source itself a stable coordinate
space, which removed the projection's only advantage.

### Alternative B: Text quote anchoring

Store the quoted text plus a prefix and suffix, and re-locate it by searching,
as the W3C Web Annotation `TextQuoteSelector` does.

- Pros: survives edits to unrelated parts of the document, which is exactly the
  case offsets lose.
- Cons: needs fuzzy matching to be useful, so it has failure modes that are hard
  to explain to a user, and a repeated phrase requires the prefix/suffix window
  to be tuned. It also costs a search per highlight at render time instead of an
  integer comparison.

Worth revisiting if content ever becomes editable in place. Today content changes
only through reprocessing, which replaces it wholesale — and in that case a quote
search would re-anchor to a plausible-looking wrong spot, where offsets at least
report `ANCHOR_MISMATCH`.

### Alternative C: DOM path anchoring

Store an XPath or CSS path to a node plus an offset inside it.

- Pros: no mapping between coordinate spaces at all.
- Cons: binds stored data to the rendered DOM shape, so changing a component or
  a Tailwind wrapper invalidates highlights. It also only works in a browser; the
  server could not validate an anchor at all.

### Alternative D: Store rendered HTML with inline markers

- Pros: trivial rendering.
- Cons: the stored content stops being the source of truth, `rehype-raw` would
  become necessary to render it, and that is the XSS hole that
  `MarkdownContent.tsx` deliberately avoids.

## Consequences

**What becomes easier:** the server can validate an anchor without a browser,
which is what makes `ANCHOR_MISMATCH` possible at all. Rendering, the selection
toolbar and any future export share one notion of position. PR 4's note-concept
tagging and any later "jump to highlight" feature need no new anchoring work.

**Accepted limitations:**

- **Escapes and character references break the 1:1 assumption.** For a text node,
  `end.offset - start.offset === value.length` holds for ordinary prose but not
  for `\*` or `&amp;`. The plugin checks the assumption per node and leaves
  violating nodes unsplit, so such a passage simply cannot be highlighted. A
  missing highlight is a better failure than one drawn over the wrong words.
- **Offsets are UTF-16 code units**, matching `slice` and `Selection`. A boundary
  inside a surrogate pair would produce a lone surrogate, but browsers do not
  place a caret there, so this is not reachable from the UI.
- **The overlap check races.** Two concurrent creates can both pass the check and
  both insert. Unlike the note case there is no unique constraint that can
  express it; the correct fix is a PostgreSQL exclusion constraint:

  ```sql
  CREATE EXTENSION btree_gist;
  ALTER TABLE "Highlight" ADD CONSTRAINT highlight_no_overlap
    EXCLUDE USING gist ("articleId" WITH =, int4range("startPos", "endPos") WITH &&);
  ```

  `int4range(a, b)` is half-open by default, so it encodes the same rule. Not done
  now: Prisma cannot model an exclusion constraint, so it needs a hand-written
  migration, and at single-user scale the race is unreachable.

- **A corrupt row fails loud.** `Highlight.reconstitute` validates, so one row
  whose `text` no longer matches its range makes `GET /articles/:id` fail rather
  than hiding the row. Consistent with `toHighlightColor` throwing on an unknown
  color. At multi-user scale this becomes skip-and-log.
- **A mismatch is reported, not repaired.** The reader shows a message telling the
  user to reload; it does not refetch and recompute by itself.
- **No PATCH.** PRD §6.6 has only create and delete, so the repository method is
  named `create`, and the overlap check needs no "except myself" clause. Adding
  recolour later means adding that clause.

**Deviation from the aggregate rule:** "no two highlights overlap" is an invariant
over a set, so in strict DDD it belongs to the aggregate owning the set, which is
`Article`. Loading `Article` with its full content and every highlight on each
write is too expensive for the benefit, so the invariant is enforced at the
repository boundary instead — the same place ADR-0013 put cross-aggregate
reference checks. The entity still owns the predicate; only the loading of the
set lives outside.

**Deleting a highlight keeps its note.** `Note.highlightId` is `onDelete: SetNull`,
so the note survives as an article note. The confirmation copy says so, because a
UI that implies otherwise would have the note reappear elsewhere unexplained.

## References

- ADR-0011 (article content as Markdown — why a source coordinate space exists)
- ADR-0013 (cross-aggregate reference validation — 404 over 403, checks before
  the write)
- ADR-0006 (repository pattern — ownership at the boundary)
- PRD §4.2 (`Highlight` schema), §6.6 (highlight endpoints)
- W3C Web Annotation Data Model, `TextQuoteSelector` — Alternative B
- `apps/api/src/domain/highlight/highlight-range.vo.ts` — the interval algebra
- `apps/api/src/infrastructure/persistence/prisma-highlight.repository.ts` — the
  three checks before the insert
- `apps/web/src/lib/markdown/rehype-highlights.ts` — source offsets onto the DOM
- `apps/web/src/lib/markdown/selection-offsets.ts` — the DOM back to source
