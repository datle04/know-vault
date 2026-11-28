# Runbook

Operational reference for KnowVault: the commands you actually run, and the
environment traps that have already cost time. Written for the developer working
on this repository.

Shell note: the primary shell on the development machine is **PowerShell**. Where
a command differs between PowerShell and bash, both are given.

---

## Running the apps

All commands run from the repository root unless stated otherwise.

| What      | Command                                  | Port |
| --------- | ---------------------------------------- | ---- |
| Backend   | `pnpm --filter @knowvault/api start:dev` | 3001 |
| Frontend  | `pnpm dev:web`                           | 3000 |
| Extension | `pnpm dev:ext` (build watch)             | —    |

After `pnpm dev:ext`, load the unpacked extension from `apps/extension/dist` at
`chrome://extensions`.

**Known defect in the root scripts:** `apps/api/package.json` has no `dev`
script — it uses `start:dev`. So `pnpm dev:api` and `pnpm dev` (parallel across
all apps) both fail on the api part. Fix by adding `"dev": "nest start --watch"`
to `apps/api/package.json`; that also makes `pnpm dev` work.

## First run, or after pulling

```bash
pnpm install
pnpm --filter @knowvault/api prisma:generate
```

Run migrations only when the schema changed, and only against the Neon `dev`
branch first (CLAUDE.md anti-pattern #22):

```bash
pnpm --filter @knowvault/api prisma:migrate
```

## Before committing

```bash
pnpm typecheck && pnpm lint && pnpm test
```

Per-package when iterating:

```bash
pnpm --filter @knowvault/api test
pnpm --filter @knowvault/web test
pnpm --filter @knowvault/web test:watch
```

---

## Database

Two URLs in `apps/api/.env`: `DATABASE_URL` (pooled, runtime) and
`DIRECT_DATABASE_URL` (direct, migrations — PgBouncer cannot do DDL).

Neon branches: `dev` → `test` → `main`. Migrate in that order, never straight to
`main`.

Inspect data:

```bash
pnpm --filter @knowvault/api prisma:studio
```

Seed:

```bash
pnpm --filter @knowvault/api prisma:seed
```

### Ad-hoc queries from the shell

`apps/api` is ESM (`"type": "module"`), but `node -e` runs CommonJS, so `require`
works. Module resolution is relative to the **current directory** for `-e`, so
run it from `apps/api`.

`dotenv` is a dependency, so the shortest form is:

```bash
cd apps/api && node -e "require('dotenv/config'); const {PrismaClient}=require('@prisma/client'); const p=new PrismaClient(); p.article.count().then(n=>{console.log(n); process.exit(0)})"
```

Two traps:

- In PowerShell, `$` inside a double-quoted string is variable interpolation, so
  `p.$disconnect()` breaks. Use `process.exit(0)` instead, or escape with a
  backtick.
- PowerShell has no inline env-var prefix. `FOO=bar node ...` is a parse error.
  Pass values as `process.argv[1]` (`node -e "..." thevalue`) or set
  `$env:FOO = 'bar'` on its own line first.

---

## Maintenance scripts

All live in `apps/api/scripts/` and run under `tsx`. Each is self-contained
(no Nest DI) because `tsx` does not emit decorator metadata.

| Script                        | Command                                                    | What it does                                                             |
| ----------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| `backfill-concept-embeddings` | `pnpm --filter @knowvault/api backfill:concept-embeddings` | Embeds every `Concept` whose `embedding` is NULL                         |
| `backfill-article-markdown`   | `pnpm --filter @knowvault/api backfill:article-markdown`   | Re-extracts articles whose content lost block structure; rebuilds chunks |
| `cleanup-orphan-concepts`     | `pnpm --filter @knowvault/api cleanup:orphan-concepts`     | Deletes concepts nothing references any more                             |

The latter two accept `--dry-run`. Always dry-run first — both write to live
data and neither is reversible.

### Article markdown backfill

Finds articles with no blank line in `content`, re-fetches the URL, converts the
cleaned HTML to Markdown, and rebuilds `ArticleChunk` rows plus their embeddings.

Leaves `Concept`, `Question` and `Review` alone on purpose: regenerating
questions would delete `Question` rows, and `Review` cascades from those,
destroying SM-2 progress.

Refuses to overwrite when a re-fetched page still has no blank line, so a
truncated fetch cannot replace bad content with worse. See ADR-0011.

### Orphan concept cleanup

A concept is garbage when no article, question or note points at it and it has no
`USER_CREATED` / `USER_CONFIRMED` link to another concept. `AI_SUGGESTED` links
do not count as liveness, which is what lets AI-linked orphan pairs be collected.

The runtime path (`ArticlesService.delete`) already sweeps per user after every
article deletion. This script exists for orphans created before that existed, and
as a hand-run check. See ADR-0012.

---

## Account recovery

`passwordHash` is bcrypt with 12 rounds and a per-hash salt. A forgotten password
cannot be retrieved, only replaced. There is no `/auth/forgot-password` endpoint
— a real gap, noted for Phase 11.

PowerShell:

```powershell
cd apps/api
node -e "require('dotenv/config'); const bcrypt=require('bcrypt'); const {PrismaClient}=require('@prisma/client'); const p=new PrismaClient(); const pw=process.argv[1]; if(!pw||pw.length<8||pw.length>72){console.error('password must be 8-72 chars'); process.exit(1)} bcrypt.hash(pw,12).then(h=>p.user.update({where:{email:'YOUR_EMAIL'},data:{passwordHash:h}})).then(u=>{console.log('password reset for',u.email); process.exit(0)}).catch(e=>{console.error(e.message); process.exit(1)})" NEW_PASSWORD
```

Constraints: 8–72 characters (`MinLength(8)` / `MaxLength(72)` in the register
DTO; 72 is bcrypt's own limit). Rounds must stay 12 to match `BCRYPT_ROUNDS` in
`auth.service.ts`.

This does **not** invalidate existing refresh tokens — open sessions survive. To
cut them, also run `p.refreshToken.deleteMany({ where: { userId } })`.

The password ends up in shell history. Clear it with `Clear-History` and by
removing `(Get-PSReadlineOption).HistorySavePath`.

---

## Environment traps already encountered

### DNS blocking breaks server-side fetches

`medium.com` resolved to `::1` / `127.0.0.1` on the development machine, so Node's
`fetch` returned `ECONNREFUSED`. The hosts file was clean — the router's resolver
was returning loopback.

```bash
nslookup medium.com            # local resolver
nslookup medium.com 8.8.8.8    # public resolver, for comparison
```

Chrome reached the site anyway because it uses DNS-over-HTTPS. That is also how
the affected articles were saved in the first place: the extension sends HTML from
the browser, so the server never had to resolve the domain.

This breaks two things: the backfill script, and `fetchAndExtract` — the
server-side fallback used when `quick-save` arrives without HTML.

Fix at the router, or on the adapter (needs admin):

```powershell
Get-DnsClientServerAddress -AddressFamily IPv4 | Select-Object InterfaceAlias, ServerAddresses
Set-DnsClientServerAddress -InterfaceAlias "<adapter>" -ServerAddresses 1.1.1.1,8.8.8.8
Clear-DnsClientCache
```

`dns.setServers()` inside the script does not help: undici's `fetch` goes through
`dns.lookup`, which is the OS resolver.

### Node hides the real fetch error

Every transport failure surfaces as the bare message `fetch failed`, with the
reason on `err.cause.code`. Unwrap it before reporting, or a DNS block and a TLS
failure look identical.

---

## Cascade map

Worth knowing before deleting anything.

```
User ─┬─> Article ─┬─> ArticleChunk        (Cascade)
      │            ├─> ArticleConcept      (Cascade)
      │            ├─> Question ──> Review ──> ReviewAttempt   (all Cascade)
      │            ├─> Highlight           (Cascade)
      │            └─> Note.articleId      (SetNull — the note survives)
      ├─> Concept ─┬─> ArticleConcept / QuestionConcept / NoteConcept (Cascade)
      │            └─> ConceptLink, both directions                  (Cascade)
      ├─> Note ────> NoteConcept           (Cascade)
      └─> RefreshToken, UserPreference, OAuthAccount (Cascade)
```

Deleting an article therefore destroys the SM-2 state of its questions. Check
before doing it:

```bash
cd apps/api && node -e "require('dotenv/config'); const {PrismaClient}=require('@prisma/client'); const p=new PrismaClient(); const id=process.argv[1]; (async()=>{ const qs=await p.question.findMany({where:{articleId:id},select:{id:true}}); const rs=await p.review.findMany({where:{questionId:{in:qs.map(q=>q.id)}},select:{id:true,repetitions:true}}); console.log('questions',qs.length,'reviews',rs.length,'with progress',rs.filter(r=>r.repetitions>0).length); process.exit(0)})()" ARTICLE_ID
```

`repetitions > 0` is the number of reviews that would lose real progress. Zero
means the rows are still at their seeded defaults and nothing is lost.

---

## Git workflow

Never commit to `main`. Branch prefixes: `feat/`, `fix/`, `chore/`, `refactor/`,
`style/`, `test/`, `docs/`, `perf/`, `ci/`, `build/`.

Conventional commits, English, imperative mood, lowercase subject, no trailing
period, under 72 characters. Atomic — one logical change per commit; if the
subject needs "and", split it.

Interactive flags (`git rebase -i`, `git add -i`) do not work in this
environment.

---

## Where things are

| What                | Where                                       |
| ------------------- | ------------------------------------------- |
| Prisma schema       | `apps/api/prisma/schema.prisma`             |
| Domain layer        | `apps/api/src/domain/`                      |
| Repository impls    | `apps/api/src/infrastructure/persistence/`  |
| AI providers        | `apps/api/src/modules/ai/providers/`        |
| Prompt templates    | `apps/api/src/modules/ai/prompt-templates/` |
| Content helpers     | `apps/api/src/common/content/`              |
| Maintenance scripts | `apps/api/scripts/`                         |
| Web routes          | `apps/web/src/app/`                         |
| UI strings          | `apps/web/messages/en.json`                 |
| ADRs                | `docs/adr/`                                 |
| Explorations        | `docs/explorations/`                        |
| Skills evidence     | `docs/skills.md`                            |
