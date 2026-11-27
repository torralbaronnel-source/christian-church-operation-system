# Finance goal log

Progress for the goal in `docs/finance-goal.md`, one entry per round. Newest last.

---

## Round 1 — the tax side made honest, and the fifth workflow given a door

Read first: `docs/finance-goal.md`, all twelve files in `src/features/finance/`,
and `src/test/ledger-accounting.test.ts`. The double-entry engine was already
built and posting; this round closed the gaps the brief names rather than
rebuilding any of it.

### What the brief asked for that was missing

| Gap | Where it was |
| --- | --- |
| A return could be marked **filed** with nothing behind it — no date, no confirmation, no reviewer, no approver | `ledger.server.ts` `saveFiling`, and the one-click "Filed" button in `AccountingPanel.tsx` |
| The taxpayer was assumed to be **the local church**; a congregation under a mother organization could not inherit her TIN, RDO or obligations | registration lived only on `churches`, and `birReadiness` read only those columns |
| **Tax & Compliance** was a tab buried inside Reports, not a workflow a treasurer can find from the finance screen | `AccountingPanel` rendered only under `section === "reports"` |

### What changed

- `db/changes/20261242-bir-filing-evidence.sql` — applied through
  `scripts/apply-change.mjs`: **10 statements, 0 already in place**. Adds
  `confirmation_no`, `payment_reference`, `reviewed_by`, `approved_by`,
  `reviewed_at`, `approved_at` to `bir_filings`, and `bir_registered_name`,
  `bir_tin`, `bir_rdo_code`, `bir_exemption_basis` to `organizations`. Verified
  live by reading `PRAGMA table_info` back on both tables.
- `effectiveRegistration(church, organization?)` — a church keeps its own
  registration when it holds its **own TIN**, otherwise it inherits the
  organization's **wholesale**. The two levels are never mixed, because a church
  name beside an organization TIN would name a taxpayer that does not exist. When
  neither level has a TIN the answer is `none` and the form stops.
- `filingEvidenceError(...)` — a generated form is not a filed return. Marking one
  filed needs the date, the BIR confirmation number, and a reviewer **and** an
  approver who are two different people. A return marked paid also needs the
  payment reference.
- `saveFiling` enforces that rule before writing, stores the evidence, and records
  it in the audit trail. `loadLedger` now feeds `birReadiness` from the effective
  registration and returns it as `registration` so the screen can say whose it is.
- The BIR screen replaced its one-click "Filed" button with **Record filing**,
  which asks for the four pieces of evidence and prints the platform's own refusal
  when one is missing. The identity panel states whose registration governs.
- The finance overview gained a **Tax & Compliance** tile that opens Financial
  Reports directly on its BIR tab.

### The decision worth recording

A new finance sub-module is not a free UI change here: `permissionResources` is
derived from `financeSections`, so adding a `tax` section **created a
`finance.tax` grant in the access matrix** and broke two existing tests that pin
the exact eight keys. The goal forbids modifying existing tests, so the section
was reverted and the tax centre now rides on the existing `finance.reports`
grant instead. No permission was invented, and **no assertion in any existing
test was changed, skipped or deleted**.

The only edit to an existing test file is the fixture DDL in
`src/test/ledger-accounting.test.ts`, which gained the columns the real tables
gained (`churches.organization_id` and the six `bir_filings` evidence columns).
Without them the fixture no longer describes the schema. Every assertion in that
file is untouched.

### Checks

- `npx tsc --noEmit` → `TSC_EXIT=0`
- `npx vitest run` → **Test Files 90 passed (90) · Tests 1383 passed (1383)**,
  none skipped and none weakened. `src/test/finance-workflows.test.ts` is new and
  contributes **25**: the five doors, the no-new-permission rule, six cases for
  `effectiveRegistration`, seven for `filingEvidenceError`, and five against a real
  in-memory database (inherited registration, own-TIN switch, a refused filing
  writing nothing, a refused same-person approval, and a stored filing dated the
  day the BIR received it).
- `npm run build` → `BUILD_EXIT=0`
- One existing fixture needed the new columns (`churches.organization_id` and the
  six `bir_filings` evidence columns) because the real tables now have them. That
  is a fixture aligned to the schema — no assertion was loosened.

### Still open, stated plainly

- No generated BIR **form layouts** (the actual 1601-C boxes), no 2307 or 2316
  certificates, no alphalists produced as files.
- No period close or fiscal-year lock; no asset register.
- The QuickBooks hand-off still produces the import payload per month rather than
  calling the API — this project holds no QuickBooks credentials.
