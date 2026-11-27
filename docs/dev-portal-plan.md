# `/dev` Developer & Super Admin Portal — plan decisions

Saved from the product owner's plan. This is the platform-level control panel:
it sits **above** church tenants, so it is not scoped to one church.

**Load the skills before editing anything here:** `workos-auth-permissions` for
identities, sessions, admins and role grants, `saas-multi-tenant` for tenant
isolation and platform-versus-church scope, `hono-api` and
`cloudflare-workers-api` for the console routes, and
`ui-ux-design-intelligence` plus `design-engineering-motion` for the screens.
The mandatory table lives in `AGENTS.md`; console changes made with no skill
loaded are a failed run.

## 1. Concept

Master Control Panel (platform level). Use it to:

- set up new churches,
- provision each church's first Church Admin,
- configure a church's domain, branding and module access.

## 2. Route structure

```text
/dev
├── 1. Tenant Overview      — every church/org, totals, cards or table, "Create New Church"
├── 2. Provision New Church — 3-step wizard
│      Step 1: Church Identity  (name, slug, legal name, country/region)
│      Step 2: First Admin Setup (admin name, email, title)
│      Step 3: Module Provisioning (toggle the modules in their subscription)
├── 3. Domain & DNS Manager — subdomain, custom domain, DNS record generator
└── 4. White-Label Theme    — logo/favicon, portal title, primary + accent colour, live preview
```

## 3. Provisioning rules (decision)

Creating a church automatically also creates:

- a new `church_id` of the form `cch_<slug>_<nn>`,
- the default custom roles: **Senior Pastor, Church Admin, Ministry Leader, Member**,
- the first user account holding full tenant-owner privileges for that church,
- an invitation link / WorkOS organization setup.

## 4. Domain & favicon routing (decision)

- Subdomain maps from the slug: `<slug>.nextlevelpanel.site` (the current platform domain; see `src/lib/platform-domain.ts`).
- Custom domain field holds the church's own domain (`portal.mychurch.org`).
- Logo and favicon are stored in church settings, used for the browser tab and mobile web app icon.
- **Host detection logic:** on load, read `window.location.hostname` and resolve the matching church branding and favicon dynamically.

## 5. Theme & white-labeling (decision)

- Primary brand colour, default `#172B4D`.
- Accent colour, default `#315EAB`.
- Inside the portal the CCOS branding is removed: only the church's own name and logo show.

## 6. Data model (Drizzle / Turso)

Table `churches`:

| Column | Type | Notes |
|---|---|---|
| `id` | text, PK | `cch_...` |
| `name` | text, not null | |
| `slug` | text, not null, unique | e.g. `grace` |
| `custom_domain` | text, unique | e.g. `portal.gracechurch.ph` |
| `favicon_url` | text | |
| `logo_url` | text | |
| `primary_color` | text, default `#172B4D` | |
| `accent_color` | text, default `#315EAB` | |
| `enabled_modules` | text, not null | JSON: `["members","finance","ministries",...]` |
| `status` | text, default `active`, not null | |
| `created_at` | integer, timestamp, not null | |

## 7. Open questions left by the plan (gaps — not invented here)

The plan ends by asking which comes first. Neither was answered, so this build
does the minimum that works:

1. **UI layout order** — implemented as tabs (Churches, Domain & DNS, Theme Studio).
   "Audit Logs" was mentioned as a fourth tab but no fields were specified, so it
   is **not** built.
2. **`/dev` protection** — a password/PIN gate was proposed but no mechanism,
   secret or WorkOS rule was chosen. Implemented as a shared-key gate read from
   `DEV_PORTAL_KEY`; when that variable is unset the portal stays open in dev.
3. **Deletion / suspension of a church** — not specified, so not built. `status`
   is stored and shown only.
4. **DNS record values** — no CNAME target, verification token or provider was
   given. The DNS panel shows instructions with a placeholder target derived from
   the environment host, clearly marked as not yet connected.
5. **Uploads** — no storage provider wiring (R2) was specified, so logo and
   favicon accept a URL only.
6. **Module list** — module ids are taken from the existing
   `src/lib/roles-directory.ts` catalog, since the plan only gave examples.

## 8. Build notes

- UI follows the existing app style: `PageHeader`, cards, shadcn primitives, small text sizes.
- Data is in-memory sample data in `src/lib/church-directory.ts`, same pattern as the
  other `*-directory.ts` modules, so a real query can replace it later.
- The `churches` table lives in `src/lib/schema.ts` next to the other tables.
