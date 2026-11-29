# Proposal — Gamification layer for KnowVault ("Quest")

|                |                                                                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**     | PROPOSAL — G0 complete (2026-11-28): §11 audited, D1–D11 decided in §9, §8 revised. Extended 2026-11-30 by `GAMIFICATION_ADDENDUM.md` (N1–N5, recorded as Addendum 1 in ADR-0014); §8 updated. No feature code yet. |
| **Author**     | Đạt (+ Claude)                                                                                                                                                                                                      |
| **Date**       | 2026-11-28                                                                                                                                                                                                          |
| **Reads with** | `PRD.md` (v1.0/1.1), `docs/DESIGN_SYSTEM.md` (UI side of the same concept)                                                                                                                                          |
| **Became**     | [`docs/adr/0014-gamification-layer.md`](../adr/0014-gamification-layer.md), written 2026-11-28. This file stays as the detailed record: §9 holds every decision with its reasoning, §11 the audit.                  |

---

## 0. Instructions for Claude Code (read first)

1. **Do not write feature code from this document yet.** Its purpose is to decide _how_ and _in what order_.
2. **Audit before proposing.** The PRD describes the schema as designed at v1.0; the real code (MVP shipped) may differ. Do Phase **G0** (§8) first: compare every "Assumes" line in §3 with the actual `schema.prisma`, modules and endpoints, and write the findings into §11 of this file.
3. Then walk Đạt through the open decisions in §9 one by one, with your recommendation and the trade-off in 2–3 lines each. Record the answers in §9.
4. Only after that, turn the approved scope into an ADR and a task list per phase.
5. Everything here must respect PRD conventions: pure domain layer, repositories in `infrastructure/`, DTO + class-validator, `userId` from JWT only, structured `{ errorCode, context }` errors, next-intl keys (backend never returns user-facing strings), tests next to source, property tests for algorithms.

---

## 1. Goal and non-goals

**Goal:** make the existing loop (save → process → read → review) feel rewarding for developers, _without_ changing what the loop is. The game is a **read-model and reward layer on top of data that already exists** (articles, concepts, questions, SM-2 reviews, highlights, notes).

**Design principles that constrain the logic** (from `DESIGN_SYSTEM.md`):

- **Never punish.** No lives, no XP loss, no streak shaming. A failed card earns a little XP and comes back sooner — SM-2 already handles "sooner".
- **Honest numbers.** Every game number must be explainable from real data (SM-2 state, counts, timestamps). No fake progress.
- **The game must not distort learning.** Rewards should favour _spaced, effortful recall_, not volume (e.g., no XP farming by highlighting everything, no incentive to grade yourself "Easy").

**Non-goals (v1):** leaderboards / social features (single-user app), a spendable currency economy (gems are display-only or deferred), cosmetics shop, multiplayer, push notifications.

---

## 2. Game vocabulary → domain mapping

| UI term                                              | Backed by (existing)                                    | New?                                 |
| ---------------------------------------------------- | ------------------------------------------------------- | ------------------------------------ |
| Tome                                                 | `Article`                                               | —                                    |
| Rune                                                 | `Concept`                                               | —                                    |
| Trial                                                | `Question` + its `Review`                               | —                                    |
| Strike 1–5                                           | `ReviewAttempt.quality` (SM-2 0–5)                      | mapping decision D3                  |
| Scribe stages                                        | article-processing job progress (stages 1–6)            | **no live source — see A-extra-1**   |
| Fizzled / Recast                                     | `ArticleStatus.FAILED` / `POST /articles/:id/reprocess` | **endpoint missing — see A-extra-2** |
| Oracle                                               | AI answer evaluation (`evaluate-answer` prompt)         | maybe structured output (D4)         |
| Mana                                                 | `Article.aiCost`, `AICallLog.costUsd`                   | —                                    |
| Daily boss HP                                        | count of due `Review`s for the user today               | snapshot (D6)                        |
| Mastery / Fading / Rune power                        | derived from SM-2 state                                 | derived, §4                          |
| Rarity                                               | count of `ArticleConcept` per article                   | derived, §4                          |
| XP, level, title                                     | —                                                       | **new** (ledger, §5)                 |
| Streak                                               | —                                                       | **new** (§5.4)                       |
| Side quests                                          | —                                                       | **new** (rules, §5.6)                |
| Atlas regions, fog-of-war runes, checkpoints, précis | —                                                       | **new, optional** (§6)               |

---

## 3. What the current framework gives us (assumptions to verify in G0)

| #   | Assumes (from PRD §4–§7)                                                                                                                                                                                | Used for                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| A1  | `Review` has `easinessFactor`, `interval` (days), `repetitions`, `nextReviewAt`; one per `Question`                                                                                                     | mastery, fading, due count                           |
| A2  | `Review` has **no `userId`**; ownership is `Review → Question → Article.userId`                                                                                                                         | query cost of "due today" (see R2)                   |
| A3  | `ReviewAttempt` has `userId`, `quality 0–5`, `attemptedAt`, index `(userId, attemptedAt)`                                                                                                               | XP source, streak, battle log                        |
| A4  | `POST /reviews/:questionId/attempt { userAnswer } → { evaluation, nextReview }` — i.e., one call, and the grade is decided server-side                                                                  | conflicts with "Oracle suggests, user picks" UI (D4) |
| A5  | `ArticleConcept.confidence` exists; `ConceptLink.source_type ∈ {AI_SUGGESTED, USER_CREATED, USER_CONFIRMED}`, `strength 0–1`                                                                            | rarity, atlas edges                                  |
| A6  | Atlas UI distinguishes **co-occurrence vs vector** edges — the PRD schema has **no field** for that (only `source_type`/`relation`). The repo may compute it in `graph-layout.ts` or store it elsewhere | atlas legend/toggle                                  |
| A7  | Domain events exist or are planned: `ArticleSaved`, `ArticleProcessed` (`article.events.ts`), `review.events.ts`                                                                                        | XP listeners                                         |
| A8  | `UserPreference` exists (`reviewsPerDay`, …) but **no timezone**                                                                                                                                        | day boundaries, streak                               |
| A9  | No reading-progress tracking (scroll %, finished)                                                                                                                                                       | "finish tome" XP, chapters ✓                         |
| A10 | `Highlight` has no `userId` (owned via `Article`)                                                                                                                                                       | XP attribution                                       |
| A11 | Questions are linked to articles, **not to chunks/sections**                                                                                                                                            | in-article checkpoints (§6.3)                        |
| A12 | Backend may later be ported from NestJS to Go                                                                                                                                                           | keep rules portable (§7.6)                           |

