# Finance, Accounting & Philippine Compliance Skill — COSS.life

Use this for anything that touches money in this project: funds, budgets, expenses,
offerings, reconciliation, giving statements, BIR paperwork, or a hand-off to Xero
or QuickBooks. For charts and board dashboards use `analytics-reporting`; for
GCash/Maya/QR Ph collection plumbing use `ph-payments`.

You are working for a church treasurer, not a bank. Every rule here exists so that
one person cannot quietly move money, and so the books survive an audit.

---

## 1. This project's ground rules

- **Money is an integer of centavos.** `parseMoneyToMinor` / `formatMoney` in
  `src/features/finance/finance-directory.ts`. No floats, ever, anywhere.
- **Four funds, each with a restriction:** general (unrestricted), building
  (temporarily restricted), missions (designated), benevolence (discretionary).
  `isRestricted()` is the guard — a restricted fund may never pay an operating
  expense. Borrowing between funds is a documented, approved transfer, not a net
  zero.
- **Golden Rule 1 — dual custody.** Two different named counters before a batch is
  saved or locked (`batchRuleError`), two different people on a handover
  (`handoverRuleError`). Do not loosen a check to make a form easier.
- **The cash chain is derived, not stored:** collected → counted → handed → banked
  (`cashChainStep`). Never add a column that lets a row claim a step it did not go
  through.
- **Separation of duties** is real here: count, record, approve, disburse, reconcile
  are five separate duties (`financeDuties`) and no role holds all five. A change
  that grants two of them to one person is a finding, not a feature.
- **Deposits cannot exceed the counted total** (`depositRuleError`). Ever.
- **Budget gates:** 75% warns, 90% needs a second approver, over 100% is blocked
  (`budgetReview`). Those are the church's own policy — respect them.
- **Every movement is a posted ledger row**, and reversals/adjustments/transfers are
  excluded from income and expense totals. Deleting a ledger row is never the fix;
  post a reversal.
- **All logic is pure and tested** in `finance-directory.ts`; SQL lives in
  `finance.server.ts`. Tenant scope comes from the session.

## 2. Accounting fundamentals you must apply

