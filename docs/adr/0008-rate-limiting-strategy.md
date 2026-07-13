# ADR-0008: Rate Limiting Strategy

**Status:** Accepted  
**Date:** 2026-07-13  
**Deciders:** Đạt  
**Context:** Phase 4 — closing the gap deferred in ADR-0007

## Context

Rate limiting is listed as a day-one security baseline (CLAUDE.md §Security,
PRD Section 15), but `@nestjs/throttler` had never actually been installed —
no endpoint in the project was limited. ADR-0007 recorded `/reviews/:id/evaluate`
as knowingly unprotected and deferred the fix here.

Three _different_ problems hide under the single phrase "rate limiting", and
they do not share a key:

| Problem              | Endpoints                                         | Correct key                                |
| -------------------- | ------------------------------------------------- | ------------------------------------------ |
| Password brute-force | `/auth/login`, `/auth/register`                   | **IP** — the attacker has no account yet   |
| AI cost / quota burn | `/reviews/:id/evaluate`, article save, quick-save | **userId** — cost is a per-account concern |
| General fair use     | everything                                        | userId, falling back to IP                 |

A single IP-keyed limiter cannot serve all three.

## Decision

**`@nestjs/throttler` with a custom per-user tracker, applied globally.**

1. **Global baseline:** `ThrottlerModule.forRoot([{ name: 'default', ttl: 60s, limit: 100 }])`,
   enforced by an `APP_GUARD`.
2. **`UserThrottlerGuard`** overrides `getTracker()`: returns `req.user.id` when
   authenticated, else `req.ip`. The key-selection logic is extracted as a pure
   `resolveTracker()` function so it is unit-testable without the DI container.
3. **Guard order matters:** `JwtAuthGuard` is registered _before_ the throttler
   so `req.user` exists when the tracker runs.
4. **Per-route limits** as static constants (`common/rate-limits.ts`):
   login 5/min, register 3/hour, `/evaluate` 50/day, article save 100/day,
   extension quick-save 100/day.
5. **`trust proxy` enabled only in production.** Behind Render's proxy, `req.ip`
   would otherwise be the proxy's address — every client would share one bucket
   and an IP limit would lock out all users at once. Enabling it outside a proxy
   would let clients spoof `X-Forwarded-For` and bypass limits entirely.

## Alternatives Considered

### Alternative A: Stock `ThrottlerGuard` (IP-only)

- Pros: Zero custom code; works out of the box.
- Cons: AI cost is per-account, not per-IP — a user switching networks resets
  their quota, while users behind one NAT/corporate proxy share a bucket and
  throttle each other. Wrong key for two of the three problems.

### Alternative B: Custom counter in the service (e.g. count today's `AICallLog` rows)

- Pros: An exact per-user AI budget shared across _all_ AI routes.
- Cons: Reinvents throttling; a DB round-trip on every request; no 429 /
  `Retry-After` semantics for free; does nothing for auth brute-force, so we
  would still need a throttler alongside it.

### Why the chosen approach

Standard middleware semantics (429, headers, declarative per-route config) with
the _right key per concern_. The only custom code is a four-line `getTracker`
override, which is the minimum needed to make per-user limits correct.

## Consequences

**Easier:**

- 429 responses and per-route limits are declarative (`@Throttle`).
- One user exhausting their AI quota cannot affect another user on the same IP —
  covered by an integration test that would fail if the tracker silently fell
  back to IP.

**Known limitations (accepted, not hidden):**

- **Fixed window, not sliding.** A client can send `limit` requests at the end of
  one window and `limit` again at the start of the next — up to 2× the limit in a
  short burst. Acceptable at this scale.
- **In-memory storage.** Counters are per-instance, so scaling past one instance
  multiplies the effective limit. Upstash Redis is already in the stack; a Redis
  throttler storage should be adopted when the API scales out.
- **Buckets are per-route** (`tracker + class + handler`). Article save and
  extension quick-save therefore have _separate_ 100/day budgets — one user can
  trigger 200 AI processings per day. A shared cross-route AI budget would need
  a custom implementation.
- **Limits are static constants, not env-driven.** `@Throttle` decorators are
  evaluated while the module graph is imported — before `ConfigModule` reads
  `.env` — so a `process.env` lookup there would silently use its default.
  Env-configurable limits would require `ThrottlerModule.forRootAsync` with named
  throttlers.
- **`trust proxy: 1`** assumes exactly one proxy hop. A different deployment
  topology requires adjusting the hop count.

## References

- CLAUDE.md — Security baseline (#11 rate limiting), PRD Section 15
- ADR-0007 — deferred this work and named the gap
- `apps/api/src/common/guards/user-throttler.guard.ts`
- `apps/api/src/common/rate-limits.ts`
