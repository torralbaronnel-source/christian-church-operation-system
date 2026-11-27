# One email address, one login

**Status:** implemented
**Date:** 26 November 2026
**Scope:** church creation, admin invitation, portal access granting, password
set/reset, and the console

---

## 1. The problem, in one paragraph

WorkOS identifies a person by their **email address**. Every row that points at
that identity — `people`, `church_admins`, `church_members` — is owned by a
**church**. Nothing in the database recorded that the same address in five
churches is the same login. So each creation flow had to remember, on its own,
to look the address up in WorkOS first. Any flow that forgot minted a second
WorkOS account for one person, and because WorkOS keys on the address, the
second account then interfered with the church that person already signed in to.

## 2. How it behaved before this change

| Flow | File | Behaviour | Verdict |
|---|---|---|---|
| Create a church with its first admin | `src/lib/churches.server.ts` → `provisionFirstAdmin` | Called `inviteAdmin()` **unconditionally**, before any identity lookup (line 414 originally). The admin row stored the invitation's `user_id` (line 443), and the `people` row was written with **no `workosUserId`** (line 473). | Broken — second WorkOS user per address, and the new church could not be entered on the same password. |
| Invite another admin to an existing church | `inviteChurchAdmin` | Looked up the address first; adopted an existing identity. | Already correct. Checked only its own church's rows for a duplicate. |
| Grant portal access from a CRM member | `provisioning.server.ts` → `provisionMemberAccess` | Looked up WorkOS, adopted an existing identity, refused someone who already signs in on that church. | Correct within one church; nothing platform-wide. |
| Set / reset a password | `setTenantAdminPassword`, `resetPersonPassword` | Adopted an existing identity. | Correct. |
| Password reset link | `password-reset.server.ts` | Adopted an existing identity. | Correct. |

**One live duplicate existed:** `papillajoyful@gmail.com` held rows on
`yesteam` (with identity `user_01M88CPH6YNKQ0RJV2Q4PQ4RD3`) and on `tbchurch`
(with an invitation row and **no** identity) — the exact shape the original
defect produced. It has now been repaired.

## 3. The drawbacks of the old behaviour

1. **Duplicate accounts.** One person, two WorkOS users, two passwords to
   remember and two places to revoke.
2. **A broken login.** WorkOS keys on the address, so a second account made
   sign-in ambiguous for the person and for the church they already served.
3. **Per-flow memory.** Correctness depended on each new creation path
   remembering to look the address up. That is a rule you cannot enforce.
4. **No platform view.** Nobody could answer "how many churches does this
   address open?" without reading every church table.
5. **No repair.** A duplicate that did happen had no path back to one account
   that kept both churches' access.

## 4. What it does now

One table answers the question, and the database enforces it.

```text
login_identities (id, email UNIQUE, workos_user_id, status,
                  first_church_id, last_church_id, link_count)
```

- **The `email` column carries a unique index.** The unique index is the
  guardrail: even a future screen that forgets to ask cannot write a second row
  for one address.
- **Every creation flow claims the address first.** A new address is created; an
  address that already signs in is **linked** to the new church — adopted, never
  re-created, and nothing is invited.
- **Per-church duplicate emails stay legal.** One person may serve two churches;
  each church keeps its own role, member number and roll row. What the index
  forbids is two different *logins* for one address.
- **A repair path exists.** For an address that somehow points at two accounts,
  the console lists it and repairs it in one press. The repair is additive: no
  person row, role or membership is deleted, so no church loses what it granted.

```text
Church creation ─┐
Admin add ───────┼─→ claimLoginForEmail() ─→ new  ─→ one headless login
Portal grant ────┤                       │      + generated password, mailed by Resend
Password set ────┤                       └─→ link ─→ adopt identity, mail nothing
Email change ────┘                              │
                                                ↓
                        login_identities (email UNIQUE) ← the database refuses
                                                │        a second row regardless
                                                ↓
                                    console: Logins → duplicate repair
```

**WorkOS no longer sends invitations.** That changed with the login-and-admins
work, so the four outcomes are now:

| Address | What happens |
|---|---|
| New | `createHeadlessWorkosUser` with a generated password, then Resend mails the portal link, the address and that password. |
| Already signs in | The identity is adopted. No mail is sent, because no password was set — their existing one opens the new church. |
| Duplicate (two logins) | The pre-flight says so and the Logins screen repairs it before another church is added. |
| Changed on an existing admin | Refused when the new address belongs to a different identity. Same-identity moves stay allowed. |

The generated password comes from `src/lib/credential-password.ts`, one rule
shared by the console's Generate button and the worker, so a church can be
provisioned with nobody at the keyboard. It leaves out `l 1 0 O I`, because the
credential is often read aloud or copied off a printed slip.

**The address sweep includes `platform_users`.** An operator who also runs a
church held that address in two tables, and granting platform access used to look
only at `platform_users` — which is how one person ended up needing a second
password. `addressHolders()` now reads admins, portal people and platform staff
into one picture, and `groupAddresses()` derives every screen sentence from it.

