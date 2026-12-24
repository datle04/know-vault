# ADR-0022: Run BullMQ in the API Process, Tuned for the Upstash Free Tier

**Status:** Accepted
**Date:** 2026-12-23
**Deciders:** Đạt
**Context:** Phase 7, Exploration 2 (Background Processing), Approach C

## Context

Exploration 2 plans three approaches to background processing: synchronous
(Approach A), fire-and-forget (Approach B), and a real queue (Approach C). The
project has been on Approach B since Phase 1 — `ArticlesService.save()` called
`processor.process()` and discarded the promise, logging rejections. That has
two consequences a portfolio project should not leave unexamined: a failed
pipeline is never retried, and a process restart loses every in-flight article
silently.

Approach C is BullMQ on Upstash Redis, per the locked stack decision. Two
constraints of the free tiers shape how it can be deployed, and both were
researched before any code was written.

**Upstash free allows 500,000 commands per month.** A BullMQ worker with stock
options costs roughly 37,440 commands per day while completely idle — about
1.12M per month, 2.2x the quota, exhausting it in around 13 days with no work
done. The cost comes from two options: `drainDelay` (default 5 seconds — the
worker long-polls with a blocking read and comes back) and `stalledInterval`
(default 30,000 ms — the stalled-job check). This figure comes from community
write-ups rather than Upstash's documentation, and the number this project
actually incurs has to be read off the Upstash console after a day of running.
The mechanism, though, is visible in BullMQ's own option documentation and is
not in doubt.

**Render's free tier has no Background Worker service type at all.** Free covers
web services, Postgres and Redis; the cheapest worker is a paid instance. Free
web services also sleep after 15 minutes without traffic. So the worker cannot
be a separate process, and the process it shares will go to sleep unless
something keeps it awake.

## Decision

Ship Approach C as BullMQ with the worker registered in the API process, with
idle polling tuned down by two orders of magnitude:

```ts
@Processor(ARTICLE_PROCESSING_QUEUE, {
  concurrency: 1,
  drainDelay: 300,          // seconds
  stalledInterval: 300_000, // milliseconds
  lockDuration: 60_000,     // milliseconds
})
```

`drainDelay` is expressed in **seconds** while `stalledInterval` and
`lockDuration` are **milliseconds**. Getting that wrong in either direction is
precisely how the 37,440 figure arises, so the units are spelled out in a
comment at the call site.

At 300 s, idle cost falls to roughly 600 commands/day — about 18,000 a month,
under 4% of the quota. **Job latency is unaffected.** `drainDelay` governs only
how long the worker blocks when the queue is empty; a newly pushed job wakes
the blocked connection immediately. The trade is confined to stalled-job
detection, which can now take up to five minutes to notice a worker that died
mid-job. `lockDuration` is raised to 60 s so the AI calls have headroom; BullMQ
renews the lock while the job runs, and the pipeline is I/O-bound, so renewal
is never starved by a blocked event loop.

`concurrency: 1`, because the pipeline is bounded by Gemini's rate limit, not
by CPU.

Jobs carry `jobId: article.id`. BullMQ refuses a second job with a live id, so a
duplicate enqueue for an article still in the queue is dropped rather than
processed twice. Retries use `attempts: 3` with exponential backoff from 5 s,
`removeOnComplete: { count: 100 }` and `removeOnFail: false` — failures are kept
for inspection.

Retry is only safe because ADR-0021 made the pipeline idempotent first.

## Alternatives Considered

### Alternative A: Stay on Approach B (fire-and-forget)

- Pros: zero Redis cost, zero new dependencies, already working.
- Cons: no retry, no visibility, no durability across restarts. It also leaves
  Exploration 2 with two of its three approaches unexplored, which is the
  project's actual deliverable.

### Alternative B: pg-boss — a queue on Postgres

- Pros: no Redis at all, so no command metering and no second managed service.
  Transactional enqueue with the article insert, which BullMQ cannot offer.
- Cons: deviates from a locked stack decision and would need its own ADR. It
  also moves the problem rather than removing it: Neon's free compute has its
  own limits, and a polling queue on Postgres spends compute instead of
  commands. BullMQ is also the more common thing to have worked with, which for
  a portfolio project is not nothing.

