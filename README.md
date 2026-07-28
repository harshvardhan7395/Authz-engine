# Explainable ABAC + ReBac Authorization Engine

A prototype authorization engine for multi-tenant platforms with nested
organizational hierarchies (think: institution → department → group →
member). It combines **relationship-based access control** (ReBac,
Zanzibar-style relation tuples) with **attribute-based access control**
(ABAC, time/status gates layered on top), and every decision is explainable:
a grant shows the relation chain that produced it, a deny reveals nothing
about the resource to the caller while writing a full rule-by-rule trace to
an internal audit log.

## Why it exists

Built to explore a specific, hard authorization problem that comes up in
B2B platforms serving organizations with real internal structure: a global
role system (`instructor`, `student`, `admin`) breaks down the moment a
single person needs different access levels in different parts of the
hierarchy at the same time — an instructor on one course who is also a
student on another shouldn't get instructor-level access to the second
course just because they hold that role somewhere else. Plain RBAC can't
express that scoping; ReBac can. And ReBac alone can't express "this
enrollment relationship exists, but the enrollment window has closed" —
that's what the ABAC layer is for.

This was built as a focused technical exercise for a senior backend role
centered on exactly this kind of authorization design, not as a general
open-source authz library.

## What it demonstrates

- **Zanzibar-style relation tuples** (`subject`, `relation`, `object`) as
  the source of truth, with hierarchical propagation: a relation granted at
  a course level automatically covers every cohort under that course,
  computed once and flattened into a materialized table rather than
  re-derived by a live graph traversal on every request.
- **ABAC gates on top of ReBac**: a relation tuple is a durable historical
  fact (kept for audit/grading purposes even after a cohort ends); whether
  it grants *live* access is a separate, attribute-based check (enrollment
  window, account status).
- **Explainability as a first-class response shape**: grants return the
  relation chain that justified them; denials return nothing but
  `{ allowed: false }` to the caller — verbose denials are an enumeration
  vector (see `src/authz/Explain.ts`) — while a rich trace goes only to an
  internal `audit_log` table.
- **Multi-tenant isolation enforced by Postgres itself**, not application
  code: every tenant-scoped table has `FORCE ROW LEVEL SECURITY`, and the
  API connects as a dedicated non-superuser role. (Worth noting: the
  default `docker-compose` Postgres superuser bypasses RLS unconditionally
  regardless of `FORCE` — this only works because the running app uses a
  separate, deliberately unprivileged role. See `src/db/schema.sql`.)

## Tech stack

Effect.ts · Hono · oRPC · Bun · TypeScript · PostgreSQL (Row Level
Security) · Docker

## Project structure

```
src/
  domain/     Tuple and ABAC attribute types
  authz/      TupleStore, Materializer, Check, Explain, tenant-scoping helper
  api/        Hono app + oRPC router
  db/         schema.sql, migration runner, DB client layers
  seed/       multi-institution demo data
scripts/
  demo.sh     end-to-end walkthrough of every scenario below
```

## How to run it locally

Requires [Bun](https://bun.sh) and Docker.

```sh
bun install
docker compose up -d

# copy the env file - defaults match docker-compose.yml
cp .env.example .env

# apply schema (creates tables, RLS policies, and the non-superuser app role)
DATABASE_URL=postgres://authz:authz@localhost:5432/authz bun run src/db/migrate.ts

# load demo data (two institutions, a dual-role user, an expired cohort)
DATABASE_URL=postgres://authz:authz@localhost:5432/authz bun run src/seed/seed.ts

# start the API (connects as the non-superuser, RLS-enforced role)
DATABASE_URL=postgres://authz:authz@localhost:5432/authz \
DATABASE_APP_URL=postgres://app_user:app_user@localhost:5432/authz \
PORT=3000 bun run src/index.ts
```

In another terminal, run the full walkthrough:

```sh
bash scripts/demo.sh
```

This exercises, against the live API and database:
1. A direct grant, with its explanation chain
2. A denied cross-course access attempt (proving relations don't bleed across resources)
3. A denied access attempt on an *expired* cohort, despite the underlying enrollment relation still existing
4. That the relation tuple from #3 is still in the database — it's a live-access denial, not a deletion
5. A grant via hierarchy propagation (course-level relation covering a specific cohort)
6. That the API's deny response is minimal, while the full reasoning is in `audit_log`
7. The materialized permission table populated ahead of time (no live traversal at check time)
8. A version bump on re-writing an existing relation
9. Cross-tenant isolation on both reads and writes, enforced by Postgres RLS

### Resetting

```sh
docker compose down -v && docker compose up -d
# re-run migrate + seed from above
```

## Notes on scope

This is a portfolio prototype built under a tight time budget, not
production code. Known simplifications: no automated test suite (verified
via the integration script above instead); the deny path surfaces
tenant-mismatch write attempts as a generic 500 rather than a structured
4xx; `audit_log` isn't itself RLS-scoped (treated as an internal/admin-only
table in this prototype).
