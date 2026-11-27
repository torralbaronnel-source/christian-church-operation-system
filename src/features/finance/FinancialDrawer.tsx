import { ArrowLeftRight, FileText, HandCoins, Receipt, ShieldCheck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  formatMoney,
  ledgerHistorySteps,
  recordedByOf,
  type AccountRecord,
  type BatchRecord,
  type ExpenseRecord,
  type FundRecord,
  type LedgerHistoryEntry,
  type TransactionRecord,
} from "./finance-directory";
import { Money, Pill, type Tone } from "./finance-ui";

// A slide-over drawer, not a page. Clicking a row in the ledger or an expense
// used to mean leaving the cockpit; now the detail opens on top of it and closes
// again with the same X, so nobody loses their place.

export type DrawerTarget =
  | { kind: "transaction"; transaction: TransactionRecord }
  | { kind: "expense"; expense: ExpenseRecord }
  | { kind: "batch"; batch: BatchRecord }
  | { kind: "none" };

type TimelineStep = { label: string; at?: string | undefined; note?: string | undefined; done: boolean };

const transactionTone: Record<TransactionRecord["kind"], Tone> = {
  inflow: "green",
  outflow: "red",
  transfer: "blue",
};

const expenseTone: Record<string, Tone> = {
  requested: "amber",
  approved: "blue",
  rejected: "red",
  paid: "green",
  void: "gray",
};

const expenseTimeline = (expense: ExpenseRecord): TimelineStep[] => [
  { label: "Requested", at: expense.createdAt, note: expense.requestedBy, done: true },
  {
    label: "Approved",
    at: expense.approvedBy ? expense.createdAt : undefined,
    note: expense.approvedBy ?? "Waiting on an approver",
    done: Boolean(expense.approvedBy),
  },
  {
    label: "Second approval",
    note: expense.secondApprover ?? "Not needed",
    done: Boolean(expense.secondApprover),
  },
  {
    label: "Disbursed",
    at: expense.paidAt,
    note: expense.method ? `${expense.method}${expense.checkNo ? ` · ${expense.checkNo}` : ""}` : "Not paid yet",
    done: expense.status === "paid",
  },
];

const batchTimeline = (batch: BatchRecord): TimelineStep[] => [
  { label: "Counted", at: batch.serviceDate, note: `${batch.counter1} & ${batch.counter2}`, done: batch.status !== "draft" },
  { label: "Sealed bag", note: batch.bagNo ? `Bag ${batch.bagNo} — ${batch.headUsher ?? "handed over"}` : "No bag recorded", done: Boolean(batch.bagNo) },
  { label: "Batch locked", at: batch.lockedAt, done: batch.status === "locked" },
  {
    label: "Bank deposit",
    at: batch.depositAt,
    note: batch.depositRef ? `Slip ${batch.depositRef}` : "Not banked yet",
    done: Boolean(batch.depositAt),
  },
];

const transactionTimeline = (txn: TransactionRecord): TimelineStep[] => [
  { label: "Posted", at: txn.occurredAt, done: true },
  {
    label: "Status",
    note: txn.status === "void" ? `Voided — ${txn.voidReason ?? "no reason recorded"}` : "Standing entry",
    done: txn.status === "posted",
  },
  {
    label: "Reversal",
    note: txn.reversalOf ? `Reverses ${txn.reversalOf}` : "None",
    done: Boolean(txn.reversalOf),
  },
];

