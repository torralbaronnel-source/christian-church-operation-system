# Roadmap

Full UI/UX plan: see docs/ui-roadmap.md

- [x] Save UI/UX plan as markdown (docs/ui-roadmap.md)
- [x] Connect Turso database (src/lib/turso.server.ts, /api/turso-status health check) — connected, no tables yet
- [ ] Create Turso schema (members, events, attendance, registrations, users/roles) and swap sample data in src/lib for real queries
- [ ] Phase 1 — Foundation (top bar, quick search, shared table/badges, mobile menu)
- [ ] Phase 2 — Members (profile panel, add/edit form, row actions)
- [ ] Phase 3 — Registrations & approvals
- [ ] Phase 6 — Users, roles & audit
- [ ] Phase 4 — Events & attendance polish
- [ ] Phase 5 — Reports
- [ ] Phase 7 — Quality pass

- [x] Apply Church OS design system (fresh shell + modules) (docs/church-os-design-spec.md): Inter, navy palette, grouped sidebar
- [ ] UI-first sidebar refresh: central administration links, certificate page, and reusable ministry hub with schedule, members, leadership, and resources tabs
- [x] UI-first sidebar structure and reusable ministry hub (frontend sample/empty states only; no database or access-control logic)
