import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import { getActivityDb, getDb } from "@/lib/db.server";
import {
  auditLogs,
  birDocumentSeries,
  birFilings,
  churches,
  expenses,
  financeAccounts,
  financeTransactions,
  funds,
  journalEntries,
  journalLines,
  ledgerAccounts,
  organizations,
  qbExportBatches,
  taxCodes,
} from "@/lib/schema";
import { chooseChurchMessage, missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import { writeAudit, type AuditWrite } from "@/features/audit-log/audit.server";
import type { LedgerHistoryEntry } from "./finance-directory";
import {
  accountClassOfQbType,
  balanceSheet,
  birFormByCode,
  birPeriodFor,
  birPeriodsForYear,
  birReadiness,
  birForms,
  daysUntilDue,
  defaultChartOfAccounts,
  effectiveRegistration,
  exportBatchError,
  exportPeriodKey,
  filingEvidenceError,
  incomeStatement,
  journalEntryError,
  normalSideOf,
  postingForDocument,
  qbJournalEntryPayload,
  readinessScore,
  seedTaxCodes,
  trialBalance,
  yearToDateRange,
  type AccountClass,
  type BirDocumentKind,
  type DraftLine,
  type JournalEntryRecord,
  type JournalLineRecord,
  type LedgerAccountRecord,
  type LedgerView,
  type PostableDocument,
  type QbAccountType,
  type QbJournalEntry,
  type ReadinessItem,
  type StatementRow,
} from "./ledger-directory";

// Server-only work for the accounting core: seeding the chart of accounts,
// posting balanced journal entries from the records the church already keeps,
// and closing a month into a QuickBooks file.
//
// The important property this file protects: the church's existing finance
// modules are the source of truth for what happened. Nothing here changes an
// offering, a donation or an expense. It reads them and posts the double-entry
// consequence, once, keyed by the record it came from — so running it twice
// posts nothing twice.

export type LedgerResult<T> =
  | { ok: true; data: T; warning?: string }
  | { ok: false; error: string };

const BIR_STATUTORY_NOTE =
  "Due dates and rates here are configuration, not legal advice. Confirm the stagger for your eFPS group and your exemption with your RDO before filing.";

function fail(error: unknown, fallback: string): { ok: false; error: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (/Enter an amount|required|must be|only a|already|cannot|needs|not in this church|does not balance/.test(message)) {
    return { ok: false, error: message };
  }
  return { ok: false, error: fallback };
}

async function requireChurchId(churchId?: string | null): Promise<{ id: string } | { error: string }> {
  const { church, notFound, ambiguous } = await resolveTenant(churchId);
  if (notFound) return { error: otherChurchMessage };
  if (ambiguous) return { error: chooseChurchMessage };
  if (!church) return { error: missingChurchMessage };
  return { id: church.id };
}

async function audit(input: AuditWrite): Promise<string | undefined> {
  try {
    await writeAudit(input);
    return undefined;
  } catch {
    return "The record was saved, but the audit trail entry failed.";
  }
}

/* ───────────────────────────────────────────────────────── seed setup ──── */

/**
 * Give a church its chart of accounts and its starting tax codes.
 *
 * Idempotent on purpose: it is called before any read that needs the chart, so
 * a church created before this feature existed gets one the first time anybody
 * opens the books. Insert conflicts are ignored, so a church that has edited
 * its chart keeps its edits.
 */
export async function ensureLedgerSetup(churchId: string): Promise<void> {
  const db = await getDb();
  const slug = churchId.slice(-6);

  const rows = defaultChartOfAccounts.map((account) => {
    const accountClass: AccountClass = accountClassOfQbType(account.qbType);
    const fundKind = account.fundKind;
    return {
      id: `lac_${slug}_${account.code}`,
      churchId,
      code: account.code,
      name: account.name,
      accountClass,
      qbType: account.qbType satisfies QbAccountType,
      normalSide: normalSideOf(accountClass),
      fundKind,
    };
  });

  // Fund-linked net asset accounts point at the church's real fund rows.
  const fundRows = await db
    .select({ id: funds.id, kind: funds.kind })
    .from(funds)
    .where(eq(funds.churchId, churchId));
  const fundIdByKind = new Map(fundRows.map((fund) => [fund.kind, fund.id]));

  await db
    .insert(ledgerAccounts)
    .values(
      rows.map((row) => ({
        id: row.id,
        churchId,
        code: row.code,
        name: row.name,
        accountClass: row.accountClass,
        qbType: row.qbType,
        normalSide: row.normalSide,
        fundId: row.fundKind ? (fundIdByKind.get(row.fundKind) ?? null) : null,
      })),
    )
    .onConflictDoNothing();

  await db
    .insert(taxCodes)
    .values(
      seedTaxCodes.map((code) => ({
        id: `tax_${slug}_${code.code}`,
        churchId,
        code: code.code,
        name: code.name,
        kind: code.kind,
        rateBp: code.rateBp,
        birForm: code.birForm,
        effectiveFrom: code.effectiveFrom,
        source: code.source,
      })),
    )
    .onConflictDoNothing();

  await db
    .insert(birDocumentSeries)
    .values({
      id: `bds_${slug}_or`,
      churchId,
      documentKind: "official-receipt",
      prefix: "",
      nextNumber: 1,
      isActive: false,
    })
    .onConflictDoNothing();
}

/* ────────────────────────────────────────────────────────────── reads ─── */

function toAccountRecord(row: typeof ledgerAccounts.$inferSelect, fundKind?: string): LedgerAccountRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    accountClass: row.accountClass as AccountClass,
    qbType: row.qbType as QbAccountType,
    normalSide: row.normalSide === "credit" ? "credit" : "debit",
    fundId: row.fundId ?? undefined,
    fundKind,
    qbAccountId: row.qbAccountId ?? undefined,
    isActive: Boolean(row.isActive),
  };
}

