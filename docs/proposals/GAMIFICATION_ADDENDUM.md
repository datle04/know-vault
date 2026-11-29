# Addendum 1 to ADR-0014 / GAMIFICATION_PROPOSAL — requirements from the "Vigil" (B3) UI

|            |                                                                                                                                                                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status** | ACCEPTED — reconciled 2026-11-30 (§4 filled, AQ1–AQ3 decided in §3). Recorded as Addendum 1 in `docs/adr/0014-gamification-layer.md`; phases updated in proposal §8.                                                                          |
| **Date**   | 2026-11-29                                                                                                                                                                                                                                    |
| **Amends** | `docs/adr/0014-gamification-layer.md`, `docs/proposals/GAMIFICATION_PROPOSAL.md` (§8 phases, §9 decisions)                                                                                                                                    |
| **Why**    | The UI direction changed from "Quest" (pixel) to "Vigil" (B3: Souls-like restraint, see the design canvas pages B3–B6). The new screens ask the backend for a few things ADR-0014 did not cover. Nothing below reverses an existing decision. |

## 0. Instructions for Claude Code

1. Read ADR-0014 and §9/§11 of the proposal first — they are the source of truth.
2. For each item in §2, check it against D1–D11, P1–P3 and the current code. Write the result into §4 (table): _compatible / conflicts with Dx / needs code that does not exist_.
3. Walk Đạt through the open questions in §3, one at a time, with a recommendation.
4. Then append an **"Addendum 1"** section to ADR-0014 (do not rewrite the ADR) and update §8 of the proposal with the phase each item lands in.
5. No feature code. Same conventions as the proposal §0.5.

## 1. What did not change

- All of D1–D11 and P1–P3 stand as written.
- **D3 holds:** the B3 trial screen has been redrawn with the MVP's six buttons, values 0–5 (Blackout, Wrong, Almost, Hard, Good, Perfect). No mapping, no migration.
- **D5 holds:** the UI shows no quality-dependent XP. Quality 5 keeps only the cosmetic CRIT.
- Out-of-scope items stay out of scope even though the mockups draw them: atlas regions/constellation names (6.2), in-article checkpoints (6.3), fog-of-war runes (6.4), précis (6.5), Scribe stages (blocked on Phase 7). The UI must degrade gracefully when they are absent (e.g., Atlas without region labels).

## 2. New requirements

### N1 — Structured Oracle feedback (extends D4 / ADR-0007)

The trial screen shows the user's answer beside the expected answer, the **key points** of the expected answer with ✓/✕, and **underlines** the parts of the user's answer that matched.

- `POST /reviews/:id/evaluate` (read-only after P1) additionally returns:
  ```ts
  {
    suggestedQuality: 0..5,            // as today
    feedbackKey?: string,              // existing feedback, unchanged
    keyPoints: { id: string; text: string; matched: boolean; evidence?: string }[],
    matchedSpans: { start: number; end: number; keyPointId: string }[]   // offsets into userAnswer
  }
  ```
- **The model returns quoted evidence, not offsets.** The backend locates each `evidence` substring in `userAnswer` (normalised whitespace, case-insensitive) to compute `matchedSpans`; if not found, the point stays `matched` but gets no underline. LLMs are unreliable at character offsets.
- Prompt change → new versioned template `evaluate-answer.v2` (PRD §7.3), parsed with a Zod schema; on parse failure fall back to v1 behaviour (no key points).
- **Quota fallback (50 AI calls/day):** when evaluation is unavailable, the UI still shows the expected answer and the key points as an unchecked self-check list — so key points must be obtainable without an AI call (see AQ1).

### N2 — Interval preview for every grade

Each grade button shows "next encounter in N days · ease ±x".

- Pure function over the existing SM-2 domain service: `previewAll(reviewState) → { quality, nextIntervalDays, easeDelta }[]` for 0–5. No AI, no writes, property-tested alongside `sm2.service`.
- Returned inside the `evaluate` response **and** from a cheap `GET /reviews/:id/preview` for the self-grade path that skips evaluation.
- Show **ease delta** as well as the interval: with SM-2, passing grades (3–5) often give nearly the same next interval; the real difference is the ease change. Compute with the project's actual `sm2.service`, not with numbers from the mockup.

### N3 — Display vocabulary (UI only)

| Concept                  | Old UI term ("Quest") | New UI term ("Vigil")                        |
| ------------------------ | --------------------- | -------------------------------------------- |
| XP                       | XP                    | **knowledge**                                |
| Streak                   | streak                | **Vigil** (shown as a Roman numeral)         |
| Mastery of a tome / rune | mastery bar           | **seal** (always shown with the % beside it) |
| Level                    | Lv 7                  | Level 7 + title                              |

next-intl keys only. No backend field, DTO or table is renamed — `XpEvent`, `totalXp` etc. stay.

### N4 — Highlight overlap (relevant **now**: Phase 5 PR 3)

The "scroll" highlight interaction rolls the scroll back when a new highlight overlaps an existing one.

