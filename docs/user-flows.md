# CCOS User Flows

**Christian Church Operation System (CCOS)** — who signs in, what they see, and in what order.

This document is the source of truth for the seven flows below, and the guide for
any future change to them: when a screen, a route or a permission moves, update the
matching flow here in the same commit. There is no in-app copy of this list.

Every step names the real screen (`src/routes/...`) and the real table
(`src/lib/schema.ts`). Rows are never sample data: the console and the portal both
read Turso through the query modules in `src/lib` and `src/features`.

---

## Five personas

| # | Persona | Signs in at | Works in |
|---|---|---|---|
| 1 | **Platform staff** (owner, admin, moderator) | `/dev` | Developer console |
| 2 | **Church administrator** (pastor, executive admin) | `<slug>.nextlevelpanel.site/login` | Church portal |
| 3 | **Ministry head** (worship, finance, kids) | Church portal | One ministry workspace |
| 4 | **Volunteer / usher / greeter** | Church portal | Check-in desk |
| 5 | **Member / attendee** | Church portal | Own profile and pass |

A persona is decided by **who the person is**, not by what the browser says. Every
protected request resolves the church and the permissions on the server.

---

## Flow 1 — Platform staff and church provisioning

*Who: platform owner, platform admin. Where: `/dev`.*

1. Staff opens `/dev`. The screen asks for **email and password**
   (`StaffGate` in `src/routes/dev.tsx`).
2. The request goes to `/api/platform-auth/login`
   (`src/api/platform-auth.server.ts`). It checks the identity provider, then the
   `platform_users` row, then its role.
3. Success writes a revocable session row to `platform_auth_sessions` and sets a
   signed cookie. A wrong password answers
   *"Invalid email, password, or platform staff access."* Nothing is written.
4. The console opens on **Overview**. The menu holds: Overview, Churches, Admins,
   People Desk, Domains & DNS, Branding, Audit log.
5. **Provisioning**: in *Churches*, **Add church** opens the wizard. It collects
   name, slug (which becomes the free subdomain), colours, and the modules to
   switch on.
6. Saving writes one row to `churches`. The church id is permanent
   (`cch_<slug>_<nn>`) and is never reused.
7. **Invite the first admin**: open the church, then **Invite admin**. This
   writes `church_admins` and sends the invitation. The person row lands in `people`.
8. **Modules and domain** are edited on the same church card. *Domains & DNS* shows
   the free subdomain as **platform managed** and, when the church has its own
   domain, the exact DNS record to publish.
9. Every one of these writes lands in `audit_logs` and is visible under **Audit log**.

---

## Flow 2 — Multi-tenant white-labeled sign-in

*Who: every church person. Where: a church address, `/login`.*

1. The visitor opens the church address — `https://<slug>.nextlevelpanel.site/login`
   or the church's own domain.
2. The host decides the church. `/api/auth/domain` reads the host and looks the
   church up in `churches` by slug or custom domain.
3. **Church found** → the form is locked to that church: its name, logo and
   colours load (`applyChurchTheme`), and there is no way to switch to another
   church from that address.
4. **No church in the host** → the generic portal sign-in asks for the church
   address first, then shows the password.
5. **Wrong address** → *"Church not found. Check your church address."* and no
   password prompt.
6. Submitting posts to `/api/auth/login`. The server checks the throttle
   (`church_auth_throttle`, 5 tries per 15 minutes), then the `people` row, then
   the person's status and church.
7. Success writes `church_auth_sessions`, sets the HttpOnly cookie, and sends the
   person to `/`.
8. Too many tries answers *"Too many attempts. Try again in 15 minutes."*

---

## Flow 3 — Church administrator onboarding and settings

*Who: church admin. Where: `/`, `/settings`, `/users-roles`.*

1. The admin lands on the dashboard (`/`).
2. **`/settings`** — own profile: name, title, email, phone, church name, plus how
   the console behaves (table density, start page, collapsed sidebar, 24-hour
   clocks). Saved to `account_profiles` per church and person, so it survives a
   reload and another device.
3. **`/users-roles`** — roles and permissions: role defaults per module
   (`roles`, `role_permissions`), who holds which role
   (`person_role_assignments`), module appointments (`module_heads`), and per-person
   exceptions (`user_permission_overrides`).
4. Permissions are **deny by default**: a module is closed until a grant exists.
   The browser's role label never grants anything.
5. A person without access to a module sees **Access restricted**; a module the
   platform switched off shows **Module not activated**.

---

## Flow 4 — Member profile and digital pass

*Who: church admin or staff. Where: `/members`.*

1. Open **Church Membership** (`/members`).
2. **Add member** opens the tabbed profile form: personal details, contact
   details, church profile (baptism date, campus, status), and an optional
   ministry.