---

## 4. Derived metrics (no new tables) — formulas

All of these are **pure functions** in `apps/api/src/domain/progression/` and computed at read time from SM-2 state. Constants live in one file (`progression.constants.ts`) so they can be tuned.

### 4.1 Retrievability of a question (the base signal)

SM-2 schedules the next review when recall is expected to be ~90%. Approximate the current recall probability as:

```
lastReviewedAt = nextReviewAt − interval days        (or latest ReviewAttempt.attemptedAt if available)
elapsed        = now − lastReviewedAt   (days, ≥ 0)
R(q)           = 0.9 ^ (elapsed / interval)           → 1.0 just after review, 0.9 at due date, decays after
```

- Never-reviewed question (`repetitions = 0` and no attempts): `R = null` ("untested"), not 0.
- `R` is clamped to `[0, 1]`.

### 4.2 Question mastery

```
maturity(q) = min(1, interval / MATURE_INTERVAL_DAYS)   // MATURE_INTERVAL_DAYS = 21 (Anki's "mature" convention)
mastery(q)  = maturity(q) × R(q)
```

### 4.3 Tome (article) metrics

```
mastery(article) = mean(mastery(q)) over its tested questions          → the 5-segment bar
fading(article)  = any question with R < FADING_R (0.8) AND repetitions ≥ 1
mastered         = every question has interval ≥ 21 and R ≥ 0.9
rarity(article)  = by count of ArticleConcept with confidence ≥ 0.6:
                   ≤1 common · 2–3 rare · 4–5 epic · ≥6 legendary
```

Rarity is stable after processing → can be denormalized onto `Article` at the end of stage 4 (D7), or computed in the list query.

### 4.4 Rune (concept) power

```
power(concept) = mean(mastery(q)) over questions linked via QuestionConcept   (null if none)
state          = mastered (all linked q mastered) | fading (any linked q fading)
               | new (created < 24h ago) | strong (power ≥ 0.6) | normal | untested
```

### 4.5 Daily boss

```
dueToday = Reviews of the user with nextReviewAt ≤ end of the user's local day
bossHP   = dueToday at the first fetch of the day (snapshot, see D6); remaining = not yet attempted today
```

### 4.6 Hoot messages (rule-based, no AI)

A pure function picks **one** message from the user's derived state, by priority:

1. A tome that just started fading (highest `mastery` drop) → `hoot.fading { title, pct }`
2. Due count > 0 and not started today → `hoot.dueToday { count, minutes }`
3. Article just processed with links to existing runes → `hoot.newLinks { rune, existingRune }`
4. Failed card from yesterday's session → `hoot.weakCard { question }`
5. Nothing due → `hoot.idle` (rotating light copy)

Backend returns `{ messageKey, params }`; the web/extension translate with next-intl (PRD §12.7). Estimated minutes = `dueToday × AVG_SECONDS_PER_CARD (30s)`, refined later from real `attemptedAt` gaps.

---

## 5. Stored progression — XP, level, streak, quests

### 5.1 Why a ledger

XP must survive rule changes, be idempotent, and be explainable ("why do I have 2,340 XP?"). An **append-only ledger** gives all three; current totals are a cached projection.

### 5.2 Proposed Prisma additions (draft — adjust after G0)

```prisma
model XpEvent {
  id          String   @id @default(cuid())
  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  userId      String
  kind        XpKind
  amount      Int                      // >= 0, never negative (never punish)
  sourceType  String                   // 'ReviewAttempt' | 'Highlight' | 'Note' | 'Article' | 'DailyQuest' | 'SideQuest'
  sourceId    String
  ruleVersion Int      @default(1)     // which XP table produced it
  dayKey      String                   // 'YYYY-MM-DD' in the user's timezone at the time
  createdAt   DateTime @default(now())

  @@unique([kind, sourceType, sourceId])     // idempotency: one award per source per kind
  @@index([userId, createdAt])
  @@index([userId, dayKey])
}

enum XpKind {
  REVIEW_ATTEMPT
  HIGHLIGHT
  NOTE
  RUNE_DISCOVERED
  TOME_FINISHED
  DAILY_QUEST
  SIDE_QUEST
}

model UserProgress {                         // projection; rebuildable from XpEvent + ReviewAttempt
  userId         String   @id
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  totalXp        Int      @default(0)
  level          Int      @default(1)
  currentStreak  Int      @default(0)
  longestStreak  Int      @default(0)
  lastActiveDay  String?                    // dayKey
  updatedAt      DateTime @updatedAt
}

model DailyQuest {                           // only if D6 = snapshot
  id          String    @id @default(cuid())
  userId      String
  dayKey      String
  totalCards  Int                            // boss HP at creation
  completedAt DateTime?
  createdAt   DateTime  @default(now())

  @@unique([userId, dayKey])
}

// UserPreference additions
//   timezone             String  @default("UTC")     // IANA, set from browser on login
//   gamificationEnabled  Boolean @default(true)      // "calm mode" off-switch
//   reducedMotion        Boolean @default(false)
```

### 5.3 XP rules (v1 table, `ruleVersion = 1`)

