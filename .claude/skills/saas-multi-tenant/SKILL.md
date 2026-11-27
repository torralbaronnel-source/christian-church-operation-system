---
name: saas-multi-tenant
description: Multi-tenant SaaS judgement for this project — tenant isolation, organization hierarchies, entitlements, cost per tenant, and the rules that keep one church out of another's data.
metadata:
  sources: magnus919/agent-skills multi-tenant-saas-architecture (MIT), microsoft/amplifier-bundle-systems-design
---

# Multi-tenant SaaS in COSS.life

Use this when a change touches tenancy, organization structure, shared data, seat
limits, entitlements, cross-tenant visibility, or read/write volume per customer.

References beside this file: `references/multi-tenant-saas.md`,
`references/tenancy-models.md`, `references/tenant-boundaries.md`,
`references/onboarding-entitlements.md`, `references/tenant-isolation.md`.

## Our tenancy model

**Shared database, one row-level tenant column (`church_id`).** Strongest tenant
marking, lowest cost per tenant, weakest isolation — one bad query away from
leaking another church's data. That is a deliberate trade for free-tier hosting,
and it means isolation is an **application responsibility**, not the database's.
SQLite has no row-level security. Hono enforces it.

Hierarchy:

```text
Platform
  └── Organization (optional — mother church, region, district, federation)
       └── Church  ← the tenant boundary
            └── Ministries → Teams → Members
```

An independent church has no parent organization. A church inside an organization
does not automatically share anything — only what policy grants.

## The rules

1. **Every tenant-owned row carries `church_id`** (or a clearly stated owning
   organization for organization-level records).
2. **Every tenant query filters by it.** No lookup by a human-readable number
   alone — 15 member numbers in live data are already shared between churches.
3. **The church comes from the session**, never from request JSON. A browser may
   request a context; the API proofs it.
4. **Cross-tenant access needs an explicit, audited grant.** A parent organization
   may administer settings and see directories only as far as policy says, and
   never "everything because it is the parent".
5. **Identity can be shared; membership data cannot.** Two churches pointing at the
   same `person_id` still own their own membership records.
6. **Related data, not just permissions.** When two churches genuinely need to see
   the same members (a merged roll, a shared ministry), paging, search and counts
   must all be scoped correctly — not only the permission check.
7. **Never silently merge people** on matching name, phone or email.
8. Ending a membership never deletes a global identity.

## Cost per tenant

Free tiers set the ceiling, so reads are the budget:

- Paginate list reads; bill rows, not screens.
- Search in SQL so paging stays cheap and correct.
- Poll less: a desk that re-reads an event every few seconds multiplies by tenants.
- Batch and cache where the project already caches (`queryOptions` + loader prime).
- No Redis, no extra database, no microservice without a demonstrated need.

## Onboarding and entitlements

- A new church gets its own subdomain (`<church>.coss.life`), its own branding,
  its own roll numbering, and its own seats.
- Seats and limits are **masked by design** in the church shell — never displayed
  as a shortfall that invites circumvention.
- Modules are granted per church; a module the church lacks is not a hidden button,
  it is an absent route and a denied API.
- Onboarding must never require every member to become a user. A church can hold
  thousands of members with a handful of portal accounts.

## What a reviewer should ask every time

- Does any query lack a tenant filter?
- Can a browser change which church it acts on?
- Does a shared identity leak another church's membership details?
- Does a new list read the whole table?
- Does the change add recurring writes on a page load?
