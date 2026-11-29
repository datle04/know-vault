# ADR-0014: Gamification as a Reward Layer over Existing Data

**Status:** Accepted — extended by Addendum 1 (2026-11-30), which adds requirements and reverses nothing  
**Date:** 2026-11-28  
**Deciders:** Đạt  
**Context:** Exploration 7 — scheduled after PRD Phase 7. Decisions taken during phase G0 of `docs/proposals/GAMIFICATION_PROPOSAL.md`.

## Context

The learning loop works end to end: save an article, AI extracts concepts and
generates questions, SM-2 schedules reviews. What it does not do is make a person
want to come back tomorrow. `docs/DESIGN_SYSTEM.md` describes a light RPG shell
around that loop — tomes, runes, a daily boss made of the cards you owe — and
`docs/proposals/GAMIFICATION_PROPOSAL.md` proposes the backend for it.

Three constraints from the design system shape every decision below:

- **Never punish.** No lives, no XP loss, no streak shaming.
- **Honest numbers.** Every number shown must be explainable from real data.
- **The game must not distort learning.** Rewards favour spaced, effortful
  recall, not volume.

The third constraint is the one that does real work. A reward layer on a spaced
repetition system can quietly destroy the thing it decorates: if a higher
self-graded quality pays more XP, the rational move is to over-grade, and
over-grading tells SM-2 to stretch intervals past the point where recall still
succeeds. The game would then be paying the user to forget.

Phase G0 audited twelve assumptions in the proposal against the code. Three were
wrong, and the corrections changed the decisions rather than just the plan:

- **A4 was wrong in a way that matters.** The proposal assumed one endpoint with
  server-side grading. In fact `POST /reviews/:id/attempt` takes a
  client-supplied `quality`, and `POST /reviews/:id/evaluate` asks Gemini for a
  quality and **also** commits an SM-2 attempt. Calling both for one question
  grades the same recall twice: two `ReviewAttempt` rows, two EF updates, two
  interval multiplications.
- **A7 was wrong.** `Entity.pullEvents()` exists in `domain/shared/entity.ts`
  and is never called anywhere. `@nestjs/event-emitter` is not installed. The
  domain-event infrastructure is decorative.
- **A12 is no longer true.** The Go migration was considered on 2026-11-27 and
  dropped, so §7.6 of the proposal — preparing portable test vectors — has no
  motivation left.

Two assumptions turned out to be already satisfied: edge provenance
(`CO_OCCURRENCE` / `VECTOR` / `USER_CREATED`) is already computed and returned
by `IConceptRepository`, so the proposed `ConceptLink.method` column is not
needed; and the review UI already ships the full 0–5 grade scale.

## Decision

**Gamification ships as Exploration 7 after PRD Phase 7, as a read-model and
reward layer that adds three tables and changes no existing semantics. XP is
stored in an append-only ledger; everything derivable from SM-2 is computed at
read time; and the user's own grade cannot influence their own reward.**

Eleven decisions, recorded in §9 of the proposal:

| #   | Decision                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------- |
| D11 | After Phase 7, framed as Exploration 7 with a before/after retention metric.                                                 |
| D1  | Hybrid: `XpEvent` + `UserProgress` for XP and streak; mastery, rarity and boss HP derived from SM-2 at read time.            |
| D2  | `@nestjs/event-emitter` as the bus, with events originating in the aggregate and delivered via `pullEvents()` after save.    |
| D3  | Keep the 0–5 grade scale the MVP already ships.                                                                              |
| D4  | `evaluate` becomes read-only; only `attempt` commits an SM-2 attempt.                                                        |
| D5  | Quality leaves the XP formula: any pass is 40 XP, a fail is 5, quality 5 gets a cosmetic CRIT only.                          |
| D6  | Boss HP is snapshotted per day in `DailyQuest`.                                                                              |
| D7  | Rarity is computed per query, not denormalised.                                                                              |
| D8  | A streak day is a review attempt **or** a finished tome.                                                                     |
| D9  | On by default; calm mode hides the chrome but still records XP.                                                              |
| D10 | `ReadingProgress` (§6.1) moves into G3; `ConceptLink.method` (§6.6) dropped as already-existing; the rest stay out of scope. |