function StepList({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((step) => (
        <li key={step.label} className="flex gap-2">
          <span
            className={`mt-1 h-2 w-2 shrink-0 rounded-full ${step.done ? "bg-emerald-500" : "bg-muted-foreground/40"}`}
            aria-hidden
          />
          <div className="min-w-0">
            <p className="text-[11px] font-medium">
              {step.label}
              {step.at && <span className="ml-1 font-normal text-muted-foreground">· {step.at.slice(0, 10)}</span>}
            </p>
            {step.note && <p className="text-[10px] text-muted-foreground">{step.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Facts({ rows }: { rows: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="divide-y divide-border text-[11px]">
      {rows.map((row) => (
        <div key={row.label} className="flex items-start justify-between gap-3 py-1.5">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="min-w-0 max-w-[60%] truncate text-right font-medium">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function FinancialDrawer({
  target,
  accounts,
  funds,
  history,
  historyState,
  onClose,
  onVoid,
}: {
  target: DrawerTarget;
  accounts: AccountRecord[];
  funds: FundRecord[];
  /** The entry's trail, once read. `undefined` means it is not loaded. */
  history?: LedgerHistoryEntry[] | undefined;
  historyState?: "loading" | "ready" | "unavailable" | undefined;
  onClose: () => void;
  onVoid?: (expense: ExpenseRecord) => void;
}) {
  const open = target.kind !== "none";
  // Who recorded it, and what happened since. Both come from the trail, so an
  // entry with no trail shows neither rather than a guessed name.
  const recordedBy = target.kind === "transaction" && history ? recordedByOf(history) : undefined;
  const trail = target.kind === "transaction" && history && history.length ? ledgerHistorySteps(history) : undefined;
  const accountName = (id?: string | undefined) =>
    id ? (accounts.find((a) => a.id === id)?.name ?? id) : "Unassigned";
  const fundName = (id?: string | undefined) => (id ? (funds.find((f) => f.id === id)?.name ?? "—") : "—");

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        {target.kind === "transaction" && (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2 text-sm">
                <ArrowLeftRight className="h-4 w-4" aria-hidden />
                Ledger entry
              </SheetTitle>
              <SheetDescription className="text-[11px]">
                Where this money moved and what it touched.
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 space-y-5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
                <span className="min-w-0 truncate font-mono text-[11px]">{target.transaction.reference}</span>
                <Pill tone={transactionTone[target.transaction.kind]}>{target.transaction.kind}</Pill>
              </div>
              <Facts
                rows={[
                  { label: "Amount", value: <Money minor={target.transaction.amountMinor} /> },
                  { label: "Date", value: target.transaction.occurredAt.slice(0, 10) },
                  { label: "Account", value: accountName(target.transaction.accountId) },
                  { label: "Fund", value: fundName(target.transaction.fundId) },
                  { label: "Memo", value: target.transaction.memo ?? "—" },
                  { label: "Source", value: target.transaction.sourceType ?? "—" },
                  { label: "Recorded by", value: recordedBy ?? "Not in the trail" },
                ]}
              />
              <Section title="Audit trail">
                {historyState === "loading" && (
                  <p className="text-[11px] text-muted-foreground">Reading the trail...</p>
                )}
                {historyState === "unavailable" && (
                  <p className="text-[11px] text-muted-foreground">
                    The trail for this entry could not be read, so who recorded it is unknown.
                  </p>
                )}
                <StepList steps={trail ?? transactionTimeline(target.transaction)} />
                {trail && (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    {trail.length} change{trail.length === 1 ? "" : "s"} on record. A posted entry is
                    only ever reversed, never deleted.
                  </p>
                )}
              </Section>
            </div>
          </>
        )}

        {target.kind === "expense" && (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2 text-sm">
                <Receipt className="h-4 w-4" aria-hidden />
                Expense voucher
              </SheetTitle>
              <SheetDescription className="text-[11px]">
                Who asked, who signed, and where the money came from.
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 space-y-5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
                <span className="min-w-0 truncate text-[11px] font-medium">{target.expense.payee}</span>
                <Pill tone={expenseTone[target.expense.status] ?? "gray"}>{target.expense.status}</Pill>
              </div>
              <Facts
                rows={[
                  { label: "Amount", value: <Money minor={target.expense.amountMinor} /> },
                  { label: "Purpose", value: target.expense.purpose },
                  { label: "Category", value: target.expense.category },
                  { label: "Fund", value: fundName(target.expense.fundId) },
                  { label: "Paid from", value: accountName(target.expense.disbursedFromAccountId) },
                  { label: "Check no.", value: target.expense.checkNo ?? "—" },
                  ...(target.expense.rejectedReason
                    ? [{ label: "Reason", value: target.expense.rejectedReason }]
                    : []),
                ]}
              />
              <Section title="Audit trail">
                <StepList steps={expenseTimeline(target.expense)} />
              </Section>
              <Section title="Receipt">
                {target.expense.attachmentUrl ? (
                  <a
                    href={target.expense.attachmentUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-[11px] hover:bg-muted/40"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden />
                    Open the attached receipt
                  </a>
                ) : (
                  <p className="text-[11px] text-muted-foreground">No receipt was attached to this voucher.</p>
                )}
              </Section>
              {(target.expense.status === "approved" || target.expense.status === "paid") && onVoid && (
                <Button size="sm" variant="outline" className="text-xs" onClick={() => onVoid(target.expense)}>
                  Void with a reason
                </Button>
              )}
            </div>
          </>
        )}

        {target.kind === "batch" && (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2 text-sm">
                <HandCoins className="h-4 w-4" aria-hidden />
                Offering batch
              </SheetTitle>
              <SheetDescription className="text-[11px]">
                Counted, bagged, banked — the whole custody chain.
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 space-y-5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
                <span className="min-w-0 truncate text-[11px] font-medium">
                  {target.batch.serviceDate} · {target.batch.serviceCategory}
                </span>
                <Pill tone={target.batch.status === "locked" ? "green" : "amber"}>
                  {target.batch.status}
                </Pill>
              </div>
              <Facts
                rows={[
                  { label: "Total", value: <Money minor={target.batch.totalMinor} /> },
                  { label: "Cash", value: <Money minor={target.batch.cashMinor} /> },
                  { label: "Checks", value: <Money minor={target.batch.checksMinor} /> },
                  { label: "Online", value: <Money minor={target.batch.onlineMinor} /> },
                  { label: "Counted by", value: `${target.batch.counter1} & ${target.batch.counter2}` },
                  { label: "Landed in", value: accountName(target.batch.targetAccountId) },
                  { label: "Banked into", value: accountName(target.batch.depositAccountId) },
                ]}
              />
              <Section title="Custody chain">
                <StepList steps={batchTimeline(target.batch)} />
              </Section>
            </div>
          </>
        )}

        <div className="mt-6 flex items-center justify-between gap-2 border-t border-border pt-3">
          <p className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <ShieldCheck className="h-3 w-3" aria-hidden />
            Ledger entries are never deleted — voids keep a reversal.
          </p>
          <Button size="sm" variant="outline" className="text-xs" onClick={onClose}>
            Close
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** A small badge showing a money total without a currency formatter call. */
export function DrawerMoney({ minor }: { minor: number }) {
  return <span className="tabular-nums">{formatMoney(minor)}</span>;
}

/** Icon for an account kind, shared by the cockpit cards. */
export function AccountIcon({ className = "" }: { className?: string }) {
  return <Wallet className={`h-3.5 w-3.5 ${className}`} aria-hidden />;
}
