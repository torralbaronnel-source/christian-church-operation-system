# Church Hub — one lobby before the church you open

**Status:** phases 1–3 are built (`POST /api/auth/hub-seats`, `src/routes/hub.tsx`,
sign-in sends a multi-church login to `/hub`). Phases 4–5 are not built.
Every claim below was read from the code on disk.

**Scope:** a real `/hub` screen between sign-in and a church portal. It lists every
church this login can open and hands over one, instead of the inline picker that
only appears on the platform's own address.

---

## 1. What already works

This is the important part: the Hub is **a new front door in front of machinery that
already works**. None of the following needs to be rebuilt.

| Piece | Where it lives | What it does today |
|---|---|---|
| Seat list | `membershipsFor()` — `src/lib/auth-session.server.ts:62` | Every church where that email holds an **active** seat: `churchId`, `name`, `slug`, `roleTitle`, `roleSlug`, `logoUrl`, `domain`, `isActive` (`:94-101`) |
| Inline picker | `src/routes/login.tsx:143-160` | "Which church today?" with logo-or-monogram cards — but only on `coss.life`, and only with 2+ seats |
| Selection ticket | `SELECTION_TICKET_SECONDS = 300` — `src/lib/auth-directory.ts:12` | 5-minute JWT, audience `church-selection`, grants nothing on its own |
| Choose route | `POST /api/auth/select-church` — `src/api/auth.server.ts:288` | Re-reads the roll before trusting the ticket, then issues a switch pass |
| Switch pass | `SWITCH_HANDOFF_SECONDS = 120` — `src/lib/auth-directory.ts:13` | 2-minute one-time code, carried in the URL fragment so no server and no referrer sees it |
| Redeem | `POST /api/auth/switch-redeem` — `src/api/auth.server.ts:346` | Trades the pass for a **first-party** cookie on the church's own host |
| In-app switcher | `src/components/ChurchSwitcher.tsx:25` | Hidden below 2 seats; hops without asking for the password again |

So the work is a page, one read-only route, and one redirect rule — not a new
identity system.

**Measured against the live database, not assumed:**

| Check | Result |
|---|---|
| Active churches | **3** — `Demo Community Church`, `JCFBCHURCH`, `YES TEAM` |
| Churches with a logo | **2 of 3** |
| Stored mother link | `cch_tbchurch_03` → `cch_yesteam_03`, `mother-daughter`, `active` |
| Logins holding more than one seat | **1** — `papillajoyful@gmail.com`, 2 seats (`YES TEAM` \| `JCFBCHURCH`) |

The last row is the sobering one: **the Hub changes behaviour for exactly one login
today.** It is still worth building — that login is the one that hit the wall — but
nobody should expect a visible change for the other churches.

---

## 2. The defect the Hub fixes

Sign in at a church's own address when your seat lives at the **other** church. The
password is correct and you are told your credentials are wrong:

1. `host.subdomainSlug` is `yesteam`, so `churchIdForHost()` names Yes Team —
   `src/api/auth.server.ts:160`.
2. The `people` lookup for that email **inside Yes Team** finds nothing — `:214`.
3. The `platformUsers` lookup finds no owner — `:217`.
4. You get `generic`, which is `"Invalid email, password, or church access."` —
   `:51` and `:220`.

You never see that you hold a seat somewhere else. The Hub ends this, because a
verified password with a non-zero seat count no longer has to name its church first.

The path above is in the code today (those are its exact lines). It does **not** bite
the one two-seat login on the platform right now, because she holds a seat at both
addresses and therefore passes the `people` lookup on either. It bites the moment a
seat lives at only one of the two — which is exactly what a merge, a transfer or a
seat moved to the mother church produces. That is why this is worth fixing before it
is reported as a bug again, not after.

---

## 3. Why a Hub, not an organization switcher

A session must belong to exactly one church. That is not a preference, it is what
keeps one church's records from being reachable by naming another (guardrail 3), and
it is why `switch-church` answers with a pass for the other church's address instead
of minting a session here (`src/api/auth.server.ts:316-334`).

The Hub keeps that: it **holds no session**. It holds a 5-minute ticket that proves
only "this person signed in a moment ago", and it spends that ticket on one church.
An organization-level switcher would have to mint a session that spans churches, and
that is the model that produced the merge defect earlier in this project.

---

## 4. The screen

Route `/hub`. No `src/routes/hub.tsx` exists yet, so the name is free.

**Header:** "Choose a church" / "Your login opens 2 churches." Then the cards.

**One card per seat:**

