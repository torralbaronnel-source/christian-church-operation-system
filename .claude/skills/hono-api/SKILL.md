---
name: hono-api
description: Hono API work for this project — route layout, the one worker that serves API and church pages, middleware order, validation, CORS, and the deploy path.
metadata:
  sources: honojs/skills (MIT, official Hono)
---

# Hono in COSS.life

Use this for anything under `src/api/`, `worker/`, a new endpoint, an auth guard,
CORS, or an API deploy.

Official pages sit beside this file: `references/hono.md`, `references/hono-jsx.md`,
`references/hono-void.md`.

## The worker shape (read this before touching routing)

`worker/api-entry.ts` answers **two jobs on one host**:

| Path | Handler |
|---|---|
| `/api` and `/api/*` | the Hono app from `src/api/app.ts`, wrapped in `runWithRequest` |
| `files.*` host | one stored object from R2, straight through |
| anything else | the published app, fetched with `x-forwarded-host` set to the church's address |

This is what makes `<church>.coss.life` work without a host per church. A model
change to that fetch path breaks every church portal — treat it carefully.

## Route layout

- One modular monolith. Every route group is its own `src/api/<module>.server.ts`
  exporting a Hono sub-app, mounted in `src/api/app.ts`.
- Church-scoped resources live under
  `/api/churches/:churchId/<module>/...`. A 404 on `/api/access/...` usually means
  you guessed the path — read `src/api/app.ts` for the real mount.
- Static and public routes sit beside authenticated ones; keep the public surface
  minimal and explicitly named.

## Middleware order — do not reorder

1. CORS for the browser origins.
2. CSRF guard — a POST without a valid session answers **403 `Request blocked.`**
   This is working behaviour, not a bug.
3. WorkOS verification (headless) plus the signed HttpOnly cookie and the
   revocable Turso session.
4. Tenant resolution **from the session**, never from the request body.
5. Zod validation at the boundary.
6. The domain call in `*.server.ts`.

`church_id` supplied by the browser is a *request*, not proof. Every protected
handler derives the church from the session and re-validates the person and church
on each request.

## Response conventions

- Refusals carry a plain sentence, not just a code: `401 "Sign in required."`,
  `403 "Cross-church access denied."`, `403 "The demo church is stored on this
  device only."`.
- **Never swallow an error into a generic message.** A catch that replaced the
  real reason with "check the connection" hid a refused sign-in for a whole
  session once. Surface the server's own sentence.
- If a background effect must finish after the reply is sent (error reporting),
  await it bounded by a timeout — a Worker is killed the moment the response
  returns, so fire-and-forget silently loses the event.

## Bindings

- `FILES` (R2) and `NOTIFICATIONS` (queue) are bound per isolate with
  `bindBucket` / `bindQueue` at the top of `fetch`. Absent bindings must be
  handled, not assumed present — the notification service sends inline when the
  queue is missing.
- Secrets never go in code. They are Worker secrets, set at deploy time.

## Deploy

- **`npm run worker:deploy`** — never the root `npm run worker:build`, which
  builds the wrong entry.
- Deploy uploads source maps before the script. Queue attachment warnings
  ("consumer already exists") are expected noise; confirm the final lines report
  the deployed size, secret count and schedules.
- After deploying, check live with a temp `.mjs` fetch script: `/api/health`
  (200 with database connected), one public feed, and a guarded route answering
  401 without a session. A worker that deploys is not a worker that works.
