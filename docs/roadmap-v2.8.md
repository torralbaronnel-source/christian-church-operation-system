# CCOS Roadmap v2.8.0 — Competitive Upgrade Plan

**Christian Church Operation System (CCOS)**
Benchmarked against ChurchPortal.in (Tamil Nadu, India).
This file is the working plan for the next update. It records what is already built, what is
missing, and the order to build it in.

---

## 1. Where CCOS Already Leads

Checked against the code in this repository, not against marketing notes.

| Area | State today | Where it lives |
|---|---|---|
| Edge architecture | TanStack Start (React 19) + Cloudflare Workers + Turso libSQL + WorkOS | `src/api/`, `src/lib/turso.server.ts` |
| White-label login | Church branding, locked tenant, no platform mark in the portal | `src/routes/login.tsx`, `src/lib/church-directory.ts` |
| Sunday QR check-in | Canvas decoder (`jsqr`) so it works on iPhone, Android and kiosk tablets; rear/front camera; duplicate check-in refused | `src/features/events/AttendanceDesk.tsx` |
| Ministry workspaces | Rosters, serving roles, schedules per ministry | `src/routes/ministries_.$ministryId.tsx` |
| Granular RBAC | Deny-by-default, tenant-scoped roles, person grants, user overrides | `src/lib/access-*.ts`, `src/routes/users-roles.tsx` |
| Platform console | Separate WorkOS staff session, revocable, audited | `src/api/platform-auth.server.ts`, `src/routes/dev.tsx` |
| Legal baseline | Terms, Privacy Notice, cookie preferences | `src/routes/terms.tsx`, `src/routes/privacy.tsx`, `docs/legal-compliance.md` |

**Verdict:** on speed, white-label purity, QR check-in and rostering, CCOS is ahead of
ChurchPortal.in. The four gaps below are workflow gaps, not architecture gaps.

---

## 2. The Four Gaps, Verified in Code

### Gap A — Families are a text field, not a unit
Today a member carries `household_name`, `family_role` and `family_notes` as free text on the
person row (`src/lib/schema.ts`, membership form Family tab). Consequences:

- Two people living in one home are not linked, so nobody can see the household as one object.
- There is no household head, so Kids Church cannot pair a guardian pass with a child pass.
- Reports cannot answer "how many families attend", only "how many people".

### Gap B — Certificates page has no engine
`src/routes/certificates.tsx` shows three tabs — Baptismal, Appreciation, Custom — and each
renders an empty "No certificates yet" panel. `water_baptism_date` exists on the person row
(`src/lib/schema.ts`), but there is no record of officiant, location, or a generated document.

### Gap C — Finance stops before the counting room
Finance has funds, transactions and role assignments (`src/features/finance/`), all integer
centavos. What is missing is the Sunday cash chain: sealed-bag collection, dual count with a
denomination breakdown, two-person digital handover, then deposit reconciliation. Without it the
audit trail starts at the deposit slip rather than at the offering bucket.

### Gap D — Members cannot move between churches
A member belongs to exactly one `church_id`. A family that relocates, or a satellite campus
transfer, has no workflow: no pastoral clearance, no receiving-church acceptance, no history that
follows the person. Today the only option is manual re-entry, which loses baptism history.

---

## 3. Build Order

```text
PHASE 1 — Family Units (Foundation)
├── households table + people.household_id, household_role
├── Household card on the member profile (head, spouse, children)
├── Family filter in the Members list
└── Kids Church pairing: guardian pass shows linked children

PHASE 2 — Sunday Cash Chain (Finance)
├── Collection batch: sealed bag, service, head usher
├── Denomination counter (₱1,000 / ₱500 / ₱100 / ₱50 / coins)
└── Dual digital handover, then deposit reconciliation

PHASE 3 — Milestones and Certificates
├── Milestone records: decision, baptism, dedication, membership class, wedding
├── Officiant, location, witness fields
└── Generated branded PDF certificate from /certificates

PHASE 4 — Multi-Branch Transfer
├── Transfer request with pastoral clearance
├── Receiving church acceptance
└── Move church_id while keeping baptism and attendance history
```

Phase 1 must land first: Kids Church pairing and family reporting both depend on the
`households` table, so building anything else first means doing it twice.

---

## 4. Phase 1 Schema (Turso / Drizzle)

```sql
CREATE TABLE households (
  id TEXT PRIMARY KEY,
  church_id TEXT NOT NULL REFERENCES churches(id),
  family_name TEXT NOT NULL,
  head_person_id TEXT REFERENCES people(id),
  address TEXT,
  created_at INTEGER NOT NULL
);

ALTER TABLE people ADD COLUMN household_id TEXT REFERENCES households(id);
ALTER TABLE people ADD COLUMN household_role TEXT
  CHECK (household_role IN ('head', 'spouse', 'child', 'relative'));
```

Rules that keep this safe in a multi-tenant database:

1. Every household row carries `church_id`; every query filters on the session's church.
2. `head_person_id` must belong to the same church as the household — enforce in the server
   helper, not only in the form.
3. Deleting a household never deletes people: set `household_id` to null, keep the person row.
4. The existing free-text `household_name` stays readable until it is migrated, so no member
   record loses information during the change.

Migration file goes in `db/changes/` and is applied to Turso before the UI ships.

---

## 5. Phase 1 Screens

| Screen | Change |
|---|---|
| `/members` | New "Family unit" filter; household shown as a linked object, not plain text |
| Member profile | Family tab gains head / spouse / children pickers and a household card |
| Household view | New: family name, address, members, combined attendance summary |
| `/attendance` | Guardian pass lists linked children for Kids Church check-in and dismissal |

Access: household read is ministry/membership read; household write needs membership write. The
deny-by-default resolver decides, never the browser.

---

## 6. Definition of Done for Phase 1

- [x] A household can be created from the member profile and appears linked to every member in it.
- [x] Two members in the same household show each other on their profiles.
- [ ] The Members list filters by household and the filter survives a page reload (URL search param).
- [ ] Checking in a guardian shows the linked children with their own check-in state.
- [x] Deleting a household leaves every person record intact.
- [x] Project check passes and every existing test still passes.

**Built so far (Phase 1, step 1):** the `households` table and `church_members.household_id` /
`household_role` columns (migration `db/changes/20261124-households.sql`, applied to Turso); the
pure rules in `src/features/households/households-directory.ts`; the tenant-scoped server work in
`households.server.ts` and `households.functions.ts`; and the **Families** panel in the Member
workspace (`HouseholdsPanel.tsx`), where a family is created, members are linked by household role,
unlinked, renamed and deleted — deleting keeps every person. A linked member's profile shows their
whole family in the Family tab.

Still open: the Members list filter, and the guardian/child pairing on the check-in desk.

---

## 7. Not In This Update

Deferred on purpose, so the scope stays honest:

- SMS or WhatsApp notifications.
- Online giving checkout (PayMongo / GCash) — needs its own spec and webhook handling.
- Mobile app packaging (APK).
- Removing the Lovable primary-domain redirect — that is a dashboard setting, not code.