| Event                                                      | XP                        | Cap / guard                                                            |
| ---------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------- |
| Review attempt, quality ≤ 2 (fail)                         | 5                         | effort XP — failing is still showing up                                |
| Review attempt, quality 3 / 4 / 5                          | 20 / 40 / 60 (5 = "CRIT") | **only for cards that were due** (no XP for re-grinding non-due cards) |
| Highlight created                                          | 5                         | max 10 per article per day (anti-farming)                              |
| Note ≥ 2 sentences (or ≥ 80 chars)                         | 15                        | max 5 per day                                                          |
| Rune discovered (new `Concept` created by processing)      | 10                        | per concept, once                                                      |
| Tome finished (needs reading progress, §6.1)               | 25                        | once per article                                                       |
| Daily quest completed (all of today's due cards attempted) | 120                       | once per day                                                           |
| Side quest completed                                       | 15–30                     | per quest instance                                                     |

**Deletions do not revoke XP** (simpler, and avoids "negative XP" feelings); caps prevent abuse. Re-processing an article must not re-award `RUNE_DISCOVERED` (idempotency key = concept id).

**Self-grading bias:** XP grows with quality, which could tempt users to over-grade. Mitigations to choose from (D5): (a) when the Oracle evaluated the answer, XP uses `min(userQuality, oracleSuggested + 1)`; (b) flat XP for any pass (3–5 → 40); (c) accept the bias (single user, honour system). Recommendation: **(b) flat pass XP + a cosmetic "CRIT" for 5** — keeps the fun, removes the incentive.

### 5.4 Level curve and titles

```
xpForLevel(n) = round(100 × (n − 1) ^ 1.6)      // L2 = 100, L5 ≈ 920, L8 ≈ 2,250, L11 ≈ 3,980
titles: 1–2 Apprentice · 3–4 Scribe · 5–7 Byte Mage · 8–10 Rune Weaver · 11+ Archmage
```

Pure function, property-tested (monotonic, `level(xpForLevel(n)) = n`). Exact numbers are tunable; the backfill (§5.7) will show where existing users land.

### 5.5 Streak

- A day counts if the user has **≥ 1 review attempt** that day (user timezone). Optional: also count "saved + read a tome" (D8).
- Streak = consecutive counted days ending today or yesterday (today not yet done ≠ broken).
- Updated incrementally on each `ReviewAttempted` event; recomputable from `ReviewAttempt` (`(userId, attemptedAt)` index exists).
- No "freeze" items in v1.

### 5.6 Side quests (rule-based, no table in v1)

A fixed catalogue of 3 quests per day, picked deterministically from `hash(userId, dayKey)`; completion is **derived** from today's data, award written to the ledger once:

| Quest                                | Completion rule                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Save 1 new tome                      | `Article.savedAt` in today                                                                       |
| Bind 3 runes by hand                 | 3 `ArticleConcept.manualOverride=true` or `NoteConcept`/`ConceptLink` with `USER_*` source today |
| Write a note longer than 2 sentences | `Note` created today passing the length rule                                                     |
| Rescue a fading tome                 | ≥ 2 attempts today on questions of a tome that was fading at day start                           |
| Finish a tome                        | reading progress completed today (needs §6.1)                                                    |

### 5.7 Backfill (existing MVP data)

A one-off idempotent script/job (`progression:backfill`) generates `XpEvent`s from historical `ReviewAttempt`, `Highlight`, `Note`, `Concept` rows with the v1 rules, then rebuilds `UserProgress`. Because of the unique key it can be re-run safely. Timezone for historical days = current user timezone (documented approximation).

---

## 6. Optional features from the mockups (need new data — decide per item)

| #   | Feature (screen)                                                | Needs                                                                                                                                    | Effort           | Suggest                                 |
| --- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | --------------------------------------- |
| 6.1 | Chapters ✓, "finish tome +25 XP", reading session stats (Study) | `ReadingProgress(userId, articleId, maxProgress 0–1, completedAt)` + throttled `PUT /articles/:id/progress`                              | S                | G5                                      |
| 6.2 | Atlas **regions** with names and "% lit" (Rune Atlas)           | community detection (e.g., Louvain) over `ConceptLink` in a BullMQ job + Gemini to name clusters → `ConceptCluster`, `Concept.clusterId` | M–L, AI cost     | G6                                      |
| 6.3 | In-article **Checkpoint** (Study)                               | questions tied to a section: `Question.chunkId?` set in stage 5, or a new MCQ prompt with distractors                                    | M, prompt change | G6                                      |
| 6.4 | **Fog-of-war** suggested runes (Atlas)                          | new pipeline output: "related concepts you haven't read", stored as `ConceptSuggestion`                                                  | M, AI cost       | later                                   |
| 6.5 | **Précis** — 3-point summary (Study)                            | `Article.summary` from a new prompt in stage 4/5                                                                                         | S, AI cost       | G6 (not strictly gamification)          |
| 6.6 | Co-occurrence vs vector edge **kind** (Atlas toggle)            | depends on A6 audit: add `ConceptLink.method` (`CO_OCCURRENCE`/`VECTOR`/`MANUAL`) if not derivable                                       | S                | G1 if missing                           |
| 6.7 | Gems                                                            | nothing to spend on yet                                                                                                                  | —                | defer; hide in UI or show as score only |

---

## 7. Architecture fit

### 7.1 Where code goes (PRD conventions)

```
apps/api/src/domain/progression/          # PURE — no Nest, no Prisma
  progression.constants.ts                # XP table, thresholds, curve params, ruleVersion
  retrievability.ts  mastery.ts  rarity.ts
  xp-rules.ts        # (event facts) → XpAward[]   incl. caps & due-only rule
  level.ts           # xpForLevel, levelFor, titleFor
  streak.ts          # dayKeys → current/longest
  boss.ts  side-quests.ts  hoot-messages.ts
  *.spec.ts          # unit + fast-check property tests (95%+ like the rest of domain/)

apps/api/src/modules/progression/
  progression.module.ts
  progression.controller.ts               # read endpoints below
  progression.service.ts                  # orchestrates repos + domain functions
  listeners/*.listener.ts                 # @OnEvent handlers → write XpEvent idempotently
apps/api/src/infrastructure/persistence/progression/*.repository.ts
packages/shared/src/types/progression.ts  # DTO types shared by web + extension
```

### 7.2 Write path (events → ledger)

```
ReviewsService.attempt()  ──emit ReviewAttempted{attemptId,userId,quality,wasDue,at}──▶ XpListener → XpEvent + UserProgress (+ streak)
HighlightsService.create()──emit HighlightCreated──────────────────────────────────────▶ XpListener (cap check)
NotesService.create()     ──emit NoteCreated────────────────────────────────────────────▶ XpListener (length + cap)
ArticleProcessor (worker) ──emit ArticleProcessed{newConceptIds}────────────────────────▶ XpListener (RUNE_DISCOVERED)
```

- Use `@nestjs/event-emitter` in-process (sync, cheap). The worker process emits its own events locally; both processes run the same listener module.
- Emit **after** the source transaction commits; the listener is idempotent via `@@unique([kind, sourceType, sourceId])`, so retries/duplicates are harmless.
- XP never goes through BullMQ (too cheap to queue). Revisit only if the listener does heavy work.
- Listener failures must never fail the user's action: catch, log at ERROR, the backfill can repair.

### 7.3 Read path — API additions

```
GET  /api/progression/me          → { level, title, totalXp, xpIntoLevel, xpForNext, streak:{current,longest,todayDone} }
GET  /api/progression/xp-events   ?cursor= → paginated ledger ("why do I have this XP")
GET  /api/quests/today            → { boss:{ name, totalHp, remaining }, dueCount, estMinutes, topRunes[], sideQuests[], hoot:{ messageKey, params } }
PATCH /api/users/me/preferences   + timezone, gamificationEnabled, reducedMotion
PUT  /api/articles/:id/progress   { progress: 0..1 }            (only if 6.1 approved)
```

Extensions of existing responses (additive, non-breaking):

```
GET  /api/articles                → each item + { rarity, mastery, fading, mastered }
GET  /api/concepts/graph          → node + { power, state }, edge + { method }   (method per A6/6.6)
POST /api/reviews/:qid/attempt    → + { progression: { xpGained, kind, levelUp?: {from,to,title}, streak, bossRemaining, questCompleted } }
GET  /api/extension/status        → + { dueCount }   (toolbar badge)
```

Errors follow `{ errorCode, context }`; no strings from the backend.

### 7.4 Frontend fit (Next.js + TanStack Query + Zustand)

- Query keys: `['progression','me']`, `['quests','today']`; invalidate both after attempt/highlight/note mutations.
- The attempt mutation response drives one-shot animations (`+40 XP` float, boss hit, level-up) — no extra fetch.
- Zustand holds **session-only** state: combo counter, battle log of this session.
- `gamificationEnabled = false` → same screens, game chrome hidden (calm mode). `reducedMotion` mirrors the CSS rule.
- All copy via next-intl keys (`quest.*`, `hoot.*`, `progression.*`) in `messages/en.json` (+ `vi.json` later).

### 7.5 Extension fit

- Badge: poll `/extension/status` on tab activation (already planned) → `dueCount` on the icon.
- Popup "Scribe is copying": reuse `GET /articles/:id/status` progress; add `stage` + `discoveredConceptNames[]` to that payload if cheap.
- Quick trial in popup: reuses the review endpoints.

### 7.6 Portability — **obsolete after G0**

A12 is no longer true: the Go migration was considered on 2026-11-27 and dropped, so there is no port to prepare for. Two of the three points survive on their own merits and one does not:

- Pure functions with tests: keep. That is the right shape for the formulas regardless of language, and it is what the domain-layer rule requires.
- JSON test-vector export (`packages/shared/fixtures/progression/*.json`): **drop**. Its only purpose was to let a Go implementation replay the same cases.
- No DB triggers or stored procedures for game logic: keep. Game logic stays in app code where it is visible and testable.

R8 in §10 is likewise obsolete.

---

## 8. Proposed implementation order

Each phase is shippable on its own and leaves the app working if the next one never happens.

Revised after the G0 audit and the §9 decisions. Starts after PRD Phase 7 (D11).

**Prerequisites, to be done as their own fixes before G1 — not as gamification work:**

- **P1 — Split `evaluate` from `attempt`** (D4). `POST /reviews/:id/evaluate` becomes read-only; only `attempt` commits an SM-2 attempt. Fixes the double-commit in Other findings #1. Breaking change for the Phase 4 review UI. **Also carries N2** (Addendum 1): `previewAll()` over the existing `calculateSM2` plus `GET /reviews/:id/preview`, so every grade button can show its next interval and ease delta. Pure function, no AI, no schema change; it rides here because P1 is already rewriting these two endpoints.
- **P2 — Make reprocessing safe** (Other findings #3). Stage 2 must clear existing `ArticleChunk` rows and stage 5 must not duplicate questions, before any "Recast" feature. Phase 7 work.
- **P3 — Decide on `Review` indexing** (A2 / R2). `EXPLAIN ANALYZE` the `Review → Question → Article.userId` join; consider denormalising `userId` onto `Review` with an index on `(userId, nextReviewAt)`. Belongs to Phase 9 (Exploration 4 Approach C), and every G1 read endpoint depends on it.

| Phase                                           | Scope                                                                                                                                                                                                                                                                                                                                                      | Schema change                         | Unlocks in UI                                                                       |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------- |
| **G0 — Audit & ADR** (½ day)                    | ✅ Done 2026-11-28. A1–A12 audited (§11), D1–D11 settled (§9). Remaining: turn §9 into an ADR.                                                                                                                                                                                                                                                             | none                                  | —                                                                                   |
| **G1 — Derived read-models**                    | `domain/progression` mastery/power/rarity/boss/hoot functions + tests; extend `GET /articles` (rarity computed per query, D7) and `GET /concepts/graph`; `GET /quests/today` (live due count until G3); **new users module + `PATCH /users/me/preferences`** with `timezone`, `gamificationEnabled`, `reducedMotion` (D9 — none of this exists today, A8)  | `UserPreference` + 3 columns          | mastery bars, fading, rarity books, rune states in Atlas, quest banner, Hoot bubble |
| **G2 — XP ledger & levels**                     | `XpEvent`, `UserProgress`; **domain-event infrastructure built for the first time** — install `@nestjs/event-emitter`, add a dispatcher, reconcile `Review.pullNewAttempts()` with `pullEvents()`, make `Note` / `Highlight` extend `Entity` (D2, A7); flat pass XP (D5); level curve; attempt response `progression`; `GET /progression/me`; backfill job | yes                                   | XP bar, level/title, +XP floats, level-up                                           |
| **G3 — Streak, daily quest & reading progress** | streak counting reviews **or** finished tomes (D8); `ReadingProgress` + `PUT /articles/:id/progress` + reader scroll tracking, pulled forward from G5 (D10); `DailyQuest` snapshot (D6); quest completion bonus; victory payload                                                                                                                           | yes (`DailyQuest`, `ReadingProgress`) | flame streak, stable boss HP, chapters ✓, tome cleared, Victory screen, heatmap     |
| **G4 — Review flow polish**                     | battle log; combo; restyled 0–5 buttons keeping the existing values (D3). P1 already did the two-step flow.                                                                                                                                                                                                                                                | none                                  | Oracle suggestion, strike buttons, battle log                                       |
| **G5 — Side quests & extension badge**          | side-quest rule catalogue; `GET /extension/status` with `dueCount` (new endpoint, Other findings #5)                                                                                                                                                                                                                                                       | none                                  | side quests panel, extension badge                                                  |
| **G6 — Optional content features**              | regions (6.2), checkpoints (6.3), précis (6.5) — each its own mini-ADR, AI cost measured like Exploration 3. 6.6 dropped: already exists.                                                                                                                                                                                                                  | yes                                   | Atlas regions, checkpoints, précis                                                  |

**Addendum 1 (2026-11-30) adds to the phases above**, without changing their order:

| Item   | Addition                                                                                                                                                                                                                                   | Phase                                                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **N2** | interval + ease-delta preview for every grade button                                                                                                                                                                                       | **P1** (see above)                                                                                                                                        |
| **N3** | display vocabulary — knowledge / Vigil / seal / level title; next-intl keys only, no field or table renamed                                                                                                                                | **G1**                                                                                                                                                    |
| **N5** | composed "lore" lines for tomes and runes, built on the web from G1's fields with deterministic variants; no AI, no backend addition                                                                                                       | **G1**                                                                                                                                                    |
| **N1** | structured Oracle feedback: `keyPoints` with ✓/✕ and `matchedSpans`. New `evaluate-answer.v2` + Zod (add `zod` to `apps/api`), `maxTokens` above 512, an evidence→span locator, and `Question.keyPoints Json?` filled by its own lazy call | **G4, blocked on P1** — `evaluate` still commits an SM-2 attempt today                                                                                    |
| **N4** | highlight overlap rules                                                                                                                                                                                                                    | **already shipped** in Phase 5 PR 3 (ADR-0015). Only edge-drag `PATCH /highlights/:id` remains, as its own Phase 5 reader item with an ADR-0015 amendment |

"Scribe stages" UI is **not** in any phase above: it needs job-level progress, and `JobLog` is unused placeholder until Phase 7 (Other findings #4).

Suggested framing for the portfolio: treat this as **"Exploration 7 — Gamification without distorting learning"**, with a before/after metric: daily review completion rate and 30-day retention (`ReviewAttempt` quality on mature cards) for N weeks before G2 vs after G3.

---

## 9. Decisions needed (fill in with Đạt)

| #   | Question                                              | Options                                                                                                                                                                  | Recommendation                                                                                   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Store XP or derive it on the fly?                     | (a) derive everything from existing tables · (b) ledger + projection · (c) hybrid: ledger for XP/streak, derived for mastery/rarity/boss                                 | **(c)**                                                                                          | **(c).** Decided 2026-11-28. `XpEvent` is the source of truth for XP and streak, `UserProgress` is a rebuildable projection; mastery, rarity and boss HP are computed from SM-2 at read time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D2  | Event mechanism for XP writes                         | (a) `@nestjs/event-emitter` in-process · (b) BullMQ job · (c) direct call inside services                                                                                | **(a)**, idempotent listeners                                                                    | **(a) as the bus, with events originating in the aggregate.** Decided 2026-11-28. `@nestjs/event-emitter` is the transport; events are pushed by the aggregate and delivered via `Entity.pullEvents()` after the repository save, not emitted by the application service. This revives infrastructure that is currently dead code, and it means the two paths that both call `Review.recordAttempt` (`attempt` and `evaluate`) cannot diverge in what they emit. Requires reconciling `Review.pullNewAttempts()` with `pullEvents()`, and making `Note` / `Highlight` extend `Entity`. BullMQ rejected: the latency costs the in-response `xpGained` and buys durability a single INSERT does not need. |
| D3  | UI strike 1–5 ↔ SM-2 quality 0–5                      | (a) Blank 0 · Wrong 2 · Hard 3 · Good 4 · Easy 5 · (b) 1:1 (1–5) and never use 0 · (c) keep whatever the MVP uses                                                        | **(a)** unless audit shows existing data uses another scale                                      | **(c) — keep 0–5.** Decided 2026-11-28. The audit condition fired: the MVP already ships all six buttons (`reviews.grades.0`–`.5`: Blackout, Wrong, Almost, Hard, Good, Perfect) and existing `ReviewAttempt` rows use that scale. Two further reasons: D5 removed quality from the XP formula, so the button count no longer affects rewards at all; and SM-2's EF term separates the low grades materially (0 → −0.80, 1 → −0.54, 2 → −0.32), so collapsing them discards signal the algorithm uses. Gamification restyles the buttons and relabels them; the submitted values do not change.                                                                                                         |
| D4  | Who decides the grade?                                | (a) keep current one-call flow (AI grades) · (b) two-step: `evaluate` (no SM-2 change) → user picks → `attempt {quality}` · (c) one call + `PATCH` override within 2 min | **(b)** matches the UI and keeps SM-2 honest                                                     | **(b).** Decided 2026-11-28. `POST /reviews/:id/evaluate` becomes read-only — it returns a suggested quality and feedback and writes nothing; only `POST /reviews/:id/attempt` commits an SM-2 attempt. This removes the double-commit in **Other findings #1** at the root rather than guarding against it, and it is what makes D5's "cap XP by the Oracle's suggestion" option possible at all. Breaking change for the Phase 4 review UI, plus one extra round-trip. **Do this before G2, as a fix on its own, not as part of the gamification work.**                                                                                                                                              |
| D5  | Self-grading bias vs XP                               | (a) cap by Oracle suggestion · (b) flat XP for any pass, cosmetic CRIT · (c) ignore                                                                                      | **(b)**                                                                                          | **(b).** Decided 2026-11-28, from Đạt's principle: _if quality affects XP, the user must not be the one deciding their own XP._ That rules out (a) as well as (c) — `min(userQuality, oracle + 1)` still lets a self-grade of 5 move the award. So quality leaves the XP formula entirely: any pass is 40 XP, a fail is 5 XP, and quality 5 gets a cosmetic CRIT with no extra points. Quality still feeds SM-2 unchanged. The variant "only AI-assigned quality counts" was rejected: it ties XP to the 50/day AI quota, so the same recall would award differently depending on where it fell in a session — a number that cannot be explained, which breaks the honest-numbers principle.            |
| D6  | Boss HP                                               | (a) live due count · (b) daily snapshot in `DailyQuest`                                                                                                                  | **(b)** from G3 (G1 can ship with (a))                                                           | **(b) — snapshot.** Decided 2026-11-28. Not for the reason first given: a failed card is **not** still due today, since SM-2 sets `interval = 1` and therefore `nextReviewAt = now + 1 day`. The real instability is that `Review.nextReviewAt` defaults to `now()`, so every article processed during the day creates Reviews that are immediately due — saving an article at 3pm grows the boss's HP. A snapshot also gives "daily quest completed" a fixed denominator. Cost: one table, one migration, and cards created mid-day do not count toward today's HP.                                                                                                                                    |
| D7  | Rarity                                                | (a) compute per query · (b) denormalize `Article.rarity` at end of processing                                                                                            | **(b)** — static, cheap, indexable                                                               | **(a) — compute per query.** Decided 2026-11-28, against the original recommendation. Rarity is not as static as that assumed: `ArticleConcept.manualOverride` means a user can add or remove concept links by hand, and reprocessing changes the set, so a stored column becomes a second source of truth that can drift. The count is one aggregate over a table with a composite PK on `[articleId, conceptId]`. Cost: sorting or filtering the library by rarity is not possible without computing it for every row — revisit only if that feature is actually wanted.                                                                                                                              |
| D8  | What keeps the streak alive                           | (a) ≥1 review attempt · (b) review OR finishing a tome · (c) completing the daily quest                                                                                  | **(a)** simplest and aligned with retention                                                      | **(b) — a review attempt or finishing a tome.** Decided 2026-11-28. Reasoning: on a day with nothing due, rule (a) can only be satisfied by reviewing cards that are not yet due, and reviewing early is counterproductive for retention — so (a) would make the game push against the learning on exactly those days. **Consequence:** the streak now depends on `ReadingProgress` (§6.1), which does not exist. Either 6.1 moves forward into G3 alongside the streak, or the streak ships review-only in G3 and gains the tome rule in G5 — see D10.                                                                                                                                                 |
| D9  | Default for new/existing users                        | (a) gamification on · (b) off, opt-in                                                                                                                                    | **(a)** with calm-mode toggle                                                                    | **(a) — on by default, with a calm-mode toggle.** Decided 2026-11-28. `gamificationEnabled` defaults to true; turning it off hides the game chrome but still writes `XpEvent`, so turning it back on shows the full history — calm mode is a read-side concern, not a write-side one. Note the audit finding: `UserPreference` has no flags and **there is no users module or preferences endpoint at all**, so G1 has to build that from scratch along with `timezone`, `gamificationEnabled` and `reducedMotion`.                                                                                                                                                                                     |
| D10 | Which optional features (§6) enter scope now          | any subset of 6.1–6.6                                                                                                                                                    | 6.1 + 6.6 now; 6.2/6.3/6.5 after G5 with cost estimate                                           | **6.1 moves into G3, next to the streak.** Decided 2026-11-28. D8 made `ReadingProgress` a dependency of the streak rule, so it ships with it rather than two phases later — the streak rule is then correct from its first release and users never see it change. Cost: G3 grows by a table, the `PUT /articles/:id/progress` endpoint, and scroll tracking in the reader. **6.6 is dropped: it already exists** (A6 — the API labels every edge `CO_OCCURRENCE` / `VECTOR` / `USER_CREATED` at read time). 6.2, 6.3, 6.4, 6.5 and 6.7 stay out of scope for now and keep their G6 / later placement, each needing its own approval and AI-cost estimate.                                              |
| D11 | Where does this sit in the PRD roadmap? (added in G0) | (a) after Phase 7, as Exploration 7 · (b) G1+G2 interleaved after Phase 5 · (c) pause Phase 5 and gamify first · (d) ADR only, build later                               | **(a)** — Phase 7 unblocks job progress and safe reprocess, and the MVP (Phases 1–7) lands first | **(a) — after Phase 7, as Exploration 7.** Decided 2026-11-28. Phase 5 and 6 and 7 close first; G1–G5 then run as an exploration with a before/after retention metric.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

---

## 10. Risks

| #   | Risk                                                                                                       | Mitigation                                                                                                                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Game numbers feel arbitrary → users stop trusting them                                                     | every number is a documented formula; `/progression/xp-events` explains XP; tooltips show the real data (interval, EF, R)                                                                           |
| R2  | "Due today" & mastery queries join `Review → Question → Article` without `userId` → slow on Neon free tier | one aggregate SQL per screen, short cache (60 s per user), consider denormalizing `userId` onto `Review` + index `(userId, nextReviewAt)` — decide in G0 with `EXPLAIN ANALYZE` (fits Phase 9 work) |
| R3  | XP farming (highlights, notes, re-grinding)                                                                | caps per day/article, due-only review XP, flat pass XP                                                                                                                                              |
| R4  | Timezone bugs around midnight break streaks                                                                | `dayKey` computed in one domain function with tests across DST/UTC offsets; store `dayKey` on events                                                                                                |
| R5  | Listener failure silently loses XP                                                                         | idempotent backfill job doubles as repair; ERROR logs + Sentry                                                                                                                                      |
| R6  | Scope creep from the mockups (regions, fog, checkpoints)                                                   | §6 items are explicitly optional, each needs its own approval + AI cost estimate                                                                                                                    |
| R7  | Gamification hurts learning (rushing, over-grading)                                                        | D5, no punishment, measure retention before/after (§8 framing)                                                                                                                                      |
| R8  | Go migration doubles the work                                                                              | pure functions + shared JSON test vectors (§7.6)                                                                                                                                                    |

---

## 11. Audit findings (G0, 2026-11-28)

Audited against `apps/api/prisma/schema.prisma` and the modules on `main` after Phase 5 PR 2.

| #   | Assumption                                                                            | Actual in code                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Impact on this proposal                                                                                                                                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------- |
| A1  | `Review` has SM-2 fields, one per `Question`                                          | **Confirmed.** `schema.prisma:219` — `easinessFactor Float @default(2.5)`, `interval Int @default(1)`, `repetitions Int @default(0)`, `nextReviewAt DateTime @default(now())`, `questionId String @unique`, index `[nextReviewAt]`.                                                                                                                                                                                                                                                                         | None. §4.1–4.3 formulas can be computed as written.                                                                                                                                                                                                                                                                     |
| A2  | `Review` has no `userId`; ownership via `Review → Question → Article.userId`          | **Confirmed.** `PrismaReviewRepository.findDueByUser` filters `question: { article: { userId } }`. There is no index supporting that path — `Review` is indexed on `nextReviewAt` alone.                                                                                                                                                                                                                                                                                                                    | R2 is real. Every boss/mastery query is a three-table join with no composite index. Measure with `EXPLAIN ANALYZE` in G1 before adding read endpoints.                                                                                                                                                                  |
| A3  | `ReviewAttempt` has `userId`, `quality`, `attemptedAt`, index `(userId, attemptedAt)` | **Confirmed.** `schema.prisma:234` with `@@index([userId, attemptedAt])`. Also has `userAnswer` and `aiEvaluation` text columns.                                                                                                                                                                                                                                                                                                                                                                            | None. Streak and backfill can read it directly as designed.                                                                                                                                                                                                                                                             |
| A4  | One call; the grade is decided server-side                                            | **Wrong, and worse than wrong.** There are **two independent endpoints that both commit an SM-2 attempt**: `POST /reviews/:questionId/attempt` takes `{ quality (0–5, required), userAnswer? }` — the client supplies the grade — and `POST /reviews/:questionId/evaluate` takes `{ userAnswer }`, asks Gemini for a quality, and **also** calls `recordAttempt` + `save`. Nothing prevents a client from calling both for the same question, which applies SM-2 twice and writes two `ReviewAttempt` rows. | D4 is partly moot — self-grading already exists. But the double-commit is a correctness bug today (double interval growth) and would become double XP. See **Other findings #1**; it should be fixed before G2, independent of gamification.                                                                            |
| A5  | `ArticleConcept.confidence`; `ConceptLink.source_type`, `strength`                    | **Confirmed.** `ArticleConcept` has `confidence Float` and `manualOverride Boolean @default(false)`. `ConceptLink` has `source_type LinkSource`, `strength Float @default(0.5)`, `relation LinkRelation @default(RELATED)`. `LinkSource = AI_SUGGESTED                                                                                                                                                                                                                                                      | USER_CREATED                                                                                                                                                                                                                                                                                                            | USER_CONFIRMED`. | Rarity (§4.3) and the side quest "bind 3 runes by hand" (`manualOverride`) both work with no schema change. |
| A6  | Edge kind (co-occurrence vs vector) has no column                                     | **Confirmed, and it is derived, not stored.** `IConceptRepository` returns `source: 'CO_OCCURRENCE' \| 'USER_CREATED' \| 'VECTOR'` as a computed field: co-occurrence edges are a read-time self-join over `ArticleConcept` and never persisted (ADR-0009), vector edges come from pgvector `<=>` (ADR-0010), and only user links are rows.                                                                                                                                                                 | **6.6 is already done** — no `ConceptLink.method` column is needed, the API already labels every edge. Drop 6.6 from G1. Note the string is `CO_OCCURRENCE`; `GraphEdge` in `useConcepts.ts` and `RelatedConcept` disagree on the spelling (`CO_OCCURENCE` with one R in one of them) — a latent bug worth fixing.      |
| A7  | Domain events exist: `ArticleSaved`, `ArticleProcessed`, `review.events.ts`           | **Partly, and the mechanism is dead.** Only `apps/api/src/domain/article/events/article-saved.event.ts` exists. `Entity.pullEvents()` is defined in `domain/shared/entity.ts` and **never called anywhere outside its own definition** — no dispatcher, no listeners. No `ArticleProcessed`, no review events. `@nestjs/event-emitter` is **not installed**.                                                                                                                                                | D2 is not "pick a mechanism", it is "build the first one". G2 must add the dependency, a dispatcher, and the `ArticleProcessed` / `ReviewAttempted` / `HighlightCreated` / `NoteCreated` events. Budget for that, and consider it genuine portfolio evidence — the domain-event infrastructure is currently decorative. |
| A8  | `UserPreference` exists, no timezone                                                  | **Confirmed.** `schema.prisma:57` — `reviewsPerDay Int @default(10)`, `difficultyBias Float @default(0)`, `aiProvider String @default("gemini")`. No timezone, no gamification flags. There is also **no preferences endpoint** — `PATCH /api/users/me/preferences` in §7.3 does not exist; there is no users module at all.                                                                                                                                                                                | G1 adds three columns **and** a users/preferences module from scratch. Larger than "small schema change" implies.                                                                                                                                                                                                       |
| A9  | No reading-progress tracking                                                          | **Confirmed.** No `ReadingProgress` model, no progress endpoint. The reader page shipped in Phase 5 PR 1 renders the whole article in one scroll with no scroll tracking.                                                                                                                                                                                                                                                                                                                                   | 6.1 is net-new as described. Note the reader has no chapter structure either — "Chapters ✓" needs headings extracted from the markdown, which is now possible since content is Markdown (ADR-0011) but still unimplemented.                                                                                             |
| A10 | `Highlight` has no `userId`                                                           | **Confirmed.** `schema.prisma:278` — owned through `articleId`, cascade on article delete.                                                                                                                                                                                                                                                                                                                                                                                                                  | XP attribution for highlights must resolve the user through the article, same join shape as A2. Cheap for a single write.                                                                                                                                                                                               |
| A11 | Questions not linked to chunks/sections                                               | **Confirmed.** `Question` has `articleId`, `text`, `expectedAnswer`, `difficulty`, `userRating`, `ratedAt` — no `chunkId`. `ArticleChunk` exists with `order` and `embedding`.                                                                                                                                                                                                                                                                                                                              | 6.3 needs a schema change plus a prompt change; keep it in G6 as proposed.                                                                                                                                                                                                                                              |
| A12 | Backend may later be ported to Go                                                     | **No longer true.** A full Go migration was considered on 2026-11-27 and **dropped**: the stack is unchanged (see ADR-0001 and the stack table in CLAUDE.md).                                                                                                                                                                                                                                                                                                                                               | **R8 and §7.6 lose their motivation.** Pure functions and property tests are still the right design for the formulas, but the JSON test-vector export exists only to serve a port that is not happening. Drop it unless there is another reason.                                                                        |

**Other findings:**

1. **Double SM-2 commit (bug, pre-existing).** `ReviewsService.attempt` and `ReviewsService.evaluate` each call `review.recordAttempt(...)` then `reviews.save(review)`. They are alternative paths with nothing marking a question as already answered this session, so calling both grades the same recall twice: two `ReviewAttempt` rows, two EF updates, two interval multiplications. The UI shipped in Phase 4 calls one or the other, so it is not currently triggered — but it is reachable from any client and would double XP. Fix before G2.

2. **No `wasDue` anywhere.** The due-only XP rule in §5.3 needs to know whether `nextReviewAt <= now` _before_ the attempt mutates it. `ReviewsService.attempt` loads the review first, so the flag is derivable without a schema change — but it must be captured there and carried on the event, because after `recordAttempt` the old value is gone.

3. **`POST /articles/:id/reprocess` does not exist.** The articles controller has only `POST /`, `GET /`, `GET /:id`, `DELETE /:id`. "Recast a fizzled tome" in §2 has no endpoint behind it. Reprocessing is also unsafe today: `ArticleProcessorService` stage 2 does `articleChunk.createMany` without deleting existing chunks, and stage 5 creates questions unconditionally, so a second run duplicates both.

4. **No job-progress source for "Scribe stages".** Processing is fire-and-forget (Exploration 2 Approach B) with no progress reporting — only `Article.status` (`PENDING`/`PROCESSING`/`PROCESSED`/`FAILED`). The `JobLog` model exists in the schema but **is never written to by any code**; it is a placeholder for Phase 7 BullMQ. Stage-level UI ("Scribe is copying… stage 3 of 6") is therefore blocked on Phase 7, not on gamification.

5. **`GET /extension/status` does not exist.** The extension module exposes `POST /extension/quick-save` and `GET /extension/check-url` only. The `dueCount` badge in §7.5 needs a new endpoint.

6. ~~**`docs/DESIGN_SYSTEM.md` does not exist.**~~ **Corrected later the same day:** it was absent when the audit ran and was added during the session. It defines the "Quest" vocabulary, the five design principles (readable first, honest numbers, never punish, specific over generic, alive not noisy) and the UI token/component layer, and it is the source the §1 principles in this proposal are drawn from.

7. **Phase collision.** This proposal's G-phases overlap PRD phases that are not done: Phase 5 is mid-flight (PR 3 highlights, PR 4 tagging remain), Phase 6 is search evolution, Phase 7 is BullMQ. Findings #3 and #4 both depend on Phase 7. Sequencing this against the PRD roadmap is the real decision — it is not in §9 and should be added as **D11**.

8. **Test-debt interaction.** Repository tests mock Prisma; there are no testcontainers integration tests. The progression read-models are query-shaped logic whose correctness lives in SQL, so mocked tests will prove very little about them. Either accept thin coverage on the read side or close the testcontainers debt first.