### Alternative C: A separate worker process

- Pros: the textbook shape. The API can scale and restart independently of the
  worker, and the worker never sleeps because of idle HTTP traffic.
- Cons: not available. Render's free tier offers no worker service type, so
  this costs money the project has decided not to spend.

Recorded here because it is the first thing a reviewer will ask about, and the
answer is a platform constraint, not a design preference.

### Alternative D: Upstash paid tier

Rejected by CLAUDE.md rule #5 — free tier only for MVP, no paid services without
explicit approval.

### Why we chose what we chose

Both other viable options (B and C) were ruled out by constraints rather than by
engineering taste: C by Render's free plan, B by a locked decision this project
has committed to not re-litigating. What remains is BullMQ in-process, and the
only real question was whether the free Redis quota can carry it. Two option
changes bring idle cost from 224% of the quota to under 4%, with the cost landing
entirely on how fast a dead worker is noticed. That is a good trade at this
scale, and the measurement that verifies it is cheap to take.

## Consequences

**Delayed and retried jobs do not run while the service is asleep.** The worker
shares the API process, and a free Render web service sleeps after 15 minutes
without traffic. A save request wakes the service and its own job runs normally;
but a retry scheduled 5, 25 or 125 seconds out can fall after the service has
gone quiet, and will then only run when the next request wakes it. On the free
tier, "retry three times" means "retry three times, eventually".

The mitigation is an external cron pinging a cheap endpoint every 10 minutes.
That endpoint is a separate PR and brings its own consequences, recorded in
`TECH_DEBT.md`: it must be `@Public()` and `@SkipThrottle()` (an unauthenticated
request keys the global 100/min throttler by IP), must not log per request, and
keeping the service awake 24/7 is about 744 instance-hours in a 31-day month,
which has to be checked against Render's monthly allowance before it is turned
on.

**`ioredis` is now a production dependency.** BullMQ needs a TCP connection and
loads `ioredis` dynamically, so a missing install passes typecheck and lint and
fails only when a connection is first created. The REST client
`@upstash/redis` is not a substitute. `maxRetriesPerRequest: null` is mandatory
or BullMQ refuses to start.

**Use `rediss://` in production.** Upstash issues both schemes; `redis://` sends
the password over an unencrypted connection.

**One queue instance, one connection.** `BullModule.forRootAsync` is global and
lives in `AppModule`; the queue is registered once in `ArticlesModule`, which
owns the enqueue, and re-exported. `JobsModule` imports `ArticlesModule` for the
worker. Registering the same queue name in two modules would create two Queue
objects and two connections, doubling idle command cost.

**`msgpackr-extract` stays unbuilt.** It is an optional native accelerator for
BullMQ's serializer; without it `msgpackr` uses its pure-JS path, which is
irrelevant for a payload of two ids. Approving it would add a native compile
step to `pnpm install` in CI and on Render. Recorded as `false` in
`pnpm-workspace.yaml` rather than left as pnpm's placeholder, which fails
`pnpm install` outright until it is answered.

**Integration tests need a real Redis.** `test/integration-setup.ts` now starts
a `RedisContainer` alongside Postgres and provides `redisUrl`. No in-memory stub
reproduces BullMQ's Lua scripts and blocking reads faithfully, and the queue
tests are mostly about exactly those.

**The idle-cost figure is unverified for this project.** 600 commands/day is
derived from the option semantics, not measured here. Reading the real number
off the Upstash console after 24 hours of a deployed worker is the follow-up
that closes this ADR, and the number belongs in
`docs/explorations/02-background-processing.md` alongside Approaches A and B.

## References

- ADR-0021 — reprocessing idempotency, the precondition for `attempts: 3`
- `apps/api/src/modules/jobs/` — queue constants, processor, module
- `apps/api/src/modules/articles/articles.service.ts` — the enqueue
- [Upstash billing](https://upstash.com/docs/redis/overall/billing)
- [Render: the free plan has no worker service type](https://community.render.com/t/web-worker-not-part-of-the-free-plan/24555)
- BullMQ `WorkerOptions` — `drainDelay`, `stalledInterval`, `lockDuration`