export type LedgerSnapshot = LedgerView;

/**
 * Everything the accounting screen needs, in one read.
 *
 * The income statement covers the fiscal year to date; the balance sheet is
 * cumulative, because assets and liabilities do not restart in January.
 */
export async function loadLedger(
  churchId?: string | null,
  options?: { year?: number; throughMonth?: number },
): Promise<LedgerResult<LedgerSnapshot>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const id = gate.id;
    await ensureLedgerSetup(id);

    const db = await getDb();
    const [church] = await db
      .select({
        name: churches.name,
        organizationId: churches.organizationId,
        birRegisteredName: churches.birRegisteredName,
        birTin: churches.birTin,
        birRdoCode: churches.birRdoCode,
        birExemptionBasis: churches.birExemptionBasis,
      })
      .from(churches)
      .where(eq(churches.id, id))
      .limit(1);
    if (!church) return { ok: false, error: otherChurchMessage };

    // The taxpayer need not be the local church: a congregation under a mother
    // organization is registered under the mother's TIN. `effectiveRegistration`
    // decides which level governs and never mixes the two.
    const organization = church.organizationId
      ? (
          await db
            .select({
              registeredName: organizations.birRegisteredName,
              tin: organizations.birTin,
              rdoCode: organizations.birRdoCode,
              exemptionBasis: organizations.birExemptionBasis,
            })
            .from(organizations)
            .where(eq(organizations.id, church.organizationId))
            .limit(1)
        )[0]
      : undefined;
    const registration = effectiveRegistration(
      {
        registeredName: church.birRegisteredName,
        tin: church.birTin,
        rdoCode: church.birRdoCode,
        exemptionBasis: church.birExemptionBasis,
      },
      organization,
    );

    const year = options?.year ?? new Date().getUTCFullYear();
    const month = options?.throughMonth ?? new Date().getUTCMonth() + 1;
    const range = yearToDateRange(year, month);

    const [accountRows, fundRows, entryRows, lineRows, taxRows, seriesRows, filingRows, exportRows] = await Promise.all([
      db.select().from(ledgerAccounts).where(eq(ledgerAccounts.churchId, id)).orderBy(asc(ledgerAccounts.code)),
      db.select({ id: funds.id, kind: funds.kind }).from(funds).where(eq(funds.churchId, id)),
      db
        .select()
        .from(journalEntries)
        .where(and(eq(journalEntries.churchId, id), lte(journalEntries.entryDate, range.end)))
        .orderBy(asc(journalEntries.entryDate), asc(journalEntries.entryNo)),
      db
        .select()
        .from(journalLines)
        .where(eq(journalLines.churchId, id))
        .orderBy(asc(journalLines.entryId), asc(journalLines.debitMinor)),
      db.select().from(taxCodes).where(eq(taxCodes.churchId, id)).orderBy(asc(taxCodes.code)),
      db.select().from(birDocumentSeries).where(eq(birDocumentSeries.churchId, id)),
      db.select().from(birFilings).where(eq(birFilings.churchId, id)).orderBy(asc(birFilings.dueDate)),
      db.select().from(qbExportBatches).where(eq(qbExportBatches.churchId, id)).orderBy(asc(qbExportBatches.periodKey)),
    ]);

    const fundKindById = new Map(fundRows.map((fund) => [fund.id, fund.kind]));
    const accounts = accountRows.map((row) => toAccountRecord(row, row.fundId ? fundKindById.get(row.fundId) : undefined));
    const accountById = new Map(accounts.map((account) => [account.id, account]));

    const postedEntryIds = new Set(entryRows.filter((entry) => entry.status === "posted").map((entry) => entry.id));
    const allLines: JournalLineRecord[] = lineRows
      .filter((line) => postedEntryIds.has(line.entryId))
      .map((line) => {
        const account = accountById.get(line.accountId);
        return {
          id: line.id,
          entryId: line.entryId,
          accountId: line.accountId,
          accountCode: account?.code ?? "",
          accountName: account?.name ?? "",
          fundId: line.fundId ?? undefined,
          debitMinor: line.debitMinor,
          creditMinor: line.creditMinor,
          memo: line.memo ?? undefined,
        };
      });

    // The income statement is year to date: a January gift does not count
    // again in March. The balance sheet is everything up to the same day.
    const entryDateById = new Map(entryRows.map((entry) => [entry.id, entry.entryDate]));
    const ytdLines = allLines.filter((line) => {
      const day = entryDateById.get(line.entryId) ?? "";
      return day >= range.start && day <= range.end;
    });

    const tb = trialBalance(accounts, ytdLines);
    const pnl = incomeStatement(accounts, ytdLines);
    const bs = balanceSheet(accounts, allLines);

    const linesByEntry = new Map<string, JournalLineRecord[]>();
    for (const line of allLines) {
      const bucket = linesByEntry.get(line.entryId) ?? [];
      bucket.push(line);
      linesByEntry.set(line.entryId, bucket);
    }

    const entries = entryRows.map((entry) => ({
      id: entry.id,
      entryNo: entry.entryNo,
      entryDate: entry.entryDate,
      memo: entry.memo ?? undefined,
      sourceType: entry.sourceType ?? undefined,
      sourceId: entry.sourceId ?? undefined,
      status: entry.status === "void" ? ("void" as const) : ("posted" as const),
      taxCodeId: entry.taxCodeId ?? undefined,
      documentKind: entry.documentKind ?? undefined,
      documentNo: entry.documentNo ?? undefined,
      vatableMinor: entry.vatableMinor,
      vatAmountMinor: entry.vatAmountMinor,
      vatExemptMinor: entry.vatExemptMinor,
      zeroRatedMinor: entry.zeroRatedMinor,
      qbExportId: entry.qbExportId ?? undefined,
      lines: linesByEntry.get(entry.id) ?? [],
    }));

    const storedFiling = new Map(filingRows.map((row) => [`${row.formCode}|${row.periodLabel}`, row]));
    const calendar: LedgerSnapshot["filings"] = [];
    for (const form of birForms) {
      for (const period of birPeriodsForYear(form.code, year)) {
        const stored = storedFiling.get(`${form.code}|${period.label}`);
        calendar.push({
          id: stored?.id ?? `${form.code}|${period.label}`,
          formCode: form.code,
          formName: form.name,
          periodLabel: period.label,
          periodStart: period.start,
          periodEnd: period.end,
          dueDate: stored?.dueDate ?? period.dueDate,
          status: stored?.status ?? "open",
          amountMinor: stored?.amountMinor ?? 0,
          daysUntilDue: daysUntilDue(stored?.dueDate ?? period.dueDate),
        });
      }
    }

    const overdue = calendar.filter((row) => row.status === "open" && row.daysUntilDue < 0).length;
    const open = calendar.filter((row) => row.status === "open").length;
    const readiness = birReadiness({
      registeredName: registration.registeredName,
      tin: registration.tin,
      rdoCode: registration.rdoCode,
      exemptionBasis: registration.exemptionBasis,
      taxCodeCount: taxRows.length,
      taxCodesWithSource: taxRows.filter((row) => Boolean(row.source?.trim())).length,
      officialSeriesReady: seriesRows.some((row) => Boolean(row.atpNo?.trim()) && Boolean(row.isActive)),
      ledgerBalanced: bs.balanced && pnl.balanced,
      journalEntryCount: entries.filter((entry) => entry.status === "posted").length,
      openFilings: open,
      overdueFilings: overdue,
      lastExportPeriod: exportRows.filter((row) => row.status !== "draft").at(-1)?.periodKey ?? null,
    });

    return {
      ok: true,
      data: {
        churchId: id,
        churchName: church.name,
        registration,
        fiscalYear: year,
        accounts,
        entries,
        statements: {
          trialBalance: tb.map((row) => ({ code: row.code, name: row.name, debitMinor: row.debitMinor, creditMinor: row.creditMinor })),
          income: pnl.income,
          expenses: pnl.expenses,
          totalIncomeMinor: pnl.totalIncomeMinor,
          totalExpenseMinor: pnl.totalExpenseMinor,
          netMinor: pnl.netMinor,
          assets: bs.assets,
          liabilities: bs.liabilities,
          equity: bs.equity,
          totalAssetsMinor: bs.totalAssetsMinor,
          totalLiabilitiesMinor: bs.totalLiabilitiesMinor,
          totalEquityMinor: bs.totalEquityMinor,
          balanced: bs.balanced,
        },
        taxCodes: taxRows.map((row) => ({
          id: row.id,
          code: row.code,
          name: row.name,
          kind: row.kind,
          rateBp: row.rateBp,
          birForm: row.birForm ?? null,
          effectiveFrom: row.effectiveFrom,
          source: row.source ?? null,
        })),
        series: seriesRows.map((row) => ({
          id: row.id,
          documentKind: row.documentKind as BirDocumentKind,
          atpNo: row.atpNo ?? null,
          prefix: row.prefix,
          nextNumber: row.nextNumber,
          padding: row.padding,
          isActive: Boolean(row.isActive),
        })),
        filings: calendar,
        exports: exportRows.map((row) => ({
          id: row.id,
          periodKey: row.periodKey,
          status: row.status,
          entryCount: row.entryCount,
          totalDebitMinor: row.totalDebitMinor,
          exportedAt: row.exportedAt ?? null,
        })),
        identity: {
          registeredName: church.birRegisteredName ?? null,
          tin: church.birTin ?? null,
          rdoCode: church.birRdoCode ?? null,
          exemptionBasis: church.birExemptionBasis ?? null,
        },
        readiness,
        readinessScore: readinessScore(readiness),
        statutoryNote: BIR_STATUTORY_NOTE,
      },
    };
  } catch (error) {
    return fail(error, "Could not read the accounting books.");
  }
}

