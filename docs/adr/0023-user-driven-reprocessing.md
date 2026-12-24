# ADR-0023: Reprocessing Is a User Action, Not an Operator Dashboard

**Status:** Accepted
**Date:** 2026-12-24
**Deciders:** Đạt
**Context:** Phase 7, PRD "job monitoring dashboard" and "dead letter queue"

## Context

PRD Phase 7 lists a job monitoring dashboard and a dead letter queue. The DLQ
already exists in substrate: ADR-0022 set `removeOnFail: false`, so every failed
job stays in BullMQ's failed set. What was missing was any way to see a failure
or act on one.

A query against the `dev` branch on 2026-12-24 shows the size of the gap: 11 of
17 articles sat in `FAILED`, none ever retried, and nothing in the product
surfaced them. The user's only recovery was to notice an article had no
questions and save the URL again.

"Monitoring dashboard" has two plausible readings, and they differ in their
authorization model rather than in their UI.

## Decision

Reprocessing is a per-user action on the user's own article, not an operator
view of the queue.

- `GET /api/articles?status=FAILED` — the existing list endpoint gains a
  `status` filter, scoped as every article query already is, by `userId` from
  the JWT. `processingError` joins the selected fields.
- `POST /api/articles/:id/reprocess` — resets the article to `PENDING`, clears
  `processingError`, and enqueues the pipeline again. Returns `202 Accepted`:
  the job is queued, not finished.

Three rules fall out of the queue's own semantics:

**A retained failed job must be removed before re-enqueuing.** `jobId` is the
article id (ADR-0022, for deduplication) and `removeOnFail: false` keeps the
failed job alive. A plain `queue.add` is therefore deduplicated against the
corpse of the previous attempt and silently does nothing — no error, no job, a
button that appears to work. The endpoint calls `queue.remove(articleId)` first.

**`remove()` returning 0 means the job is running.** BullMQ documents the return
as 1 when removed and 0 when the job or a dependency is locked. That is exactly
the signal needed to refuse a reprocess of an article a worker is already
handling, so the endpoint answers `409 ARTICLE_PROCESSING_IN_FLIGHT` rather than
racing it.

**`PROCESSING` is retryable; `PROCESSED` is not.** An article stuck in
`PROCESSING` with no job in Redis is the fingerprint of Approach B — the process
died mid-pipeline and nothing holds a claim on it. Refusing to retry those would
leave them unrecoverable forever. `PROCESSED` is refused with
`409 ARTICLE_ALREADY_PROCESSED`, because regenerating a processed article would
run into ADR-0021's stage 5 skip and produce a confusing partial update, and
because a deliberate "regenerate" feature has to warn about losing review
history first.

The entity enforces the same rule as an invariant (`markForRetry()` throws on
`PROCESSED`), while the service checks first so the response carries an error
code rather than a 500. The invariant is the safety net, not the error path.

`status` combined with `search` is refused with
`400 ARTICLE_SEARCH_STATUS_UNSUPPORTED`. The search path ranks by relevance
across every status through the hybrid retriever; filtering its output after the
fact would break both the ranking and the `hasMore` computation that ADR-0018
built on one extra row. Refusing is honest where silently ignoring the filter is
not.

## Alternatives Considered

### Alternative A: Bull Board mounted on a route

- Pros: a complete queue UI for free — waiting, active, failed, retry buttons,
  job payloads — in about ten lines of wiring.
- Cons: it shows every user's jobs in one place, and this project has no admin
  role to put in front of it. Protecting it means hand-rolling a guard whose
  only failure mode is cross-user data exposure, against rule #3. It also
  answers an operator's question ("what is the queue doing?") when the question
  the product has is a user's ("why is my article broken?").

Rejected. The authorization surface is the whole argument: the per-user design
has no concept of viewing someone else's queue, so there is no hole to leave
open.

### Alternative B: Automatic reprocessing of everything in `FAILED`

- Pros: no UI at all; a scheduled sweep re-enqueues failures.
- Cons: the failure data says this would mostly burn quota. Of the 11 failures,
  9 are configuration errors — wrong model names, a wrong embedding dimension,
  an unset API key — that no number of attempts fixes. A sweep would retry them
  forever at three attempts each.

Rejected on the measurement. Retry at the job level already covers the transient
case within a run; a sweep adds cost without adding recoveries.

### Alternative C: A `reprocess` flag on `PATCH /api/articles/:id`

- Pros: no new route.
- Cons: a flag that triggers a side effect is not a field. `POST /:id/reprocess`
  says what happens, and `202` says it has not happened yet.

### Why we chose what we chose

The per-user shape is both the smaller security surface and the more useful
feature. It also puts ADR-0021's idempotency work to immediate use: reprocessing
is only safe to offer as a button because stage 2 upserts chunks and stage 5
refuses to duplicate questions.

## Consequences

**The 11 stranded articles on `dev` become recoverable** without touching the
database by hand.

**`processingError` is returned raw to the owner.** It is the provider's own
message — `[GoogleGenerativeAI Error] … [404 Not Found] models/… is not found`
— which means the client now learns the provider and model names from the URL
in that string. No credentials appear in it. This is a deliberate interim: the
right fix is to classify failures in `modules/ai/providers/`, where the HTTP
status is still in hand, and return a code the UI can translate. The 11 rows
already name the four classes that taxonomy needs — model not found, missing
key, dimension mismatch, malformed JSON, transient 503 — so the follow-up has
evidence rather than invention. Recorded in `TECH_DEBT.md`.

This does not contradict rule #4. That rule governs user-facing strings, which
must come from i18n keys; `processingError` is stored diagnostic data, shown
behind a details affordance, not a message the UI composes.

**Reprocessing is rate limited at 20/day per user** (`aiArticleReprocess`),
against 100/day for saving. It runs the whole pipeline, so it is an AI cost, and
a lower bound than saving is right because a reprocess is by definition a repeat
of work already paid for once.

**There is no frontend yet.** `GET /api/articles?status=FAILED` and the
reprocess endpoint have no consumer, the same gap `/api/search` has had since
Phase 6. Both are listed in `TECH_DEBT.md`.

**`Article.aiCost` accumulates across reprocesses.** ADR-0021 changed the write
to `{ increment }`, so an article reprocessed three times carries the sum. That
is the intended meaning — total spend on this article — but any per-article cost
figure in a report has to say so.

## References

- ADR-0022 — `jobId`, `removeOnFail: false`, and the worker options this
  endpoint has to work around
- ADR-0021 — reprocessing idempotency, without which this endpoint would
  corrupt data
- ADR-0018 — the search path whose ranking the `status` filter must not enter
- `docs/explorations/02-background-processing.md` — the 11 failures, grouped
