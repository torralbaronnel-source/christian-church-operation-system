# Two-database plan — one system, two roles

**Status:** proposed, not yet implemented.
**Scope:** split COSS.life's data between Database 1 (system of record) and Database 2
(activity store), so the monthly read allowance of each Turso organisation is
actually used.

---

## 1. What was measured, not assumed

| Check | Result |
|---|---|
| `TURSO_DATABASE_URL` (Database 1) | `christian-church-operation-system`, 62 tables, 4,126 audit rows, 67 members |
| `TURSO2_DATABASE_URL` (Database 2) | `cosslife` — **0 tables**, empty, never migrated |
| Organisation of Database 2 | `cosslife` (live, starter plan) |
| Organisation of Database 1 | **not** `cosslife` (`/v1/organizations/cosslife/databases` → 404) |
| Quota per organisation | `rowsRead 500M`, `rowsWritten 10M` |

Because the two databases sit in **different organisations**, their read allowances
are separately metered. Splitting real traffic between them genuinely doubles what
the platform can serve. Splitting inside one organisation would have achieved
nothing.

I could not read per-database monthly rows for Database 1: its token reaches
`/v1/databases` but the organisations endpoint does not list it, so the usage
endpoint has no path to walk. **Before cutover, measure Database 1's monthly
reads** — otherwise we cannot prove the split helped.

---

## 2. The roles each database takes

The rule that decides a table's home: **a table must never need a join to the other
database inside one query.** libSQL has no cross-database joins over HTTP, so a
shared query would become two round trips in application code.

| Database | Role | Tables |
|---|---|---|
| **1 — system of record** | Authority, identity, money, tenancy. Everything a decision depends on. | `churches`, `organizations`, `people`, `member_identities`, `login_identities`, `church_members`, `church_admins`, `platform_users`, all auth sessions, all roles and permissions, all finance, `church_events`, `event_checkins`, `member_qr_tokens` |
| **2 — activity store** | Append-heavy evidence. Written constantly, read occasionally, never consulted when granting a permission. | `audit_logs`, `data_access_logs`, `qr_scan_logs` (phase 1), then `notifications`, `notification_jobs`, `job_runs` (phase 2) |

### Why these tables and not others

- **`qr_scan_logs`** — the strongest candidate: inserted once per scan, and **nothing
  in the codebase ever reads it back**. Pure write weight leaving Database 1.
- **`audit_logs`** — read in three places (`audit-log/audit.server.ts`,
  `organization.server.ts`, `permissions.server.ts`), all simple `WHERE`/`LIKE` filters
  with **no joins**. 4,126 rows already accumulated, and it grows with every write in
  the app.
- **`data_access_logs`** — written by the privacy module, read by one church-scoped list.
  No joins.
- **Not moved in phase 1:** `notifications`, `notification_jobs`, `job_runs`. They look
  append-heavy but the delivery pipeline reads `account_profiles` on Database 1 while
  holding job state, and the platform health page aggregates them. Moving them means
  threading two connections through one workflow — worth doing, but only after phase 1
  proves the pattern.
- **Never moved:** anything a permission, session or money decision reads. `login_identities`
  and `member_identities` especially — the unique-email guardrail and the permanent QR
  registry must have exactly one source of truth.

### Constraints confirmed by inspection

- None of the six candidate tables declares a `REFERENCES` clause — **there is no
  foreign key from a log row to a core row**, so the split cannot orphan anything.
- No query in `src/` joins a log table to a core table.
- No code deletes from `audit_logs`, `qr_scan_logs` or `data_access_logs`, so the
  app does not depend on physical adjacency.

---

## 3. How the code connects to both

```mermaid
flowchart TD
  A("Hono route") --> B("Domain .server.ts")
  B --> C{"What is it reading?"}
  C -->|"identity, members, money"| D("getDb()")
  C -->|"an activity record"| E("getActivityDb()")
  D --> F("Database 1")
  E --> G("Database 2")
  F --> H("One system, one worker")
  G --> H
```

- `src/lib/turso.server.ts` gains a second cached client factory, reading
  `TURSO2_DATABASE_URL` / `TURSO2_AUTH_TOKEN` (the names already in `.env.txt`).
  Keep the current quote-trimming and `libsql://` → `https://` rewriting — Workers
  have no raw TCP.
- `src/lib/db.server.ts` gains `getActivityDb()`, built from `schema.ts` against that
  second client. **One schema module, two connections** — the Drizzle types stay
  identical, so no call site changes shape.
- `worker/secrets.mjs` adds `ACTIVITY_DATABASE_URL` / `ACTIVITY_DATABASE_TOKEN` to the
  upload list, mapped from `TURSO2_*`. Bindings are per-isolate, so both values are
  read inside `fetch` like the existing pair.