/* ─────────────────────────────────────────────────── posting the books ── */

export type PostingSummary = {
  posted: number;
  alreadyPosted: number;
  skipped: { source: string; reason: string }[];
};

/**
 * Post every existing finance record that has no journal entry yet.
 *
 * This is the bridge that makes the whole module QuickBooks-like without
 * rewriting the cash modules: the offering batch, the donation and the expense
 * stay exactly where they are, and this step books their double-entry
 * consequence once. Idempotent by `sourceId`, so running it on every visit is
 * safe — the second run finds everything already posted and writes nothing.
 */
export async function postFinanceDocuments(
  churchId?: string | null,
  options?: { through?: string },
): Promise<LedgerResult<PostingSummary>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const id = gate.id;
    await ensureLedgerSetup(id);

    const db = await getDb();
    const accountRows = await db.select().from(ledgerAccounts).where(eq(ledgerAccounts.churchId, id));
    const codeByAccountId = new Map(accountRows.map((row) => [row.id, row.code]));
    const accountByCode = new Map(accountRows.map((row) => [row.code, row]));
    const knownCodes = accountRows.map((row) => row.code);

    const fundRows = await db.select({ id: funds.id, kind: funds.kind }).from(funds).where(eq(funds.churchId, id));
    const fundKindById = new Map(fundRows.map((row) => [row.id, row.kind]));

    const accountRowsForCash = await db
      .select({ id: financeAccounts.id, kind: financeAccounts.kind })
      .from(financeAccounts)
      .where(eq(financeAccounts.churchId, id));
    const accountKindById = new Map(accountRowsForCash.map((row) => [row.id, row.kind]));

    const expenseRows = await db
      .select({ id: expenses.id, category: expenses.category })
      .from(expenses)
      .where(eq(expenses.churchId, id));
    const expenseCategoryById = new Map(expenseRows.map((row) => [row.id, row.category]));

    const through = options?.through ?? new Date().toISOString().slice(0, 10);
    const txnRows = await db
      .select()
      .from(financeTransactions)
      .where(and(eq(financeTransactions.churchId, id), lte(financeTransactions.occurredAt, `${through}T23:59:59.999Z`), eq(financeTransactions.status, "posted")))
      .orderBy(asc(financeTransactions.occurredAt));

    const existing = await db
      .select({ sourceId: journalEntries.sourceId, sourceType: journalEntries.sourceType })
      .from(journalEntries)
      .where(eq(journalEntries.churchId, id));
    const posted = new Set(existing.map((row) => row.sourceId).filter((value): value is string => Boolean(value)));

    // A transfer is stored as two rows that share one sourceId. Grouping keeps
    // it one entry instead of an expense plus an income that never happened.
    const documents = new Map<string, PostableDocument & { sourceId: string; entryDate: string; memo: string }>();
    const skipped: { source: string; reason: string }[] = [];

    for (const row of txnRows) {
      const sourceId = row.sourceId ?? row.id;
      const sourceType = row.sourceType ?? "adjustment";
      const key = sourceType === "transfer" ? `transfer:${sourceId}` : `row:${row.id}`;
      const accountKind = row.accountId ? accountKindById.get(row.accountId) : undefined;
      const fundKind = row.fundId ? fundKindById.get(row.fundId) : undefined;

      if (sourceType === "transfer") {
        const current = documents.get(key);
        if (current) {
          if (row.kind === "inflow") current.toAccountKind = accountKind ?? current.toAccountKind;
          continue;
        }
        documents.set(key, {
          sourceType,
          direction: row.kind === "outflow" ? "out" : "in",
          amountMinor: row.amountMinor,
          accountKind,
          toAccountKind: row.kind === "inflow" ? accountKind : undefined,
          fundKind,
          sourceId,
          entryDate: row.occurredAt.slice(0, 10),
          memo: row.memo ?? row.reference,
        });
        continue;
      }

      documents.set(key, {
        sourceType,
        direction: row.kind === "outflow" ? "out" : "in",
        amountMinor: row.amountMinor,
        accountKind,
        fundKind,
        expenseCategory: sourceType === "expense" ? expenseCategoryById.get(sourceId) : undefined,
        sourceId,
        entryDate: row.occurredAt.slice(0, 10),
        memo: row.memo ?? row.reference,
      });
    }

    let counter = existing.length;
    let created = 0;
    const yearCounters = new Map<number, number>();
    const entryRows = await db
      .select({ entryNo: journalEntries.entryNo })
      .from(journalEntries)
      .where(eq(journalEntries.churchId, id));
    for (const row of entryRows) {
      const match = /^JE-(\d{4})-(\d+)$/.exec(row.entryNo);
      if (!match) continue;
      const year = Number(match[1]);
      const number = Number(match[2]);
      yearCounters.set(year, Math.max(yearCounters.get(year) ?? 0, number));
    }

    for (const doc of documents.values()) {
      if (posted.has(doc.sourceId)) continue;
      const lines = postingForDocument(doc);
      if (!lines) {
        skipped.push({ source: doc.sourceId, reason: "This record has no cash or bank account, so it cannot be posted." });
        continue;
      }
      const ruleError = journalEntryError({ lines, entryDate: doc.entryDate, knownAccountCodes: knownCodes });
      if (ruleError) {
        skipped.push({ source: doc.sourceId, reason: ruleError });
        continue;
      }

      const year = Number(doc.entryDate.slice(0, 4));
      const next = (yearCounters.get(year) ?? 0) + 1;
      yearCounters.set(year, next);
      counter += 1;
      const entryId = `je_${id.slice(-6)}_${String(counter).padStart(4, "0")}`;

      await db.insert(journalEntries).values({
        id: entryId,
        churchId: id,
        entryNo: `JE-${year}-${String(next).padStart(4, "0")}`,
        entryDate: doc.entryDate,
        memo: doc.memo,
        sourceType: doc.sourceType,
        sourceId: doc.sourceId,
        status: "posted",
      });

      await db.insert(journalLines).values(
        lines.map((line: DraftLine, index: number) => {
          const account = accountByCode.get(line.accountCode);
          return {
            id: `jl_${id.slice(-6)}_${String(counter).padStart(4, "0")}_${index + 1}`,
            churchId: id,
            entryId,
            accountId: account?.id ?? "",
            fundId: account?.fundId ?? null,
            debitMinor: line.debitMinor,
            creditMinor: line.creditMinor,
            memo: line.memo ?? null,
          };
        }),
      );
      created += 1;
      posted.add(doc.sourceId);
    }

    if (created > 0) {
      const warning = await audit({
        action: "create",
        entity: "journal_entries",
        entityId: id,
        churchId: id,
        summary: `Posted ${created} journal ${created === 1 ? "entry" : "entries"} into the ledger`,
        after: { created: String(created), skipped: String(skipped.length) },
      });
      if (warning) return { ok: true, data: { posted: created, alreadyPosted: posted.size - created, skipped }, warning };
    }

    return { ok: true, data: { posted: created, alreadyPosted: posted.size - created, skipped } };
  } catch (error) {
    return fail(error, "Could not post the records into the ledger.");
  }
}

