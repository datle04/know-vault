# ADR-0017: Move Generation to gemini-3.5-flash-lite

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** Đạt
**Context:** Phase 6, Exploration 1 (Search) — surfaced while generating the benchmark corpus

## Context

The PRD stack table specified "Google Gemini 2.0 Flash — 1500 free req/day,
multimodal". Two things about that row were no longer true.

The code had never run 2.0. `GeminiProvider` hardcoded `gemini-2.5-flash` in
three places. Nobody recorded the change, so the PRD and the code had disagreed
since Phase 2.

More importantly, the quota claim was stale. Google reduced the free tier in
December 2025. Measured in AI Studio on 2026-12-01, `gemini-2.5-flash` on the
free tier allowed 5 RPM, 250K TPM and **20 requests per day** — not 1500.

Twenty requests per day is not a theoretical limit for this codebase. The
pipeline makes two generation calls per article saved
(`article-processor.service.ts:82` for concepts, `:129` for questions) and one
per free-text answer graded (`answer-evaluation.service.ts:40`). At 20 RPD the
whole deployment supports roughly **10 articles or 20 graded answers per day,
across all users combined**. A single ten-question review session with written
answers consumes half of one day's budget.

Phase 6 then made this blocking rather than merely tight. Exploration 1 needs a
48-article benchmark corpus with controlled vocabulary overlap. Generating it
costs 48 requests minimum. The first attempt stopped after 8 articles with
`429 You exceeded your current quota`.

While working around that, the 2.5 family was retired outright:

```
404 This model models/gemini-2.5-flash-lite is no longer available to new
users. Please update your code to use models/gemini-3.5-flash-lite
```

So the decision stopped being "should we move" and became "move where".

## Decision

Use `gemini-3.5-flash-lite` for all text generation, defined once as a `MODEL`
constant in `gemini.provider.ts` rather than repeated at each call site.

Free tier is reported at roughly 15 RPM / 250K TPM / **500 RPD**; Google no
longer publishes these numbers, so AI Studio is the only authority for a given
project. Paid pricing is $0.30 per 1M input tokens and $2.50 per 1M output
tokens, with thinking tokens billed as output.

Five hundred requests per day is about 250 articles or 500 graded answers per
day. That is enough for Phase 6 and Phase 7, and enough for the project to be
demonstrated. It is not enough for ten concurrent users, which is a constraint
this ADR records rather than solves.

## Alternatives Considered

### Alternative A: Stay on gemini-2.5-flash

- Pros: no change, no ADR, no corpus regeneration
- Cons: impossible. The endpoint returns 404 for new users. Even if reachable,
  20 RPD cannot generate a 48-article corpus

### Alternative B: Add Groq as a second provider now

- Pros: `llama-3.1-8b-instant` offers 30 RPM / 14,400 RPD; would finally
  exercise the `AIProvider` abstraction, which no second live provider has ever
  used — `openai.provider.ts` exists with zero references anywhere
- Cons: this is the planned content of Exploration 3 in Phase 8. Doing it now,
  under quota pressure, produces a wired-up provider and no comparison data,
  which spends the exploration's substance to buy headroom that one model-string
  change already buys

### Alternative C: Package a local model in Docker

- Pros: zero marginal cost; removes the quota ceiling for corpus generation and
  CI; hardware available locally fits a 7–8B Q4 model fully on GPU
- Cons: does not solve the stated problem. Render's free tier has 512 MB RAM and
  no GPU, so a local model cannot serve production. It also conflicts with the
  CLAUDE.md rule restricting Docker to testcontainers and production images.
  Still worth doing later, for corpus generation and as an Exploration 3 cost
  baseline — but as its own decision, not this one

### Why we chose what we chose

B and C are both worth doing and neither addresses the blocker. The blocker is a
daily request ceiling 25 times too low, and a one-constant change lifts it 25
times. Keeping Groq for Phase 8 preserves Exploration 3's reason to exist.

## Consequences

**The recorded cost history is wrong, and not only because of this change.**
`INPUT_COST_PER_TOKEN` and `OUTPUT_COST_PER_TOKEN` carried `0.075` and `0.3` per
1M — `gemini-2.0-flash` prices — while the code called `gemini-2.5-flash`, whose
real pricing is $0.30 / $2.50. Every `AICallLog` row written before commit
`ac51d62` understates cost, by roughly 4x on input and 8x on output. There is no
honest backfill: the rows do not record which model answered. Exploration 3 must
take its cost baseline from after that commit and say so.

**`thinkingBudget: 0` is invalid on this model.** It returns
`400 INVALID_ARGUMENT`. Probed against the live API, the accepted ways to
suppress thinking are `thinkingLevel: MINIMAL` (and `LOW`) or a positive
`thinkingBudget`; `thinkingBudget: -1` is dynamic and spent 244 thinking tokens
on a 9-token prompt. The code now passes `ThinkingLevel.MINIMAL`.

This mattered beyond the new code. `generateText` had carried
`thinkingBudget: 0` since Phase 2, valid on 2.5 and invalid on 3.5, and
`answer-evaluation.service.ts:43` passes `json: true`, which is the branch that
sets it. Changing the model therefore broke answer grading, silently: every
provider is mocked in unit tests, so the suite stayed green. The lesson is
recorded in the debt register — a provider whose request shape is never
exercised against the real API has no test coverage of the thing most likely to
break.

**The benchmark corpus was regenerated in full.** All 48 articles now come from
one model. Keeping the 8 earlier articles would have left `corpus.json` claiming
a single `model` field for a mixed corpus. Flash-Lite ignored the "use `##`
headings" instruction in 6 of 48 articles, which `docs/explorations/01-search.md`
must record as a corpus limitation.

**The query set was re-judged.** Judgements are now against 48 articles, with
`judgedAgainstArticleCount` bumped so the guard in `seed.ts` fails loudly if the
corpus grows again. The `write amplification` query was dropped: at 48 articles
it matches 7, discussed as a real property in 5 of them, so any two-article
judgement would be arbitrary.

**The ceiling moved, it did not disappear.** At 500 RPD the failure mode is still
a 429 returned to a user. Phase 7 (Background Processing Maturity) should put the
pipeline behind a BullMQ limiter so the ceiling degrades into a slow queue
instead of an error.

## References

- Supersedes the "AI Generation" row of the PRD stack table (Section 3),
  corrected in the same change
- ADR-0004 — embeddings stayed on `gemini-embedding-001` (100 RPM / 1000 RPD),
  which this reduction did not affect
- `apps/api/src/modules/ai/providers/gemini.provider.ts` — the `MODEL` constant
  and both thinking-config call sites
- `docs/explorations/data/01-search-fts.json` — the Approach A measurement this
  corpus made possible
- Commits `ac51d62` (model and costs), `5a5ef1a` (thinking level), PR #30