| Part | Rule |
|---|---|
| Logo | The church's uploaded logo, otherwise a two-letter monogram in the church's own tint. **Measured today: 2 of the 3 active churches have a logo** (`JCFBCHURCH` and `YES TEAM`), so the card usually shows a real logo — the monogram is the fallback, not the norm |
| Name | The church's name, `text-sm font-medium` |
| Role | `roleTitle`, which falls back to a spaced-out slug (`prettyRole()`) |
| Address | `domain` from the seat row — where the card will actually take them |
| Mother badge | "Mother church", read from `church_relationships`; those cards sort **first** |
| Last opened | "Last opened 2 days ago" from the session table; the church they were in most recently also gets "Continue" |
| Action | The whole card is one button, arrow on the right |

**States, each with its own sentence:**

| State | What it says |
|---|---|
| 2+ seats | The normal Hub |
| 1 seat | Redirects straight through — the Hub is pointless with nothing to choose |
| 0 seats | "This login no longer has a seat in any church. Ask your church admin to restore access." No list, no hint of what used to exist |
| Expired ticket | "That sign-in expired. Enter your email and password again." — reuses the existing sentence at `:293` |
| Already in a church | Reached from the sidebar switcher: the current church is marked, not offered as a destination |

---

## 5. Motion

Small on purpose — a lobby should feel calm, not animated.

- Cards: 140 ms opacity plus a 6 px rise, 40 ms stagger, **capped at 6 cards** so a
  five-church login does not take a second to appear.
- Hover: 2 px lift and a border shift, **only** under `(hover: hover) and (pointer: fine)`.
- Press: 98% scale, 100 ms.
- Focus: a visible 2 px ring on the whole card, since the card is the button.
- All of it off under `prefers-reduced-motion: reduce`.

---

## 6. The flow

```mermaid
sequenceDiagram
  participant You
  participant Login as Sign-in page
  participant Api as API
  participant Hub as Church Hub
  participant Church as Chosen church

  You->>Login: email and password
  Login->>Api: POST /auth/login
  Api->>Api: password verified, seats read
  Api-->>Login: ticket (5 min) + seats
  Login->>Hub: /hub
  Hub->>Api: POST /auth/hub-seats (ticket)
  Api-->>Hub: seats + mother + last opened
  You->>Hub: pick a church
  Hub->>Api: POST /auth/select-church (ticket, churchId)
  Api->>Api: roll re-read, switch pass issued (2 min)
  Api-->>Hub: redirect URL with #switch=
  Hub->>Church: follow it
  Church->>Api: POST /auth/switch-redeem (pass)
  Api-->>Church: first-party session cookie
  Church-->>You: signed in, no password asked again
```

---

## 7. API changes

**One new route:** `POST /api/auth/hub-seats`.

- Body: `{ ticket }`. It reads the ticket, then calls the same `membershipsFor()`
  the picker already trusts (`src/lib/auth-session.server.ts:62`).
- **Writes nothing:** no cookie, no session row, no audit row, no rate-limit reset.
- **Answers the same generic refusal** when the ticket is bad, so probing it teaches
  nothing.
- It exists because the sign-in response's seat list dies on refresh. The ticket is
  what survives, so the Hub needs a way to spend it on a list.

**Unchanged:** `select-church`, `switch-church`, `switch-redeem`, `/my-churches`.

**One redirect rule (phase 4):** a correct password at a church address whose seat
belongs elsewhere returns `requires_selection` with a ticket instead of `generic`.
The conditions, all of which must hold:

- the password was verified (`authenticatePassword` returned ok);
- the email is not a platform owner, who is deliberately exempt from tenant doors;
- `membershipsFor()` returns **2 or more**.

A login with **zero** seats still gets the exact same `generic` sentence, byte for
byte, and that is the case the test must pin. One seat at another church is the
subtle case: sending it to the Hub is friendlier, but it reveals that the address is
a real login at a different church. **Recommendation:** send it, because the password
was already proved correct and the refusal it replaces is the bug being fixed.

---

## 8. Data — no migration

| Fact on the screen | Where it comes from |
|---|---|
| Name, logo, role, address | `membershipsFor()` — `src/lib/auth-session.server.ts:62` |
| Which church is the mother | `church_relationships` (`src/lib/schema.ts:1625`), `relationshipType = 'mother-daughter'`, `status = 'active'`, matched on `childChurchId` |
| Last opened | `MAX(church_auth_sessions.created_at)` per church for this `workos_user_id` — `src/lib/schema.ts:960` |

**Last opened is read from sessions, not from the audit trail on purpose.** The
activity store keeps audit rows for 15 days, so an audit-based "last opened" would
silently go blank for anyone who has not signed in for a fortnight.

The read costs no new index, because the seat list already names the churches: the
existing `church_auth_sessions_person_idx` leads with `church_id`
(`db/changes/20261121-platform-owner-sessions.sql:17`), so asking "the last session
for this login in **this** church" is one indexed lookup per seat — two lookups for a
two-church login, not a table scan.