/* ───────────────────────────────────────────── QuickBooks hand-off ────── */

export type ExportResult = {
  batchId: string;
  periodKey: string;
  status: string;
  entryCount: number;
  totalDebitMinor: number;
  totalCreditMinor: number;
  payload: QbJournalEntry[];
};

/**
 * Close one month into a QuickBooks Online JournalEntry payload.
 *
 * Idempotent per church per period: the unique index on
 * (church_id, period_key) makes a second export of the same month return the
 * batch that already exists. Re-posting a month is the most common way a
 * church's books end up doubled in an accounting system.
 */
export async function exportQuickBooksPeriod(
  churchId: string | null | undefined,
  periodKey: string,
): Promise<LedgerResult<ExportResult>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const id = gate.id;
    if (!/^\d{4}-\d{2}$/.test(periodKey)) return { ok: false, error: "Choose the month to export." };

    await ensureLedgerSetup(id);
    await postFinanceDocuments(id);

    const db = await getDb();
    const accountRows = await db.select().from(ledgerAccounts).where(eq(ledgerAccounts.churchId, id));
    const accountById = new Map(accountRows.map((row) => [row.id, row]));

    const [existing] = await db
      .select()
      .from(qbExportBatches)
      .where(and(eq(qbExportBatches.churchId, id), eq(qbExportBatches.periodKey, periodKey)))
      .limit(1);

    const entryRows = await db
      .select()
      .from(journalEntries)
      .where(and(eq(journalEntries.churchId, id), gte(journalEntries.entryDate, `${periodKey}-01`), lte(journalEntries.entryDate, `${periodKey}-31`)))
      .orderBy(asc(journalEntries.entryDate), asc(journalEntries.entryNo));

    const ruleError = exportBatchError({
      periodKey,
      entries: entryRows.map((row) => ({ status: row.status === "void" ? ("void" as const) : ("posted" as const), qbExportId: row.qbExportId ?? undefined })),
      existing: existing
        ? { periodKey: existing.periodKey, status: existing.status as "draft" | "exported" | "pushed", entryCount: existing.entryCount }
        : undefined,
    });
    if (ruleError) {
      // Returning the batch that already exists is friendlier than an error,
      // and it is the truthful answer: the money is already over there.
      if (existing && existing.status !== "draft" && existing.payloadJson) {
        return {
          ok: true,
          data: {
            batchId: existing.id,
            periodKey: existing.periodKey,
            status: existing.status,
            entryCount: existing.entryCount,
            totalDebitMinor: existing.totalDebitMinor,
            totalCreditMinor: existing.totalCreditMinor,
            payload: JSON.parse(existing.payloadJson) as ExportResult["payload"],
          },
          warning: ruleError,
        };
      }
      return { ok: false, error: ruleError };
    }

    const postedIds = entryRows.filter((row) => row.status === "posted").map((row) => row.id);
    const lineRows = postedIds.length
      ? await db.select().from(journalLines).where(eq(journalLines.churchId, id))
      : [];
    const linesFor = (entryId: string) => lineRows.filter((line) => line.entryId === entryId);

    let totalDebitMinor = 0;
    let totalCreditMinor = 0;
    const payload = entryRows
      .filter((row) => row.status === "posted")
      .map((row) => {
        const lines = linesFor(row.id).map((line) => {
          totalDebitMinor += line.debitMinor;
          totalCreditMinor += line.creditMinor;
          const account = accountById.get(line.accountId);
          return {
            accountCode: account?.code ?? "",
            accountName: account?.name,
            qbAccountId: account?.qbAccountId ?? undefined,
            debitMinor: line.debitMinor,
            creditMinor: line.creditMinor,
            memo: line.memo ?? undefined,
          };
        });
        return qbJournalEntryPayload({
          entryNo: row.entryNo || row.id,
          entryDate: row.entryDate,
          memo: row.memo ?? undefined,
          lines,
        });
      });

    if (totalDebitMinor !== totalCreditMinor) {
      return { ok: false, error: "The month does not balance, so it was not exported. Fix the entries first." };
    }

    const batchId = existing?.id ?? `qbx_${id.slice(-6)}_${periodKey.replace("-", "")}`;
    const payloadJson = JSON.stringify(payload);
    const exportedAt = new Date().toISOString();

    if (existing) {
      await db
        .update(qbExportBatches)
        .set({
          status: "exported",
          entryCount: payload.length,
          totalDebitMinor,
          totalCreditMinor,
          payloadJson,
          exportedAt,
          updatedAt: exportedAt,
        })
        .where(eq(qbExportBatches.id, batchId));
    } else {
      await db.insert(qbExportBatches).values({
        id: batchId,
        churchId: id,
        periodKey,
        status: "exported",
        entryCount: payload.length,
        totalDebitMinor,
        totalCreditMinor,
        payloadJson,
        exportedAt,
      });
    }

    for (const row of entryRows.filter((entry) => entry.status === "posted")) {
      await db.update(journalEntries).set({ qbExportId: batchId, updatedAt: exportedAt }).where(eq(journalEntries.id, row.id));
    }

    const warning = await audit({
      action: "create",
      entity: "qb_export_batches",
      entityId: batchId,
      churchId: id,
      summary: `Exported ${periodKey} to QuickBooks — ${payload.length} entries`,
      after: { period: periodKey, entries: String(payload.length), debit: String(totalDebitMinor) },
    });

    return {
      ok: true,
      data: { batchId, periodKey, status: "exported", entryCount: payload.length, totalDebitMinor, totalCreditMinor, payload },
      ...(warning ? { warning } : {}),
    };
  } catch (error) {
    return fail(error, "Could not export that month to QuickBooks.");
  }
}