Three prerequisites are separated out as their own work, because they are
pre-existing debt that gamification merely exposed:

- **P1** — split `evaluate` from `attempt` (D4), removing the double-commit.
- **P2** — make reprocessing safe: stage 2 must clear existing `ArticleChunk`
  rows and stage 5 must not duplicate questions. Phase 7 work.
- **P3** — decide `Review` indexing: `EXPLAIN ANALYZE` the
  `Review → Question → Article.userId` join and consider denormalising `userId`
  onto `Review` with an index on `(userId, nextReviewAt)`. Phase 9 work, and
  every G1 read endpoint depends on it.

## Alternatives Considered

Only the decisions where the chosen option went against the proposal's own
recommendation, or where the reasoning is not obvious, are expanded here. The
rest are in §9 of the proposal with their trade-offs.

### D5 — how to stop the reward from corrupting the grade

The proposal offered three options: cap XP by the Oracle's suggested quality,
flat XP for any pass, or accept the bias.

- **Cap by the Oracle** (`min(userQuality, oracleSuggested + 1)`): keeps a
  graded reward, but a self-grade of 5 against an Oracle 3 still awards 4's
  value. The user still moves their own reward.
- **Accept the bias**: single-user app, honour system. Rejected — it contradicts
  the design system's own third principle, and it is indefensible under
  questioning.
- **Flat XP for any pass** (chosen): quality has no effect on the award at all.

The deciding argument was stated as a principle rather than a preference: _if
quality affects XP, the user must not be the one deciding their own XP._ That
rules out the Oracle cap as well as accepting the bias, and leaves exactly one
option. A fourth idea — count quality but only when the Oracle assigned it —
was also rejected: XP would then depend on the 50/day AI quota, so the same
recall would pay differently depending on where it fell in a session, which is
a number nobody can explain.

Quality continues to feed SM-2 unchanged. Only the reward is flattened.

### D2 — where domain events come from

The original question was "which transport": event emitter, BullMQ, or a direct
call. The audit turned it into a different question, because no transport exists
at all and `pullEvents()` is dead code.

- **BullMQ**: durable with retries, but the latency costs the `xpGained` the
  attempt response needs for the `+40 XP` animation, and it is a queue for a
  single INSERT. Exploration 2 moved article processing to a queue because that
  work takes 30–60 seconds and calls AI; XP takes milliseconds.
- **Direct call from each service**: fewest layers and the clearest stack
  traces, and it could share a transaction so XP can never be lost — except the
  repositories take no transaction context (ADR-0013), so that would need a Unit
  of Work refactor first. Without it, direct calls are two transactions as well,
  only with four modules now depending on `ProgressionModule`.