Nothing is stored for the Hub itself. There is no new table, no new column, and no
migration file in `db/changes/`.

---

## 9. Rules the Hub must not break

1. **One session, one church.** The Hub issues no session. It spends a ticket.
2. **The seat is re-read on every step.** A ticket from before a seat was removed
   must not open that church — `select-church` already does this at `:295`; the new
   route must not weaken it.
3. **A zero-seat login learns nothing.** Same sentence, same status, same timing as
   today.
4. **The pass stays in the fragment.** Never a query string, never logged — and
   `login.tsx:64` already strips it from the address bar *before* the call, so it
   never lingers in history.
5. **No seat, no card.** The Hub lists seats, never churches the person merely knows
   about.
6. **A platform owner holds no tenant seat**, so their Hub is empty by design and
   they land in the console (`/my-churches` already returns an empty list for them,
   `src/api/auth.server.ts:271`).

---

## 10. Build order

Each phase ships on its own and leaves the app working.

| Phase | What ships | What it costs if it goes wrong |
|---|---|---|
| **1** | `POST /api/auth/hub-seats` + tests: a good ticket returns the seats; a bad, expired or forged ticket returns the generic refusal; nothing is written | Nothing — no screen calls it yet |
| **2** | `src/routes/hub.tsx` + motion + the five states | Nothing — reachable only by typing `/hub` |
| **3** | Sign-in sends 2+ seats to `/hub` instead of the inline picker, and the picker is deleted | One extra screen for a multi-church login. Revert by pointing back at `login.tsx` |
| **4** | Wrong-door redirect | **The riskiest phase.** A bug here can tell an outsider that an address is a real login. Ships with the both-cases test |
| **5** | Switcher wording, "Continue where you were", mother-first ordering | Cosmetic |

Phases 1–3 are the whole feature. Phase 4 is the one that fixes the complaint, so it
is worth doing — but it is also the one to test hardest.

**Status: all five phases are built.** Phase 4 is pinned by
`src/test/multi-church.test.ts` → *signing in at the wrong church's door*: seven tests
covering the two seats elsewhere, a third address that belongs to neither, the
byte-identical refusal for no seat at all, a suspended seat never being offered, a
wrong password, the full journey ending on the right church's own host, and the
platform owner still walking through any door.

Phase 5 is pinned in two places, because both screens now read one rule instead of
each keeping a copy:

- `src/test/church-hub.test.ts` → *where you were, and when*: the five sentences a
  stamp can become, SQLite's own `YYYY-MM-DD HH:MM:SS` read as UTC, and every way
  "Continue" must refuse to point somewhere — at the church already open, at a login
  that never opened one, or at a stamp too garbled to read.
- `src/test/multi-church.test.ts` → *the in-portal switcher*: `/my-churches` answers
  with the same seats the Hub does, mother flag and last-opened time included, so the
  menu can badge the mother church rather than guessing at it.

There is still one builder — `hubSeatsFor` — and one ordering rule, `orderHubSeats`.
The switcher gained no second copy of either.

---

## 11. How we check it works

1. Sign in at `coss.life` as a login with two churches: you land on `/hub`, see both
   churches with your role in each, the mother church first.
2. Pick Yes Team: you arrive at `yesteam.coss.life` already signed in, and no
   password is asked again (`login.tsx:67` then sends you to `/`).
3. Sign in as a one-church login: you go straight in, no Hub.
4. After phase 4, sign in at a church address where your seat is elsewhere: you get
   the Hub, not "Invalid email, password, or church access."
5. Sign in with a login that has no seat anywhere: **the exact same sentence as
   today**, and the test asserts the string, not just the status.
6. Type `/hub` with no ticket: the expired sentence, and no church names appear.

---

## 12. Decisions only you can make

| Question | Recommendation | Why |
|---|---|---|
| Does a one-church person also see the Hub? | **No** | A screen with nothing to choose is friction. The switcher already hides itself below two seats (`ChurchSwitcher.tsx:25`), so this matches the app's own habit |
| Is the mother church always first? | **Yes, and marked** | You have said the mother owns what is under it; the Hub should read the same way |
| Wrong-door redirect — allowed, or stay a wall? | **Allowed**, with the zero-seat refusal tested | It is the actual complaint. The wall is not a security feature, it is a wrong sentence |
| Does the Hub replace the in-portal switcher, or sit beside it? | **Beside it** | The Hub is for arrival; the switcher is for mid-session. Both spend the same 2-minute pass |
| Should `/hub` become the landing page for everyone with 2+ seats? | **Yes** | One place to arrive means one place to explain |