/* ───────────────────────────────────────────── BIR configuration ─────── */

export async function saveBirIdentity(
  churchId: string | null | undefined,
  input: { registeredName: string; tin: string; rdoCode: string; exemptionBasis?: string | undefined },
): Promise<LedgerResult<{ saved: true }>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const id = gate.id;
    if (!input.registeredName.trim()) return { ok: false, error: "Enter the name BIR registered for this church." };
    if (!/^\d{3}-\d{3}-\d{3}(-\d{3,5})?$/.test(input.tin.trim())) {
      return { ok: false, error: "Enter the TIN as 000-000-000-00000." };
    }
    if (!/^\d{3}$/.test(input.rdoCode.trim())) return { ok: false, error: "The RDO code is three digits, for example 026." };

    const db = await getDb();
    await db
      .update(churches)
      .set({
        birRegisteredName: input.registeredName.trim(),
        birTin: input.tin.trim(),
        birRdoCode: input.rdoCode.trim(),
        birExemptionBasis: input.exemptionBasis?.trim() || null,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(churches.id, id));

    const warning = await audit({
      action: "update",
      entity: "churches",
      entityId: id,
      churchId: id,
      summary: "Updated the BIR identity",
      after: { tin: input.tin.trim(), rdo: input.rdoCode.trim() },
    });
    return { ok: true, data: { saved: true }, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save the BIR identity.");
  }
}

