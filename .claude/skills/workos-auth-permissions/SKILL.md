---
name: workos-auth-permissions
description: Authentication, sessions, identity and permission work for this project — WorkOS AuthKit, one login per address, tenant-scoped RBAC, and the duplicate-account trap.
metadata:
  sources: workos/skills (MIT, official WorkOS), auth0/agent-skills (Apache-2.0)
---

# Auth, identity and permissions in COSS.life

Use this for sign-in, sessions, invitations, portal access, roles, permissions,
password reset, or anything that decides *who may do what*.

Official references sit beside this file: `references/authkit-base.md`,
`references/authkit-tanstack-start.md`, `references/rbac.md`, `references/fga.md`,
`references/management.md`, `references/audit-logs.md`, `references/mfa.md`,
`references/organization.md`, `references/workos-router.md` (the router page
explains which reference answers which question).

## The two layers — never confuse them

> **WorkOS answers who you are. COSS.life answers what you may do.**

| Concept | Lives in | Never becomes |
|---|---|---|
| Authentication | WorkOS AuthKit | a member registry |
| Portal accounts | `platform_users`, `church_admins`, `people` | every church member |
| Membership | `church_members` + `member_identities` | a login requirement |
| Authorization | Turso RBAC tables | a WorkOS role |

**An ordinary church member needs no login, no email, no WorkOS user.** Only
authorized workers get a portal account. Never provision a WorkOS user just
because a person record was created.

## The duplicate-email trap (this cost us a real bug)

WorkOS keys a person by **email**, but every row pointing at that login belongs to
one **church**. Before the fix, creating a second church for an existing admin
invited them again, minted a second WorkOS user, and left the shared password
unable to open the new church.

The rule now: there is **one platform-wide registry**, `login_identities`, with a
**unique index on the canonical email**. Every creation flow claims the address
before writing anything:

1. Normalise the address.
2. Claim it in the registry.
3. Known address → **link** the existing identity. No invitation, no second user.
4. Unknown address → exactly one invitation.
5. Record the identity so the next church links automatically.

`src/lib/login-identity.server.ts` owns this. **Never** call `inviteAdmin` before
`claimLoginIdentity`, and never hand-build a user id.

The console shows a hint under the email field while typing, and a **Logins**
screen lists any address pointing at two accounts with a one-press repair.

## Sessions

- WorkOS verification is headless; the app keeps its own **signed HttpOnly cookie**
  and a **revocable Turso session**.
- Revalidate the person and the church **on every request**. A deactivated user is
  denied even with a live WorkOS session.
- Church friends and platform/dev sessions are not the same thing. A platform-only
  session must not create tenant permissions.

## Permissions

- Deny by default. Grants are tenant-scoped: role + resource + action, plus
  explicit per-person overrides.
- The matrix is `resources × actions` (13 actions: read, confidential, create,
  edit, delete, approve, export, assign, scan, print, configure, invite,
  administer) resolved through one server-side engine.
- **Never trust a browser role label.** Every protected operation re-checks the
  effective grant on the server.
- Platform Owner authority stays distinct from Platform Administrator.
- One organization holding several churches: a grant reaches a sister church only
  through the organization policy, never automatically.

## Rules that keep auth honest

- Never weaken or skip an auth test to make a run go green.
- A refused sign-in must say so. Do not catch an auth failure into a generic
  message.
- Do not put a second auth provider in place, and do not duplicate the identity
  registry.