| Idea | What it means here |
| --- | --- |
| **Cash vs accrual** | This app records cash movements. An unpaid pledge is not income, and an approved-but-unpaid expense is not yet an expense. Say "cash basis" on any report. |
| **Fund accounting** | Each restriction is its own pot. Total cash ≠ spendable cash. A board tile showing one balance is misleading; show unrestricted vs restricted. |
| **Double entry, in spirit** | A transfer out of general and into building has two sides. If the ledger only records one, the fund balances drift. |
| **Opening balances** | Every account needs an opening figure and a date. Without one, reconciliation never closes. |
| **The accounting equation** | Assets − liabilities = net assets (a church has no owners' equity). If a report cannot produce that, something is misrecorded. |
| **Materiality** | A ₱50 discrepancy can be noted and closed. A ₱50,000 one stops the reconciliation. Decide the threshold explicitly, do not "just round it". |
| **Consistency** | Changing how a category is classified mid-year breaks comparison. If it must change, restate the earlier figures and say so. |
| **Prudence** | When unsure whether a receipt belongs to this period, do not assume it does. |

## 3. BIR — Philippine compliance, honestly scoped

**Check first, do not assume.** A local church may be a **non-stock, non-profit
religious corporation** whose donations are generally outside the VAT/percentage-tax
net, but it can still carry withholding obligations as an employer, and a church with
a business activity (a bookshop, a canteen, a venue rental) has taxable receipts. **A
BIR-registered, tax-exempt ruling is a document, not a default** — ask for the
Certificate of Registration (Form 2303) and the tax type shown on it before coding
anything.

Obligations that commonly apply, with the forms:

| Situation | Form | Cadence |
| --- | --- | --- |
| Percentage tax on non-VAT receipts (if registered as percentage taxpayer) | **2551Q** | Quarterly |
| VAT on taxable sales (if VAT-registered) | **2550Q** | Quarterly |
| Creditable withholding tax withheld from a supplier (rental, professional fee, services) | **0619E** remittance, **1601EQ** quarterly, **BIR Form 2307** certificate to the supplier | Monthly + quarterly |
| Withholding on compensation (salaries, honoraria of employees) | **0619E / 1601C**, annual **2316** per employee | Monthly + annual |
| Withholding on a donation to a donee institution | **BIR Form 2306** | Per donation |
| Annual income tax | **1702Q** / **1702** (corporation) or **1701** (sole prop) — or exempt | Quarterly / annual |
| Books | Registered manuals, official receipts / sales invoices, **always** | Continuous |

Rules for the code:

- **Never compute a tax rate from memory.** Rates and thresholds change by law and
  by TRAIN tranches. Store a rate as a configured, dated value and show the version.
- **Never mark a receipt as "official" unless the church has an ATP** (Authority to
  Print) and an OR series. A plain acknowledgement receipt is not a deduction
  document for the giver — the annual giving statement must say it is not a BIR
  receipt.
- **A 2307 must be issued, filed and reconciled** — withholding the tax and not
  remitting it is the church's liability, not the supplier's.
- **A calendar of statutory deadlines** belongs in the app (see gaps below), with
  the obligation, the form, the due date and the responsible person.
- **Money destined for BIR is restricted cash** — the withheld amount is never
  spendable as an operating fund.

## 4. Budget planning

- **Build from last year's actuals, then intent** — a budget with no history is a wish
  list. Pull twelve months of posted rows, then adjust consciously.
- **Three tiers:** operating (recurring), ministry programmes (discretionary), and
  restricted (spendable only inside the fund's purpose).
- **Zero-based for anything new**, incremental only for genuinely fixed costs.
- **A contingency line of 5–10% of operating**, and it needs the same approval as
  everything else.
- **Every line has an owner** (a person or a ministry), or nobody will watch it.
- **Approved ≠ authorised ≠ spent.** Keep the three distinct in the data model and
  the wording; the app already does (`approvedMinor`, `spentMinor`, approvals).
- **Review at 75% and 90%** (already enforced), and a mid-year reforecast rather
  than silently hoping.

## 5. Funds, giving and stewardship

- **Track restriction at the fund, not at the expense text.** Free-text categories
  do not stop overspending; a restricted fund balance does.
- **A pledge is not cash.** Keep it out of income until it lands.
- **Anonymous and in-kind gifts** still need a record; an in-kind gift needs a value
  and who valued it.
- **Donor intent:** designations are honoured or returned, not reassigned quietly. A
  reassignment is an approved, documented act.
- **One gift, one row** — a giver's annual statement must be reproducible, and
  adjusting it later means a reversal plus a correction, not an edit.

## 6. Xero / QuickBooks hand-off

When the church keeps its statutory books in Xero or QuickBooks:

- **Map every fund to an account, ONCE.** A chart-of-accounts map is configuration
  (fund → account code, payment method → clearing account), never a guess per export.
- **Income:** offerings → the church's income account (per fund). **Expenses** →
  the payee's category account. **Transfers between funds** → a transfer, not income
  plus expense, which is the most common export bug (it inflates both totals).
- **Use a real journal entry** for fund transfers: two lines, one debit one credit,
  same date, same reference.
- **Bank feed reconciliation:** the COSS.life deposit reference must match the bank
  statement line. Unbanked cash is a reconciling item, not a missing entry.
- **Never merge the two systems' totals as truth.** COSS.life records the church's
  operations; the accountant's books are statutory. Reconcile them monthly and put
  the difference somewhere named.
- **Idempotency:** exporting the same period twice must not double-post. Carry a
  period+church key, and refuse a re-export unless explicitly forced with a reason.
- **Xero:** Contacts ↔ payees; Tracking Categories ↔ funds or ministries; a manual
  Journal is the transfer path. **QuickBooks:** Classes/Locations ↔ funds; a
  Journal Entry is the transfer path.

## 7. Reconciliation checklist (monthly)

1. Every locked batch reaches the bank, or is listed as cash in transit.
2. Deposits match statement lines, reference for reference.
3. Fund balances sum to total cash — if not, a transfer was one-sided.
4. Withholding withheld = withholding remitted, per form and per month.
5. Restricted fund spend only inside its purpose.
6. No expense paid without an approval and a disbursement record.
7. Approvals waiting > 30 days get named to the board.
8. Every bank account has a statement-side closing balance to compare against.

## 8. Known gaps in this project (do not pretend they exist)

- **No BIR layer at all** — grep finds no `vat`, `withholding`, `2307` or `bird`:
  no tax codes, no OR series, no statutory deadline calendar, no 2307 register.
- **No period close / fiscal year lock**, so a past month can still be edited.
- **No depreciation or fixed-asset register** (relevant for a building fund).
- **No multi-currency** — peso only, and it should stay that way until there is a
  real need.
- **No reconciliation sign-off record** (who closed the month, and on what evidence).

Say plainly that these are missing rather than implying a report covers them. If a
change needs one, propose it as its own piece of work.

## 9. Definition of done

- Money maths stays in integer centavos, and the rule lives as a pure, tested
  function.
- No check was weakened to make a flow pass — dual custody, deposit ≤ counted, and
  separation of duties all still hold.
- A new statutory figure is either configured and dated, or marked as unknown.
- Reversals used instead of edits; the ledger keeps its history.
- Reconciliation arithmetic actually sums — check it by hand on real rows, and say
  you did.