export async function saveDocumentSeries(
  churchId: string | null | undefined,
  input: { documentKind: BirDocumentKind; atpNo: string; prefix: string; nextNumber: number; padding: number },
): Promise<LedgerResult<{ id: string }>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const id = gate.id;
    if (!input.prefix.trim()) return { ok: false, error: "A series needs a prefix, for example JCFB-OR." };
    if (!Number.isInteger(input.nextNumber) || input.nextNumber < 1) return { ok: false, error: "The next number must be 1 or higher." };

    const db = await getDb();
    const seriesId = `bds_${id.slice(-6)}_${input.documentKind}`;
    const values = {
      atpNo: input.atpNo.trim() || null,
      prefix: input.prefix.trim(),
      nextNumber: Math.trunc(input.nextNumber),
      padding: Math.min(12, Math.max(1, Math.trunc(input.padding))),
      isActive: Boolean(input.atpNo.trim()),
      updatedAt: new Date().toISOString(),
    };
    const [existing] = await db.select({ id: birDocumentSeries.id }).from(birDocumentSeries).where(eq(birDocumentSeries.id, seriesId)).limit(1);
    if (existing) {
      await db.update(birDocumentSeries).set(values).where(eq(birDocumentSeries.id, seriesId));
    } else {
      await db.insert(birDocumentSeries).values({ id: seriesId, churchId: id, documentKind: input.documentKind, ...values });
    }

    const warning = await audit({
      action: "update",
      entity: "bir_document_series",
      entityId: seriesId,
      churchId: id,
      summary: `Registered the ${input.documentKind} series`,
      after: { atp: input.atpNo.trim(), prefix: input.prefix.trim() },
    });
    return { ok: true, data: { id: seriesId }, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save that document series.");
  }
}