- Only the three `*.server.ts` files that touch log tables import `getActivityDb()`.
  Every other caller keeps `getDb()` and is untouched.

**Deliberate rule:** when a screen shows a member *and* their audit trail, that is
**two queries**, in that order, never one joined query. The plan forbids any helper
that pretends the two databases are one.

---

## 4. Migration sequence

Four phases, each reversible, nothing dropped.

### Phase A — Database 2 takes a schema

1. `db/changes/20261237-activity-tables.sql` holds **only** the three log tables with
   their indexes, copied verbatim from the migrations that created them
   (`20261222-privacy-compliance.sql`, `20261233-qr-scan-logs.sql`, and the audit table's
   original file).
2. Extend `scripts/apply-change.mjs` with `--target=activity`, so the same runner can
   point at `TURSO2_*`. Today it hardcodes `TURSO_DATABASE_URL`.
3. Verify with `PRAGMA table_info` on Database 2 and a `PRAGMA index_list` per table.
   **Done when the three tables and their indexes exist and Database 1 is unchanged.**

### Phase B — Backfill

1. Read from Database 1 in `id`-ordered batches of 1,000 (`WHERE id > ? ORDER BY id LIMIT 1000`),
   insert into Database 2 with `INSERT OR IGNORE` — idempotent, so a re-run cannot duplicate.
2. Record a high-water mark: the last `id` copied, per table, plus a row count on both sides.
3. **Done when both counts match**, and re-running the backfill writes 0 rows.

### Phase C — Cut over behind a switch

1. A single flag — `ACTIVITY_STORE` in `platform_settings` (or an env var while trialling) —
   chooses Database 1 or 2 for each of the three tables, defaulting to **1**.
2. Deploy with the flag off, then flip it. Writes and reads move together; there is no
   dual-write window, because a log row written twice is worse than a log row written once.
3. **Failure rule:** if Database 2 is unreachable, a check-in must still succeed — but the
   failure is **reported to Sentry and counted**, not swallowed. The existing
   `try { … } catch {}` in `noteScan()` is one of the anti-patterns this project already
   names; it gets a real destination.
4. **Done when** one scan, one audit entry and one privacy read land on Database 2, and
   `/api/health` reports both stores as connected.

### Phase D — Retirement of the old copies (not deletion)

1. Stop writing to the Database 1 copies; keep them, read-only, for 30 days.
2. A rollback is then one flag flip plus a short re-copy of rows newer than the high-water
   mark — the Database 1 tables are still complete up to cutover.
3. **No table is dropped.** If a later decision retires them, it ships as its own migration
   with an export first.

---

## 5. Guardrails this plan must not cross

- **No schema change without a migration file** — Database 2 gets its schema through
  `db/changes/*.sql` and `scripts/apply-change.mjs`, never by hand.
- **No cross-church data on Database 2** — the log rows keep `church_id` and every read
  filters by it exactly as today. Moving a table must not widen who can see it.
- **Platform Owner authority untouched** — the audit trail stays readable by Owner,
  wherever it lives.
- **Activity is evidence, never authority** — no permission, session or money decision
  may read Database 2.
- **The tenant still comes from the session.** A second connection does not change that.
- **Never deploy without the covering tests** — the three log modules' suites plus the
  full suite.

---

## 6. Risks, named plainly

| Risk | How it is handled |
|---|---|
| A forgotten write still lands on Database 1 after cutover | Phase C verifies by row count on both sides after a real scan and a real edit |
| Two connections per request in one route | Allowed only where the route genuinely needs both, and it is two queries, not a join |
| Database 2 has no backups | Turso org-level backups are checked before the flag flips; logs are the least critical data by design |
| Free-plan limits on Database 2 | 500M rows read is ample for append-only evidence; measured again after phase C |
| Debugging gets harder | `/api/health` reports both stores; a failed Database 2 write reaches Sentry with its own message |

---

## 7. What this plan deliberately does not do

- **No tenant sharding.** Splitting churches across databases would need a
  `churchId → database` router on every query, migrations run twice, and the global
  identity registry pinned to one side. Not before the measured read pressure shows
  it is necessary.
- **No read replica.** A replica cut latency, not counted rows, and Workers have no
  local disk for an embedded replica.
- **No new cache layer.** The project's `queryOptions` caching already does that job.

---

## 8. Order of work, and what "done" means at each step

| Step | Done when |
|---|---|
| A. Schema on Database 2 | Three tables + indexes exist there; Database 1 untouched |
| B. Backfill | Row counts match; a re-run inserts 0 rows |
| C. Flag flip | A real scan, audit write and privacy read land on Database 2; both stores report connected |
| D. Stop writing old copies | Database 2 holds every new row; Database 1 copies frozen but readable |
| E. Measure | Monthly rows read for both organisations recorded and compared with the pre-split baseline |
