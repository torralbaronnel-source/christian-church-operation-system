# Church CRM — UI/UX-first build plan

Goal: finish every screen with realistic sample data (clearly labeled) so the database can later plug in without redesign. Look stays: Manrope, light neutral, white sidebar, emerald accent.

Current state: Overview, Members list, Events, Attendance are built. Registrations, Reports, Users & Audit are placeholders. No member detail, forms, or shared loading/empty/error states.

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
