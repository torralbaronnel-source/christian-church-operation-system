# CCOS — Church Membership Module Spec (decisions of record)

**Load the skills before editing anything here:** `turso-drizzle` for schema,
migrations and tenant-scoped reads, `workos-auth-permissions` for member, role
and portal-access rules, and `ui-ux-design-intelligence` plus
`design-engineering-motion` for the member list, forms and cards. The mandatory
table lives in `AGENTS.md`; a membership change made with no skill loaded is a
failed run.

Source: the membership specification pasted by the product owner. This file keeps
the decisions the code must follow, so a later chat does not have to re-derive
them. Where the pasted spec contradicts the way this repo is already organised,
the repo wins and the difference is noted under **Adaptations**.

## 1. Principles

1. **CRM for souls, not logins.** Membership records every person under the
   church's care — infants, youth, members, elderly, visitors — whether or not
   they have a CCOS login. It is a directory, not a user-account list.
2. **Permanent identity.** Each member has one permanent number
   (`CCOS-2026-00001`) that is never reused, not after an archive, not after they
   leave the church. The number is also the QR payload.
3. **Enterprise SaaS look.** Reference: Linear, Stripe customer detail,
   Planning Center People. High information density, 1px borders, compact type.
   No large gradients, no heavy stacked cards.
4. **Mobile-first for leaders.** Most pastors and deacons view records on a
   phone. Below 768px the detail becomes a bottom sheet with a sticky action bar
   (Call, SMS, Show QR, Edit).
5. **Clean blank.** A member without a ministry is a true `null`, shown as `—`,
   never the text `null` or `Unassigned`.

## 2. Design tokens

| Token | Value | Use |
|---|---|---|
| Primary navy | `#172B4D` | headers, primary buttons |
| Royal blue | `#315EAB` | active states, links, QR actions |
| Soft blue | `#EAF1FB` | light active background, avatar fallback |
| Canvas | `#F7F8FA` | page background |
| Card surface | `#FFFFFF` | white card, 1px `#E5E7EB` border, 6–8px radius |
| Primary text | `#202938` | names and values, 13–14px |
| Muted text | `#737D8C` | metadata, labels, timestamps, 11–12px |
| Font | Inter, -apple-system, sans-serif | clean enterprise sans |

The repo already expresses these as CSS tokens (`--primary`, `--accent`,
`--muted-foreground`) in `src/styles.css`, so the module uses those names and
never hard-codes hex values.

## 3. Data model

One row per member. Full field list as specified:

- Identity: `id` (`mem_…`), `churchId`, `permanentMemberNo` (unique), `title`,
  `firstName`, `lastName`, `email`, `phone`.
- Demographics: `homeAddress`, `birthday`, `civilStatus`, `emergencyContact`,
  `emergencyPhone`.
- Household: `householdName`, `familyRole`, `familyNotes`.
- Spiritual journey: `status` (`active | new_convert | visitor | inactive |
  under_care`), `firstVisitDate`, `salvationDate`, `waterBaptismDate`,
  `membershipClassDate`.
- Serving: `ministryId` (nullable), `servingTitle`.
- Pastoral: `pastoralNotes` (confidential).
- `createdAt`, `updatedAt`.

Indexes: `members_church_idx` on church, `members_no_idx` on the permanent number.
Dates are stored as `YYYY-MM-DD` text, matching the rest of the app.

## 4. Screens

### `/members` — directory
- Four metric tiles above the list: total souls in care, active worshippers (with
  %), new converts and first-timers, water-baptized (%).
- Lifecycle tabs: All, Active, New Converts, Water Baptized, Under Pastoral Care.
- Toolbar: omni-search (name, permanent number, phone, ministry), ministry filter,
  density toggle (table / cards), `+ Add Member`.
- Table columns (13px): member number badge with click-to-copy; name with title
  and 32px initials avatar; contact; spiritual milestone badges; ministry and
  serving title with a dot, or `—`; status badge; hover actions
  (view, QR pass, edit, archive).

### Member detail — two columns on desktop
- Header: avatar, full name, number badge, status, `Edit`, `Download pass`.
- Left: QR pass, then demographics and contact.
- Right: tabs for Spiritual journey (milestone timeline), Family, Pastoral.
- Below 768px the same content renders in a bottom sheet with the thumb-zone
  action bar and a full-screen white QR card.

### Printable badge
- CR80 PVC card (1013 x 638 px at 300 DPI).
- Header with church name and logo, high-contrast QR in the centre, then the
  full name and permanent number. The ministry line is **omitted** when the
  member has none.
- Export: `Download PNG` and `Print ID card`.

## 5. Roles

| Role | Directory | Pastoral notes | Edit CRM | Delete / archive |
|---|:---:|:---:|:---:|:---:|
| Platform Super Admin | yes | yes | yes | yes |
| Senior Pastor | yes | yes | yes | yes |
| Church Administrator | yes | no | yes | yes |
| Ministry Leader | yes (scoped) | no | no | no |
| Deacon / Pastoral Care | yes | yes | notes only | no |
| General Staff | yes (basic) | no | no | no |

Rules are enforced on the server by one function in the membership module,
not only by hiding buttons — the same pattern the finance and events modules use.

## 6. Implementation checklist (from the spec)

- [x] Rename the label from "List of Membership" to "Church Membership".
- [x] Four executive metric tiles above the directory.
- [x] Segmented lifecycle tabs.
- [x] Compact 13px table with initials avatars and milestone indicators.
- [x] Two-column detail workspace on desktop.
- [x] Bottom sheet and sticky action bar on mobile.
- [x] Spiritual timeline for first visit, salvation, water baptism.
- [x] A missing ministry stays blank (`—`).
- [x] PVC-ready QR pass with PNG download and print.

## 7. Adaptations to this repo

- The pasted schema path is `src/server/db/schema/members.ts`. This repo keeps
  all Drizzle tables in one file, `src/lib/schema.ts`. The new table is named
  `church_members` so it can coexist with the older `members` table that is
  still referenced by `events`, `registrations` and `attendance`.
- Server code follows the existing `feature/` split: `membership-directory.ts`
  (pure rules and types), `membership.server.ts` (database), and
  `membership.functions.ts` (client-callable server functions with zod schemas).
- Writes append to the shared audit log through `writeAudit`, like every other
  module, so membership changes are reviewable.
- Multi-tenancy uses `churchId` on the `churches` table (the tenancy root the
  rest of the app already uses) instead of `orgId`.
