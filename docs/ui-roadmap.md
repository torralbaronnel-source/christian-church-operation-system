# Church CRM — UI/UX-first build plan

Goal: finish every screen with realistic sample data (clearly labeled) so the database can later plug in without redesign. Look stays: Manrope, light neutral, white sidebar, emerald accent.

Current state: Overview, Members list, Events, Attendance are built. Registrations, Reports, Users & Audit are placeholders. No member detail, forms, or shared loading/empty/error states.

## Before editing anything in this plan (mandatory)

Load the matching skills first, before reading or changing code here — see the
mandatory table in `AGENTS.md`. For this document that means:

- `ui-ux-design-intelligence` for every layout, screen, form, table and empty state.
- `design-engineering-motion` and `animate` for anything that moves, presses or fades.

Starting a UI change with no skill loaded is a failed run, even when the change
looks small, and token cost is never the reason to skip it.

## Phase 1 — Foundation (shared building blocks)
- Top bar: church/branch picker, quick search button (Ctrl+K), notifications bell, user avatar menu.
- Quick search dialog: jump to members, events, pages.
- Shared pieces: status badge, data table (sort, paginate, empty/loading/error), filter bar with visible "clear filters", stat card, confirm dialog, toast messages.
- Mobile: slide-out menu replaces the scrolling tab bar; wide tables become row cards on phones.
- "Sample data" label in the top bar until the database is connected.

## Phase 2 — Members
- Member profile panel (opens from a row, link is shareable): contact, church/district/region, team, status history, attendance history, notes.
- Add / Edit member form: grouped fields, required marks, inline validation, keeps input on error.
- Row actions: view, edit, change status (with confirm), transfer church.
- Column sorting and church/team filters on the directory.

## Phase 3 — Registrations & approvals
- Queue table: pending / approved / rejected tabs, counts on tabs.
- Review panel with side-by-side "possible duplicate" comparison and merge / approve / reject with a reason.
- Bulk approve for selected rows.

## Phase 4 — Events & attendance polish
- Event detail page: info, capacity, registered list, attendance summary.
- Create / edit event form.
- Month calendar view toggle on Events.
- Attendance: undo check-in, walk-in (add guest), filter checked-in vs not, keyboard-friendly search.

## Phase 5 — Reports
- Filters: date range, church, district, region.
- Charts: membership growth (line), attendance by event (bar), status breakdown (bar), with a text summary under each.
- Export buttons (CSV now from sample data; PDF later).

## Phase 6 — Users, roles & audit
- Users table: role (Admin, Regional, District, Church Leader), assigned scope, last active.
- Invite / edit user form with scope picker.
- Roles page: permission matrix (read-only preview).
- Audit log: who did what, when, filterable by user/action/date.

## Phase 7 — Quality pass
- Check every page at phone, tablet, laptop widths.
- Keyboard focus, labels, contrast, reduced motion.
- Unique page titles/descriptions; remove remaining placeholders.

## Technical details
- New sample data modules in src/lib (registrations, users, audit, reports) exposed via queryOptions factories, primed in route loaders — same pattern as members, so swapping in the database later only changes the fetch functions.
- Filters, tabs, sort, page, and open panels (e.g. `?member=M-1002`) stored in zod-validated URL params.
- New routes: `/members/new`, `/members/$id/edit`, `/events/$id`, `/events/new`, `/admin/roles`, `/admin/audit`.
- Reuse existing shadcn primitives (dialog, sheet, tabs, command, table); add a lightweight chart library (recharts) only on the Reports page, lazy-loaded.
- Form edits update the in-memory sample data via mutations and invalidate queries, so the UI behaves realistically until the backend exists (data resets on refresh — stated in the UI).
- Add small tests for rules: pagination size, filter logic, form validation (required fields, email format).

## Order
Phases 1 → 2 → 3 → 6 → 4 → 5 → 7. Each phase is shippable on its own.

---

# Appendix A — What's built vs missing (snapshot)

| Module | Built | Missing |
|---|---|---|
| Overview | 4 stat cards | Quick actions, charts, recent activity feed |
| Members | Paginated list, search, status filter (URL params, prefetch) | Profile panel, add/edit form, bulk actions, sorting, church/team filters |
| Events | Card grid, type filter, capacity bars | Calendar view, create form, detail page |
| Attendance | Event picker, search, check-in toggle, live stats | Kiosk mode, headcount, undo, walk-ins, absentee follow-up |
| Registrations | Placeholder | Approve/reject queue, duplicate comparison/merge, import, history |
| Reports | Placeholder | Charts, filters, export |
| Users & Audit | Placeholder | Leaders/roles, org tree (region > district > church), activity log |
| Global | Sidebar, mobile tab bar | Account menu, notifications, church picker, Ctrl+K search, loading/empty/error states, phone layouts |

# Appendix B — Earlier 6-phase UI/UX roadmap (superseded by the 7 phases above)
1. App shell & global nav — church switcher, Ctrl+K, notifications, mobile drawer.
2. Member profiles & pastoral lifecycle — slide-over panel with 4 tabs (Profile, Attendance, Notes, History), multi-step add/edit form.
3. Registration queue & duplicate resolution.
4. Advanced attendance — kiosk mode, headcount, absentee follow-up.
5. Reports & analytics.
6. Admin — roles, hierarchy, audit.

# Appendix C — Design rules
- Manrope font, light neutral background, white sidebar, emerald primary, rounded cards (0.75rem), soft shadows. No serif display fonts.
- Colors only via theme tokens in src/styles.css.
- Follow the saved ui-ux-pro-max skill for dashboard/CRM patterns.

# Appendix D — Constraints
- Lovable Cloud is currently disabled: all data is in-memory sample data and resets on refresh. Database, sign-in, and saving need Cloud enabled (Settings → Agent permissions → Lovable Cloud).
- How to resume: say "continue Phase N from the roadmap".
