# Exploration 2: Background Processing

**Status:** Approach C shipped 2026-12-23, awaiting its first production
measurement. Approach A was deliberately skipped.

The article pipeline is the project's only long-running work: five stages, two
Gemini generation calls, one embedding call per chunk, typically tens of seconds
and sometimes minutes. How that work relates to the HTTP request that triggers
it is the question this exploration asks.

## Approaches Implemented

### Approach A: Synchronous — not implemented

**Implementation:** none.

The plan in CLAUDE.md lists synchronous processing as Approach A for Phase 1. It
was never written, and this is recorded as a deviation rather than quietly
dropped.

**Why it was skipped.** The approach is not a plausible solution for any context
this project has. `POST /api/articles` would hold the connection for the whole
pipeline — tens of seconds at best, minutes when Gemini is slow. Vercel and
Render both cap request duration below that, so the request would be killed
mid-pipeline and leave an article in `PROCESSING` forever. The browser extension
sends the save and closes; there is nothing on the other end waiting for a
result. Writing it would have produced a failure mode to describe, not a
trade-off to weigh.

**What is lost by skipping it.** The exploration has two points of comparison
rather than three, and the "how bad is the naive thing" baseline is argued rather
than measured. Accepted: the argument rests on a platform timeout, which is not
a matter of opinion.

### Approach B: Fire-and-forget

**Implementation:** Phase 1 through Phase 7 (2026-12-23).
`ArticlesService.save()` called `this.processor.process(id, userId)` and
discarded the promise, attaching only a `.catch()` that logged the rejection.

**Characteristics.**

- The response returns as soon as the article row is written. Latency is a
  single insert.
- The pipeline runs in the API process, unbounded: ten saves in a minute start
  ten concurrent pipelines, each issuing Gemini calls.
- There is no retry. A transient 503 from Gemini sets the article to `FAILED`
  and nothing ever tries again.
- There is no durability. A deploy or a crash mid-pipeline loses the work with
  no trace beyond a log line, and the article stays `PROCESSING` forever.
- There is no visibility. "Which articles are being processed right now" has no
  answer other than reading logs.

**Worked well for.** Everything up to the point where a pipeline first failed
for a reason that would have succeeded on a second try. For a single user saving
a handful of articles a day, a failure that needs a manual re-save is a mild
annoyance, and the implementation cost is one line.

**Struggled with.** Exactly the three things a queue exists to provide. The
decisive one is retry: AI calls fail transiently, and this project's whole
pipeline hangs off two of them.

**Benchmarks.** One, taken on 2026-12-24 just before Approach C shipped, from
the `dev` branch:

| status      | count |
| ----------- | ----- |
| `PROCESSED` | 5     |
| `FAILED`    | 11    |
| `PENDING`   | 1     |

Grouping those 11 by `processingError` says what retry would and would not have
saved:

| failure                                                                          | rows | retry helps |
| -------------------------------------------------------------------------------- | ---- | ----------- |
| model not found (404: `text-embedding-004`, `embedding-001`, `gemini-1.5-flash`) | 5    | no          |
| embedding dimension mismatch (`expected 768 dimensions, not 3072`)               | 2    | no          |
| malformed JSON (`Unterminated string at position 1512 / 2271`)                   | 2    | maybe       |
| missing API key (403, `unregistered callers`)                                    | 1    | no          |
| transient `503 UNAVAILABLE`                                                      | 1    | yes         |

So the honest claim is narrow: **retry would have saved 1 of 11 for certain, and
3 at best.** Nine are configuration errors from the period when the pipeline was
being built — wrong model names, a wrong embedding dimension, an unset key — and
no number of attempts fixes those.

That does not weaken the case for Approach C; it relocates it. The value of a
queue here is not a high transient-failure rate, which this workload does not
have. It is that under Approach B **none of the 11 was ever retried, and nobody
knew they existed** until this query was run months later. Durability and
visibility are what was missing. Retry is the part that gets talked about and
the smallest part of the benefit.

The two malformed-JSON rows are their own finding: truncated model output at
positions 1512 and 2271, from the one `generateJSON` call in the pipeline that
sets no `maxTokens`. A retry might produce valid JSON by chance, since
temperature is above zero. That is a prompt-configuration bug wearing a
transient failure's clothes, and it is recorded in `TECH_DEBT.md`.

### Approach C: BullMQ on Upstash

**Implementation:** 2026-12-23, [ADR-0022](../adr/0022-bullmq-on-upstash-free-tier.md).
`apps/api/src/modules/jobs/`.

**Characteristics.**

- `attempts: 3` with exponential backoff from 5 s. Safe only because
  [ADR-0021](../adr/0021-reprocessing-idempotency.md) made the pipeline
  idempotent first — a retry over the old pipeline would have duplicated chunks
  and corrupted vector-search ranking.
