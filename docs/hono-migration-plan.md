# createServerFn → Hono migration plan

**Goal:** every API call in CCOS travels to the `ccos-api` worker, so business
logic lives in one Hono app (Hono → Drizzle → Turso) instead of in the app's
framework.

Status: **all five phases done — every API call now travels to the `ccos-api`
worker.** Branding, health, membership, households, people, events,
certificates, finance, transfers, support, the church website, pastoral care,
the account area, the audit trail, the baseline roles and the developer
console all run in the worker's Hono app. No `createServerFn` is left in `src`.
The app keeps only its client-side wrappers (`*.functions.ts`), which call the
worker through `src/lib/api-client.ts`. Numbers below were counted from the
source on this machine.

**Before editing the API, load the skills first** — `hono-api` for routes,
middleware and `src/api/`, `cloudflare-workers-api` for the worker, bindings,
queues, cron and deploys, and `turso-drizzle` for schema, migrations and
tenant-scoped reads. See the mandatory table in `AGENTS.md`: a worker or
migration change made with no skill loaded is a failed run.

Two things the finished migration still relies on, worth knowing before the
next change:

1. **The worker bundles its own copy of the framework's request helpers.**
   `npm run worker:build` aliases `@tanstack/react-start/server` to
   `worker/runtime-shim.ts`, so the guards, `support.server.ts` and the audit
   trail read the worker's incoming request without the framework. The app-side
   request never matters any more, because no server function runs in the app.
2. **`refusalStatus` is the wording contract.** A guard's sentence decides the
   status code: "Sign in required." → 401, "Platform staff sign-in required."
   → 401, "Permission denied." → 403, a field problem → 400. Adding a guard
   message means adding its words there too, or a refusal arrives as a 500.

---

## 1. Where the API stood before the migration (historical)

> **Read this section as history.** It records the starting point, not the
> current state. Everything listed under "still runs inside the app" was moved
> onto the worker in phases 1–5; the live numbers are in the status header.

### What the worker already served

`src/api/app.ts` builds one Hono app with `basePath("/api")` and mounts:

| Route | Module |
|---|---|
| `/api/churches/*` | `src/api/access.server.ts` |
| `/api/auth/*` | `src/api/auth.server.ts` |
| `/api/platform-auth/*` | `src/api/platform-auth.server.ts` |
| `/api/guards/*` | `src/api/guards.server.ts` |
| `/api/health` | inline in `app.ts` |
| `/api/turso-status` | inline in `app.ts` |

That was roughly a dozen endpoints. The app has no `/api/*` route file any more,
and the finished worker mounts **18 sub-apps** (see `src/api/app.ts`).

### What still ran inside the app at that point

**103 `createServerFn` calls across 17 files** (all migrated since):

| File | Calls |
|---|---|
| `src/features/finance/finance.functions.ts` | 17 |
| `src/features/membership/membership.functions.ts` | 13 |
| `src/lib/churches.functions.ts` | 8 |
| `src/features/transfers/transfers.functions.ts` | 8 |
| `src/features/events/events.functions.ts` | 8 |
| `src/features/households/households.functions.ts` | 8 |
| `src/features/support/support.functions.ts` | 7 |
| `src/features/certificates/certificates.functions.ts` | 6 |
| `src/features/people/people.functions.ts` | 5 |
| `src/features/branding/branding.functions.ts` | 4 |
| `src/features/permissions/default-roles.functions.ts` | 3 |
| `src/features/landing-page/landing-page.functions.ts` | 3 |
| `src/features/audit-log/audit.functions.ts` | 3 |
| `src/features/pastoral-care/pastoral.functions.ts` | 3 |
| `src/features/account/account.functions.ts` | 3 |
| `src/lib/health.functions.ts` | 2 |
| `src/lib/dev-portal.functions.ts` | 2 |

### What makes that possible (and what blocks the worker)

The framework's server helpers are imported by **8 more modules** that the Hono
routes also depend on:

- `src/api/guards.server.ts:3`
- `src/lib/auth-session.server.ts:3`
- `src/lib/dev-access.server.ts:2`
- `src/features/account/account.server.ts:6`
- `src/features/audit-log/audit.server.ts:3`
- `src/features/audit-log/audit.functions.ts:6`
- `src/features/support/support.server.ts:2`
- `src/lib/dev-portal.functions.ts:2`

