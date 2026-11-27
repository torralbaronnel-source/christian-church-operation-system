# Finance goal brief — simple church finance, automated accounting

Read this file first, then the finance module, before writing any code.

## The product rule

**Simple for the treasurer. Complete behind the scenes.**

The people using this are treasurers, deacons, finance officers, pastors and
auditors. Most are not accountants. They must never need to understand debits,
credits, journal entries or accounting standards to record what happened.

COSS.LIFE records. COSS.LIFE calculates. The church reviews. The system
prepares the reports and the compliance documents.

## What already exists — build on it, do not rebuild it

The double-entry engine is already here and already posting. Read these before
anything else:

| What | Where |
| --- | --- |
| Chart of accounts (28 accounts, 1010–5090), posting rules, BIR periods, QuickBooks payload | `src/features/finance/ledger-directory.ts` |
| Seeding, journal posting from existing records, statements, export | `src/features/finance/ledger.server.ts` |
| Accounting panel (statements, chart, journal, compliance) | `src/features/finance/AccountingPanel.tsx` |
| Money in centavos, `PHP` constant, peso formatting | `src/features/finance/finance-directory.ts` |
| Existing offerings, gifts, expenses, funds, budgets | `src/features/finance/finance.server.ts` |
| Tables: `journal_entries`, `journal_lines`, `tax_codes`, `bir_documents`, `bir_filings`, `quickbooks_exports`, `ledger_accounts` | `src/lib/schema.ts` |
| Taxpayer fields already on `churches`: `bir_registered_name`, `bir_tin`, `bir_rdo_code`, `bir_exemption_basis` | `src/lib/schema.ts` |

Posting is derived from the existing records: locking an offering batch,
recording a gift and disbursing an expense each post a balanced entry, and a
transfer posts as **one** entry, never income plus expense. Keep it that way.

## The five workflows to finish

1. **Record Money Received** — tithes, offerings, donations, missions, building,
   other income. Batch or single, anonymous allowed, optional donor, fund
   allocation, attachment.
2. **Record Money Spent** — utilities, salaries, transport, supplies,
   maintenance, ministry, outreach, benevolence, other. Payee, payment method,
   fund allocation, receipt attachment, approval.
3. **Manage Church Money** — cash and bank accounts, funds, transfers, live
   balances.
4. **View Financial Reports** — income, expenses, balances, budgets, plus the
   statements the engine already produces.
5. **Tax & Compliance Center** — the forms this church is actually registered
   for, the calculations, the filing package and the deadlines.

Ordinary screens ask plain questions: when, what for, how much, to whom, which
fund, how paid, is there a receipt. Debit and credit appear only behind an
advanced view for authorised finance people.

## Controls

Draft → submitted → approved → posted. Reversal instead of deletion once
posted. Receipt attachments, references, audit trail, configurable limits and
dual approval above a threshold.

## Tax and BIR — the careful part

**A church is never assumed exempt, and a form is never enabled by default.**
Obligations come from the church's recorded registration, and the screen must
say plainly when a church's classification has not been recorded yet.

- Applicable forms are examples only: 1601-C, 0619-E, 1601-EQ, 1604-CF, 1604-E,
  2307, 1702-EX, 1702-MX. Each carries its period, its rate, its source and its
  effective date, versioned and traceable.
- Collect from records the church already has: payroll compensation and
  withholding, supplier payments with TIN and nature of payment, certificates.
- The workflow is: collect → identify → calculate → validate missing
  information → draft form → schedules and certificates → **authorised review**
  → approve package → export → record filing and payment evidence.
- **A generated PDF is not a filed return.** Filing needs a date, a
  confirmation reference, payment reference, reviewer and approver.
- The filing calendar shows due this week, overdue, awaiting review, ready,
  filed and payment status.

## The legal entity — model both arrangements

Today the taxpayer sits on the **church** (`bir_tin` and friends). An
`organizations` row carries governance but no registration. Both real
arrangements must work:

- a church registered in its own right — its own TIN and books;
- a congregation under a mother organisation — the **mother's** TIN, RDO and
  filing obligations, with the local church holding no registration of its own.

So a church's effective registration is its own when recorded, otherwise
inherited from its organisation. Never invent a TIN; when neither level has one,
say so and stop the form.

## Boundaries

COSS.LIFE automates bookkeeping, calculation, preparation, validation and
reminders. It does not replace professional tax judgement. Tax applicability
comes from verified registration and current rules; calculations are versioned;
authorised people review before anything is declared or filed.

## Technical rules for this work

- Keep the existing architecture: Hono routes in `src/api/finance.server.ts`,
  Turso via Drizzle, tenant guard re-derived from the session, existing
  permissions. Do not invent a new permission.
- Any schema change ships as `db/changes/*.sql` applied through
  `scripts/apply-change.mjs`, paired with a `src/lib/schema.ts` entry.
- Money stays whole centavos. No floating point.
- Pure rules in `*-directory.ts`, database work in `*-server.ts`, transport in
  `src/api/`, screens in `src/features/finance/`.
- Atomic posting, server-side validation, idempotency (one export per month).
- Do not duplicate what already exists.
