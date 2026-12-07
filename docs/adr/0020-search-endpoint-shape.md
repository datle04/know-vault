# ADR-0020: Group Search Results by Type Instead of Fusing Them

**Status:** Accepted
**Date:** 2026-12-07
**Deciders:** Đạt
**Context:** Phase 6 PR 8, Exploration 1 (Search)

## Context

PRD section 6.7 specifies one endpoint:

```
GET /api/search ?q=&type=&limit=   → SearchResult[]
  type: 'all' | 'articles' | 'notes' | 'concepts'
```

A flat `SearchResult[]` for `type=all` requires a single order across articles,
notes and concepts. Exploration 1 built a judged corpus of 48 queries over 48
articles, and every number in `docs/explorations/01-search.md` is an article
number. Nothing in that corpus says whether an article should outrank a concept
for a given query, and nothing else in the project does either.

The three types are also not equally equipped. Articles have the retriever
ADR-0018 shipped: `HybridRetriever(FtsRetriever 'any', VectorRetriever 'exact',
k=10, [1, 4])`. Concepts have `Concept.embedding`, populated by
`ConceptEmbeddingService`. Notes have a `Note.embedding` column that **no code
path writes**, so semantic search over notes is not available — not rejected on
evidence, simply absent.

One more asymmetry drove the response shape: a note has no `title`. An article
result is identifiable from one line; a note result is not identifiable from
anything the row carries.

## Decision

Six parts.

**1. Group results by type.** The response is an object with one key per
requested type, each holding `{ results, hasMore }`:

```json
{
  "query": "pending list",
  "articles": { "results": [...], "hasMore": false },
  "notes":    { "results": [...], "hasMore": true },
  "concepts": { "results": [...], "hasMore": false }
}
```

This deviates from the PRD's `SearchResult[]`. The deviation is the point: a
flat list would publish a cross-type order that no measurement supports, and it
would be impossible to tell later which part of the ordering was earned and
which was an artifact of whichever fusion constant happened to be chosen.

**2. A type that was not requested is absent, not empty.** `type=notes` returns
no `articles` key at all. An empty array would claim the type was searched and
found nothing, which is a different fact.

**3. Articles reuse the shipped retriever; notes and concepts get FTS.**
`SearchModule` imports `ArticlesModule` for `SEARCH_RETRIEVER` rather than
constructing a second article retriever, so the endpoint cannot drift from the
configuration Exploration 1 measured. `NOTE_SEARCH_RETRIEVER` and
`CONCEPT_SEARCH_RETRIEVER` are `FtsRetriever` with `mode: 'any'` over new
sources. This is Approach A for two of the three types, and it is unmeasured for
them: there is no judged corpus for notes or concepts, so "FTS is enough here"
is a statement about effort, not about quality.

**4. `FtsRetriever` is parameterised by table.** An `FtsSource` descriptor
carries the table and the indexed text expression. `ARTICLE_FTS.label` is
`'fts'`, so retriever names stay `fts` and `fts-any` and the four committed
Exploration 1 reports keep their keys; the generalisation was verified by
re-running the benchmark and matching every quality digit.

`ftsQuery` and `ftsVector` moved out of the retriever so the snippet highlighter
uses the same `tsquery` as the retriever that matched. Two independent copies
would eventually emphasise different terms than the ones that produced the hit,
and no test would catch it.

**5. Snippets come from `ts_headline`, with non-HTML markers.** Postgres
defaults to `StartSel=<b>`, `StopSel=</b>`. The snippet is user content, and
notes and articles are rendered as markdown, so returning HTML assembled from
user text is an injection path. The markers are `«` and `»`, exported as
`SNIPPET_MARK_START` / `SNIPPET_MARK_END` and composed into the options string
so the two cannot drift apart.

`FtsHighlighter` is deliberately not part of the `Retriever` interface. It runs
on one hydrated page, never on a result set, because its cost scales with
**document length** — the first thing in search that does. Everything else
scales with corpus size or result count.

**6. `limit` applies per type.** `type=all&limit=10` can return 30 rows. Each
group answers `hasMore` by requesting `limit + 1` and slicing, the pattern
ADR-0018 established for `/articles?search=`.

## Alternatives Considered

### Alternative A: flat `SearchResult[]`, fused with RRF