3. Saving creates the person in `people`. The member number comes from
   `member_number_counters`, so two admins saving at once never get the same one.
4. The row also joins `church_members`, which holds the member number and the
   permanent QR token.
5. Opening the member shows the record and the **digital pass** — printable, with
   the QR code used at the check-in desk. The pass prints the church's own name and
   colours.
6. Editing keeps the same member id and the same number, so a printed pass never
   stops working.

---

## Flow 5 — Service and attendance

*Who: admin schedules, ushers and greeters check in. Where: `/events`, `/attendance`.*

1. **`/events`** — the admin schedules a service or gathering: name, date, time,
   place, and the ministry in charge. Saved to `church_events`.
2. **`/attendance`** — the usher opens the desk on a tablet or phone and picks the
   event, or arrives with `?eventId=` already set from the event screen.
3. Two ways to mark someone present:
   - **Scan** the member's pass with the camera.
   - **Search** by name or member number and tap the person.
4. Each check-in writes one row to `event_checkins` with the time and who recorded
   it.
5. The same person cannot be checked in twice for the same event; a second scan
   says so instead of writing a duplicate.
6. The headcount on the desk updates as rows land.

---

## Flow 6 — Ministries and team rosters

*Who: ministry heads. Where: `/ministries`, `/ministries/:ministryId`.*

1. **`/ministries`** lists every ministry of the church (`ministries`), each row
   showing how many people serve in it.
2. Opening one ministry opens its workspace. The ten standing departments are
   defined once in `src/lib/ministry-directory.ts` (drama, youth, worship,
   production and tech, kids, men's, women's, ushering, dance, creatives), so every
   church shares the same screens.
3. A ministry head sees the roster (who serves, in what role) and the schedule.
4. What the head can change is decided by their grants on `ministries`, not by
   which button is on screen.

---

## Flow 7 — Finance and stewardship

*Who: finance officers, treasurers. Where: `/finance` — closed to everyone else.*

1. The finance link only appears when the church has the finance module on **and**
   the person holds read access to the section they are opening.
2. Typing `/finance` directly while lacking access answers **Access restricted**.
3. The workspace is divided into sections, each its own address (`?section=`):
   overview, tithes and offerings, donations, expenses, transactions, funds and
   accounts, budgets, reports, and the finance team.
4. Records land in `offering_batches`, `donations`, `expenses`,
   `finance_transactions`, `funds`, `finance_accounts`, and `budgets`; who may
   record or approve is held in `finance_assignments`.
5. Every write records the person who made it, so a report can always name who
   counted and who approved.

---

## What protects each flow

| Risk | What stops it |
|---|---|
| One church seeing another's rows | Every query carries the church id from the session; the server resolves it, the browser only remembers it. |
| A role label edited in the browser | Permissions are resolved on the server for every request; the label is display only. |
| A module the platform switched off | Closed for every role, including the platform owner. |
| Password guessing | `church_auth_throttle`, five tries per 15 minutes per address. |
| A console role leaking into a church | `/dev` keeps its own staff session in `platform_auth_sessions`, separate from `church_auth_sessions`. |
| A record quietly changing | `audit_logs` holds every console write with the before and after. |

---

## The database behind the flows

| Table | Holds |
|---|---|
| `churches` | The tenant root: slug, name, domain, colours, modules, status |
| `people` | Everyone under a church — admins, staff, volunteers, members |
| `church_admins` | Admins provisioned for a church and their invitation |
| `roles`, `role_permissions` | Role defaults per module |
| `person_role_assignments`, `module_heads`, `user_permission_overrides` | Who holds what, and the exceptions |
| `church_members`, `member_number_counters` | Member numbers and permanent QR tokens |
| `church_events`, `event_checkins` | Services and the check-in record |
| `ministries` | A church's departments |
| `funds`, `finance_accounts`, `offering_batches`, `donations`, `expenses`, `finance_transactions`, `budgets`, `finance_assignments` | Money in, money out, and who may touch it |
| `account_profiles` | One person's saved preferences |
| `audit_logs` | Every console write |
| `platform_users`, `platform_auth_sessions` | Platform staff and their sessions |
| `church_auth_sessions`, `church_auth_throttle` | Church sessions and the sign-in throttle |

---

## Following a flow end to end

1. Sign in to `/dev` with platform staff details.
2. Provision a test church with a slug you have not used.
3. Invite an admin for it, and switch on the modules you want to walk through.
4. Open *Domains & DNS* and copy the free subdomain.
5. Sign out, open `https://<slug>.nextlevelpanel.site/login`, and sign in as that
   admin. The portal should show that church's name and colours.
6. Walk the portal screens in order: dashboard, membership, events, attendance,
   ministries, finance, users and roles, settings.