- Filing evidence is captured and enforced, but nothing is submitted to the BIR:
  the channel is a person, and the record says who.

---

## Round 2 — the eight screens become five doors

Read first: `src/lib/finance-sections.ts`, `src/features/finance/FinanceWorkspace.tsx`,
`src/routes/finance.tsx`, `src/components/AppShell.tsx` and
`src/test/finance-sections.test.ts`. Round 1 had given Tax & Compliance a tile on
the overview but left a side bar of eight technical screens. The brief's five
everyday workflows are now the navigation; every existing screen is still there,
one click inside its door.

### The one rule that shaped the design

`permissionResources` is derived from `financeSections`, so a new section **is** a
new grant. Round 1 proved that the hard way when adding a `tax` section broke two
tests pinning the eight keys. So the five doors were built as a **lens over the
existing areas**, not as five new areas:

| Door | Opens | Grant asked for |
| --- | --- | --- |
| Record Money Received | Tithes & Offerings, Donations | `finance.tithes`, `finance.donations` |
| Record Money Spent | Expenses | `finance.expenses` |
| Manage Church Money | Funds & Accounts, Financial Transactions | `finance.funds`, `finance.transactions` |
| View Financial Reports | Financial Reports, Budgets | `finance.reports`, `finance.budgets` |
| Tax & Compliance | the BIR side of Financial Reports | `finance.reports` — no new key |

### What changed

- `financeNav` (five `FinanceNavGroup`s) in `src/lib/finance-sections.ts`, with
  `financeNavGroupFor`, `readableFinanceNav`, `readableSectionsIn` and
  `financeNavSearch`. A door shows when at least one area behind it is readable.
- The side bar in `AppShell.tsx` lists the five doors; the `Finance` heading is now
  a link to the overview, so the hub is still one click away without becoming a
  sixth item.
- `src/routes/finance.tsx` gained a `focus` search param: the tax door is
  `section=reports&focus=tax`, which is how one area is reached from two doors
  without inventing an area. For the page header, the breadcrumb now names the
  door, and a strip inside it names its areas when there is more than one.
- The overview launchpad is the same five doors, with the badge that says what is
  waiting behind each (`1 to approve`, `2 to bank`).
- `FinanceWorkspace` takes `focus`, so the tax door opens straight on the BIR tab,
  and the overview's tax tile still lands there.

### Checks

- `npx tsc --noEmit` → `TSC_EXIT=0`
- `npx vitest run` → **Test Files 91 passed (91) · Tests 1401 passed (1401)**, none
  skipped, none weakened. `src/test/finance-nav.test.ts` is new and contributes
  **18**: the five doors in order, every existing area still reachable, the
  overview left as the hub, each area filed under the right door, the tax door's
  address, no grant named after a door, one door never widening access to the
  areas beside it, and the readable-door rules per grant.
- `npm run build` → `BUILD_EXIT=0`
- **No test was modified this round.** `finance-sections.test.ts` still pins the
  same eight keys and `finance-workflows.test.ts` still pins the same sections,
  because the sections themselves never moved.
- One of my own tests failed first and **the test was wrong**: it asserted that no
  grant carries a door's name, but the door `reports` shares its name with the
  area `reports`, so `finance.reports` is that area's own grant. The assertion now
  checks only ids that are not also areas.

### Still open

- A door cannot be granted on its own: there is no "all of Money received" key, by
  design — the grant is still per area.
- Everything in Round 1's open list still stands (no form layouts, no 2307/2316, no
  period close, no live QuickBooks connection).

---

## Round 3 - one table for every list, and a dashboard that leads somewhere

**Goal of this round:** the UI/UX overhaul in `docs/finance-goal.md` - start with the
two items the brief calls out as the priority (tables, then the dashboard).

### What was built

- **One shared table, `src/features/finance/finance-table.tsx`.** Before this, nine
  screens each wrote their own `<table>` with the same header classes copied around.
  None could be searched, sorted, paged or have a column hidden, and a fix to one
  never reached the other eight. The new `FinanceTable` gives every list search,
  click-to-sort on any column, a page size (10 / 25 / 50 / all), a column picker,
  a sticky header, right-aligned tabular money, per-row actions, a totals footer,
  a loading skeleton and an empty state. Sort and search compare a `value`, so
  money columns sort numerically instead of as strings ("900" above "1,000").
- **All nine hand-built tables replaced** with it: offering batches, member giving,
  donations, expenses, the ledger, accounts, funds, the statement of financial
  position and budget variance. `grep '<table'` in the workspace now returns
  nothing, so no stale copy was left behind.