- **Event emitter, services emit** (the proposal's recommendation): low
  coupling, but every call path has to remember to emit, and forgetting one
  loses XP silently.
- **Event emitter, aggregates emit** (chosen): the aggregate records what
  happened and the service dispatches generically after save. Because `attempt`
  and `evaluate` both call `Review.recordAttempt`, an event sourced from the
  aggregate cannot diverge between them — exactly the failure mode the previous
  option invites, in exactly the place where it already nearly happened.

Cost: reconciling `Review.pullNewAttempts()` with `pullEvents()`, and making
`Note` and `Highlight` extend `Entity`. A listener failure still loses XP; it is
caught, logged at ERROR, and repaired by the idempotent backfill.

### D7 — rarity stored or computed

The proposal recommended denormalising `Article.rarity` on the grounds that it
is static after processing. It is not: `ArticleConcept.manualOverride` exists, so
a user can add or remove concept links by hand, and reprocessing replaces the
set. A stored column would be a second source of truth that drifts from the
first. Computing it is one aggregate over a table with a composite primary key on
`[articleId, conceptId]`.

Accepted cost: the library cannot be sorted or filtered by rarity without
computing it for every row. Revisit if that feature is wanted.

### D8 — what keeps a streak alive

The proposal recommended counting review attempts only, as the simplest rule
aligned with retention. Rejected for a reason specific to spaced repetition: on a
day when nothing is due, the only way to satisfy that rule is to review cards
early, and reviewing early is worse for retention than not reviewing. The rule
would make the game push against the learning on precisely those days.

Counting "review attempt or finished tome" removes that pressure. The cost is a
dependency: finishing a tome needs `ReadingProgress`, which does not exist — so
D10 pulls it forward into the same phase as the streak, rather than shipping a
rule that changes behaviour two phases later.

### D3 — grade scale

The proposal recommended a five-button scale mapping to qualities 0, 2, 3, 4, 5.
The audit's escape clause fired: the MVP already ships all six buttons
(`reviews.grades.0`–`.5`) and existing `ReviewAttempt` rows use that scale.
Beyond the migration cost, SM-2's easiness term separates the low grades
materially — 0 gives −0.80, 1 gives −0.54, 2 gives −0.32 — so collapsing them
discards signal the algorithm actually uses. And since D5 removed quality from
the XP formula, the button count no longer affects rewards at all. Gamification
restyles and relabels the buttons; the submitted values do not change.

## Consequences

**What becomes easier:** the game is additive. Three new tables (`XpEvent`,
`UserProgress`, `DailyQuest`, plus `ReadingProgress` in G3) and additive fields
on existing responses; no existing endpoint changes meaning except the `evaluate`
split, which is a bug fix. Calm mode is a read-side concern, so turning the game
off changes nothing about what is recorded. Every number has a documented
formula, and `GET /progression/xp-events` can answer "why do I have this XP".

**What becomes harder:**

- G1 has to build a users module and a preferences endpoint from scratch —
  neither exists — in order to store a timezone.
- G2 has to build the domain-event infrastructure for the first time, which is
  real work the proposal had budgeted as "pick a mechanism".
- Every read-model query traverses `Review → Question → Article.userId` with no
  supporting index. P3 has to be settled first or the boss and mastery screens
  will be slow on Neon's free tier.
- The progression read-models are query-shaped logic whose correctness lives in
  SQL, and the repository tests mock Prisma. Either the read side ships with
  thin coverage or the testcontainers debt is paid first.

**What this commits us to:** XP rules are versioned (`ruleVersion` on every
ledger row) so the table can change without rewriting history, and the backfill
is idempotent via `@@unique([kind, sourceType, sourceId])` so it doubles as a
repair tool. Deletions never revoke XP; caps prevent farming instead.

**Explicitly out of scope:** leaderboards and anything social, a spendable
currency, cosmetics, and the optional content features (atlas regions,
in-article checkpoints, fog-of-war suggestions, précis) which each need their own
ADR and AI-cost estimate. "Scribe stages" UI is blocked on Phase 7 — the
`JobLog` table exists but nothing writes to it.

## Addendum 1 — requirements from the "Vigil" UI (2026-11-30)

The UI direction changed from "Quest" to "Vigil" and
`docs/proposals/GAMIFICATION_ADDENDUM.md` collected what the redrawn screens ask
of the backend. **No decision above is reversed.** D1–D11 and P1–P3 stand as
written, including D3 (the six buttons keep values 0–5) and D5 (no
quality-dependent XP).

Five additions, three of which cost nothing new:

| #   | Addition                                                          | Lands in            |
| --- | ----------------------------------------------------------------- | ------------------- |
| N1  | Structured Oracle feedback: key points with ✓/✕ and matched spans | G4, **after P1**    |
| N2  | Interval and ease-delta preview on every grade button             | **with P1**         |
| N3  | Display vocabulary: knowledge / Vigil / seal / level title        | G1 (next-intl only) |
| N4  | Highlight overlap rules                                           | **already shipped** |
| N5  | Composed "lore" descriptions for tomes and runes                  | G1 (web only)       |

Four points are worth recording as decisions rather than as plan:

**N4 was already decided, the other way.** The addendum proposed anchoring
highlights to rendered plain text (its AQ2). ADR-0015 chose offsets into
`Article.content` and shipped them in PR #24 two days earlier. The proposed
reason — that Markdown offsets drift with syntax — does not apply here, because
content changes only through reprocessing, which replaces it wholesale, whereas
a rendered projection is never stored and would make every offset depend on a
renderer that could then never be changed. AQ2 is closed in favour of ADR-0015.
The overlap rule, the 409 and the half-open "touching ends do not overlap"
semantics all already exist; only the error code differs by name
(`HIGHLIGHT_OVERLAPS_EXISTING`), and the addendum is the cheaper document to
correct. Edge-drag extension via `PATCH /highlights/:id` remains genuinely new:
ADR-0015 records "No PATCH" as a deliberate consequence, so adding it needs the
"except myself" clause in the overlap check and an amendment to that ADR. It is
Phase 5 reader work, not gamification.

**Key points are a property of the question (AQ1).** They are generated by their
own lazy AI call and stored in `Question.keyPoints Json?`; `evaluate` only
matches against them. This keeps P2 out of the dependency chain, works for
questions that already exist, and makes the quota fallback honest — the
self-check list can be fetched when no evaluation is available. It costs two
prompt templates and two AI calls the first time a given question is answered.

**N2 ships with P1, not with G4.** `previewAll()` is a loop over qualities 0–5
on top of the existing pure `calculateSM2`, with no AI and no schema change, and
P1 is already rewriting those two endpoints. Holding it until after Phase 7
would be sequencing for its own sake. One correction to the addendum's
rationale: for `repetitions` 0 and 1, `calculateSM2` returns an interval of 1 and
then 6 for _every_ passing quality, so the intervals are not merely similar but
identical, and the ease delta is the only thing that distinguishes the passing
buttons on a card's first two reviews.

**N1 is blocked on P1.** `ReviewsService.evaluate()` still calls
`review.recordAttempt()`, so the double-commit D4 describes is still live.
Extending that response before splitting the endpoint would build on the bug.
The v2 template also needs `maxTokens` above the current 512 — key points plus
quoted evidence will not fit, and truncated Gemini output has already caused one
incident in this codebase — and `zod`, today a dependency of `packages/shared`
only, has to be added to `apps/api` to validate the response.

**A reference went stale.** The Context and References below cite
`docs/DESIGN_SYSTEM.md` for the "Quest" vocabulary. That file has been rewritten
for "Vigil". Nothing in D1–D11 depends on the words — D5 removed quality from the
XP formula and D3 kept the submitted values — but the citation now points at a
document that says something else. N3 renames UI strings only: no field, DTO or
table is renamed, and `XpEvent` / `totalXp` keep their names.

Out-of-scope items stay out of scope even though the new mockups draw them:
atlas regions, in-article checkpoints, fog-of-war runes, précis, and Scribe
stages, which remains blocked on Phase 7. The UI degrades gracefully when they
are absent.

## References

- `docs/proposals/GAMIFICATION_PROPOSAL.md` — full proposal, §9 decisions with
  reasoning, §11 audit findings
- `docs/proposals/GAMIFICATION_ADDENDUM.md` — Addendum 1's source: §4 holds the
  reconciliation against the code, §3 the AQ1–AQ3 decisions
- ADR-0015 (highlight anchoring) — closes the addendum's AQ2, and records the
  "No PATCH" consequence that edge-drag extension would amend
- `docs/DESIGN_SYSTEM.md` — the "Quest" vocabulary and the three principles
- PRD Section 12 (phase roadmap), Section 6.4 (review endpoints)
- ADR-0006 (repository pattern), ADR-0007 (AI answer evaluation — the endpoint
  D4 changes), ADR-0009 and ADR-0010 (edge provenance, which A6 found already
  solved), ADR-0013 (no transaction context on repositories, which constrains D2)
- `apps/api/src/domain/shared/entity.ts` — the unused `pullEvents()` D2 revives
- `apps/api/src/modules/reviews/reviews.service.ts` — the double-commit P1 fixes
