# Roadmap

## Current update — church-branded authentication
- [ ] Add headless WorkOS password login and logout using existing church-scoped people records.
- [ ] Add signed, revocable sessions, same-origin protection, throttling, and strict Church ID checks.
- [ ] Connect portal identity, tenant selection, and server-side module permissions.
- [ ] Verify real login, refresh, logout, tenant isolation, and mobile layout.

## Current update — granular access
- [x] Persist tenant-scoped roles, role permissions, user overrides, and module heads in Turso.
- [x] Add authenticated Hono permission endpoints and a shared effective-access resolver.
- [x] Connect Users & Roles and the developer People Desk to persistent permission editing.
- [x] Verify inheritance, explicit denials, tenant isolation, persistence, and mobile layout.
- [ ] Verify WorkOS-signed user sessions and integrate effective permissions into every existing module endpoint — blocked by the app's unfinished WorkOS sign-in/session bridge; permission changes currently require the authenticated developer console.

Full UI/UX plan: see docs/ui-roadmap.md

- [x] Expand membership Edit to match View tabs, support CRM fields and blank ministry, and verify changes in the profile (UI-only; changes reset on refresh).

- [x] Save UI/UX plan as markdown (docs/ui-roadmap.md)
- [x] Connect Turso database (src/lib/turso.server.ts, /api/turso-status health check) — connected, no tables yet
- [ ] Create Turso schema (members, events, attendance, registrations, users/roles) and swap sample data in src/lib for real queries
- [ ] Phase 1 — Foundation (top bar, quick search, shared table/badges, mobile menu)
- [ ] Phase 2 — Members (profile panel, add/edit form, row actions)
- [ ] Phase 3 — Registrations & approvals
- [x] Member Title/Position + Serving Title fields (form, directory, profile, QR card)
- [x] Users & Roles module UI (custom roles, read/write/delete permission matrix per module; in-memory, resets on refresh)
- [ ] Phase 6 — Users, roles & audit (user accounts table, invite flow, audit log)
- [ ] Phase 4 — Events & attendance polish
- [ ] Phase 5 — Reports
- [ ] Phase 7 — Quality pass

- [x] Finance module (docs plan in chat): funds & accounts, offering batches with the 2-counter rule, donations into restricted funds, expense request → approve → disburse → void with segregation of duties and audit trail, ledger with running balance, budgets with colour warnings, reports and finance-duty assignments (src/features/finance, real Turso tables)

- [x] Apply Church OS design system (fresh shell + modules) (docs/church-os-design-spec.md): Inter, navy palette, grouped sidebar
- [x] UI-first sidebar structure and reusable ministry hub (frontend sample/empty states only; no database or access-control logic)
