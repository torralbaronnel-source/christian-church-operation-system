import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  BarChart3,
  Check,
  FileText,
  HandCoins,
  Landmark,
  PiggyBank,
  Receipt,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  AccountDialog,
  AssignmentDialog,
  BatchDialog,
  BudgetDialog,
  DecisionDialog,
  DisburseDialog,
  DonationDialog,
  ExpenseDialog,
} from "./finance-dialogs";
import { Empty, Field, Kpi, Meter, Modal, Money, Notice, Panel, Pill } from "./finance-ui";
import { CashChainPanel } from "./CashChainPanel";
import {
  accountKindLabels,
  budgetPercent,
  budgetStatus,
  donationCampaigns,
  expenseStatusLabels,
  financeDuties,
  financeRoleLabel,
  financeRoles,
  filterExpenses,
  filterTransactions,
  formatMoney,
  fundBalance,
  ledgerTotals,
  parsePermissions,
  paymentMethodLabels,
  requiresDualApproval,
  summarize,
  type BatchRecord,
  type BudgetRecord,
  type DonationRecord,
  type ExpenseRecord,
  type ExpenseStatus,
  type FinanceSnapshot,
  type FinanceSummary,
  type TransactionRecord,
  type AssignmentRecord,
} from "./finance-directory";
import {
  approveExpenseFn,
  createAccountFn,
  createBatchFn,
  createBudgetFn,
  createDonationFn,
  createExpenseFn,
  disburseExpenseFn,
  loadFinanceFn,
  lockBatchFn,
  rejectExpenseFn,
  saveAssignmentFn,
  secondApprovalFn,
  voidExpenseFn,
} from "./finance.functions";

type Done = { ok: boolean; error?: string };

type DialogState =
  | { kind: "none" }
  | { kind: "batch" }
  | { kind: "donation" }
  | { kind: "expense" }
  | { kind: "account" }
  | { kind: "budget" }
  | { kind: "assignment" }
  | { kind: "decision"; expense: ExpenseRecord; mode: "approve" | "reject" | "second" }
  | { kind: "disburse"; expense: ExpenseRecord }
  | { kind: "void"; expense: ExpenseRecord };

const statusTone: Record<ExpenseStatus, "green" | "amber" | "red" | "blue" | "gray"> = {
  requested: "amber",
  approved: "blue",
  rejected: "red",
  paid: "green",
  void: "gray",
};

