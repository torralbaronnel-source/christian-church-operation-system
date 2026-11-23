# CCOS Roadmap v2.8.0 — Competitive Upgrade Plan

**Christian Church Operation System (CCOS)**
Benchmarked against ChurchPortal.in (Tamil Nadu, India).
This file is the working plan for this update. It records what is already built, what is
missing, and the evidence in the code for each claim. Keep it true: when a screen or a table
moves, update the line that names it in the same change.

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
ChurchPortal.in. The four gaps below were workflow gaps, not architecture gaps, and this
update closes three of them.

---

## 2. Build Order and Current State

```text
PHASE 1 — Family Units (Foundation) .......... BUILT, families now build themselves
PHASE 2 — Sunday Cash Chain (Finance) ........ BUILT
PHASE 3 — Milestones and Certificates ........ BUILT
PHASE 4 — Multi-Branch Transfer .............. BUILT
```

Migration file for every table this update added: `db/changes/20261125-v28-phases-2-4.sql`
(plus `db/changes/20261124-households.sql` for Phase 1). Both have been applied to Turso.

---

## 3. Phase 1 — Family Units

**What a church can do now**

- Families are created automatically. Typing a household name on a member's Family tab is
  enough — the family is created on that save, and the next member naming the same family
  joins it instead of starting a second one (`fileMemberIntoHousehold`,
  `membership.server.ts`).
- Changing the family name on a profile moves the person with it; clearing the name unlinks
  them and keeps their record.
- One press of **Group automatically** in the Families panel files everyone who already typed
  a family name, so a church whose roll was filled in before this update is grouped in one
  step. Running it twice changes nothing.
- The demo church groups the same way, worked out from the members stored on that device —
  no server call, no database write.
- Deleting a family keeps every person: the members are unlinked, never removed
  (`households.server.ts`, `deleteHousehold`).
- A linked member's profile shows their whole family on the Family tab, head first.
- The Members list has a family filter — pick a family, or *Not in a family yet* — and the choice
  lives in the URL (`/members?household=hhd_gnccc_001`), so a shared link and the back button
  both bring the same list back.
- The check-in desk pairs a guardian's pass with their family: scanning a parent offers the
  children of the same family as extra check-ins, each with its own record, and only the ones
  not already present are offered.

**Where it lives**

| Piece | File |
|---|---|
| Table and columns | `src/lib/schema.ts` (`households`, `church_members.household_id`) |
| Pure rules | `src/features/households/households-directory.ts` |
| Tenant-scoped database work | `src/features/households/households.server.ts` |
| Client-callable functions | `src/features/households/households.functions.ts` |
| The Families panel | `src/features/households/HouseholdsPanel.tsx` |
| Family filter on the member list | `matchesHouseholdSelection` in `households-directory.ts`, wired in `MembershipWorkspace.tsx` |
| The rule that builds a family from typed names | `planHouseholds` in `households-directory.ts` |
| Auto-create on save, and the one-click sweep | `fileMemberIntoHousehold` and `syncHouseholdsFromMembers` in `households.server.ts` |
| Demo families (on-device only) | `demoHouseholds` in `demo-membership.ts` |
| Guardian → children at check-in | `dependentsByPermanentNo` in `households-directory.ts`, used by `AttendanceDesk.tsx` |

**Still open in this phase**

- Nothing.

---

## 4. Phase 2 — Sunday Cash Chain

The four steps are recorded against one offering batch, and each step names a person:

```text
collected  head usher seals the bag and writes the bag number on it
counted    two named counters open it together and count the denominations
handed     both counters sign the total over to the treasury officer
deposit    the treasurer banks it and records the slip reference
```

**What makes it auditable**

- The chain position is worked out from the record itself, never from a stored flag, so a row
  cannot claim a step it did not go through (`cashChainStep`).
- A handover needs two *different* named people and a counted total
  (`handoverRuleError`).
- A deposit cannot be recorded before the handover, cannot exceed what was counted, and needs a
  reference (`depositRuleError`).
- Only the amount that reached the bank is posted to the ledger, so a short deposit leaves the
  difference visible instead of overstating the books.
- Every step writes an audit row.

**Where it lives**

| Piece | File |
|---|---|
| Columns on `offering_batches` | `src/lib/schema.ts` (`bag_no`, `head_usher`, `handover_at`, `deposit_ref`, `deposit_at`, `deposit_minor`) |
| Chain rules | `src/features/finance/finance-directory.ts` (`cashChainStep`, `handoverRuleError`, `depositRuleError`) |
| Database work | `src/features/finance/finance.server.ts` (`recordCollection`, `recordHandover`, `recordDeposit`) |
| Guarded endpoints | `src/features/finance/finance.functions.ts` |
| The panel | `src/features/finance/CashChainPanel.tsx`, shown inside a batch's Details |

Each step has its own permission: collection needs `finance.tithes` write, handover and deposit
need `finance.tithes` approve.

---

## 5. Phase 3 — Milestones and Certificates

**Milestones recorded per member:** decision for Christ, water baptism, child dedication,
membership class, wedding — each with the date, officiant, place, witness and notes.

**Rules that keep the journey true**