## 5. What changed, file by file

| File | Change |
|---|---|
| `db/changes/20261236-login-identities.sql` | The table, its unique index, and a backfill from `people` and `church_admins`. Additive; nothing dropped. |
| `src/lib/schema.ts` | `loginIdentities` in Drizzle, matching the migration. |
| `src/lib/login-identity-directory.ts` | Pure rules: `canonicalEmail`, `looksLikeEmail`, `claimLogin`, `linkingNotice`, `repairPlan`. No database, no React. |
| `src/lib/login-identity.server.ts` | `claimLoginForEmail`, `rememberLogin`, `linkLoginIdentity`, `loginUses`, `duplicateLoginReport`, `repairLoginIdentity`, `adminAlreadyOnChurch`. |
| `src/lib/churches.server.ts` | `provisionFirstAdmin` claims the address first and records the identity afterwards. |
| `src/features/access-provisioning/provisioning.server.ts` | `provisionMemberAccess` claims the address and records the identity. |
| `src/features/password-reset/password-reset.server.ts` | Records the identity once the password is set. |
| `src/api/platform-logins.server.ts` | `/check`, `/duplicates`, `/repair`. Staff-only; repair needs write. |
| `src/features/access-provisioning/login-identity.functions.ts` | Console calls for those three routes. |
| `src/components/dev/LoginEmailHint.tsx` | Says, while typing, whether an address is new or already linked. |
| `src/components/dev/ProvisionWizard.tsx` | The hint on both admin email fields (wizard and invite dialog). |
| `src/features/access-provisioning/LoginsSection.tsx` | The Logins screen: duplicate queue and the repair press. |
| `src/routes/console.tsx`, `src/lib/dev-search.ts`, `src/components/dev/DevShell.tsx` | The `logins` section, its title, blurb and icon. |
| `src/lib/provisioning-steps.ts` | `login-identity` as a provisioning step. |

## 6. Lifecycle

1. **Create** — the address is claimed; a `login_identities` row exists before
   any church row does.
2. **Link** — a second church for the same address fills in the registry row and
   increments `link_count`. No second account, no invitation.
3. **Repair** — every `people` and `church_admins` row for the address points at
   the kept identity. Nothing is deleted; `duplicateLoginReport` goes quiet.

## 7. Tests

`src/test/login-identity.test.ts` — 16 tests over the real code:

- canonical form, and what is refused as not an address;
- `new` and `link` verdicts, including an identity known only from church rows;
- the unique index refusing a second row for one address;
- one registry row when two churches claim the same address, `link_count` = 2;
- both churches' admin rows survive — shared address, separate seat;
- `loginUses` listing every church, and matching across case and spacing;
- the duplicate report naming an address with two accounts, and staying silent
  when every address resolves to one;
- the repair pointing every row at the kept login, deleting nothing, and
  emptying the report;
- the repair refusing with no login chosen.

Fixtures updated for the new table: `church-admin-link`, `admin-invitation-settle`,
`portal-access-linkage`, `password-reset`.

## 8. What this deliberately does not do

- **It does not merge people.** Two addresses remain two logins; linking people
  is the Global Registry's job, with its own reversible workflow.
- **It does not touch WorkOS itself.** A WorkOS account that already exists is
  adopted, never deleted — a repair only changes which id the church rows point
  at.
- **It does not require every member to have an email.** A roll row without an
  address is untouched, because a member needs no login at all.

## 9. Invitations are retired

No flow invites anybody. WorkOS sends nothing to a church admin, because its
invitation email carries an `api.workos.com` link that breaks the church's own
branding, and because an unaccepted invitation left an identity with no password
and no name.

The two outcomes are now the only two:

| Address | What happens |
|---|---|
| Already signs in (a church, or the platform console) | the identity is **linked**; no invitation, no second account, no mail, no password change |
| Never seen | **one** login is created with a generated password and the credentials are mailed through Resend |

The registry is asked **before** WorkOS, so linking still works when the WorkOS
lookup itself is unavailable. `inviteAdmin`, `invitationUrl` and
`revokeInvitation` no longer exist; `workos_invitation_id` is a legacy column that
is cleared, never written.

## 10. Locking one seat, not the login

Portal access is global; a **seat** is what one church grants. Locking a seat
therefore closes one door:

- `church_admins.status` and the matching `people.status` are both set to
  `locked`, so `membershipsFor` stops offering that church and
  `verifyChurchSession` refuses a live session on its next request.
- Every other church the login holds is untouched — the same password still opens
  them, which is the point of one login with many seats.
- Unlocking restores both rows to `active`.
- Refused when that seat is the church's **last open admin**, because nobody could
  then sign in to unlock it again.
- `people` is the portal row, not the member roll: a lock never changes anyone's
  membership record or history.
