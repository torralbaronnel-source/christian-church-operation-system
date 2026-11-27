---
name: turso-drizzle
description: Turso/libSQL and Drizzle ORM work for this project — schema changes, migrations, tenant-scoped queries, pagination, and the libSQL failure modes that cost us real debugging time.
metadata:
  sources: tursodatabase/agent-skills (MIT, official Turso), Mindrally/skills drizzle-orm (Apache-2.0)
---

# Turso + Drizzle in COSS.life

Use this whenever a task touches the database: schema, queries, migrations, indexes,
read volume, or a `*.server.ts` file that talks to Turso.

Reference pages live beside this file in `references/`. Read the one you need
instead of guessing:
`turso-db.md`, `turso-serverless-sdk.md`, `turso-js-sdk.md`, `turso-sync.md`,
`turso-fts.md`, `turso-vector.md`, `turso-cloud.md`, `turso-cloud-js.md`,
`drizzle-orm.md`.

## Where things live here

| Thing | Place |
|---|---|
| Single Drizzle schema | `src/lib/schema.ts` — every table, no per-module schema files |
| Migrations | `db/changes/<YYYYMMDD>-<name>.sql`, applied with `node scripts/apply-change.mjs db/changes/<file>.sql` |
| Typed queries | `*.server.ts` beside the feature (`src/features/*/*.server.ts`, `src/api/*.server.ts`) |
| Pure rules (no SQL) | `*-directory.ts` — unit-testable, no database |
| Test fixtures | Each test builds its own in-memory tables; a new table must be added to the fixtures of the tests that touch it |

**The split that matters:** pure rules go in `*-directory.ts`, database work in
`*.server.ts`. Never mix the two — the tests depend on the rules being callable
without a database.

## Migration rules learned here

- Additive only. New nullable columns, new tables, new indexes. Never a destructive
  rewrite of a production table without a written plan and a rollback.
- Write the SQL file, then apply it, then read the result back (`PRAGMA table_info`)
  to prove it landed. "I wrote the migration" is not evidence.
- `CREATE UNIQUE INDEX IF NOT EXISTS` is the only place a business rule can be
  enforced even when a future screen forgets to check. Put identity and uniqueness
  rules in the index, not only in code.
- Unique scoping: a member number is unique **per church**
  (`uniqueIndex on (church_id, permanent_member_no)`), never globally. Three
  churches may each hold `CCOS-2026-00001`.
- SQLite supports partial indexes (`WHERE status = 'active'`) — verify before
  relying on one.

## Queries

- **Every tenant-owned query carries `church_id` in its `WHERE`.** Never look a
  person up by `member_number` alone: 15 numbers in our live data are already
  shared by two churches.
- **Paginate reads.** Free-tier Turso bills rows read. A member list reads one
  page (`LIMIT/OFFSET`) plus a `COUNT`, never the whole roll. The demo church has
  51 members; a real church will have thousands.
- **Search belongs in SQL, not the browser.** Filters go in the `WHERE` clause so
  a search reaches members on any page. Filtering client-side after a page load
  silently misses everyone else.
- No N+1: read the rows you need, then join or batch. Never query inside a loop.
- Keep write transactions short. Create person + membership + credential together
  when they must all succeed.

## The libSQL traps we actually hit

- **A wrong call shape panics the whole process instead of returning an error.**
  Passing a SQL string plus a bare object, instead of the object form
  (`{ sql, args }`), kills the runtime with no usable stack. If a test run dies
  with a panic and no message, suspect an argument shape first.
- Node-only APIs are unavailable in Workers. Use what the serverless SDK page
  describes.
- `node --env-file=.env.txt` is how local scripts reach Turso. `.env` does not
  exist here; `.env.txt` does.
- **PowerShell mangles inline JSON and JS.** Always write a temp `.mjs` file and
  run `node <file>`, then delete it.

## Verify before saying it works

1. `npx tsc --noEmit` clean.
2. The migration applied and read back.
3. A live query against the real database for the data shape you assume — run it
   before designing around it. Our identity work only became correct after
   counting live rows: 66 members but 51 distinct numbers.
