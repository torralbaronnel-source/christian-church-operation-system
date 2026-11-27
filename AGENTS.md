<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## GUARDRAILS — never cross these

These seven rules outrank convenience, speed and scope. When a change cannot be made without crossing one of them, say plainly which rule blocks it and what would have to happen first; never quietly work around it.

- **Never modify database schemas without migration files.** Every column, index or table change is a `db/changes/*.sql` file applied through `scripts/apply-change.mjs`, with a matching Drizzle schema entry. No manual SQL against the live database, no schema edit that only exists in `src/lib/schema.ts`.
- **Never modify authorization without permission tests.** Roles, overrides, resource grants, tenant guards and session checks each land with tests that prove the allowed case and the refused case; a change that only proves the happy path is unfinished.
- **Never allow cross-church data access without an explicit governance rule.** Another church's records may only be reached through a stored rule — an organization policy, a grant, or verified identity link — never by passing a different `churchId`, and the rule that permitted it must be checkable afterwards.
- **Never remove or weaken Platform Owner authority.** Owner-only escapes stay owner-only; widening a guard so more people fit through it is a regression, not a fix.
- **Never deploy without running the relevant tests.** At minimum the type check plus the suites covering the touched area, and the full suite when authorization, schema or the worker is involved. A deploy carries the test result in its report.
- **Never trust frontend permission checks as the only security layer.** The Hono API re-derives the church, the person and the permission from the session on every protected request; a hidden button or a disabled field is presentation, never security.
- **Never assume an existing feature can be replaced without checking dependencies.** Before removing or reworking a screen, route, helper or table, find its callers and readers first; an unused-looking file may still be reached by a route, a test, a cron job or the deployed worker.

- Data access goes through queryOptions factories in src/lib (e.g. membersQuery); routes prime them via loader ensureQueryData so caching stays centralized.
- List state (page, search, filters) lives in URL search params validated with zod, so views are shareable and cache keys are deterministic.
- Keep ministry definitions in a shared frontend-safe catalog and render ministry workspaces through one parameterized route, so every church ministry shares the same UI without duplicate pages.
- Membership Add/Edit uses a shared tabbed profile form and the CRM record model; normalize missing ministry centrally and preserve member IDs on updates so View and QR stay consistent.
- Granular access uses tenant-scoped roles, person assignments, resource/action grants and explicit user overrides through the central Hono API; deny-by-default resolution prevents browser role labels from becoming authorization.
- Developer access uses WorkOS-verified existing platform_users identities and separate, revocable Turso platform sessions; revalidate active staff and role on every operation, with owner-only legacy privileged bypasses, so console roles never grant accidental tenant root access.
- Church authentication uses headless WorkOS verification plus signed HttpOnly cookies backed by revocable Turso sessions; revalidate active person and church on every request and never trust browser role labels.
- Existing module server-function adapters authorize through the shared session guard before domain helpers; every tenant read or write derives Church ID from the session, preventing legacy direct-call bypasses.
- Account preferences use a church/person-scoped key and identity comes from the people row; the legacy owner preference row is only for authenticated platform developers.
- Validate church session responses at the auth query boundary; route platform-only sessions to the developer console without creating tenant permissions, so incompatible identity payloads cannot crash or unlock the church shell.

## MANDATORY: load the matching skills before editing

Before reading, writing, reviewing or debugging project code, load the skills that cover the area you are about to touch. This is required, not optional: load them first and work from them, even when it costs more tokens than starting from none, and even when the change looks small. Starting an edit with no skill loaded is a failed run.

Load with the skill tool by name, and read the reference pages a skill points to when they answer your question. Then keep its rules while you work: they decide the shape of the change, not just its wording.

| Area you are about to change | Skills to load first |
| --- | --- |
| Any UI, UX, layout, visual or design work; screens, forms, cards, empty states | `ui-ux-design-intelligence` (the UI/UX pro max catalogue) |
| Animation, motion, transitions, press and hover feel, timing, reduced motion | `design-engineering-motion` (app skill store) and `animate` |
| Turso/libSQL, Drizzle schema, migrations, tenant-scoped queries, pagination reads | `turso-drizzle` |
| Hono routes, middleware order, `src/api/`, request handlers, CORS, the worker entry | `hono-api` |
| Cloudflare Workers specifics: bindings, secrets, queues, cron, deploys, wrangler config | `cloudflare-workers-api` |
| Permissions, roles, admins, authentication, sessions, platform management, organizations, any administrative console work | `workos-auth-permissions` and `saas-multi-tenant` |
| QR, barcode or scanner hardware: camera, USB guns, Bluetooth readers | `qr-scanner-devices` |
| Money, payments, checkout, peso pricing, funds, budgets, BIR, reconciliation, Xero or QuickBooks | `finance-accounting` |
| Security review, guards, middleware, uploads, CORS, CSRF, injection, rate limits, tenant-boundary checks | `application-security`, plus `hono-api` when the change lands in `src/api/` |
| Reports, dashboards, analytics, trends, Excel or Power BI exports | `analytics-reporting` |
| Tests, verification, or deciding whether work is finished | `verification-before-completion` |

Rules for this:
- Two or more areas in one request means loading every matching skill, not the first one that fits.
- A skill named by the user, or a message starting with `/skill-name`, is always loaded before any other step.
- Skills live outside this repo now: the overall library is `C:\Users\Andy Abejar\Documents\HORMACHUELOS\skills` (one folder per skill, each with a `SKILL.md`). A skill found there still counts: read its `SKILL.md` from disk and follow it. This project carries no `skills/` and no `skills-lock.json` on purpose.
- If no skill covers the area, say so in the reply and proceed on the project's own patterns; never invent a skill that does not exist.
- Tokens spent loading skills are never the reason to skip them; this rule outranks any other convenience in this file.