- **The dashboard leads somewhere.** The six summary cards - income, expenses,
  available cash, bank balances, fund balances, pending approvals - are buttons
  that open the records they were counted from. Each carries its reporting period
  in the hint, which the brief asked for and the old cards did not have.
- **Two breakdowns and a recent-activity list.** "Where the money came from" and
  "where the money went" group the ledger's own `sourceType` for the chosen
  period, with an amount and a share bar. Recent activity opens any movement in
  the existing drawer.
- **New pure rule `sourceBreakdown`** in `finance-directory.ts`. A transfer and an
  adjustment are not income, an unposted row is not money, and an empty period
  returns no rows rather than a share divided by zero.

### Checks, with the output

- `npx tsc --noEmit` -> `TSC_EXIT=0`
- `npx vitest run` ->

```
 Test Files  91 passed (91)
      Tests  1406 passed (1406)
```

- `npm run build` -> `BUILD_EXIT=0`
- `src/test/ledger-accounting.test.ts` still exists and still passes.
  `src/test/finance-workflows.test.ts` gained **5** tests for the new breakdown
  rule (25 -> 30). **No existing test was modified, weakened, skipped or deleted.**
- **No schema change**, so no migration was needed this round.
- One fault my own compile check caught: `Search` was used in two filter bars
  before it was imported. Fixed, not worked around.

### Still open

- The recording forms are still compact modals. The brief asks for large drawers
  for a complex transaction and a small dialog only for a confirmation.
- The accounting panel still speaks accountant to a treasurer: "Journal Entry",
  "Chart of Accounts", "Debit/Credit". The brief wants plain words with the
  technical detail kept behind an expandable section.
- The transaction detail drawer has not been reworked yet.
- Responsive behaviour has not been checked on a narrow screen.
---

## Round 4 - recording forms into drawers, and plain words on the accounting panel

### Done

- The eight recording forms moved from a centered modal into the side drawer that
  was already written but never used: offering batch, donation, expense request,
  disburse and voucher, add fund or account, department budget, transfer, member
  giving. A drawer gives the fields the full height of the screen, pins the title
  and the Save button, and guards unsaved work - closing after typing asks first.
- The approve/reject decision stayed a compact dialog on purpose: it is a
  confirmation, not a form, and the brief asks for exactly that split.
