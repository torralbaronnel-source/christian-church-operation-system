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
| Animation, motion, transitions, press and hover feel, timing, reduced motion | `design-engineering-motion` and `animate` |
| Turso/libSQL, Drizzle schema, migrations, tenant-scoped queries, pagination reads | `turso-drizzle` |
| Hono routes, middleware order, `src/api/`, request handlers, CORS, the worker entry | `hono-api` |
| Cloudflare Workers specifics: bindings, secrets, queues, cron, deploys, wrangler config | `cloudflare-workers-api` |
| Permissions, roles, admins, authentication, sessions, platform management, organizations, any administrative console work | `workos-auth-permissions` and `saas-multi-tenant` |
| QR, barcode or scanner hardware: camera, USB guns, Bluetooth readers | `qr-scanner-devices` |
| Money, payments, checkout, peso pricing | `ph-payments` |
| Reports, dashboards, analytics, trends, Excel or Power BI exports | `analytics-reporting` |
| Finance, funds, budgets, offerings, expenses, BIR, reconciliation, Xero or QuickBooks | `finance-accounting` |
| Tests, verification, or deciding whether work is finished | `verify-before-done` |

Rules for this:
- Two or more areas in one request means loading every matching skill, not the first one that fits.
- A skill named by the user, or a message starting with `/skill-name`, is always loaded before any other step.
- Loaded locally under `.claude/skills/` (for example `ui-ux-pro-max`, `emil-design-eng`, `animate`, `cloudflare-workers`, `finance-accounting`) still counts: read its `SKILL.md` from disk and follow it.
- If no skill covers the area, say so in the reply and proceed on the project's own patterns; never invent a skill that does not exist.
- Tokens spent loading skills are never the reason to skip them; this rule outranks any other convenience in this file.
