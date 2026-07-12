# ADR-0007: AI Answer Evaluation Alongside Self-Grading

**Status:** Accepted  
**Date:** 2026-07-07  
**Deciders:** Đạt  
**Context:** Phase 4 — Review System

## Context

PR-3 shipped the classic SM-2 review loop where the user self-grades recall
on the 0-5 quality scale (Anki-style): reveal the expected answer, judge your
own recall, submit a quality. It is free, instant, and honest — but purely
subjective and gives no feedback.

KnowVault's differentiator is that it is AI-native. A natural enhancement is
to let the user type a free-text answer and have the model grade it against
the stored `expectedAnswer`, producing both a 0-5 quality (which feeds SM-2)
and written feedback.

The question: should AI grading _replace_ self-grading, sit _behind the same
endpoint_, or run as a _parallel_ path?

## Decision

**Offer both, as two separate endpoints that share one domain path.**

- `POST /reviews/:questionId/attempt` — self-graded (`{ quality }`), unchanged
- `POST /reviews/:questionId/evaluate` — AI-graded (`{ userAnswer }`): the
  `AnswerEvaluationService` calls Gemini via the provider abstraction, the
  `evaluate-answer.v1` prompt template parses/validates/clamps the output to
  a 0-5 quality plus feedback, and that quality drives the _same_
  `Review.recordAttempt()` → SM-2 → `save()` path as self-grading.

Both paths converge on the aggregate: only the _source_ of `quality` differs.
AI grading is opt-in per attempt.

## Alternatives Considered

### Alternative A: Self-grade only (Anki classic)

- Pros: Zero cost, instant, no external dependency, user stays in control.
- Cons: Subjective; relies on honesty/discipline; no feedback on what was
  missed; doesn't exercise the "AI-native" thesis of the project.

### Alternative B: AI-grade only (replace self-grade)

- Pros: Objective-ish, actionable feedback, no self-deception.
- Cons: Every review costs Gemini tokens and adds latency; the LLM can grade
  inconsistently or wrongly; forces the user to type a full answer even for a
  quick refresh; deletes a working, free approach (Approach A) we want to
  keep for comparison.

### Why both (parallel endpoints)

Follows the project's multi-perspective methodology: don't delete Approach A —
run both and compare. It also gives the user control over cost (AI grading is
opt-in), a free fallback, and lets us later compare self-graded vs AI-graded
quality distributions on the same content. The extra API surface is small
because both endpoints reuse the same domain path.

## Consequences

**Easier:**

- Users pick per context: quick self-grade, or type an answer for AI feedback.
- Cost is opt-in — self-grade stays free; only `/evaluate` spends tokens.
- Every AI grade is logged to `AICallLog` (userId, tokens, cost, latency),
  feeding future cost analysis (Exploration 3).
- Untrusted AI output is contained: `parseResponse` rounds, clamps to 0-5,
  and derives `correct`, so a hallucinated grade can never break SM-2.

**Harder:**

- Two endpoints and two service methods (mitigated: shared domain path).
- AI grading quality itself is unverified — is the model a good grader? That
  is a separate evaluation problem.

## Deferred (explicit scope boundary)

- **Rate limiting:** `/evaluate` touches AI but is currently unprotected.
  `@nestjs/throttler` is not set up anywhere in the project — a cross-cutting
  gap versus the security baseline. Deferred to a dedicated PR that sets up
  ThrottlerModule (per-user daily limits for AI, per-IP for auth) with its own
  ADR. Tracked as a follow-up issue.
- **Provider usage limitation:** `AIProvider.generateJSON` does not return
  token/cost usage, so `AnswerEvaluationService` uses `generateText` + manual
  parsing to obtain cost. A future refactor should unify JSON parsing with
  usage reporting.
- **Grader quality evaluation:** measuring whether the AI grades well (vs a
  labelled test set) belongs to the AI Quality Evaluation framework (Phase 8).

## References

- PRD Section 6.4 (Questions & Reviews), 7.3 (prompt templates), 7.4 (AI quality), Section 13 (Phase 4)
- ADR-0006 — repository pattern (the shared data path)
- `apps/api/src/modules/ai/prompt-templates/evaluate-answer.v1.ts`
- `apps/api/src/modules/reviews/answer-evaluation.service.ts`