- Pros: matches the PRD literally; one list is simpler for a UI to render; RRF
  is already implemented and tested.
- Cons: RRF fuses _ranked lists of the same items_. Here the lists are disjoint,
  so every document appears in exactly one list and its fused score is
  `w/(k+rank)` with no agreement term at all — the formula degenerates into
  "interleave by rank, weighted by type". The weights would then be the entire
  ranking, chosen by taste. Exploration 1's lesson was that a number narrower
  than its own noise floor is not a result; a ranking with no judgements behind
  it is the same mistake with no number at all.

### Alternative B: flat list ordered by raw score

- Pros: no new constants.
- Cons: `RetrievalHit.score` is documented as comparable within one retriever
  and not across them. `ts_rank` on a note and a fused RRF score on an article
  are different units. Sorting them together would produce a stable-looking
  order that means nothing.

### Alternative C: drop `type=all`, make `type` required

- Pros: the most honest contract — the server never implies an order it cannot
  defend, and the client makes three requests if it wants three types.
- Cons: three round trips for the common case, and the client then has to decide
  the display order anyway, so the question is moved rather than answered. It
  also deviates from the PRD further than grouping does.

### Alternative D: hybrid retrieval for concepts too

- Pros: `Concept.embedding` exists and is populated, so it is available today.
- Cons: asymmetric with notes for no reason the user can see, and unmeasurable:
  with no judged concept queries, there is no way to know whether hybrid beats
  FTS on concept names. Shipping the more complex option without evidence is the
  failure mode Exploration 1 was built to avoid.

### Alternative E: snippet by truncating content in the application

- Pros: no SQL, no cost that scales with document length.
- Cons: a fixed prefix is exactly the bug that made rerank v1 look like it hurt
  keyword queries — the 300-character excerpt omitted terms at offsets 2115 and
  2624, and the fix was showing the model the passage that actually matched.
  Repeating that in the UI layer would hide the matched term from the user
  instead of from a model.

### Why we chose what we chose

Grouping is the only shape that neither invents a ranking nor forces the client
into three requests. It is also honest about what Exploration 1 does and does
not cover: the article group is measured, the other two are not, and the
response structure makes that visible instead of blending the measured with the
unmeasured into one list.

## Consequences

**Easier.** The UI decides how to present the three groups, which is a product
decision and belongs there. Adding a fourth searchable type is a source
descriptor, a GIN index and a provider factory. If a judged cross-type corpus
ever exists, fusion can be added behind a new `type` value without breaking the
grouped contract.

**Harder.** The deviation from PRD 6.7 means the PRD and the code disagree until
one is updated; this ADR is the record, and the PRD row should be amended rather
than left to be discovered. A client wanting a single blended list has to build
it, and will have to choose the ordering this ADR declined to choose.

`limit` per type means `type=all&limit=50` fetches up to 153 rows of fusion
depth on the article side plus two full FTS pages, and then runs `ts_headline`
over up to 150 documents. Nothing measures that today.

Full-text search now rests on three expression indexes that Prisma cannot model,
so every `prisma migrate diff` prints `DROP INDEX` for each and every migration
touching them is hand-written. That procedure was already forced by an unrelated
problem — Neon's pgvector default moved to 0.8.7 while the dev branch has 0.8.1,
so `prisma migrate dev` offers to reset the schema holding the judged corpus —
but the index count makes the coupling worse. `OPEN_QUESTIONS.md` entry 6 weighs
a stored `tsvector` column against it.

A SQL failure in one group fails the whole request. This is deliberate and the
opposite of the fail-open rule in ADR-0018: there, the semantic side depends on
an HTTP call that can rate-limit, so degrading is correct. Here all three sides
are local SQL, and a failure is a bug — partial results would hide it.

Finally, `Note.embedding` is now documented as dead in two places rather than
fixed. Notes are searchable lexically and not semantically, and the column
promises otherwise to anyone reading the schema.

## References

- ADR-0018 — search architecture, the retriever this endpoint reuses
- `docs/explorations/01-search.md` — what the article numbers cover
- PRD section 6.7 — the specification this deviates from
- `apps/api/src/modules/search/search.service.ts`
- `apps/api/src/common/retrieval/fts-source.ts`
- `apps/api/src/common/retrieval/fts-highlighter.ts`
- `OPEN_QUESTIONS.md` entries 6, 8, 9, 11
