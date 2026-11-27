---
name: cloudflare-workers
description: Worker and API expertise for this project's Hono worker on Cloudflare Workers — routing, bindings, Turso access from the edge, secrets, queues, cron, deploys, and the errors that actually bite. Use whenever touching worker/, src/api/, or anything deployed to api.coss.life.
---

# Cloudflare Workers in this project

Built on Cloudflare's official `cloudflare/skills` (Apache-2.0, ~3.5k stars), plus
what this project learned shipping `ccos-api` to production. The reference pages
in `references/` are theirs, kept verbatim; the project notes below are ours.

**Prefer retrieval over memory.** Workers APIs, limits and config move. When a
claim matters, check the project's installed Wrangler schema and the Cloudflare
docs rather than trusting recall.

## The worker here

One Worker, two jobs. There is no separate microservice for identity, QR,
membership or anything else — the Hono app is a modular monolith.

| Piece | Where |
|---|---|
| Hono app (all endpoints and business logic) | `src/api/app.ts` + `*.server.ts` modules |
| Worker entry | `worker/api-entry.ts` |
| Bundle | `worker/build.mjs` |
| Upload | `worker/upload.mjs` |
| Secrets | `worker/secrets.mjs` |
| Queue consumer attach | `worker/queues.mjs` |
| Config | `worker/wrangler.json` |
| Ship everything | `npm run worker:deploy` |

`worker/api-entry.ts` answers `/api/*` with Hono, serves stored files on the
`files.` host, and forwards every other path to the published app so
`<church>.coss.life` works from one worker. It also exports `queue` and
`scheduled`. **Any new entry behaviour belongs in that one file** — do not add a
second worker.

### Deploy rules

- **Always `npm run worker:deploy`.** It runs build → upload → secrets → queue in
  that order, because the consumer can only attach once the script exists.
- **Never `npm run worker:build` alone for a release** — it bundles but does not
  upload. The root `worker:build` has pointed at the wrong target before.
- The queue step is deliberately non-fatal: if attaching the consumer fails, the
  API is already live and sends mail inline. Do not "fix" that by hard-failing.
- Source maps must upload **before** the script so the served bundle and the map
  are the same bytes. That is why `build.mjs` owns the upload.

## Runtime patterns that matter here

- **Bindings are per-isolate, not per-request.** `bindBucket(env.FILES)` and
  `bindQueue(env.NOTIFICATIONS)` are cheap assignments at the top of `fetch`.
  A new binding needs a matching `bind*` call and a `wrangler.json` entry.
- **Request state travels through the shim.** `worker/runtime-shim.ts` stands in
  for the framework's request helpers and holds the incoming request — session
  cookie, console cookie, acting email. Inside `/api/*` the app is wrapped in
  `runWithRequest(...)`. Never move platform objects into module-level variables.
- **Work after the response needs `ctx.waitUntil`.** After the reply, the isolate
  can be reclaimed and a bare `await` is lost. Sentry reporting already does
  this, bounded by a timeout for the same reason.
- **Regional database.** Turso calls are sequential round trips. Before assuming
  latency, check whether placement is configured; do not guess a region.
- **Do not buffer unbounded bodies.** Stream the file branch (`serveStoredFile`
  returns `object.body` directly) and the app passthrough (`upstream.body`).
  Text endpoints only — never `.text()` on a large or unbounded body.
- **`crypto.getRandomValues` / `randomUUID`, never `Math.random()`** for tokens.
  QR pass tokens are 256 random bits with only the hash stored.
- **No hardcoded secrets.** `worker/secrets.mjs` reads them and uploads encrypted.
  Nothing is printed, nothing committed.

## Anti-patterns to flag in review

| Anti-pattern | Why it bites here |
|---|---|
| A second worker / separate service per module | Breaks the modular-monolith rule in `AGENTS.md` |
| `ctx.passThroughOnException()` as error handling | Conceals a failure instead of reporting it |
| `const { waitUntil } = ctx` | Loses the receiver; call `ctx.waitUntil(...)` |
| `catch {}` that swallows an error | This project has been bitten by it: the attendance desk hid a refused sign-in behind "check the connection" |
| Trusting a `church_id` from the request body | Authorization derives the tenant from the session, always |
| A binding read without `bind*` in `fetch` | The first request that needs it fails |
| Hand-writing `Env` instead of generating types | Drifts from `wrangler.json` |

## Secrets and hosts

Live: `api.coss.life` (API + files + church portal), `files.coss.life` (stored
files), `coss.life` (app). 16 secrets are bound. `.env.txt` holds the local copy;
local scripts cannot always reach WorkOS from this machine, so a WorkOS failure
in a local probe is not automatically a worker problem.

## Checklist before saying a worker change is done

1. `npx tsc --noEmit` clean.
2. Full suite green — never weaken or skip a test to get there.
3. `npm run worker:deploy`, then read the byte count, secret count and schedules.
4. Hit a real endpoint (`/api/health` is 200 with the database connected), and a
   new route without a session must answer `401`/`403` rather than 404 — that is
   how you prove it is actually mounted.

## References

| Page | Use it for |
|---|---|
| `references/configuration.md` | Compatibility dates, bindings, generated types, secrets, logs, traces, placement |
| `references/runtime-patterns.md` | Streaming, promise lifetime, request state, Web Crypto, security |
| `references/platform-apis.md` | Handler signatures, platform classes, binding access, serialization |