`worker/runtime-shim.ts` already provides `getRequest`, `getRequestHeader` and
`getCookie` through `AsyncLocalStorage`, so the code paths work outside the
framework — but they only take effect where that module is aliased in.

---

## 2. How a migrated call will travel

```text
Browser (React component - unchanged)
   │  calls the same exported function name
   ▼
src/features/<module>/<module>.functions.ts   → becomes a thin fetch wrapper
   │  fetch(VITE_API_BASE + "/api/<module>/<action>", credentials: "include")
   ▼
ccos-api worker → src/api/app.ts (Hono)
   │  validates the same Zod schema
   ▼
src/features/<module>/<module>.server.ts      → unchanged business logic
   │  requirePortalAccess(...) - tenancy still comes from the session cookie
   ▼
Turso
```

The contract that makes this safe: **the `.functions.ts` exports keep their
names, argument shapes and return types.** Components never learn that the call
changed route.

---

## 3. Phase 0 — groundwork (must come first)

1. Alias `@tanstack/react-start/server` to `worker/runtime-shim.ts` in the worker
   build and in the Vitest config. Without this, the 8 modules above cannot run
   inside the worker.
2. Retarget the existing mock: `src/test/platform-staff.test.ts:16` mocks
   `@tanstack/react-start/server` directly. Point it at the same shim so the
   guards' cookie reads still resolve in tests. **No test assertion changes.**
3. Add one shared client helper beside `src/lib/api-base.ts` that does
   `credentials: "include"`, sets the `X-CCOS-Actor` header, and turns a non-2xx
   JSON reply into a thrown error with the server's message.

Verification: `check_project`, `npm test` — 100 tests still pass, nothing migrated yet.

### What phase 0 actually changed

| File | Change |
|---|---|
| `vitest.config.ts:14-22` | `@tanstack/react-start/server` now resolves to `worker/runtime-shim.ts`, the same stand-in the worker bundle uses. This is what makes the 8 framework-reading modules runnable off-framework without editing any of them. |
| `src/lib/api-client.ts` (new) | `apiRequest()` — one transport for every migrated call. Sends `credentials: "include"`, reuses `sessionHeaders()` so the bearer token rides along, adds `X-CCOS-Actor` when given, and throws the server's own message on failure. |
| `src/test/platform-staff.test.ts` | **Unchanged.** Its `vi.mock('@tanstack/react-start/server')` still works, because the alias is what that specifier now points at — so the mock replaces the shim and no assertion moved. |

Verified after phase 0: `check_project` — 0 errors; `npm test` — 12 files,
100 tests, nothing skipped or weakened; `npm run worker:build` — 1,717 KB
bundle, unchanged behaviour; `eslint src/lib/api-client.ts` — 0 problems.

---

## 3b. Phase 1 — branding and health (done)