/** The finance module, whole. One place loads the data, every tab reads it. */
export function FinanceWorkspace({
  section,
  churchId,
  onSection,
}: {
  section: string;
  churchId?: string | undefined;
  onSection: (section: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<FinanceSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>({ kind: "none" });
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ExpenseStatus>("all");
  const [kindFilter, setKindFilter] = useState<"all" | "inflow" | "outflow" | "transfer">("all");
  const [campaignFilter, setCampaignFilter] = useState("all");
  const [voidReason, setVoidReason] = useState("");
  const [busyVoid, setBusyVoid] = useState(false);

  useEffect(() => {
    let live = true;
    loadFinanceFn({ data: { churchId: churchId ?? null } })
      .then((snap) => live && setSnapshot(snap))
      .catch(() => live && setError("Could not load finance data from the database."));
    return () => {
      live = false;
    };
  }, [churchId]);

  async function refresh() {
    try {
      const snap = await loadFinanceFn({ data: { churchId: churchId ?? null } });
      setSnapshot(snap);
    } catch {
      setError("Saved, but the page could not reload. Refresh to see it.");
    }
  }

  function close() {
    setDialog({ kind: "none" });
  }

  function done(result: { ok: boolean; error?: string; warning?: string }): Done {
    if (!result.ok) return { ok: false, error: result.error ?? "Save failed." };
    setNotice(result.warning ?? null);
    void refresh();
    return { ok: true };
  }

  if (error && !snapshot) {
    return (
      <div className="space-y-4">
        <Notice>{error}</Notice>
        <Button
          size="sm"
          variant="outline"
          className="text-xs"
          onClick={() => {
            setError(null);
            void refresh();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  if (!snapshot) return <p className="text-xs text-muted-foreground">Loading finance data…</p>;

  if (!snapshot.churchId) {
    return (
      <Empty
        icon={Landmark}
        title="No church set up yet"
        text="Create a church in the platform console first — finance records belong to a church."
        action={
          <Button size="sm" className="text-xs" asChild>
            <Link to="/dev">Open the platform console</Link>
          </Button>
        }
      />
    );
  }

  const summary = summarize(snapshot);
  const activeFunds = snapshot.funds;

  return (
    <div className="space-y-4">
      {notice && (
        <Notice tone="amber" onDismiss={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {error && (
        <Notice onDismiss={() => setError(null)}>{error}</Notice>
      )}

      {section === "overview" && (
        <OverviewSection
          snapshot={snapshot}
          summary={summary}
          onNewBatch={() => setDialog({ kind: "batch" })}
          onNewExpense={() => setDialog({ kind: "expense" })}
          onSection={onSection}
        />
      )}

      {section === "tithes" && (
        <TithesSection
          batches={snapshot.batches}
          churchId={churchId ?? null}
          onNew={() => setDialog({ kind: "batch" })}
          onStepDone={done}
          onLock={async (id) => done(await lockBatchFn({ data: { id, churchId: churchId ?? null } }))}
        />
      )}

      {section === "donations" && (
        <DonationsSection
          donations={snapshot.donations}
          campaign={campaignFilter}
          onCampaign={setCampaignFilter}
          onNew={() => setDialog({ kind: "donation" })}
        />
      )}

      {section === "expenses" && (
        <ExpensesSection
          expenses={filterExpenses(snapshot.expenses, query, statusFilter)}
          query={query}
          status={statusFilter}
          onQuery={setQuery}
          onStatus={setStatusFilter}
          onNew={() => setDialog({ kind: "expense" })}
          onApprove={(expense) => setDialog({ kind: "decision", expense, mode: "approve" })}
          onReject={(expense) => setDialog({ kind: "decision", expense, mode: "reject" })}
          onSecond={(expense) => setDialog({ kind: "decision", expense, mode: "second" })}
          onDisburse={(expense) => setDialog({ kind: "disburse", expense })}
          onVoid={(expense) => setDialog({ kind: "void", expense })}
        />
      )}

      {section === "transactions" && (
        <TransactionsSection
          transactions={filterTransactions(snapshot.transactions, query, kindFilter)}
          query={query}
          kind={kindFilter}
          onQuery={setQuery}
          onKind={setKindFilter}
        />
      )}

      {section === "funds" && <FundsSection snapshot={snapshot} onAdd={() => setDialog({ kind: "account" })} />}

      {section === "budgets" && <BudgetsSection budgets={snapshot.budgets} onNew={() => setDialog({ kind: "budget" })} />}

      {section === "reports" && <ReportsSection snapshot={snapshot} summary={summary} />}

      {section === "users" && (
        <UsersSection assignments={snapshot.assignments} onAssign={() => setDialog({ kind: "assignment" })} />
      )}

      {dialog.kind === "batch" && (
        <BatchDialog
          open
          onClose={close}
          onSubmit={async (input) =>
            done(await createBatchFn({ data: { ...input, churchId: churchId ?? null } }))
          }
        />
      )}

      {dialog.kind === "donation" && (
        <DonationDialog
          open
          funds={activeFunds}
          onClose={close}
          onSubmit={async (input) =>
            done(await createDonationFn({ data: { ...input, churchId: churchId ?? null } }))
          }
        />
      )}

      {dialog.kind === "expense" && (
        <ExpenseDialog
          open
          funds={activeFunds}
          onClose={close}
          onSubmit={async (input) =>
            done(await createExpenseFn({ data: { ...input, churchId: churchId ?? null } }))
          }
        />
      )}

      {dialog.kind === "account" && (
        <AccountDialog
          open
          funds={activeFunds}
          onClose={close}
          onSubmit={async (input) =>
            done(await createAccountFn({ data: { ...input, churchId: churchId ?? null } }))
          }
        />
      )}

      {dialog.kind === "budget" && (
        <BudgetDialog
          open
          onClose={close}
          onSubmit={async (input) =>
            done(await createBudgetFn({ data: { ...input, churchId: churchId ?? null } }))
          }
        />
      )}

      {dialog.kind === "assignment" && (
        <AssignmentDialog
          open
          onClose={close}
          onSubmit={async (input) =>
            done(await saveAssignmentFn({ data: { ...input, churchId: churchId ?? null } }))
          }
        />
      )}

      {dialog.kind === "decision" && (
        <DecisionDialog
          target={{ expense: dialog.expense, mode: dialog.mode }}
          onClose={close}
          onDecide={async (mode, name, reason) => {
            if (mode === "approve")
              return done(
                await approveExpenseFn({ data: { id: dialog.expense.id, approver: name, churchId: churchId ?? null } }),
              );
            if (mode === "second")
              return done(
                await secondApprovalFn({ data: { id: dialog.expense.id, approver: name, churchId: churchId ?? null } }),
              );
            return done(
              await rejectExpenseFn({
                data: { id: dialog.expense.id, approver: name, reason, churchId: churchId ?? null },
              }),
            );
          }}
        />
      )}

      {dialog.kind === "disburse" && (
        <DisburseDialog
          target={dialog.expense}
          onClose={close}
          onSubmit={async (input) =>
            done(await disburseExpenseFn({ data: { id: dialog.expense.id, ...input, churchId: churchId ?? null } }))
          }
        />
      )}

      {dialog.kind === "void" && (
        <Modal
          open
          onClose={close}
          busy={busyVoid}
          title="Void this expense"
          description="Nothing is deleted. A reversing entry is posted so the book stays balanced."
          footer={
            <>
              <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={close} disabled={busyVoid}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="text-xs"
                disabled={busyVoid || voidReason.trim().length < 5}
                onClick={async () => {
                  setBusyVoid(true);
                  const result = await voidExpenseFn({
                    data: { id: dialog.expense.id, reason: voidReason.trim(), churchId: churchId ?? null },
                  });
                  setBusyVoid(false);
                  if (!result.ok) {
                    setNotice(result.error ?? "Could not void the expense.");
                    return;
                  }
                  setVoidReason("");
                  done(result);
                  close();
                }}
              >
                {busyVoid ? "Voiding…" : "Void with reason"}
              </Button>
            </>
          }
        >
          <Field
            label="Reason for voiding"
            id="void-reason"
            hint="At least 5 characters. This is written into the audit trail and the ledger."
            error={
              voidReason.trim().length > 0 && voidReason.trim().length < 5 ? "Give a little more detail." : undefined
            }
          >
            <Textarea id="void-reason" rows={3} className="text-xs" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
          </Field>
        </Modal>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- overview */

function OverviewSection({
  snapshot,
  summary,
  onNewBatch,
  onNewExpense,
  onSection,
}: {
  snapshot: FinanceSnapshot;
  summary: FinanceSummary;
  onNewBatch: () => void;
  onNewExpense: () => void;
  onSection: (section: string) => void;
}) {
  const lastMonth = summary.trend[0]?.incomeMinor ?? 0;
  const trendPct = lastMonth > 0 ? Math.round(((summary.incomeMonthMinor - lastMonth) / lastMonth) * 100) : 0;
  const uncounted = snapshot.batches.filter((b) => b.status === "draft");
  const pending = snapshot.expenses.filter((e) => e.status === "requested");
  const maxTrend = Math.max(1, ...summary.trend.map((t) => Math.max(t.incomeMinor, t.expenseMinor)));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Income this month"
          value={formatMoney(summary.incomeMonthMinor)}
          hint={trendPct === 0 ? "No change vs last month" : `${trendPct > 0 ? "+" : ""}${trendPct}% vs last month`}
          icon={HandCoins}
          tone="positive"
        />
        <Kpi label="Expenses this month" value={formatMoney(summary.expenseMonthMinor)} icon={Receipt} tone="negative" />
        <Kpi label="Available balance" value={formatMoney(summary.balanceMinor)} hint="Across all accounts" icon={Wallet} />
        <Kpi label="Pending approvals" value={String(summary.pendingApprovals)} hint="Requests waiting on a decision" icon={AlertCircle} />
      </div>

      {(uncounted.length > 0 || pending.length > 0) && (
        <Panel title="Action required" description="Work waiting on the finance team.">
          <ul className="divide-y divide-border text-[11px]">
            {uncounted.map((batch) => (
              <li key={batch.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate">
                  Uncounted batch — {batch.serviceDate} · {batch.serviceCategory}
                </span>
                <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => onSection("tithes")}>
                  Open
                </Button>
              </li>
            ))}
            {pending.map((expense) => (
              <li key={expense.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate">
                  {expense.payee} — {formatMoney(expense.amountMinor)} · {expense.category}
                </span>
                <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => onSection("expenses")}>
                  Review
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Cashflow trend" description="Income against expenses, in pesos.">
          <div className="space-y-3">
            {summary.trend.map((point) => (
              <div key={point.month} className="space-y-1">
                <p className="text-[10px] font-medium text-muted-foreground">{point.month}</p>
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(point.incomeMinor / maxTrend) * 100}%` }} />
                  </div>
                  <Money minor={point.incomeMinor} className="w-24 text-right text-[10px] text-emerald-700" />
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-rose-500" style={{ width: `${(point.expenseMinor / maxTrend) * 100}%` }} />
                  </div>
                  <Money minor={point.expenseMinor} className="w-24 text-right text-[10px] text-rose-700" />
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Fund allocation" description="Where the church's money sits right now.">
          <ul className="divide-y divide-border text-[11px]">
            {summary.fundBreakdown.map((fund) => (
              <li key={fund.name} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate">{fund.name}</span>
                <Money minor={fund.minor} className="shrink-0 font-medium" />
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="text-xs" onClick={onNewBatch}>
          Record offering batch
        </Button>
        <Button size="sm" variant="outline" className="text-xs" onClick={onNewExpense}>
          New expense request
        </Button>
        <Button size="sm" variant="outline" className="text-xs" onClick={() => onSection("reports")}>
          Monthly summary
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ tithes */

function TithesSection({
  batches,
  churchId,
  onNew,
  onStepDone,
  onLock,
}: {
  batches: BatchRecord[];
  churchId?: string | null;
  onNew: () => void;
  onStepDone: (result: Done) => void;
  onLock: (id: string) => Promise<Done>;
}) {
  const [openBatch, setOpenBatch] = useState<BatchRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <Panel
        title="Offering batches"
        description="Two counters are required before a batch can be locked. Locked batches never change."
        actions={
          <Button size="sm" className="text-xs" onClick={onNew}>
            + New offering batch
          </Button>
        }
        padded={false}
      >
        {batches.length === 0 ? (
          <Empty
            icon={HandCoins}
            title="No offering batches yet"
            text="Count the service with two counters and lock it to post the offering to the ledger."
            action={
              <Button size="sm" className="text-xs" onClick={onNew}>
                Record offering batch
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
                <tr>
                  {["Service date", "Service", "Cash", "Online", "Checks", "Total", "Counters", "Status", ""].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {batches.map((batch) => (
                  <tr key={batch.id} className="hover:bg-muted/30">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{batch.serviceDate}</td>
                    <td className="px-3 py-2">{batch.serviceCategory}</td>
                    <td className="px-3 py-2 text-right"><Money minor={batch.cashMinor} /></td>
                    <td className="px-3 py-2 text-right"><Money minor={batch.onlineMinor} /></td>
                    <td className="px-3 py-2 text-right"><Money minor={batch.checksMinor} /></td>
                    <td className="px-3 py-2 text-right font-medium"><Money minor={batch.totalMinor} /></td>
                    <td className="max-w-[180px] truncate px-3 py-2 text-muted-foreground">
                      {batch.counter1} / {batch.counter2}
                    </td>
                    <td className="px-3 py-2">
                      <Pill tone={batch.status === "locked" ? "green" : "amber"}>{batch.status}</Pill>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[10px]" onClick={() => setOpenBatch(batch)}>
                        Details
                      </Button>
                      {batch.status === "draft" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 px-1.5 text-[10px]"
                          disabled={busyId === batch.id}
                          onClick={async () => {
                            setBusyId(batch.id);
                            await onLock(batch.id);
                            setBusyId(null);
                          }}
                        >
                          {busyId === batch.id ? "Locking…" : "Finalize & lock"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {openBatch && (
        <Modal
          open
          onClose={() => setOpenBatch(null)}
          title={`Offering batch ${openBatch.serviceDate}`}
          description={openBatch.serviceCategory}
          footer={
            <>
              <Button size="sm" variant="outline" className="text-xs" onClick={() => window.print()}>
                Print count sheet
              </Button>
              <Button size="sm" variant="ghost" className="text-xs" onClick={() => setOpenBatch(null)}>
                Close
              </Button>
            </>
          }
        >
          <dl className="divide-y divide-border text-[11px]">
            <Row label="Batch ID" value={openBatch.id} />
            <Row label="Cash counted" value={formatMoney(openBatch.cashMinor)} />
            <Row label="Online / GCash" value={formatMoney(openBatch.onlineMinor)} />
            <Row label="Checks" value={formatMoney(openBatch.checksMinor)} />
            <Row label="Total" value={formatMoney(openBatch.totalMinor)} strong />
            <Row label="Counter 1" value={openBatch.counter1} />
            <Row label="Counter 2" value={openBatch.counter2} />
            <Row label="Status" value={openBatch.status} />
            {openBatch.lockedAt && <Row label="Locked at" value={openBatch.lockedAt} />}
          </dl>
          <CashChainPanel
            batch={openBatch}
            churchId={churchId}
            onDone={(result) => {
              setOpenBatch(null);
              onStepDone(result);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{value}</dd>
    </div>
  );
}

/* --------------------------------------------------------------- donations */

function DonationsSection({
  donations,
  campaign,
  onCampaign,
  onNew,
}: {
  donations: DonationRecord[];
  campaign: string;
  onCampaign: (campaign: string) => void;
  onNew: () => void;
}) {
  const shown = campaign === "all" ? donations : donations.filter((d) => d.campaign === campaign);
  const total = shown.reduce((sum, d) => sum + d.amountMinor, 0);

  return (
    <Panel
      title="Donations & designated giving"
      description="Each gift lands in the fund chosen for its campaign, so restricted money stays restricted."
      actions={
        <>
          <select
            aria-label="Campaign filter"
            value={campaign}
            onChange={(e) => onCampaign(e.target.value)}
            className="h-7 rounded-md border border-input bg-background px-2 text-[11px]"
          >
            <option value="all">All campaigns</option>
            {donationCampaigns.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <Button size="sm" className="text-xs" onClick={onNew}>
            + Record donation
          </Button>
        </>
      }
      padded={false}
    >
      {shown.length === 0 ? (
        <Empty
          icon={HandCoins}
          title="No donations recorded yet"
          text="Record a gift and pick its campaign — it will post to the matching fund account."
          action={
            <Button size="sm" className="text-xs" onClick={onNew}>
              Record donation
            </Button>
          }
        />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
                <tr>
                  {["Date", "Campaign", "Donor", "Method", "Reference", "Amount"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((donation) => (
                  <tr key={donation.id} className="hover:bg-muted/30">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{donation.receivedAt}</td>
                    <td className="px-3 py-2">{donation.campaign}</td>
                    <td className="px-3 py-2">{donation.anonymous ? "Anonymous" : donation.donorName ?? "—"}</td>
                    <td className="px-3 py-2">{paymentMethodLabels[donation.method]}</td>
                    <td className="px-3 py-2 text-muted-foreground">{donation.reference ?? "—"}</td>
                    <td className="px-3 py-2 text-right font-medium"><Money minor={donation.amountMinor} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-3 py-2 text-[11px]">
            {shown.length} gift{shown.length === 1 ? "" : "s"} · <span className="font-semibold tabular-nums">{formatMoney(total)}</span>
          </p>
        </>
      )}
    </Panel>
  );
}

/* ---------------------------------------------------------------- expenses */

function ExpensesSection({
  expenses,
  query,
  status,
  onQuery,
  onStatus,
  onNew,
  onApprove,
  onReject,
  onSecond,
  onDisburse,
  onVoid,
}: {
  expenses: ExpenseRecord[];
  query: string;
  status: "all" | ExpenseStatus;
  onQuery: (value: string) => void;
  onStatus: (value: "all" | ExpenseStatus) => void;
  onNew: () => void;
  onApprove: (expense: ExpenseRecord) => void;
  onReject: (expense: ExpenseRecord) => void;
  onSecond: (expense: ExpenseRecord) => void;
  onDisburse: (expense: ExpenseRecord) => void;
  onVoid: (expense: ExpenseRecord) => void;
}) {
  return (
    <div className="space-y-3">
      <Notice tone="blue">
        The person who requests an expense cannot approve it. Amounts of ₱20,000 and up need a second approver, and
        nothing approved is ever deleted — it is voided with a reason.
      </Notice>

      <Panel
        title="Expenses & disbursements"
        description="Request → approve → disburse. Every step is logged."
        actions={
          <Button size="sm" className="text-xs" onClick={onNew}>
            + New expense request
          </Button>
        }
        padded={false}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <input
            aria-label="Search expenses"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Search payee, purpose or requester"
            className="h-7 w-full max-w-xs rounded-md border border-input bg-background px-2 text-[11px]"
          />
          <select
            aria-label="Status filter"
            value={status}
            onChange={(e) => onStatus(e.target.value as "all" | ExpenseStatus)}
            className="h-7 rounded-md border border-input bg-background px-2 text-[11px]"
          >
            <option value="all">All statuses</option>
            {(["requested", "approved", "rejected", "paid", "void"] as ExpenseStatus[]).map((s) => (
              <option key={s} value={s}>
                {expenseStatusLabels[s]}
              </option>
            ))}
          </select>
        </div>

        {expenses.length === 0 ? (
          <Empty
            icon={Receipt}
            title="No expense requests match"
            text="Clear the filters, or start a request for a bill the church needs to pay."
            action={<Button size="sm" className="text-xs" onClick={onNew}>New expense request</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
                <tr>
                  {["Payee", "Category", "Amount", "Requested by", "Approved by", "Status", "Actions"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {expenses.map((expense) => {
                  const needsSecond = requiresDualApproval(expense.amountMinor) && !expense.secondApprover;
                  return (
                    <tr key={expense.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <span className="block truncate font-medium">{expense.payee}</span>
                        <span className="block max-w-[200px] truncate text-[10px] text-muted-foreground">{expense.purpose}</span>
                      </td>
                      <td className="px-3 py-2">{expense.category}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-medium">
                        <Money minor={expense.amountMinor} />
                        {needsSecond && (
                          <span className="ml-1 text-[9px] uppercase text-amber-700">dual</span>
                        )}
                      </td>
                      <td className="max-w-[140px] truncate px-3 py-2 text-muted-foreground">{expense.requestedBy}</td>
                      <td className="max-w-[140px] truncate px-3 py-2 text-muted-foreground">
                        {expense.approvedBy ?? "—"}
                        {expense.secondApprover && ` + ${expense.secondApprover}`}
                      </td>
                      <td className="px-3 py-2">
                        <Pill tone={statusTone[expense.status]}>{expenseStatusLabels[expense.status]}</Pill>
                        {expense.rejectedReason && (
                          <span className="mt-1 block max-w-[160px] truncate text-[10px] text-muted-foreground">
                            {expense.rejectedReason}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {expense.status === "requested" && (
                          <>
                            <RowLink onClick={() => onApprove(expense)} label="Approve" icon="check" />
                            <RowLink onClick={() => onReject(expense)} label="Reject" icon="x" />
                          </>
                        )}
                        {expense.status === "approved" && needsSecond && (
                          <RowLink onClick={() => onSecond(expense)} label="2nd approval" icon="check" />
                        )}
                        {expense.status === "approved" && !needsSecond && (
                          <RowLink onClick={() => onDisburse(expense)} label="Disburse" icon="check" />
                        )}
                        {expense.status !== "void" && (
                          <RowLink onClick={() => onVoid(expense)} label="Void" icon="x" />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function RowLink({ onClick, label, icon }: { onClick: () => void; label: string; icon: "check" | "x" }) {
  return (
    <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[10px] text-muted-foreground hover:text-foreground" onClick={onClick}>
      {icon === "check" ? <Check className="mr-1 h-3 w-3" /> : <X className="mr-1 h-3 w-3" />}
      {label}
    </Button>
  );
}

/* ------------------------------------------------------------ transactions */

function TransactionsSection({
  transactions,
  query,
  kind,
  onQuery,
  onKind,
}: {
  transactions: TransactionRecord[];
  query: string;
  kind: "all" | "inflow" | "outflow" | "transfer";
  onQuery: (value: string) => void;
  onKind: (value: "all" | "inflow" | "outflow" | "transfer") => void;
}) {
  // The running balance only means something oldest-first, so it is worked out
  // in date order first and then shown against each row of the displayed list.
  const ordered = [...transactions].sort(
    (a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id),
  );
  const balances = new Map<string, number>();
  let running = 0;
  for (const txn of ordered) {
    running += txn.kind === "outflow" ? -txn.amountMinor : txn.amountMinor;
    balances.set(txn.id, running);
  }

  function exportCsv() {
    const rows = [
      ["Date", "Reference", "Type", "Memo", "Amount", "Status"],
      ...transactions.map((t) => [
        t.occurredAt,
        t.reference,
        t.kind,
        (t.memo ?? "").replace(/,/g, " "),
        (t.amountMinor / 100).toFixed(2),
        t.status,
      ]),
    ];
    const csv = rows.map((row) => row.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "finance-ledger.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Panel
      title="Financial transactions"
      description="The master ledger. Only posted entries appear here; voids keep a reversing entry."
      actions={
        <>
          <Button size="sm" variant="outline" className="text-xs" onClick={exportCsv}>
            Export CSV
          </Button>
          <Button size="sm" variant="outline" className="text-xs" onClick={() => window.print()}>
            Print ledger
          </Button>
        </>
      }
      padded={false}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <input
          aria-label="Search ledger"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Search reference, memo or source"
          className="h-7 w-full max-w-xs rounded-md border border-input bg-background px-2 text-[11px]"
        />
        <select
          aria-label="Type filter"
          value={kind}
          onChange={(e) => onKind(e.target.value as typeof kind)}
          className="h-7 rounded-md border border-input bg-background px-2 text-[11px]"
        >
          <option value="all">All movements</option>
          <option value="inflow">Inflows</option>
          <option value="outflow">Outflows</option>
          <option value="transfer">Transfers</option>
        </select>
      </div>

      {transactions.length === 0 ? (
        <Empty icon={FileText} title="The ledger is empty" text="Lock an offering batch or pay an expense and it will appear here." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
              <tr>
                {["Date", "Reference", "Type", "Memo", "Amount", "Running"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {transactions.map((txn) => {
                const balance = balances.get(txn.id) ?? 0;
                return (
                  <tr key={txn.id} className="hover:bg-muted/30">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{txn.occurredAt}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[10px]">{txn.reference}</td>
                    <td className="px-3 py-2">
                      <Pill tone={txn.kind === "outflow" ? "red" : txn.kind === "transfer" ? "blue" : "green"}>{txn.kind}</Pill>
                    </td>
                    <td className="max-w-[240px] truncate px-3 py-2 text-muted-foreground">{txn.memo ?? "—"}</td>
                    <td className={`whitespace-nowrap px-3 py-2 text-right font-medium ${txn.kind === "outflow" ? "text-rose-700" : "text-emerald-700"}`}>
                      {txn.kind === "outflow" ? "−" : "+"}
                      <Money minor={txn.amountMinor} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-muted-foreground"><Money minor={balance} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------- funds */

function FundsSection({ snapshot, onAdd }: { snapshot: FinanceSnapshot; onAdd: () => void }) {
  return (
    <div className="space-y-4">
      <Panel
        title="Accounts"
        description="Bank, petty cash and digital wallets. Balances come from the ledger, not from typing."
        actions={
          <Button size="sm" className="text-xs" onClick={onAdd}>
            + Add fund or account
          </Button>
        }
        padded={false}
      >
        {snapshot.accounts.length === 0 ? (
          <Empty
            icon={Landmark}
            title="No accounts yet"
            text="Add the church's bank account, petty cash box or GCash wallet to start tracking balances."
            action={<Button size="sm" className="text-xs" onClick={onAdd}>Add account</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
                <tr>
                  {["Account", "Type", "Fund", "Opening", "Balance"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {snapshot.accounts.map((account) => {
                  const fund = snapshot.funds.find((f) => f.id === account.fundId);
                  return (
                    <tr key={account.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2 font-medium">{account.name}</td>
                      <td className="px-3 py-2">{accountKindLabels[account.kind]}</td>
                      <td className="px-3 py-2 text-muted-foreground">{fund?.name ?? "—"}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground"><Money minor={account.openingMinor} /></td>
                      <td className={`px-3 py-2 text-right font-medium ${account.balanceMinor < 0 ? "text-rose-700" : ""}`}>
                        <Money minor={account.balanceMinor} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Funds" description="What each pool of money may be spent on." padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
              <tr>
                {["Fund", "Restriction", "Balance"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {snapshot.funds.map((fund) => {
                const balance = fundBalance(snapshot, fund.id);
                return (
                  <tr key={fund.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2 font-medium">{fund.name}</td>
                    <td className="px-3 py-2">
                      <Pill tone={fund.restriction === "unrestricted" ? "gray" : "amber"}>
                        {fund.restriction.replace(/-/g, " ")}
                      </Pill>
                    </td>
                    <td className={`px-3 py-2 text-right font-medium ${balance < 0 ? "text-rose-700" : ""}`}>
                      <Money minor={balance} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

/* ----------------------------------------------------------------- budgets */

function BudgetsSection({ budgets, onNew }: { budgets: BudgetRecord[]; onNew: () => void }) {
  return (
    <Panel
      title="Department budgets"
      description="Green up to 75% spent, amber to 90%, red beyond. Above 90% new expenses need board review."
      actions={
        <Button size="sm" className="text-xs" onClick={onNew}>
          + Create department budget
        </Button>
      }
    >
      {budgets.length === 0 ? (
        <Empty
          icon={PiggyBank}
          title="No budgets yet"
          text="Set an approved amount per department so spending can be measured against it."
          action={<Button size="sm" className="text-xs" onClick={onNew}>Create budget</Button>}
        />
      ) : (
        <ul className="space-y-3">
          {budgets.map((budget) => {
            const state = budgetStatus(budget.approvedMinor, budget.spentMinor);
            const percent = budgetPercent(budget.approvedMinor, budget.spentMinor);
            const remaining = budget.approvedMinor - budget.spentMinor;
            const tone = state === "healthy" ? "green" : state === "near-limit" ? "amber" : "red";
            return (
              <li key={budget.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[11px] font-medium">
                    {budget.department} <span className="text-muted-foreground">· {budget.period}</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    <Money minor={budget.approvedMinor} /> approved · <Money minor={budget.spentMinor} /> spent ·{" "}
                    <Money minor={remaining} /> left
                  </p>
                </div>
                <div className="mt-1">
                  <Meter percent={percent} tone={tone} />
                </div>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {percent}% used{state === "over-budget" ? " — flagged for special review" : state === "near-limit" ? " — nearing the limit" : ""}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/* ----------------------------------------------------------------- reports */

function ReportsSection({ snapshot, summary }: { snapshot: FinanceSnapshot; summary: FinanceSummary }) {
  const totals = ledgerTotals(snapshot);
  const perFund = snapshot.funds.map((fund) => ({ fund, balance: fundBalance(snapshot, fund.id) }));
  const totalAssets = perFund.reduce((sum, row) => sum + row.balance, 0);

  return (
    <div className="space-y-4">
      <Panel title="Statement of income & expenses" description="All posted movements, to date.">
        <dl className="space-y-1 text-[11px] text-foreground">
          <Row label="Total inflows" value={formatMoney(totals.inflow)} />
          <Row label="Total outflows" value={formatMoney(totals.outflow)} />
          <Row label="Void reversals" value={formatMoney(totals.reversals)} />
          <Row label="Net" value={formatMoney(totals.net)} strong />
          <Row label="Income this month" value={formatMoney(summary.incomeMonthMinor)} />
          <Row label="Expenses this month" value={formatMoney(summary.expenseMonthMinor)} />
        </dl>
      </Panel>

      <Panel title="Statement of financial position" description="Fund balances by restriction." padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
              <tr>
                {["Fund", "Restriction", "Balance"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {perFund.map(({ fund, balance }) => (
                <tr key={fund.id}>
                  <td className="px-3 py-2 font-medium">{fund.name}</td>
                  <td className="px-3 py-2 text-muted-foreground">{fund.restriction.replace(/-/g, " ")}</td>
                  <td className="px-3 py-2 text-right font-medium"><Money minor={balance} /></td>
                </tr>
              ))}
              <tr className="bg-muted/30">
                <td className="px-3 py-2 font-semibold" colSpan={2}>Total assets</td>
                <td className="px-3 py-2 text-right font-semibold"><Money minor={totalAssets} /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Budget variance" description="Approved against actually spent." padded={false}>
        {snapshot.budgets.length === 0 ? (
          <Empty icon={BarChart3} title="No budgets to compare" text="Create a budget and this report fills itself in." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
                <tr>
                  {["Department", "Approved", "Spent", "Variance"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 text-left font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {snapshot.budgets.map((budget) => (
                  <tr key={budget.id}>
                    <td className="px-3 py-2">{budget.department}</td>
                    <td className="px-3 py-2 text-right"><Money minor={budget.approvedMinor} /></td>
                    <td className="px-3 py-2 text-right"><Money minor={budget.spentMinor} /></td>
                    <td className={`px-3 py-2 text-right ${budget.spentMinor > budget.approvedMinor ? "text-rose-700" : ""}`}>
                      <Money minor={budget.approvedMinor - budget.spentMinor} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="text-xs" onClick={() => window.print()}>
          Print report pack
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- users */

function UsersSection({ assignments, onAssign }: { assignments: AssignmentRecord[]; onAssign: () => void }) {
  return (
    <div className="space-y-3">
      <Notice tone="blue">
        These are finance duties, not church membership roles. Each duty is granted separately so counting, approving
        and disbursing never sit with one person.
      </Notice>

      <Panel
        title="Finance team"
        description="Who may count, record, approve, disburse and reconcile."
        actions={
          <Button size="sm" className="text-xs" onClick={onAssign}>
            + Assign finance role
          </Button>
        }
        padded={false}
      >
        {assignments.length === 0 ? (
          <Empty
            icon={ShieldCheck}
            title="No finance team assigned"
            text="Assign the counters, bookkeeper, approver, treasurer and auditor."
            action={<Button size="sm" className="text-xs" onClick={onAssign}>Assign finance role</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap px-3 py-2 text-left font-semibold">Name</th>
                  <th className="whitespace-nowrap px-3 py-2 text-left font-semibold">Finance role</th>
                  {financeDuties.map((duty) => (
                    <th key={duty} className="whitespace-nowrap px-3 py-2 text-center font-semibold capitalize">
                      {duty}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {assignments.map((assignment) => {
                  const perms = parsePermissions(JSON.stringify(assignment.permissions));
                  return (
                    <tr key={assignment.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <span className="block font-medium">{assignment.fullName}</span>
                        {assignment.email && <span className="block text-[10px] text-muted-foreground">{assignment.email}</span>}
                      </td>
                      <td className="px-3 py-2">{financeRoleLabel(assignment.roleSlug)}</td>
                      {financeDuties.map((duty) => (
                        <td key={duty} className="px-3 py-2 text-center">
                          {perms[duty] ? (
                            <Check className="mx-auto h-3.5 w-3.5 text-emerald-700" aria-label="allowed" />
                          ) : (
                            <X className="mx-auto h-3.5 w-3.5 text-muted-foreground" aria-label="not allowed" />
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Default duties per role" description="The preset each role starts with.">
        <ul className="divide-y divide-border text-[11px]">
          {financeRoles.map((role) => (
            <li key={role.slug} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-medium">{role.label}</span>
              <span className="text-[10px] text-muted-foreground">
                {role.slug === "offering-counter"
                  ? "count, record"
                  : role.slug === "bookkeeper"
                    ? "record"
                    : role.slug === "finance-approver"
                      ? "approve"
                      : role.slug === "treasurer"
                        ? "record, disburse, reconcile"
                        : "reconcile"}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