- `finance-plain-language.ts` existed but nothing imported it - dead code. It is
  now wired into the accounting panel: the accounts tab and panel read "Financial
  accounts", the journal reads "Advanced accounting entry", the trial balance
  reads "Balance check", and the totals line speaks in pesos ("Every peso is
  accounted for - the two sides match." / "The two sides do not match by PHP X -
  do not file anything until this is fixed.") instead of "debits equal credits".
- Debit and credit are deliberately NOT relabelled as money in / money out: a
  debit can raise an expense. They stay behind the advanced section.

### Checks

- `npx tsc --noEmit` -> `TSC_EXIT=0`
- `npx vitest run` -> `Test Files 91 passed (91)`, `Tests 1413 passed (1413)`
- `npm run build` -> `BUILD_EXIT=0`
- Seven new tests cover the plain-language rules, including that debit is never
  called "money out" and that an unbalanced book names the gap in pesos.

### Reported honestly

- A pre-existing type error in `src/test/finance-workflows.test.ts` (a period
  range missing `period`) had been masked by an earlier filtered check that hid
  tsc's output. Found by the automatic check this round and fixed at the fixture.

### Still open

- The transaction detail drawer has not been reworked yet.
- Responsive behaviour has not been checked on a narrow screen.
- Advanced accounting detail is renamed and out of the way, but not yet behind a
  literal expandable section on the balance check table.
- Section 7's "Recorded By" on a ledger row is not shown, and deliberately not
  faked: `finance_transactions` has no author column (it carries only
  `...timestamps`), so showing who entered a movement needs a new column. The
  brief says not to change the schema unless necessary, so this waits for a
  decision. The audit trail already records who did what.

---

## Round 5 - a date range on every dated list

Section 4 asks for date range selection and section 8 lists a date filter as a
reusable component. Neither existed: nine lists shared a search box, a sort, a
page size and a column picker, but nothing could say "show me March".

- `resolveTableDateRange` and `withinTableDateRange` in `finance-directory.ts`.
  Both ends inclusive, compared as `YYYY-MM-DD` strings with no `Date` object, so
  a row cannot drift a day across a timezone. The four month presets call the
  existing `periodRange` on purpose: one definition of "this month" means the
  cockpit figures and the list rows can never disagree about which month it is.
- A row with no date is **not** inside a bounded range. Counting an undated row
  as March row would overstate March.
- `DateRangeFilter` in `finance-ui.tsx`: four presets, a custom pair of dates, and
  the button repeats the range actually in force. Switching to custom starts on
  the bounds already on screen instead of blank boxes.
- `FinanceTable` gained an opt-in `dateRange` prop, applied before the search so
  the two narrow the same list. The count line now says "(of N in all)" whatever
  hid the rows, and the empty message names the range instead of the search.
- Wired to the five lists that carry a date: offering batches (`serviceDate`),
  member giving and donations (`receivedAt`), expenses (`paidAt ?? createdAt`),
  ledger movements (`occurredAt`). Accounts, funds and budgets were left alone
  because their rows have no date of their own, and a filter that always matches
  nothing is worse than no filter.

**One real bug, caught by the test, not the code review.** Typing only a start
date also filled the end from it, so "on or after 1 Jan 2026" silently became a
single day. Fixed in `resolveTableDateRange`; the test that caught it stays.

Checks: `tsc --noEmit` 0, `vitest run` 92 files / 1435 tests, `npm run build` 0.
Ten new tests in `finance-workflows.test.ts`. No existing test changed.

Still open from earlier rounds: the transaction drawer has no "Recorded By" (no
author column), and narrow-screen behaviour is unchecked.

---
## Round 6 - who recorded it, and what happened since (section 7)

**What Round 5 left open, now closed.** The transaction drawer listed an entry's
facts and a made-up timeline, but never said who recorded it or what was done to
it afterwards. Round 5 recorded that honestly: the table has no author column, so
the name was left out rather than faked.

**The fix needs no schema change.** The audit trail is append-only evidence and
is already indexed on `(entity, entity_id)`, so the entry's own trail is the
answer - it was simply never read for this screen.

**Three real gaps closed:**

1. **Finance writes named nobody.** Every `audit()` call in `finance.server.ts`
   left `actor` out, so the trail read "system" even for a treasurer at a desk. A
   `signedInActor()` step now names the signed-in church person, else platform
   staff, else nothing at all - never a guessed name.
2. **No way to read one entry's trail.** `readLedgerHistory()` matches the church
   on the trail rows, not only on the entry, so another church's rows for the
   same reference cannot come back through this door.
3. **The drawer invented its history.** It now shows the real trail, newest first,
   in everyday words - Recorded / Changed / Reversed - and keeps the old derived
   timeline only when no trail exists.

**Spelling a job out.** `actorLabel()` turns "system" into "Recorded automatically
by COSS", because a system row is not a colleague a treasurer can go and ask.

**Deliberately not widened.** Finance stays per church: the read takes one church
id and does not follow the shared register, because a shared view of the books
could restate a sister church's ledger.

**Cost kept off the page.** The trail is read only when a drawer is opened, so a
finance page never pays for history nobody looked at.

Checks: `tsc --noEmit` 0, `vitest run` 93 files / 1447 tests, `npm run build` 0.
Twelve new tests in `ledger-trail.test.ts`, four of them against a real database
(another church's rows refused, another entity's rows ignored, newest first, a
blank reference never querying). No existing test changed.

Still open: narrow-screen behaviour is unchecked (it needs a signed-in church
session), the QuickBooks hand-off still produces the import payload rather than
calling the API, and there is no period close or BIR form layout - as recorded in
Round 1.


---

## Round 6 - the phone layout for every list (brief section 10)

The only section of the brief still untouched was 10: nothing had been done for a
narrow screen. A six-column money table on a phone keeps its figures off to the
right behind a sideways scroll, so the one number a treasurer came for is the one
they cannot see.

FinanceTable now draws each row twice from the same state: the sideways table from
`md` up, and below it a card per row - the label the row is known by, its first
amount beside it, then every other shown column as a label/value pair. Same rows,
same sort, same page, same column picker, same renderers, so the two views cannot
drift. The card opens the record, while the row's own buttons stay outside it,
because a button inside a button is invalid markup and eats the second press.

The arrangement is a pure rule, `phoneCardParts` in finance-directory.ts, so it is
held to its word without React: the lead is the first readable column, the amount
slot is skipped when the lead is already an amount, and a list with no columns
yields nothing rather than throwing. The search box also takes the full width on a
phone and returns to its compact width from `md`.

Checks: `tsc --noEmit` 0, `vitest run` 94 files / 1454 tests, `npm run build` 0.
Seven new tests in `finance-phone-layout.test.tsx`, four of them by rendering the
real component. One of my own tests failed first and the rule was wrong, not the
test: with only amount columns it filled a second amount slot with the next
figure. No existing test changed.

Still open: the QuickBooks hand-off produces the import payload rather than calling
the API (no credentials here), and there is no period close, no generated BIR form
layout and no filing channel - as recorded in Round 1. The phone layout is proved
by tests and the build, not by a real phone, which needs a signed-in church
session.

### Same round - one fund picker, one account picker

Brief section 8 asks for shared account and fund selectors and warns against
visually different versions of the same component. The fund list was hand-written
three times in `finance-dialogs.tsx` and the account list twice, so any change to
how a fund reads would have landed on one screen and missed the others.

Both are now `FundSelect` and `AccountSelect` in `finance-ui.tsx`, and all five
copies are gone. The one real difference is kept on purpose: a transfer's sending
list shows each door's balance (`showBalance`), because that is what tells a
treasurer whether the money is there to move, while the receiving list stays plain.

Checks after this change: `tsc --noEmit` 0, `vitest run` 95 files / 1460 tests,
`npm run build` 0. Six new tests in `finance-selects.test.tsx` hold the pickers to
the list they show and the id they report back.

Known gap, not papered over: the expense form's receipt field is a URL box, not an
upload area, so brief section 5's "proper attachment upload areas" and section 8's
"attachment previews" are still unmet. That needs a church-scoped file upload path
before it can be done honestly.

---

## Round 7 — the receipt is now a file, not a link

Closes the gap Round 6 recorded by name. The bucket, the folder list and the file
rules were all already there; what was missing was a finance door onto them.

### Found before writing anything

- `src/lib/storage-rules.ts` already lists **`financial-documents`** as a church
  folder, accepts CSV, PDF and the three image types, and holds an **8 MB** limit.
  So no new storage rule and no new category were needed.
- `src/api/events.server.ts:131` is the proven pattern for a church upload: decode
  the base64 body, run `uploadProblem`, build the key with `churchObjectKey`, then
  `putObject` and return `publicObjectUrl`.
- `churchRefSchema` is `nullish` on purpose, so the browser never names the church
  it writes into - the guard resolves it from the session. That meant the expense
  dialog needed no new prop.
- Only the expense form carries an attachment, so this is a single duty
  (`finance.expenses` write), not a multi-area permission problem.

### What changed

- **`POST /api/finance/receipt`** in `src/api/finance.server.ts`: guarded by
  `requirePortalAccess(churchId, "finance.expenses", "write")`, storing into the
  church's own `financial-documents` folder. Filing paper behind an expense is an
  expense duty, so it deliberately does **not** need the power to move money.
- **`uploadReceiptFn`** in `finance.functions.ts`, so the screen calls the worker
  the same way every other finance action does.
- **`AttachmentField`** in `finance-ui.tsx` - one shared upload area for every form
  that needs one: a file picker, the picked name while it uploads, an "Open the
  attached file" link once stored, Replace and Remove, and the link box kept
  underneath for anyone whose bill is already in Drive.
- **It refuses early with the server's own sentence.** The screen runs
  `uploadProblem` before sending, so a 40 MB scan is turned away instantly with the
  exact wording the worker would have used instead of travelling to the edge. The
  rule is imported, never copied.
- **The expense drawer now uses it**, with the hint "File the receipt, quotation or
  bill here. It is stored with this church's records." The URL box is not removed -
  it is the fallback under the uploader.

### Checks

`tsc --noEmit` 0, `vitest run` **96 files / 1474 tests**, `npm run build` 0.

`src/test/finance-receipt-upload.test.ts` adds 14: what may be filed (PDF, JPEG,
PNG, CSV, a charset suffix ignored, an empty file refused by name, a 40 MB file
refused on size before its type is trusted, a 5 MB bill allowed where an event
photo would not be), where it lands (the church's own folder, the extension kept
and the name not trusted, two uploads of one name getting different keys, a
sibling church's key refused, a `../` key refused), and the route itself (routed
rather than 404, refused 401 without a session, 400 naming the missing file on an
empty submission).

One test failed first and **the test was wrong, not the code**: a body with the
content type simply left out earns its own correct complaint, so the case now
sends empty strings - the shape a real untouched form submits.

### Still open

- No preview thumbnail of an uploaded image: the field links to the file rather
  than rendering it, because R2 is served as a public URL and a PDF preview needs a
  viewer this project does not have.
- The other forms (offering batch, donation, member giving) carry no attachment
  field at all, so none was added for them.
