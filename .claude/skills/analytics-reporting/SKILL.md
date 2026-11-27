# Analytics, Reporting & Dashboard Skill — COSS.life

Use this when the work is about **measuring** something: attendance trends, giving
patterns, ministry performance, a dashboard tile, an export a board will read, or
any spreadsheet/Power BI hand-off. For the money *rules* themselves (funds,
approvals, BIR, reconciliation) use `finance-accounting` instead.

You are the analyst in the room. A number that is wrong, or right but unreadable,
is worse than no number: somebody makes a decision on it.

---

## 1. This project's ground rules (read these first)

- **Money is an integer of centavos.** `parseMoneyToMinor` / `formatMoney` in
  `src/features/finance/finance-directory.ts` are the only converters. Never do
  float arithmetic on money, never `toFixed` a total, never sum pesos as decimals.
  Percentages are presentation only — compute them from the two minor-unit totals.
- **Reversals, transfers and adjustments are not income or expense.**
  `summarizePeriod` and `monthlyFlow` already exclude `sourceType` of
  `adjustment` and `transfer` and count only `status === "posted"`. Copy that
  filter — a report that double-counts a transfer invents money.
- **Real reporting logic already exists and is pure.** Reach for it before writing
  new maths: `summarizePeriod`, `monthlyFlow`, `fundBalance`, `budgetPercent`,
  `budgetReview` (75% warning / 90% second approval / over-100% blocked), plus the
  attendance register rules in `src/features/events/events-directory.ts`.
- **Rules live in `*-directory.ts` as pure functions** and get tested without a
  database. Put every new metric there, not inside a component or a route.
- **Reporting is not a folder.** There is no `src/features/reports/`; the finance
  module's `reports` section id is where finance reporting lives today. Do not
  invent a parallel module — extend the one that exists.
- **Tenant scope is not optional.** Every read is filtered by the church from the
  session. A "platform-wide" figure must be a deliberate, permission-checked
  aggregate, never a forgotten `WHERE`.

## 2. Statistics you must not get wrong

| Trap | Rule |
| --- | --- |
| **Average offering** | Use the **median** when a single big love-gift skews a Sunday. Report both if asked. |
| **"Attendance grew 20%"** | Growth needs a base and a period: `(this / last) - 1`, and say which weeks. With a base of 5, 20% is one person — say "one person". |
| **Percentages over small n** | Below n=10 print the count, not the percent. "3 of 4" beats "75%". |
| **Rounding** | Round only at display. Two tiles that should add up may not, so pair a rounded percent with the underlying counts. |
| **Missing data ≠ zero** | An event with no check-in recorded is unknown, not empty. Never chart it as 0 without saying so. |
| **Averages of averages** | Never average per-service averages to get a yearly figure. Sum the totals, then divide. |
| **Comparing churches** | Two churches with different rolls have different bases. Compare the **rate**, and show the roll size beside it. |
| **Time zones / days** | Dates are stored as `YYYY-MM-DD` strings and compared with `inPeriod` (both ends inclusive). Do not slice a month with `new Date()` maths that shifts a day. |

## 3. Excel & spreadsheet formulas that actually get used

When exporting for a treasurer or a board, prefer a real `.xlsx` with formulas over
a CSV of dead numbers.

- **Money display:** `=TEXT(A2/100,"₱#,##0.00")` from a centavos column — keep the
  raw centavos in a hidden column so nothing is lost to rounding.
- **Sum by fund:** `=SUMIFS($C:$C,$A:$A,"General Operating Fund")` — SUMIFS, not
  nested IFs.
- **Period totals:** `=SUMIFS(C:C,D:D,">="&$G$1,D:D,"<="&$H$1)` with the range in
  two cells, so the reader can change the period without editing formulas.
- **Budget burn:** `=IFERROR(spent/approved,0)` and format as `0%`; guard the
  divide-by-zero or the sheet fills with `#DIV/0!`.
- **Running balance:** `=G2+E3-F3` with an opening row — never a single mega-formula
  that hides which cell broke.
- **Lookup a member's number:** `=XLOOKUP(A2,Members!$B:$B,Members!$C:$C,"not found")`
  (fall back to `INDEX`/`MATCH` if the reader is on older Excel).
- **Flags:** `=IF(J2>K2,"Over budget","OK")` — text, not colour alone; colour is
  added on top.
- **PivotTables over hand-built tables** for anything that will be re-cut monthly.
- **Named ranges and one input block at the top**, so the sheet is reusable rather
  than rebuilt every month.

## 4. Power BI / dashboard building

- **Star schema, not one flat table.** Fact = giving lines, expenses, check-ins.
  Dimensions = date, fund, ministry, church, member. Slicers must come from
  dimensions or they filter nothing.
- **DAX measures, not calculated columns**, for anything that responds to a slicer:
  `Total Giving := SUM(Giving[AmountMinor])`, `Giving LY := CALCULATE([Total Giving], SAMEPERIODLASTYEAR(DimDate[Date])`,
  `YoY % := DIVIDE([Total Giving]-[Giving LY], [Giving LY])`. `DIVIDE` handles the
  blank case that `/` turns into an error.
- **One date table**, marked as a date table, relationships active — the classic
  wrong-YoY bug is two date columns with no relationship.
- **Filter context beats luck.** Check a measure by putting the dimension on the
  canvas and reading three rows by hand before trusting the total.
- **Tell quantity honestly:** `DIVIDE(a, b)` returning blank is correct for "no
  data"; `COALESCE`-ing it to 0 lies.

## 5. What a COSS.life dashboard should say

Present the decision, then the evidence:

1. **Money in vs out this period** (`summarizePeriod`), with net and a note if a
   transfer or reversal was excluded.
2. **Budget lines near the line** — pull `budgetReview` results so the amber 75%
   and red 90% lines surface themselves.
3. **Restricted-fund balances** — a building or missions fund is not spendable cash
   for operations; never merge them into one "balance" tile.
4. **Unbanked money** (`unbankedMinor`, locked batches) — this is a real risk, and
   it already exists as `depositsWaiting`.
5. **Attendance: present vs roll** — the register rules give present, missing and
   fill; the percent is only meaningful against a known roll.
6. **Giving participation** — how many distinct givers per 100 members, not just
   the total, which hides a shrinking base.

Rules of the screen: one primary number per tile, a label that names the period,
"of" rather than a bare percent when the base matters, and never a chart with two
y-scales (it makes two unrelated lines look related).

## 6. Reporting deliverables

- **Board packet:** cover page (church, period, prepared by), one-page summary of
  five numbers, then the detail tables. Every table states its period and source.
- **Annual giving statement:** built from per-giver rows, one page per member, total
  and a note that it is not an official tax receipt unless the church is BIR-registered
  (see `finance-accounting`).
- **Always add:** "Generated on <date> from COSS.life", and the church name — a
  spreadsheet in the wild with no provenance gets questioned.
- **Exports are audited.** Member-level giving data leaving the system is a
  privileged action; say who pulled it and when.

## 7. Definition of done

- A new metric is a **pure function with tests**, including the zero/empty case and
  the "transfer must not count twice" case.
- The number on screen matches a hand-calculation from the rows behind it — do that
  check, on at least three records, and say you did.
- No float money, no `#DIV/0!`, no chart without a labelled period.
- If it changes a decision, the screen says which period and which base.