export async function saveTaxCode(
  churchId: string | null | undefined,
  input: { code: string; name: string; kind: string; rateBp: number; birForm?: string | undefined; effectiveFrom: string; source: string },
): Promise<LedgerResult<{ id: string }>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const id = gate.id;
    if (!input.code.trim()) return { ok: false, error: "Give the tax code a short code, for example VAT12." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom)) return { ok: false, error: "Choose the date the rate takes effect." };
    if (!Number.isInteger(input.rateBp) || input.rateBp < 0 || input.rateBp > 10_000) {
      return { ok: false, error: "A rate is basis points between 0 and 10000 — 1200 means 12%." };
    }
    if (!input.source.trim()) {
      return { ok: false, error: "Say where this rate came from, so nobody has to guess later." };
    }

    const db = await getDb();
    const taxId = `tax_${id.slice(-6)}_${input.code.trim()}_${input.effectiveFrom.replace(/-/g, "")}`;
    await db
      .insert(taxCodes)
      .values({
        id: taxId,
        churchId: id,
        code: input.code.trim(),
        name: input.name.trim() || input.code.trim(),
        kind: input.kind,
        rateBp: Math.trunc(input.rateBp),
        birForm: input.birForm?.trim() || null,
        effectiveFrom: input.effectiveFrom,
        source: input.source.trim(),
      })
      .onConflictDoNothing();

    const warning = await audit({
      action: "create",
      entity: "tax_codes",
      entityId: taxId,
      churchId: id,
      summary: `Configured tax code ${input.code.trim()} from ${input.effectiveFrom}`,
      after: { rateBp: String(input.rateBp) },
    });
    return { ok: true, data: { id: taxId }, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save that tax code.");
  }
}