- `POST /articles/:id/highlights` rejects overlap with `409 { errorCode: 'HIGHLIGHT_OVERLAP', context: { highlightIds } }`. Overlap = ranges intersect (touching ends are allowed).
- Dragging from the **edge** of an existing highlight extends it: `PATCH /highlights/:id { startPos?, endPos? }` with the same overlap check against the others.
- This is Phase 5 work, not gamification — it should land with PR 3 if PR 3 is still open.
- Offset basis must be decided (AQ2).

### N5 — Lore descriptions, composed from data

Tomes and runes get a one-paragraph "item lore" description, e.g. _"A treatise on… Five runes are bound within. Its seal holds firm — seventy-eight parts in a hundred."_

- **No AI.** Composed on the web from existing read-model fields (rarity, concept count, seal %, question count, next review date) with next-intl message templates; a small set of variants picked deterministically by id.
- Backend adds nothing beyond the fields G1 already plans. Every lore line must be accompanied by the plain number in the UI (honest-numbers principle).

## 3. Open questions

| #   | Question                         | Options                                                                                                                                                                                                    | Recommendation                                                                                                                                                                                 | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AQ1 | Where do key points come from?   | (a) generated in `evaluate` every time · (b) generated once with the question (stage 5, `Question.keyPoints Json?`) and only _matched_ in `evaluate` · (c) generated lazily on first evaluate, then stored | **(c)** — no reprocessing needed (P2 not required), works for existing questions, the self-check fallback has key points after the first evaluation, and matching later costs a smaller prompt | **(c), with generation split out of `evaluate`.** Decided 2026-11-30. Key points are a property of the question, not of any one answer, so they are produced by their own lazy call and stored in `Question.keyPoints Json?`; `evaluate` only ever matches against them. Keeps (c)'s advantages — no P2, works for existing questions — and makes the quota fallback real, since the self-check list can be fetched without an evaluation. Cost: two prompt templates instead of one, and two AI calls the first time a question is answered.                                                                                                                           |
| AQ2 | Basis for highlight offsets (N4) | (a) offsets into `Article.content` (Markdown, ADR-0011) · (b) offsets into the rendered plain text · (c) (b) plus the stored `text` used to re-anchor if content changes                                   | **(c)** — the UI measures rendered text; markdown offsets drift with syntax; stored text survives reprocessing                                                                                 | **Closed as already decided: (a), plus the detection half of (c).** Decided 2026-11-28 in ADR-0015 and shipped in PR #24, before this addendum was written. Offsets are into `Article.content`; the cached `text` is verified on write and reports `HIGHLIGHT_ANCHOR_MISMATCH` rather than silently re-anchoring. The recommendation's premise does not hold here: content changes only through reprocessing, which replaces it wholesale, while a rendered projection is never stored and would make every offset depend on a renderer nobody may change. Reversing this would mean re-anchoring every existing highlight and giving up server-side anchor validation. |
| AQ3 | Phase placement                  | N1, N2 → G4 (review flow polish) · N3, N5 → G1 (with the read-models) · N4 → Phase 5 PR 3                                                                                                                  | as listed; N2 could also ride with P1 since `evaluate` becomes read-only there                                                                                                                 | **Adjusted.** Decided 2026-11-30. N1 → G4 but blocked on P1, since `evaluate` still commits an SM-2 attempt. N2 → ships **with P1**, not G4: it is a pure function over the existing domain service, needs no AI and no schema, and P1 is already touching those two endpoints. N3, N5 → G1 as written. N4 → the overlap half is **already shipped** (ADR-0015); only edge-drag `PATCH` remains, as its own Phase 5 reader item with an amendment to ADR-0015, not as gamification work.                                                                                                                                                                                |

## 4. Reconciliation (filled 2026-11-30, against `main` after Phase 5 PR 4)