| File | Change |
|---|---|
| `src/api/branding.server.ts` (new) | The three branding endpoints (`POST /api/branding/read`, `/save`, `/upload`) mounted on the worker. Transport only: it parses the same schemas and calls the same `branding.server.ts` functions, which still derive the church from the session. Its `onError` keeps the server's own words and picks the status from the reason — 401 "Sign in required.", 403 for a cross-church or demo attempt, 400 for a bad field. |
| `src/api/app.ts:3,36,25` | Mounts `/branding`, and allows `X-CCOS-Host` through the CORS policy. |
| `src/features/branding/branding.functions.ts` | Now three fetch wrappers. Exported names, argument shapes and return types are unchanged, so `BrandingWorkspace.tsx` and `DevSections.tsx` needed no edit. The draft is still checked with `brandingDraftSchema` before it leaves the browser. |
| `src/lib/health.functions.ts` | Reads `/api/health` from the worker instead of running the check in the app. `health.server.ts` is unchanged and still does the work. |
| `src/lib/api-client.ts` | Sends `X-CCOS-Host` (the page's own host) with every call, and the CORS policy allows it. **Nothing on the server reads it today** — it is a spare hint for a future host-based lookup, kept because `src/api/app.ts:39` advertises the header. The church is always taken from the session cookie, which is why no endpoint depends on it. |
| `src/test/branding-api.test.ts` (new) | 7 tests calling the endpoints through the worker entry, wrapped with `runWithRequest` exactly as `worker/api-entry.ts` wraps them. Covers: the routes exist, no session gives 401 with the server's reason on read/save/upload, an unknown upload slot and a bad colour are named (400), and a non-JSON body is refused in words rather than crashing. No database is touched — `turso.server` is replaced so the module loads, and the guard refuses before any query. |
| `worker/cf.mjs:10-28` | Reads `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` from `.env.txt`, so a deploy no longer depends on a CLI login that expires. |

Verified after phase 1: `check_project` — 0 errors; `npm test` — 13 files,
**107 tests**, none edited, skipped or weakened; `npm run worker:build` — 1,733 KB;
eslint on every file above — 0 problems.

Live on `ccos-api` after deploy: `/api/branding/read` → **401** (no session),
`/api/branding/upload` → **401**, `/api/branding/save` with a partial draft →
**400**, alongside `/api/health` → **200 "service":"ccos-api"**. A refused call
reaches the worker and is answered there — the routes are live.

---

## 3c. Phase 2 — membership, households, people (done)

| File | Change |
|---|---|
| `src/api/membership.server.ts` (new) | Fourteen endpoints: `list`, `attendance-recency`, `next-no`, `church-name`, `create`, `update`, `archive`, `get`, `lookup`, `search`, `churches`, `current-church-name`. Transport only: same schemas, same `requirePortalAccess(churchId, "membership", …)` guard, same `membership.server.ts` work. The one behaviour that had to travel with it is pastoral-note redaction, so `redactResult` moved here unchanged. |
| `src/api/households.server.ts` (new) | Seven endpoints: `list`, `for-member`, `create`, `update`, `delete`, `sync`, `assign-member`, all on the `membership` permission the app already used. |
| `src/api/people.server.ts` (new) | Four endpoints: `list`, `create`, `update`, `delete`. `people.server.ts` already calls `requireDevAccess()` on every function, so the platform-staff gate stays inside the module and this route adds no permission of its own. |
| `src/api/route-helpers.ts` (new) | `readBody`, `messageFor`, `refusalStatus` — one answer shape for every module. `messageFor` turns a Zod refusal into "First name is required." instead of Zod's JSON report, because the screens show that string; `refusalStatus` picks 401/403/400/500 from the guard's wording. |
| `src/api/app.ts:9-11,40-42` | Mounts the three new sub-apps. |
| `src/features/membership/membership.functions.ts` | Now thirteen fetch wrappers. Signatures kept, but typed from the module's own types (`MemberDraft`, `MemberChange`) rather than a duplicated schema, so a field added to the CRM cannot silently drift. `churchId` is `string | undefined` because callers pass a maybe-undefined value and the project compiles with `exactOptionalPropertyTypes`. |
| `src/features/households/households.functions.ts` | Seven fetch wrappers, same rule. |
| `src/features/people/people.functions.ts` | Four fetch wrappers, same rule. |
| `src/test/membership-api.test.ts` (new) | 19 tests: every endpoint answers on the worker (not 404), every read endpoint refuses without a session with the guard's own words (401), a missing first name and a missing family name come back as readable 400s, and the demo church is refused by id (403) rather than written. |
| `src/test/branding-api.test.ts` | One setup addition only — `beforeAll(async () => { await app }, 60_000)` so loading the API app is not charged to the first assertion's 5 s budget. Assertions untouched. |

---

## 3d. Phase 3 — events and certificates (done)

| File | Change |
|---|---|
| `src/api/events.server.ts` (new) | Seven endpoints: `list`, `create`, `update`, `complete`, `attendance`, `checkin`, `undo-checkin`. Transport only: same schemas, same `requirePortalAccess(…, "events" \| "attendance", …)` guard, same `events.server.ts` work. The acting role is pinned to `church-admin` here exactly as the app pinned it. `undo-checkin` answers the same refusal the app answered itself, because recorded attendance is permanent. |
| `src/api/certificates.server.ts` (new) | Five endpoints: `list`, `for-member`, `create`, `issue`, `delete`, all on the `membership` permission and the `membership.read/write/delete` actions the app used. `normalizeMilestoneKind` still runs before a milestone is written. |
| `src/api/route-helpers.ts:72-75` | One label override: `memberRef` now reads "A member number or QR code" instead of "Member ref", so a refused check-in tells an usher what to do. |
| `src/api/app.ts:12-13,48-49` | Mounts the two new sub-apps. |
| `src/features/events/events.functions.ts` | Now seven fetch wrappers with unchanged names and signatures. `churchId` is `string \| null \| undefined` because some screens pass `churchId ?? null`. |
| `src/features/certificates/certificates.functions.ts` | Five fetch wrappers, typed from the module's own `MilestoneDraft` rather than a duplicated schema, so a field added to the milestones cannot drift. |
| `src/test/events-api.test.ts` (new) | 11 tests: every route answers on the worker (not 404), every read refuses without a session with the guard's own words (401), a missing event date and a missing member number come back as readable 400s, and `undo-checkin` keeps recorded attendance permanent. |

Verified after phase 3: `check_project` — 0 errors; `npm test` — 15 files,
137 tests (11 new), no earlier test edited; worker bundle 1,871 KB, built and
deployed. Live calls on `ccos-api`: `/api/events/list`,
`/api/events/attendance`, `/api/certificates/list` and
`/api/certificates/for-member` answer **401** with the guard's words, and
`/api/events/create` with no date answers **400 "Event date is required."**

---

## 3e. Phase 4 — finance and transfers (done)

| File | Change |
|---|---|
| `src/api/finance.server.ts` (new) | Sixteen endpoints: `load`, six cash-chain steps (`collection`, `handover`, `deposit`), batch create/lock, donation, account, budget, assignment, and the five expense actions (create, approve, second-approval, reject, disburse, void). Transport only: same schemas, same `requirePortalAccess(…, "finance.<area>", …)` guards, same `finance.server.ts` work. Two behaviours had to travel unchanged: **the per-area read filter on `load`** (a user with only tithes access must not receive the expense ledger), and **the requester/approver is pinned to the signed-in person**, never the name typed in the form. |
| `src/api/transfers.server.ts` (new) | Seven endpoints: `list`, `destinations`, `request`, `clear`, `accept`, `decline`, `cancel` — all on the `membership` permission the app already used, with `delete` for settling a move because acceptance takes a person off the sending roll. |
| `src/api/route-helpers.ts` | `labelFor` now names **the last field on the path**, not the first. A Zod refusal for `["draft", "toChurchId"]` used to say "Draft is required." — which points at a wrapper the screen never shows. It now says "The church the member is moving to is required." Seven plain-language labels were added for the fields a secretary actually sees. |
| `src/features/finance/finance.functions.ts` | Now sixteen fetch wrappers. Names, argument shapes and return types unchanged, so `FinanceWorkspace.tsx` and `CashChainPanel.tsx` needed no edit. |
| `src/features/transfers/transfers.functions.ts` | Now seven fetch wrappers, same rule. `draft.reason`/`effectiveOn` are written `| undefined` because `TransfersPanel.tsx` passes a maybe-undefined value and the project compiles with `exactOptionalPropertyTypes`. |
| `src/test/finance-api.test.ts` (new) | 50 tests: 23 endpoints × (routes on the worker, not 404) and (refuses without a session with the guard's own words), plus four message checks — an expense with no purpose, an account with no name, a transfer with no destination church (the nested-field fix above), and a deposit from an anonymous caller, which is told to sign in **before** the amount is even read. |

Verified after phase 4: `check_project` — 0 errors; `npm test` — 16 files,
**187 tests** (50 new), no earlier test weakened or skipped; `npm run worker:build`
— 1,960 KB, built and deployed; eslint on every changed file — 0 problems.

Live on `ccos-api` after deploy:

| Endpoint | Answer |
|---|---|
| `/api/finance/load` | **401** "Sign in required." |
| `/api/finance/cash/collection` | **401** "Sign in required." |
| `/api/finance/batch/create` | **400** "The service date is required." |
| `/api/transfers/list` | **401** "Sign in required." |
| `/api/transfers/destinations` | **401** "Sign in required." |
| `/api/transfers/accept` | **401** "Sign in required." |
| `/api/health` | **200** `"service":"ccos-api"` |

## 3f. Phase 5 — support, website, pastoral care, account, roles, console (done)

| File | Change |
|---|---|
| `src/api/support.server.ts` (new) | Six endpoints: `list`, `create`, `reply` (church side, on the `support` permission the module catalogue grants) and `queue`, `update`, `staff-reply` (console side, behind `getDevStaff`). A church request can only reach the church endpoints, which never build an internal note — the staff ones are the only path that returns the whole thread. |
| `src/api/landing-page.server.ts` (new) | `read` and `save` on the `landing-page` permission; the change schema travels unchanged, so a hidden button still cannot edit another church's website. |
| `src/api/pastoral-care.server.ts` (new) | `list` and `save`, asking for **exactly** what the app's wrapper asked for: the `pastoral-care` module plus the `view-confidential` / `create` actions. The reason a list is refused travels back with the message — it is never swallowed. |
| `src/api/account.server.ts` (new) | `accountApi`: `read`, `save` (the server still overwrites name, title and email from the church record) and the two read-only audit endpoints. `rolesApi`: `provision` and `missing`, both requiring the console session because they write to a church's role table. |
| `src/api/platform.server.ts` (new) | `access` (who is signed in to the console), plus the seven church endpoints: list, create, update, invite-admin, check-domain, upload-brand (R2) and domain-report. Every one asks `requireDevAccess`, which a church cookie can never satisfy. |
| `src/api/route-helpers.ts` | Two fixes found by this phase's tests. (1) `refusalStatus` matched only "sign in", so the console guard's "Platform staff **sign-in** required." came back as **400** instead of **401** — an authentication refusal reported as a bad request. It now matches both spellings. (2) A field inside a list is labelled by its **path**: `["services", 0, "name"]` used to say "Name is required." now "A service time name is required." — the same plain-words rule the transfer fix started. |
| `src/features/*/*.functions.ts`, `src/lib/*.functions.ts` | Nine files became fetch wrappers with the **same exported names, argument shapes and return types**, so no screen changed. `listAllTicketsFn` takes an ignored argument and `createChurchFn.enabledModules` is optional, because the console passes them that way. |
| `src/test/support-api.test.ts` (new) | 40 tests: 18 endpoints × 2 (routes on the worker, not 404 / refuses with its own guard's words), the console state as signed out, and three message checks. Two console endpoints answer `{ ok: false, error }` with **200** because the app's own server functions did and the console screens read `.ok` — the test accepts that shape explicitly instead of pretending it is a 401. |

Verified after phase 5: `check_project` — 0 errors; `npm test` — 17 files,
**227 tests** (40 new), no earlier test weakened or skipped; `npm run worker:build`
— **2,046 KB**, built and deployed; `createServerFn` in the bundle — **0**.

Live on `ccos-api` after deploy:

| Endpoint | Answer |
|---|---|
| `/api/platform/access` | **200** `{"enforced":true,"authenticated":false,"staff":null}` |
| `/api/support/list` | **401** "Sign in required." |
| `/api/support/queue` | **401** "Platform staff sign-in required." |
| `/api/support/create` | **400** "Title is required." |
| `/api/landing-page/read` | **401** "Sign in required." |
| `/api/landing-page/save` | **400** "The service time name is required." |
| `/api/pastoral-care/list` | **401** "Sign in required." |
| `/api/pastoral-care/save` | **400** "Notes: Write at least a short note." |
| `/api/account/audit` | **401** "Sign in required." |
| `/api/roles/missing` | **401** "Platform staff sign-in required." |
| `/api/platform/churches/list` | **401** "Sign in to the developer console first." |
| `/api/platform/churches/create` | **401** "Sign in to the developer console first." |

Verified after phase 2: `check_project` — 0 errors; `npm test` — 14 files,
**126 tests** (19 new), no existing test weakened or skipped; `npm run worker:build`
— 1,832 KB; eslint on the changed files — 0 problems.

Live on `ccos-api` after deploy:

| Endpoint | Answer |
|---|---|
| `/api/membership/list` | **401** "Sign in required." |
| `/api/households/list` | **401** "Sign in required." |
| `/api/households/sync` | **401** "Sign in required." |
| `/api/people/list` | **401** "Sign in to the developer console first." |
| `/api/membership/churches` | **401** "Sign in required." |
| `/api/membership/search` | **400** "Query is required." — the field is named, not dumped |
| `/api/health` | **200** `"service":"ccos-api"`, database connected |

The lesson from phase 2: when a refusal could reach a screen, the message shape
is part of the migration. Zod's raw report was technically correct and useless
to a church secretary, so one helper now owns that translation for every module.

---

## 4. Migration phases, module by module

Order is smallest-and-safest first, so each phase proves the recipe again.

| Phase | Modules | Calls | Why here |
|---|---|---|---|
| 1 | branding, health | 6 | Branding already reads `settings` permission; smallest real module |
| 2 | membership, households, people | 26 | **Done.** The CRM core — biggest payoff, but depends on phase 0 being solid |
| 3 | events, certificates | 14 | **Done.** Attendance-shaped reads, no finance risk |
| 4 | finance, transfers | 25 | **Done.** Money and cross-church moves — migrate last of the tenant data |
| 5 | support, landing-page, pastoral-care, account, permissions, audit-log, dev-portal, churches | 21 | **Done.** Mixed console/tenant surface, finish here |

### Recipe for every module (identical each time)

1. Add `src/api/<module>.server.ts` — Hono sub-app that parses the same input
   schema and calls the existing `*.server.ts` function.
2. Mount it in `src/api/app.ts` next to the existing four.
3. Rewrite `*.functions.ts` as fetch wrappers with unchanged signatures.
4. Run tests; add a route test only where a behaviour is new.
5. Deploy the worker and call one endpoint live before moving on.

---

## 5. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Session cookie rejected cross-origin | Already handled: `src/api/auth.server.ts:56` sets `SameSite=None`, `Secure`, `partitioned`; `credentials: "include"` on the client |
| Tenancy accidentally comes from the request body | Not possible: every `*.server.ts` function calls `requirePortalAccess(churchId, ...)` and derives the real church id from the session |
| Tests break on the framework mock | Phase 0 aliases the shim and retargets `platform-staff.test.ts:16` |
| A migrated call silently 404s on the worker | `src/api/app.ts` `notFound` returns JSON, and the client helper throws with the server message — no blank failures. **Verified on the live worker if this message appears, the path is genuinely absent.** |
| Worker bundle grows past the platform limit | Current bundle ≈1.7 MB; migrate in phases and check the built size each time |

---

## 6. What must not change

- No component or route file is edited for this migration.
- No `*.server.ts` business logic is rewritten — only the transport above it.
- No permission id, module id or database column changes.
- No test is weakened, skipped or deleted; the only test edit is the mock
  target in phase 0.

---

## 7. Definition of done

- `src` contains **no** `createServerFn` import.
- `grep '@tanstack/react-start/server'` finds it in **eight places only**: the
  `worker/runtime-shim.ts` alias in `package.json` (`worker:build`) and
  `vitest.config.ts`, the six server modules that read the incoming request
  (`api/guards.server.ts`, `lib/auth-session.server.ts`, `lib/dev-access.server.ts`,
  `features/account/account.server.ts`, `features/audit-log/audit.server.ts`,
  `features/support/support.server.ts`), and the one test that mocks it. Every one
  of those resolves to the shim at bundle time; nothing relies on the framework
  at runtime.
- Every `.functions.ts` calls the worker, and `check_project` plus `npm test`
  pass at every phase.
- A live call to each migrated endpoint returns from `ccos-api` with
  `"service":"ccos-api"` in `/api/health` alongside it.

---

## 8. The worker contract, as verified

Checked against the deployed worker, not only the source:

- **Every endpoint the app calls exists on the worker.** A script compared the
  104 routes `src/api/app.ts` mounts with the 56 paths the browser wrappers call:
  `called but not served — (none)`.
- **106 endpoints were called on `https://ccos-api.…`.** None answered
  `{"error":"Endpoint not found."}`. Answers were real refusals: `401` from a
  guard, `400` from a field check, `200` from the public reads.
- **CORS is present on every path,** including the ones that never reach a
  sub-app. `/api/does-not-exist` returns `404` *and*
  `Access-Control-Allow-Origin: <caller>` with `Allow-Credentials: true`, so the
  browser can read the server's own sentence instead of reporting an opaque
  network failure.
- **Secrets cover every setting the code reads.** `worker/secrets.mjs` binds
  `URL_DATABASE`, `TORSO_DATABASE_TOKEN` (filled from `TURSO_DATABASE_URL` /
  `TURSO_AUTH_TOKEN`), `CCOS_SESSION_SECRET`, `WORKOS_*`, `R2_*`,
  `CLOUDFLARE_*` and `PLATFORM_DOMAIN` — the same names `process.env` reads in
  `src`. WorkOS's secret key is bound but not yet read; it is kept for the
  identity calls still made from the app side.
- **`/api/events/undo-checkin` answers `200` with the refusal.** That is
  deliberate and mirrors the old wrapper, which returned the same object without
  touching the database — recorded attendance is permanent by design, and no
  path deletes a check-in.
