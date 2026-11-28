import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, CalendarClock, Download, FileCheck2, Landmark, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, Notice, Panel, Pill, type Tone } from "@/components/ui-parts";
import { Money } from "./finance-ui";
import { formatRateBp, statementTabLabels, type LedgerView, type ReadinessItem } from "./ledger-directory";
import { balanceSummary, plainTerm } from "./finance-plain-language";
import {
  exportQuickBooksFn,
  loadLedgerFn,
  postLedgerFn,
  saveBirIdentityFn,
  saveDocumentSeriesFn,
  saveFilingFn,
} from "./finance.functions";

// The accounting screen: the double-entry ledger, the BIR paperwork and the
// QuickBooks hand-off.
//
// It sits inside the Reports sub-module on purpose — a church that may read its
// reports may read its books — so no new permission had to be invented for it.
// Everything it does is a thin call to the worker; the rules that decide what
// is a balanced entry, what a rate is and when a return is due live in
// ledger-directory.ts, where they are tested without a database.

const toneOfReadiness: Record<ReadinessItem["status"], Tone> = {
  ok: "green",
  pending: "amber",
  blocked: "red",
};

const tabs = ["statements", "accounts", "journal", "bir"] as const;
type Tab = (typeof tabs)[number];

const tabLabels: Record<Tab, string> = {
  statements: "Statements",
  accounts: plainTerm("Chart of accounts"),
  journal: "Advanced entries",
  bir: "BIR & QuickBooks",
};

const statementTabsToShow = ["trial-balance", "income-statement", "balance-sheet"] as const;