| Item | Compatible?                                    | Conflicts with                                                   | Needs new code                                                                                                                                                                               | Phase                                                                     |
| ---- | ---------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| N1   | Yes, but depends on P1                         | none in D1–D11; extends ADR-0007                                 | `evaluate-answer.v2` + Zod schema, `zod` added to `apps/api` (only `packages/shared` has it today), an evidence→span locator, `maxTokens` raised above 512, and a store for key points (AQ1) | G4, after P1                                                              |
| N2   | Yes, fully                                     | none                                                             | `previewAll()` beside `calculateSM2`, a read path to the current `Review` state, property tests                                                                                              | with P1, not G4                                                           |
| N3   | Yes, UI only                                   | none; makes ADR-0014's reference to the "Quest" vocabulary stale | next-intl keys; `docs/DESIGN_SYSTEM.md` has already been rewritten, so ADR-0014's reference needs a pointer, not a rewrite                                                                   | G1                                                                        |
| N4   | **Partly already shipped, partly conflicting** | ADR-0015 (shipped 2026-11-28, PR #24)                            | only the `PATCH` extend is new; the overlap rule, the 409 and the half-open semantics already exist under different names                                                                    | overlap: **done**; `PATCH`: needs an ADR-0015 amendment, not gamification |
| N5   | Yes                                            | none                                                             | nothing in the backend beyond G1's fields; i18n message variants on the web                                                                                                                  | G1                                                                        |

### N1 — what the code actually looks like

`AnswerEvaluationService.evaluate()` calls `evaluateAnswerV1` with
`maxTokens: 512` and returns `{ quality, feedbackKey }`. Key points plus quoted
evidence will not fit in 512 output tokens; the Gemini thinking-token truncation
already fixed once in this codebase is the same failure waiting to happen, so
the v2 template needs a higher cap and the parse-failure fallback N1 already
specifies.

`zod` is a dependency of `packages/shared`, not of `apps/api`. Validating the v2
response with Zod means adding it to the API — reasonable, since the shared
package already pins `^3.23.0`, but it is a dependency decision rather than a
detail.

The evidence→span locator is the part worth building carefully: it is a pure
function from `(userAnswer, evidence[])` to non-overlapping spans, which makes
it unit-testable without AI, and it has the same adjacent-versus-overlapping
question `HighlightRange` already answered. Reuse the half-open convention.

**P1 is not done.** `ReviewsService.evaluate()` still calls
`review.recordAttempt()` and commits an SM-2 attempt, exactly the double-commit
ADR-0014 recorded. Extending that endpoint's response before splitting it would
build on the bug.

### N2 — one correction to the stated rationale

The addendum says passing grades "often give nearly the same next interval".
For `repetitions = 0` and `repetitions = 1` they give the **identical** interval
— `calculateSM2` returns 1 and then 6 for any quality ≥ 3, ignoring the easiness
factor entirely. A new card would therefore show three buttons reading "1 day",
"1 day", "1 day". That makes the ease delta not a nice-to-have but the only
thing distinguishing the passing grades on a card's first two reviews, and it
is an argument for showing both numbers rather than picking one.

`calculateSM2` is pure and already exported, so `previewAll` is a loop over 0–5
with no new algorithm. The work is the read path: the preview needs the current
`easinessFactor`, `interval` and `repetitions`, which live on `Review`.

### N3 — a stale reference, not a conflict

ADR-0014's Context and References both point at `docs/DESIGN_SYSTEM.md` for the
"Quest" vocabulary (tomes, runes, daily boss). That file has since been rewritten
for "Vigil". Nothing in D1–D11 depends on the words, since D5 already removed
quality from the XP formula and D3 kept the submitted values unchanged, but the
ADR now cites a document that says something else. Addendum 1 should say so
explicitly rather than let a reader discover it.

One question the table does not settle: the Vigil streak is shown as a Roman
numeral. The honest-numbers principle is written for values the user has to
reason about, and a streak is one of them — `XLVII` is not readable at a glance.
Recommend the same treatment N3 already gives the seal: Roman numeral as the
display, Arabic number beside it.

### N4 — this landed on 2026-11-28, and AQ2 was decided the other way

Phase 5 PR 3 shipped highlights, and ADR-0015 is the record. What N4 asks for
mostly exists:

| N4 asks                                        | Shipped                                                                                                                                                   |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reject overlap with 409                        | Yes — `HIGHLIGHT_OVERLAPS_EXISTING`, not `HIGHLIGHT_OVERLAP`, and with no `context`                                                                       |
| Touching ends allowed                          | Yes — `HighlightRange` is half-open `[start, end)`, with a property test whose generator produces adjacent pairs on purpose                               |
| UI feedback on overlap                         | Yes, as an inline message (`articles.reader.highlights.errors.overlaps`); the "scroll rolls back" animation is a restyle of behaviour that already exists |
| `PATCH /highlights/:id` to extend from an edge | **Does not exist.** ADR-0015 records "No PATCH" as a deliberate consequence: without it, the overlap check needs no "except myself" clause                |

The error code is a naming difference; either rename the shipped code or correct
the addendum, and the addendum is the cheaper document to change.

**AQ2 is already answered, and answered against the addendum's recommendation.**
Offsets are into `Article.content` — the stored Markdown — with the covered text
cached and verified on write. That is option (a) plus the detection half of (c),
and it is the decision ADR-0015 argues at length. The addendum's reason for
preferring rendered-text offsets ("markdown offsets drift with syntax") is not
true of this codebase: content changes only through reprocessing, which replaces
it wholesale, and ADR-0015's Alternative A explains the opposite risk — a
rendered-text projection is not stored, so every stored offset depends on a
rendering function that may then never be changed. Reopening AQ2 would mean
re-anchoring every existing highlight.

The genuinely new piece is edge-drag extension. It needs the "except myself"
clause in the overlap check and an amendment to ADR-0015, and it is Phase 5
reader work rather than gamification.

### N5 — fine, with one cost worth naming

Composition on the web from G1 fields is the right call and adds nothing to the
backend. The cost is i18n surface: a set of deterministic variants per item type
is a lot of message keys, and the Vietnamese locale in Phase 10 doubles each one.
Keep the variant count small enough that translating them twice is not a chore.