- `concurrency: 1`. The pipeline is bounded by Gemini's rate limit, so queueing
  is the point, not parallelism.
- `jobId` is the article id, so a duplicate enqueue for an article still in the
  queue is dropped rather than processed twice.
- Jobs survive a restart. `removeOnFail: false` keeps failures for inspection.
- The worker runs in the API process, because Render's free tier has no
  Background Worker service type.

**Worked well for.** Not yet measured in production.

**Struggled with.** Two free-tier constraints, both known before the code was
written:

- Stock worker options cost roughly 37,440 Upstash commands/day while idle —
  2.2x the 500K monthly quota, exhausted in about 13 days doing nothing. Tuning
  `drainDelay` to 300 s and `stalledInterval` to 300,000 ms brings that to about
  600/day without touching job latency, because a pushed job wakes the blocked
  connection immediately. The cost lands on stalled-worker detection, which can
  now take five minutes.
- A free Render web service sleeps after 15 minutes. Since the worker shares that
  process, a retry scheduled 5, 25 or 125 seconds out can fall after the service
  goes quiet and only runs when the next request wakes it. "Retry three times"
  becomes "retry three times, eventually" until a keep-alive ping exists.

**Benchmarks.** Pending. The number that closes this exploration is the real
command count per day, read off the Upstash console after 24 hours of a deployed
worker, against the ~600/day the option semantics predict.

## Trade-off Matrix

| Criterion                  | A (sync)          | B (fire-and-forget) | C (BullMQ)               |
| -------------------------- | ----------------- | ------------------- | ------------------------ |
| Response latency           | whole pipeline    | one insert          | one insert + one enqueue |
| Retry on transient failure | none              | none                | 3 attempts, backoff      |
| Survives restart           | no                | no                  | yes                      |
| Concurrency control        | none needed       | none                | `concurrency: 1`         |
| Visibility into progress   | the response      | logs only           | queue state              |
| Infra dependencies         | none              | none                | Redis, `ioredis`         |
| Lines of wiring            | 0                 | 3                   | ~120 across 4 files      |
| Free-tier cost             | none              | none                | ~18K Upstash commands/mo |
| Viable on this platform    | **no** (timeouts) | yes                 | yes, with tuning         |

## Recommendation per context

- **A prototype with no external API calls in the pipeline**: Approach B. Three
  lines, and nothing it omits matters when there is nothing to retry.
- **Any pipeline whose failure modes are transient** — AI calls, third-party
  HTTP, anything rate-limited: Approach C, and the idempotency work before it.
  The retry is the entire value, and a retry over a non-idempotent pipeline is
  worse than no retry at all.
- **A request whose result the caller waits for**: neither of these. That is a
  different design — enqueue plus polling or a stream — and this pipeline is not
  it, because the extension fires the save and closes.
- **A free-tier deployment**: C is viable but the defaults are not. Read the
  queue library's idle-polling options before deploying, not after the quota
  warning.

## Lessons

**Idempotency is a precondition of retry, not a cleanup after it.** This was the
genuinely new idea. The instinct is to add the queue, see retries work, and tidy
up duplicates later. But the duplicate chunks a retry creates do not announce
themselves — they silently shift vector-search ranking, invalidating numbers
Exploration 1 had already measured and published. A feature that corrupts a
measurement is worse than a feature that crashes.

**"Idle" is not free in a metered system.** A worker doing nothing still costs
37,440 commands a day, because waiting for work _is_ work when the wait is
implemented as polling. The habit of reading a library's default timings before
deploying against a quota is the transferable part.

**Units in configuration are a correctness concern.** `drainDelay` in seconds
next to `stalledInterval` in milliseconds, with a 60,000x difference in meaning
between them, is the kind of thing that passes typecheck, passes tests, and
appears a month later as an exhausted quota.

**Skipping an approach needs the same rigour as implementing one.** Approach A
was dropped because a platform timeout makes it unimplementable, not because it
was boring. Writing the reason down is what separates a deviation from a gap.

**Not measuring Approach B as it ran was the real mistake.** The distribution
was sitting in `Article.status` for months and was queried once, on the day it
was about to be replaced. One query, available the whole time, taken at the last
moment it could still describe the thing being replaced. Measure the approach
you are leaving while you are still on it.

**The measurement weakened the headline argument and improved the real one.**
Going in, the case for a queue was "AI calls fail transiently, so retry". The
data says transient failures are 1 of 11 here. What the data actually indicts is
invisibility: eleven articles broken for months with no surface that showed it.
Had the number been taken earlier, Approach C would have been justified on
durability and visibility from the start, which is both more accurate and the
part that survives a reviewer asking "how often does Gemini really fail?".