- A baptism cannot be dated before the person's decision; a wedding cannot happen without a
  recorded baptism, and cannot be dated before it (`journeyRuleError`).
- The same milestone cannot be recorded twice for one person on one day
  (`duplicateRuleError`).
- A milestone cannot be dated in the future (`validateMilestoneDraft`).

**Certificates**

- A certificate number is issued once, is permanent, and says which kind it is —
  `BAP-2026-0007`, `WED-2026-0002` (`formatCertificateNo`).
- The number is unique inside its church, so one person can hold a baptism and a wedding
  certificate without either overwriting the other.
- A milestone that has issued a certificate can no longer be deleted.

**Where it lives**

| Piece | File |
|---|---|
| Table | `src/lib/schema.ts` (`member_milestones`) |
| Pure rules | `src/features/certificates/certificates-directory.ts` |
| Database work | `src/features/certificates/certificates.server.ts` |
| Guarded endpoints | `src/features/certificates/certificates.functions.ts` |
| Journey panel on the member profile | `src/features/certificates/MemberMilestones.tsx` |
| The certificate register | `src/features/certificates/CertificatesPanel.tsx`, `src/routes/certificates.tsx` |

The register groups issued certificates by kind and lists the records still waiting for one.
Printing uses the browser's own print instead of a generated PDF, which keeps this update free
of a PDF dependency.

---

## 6. Phase 4 — Member Transfers Between Churches

A member moving from one church to another goes through three recorded steps:

```text
requested  the sending church asks for the member to move, with a reason and a date
cleared    the sending pastor confirms the member is in good standing
accepted   the receiving church takes them in  (or: declined, with a reason)
```

**Rules**

- Only the sending church may clear or cancel; only the receiving church may accept or decline
  (`canClear`, `canDecide`, `canCancel`), and the server checks the same rules again.
- Acceptance cannot happen before clearance (`acceptanceRuleError`).
- One member can have only one transfer in progress at a time.
- On acceptance the member is **copied** into the receiving church with a number from that
  church's own counter, their milestones follow, and the sending row is marked inactive — so
  neither church loses the history it is responsible for.
- A third church never sees another pair's request: every query matches the sending or the
  receiving column, never neither.

**Where it lives**

| Piece | File |
|---|---|
| Table | `src/lib/schema.ts` (`member_transfers`) |
| Pure rules | `src/features/transfers/transfers-directory.ts` |
| Database work | `src/features/transfers/transfers.server.ts` |
| Guarded endpoints | `src/features/transfers/transfers.functions.ts` |
| The transfer desk | `src/features/transfers/TransfersPanel.tsx`, the **Transfers** button in the Member workspace |

Permissions: starting and clearing a transfer needs `membership` write; accepting or declining
needs `membership` delete, because it takes a person off the sending roll.

---

## 7. How to Walk Through It

1. **Families** — Members → *Families* → *New family*. Name it, then link people from each
   member's Family tab. Back on the list, the *Filter by family* box narrows the roll to one
   household, or to the people not in one yet (`/members?household=none`).
2. **Guardian check-in** — Attendance → open a service → search or scan a parent. If that person
   belongs to a family, the confirmation lists their children, each already ticked; press
   *Yes, mark present* and the children are marked with their own records.
3. **Cash chain** — Finance → Tithes → open a batch → *Sunday cash chain*. Enter the bag number
   and head usher, then the two counters' names, then the deposit reference. The batch locks and
   posts only when the deposit is recorded.
4. **Milestones** — Members → open a member → *Spiritual journey* → *Record a milestone*. Add a
   decision first, then a baptism, then press *Issue certificate*.
5. **Certificates** — Certificates page → pick the kind → the issued number is listed with the
   member and the date.
6. **Transfers** — Members → *Transfers* → *Start a transfer*. The sending side presses *Clear*;
   the receiving church then sees *Accept* and *Decline*.

---

## 8. Definition of Done for This Update

- [x] Phase 1: a household can be created, members linked and unlinked, and deleting it keeps
      every person.
- [x] Phase 1: two members in one household show each other on their profiles.
- [x] Phase 1: the Members list filters by household, remembered in the URL.
- [x] Phase 1: checking in a guardian shows the linked children with their own check-in state.
- [x] Phase 2: the four chain steps are recorded in order, and a step cannot be skipped.
- [x] Phase 2: a deposit posts only what reached the bank, and the batch locks at that moment.
- [x] Phase 3: a milestone records officiant, place and witness, and follows the journey rules.
- [x] Phase 3: a certificate number is issued once, is permanent, and is listed on its page.
- [x] Phase 4: request, clearance and acceptance all recorded; only the right church can act.
- [x] Phase 4: accepting copies the member and their milestones into the receiving church.
- [x] Every new table has a migration in `db/changes/` and has been applied to Turso.
- [x] The project check passes and every existing test still passes.

---

## 9. Not In This Update

Deferred on purpose, so the scope stays honest:

- SMS or WhatsApp notifications.
- Online giving checkout (PayMongo / GCash) — needs its own spec and webhook handling.
- A generated PDF certificate file — the register prints through the browser.
- Mobile app packaging (APK).
- Removing the Lovable primary-domain redirect — that is a dashboard setting, not code.