export function AccountingPanel({
  churchId,
  initialTab = "statements",
}: {
  churchId: string | null | undefined;
  /** The Tax & Compliance module opens straight on BIR; Reports opens on statements. */
  initialTab?: "statements" | "accounts" | "journal" | "bir";
}) {
  const [ledger, setLedger] = useState<LedgerView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [statement, setStatement] = useState<(typeof statementTabsToShow)[number]>("trial-balance");
  const [periodKey, setPeriodKey] = useState(() => new Date().toISOString().slice(0, 7));
  // A return is not filed because a form was generated. The person recording it
  // says when the BIR received it, under which confirmation number, and who
  // reviewed and approved it — two different people.
  const [filingFor, setFilingFor] = useState<{ formCode: string; periodLabel: string; amountMinor: number } | null>(null);
  const [filingDate, setFilingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [confirmationNo, setConfirmationNo] = useState("");
  const [reviewedBy, setReviewedBy] = useState("");
  const [approvedBy, setApprovedBy] = useState("");

  const refresh = useCallback(async () => {
    const reply = await loadLedgerFn({ data: { churchId } });
    if (reply.ok) {
      setLedger(reply.data);
      setError(null);
    } else {
      setError(reply.error);
    }
  }, [churchId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (label: string, work: () => Promise<{ ok: boolean; error?: string; warning?: string }>) => {
    setBusy(label);
    setNote(null);
    try {
      const reply = await work();
      if (!reply.ok) {
        setError(reply.error ?? "That did not work. Try again.");
        return;
      }
      setError(null);
      setNote(reply.warning ?? "Saved.");
      await refresh();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : "That did not work. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const statements = ledger?.statements;
  const trialRows = useMemo(() => statements?.trialBalance.filter((row) => row.debitMinor > 0 || row.creditMinor > 0) ?? [], [statements]);
  const totalDebit = trialRows.reduce((sum, row) => sum + row.debitMinor, 0);
  const totalCredit = trialRows.reduce((sum, row) => sum + row.creditMinor, 0);

  if (!ledger) {
    return (
      <Panel title="Accounting" description="Double-entry books in the shape QuickBooks expects.">
        {error ? (
          <Notice tone="red">{error}</Notice>
        ) : (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Reading the ledger.
          </div>
        )}
      </Panel>
    );
  }

  return (
    <div className="space-y-3">
      {error && <Notice tone="red">{error}</Notice>}
      {note && !error && <Notice tone="blue">{note}</Notice>}

      <Panel
        title="Accounting"
        description="Double-entry books in the shape QuickBooks expects, with the BIR paperwork beside them."
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void refresh()}
              disabled={busy !== null}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Refresh
            </Button>
            <Button
              size="sm"
              onClick={() =>
                void run("post", () =>
                  postLedgerFn({ data: { churchId } }).then((reply) => {
                    if (!reply.ok) return reply;
                    const { posted, alreadyPosted, skipped } = reply.data;
                    const head = posted > 0 ? `Posted ${posted} new ${posted === 1 ? "entry" : "entries"}` : "Nothing new to post";
                    const skipLine =
                      skipped.length > 0
                        ? ` ${skipped.length} record${skipped.length === 1 ? "" : "s"} could not be posted.`
                        : "";
                    return { ok: true as const, warning: `${head}. ${alreadyPosted} already in the books.${skipLine}` };
                  }),
                )
              }
              disabled={busy !== null}
            >
              {busy === "post" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : <BookOpen className="mr-1.5 h-3.5 w-3.5" aria-hidden />}
              Post records to the ledger
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTab(item)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                tab === item ? "border-sky-300 bg-sky-50 text-sky-800" : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {tabLabels[item]}
            </button>
          ))}
        </div>
      </Panel>

      {tab === "statements" && statements && (
        <Panel
          title={plainTerm(statementTabLabels[statement])}
          description={`Fiscal year ${ledger.fiscalYear}, year to date. Amounts in Philippine pesos (PHP).`}
          actions={
            <div className="flex flex-wrap gap-1.5">
              {statementTabsToShow.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setStatement(item)}
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                    statement === item ? "border-sky-300 bg-sky-50 text-sky-800" : "border-border text-muted-foreground"
                  }`}
                >
                  {plainTerm(statementTabLabels[item])}
                </button>
              ))}
            </div>
          }
          padded={false}
        >
          {statement === "trial-balance" &&
            (trialRows.length === 0 ? (
              <div className="p-4">
                <Empty icon={BookOpen} title="No entries yet" text="Post the offering, donation and expense records into the books and this balance check fills in." />
              </div>
            ) : (
              <div className="phone-scroll overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">Code</th>
                      <th className="px-3 py-2 text-left">Account</th>
                      <th className="px-3 py-2 text-right">Debit</th>
                      <th className="px-3 py-2 text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trialRows.map((row) => (
                      <tr key={row.code} className="border-t border-border">
                        <td className="px-3 py-1.5 font-mono text-[11px] text-muted-foreground">{row.code}</td>
                        <td className="px-3 py-1.5">{row.name}</td>
                        <td className="px-3 py-1.5 text-right">{row.debitMinor > 0 ? <Money minor={row.debitMinor} /> : "—"}</td>
                        <td className="px-3 py-1.5 text-right">{row.creditMinor > 0 ? <Money minor={row.creditMinor} /> : "—"}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                      <td className="px-3 py-2" colSpan={2}>
                        {balanceSummary(totalDebit, totalCredit)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Money minor={totalDebit} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Money minor={totalCredit} />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ))}

          {statement === "income-statement" && (
            <div className="space-y-4 p-4">
              <StatementGroup title="Income" rows={statements.income} totalMinor={statements.totalIncomeMinor} />
              <StatementGroup title="Expenses" rows={statements.expenses} totalMinor={statements.totalExpenseMinor} />
              <div className="flex items-center justify-between border-t border-border pt-2 text-xs font-semibold">
                <span>Net {statements.netMinor >= 0 ? "surplus" : "deficit"} for the year</span>
                <Money minor={statements.netMinor} />
              </div>
            </div>
          )}

          {statement === "balance-sheet" && (
            <div className="space-y-4 p-4">
              <StatementGroup title="Assets" rows={statements.assets} totalMinor={statements.totalAssetsMinor} />
              <StatementGroup title="Liabilities" rows={statements.liabilities} totalMinor={statements.totalLiabilitiesMinor} />
              <StatementGroup title="Net assets by fund" rows={statements.equity} totalMinor={statements.totalEquityMinor} />
              <div className="flex items-center justify-between border-t border-border pt-2 text-xs font-semibold">
                <span>Assets minus liabilities and net assets</span>
                <Pill tone={statements.balanced ? "green" : "red"}>{statements.balanced ? "Balanced" : "Does not balance"}</Pill>
              </div>
            </div>
          )}
        </Panel>
      )}

      {tab === "accounts" && (
        <Panel title={plainTerm("Chart of accounts")} description="Every account the church keeps, and the QuickBooks account type each one maps to, so an export needs no translation." padded={false}>
          <div className="phone-scroll overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left">Code</th>
                  <th className="px-3 py-2 text-left">Name</th>
                  <th className="px-3 py-2 text-left">Class</th>
                  <th className="px-3 py-2 text-left">QuickBooks type</th>
                  <th className="px-3 py-2 text-left">Normal side</th>
                </tr>
              </thead>
              <tbody>
                {ledger.accounts.map((account) => (
                  <tr key={account.id} className="border-t border-border">
                    <td className="px-3 py-1.5 font-mono text-[11px] text-muted-foreground">{account.code}</td>
                    <td className="px-3 py-1.5">{account.name}</td>
                    <td className="px-3 py-1.5 capitalize text-muted-foreground">{account.accountClass}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{account.qbType}</td>
                    <td className="px-3 py-1.5 capitalize text-muted-foreground">{account.normalSide}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {tab === "journal" && (
        <Panel title={plainTerm("General journal")} description="One balanced entry behind every money movement. Open an entry to see the accounting details." padded={false}>
          {ledger.entries.length === 0 ? (
            <div className="p-4">
              <Empty icon={BookOpen} title="Nothing posted yet" text="Post the records the church already keeps, and the entry behind each one appears here." />
            </div>
          ) : (
            <div className="divide-y divide-border">
              {ledger.entries
                .slice()
                .reverse()
                .slice(0, 60)
                .map((entry) => (
                  <div key={entry.id} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-mono text-muted-foreground">{entry.entryNo || entry.id}</span>
                      <span className="text-muted-foreground">{entry.entryDate}</span>
                      <span className="truncate">{entry.memo ?? entry.sourceType ?? ""}</span>
                      {entry.qbExportId && <Pill tone="blue">Exported</Pill>}
                      {entry.status === "void" && <Pill tone="red">Void</Pill>}
                    </div>
                    <table className="mt-1 w-full text-[11px]">
                      <tbody>
                        {entry.lines.map((line) => (
                          <tr key={line.id}>
                            <td className="w-14 py-0.5 font-mono text-muted-foreground">{line.accountCode}</td>
                            <td className="py-0.5">{line.accountName}</td>
                            <td className="w-24 py-0.5 text-right">{line.debitMinor > 0 ? <Money minor={line.debitMinor} /> : ""}</td>
                            <td className="w-24 py-0.5 text-right">{line.creditMinor > 0 ? <Money minor={line.creditMinor} /> : ""}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
            </div>
          )}
        </Panel>
      )}

      {tab === "bir" && (
        <div className="space-y-3">
          <Panel
            title="BIR readiness"
            description={`${ledger.readinessScore.ok} of ${ledger.readinessScore.total} checks pass.`}
            actions={<Pill tone={ledger.readinessScore.percent === 100 ? "green" : ledger.readinessScore.percent >= 50 ? "amber" : "red"}>{ledger.readinessScore.percent}%</Pill>}
          >
            <ul className="space-y-2">
              {ledger.readiness.map((item) => (
                <li key={item.id} className="flex items-start gap-2 text-[11px]">
                  <Pill tone={toneOfReadiness[item.status]}>{item.status === "ok" ? "Ready" : item.status === "pending" ? "Pending" : "Needs work"}</Pill>
                  <div className="min-w-0">
                    <p className="font-medium">{item.label}</p>
                    <p className="text-muted-foreground">{item.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">{ledger.statutoryNote}</p>
          </Panel>

          <BirIdentityForm
            identity={ledger.identity}
            registration={ledger.registration}
            busy={busy !== null}
            onSave={(values) => void run("identity", () => saveBirIdentityFn({ data: { ...values, churchId } }))}
          />

          <Panel title="Official receipt series" description="Without an Authority to Print number this is a reference slip, not an official document.">
            <SeriesForm
              series={ledger.series[0] ?? null}
              busy={busy !== null}
              onSave={(values) => void run("series", () => saveDocumentSeriesFn({ data: { ...values, churchId } }))}
            />
          </Panel>

          <Panel title="Tax codes" description="A rate is configuration with a source and an effective date — never a number typed from memory." padded={false}>
            <div className="phone-scroll overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Code</th>
                    <th className="px-3 py-2 text-left">Name</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-left">Form</th>
                    <th className="px-3 py-2 text-left">From</th>
                    <th className="px-3 py-2 text-left">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.taxCodes.map((code) => (
                    <tr key={code.id} className="border-t border-border">
                      <td className="px-3 py-1.5 font-mono text-[11px]">{code.code}</td>
                      <td className="px-3 py-1.5">{code.name}</td>
                      <td className="px-3 py-1.5 text-right">{formatRateBp(code.rateBp)}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{code.birForm ?? "—"}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{code.effectiveFrom}</td>
                      <td className="px-3 py-1.5 text-[10px] text-muted-foreground">{code.source ?? "No source recorded"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {filingFor && (
            <Panel
              title={`Record the filing — ${filingFor.formCode} ${filingFor.periodLabel}`}
              description="A generated form is not a filed return. Record what the BIR actually sent back."
            >
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-[11px]">
                  <span className="mb-0.5 block font-medium">Date filed</span>
                  <input
                    type="date"
                    value={filingDate}
                    onChange={(event) => setFilingDate(event.target.value)}
                    className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
                  />
                </label>
                <label className="text-[11px] sm:col-span-1">
                  <span className="mb-0.5 block font-medium">BIR confirmation number</span>
                  <input
                    value={confirmationNo}
                    onChange={(event) => setConfirmationNo(event.target.value)}
                    className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
                    placeholder="From the eBIRForms or eFPS acknowledgement"
                  />
                </label>
                <label className="text-[11px]">
                  <span className="mb-0.5 block font-medium">Reviewed by</span>
                  <input
                    value={reviewedBy}
                    onChange={(event) => setReviewedBy(event.target.value)}
                    className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
                    placeholder="Who checked the figures"
                  />
                </label>
                <label className="text-[11px]">
                  <span className="mb-0.5 block font-medium">Approved by</span>
                  <input
                    value={approvedBy}
                    onChange={(event) => setApprovedBy(event.target.value)}
                    className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
                    placeholder="Who authorised filing — must be someone else"
                  />
                </label>
              </div>
              <div className="mt-2 flex gap-1">
                <Button
                  size="sm"
                  className="text-xs"
                  disabled={busy !== null}
                  onClick={() =>
                    void run("filing", async () => {
                      const reply = await saveFilingFn({
                        data: {
                          formCode: filingFor.formCode,
                          periodLabel: filingFor.periodLabel,
                          status: "filed",
                          amountMinor: filingFor.amountMinor,
                          filedDate: filingDate,
                          confirmationNo,
                          reviewedBy,
                          approvedBy,
                          churchId,
                        },
                      });
                      if (reply.ok) setFilingFor(null);
                      return reply;
                    })
                  }
                >
                  Save filing
                </Button>
                <Button size="sm" variant="outline" className="text-xs" onClick={() => setFilingFor(null)}>
                  Cancel
                </Button>
              </div>
            </Panel>
          )}

          <Panel title="Deadline calendar" description="Returns for this fiscal year, with the day each is due." padded={false}>
            <div className="max-h-72 overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted/60 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Form</th>
                    <th className="px-3 py-2 text-left">Period</th>
                    <th className="px-3 py-2 text-left">Due</th>
                    <th className="px-3 py-2 text-left">Standing</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.filings.map((filing) => (
                    <tr key={filing.id} className="border-t border-border">
                      <td className="px-3 py-1.5 font-mono text-[11px]">{filing.formCode}</td>
                      <td className="px-3 py-1.5">{filing.periodLabel}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{filing.dueDate}</td>
                      <td className="px-3 py-1.5">
                        <Pill
                          tone={
                            filing.status === "filed" || filing.status === "paid"
                              ? "green"
                              : filing.status === "not-required"
                                ? "gray"
                                : filing.daysUntilDue < 0
                                  ? "red"
                                  : "amber"
                          }
                        >
                          {filing.status === "open"
                            ? filing.daysUntilDue < 0
                              ? "Overdue"
                              : "Open"
                            : filing.status === "filed"
                              ? "Filed"
                              : filing.status === "paid"
                                ? "Paid"
                                : "Not required"}
                        </Pill>
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy !== null || filing.status === "filed" || filing.status === "paid"}
                            onClick={() => {
                              setFilingFor({
                                formCode: filing.formCode,
                                periodLabel: filing.periodLabel,
                                amountMinor: filing.amountMinor,
                              });
                              setFilingDate(new Date().toISOString().slice(0, 10));
                              setConfirmationNo("");
                              setReviewedBy("");
                              setApprovedBy("");
                            }}
                          >
                            <FileCheck2 className="mr-1 h-3 w-3" aria-hidden /> Record filing
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy !== null || filing.status === "not-required"}
                            onClick={() =>
                              void run("filing", () =>
                                saveFilingFn({
                                  data: {
                                    formCode: filing.formCode,
                                    periodLabel: filing.periodLabel,
                                    status: "not-required",
                                    amountMinor: 0,
                                    churchId,
                                  },
                                }),
                              )
                            }
                          >
                            Not required
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel
            title="QuickBooks hand-off"
            description="Close one month into a JournalEntry file your accountant can import. Exporting the same month twice returns the batch that already exists."
            actions={
              <div className="flex items-center gap-1.5">
                <input
                  type="month"
                  value={periodKey}
                  onChange={(event) => setPeriodKey(event.target.value)}
                  className="rounded-md border border-border bg-card px-2 py-1 text-[11px]"
                />
                <Button
                  size="sm"
                  disabled={busy !== null}
                  onClick={() =>
                    void run("export", async () => {
                      const reply = await exportQuickBooksFn({ data: { periodKey, churchId } });
                      if (!reply.ok) return reply;
                      return {
                        ok: true as const,
                        warning: `${reply.data.periodKey} exported — ${reply.data.entryCount} ${reply.data.entryCount === 1 ? "entry" : "entries"} (ref ${reply.data.batchId}).`,
                      };
                    })
                  }
                >
                  {busy === "export" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />}
                  Export month
                </Button>
              </div>
            }
            padded={false}
          >
            {ledger.exports.length === 0 ? (
              <div className="p-4">
                <Empty icon={CalendarClock} title="No month exported yet" text="Post the records first, then export the month your accountant is closing." />
              </div>
            ) : (
              <div className="phone-scroll overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Period</th>
                    <th className="px-3 py-2 text-left">Status</th>
                    <th className="px-3 py-2 text-right">Entries</th>
                    <th className="px-3 py-2 text-right">Debits</th>
                    <th className="px-3 py-2 text-left">Exported</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.exports.map((batch) => (
                    <tr key={batch.id} className="border-t border-border">
                      <td className="px-3 py-1.5 font-mono text-[11px]">{batch.periodKey}</td>
                      <td className="px-3 py-1.5">
                        <Pill tone={batch.status === "draft" ? "amber" : "green"}>{batch.status}</Pill>
                      </td>
                      <td className="px-3 py-1.5 text-right">{batch.entryCount}</td>
                      <td className="px-3 py-1.5 text-right">
                        <Money minor={batch.totalDebitMinor} />
                      </td>
                      <td className="px-3 py-1.5 text-muted-foreground">{batch.exportedAt?.slice(0, 10) ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

function StatementGroup({
  title,
  rows,
  totalMinor,
}: {
  title: string;
  rows: { code: string; name: string; minor: number }[];
  totalMinor: number;
}) {
  return (
    <div>
      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        <span>{title}</span>
        <span>Amount</span>
      </div>
      {rows.length === 0 ? (
        <p className="mt-1 text-[11px] text-muted-foreground">Nothing recorded in this group yet.</p>
      ) : (
        <ul className="mt-1 divide-y divide-border">
          {rows.map((row) => (
            <li key={row.code} className="flex items-center justify-between py-1 text-[11px]">
              <span>
                <span className="mr-2 font-mono text-muted-foreground">{row.code}</span>
                {row.name}
              </span>
              <Money minor={row.minor} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between border-t border-border pt-1 text-[11px] font-semibold">
        <span>Total {title.toLowerCase()}</span>
        <Money minor={totalMinor} />
      </div>
    </div>
  );
}

function BirIdentityForm({
  identity,
  registration,
  busy,
  onSave,
}: {
  identity: LedgerView["identity"];
  registration: LedgerView["registration"];
  busy: boolean;
  onSave: (values: { registeredName: string; tin: string; rdoCode: string; exemptionBasis?: string }) => void;
}) {
  const [registeredName, setRegisteredName] = useState(identity.registeredName ?? "");
  const [tin, setTin] = useState(identity.tin ?? "");
  const [rdoCode, setRdoCode] = useState(identity.rdoCode ?? "");
  const [exemptionBasis, setExemptionBasis] = useState(identity.exemptionBasis ?? "");

  return (
    <Panel title="BIR identity" description="The name, TIN and RDO that appear on every return and every official receipt.">
      <Notice tone={registration.source === "none" ? "amber" : "blue"}>{registration.note}</Notice>
      {registration.source === "organization" && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          Anything typed below belongs to this local church only. While it holds no TIN of its own, the
          organization&apos;s registration above is the one the forms use.
        </p>
      )}
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="text-[11px]">
          <span className="mb-0.5 block font-medium">Registered name</span>
          <input
            value={registeredName}
            onChange={(event) => setRegisteredName(event.target.value)}
            className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
            placeholder="As printed on the Certificate of Registration"
          />
        </label>
        <label className="text-[11px]">
          <span className="mb-0.5 block font-medium">TIN</span>
          <input
            value={tin}
            onChange={(event) => setTin(event.target.value)}
            className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
            placeholder="000-000-000-00000"
          />
        </label>
        <label className="text-[11px]">
          <span className="mb-0.5 block font-medium">RDO code</span>
          <input
            value={rdoCode}
            onChange={(event) => setRdoCode(event.target.value)}
            className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
            placeholder="026"
          />
        </label>
        <label className="text-[11px]">
          <span className="mb-0.5 block font-medium">Exemption basis</span>
          <input
            value={exemptionBasis}
            onChange={(event) => setExemptionBasis(event.target.value)}
            className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
            placeholder="Certificate of Exemption 2303 dated …"
          />
        </label>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            onSave({
              registeredName,
              tin,
              rdoCode,
              ...(exemptionBasis.trim() ? { exemptionBasis } : {}),
            })
          }
        >
          <ShieldCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Save BIR identity
        </Button>
        <p className="text-[10px] text-muted-foreground">A church is not automatically exempt — record what your exemption rests on.</p>
      </div>
    </Panel>
  );
}

function SeriesForm({
  series,
  busy,
  onSave,
}: {
  series: LedgerView["series"][number] | null;
  busy: boolean;
  onSave: (values: { documentKind: string; atpNo: string; prefix: string; nextNumber: number; padding: number }) => void;
}) {
  const [atpNo, setAtpNo] = useState(series?.atpNo ?? "");
  const [prefix, setPrefix] = useState(series?.prefix ?? "");
  const [nextNumber, setNextNumber] = useState(String(series?.nextNumber ?? 1));

  return (
    <div className="grid gap-2 sm:grid-cols-4">
      <label className="text-[11px]">
        <span className="mb-0.5 block font-medium">ATP number</span>
        <input
          value={atpNo}
          onChange={(event) => setAtpNo(event.target.value)}
          className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
          placeholder="AU-026-0001-00012"
        />
      </label>
      <label className="text-[11px]">
        <span className="mb-0.5 block font-medium">Series prefix</span>
        <input
          value={prefix}
          onChange={(event) => setPrefix(event.target.value)}
          className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
          placeholder="JCFB-OR"
        />
      </label>
      <label className="text-[11px]">
        <span className="mb-0.5 block font-medium">Next number</span>
        <input
          value={nextNumber}
          onChange={(event) => setNextNumber(event.target.value)}
          inputMode="numeric"
          className="w-full rounded-md border border-border bg-card px-2 py-1 text-xs"
        />
      </label>
      <div className="flex items-end">
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            onSave({
              documentKind: series?.documentKind ?? "official-receipt",
              atpNo,
              prefix,
              nextNumber: Number(nextNumber) || 1,
              padding: series?.padding ?? 6,
            })
          }
        >
          <Landmark className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Register series
        </Button>
      </div>
    </div>
  );
}