export async function saveFiling(
  churchId: string | null | undefined,
  input: {
    formCode: string;
    periodLabel: string;
    status: "open" | "filed" | "paid" | "not-required";
    amountMinor: number;
    reference?: string | undefined;
    /** The day the BIR actually received it, YYYY-MM-DD. Required once filed. */
    filedDate?: string | undefined;
    confirmationNo?: string | undefined;
    paymentReference?: string | undefined;
    reviewedBy?: string | undefined;
    approvedBy?: string | undefined;
  },
): Promise<LedgerResult<{ id: string }>> {
  try {
    const gate = await requireChurchId(churchId);
    if ("error" in gate) return { ok: false, error: gate.error };
    const id = gate.id;
    const form = birFormByCode(input.formCode);
    if (!form) return { ok: false, error: `BIR Form ${input.formCode} is not in the calendar.` };

    // A generated form is not a filed return. Nothing may be marked filed
    // without the date, the confirmation reference and two named people.
    const evidenceError = filingEvidenceError({
      status: input.status,
      filedAt: input.filedDate,
      confirmationNo: input.confirmationNo,
      paymentReference: input.paymentReference,
      reviewedBy: input.reviewedBy,
      approvedBy: input.approvedBy,
    });
    if (evidenceError) return { ok: false, error: evidenceError };

    const [yearPart, quarterPart] = input.periodLabel.split("-");
    const year = Number(yearPart);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return { ok: false, error: "Choose the period this return covers." };
    const probe = quarterPart?.startsWith("Q") ? `${year}-${String((Number(quarterPart.slice(1)) - 1) * 3 + 1).padStart(2, "0")}-01` : form.frequency === "annual" ? `${year}-01-01` : `${year}-${(quarterPart ?? "01").padStart(2, "0")}-01`;
    const period = birPeriodFor(input.formCode, probe);
    if (!period) return { ok: false, error: "That period does not match this form." };

    const db = await getDb();
    const filingId = `bif_${id.slice(-6)}_${input.formCode}_${input.periodLabel.replace(/-/g, "")}`;
    const now = new Date().toISOString();
    const isFiled = input.status === "filed" || input.status === "paid";
    const reviewer = input.reviewedBy?.trim() || null;
    const approver = input.approvedBy?.trim() || null;
    const values = {
      periodStart: period.start,
      periodEnd: period.end,
      dueDate: period.dueDate,
      status: input.status,
      amountMinor: Math.max(0, Math.trunc(input.amountMinor)),
      reference: input.reference?.trim() || null,
      confirmationNo: input.confirmationNo?.trim() || null,
      paymentReference: input.paymentReference?.trim() || null,
      reviewedBy: reviewer,
      approvedBy: approver,
      reviewedAt: reviewer ? now : null,
      approvedAt: approver ? now : null,
      // The day the BIR received it, never the moment this row was saved.
      filedAt: isFiled ? input.filedDate?.trim() || null : null,
      updatedAt: now,
    };

    const [existing] = await db.select({ id: birFilings.id }).from(birFilings).where(eq(birFilings.id, filingId)).limit(1);
    if (existing) {
      await db.update(birFilings).set(values).where(eq(birFilings.id, filingId));
    } else {
      await db.insert(birFilings).values({
        id: filingId,
        churchId: id,
        formCode: input.formCode,
        periodLabel: input.periodLabel,
        ...values,
      });
    }

    const warning = await audit({
      action: existing ? "update" : "create",
      entity: "bir_filings",
      entityId: filingId,
      churchId: id,
      summary: `Marked BIR Form ${input.formCode} for ${input.periodLabel} as ${input.status}`,
      after: {
        due: period.dueDate,
        amount: String(values.amountMinor),
        confirmation: values.confirmationNo ?? "",
        reviewedBy: values.reviewedBy ?? "",
        approvedBy: values.approvedBy ?? "",
      },
    });
    return { ok: true, data: { id: filingId }, ...(warning ? { warning } : {}) };
  } catch (error) {
    return fail(error, "Could not save that BIR filing.");
  }
}

/** The helper the screen uses to know which month an entry belongs to. */
export function periodKeyOf(entryDate: string): string {
  return exportPeriodKey(entryDate);
}

/**
 * One ledger entry's history, newest first, as the drawer shows it.
 *
 * It comes from the audit trail on the activity store, which is append-only -
 * so this can tell a treasurer who recorded an entry and what happened to it
 * afterwards, and no later edit can rewrite that.
 *
 * Two rules keep it honest:
 *
 * - The church is matched on the trail rows, not only on the entry, so a
 *   reference belonging to another tenant cannot be read through this door.
 * - A missing trail returns an empty history. The screen then says so instead of
 *   showing a name nobody can be sure of.
 *
 * Finance stays per church on purpose (a shared view must never restate the
 * books), so this deliberately does not widen to a sister church.
 */
export async function readLedgerHistory(
  reference: string,
  churchId: string,
): Promise<LedgerHistoryEntry[]> {
  const trimmed = reference.trim();
  if (!trimmed || !churchId) return [];
  const db = await getActivityDb();
  const rows = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      actor: auditLogs.actor,
      summary: auditLogs.summary,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.entity, "finance_transactions"),
        eq(auditLogs.entityId, trimmed),
        eq(auditLogs.churchId, churchId),
      ),
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(50);
  return rows.map((row) => ({
    id: row.id,
    action: row.action === "create" || row.action === "delete" ? row.action : "update",
    actor: row.actor,
    summary: row.summary,
    at: row.createdAt,
  }));
}
