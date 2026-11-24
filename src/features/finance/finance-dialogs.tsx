import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, Modal, Notice, SubmitButton } from "./finance-ui";
import { ministryDirectory } from "@/lib/ministry-directory";
import {
  cashDenominations,
  defaultFinancePermissions,
  disbursementMethods,
  donationCampaigns,
  expenseCategories,
  financeDuties,
  financeRoles,
  formatMoney,
  givingTypeLabels,
  givingTypes,
  needsReference,
  parseMoneyToMinor,
  paymentMethodLabels,
  paymentMethods,
  serviceCategories,
  type AssignmentRecord,
  type AccountRecord,
  type DenominationCount,
  type DisbursementMethod,
  type ExpenseRecord,
  type FundRecord,
  type GivingType,
  type PaymentMethod,
  type ServiceCategory,
} from "./finance-directory";

// Every dialog here validates on the client before it calls the server, so a
// clerk sees the problem at the field instead of after a round trip. The server
// re-checks the same rules — the client check is courtesy, not the guard.

type Done = { ok: boolean; error?: string };

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function money(raw: string): number | undefined {
  try {
    return parseMoneyToMinor(raw);
  } catch {
    return undefined;
  }
}

/* ------------------------------------------------- offering batch counting */

export function BatchDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: {
    serviceDate: string;
    serviceCategory: string;
    counter1: string;
    counter2: string;
    lines: DenominationCount[];
    onlineMinor: number;
    checksMinor: number;
    notes?: string;
  }) => Promise<Done>;
}) {
  const [serviceDate, setServiceDate] = useState(today());
  const [category, setCategory] = useState<string>(serviceCategories[0]);
  const [counter1, setCounter1] = useState("");
  const [counter2, setCounter2] = useState("");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [coins, setCoins] = useState("");
  const [online, setOnline] = useState("");
  const [checks, setChecks] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lines: DenominationCount[] = cashDenominations
    .map((value) => ({ value, count: Math.max(0, Math.trunc(Number(counts[String(value)] ?? 0)) || 0) }))
    .filter((line) => line.count > 0);
  const coinsMinor = money(coins) ?? 0;
  const cashMinor = lines.reduce((sum, line) => sum + line.value * 100 * line.count, 0) + coinsMinor;
  const onlineMinor = money(online) ?? 0;
  const checksMinor = money(checks) ?? 0;
  const total = cashMinor + onlineMinor + checksMinor;

  function reset() {
    setServiceDate(today());
    setCategory(serviceCategories[0]);
    setCounter1("");
    setCounter2("");
    setCounts({});
    setCoins("");
    setOnline("");
    setChecks("");
    setNotes("");
    setError(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!counter1.trim() || !counter2.trim()) {
      setError("Two counters are required before a batch can be saved.");
      return;
    }
    if (counter1.trim().toLowerCase() === counter2.trim().toLowerCase()) {
      setError("The two counters must be different people.");
      return;
    }
    if (total <= 0) {
      setError("Count the cash, online or checks — the total must be above zero.");
      return;
    }
    setBusy(true);
    const result = await onSubmit({
      serviceDate,
      serviceCategory: category,
      counter1: counter1.trim(),
      counter2: counter2.trim(),
      lines,
      onlineMinor,
      checksMinor,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not save the batch.");
      return;
    }
    reset();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title="New offering batch"
      description="Two counters must sign off before this batch can be locked."
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="finance-dialog-form" label="Save batch" />
        </>
      }
    >
      <form id="finance-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Service date" id="batch-date">
            <Input id="batch-date" type="date" value={serviceDate} onChange={(e) => setServiceDate(e.target.value)} className="h-8 text-xs" required />
          </Field>
          <Field label="Service" id="batch-service">
            <select
              id="batch-service"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {serviceCategories.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="rounded-md border border-border p-3">
          <p className="text-[11px] font-medium">Cash denominations</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {cashDenominations.map((value) => (
              <label key={value} className="flex items-center gap-2 text-[11px]">
                <span className="w-16 shrink-0 tabular-nums text-muted-foreground">₱{value}</span>
                <span className="text-muted-foreground">×</span>
                <Input
                  aria-label={`Count of ${value} peso bills`}
                  type="number"
                  min={0}
                  step={1}
                  value={counts[String(value)] ?? ""}
                  onChange={(e) => setCounts((prev) => ({ ...prev, [String(value)]: e.target.value }))}
                  className="h-7 text-xs tabular-nums"
                />
              </label>
            ))}
            <label className="flex items-center gap-2 text-[11px]">
              <span className="w-16 shrink-0 text-muted-foreground">Coins</span>
              <span className="text-muted-foreground">₱</span>
              <Input
                aria-label="Coins total in pesos"
                placeholder="0.00"
                value={coins}
                onChange={(e) => setCoins(e.target.value)}
                className="h-7 text-xs tabular-nums"
              />
            </label>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            Cash counted: <span className="font-medium tabular-nums text-foreground">{formatMoney(cashMinor)}</span>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Online / GCash" id="batch-online">
            <Input id="batch-online" placeholder="0.00" value={online} onChange={(e) => setOnline(e.target.value)} className="h-8 text-xs tabular-nums" />
          </Field>
          <Field label="Checks" id="batch-checks">
            <Input id="batch-checks" placeholder="0.00" value={checks} onChange={(e) => setChecks(e.target.value)} className="h-8 text-xs tabular-nums" />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="First counter" id="batch-counter1">
            <Input id="batch-counter1" value={counter1} onChange={(e) => setCounter1(e.target.value)} className="h-8 text-xs" placeholder="Deacon name" required />
          </Field>
          <Field label="Second counter" id="batch-counter2">
            <Input id="batch-counter2" value={counter2} onChange={(e) => setCounter2(e.target.value)} className="h-8 text-xs" placeholder="Second person" required />
          </Field>
        </div>

        <Field label="Notes (optional)" id="batch-notes">
          <Textarea id="batch-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
        </Field>

        <p className="rounded-md bg-muted/50 px-3 py-2 text-[11px]">
          Batch total: <span className="font-semibold tabular-nums">{formatMoney(total)}</span>
        </p>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------- donations */

export function DonationDialog({
  open,
  onClose,
  funds,
  onSubmit,
  onPrinciples,
}: {
  open: boolean;
  onClose: () => void;
  funds: FundRecord[];
  onSubmit: (input: {
    campaign: string;
    donorName?: string;
    anonymous: boolean;
    method: PaymentMethod;
    reference?: string;
    amount: string;
    receivedAt: string;
    fundId?: string;
    notes?: string;
  }) => Promise<Done>;
  onPrinciples?: () => void;
}) {
  const [campaign, setCampaign] = useState<string>(donationCampaigns[0]);
  const [donor, setDonor] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [receivedAt, setReceivedAt] = useState(today());
  const [fundId, setFundId] = useState(funds[0]?.id ?? "");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsRef = method !== "cash" && method !== "in-kind";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const minor = money(amount);
    if (minor === undefined || minor <= 0) {
      setError("Enter the donation amount, like 1500.00.");
      return;
    }
    if (!anonymous && !donor.trim()) {
      setError("Enter the donor name, or mark the gift anonymous.");
      return;
    }
    if (needsRef && !reference.trim()) {
      setError("A reference number is required for this payment method.");
      return;
    }
    setBusy(true);
    const result = await onSubmit({
      campaign,
      anonymous,
      method,
      amount,
      receivedAt,
      ...(anonymous ? {} : { donorName: donor.trim() }),
      ...(reference.trim() ? { reference: reference.trim() } : {}),
      ...(fundId ? { fundId } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not record the donation.");
      return;
    }
    setDonor("");
    setAmount("");
    setReference("");
    setNotes("");
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title="Record donation"
      description="Every gift is routed into a fund, so restricted money stays restricted."
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="finance-dialog-form" label="Save donation" />
        </>
      }
    >
      <form id="finance-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}

        <Field label="Campaign" id="don-campaign">
          <select
            id="don-campaign"
            value={campaign}
            onChange={(e) => setCampaign(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            {donationCampaigns.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" id="don-amount" error={undefined}>
            <Input id="don-amount" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-8 text-xs tabular-nums" required />
          </Field>
          <Field label="Date received" id="don-date">
            <Input id="don-date" type="date" value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} className="h-8 text-xs" required />
          </Field>
        </div>

        <label className="flex items-center gap-2 text-[11px]">
          <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} className="h-3.5 w-3.5" />
          Anonymous / open basket gift
        </label>

        {!anonymous && (
          <Field label="Donor name" id="don-donor" hint="Donor amounts stay private to the treasurer and finance head.">
            <Input id="don-donor" value={donor} onChange={(e) => setDonor(e.target.value)} className="h-8 text-xs" />
          </Field>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Payment method" id="don-method">
            <select
              id="don-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {paymentMethods.map((m) => (
                <option key={m} value={m}>
                  {paymentMethodLabels[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={needsRef ? "Reference / check no." : "Reference (optional)"} id="don-ref">
            <Input id="don-ref" value={reference} onChange={(e) => setReference(e.target.value)} className="h-8 text-xs" />
          </Field>
        </div>

        <Field label="Fund" id="don-fund" hint="Restricted funds (building, missions) cannot be spent on general bills.">
          <select
            id="don-fund"
            value={fundId}
            onChange={(e) => setFundId(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            {funds.map((fund) => (
              <option key={fund.id} value={fund.id}>
                {fund.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Notes (optional)" id="don-notes">
          <Textarea id="don-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
        </Field>

        {onPrinciples && (
          <button type="button" onClick={onPrinciples} className="text-[10px] text-muted-foreground underline">
            Donor privacy: who may see individual giving
          </button>
        )}
      </form>
    </Modal>
  );
}

/* --------------------------------------------------------------- expenses */

export function ExpenseDialog({
  open,
  onClose,
  funds,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  funds: FundRecord[];
  onSubmit: (input: {
    payee: string;
    purpose: string;
    category: string;
    amount: string;
    requestedBy: string;
    fundId?: string;
    ministryId?: string;
    attachmentUrl?: string;
  }) => Promise<Done>;
}) {
  const [payee, setPayee] = useState("");
  const [purpose, setPurpose] = useState("");
  const [category, setCategory] = useState<string>(expenseCategories[0]);
  const [ministryId, setMinistryId] = useState("");
  const [amount, setAmount] = useState("");
  const [requestedBy, setRequestedBy] = useState("");
  const [fundId, setFundId] = useState(funds.find((f) => f.kind === "general")?.id ?? funds[0]?.id ?? "");
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const minor = money(amount);
    if (minor === undefined || minor <= 0) {
      setError("Enter the amount being requested, like 2500.00.");
      return;
    }
    if (!payee.trim()) return setError("Enter who is being paid.");
    if (!purpose.trim()) return setError("Describe what the expense is for.");
    if (!requestedBy.trim()) return setError("Name the person requesting this expense.");

    setBusy(true);
    const result = await onSubmit({
      payee: payee.trim(),
      purpose: purpose.trim(),
      category,
      amount,
      requestedBy: requestedBy.trim(),
      ...(fundId ? { fundId } : {}),
      ...(ministryId ? { ministryId } : {}),
      ...(attachmentUrl.trim() ? { attachmentUrl: attachmentUrl.trim() } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not save the request.");
      return;
    }
    setPayee("");
    setPurpose("");
    setAmount("");
    setAttachmentUrl("");
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title="New expense request"
      description="The person who requests an expense can never approve it."
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="finance-dialog-form" label="Request expense" />
        </>
      }
    >
      <form id="finance-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Payee" id="exp-payee">
            <Input id="exp-payee" value={payee} onChange={(e) => setPayee(e.target.value)} className="h-8 text-xs" placeholder="Who gets paid" required />
          </Field>
          <Field label="Amount" id="exp-amount">
            <Input id="exp-amount" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-8 text-xs tabular-nums" required />
          </Field>
        </div>

        <Field label="Purpose" id="exp-purpose">
          <Input id="exp-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} className="h-8 text-xs" placeholder="What is it for" required />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Budget category" id="exp-category">
            <select
              id="exp-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {expenseCategories.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Paid from fund" id="exp-fund">
            <select
              id="exp-fund"
              value={fundId}
              onChange={(e) => setFundId(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {funds.map((fund) => (
                <option key={fund.id} value={fund.id}>
                  {fund.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="Requested by" id="exp-requester" hint="This name cannot approve the request later.">
          <Input id="exp-requester" value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} className="h-8 text-xs" required />
        </Field>

        <Field label="Ministry (optional)" id="exp-ministry" hint="Links this expense to the ministry's budget line.">
          <select
            id="exp-ministry"
            value={ministryId}
            onChange={(e) => setMinistryId(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="">Not a ministry expense</option>
            {ministryDirectory.map((ministry) => (
              <option key={ministry.id} value={ministry.id}>
                {ministry.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Receipt / quotation link (optional)" id="exp-attachment">
          <Input id="exp-attachment" value={attachmentUrl} onChange={(e) => setAttachmentUrl(e.target.value)} className="h-8 text-xs" placeholder="https://…" />
        </Field>
      </form>
    </Modal>
  );
}

/** Approve or reject a request, with the duty check done in the dialog. */
export function DecisionDialog({
  target,
  onClose,
  onDecide,
}: {
  target: { expense: ExpenseRecord; mode: "approve" | "reject" | "second" } | null;
  onClose: () => void;
  onDecide: (mode: "approve" | "reject" | "second", name: string, reason: string) => Promise<Done>;
}) {
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each decision starts blank. Without this a name left over from an earlier
  // attempt could silently approve a request as the wrong person.
  const targetKey = target ? `${target.expense.id}:${target.mode}` : "";
  useEffect(() => {
    setName("");
    setReason("");
    setError(null);
    setBusy(false);
  }, [targetKey]);

  if (!target) return null;
  const { expense, mode } = target;

  function close() {
    setName("");
    setReason("");
    setError(null);
    onClose();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Name the person making this decision.");
    if (name.trim().toLowerCase() === expense.requestedBy.trim().toLowerCase() && mode !== "second") {
      return setError("The requester cannot decide on their own expense request.");
    }
    if (mode === "reject" && reason.trim().length < 5) {
      return setError("A rejection needs a comment of at least 5 characters.");
    }
    setBusy(true);
    const result = await onDecide(mode, name.trim(), reason.trim());
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not save the decision.");
      return;
    }
    close();
  }

  const title = mode === "reject" ? "Reject request" : mode === "second" ? "Add second approval" : "Approve request";

  return (
    <Modal
      open
      onClose={close}
      busy={busy}
      title={title}
      description={`${expense.payee} — ${formatMoney(expense.amountMinor)} requested by ${expense.requestedBy}`}
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="finance-dialog-form" label={mode === "reject" ? "Reject" : "Confirm"} />
        </>
      }
    >
      <form id="finance-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}
        <Field label={mode === "second" ? "Second approver" : "Approved / decided by"} id="decision-name">
          <Input id="decision-name" value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-xs" required />
        </Field>
        {mode === "reject" && (
          <Field label="Reason / comment" id="decision-reason" hint="Required — the requester will see this.">
            <Textarea id="decision-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className="text-xs" required />
          </Field>
        )}
      </form>
    </Modal>
  );
}

/** Pay an expense: method, check number and account. */
export function DisburseDialog({
  target,
  onClose,
  onSubmit,
}: {
  target: ExpenseRecord | null;
  onClose: () => void;
  onSubmit: (input: { method: DisbursementMethod; checkNo?: string }) => Promise<Done>;
}) {
  const [method, setMethod] = useState<DisbursementMethod>("check");
  const [checkNo, setCheckNo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!target) return null;

  function close() {
    setCheckNo("");
    setError(null);
    onClose();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (method === "check" && !checkNo.trim()) return setError("Enter the check number.");
    setBusy(true);
    const result = await onSubmit({ method, ...(checkNo.trim() ? { checkNo: checkNo.trim() } : {}) });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not record the disbursement.");
      return;
    }
    close();
  }

  return (
    <Modal
      open
      onClose={close}
      busy={busy}
      title="Disburse & issue voucher"
      description={`${target.payee} — ${formatMoney(target.amountMinor)}`}
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="finance-dialog-form" label="Mark as paid" />
        </>
      }
    >
      <form id="finance-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}
        <Field label="Disbursement method" id="disb-method">
          <select
            id="disb-method"
            value={method}
            onChange={(e) => setMethod(e.target.value as DisbursementMethod)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            {disbursementMethods.map((m) => (
              <option key={m} value={m}>
                {m === "check" ? "Check voucher" : m === "petty-cash" ? "Petty cash" : "Bank transfer"}
              </option>
            ))}
          </select>
        </Field>
        {method === "check" && (
          <Field label="Check number" id="disb-check">
            <Input id="disb-check" value={checkNo} onChange={(e) => setCheckNo(e.target.value)} className="h-8 text-xs" required />
          </Field>
        )}
        <p className="rounded-md bg-muted/50 px-3 py-2 text-[10px] text-muted-foreground">
          Paying this request posts an outflow to the ledger and counts against its budget line.
        </p>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ funds */

export function AccountDialog({
  open,
  onClose,
  funds,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  funds: FundRecord[];
  onSubmit: (input: { name: string; kind: "bank" | "petty-cash" | "e-wallet"; fundId?: string; openingBalance?: string }) => Promise<Done>;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"bank" | "petty-cash" | "e-wallet">("bank");
  const [fundId, setFundId] = useState(
    funds.find((fund) => fund.kind === "general")?.id ?? funds[0]?.id ?? "",
  );
  const [opening, setOpening] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Give the account a name.");
    if (opening && money(opening) === undefined) return setError("Enter the opening balance like 0.00.");
    setBusy(true);
    const result = await onSubmit({
      name: name.trim(),
      kind,
      ...(fundId ? { fundId } : {}),
      ...(opening.trim() ? { openingBalance: opening.trim() } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not add the account.");
      return;
    }
    setName("");
    setOpening("");
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title="Add fund or account"
      description="Accounts hold the money; funds say what that money may be spent on."
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="finance-dialog-form" label="Add account" />
        </>
      }
    >
      <form id="finance-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}
        <Field label="Account name" id="acc-name">
          <Input id="acc-name" value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-xs" placeholder="e.g. BDO Current" required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Account type" id="acc-kind">
            <select
              id="acc-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="bank">Bank account</option>
              <option value="petty-cash">Petty cash vault</option>
              <option value="e-wallet">Digital wallet</option>
            </select>
          </Field>
          <Field label="Opening balance" id="acc-opening">
            <Input id="acc-opening" value={opening} onChange={(e) => setOpening(e.target.value)} className="h-8 text-xs tabular-nums" placeholder="0.00" />
          </Field>
        </div>
        <Field label="Fund" id="acc-fund">
          <select
            id="acc-fund"
            value={fundId}
            onChange={(e) => setFundId(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            {funds.map((fund) => (
              <option key={fund.id} value={fund.id}>
                {fund.name}
              </option>
            ))}
          </select>
        </Field>
      </form>
    </Modal>
  );
}

export function BudgetDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: { department: string; period: string; approved: string; ministryId?: string }) => Promise<Done>;
}) {
  const [department, setDepartment] = useState<string>(expenseCategories[0]);
  const [ministryId, setMinistryId] = useState("");
  const [period, setPeriod] = useState(String(new Date().getFullYear()));
  const [approved, setApproved] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const minor = money(approved);
    if (minor === undefined || minor <= 0) return setError("Enter the approved amount, like 30000.00.");
    setBusy(true);
    const result = await onSubmit({ department, period, approved, ...(ministryId ? { ministryId } : {}) });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not create the budget.");
      return;
    }
    setApproved("");
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title="Create department budget"
      description="Expenses at 90% of this line are flagged for board review before approval."
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="finance-dialog-form" label="Create budget" />
        </>
      }
    >
      <form id="finance-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Department / budget line" id="bgt-dept">
            <select
              id="bgt-dept"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {expenseCategories.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Period" id="bgt-period">
            <Input id="bgt-period" value={period} onChange={(e) => setPeriod(e.target.value)} className="h-8 text-xs" />
          </Field>
        </div>
        <Field label="Approved budget" id="bgt-approved">
          <Input id="bgt-approved" value={approved} onChange={(e) => setApproved(e.target.value)} className="h-8 text-xs tabular-nums" placeholder="0.00" required />
        </Field>

        <Field label="Ministry (optional)" id="bgt-ministry" hint="Ties this budget line to a ministry so its expenses are measured against it.">
          <select
            id="bgt-ministry"
            value={ministryId}
            onChange={(e) => setMinistryId(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="">No ministry</option>
            {ministryDirectory.map((ministry) => (
              <option key={ministry.id} value={ministry.id}>
                {ministry.name}
              </option>
            ))}
          </select>
        </Field>
      </form>
    </Modal>
  );
}

export function AssignmentDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: { fullName: string; email?: string; roleSlug: string; permissions: Record<string, boolean> }) => Promise<Done>;
}) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [roleSlug, setRoleSlug] = useState<string>(financeRoles[0].slug);
  const [permissions, setPermissions] = useState<Record<string, boolean>>({ ...defaultFinancePermissions[financeRoles[0].slug] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pickRole(slug: string) {
    setRoleSlug(slug);
    const preset = defaultFinancePermissions[slug as keyof typeof defaultFinancePermissions];
    if (preset) setPermissions({ ...preset });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!fullName.trim()) return setError("Enter the person's name.");
    if (email && !/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email or leave it blank.");
    setBusy(true);
    const result = await onSubmit({ fullName: fullName.trim(), roleSlug, permissions, ...(email.trim() ? { email: email.trim() } : {}) });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not assign the role.");
      return;
    }
    setFullName("");
    setEmail("");
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title="Assign finance role"
      description="Each duty is checked separately, so one person never collects every duty."
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="finance-dialog-form" label="Assign" />
        </>
      }
    >
      <form id="finance-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Full name" id="asg-name">
            <Input id="asg-name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="h-8 text-xs" required />
          </Field>
          <Field label="Email (optional)" id="asg-email">
            <Input id="asg-email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-8 text-xs" />
          </Field>
        </div>
        <Field label="Finance role" id="asg-role" hint="Picking a role fills in the usual duties; you can still change each one.">
          <select
            id="asg-role"
            value={roleSlug}
            onChange={(e) => pickRole(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            {financeRoles.map((role) => (
              <option key={role.slug} value={role.slug}>
                {role.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="rounded-md border border-border p-3">
          <p className="text-[11px] font-medium">Permissions</p>
          <div className="mt-2 flex flex-wrap gap-3">
            {financeDuties.map((duty) => (
              <label key={duty} className="flex items-center gap-1.5 text-[11px] capitalize">
                <input
                  type="checkbox"
                  checked={permissions[duty] ?? false}
                  onChange={(e) => setPermissions((prev) => ({ ...prev, [duty]: e.target.checked }))}
                  className="h-3.5 w-3.5"
                />
                {duty}
              </label>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
}


export type AssignmentTarget = AssignmentRecord;
export type DonationFund = FundRecord;

/* -------------------------------------------------------- account transfer */

/**
 * Move money between two of the church's own accounts.
 *
 * Two sides are written in one save, so a clerk cannot record only the money
 * going out. The fee line is separate on purpose: that money really leaves.
 */
export function TransferDialog({
  open,
  onClose,
  accounts,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  accounts: AccountRecord[];
  onSubmit: (input: {
    fromAccountId: string;
    toAccountId: string;
    amount: string;
    reference: string;
    fee?: string;
    occurredAt: string;
    notes?: string;
  }) => Promise<Done>;
}) {
  const [fromAccountId, setFromAccountId] = useState(accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState(accounts[1]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [fee, setFee] = useState("");
  const [occurredAt, setOccurredAt] = useState(today());
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!fromAccountId || !toAccountId) {
      setError("Choose the account the money leaves and the one it reaches.");
      return;
    }
    if (fromAccountId === toAccountId) {
      setError("Choose two different accounts.");
      return;
    }
    const minor = money(amount);
    if (minor === undefined || minor <= 0) {
      setError("Enter an amount above zero, like 1250.00.");
      return;
    }
    if (!reference.trim()) {
      setError("Enter a reference for the transfer.");
      return;
    }
    if (fee.trim() && money(fee) === undefined) {
      setError("Enter the fee as a number, or leave it blank.");
      return;
    }

    setBusy(true);
    const result = await onSubmit({
      fromAccountId,
      toAccountId,
      amount,
      reference: reference.trim(),
      ...(fee.trim() ? { fee } : {}),
      occurredAt,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not record the transfer.");
      return;
    }
    setAmount("");
    setReference("");
    setFee("");
    setNotes("");
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title="Transfer funds"
      description="Move money between the church's own accounts — GCash to bank, bank to petty cash."
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="transfer-dialog-form" label="Save transfer" />
        </>
      }
    >
      <form id="transfer-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}

        {accounts.length < 2 ? (
          <Notice tone="amber">
            A transfer needs two accounts. Add another bank account, wallet or cash box first.
          </Notice>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <Field label="From account" id="trf-from">
            <select
              id="trf-from"
              value={fromAccountId}
              onChange={(e) => setFromAccountId(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {formatMoney(account.balanceMinor)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="To account" id="trf-to">
            <select
              id="trf-to"
              value={toAccountId}
              onChange={(e) => setToAccountId(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" id="trf-amount">
            <Input
              id="trf-amount"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-8 text-xs tabular-nums"
              required
            />
          </Field>
          <Field label="Transfer fee (optional)" id="trf-fee" hint="Logged as a bank expense, not part of the moved amount.">
            <Input
              id="trf-fee"
              placeholder="0.00"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              className="h-8 text-xs tabular-nums"
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Reference" id="trf-ref" hint="The bank or wallet reference for this move.">
            <Input
              id="trf-ref"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              className="h-8 text-xs"
              required
            />
          </Field>
          <Field label="Date" id="trf-date">
            <Input
              id="trf-date"
              type="date"
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
              className="h-8 text-xs"
              required
            />
          </Field>
        </div>

        <Field label="Notes (optional)" id="trf-notes">
          <Textarea id="trf-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
        </Field>

        <p className="text-[10px] text-muted-foreground">
          Both sides are recorded together, so the church's total balance stays the same — only where the money sits
          changes.
        </p>
      </form>
    </Modal>
  );
}

/* ----------------------------------------------------------- member giving */

/**
 * Record one envelope against a member.
 *
 * The member is chosen by typing a name or member number and picking from the
 * list, so a gift is credited to a real directory row instead of free text. The
 * dialog says plainly that this does not add income a second time — the money
 * was already counted in the batch or the donation.
 */
export function MemberGivingDialog({
  open,
  onClose,
  batches,
  onSearchMembers,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  batches: { id: string; label: string }[];
  onSearchMembers: (query: string) => Promise<{ id: string; label: string; email?: string }[]>;
  onSubmit: (input: {
    memberId: string;
    batchId?: string;
    envelopeNo?: string;
    givingType: GivingType;
    amount: string;
    method: PaymentMethod;
    referenceNo?: string;
    receivedAt: string;
    isConfidential: boolean;
    notes?: string;
  }) => Promise<Done>;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<{ id: string; label: string; email?: string }[]>([]);
  const [searched, setSearched] = useState(false);
  const [memberId, setMemberId] = useState("");
  const [memberLabel, setMemberLabel] = useState("");
  const [batchId, setBatchId] = useState("");
  const [envelopeNo, setEnvelopeNo] = useState("");
  const [givingType, setGivingType] = useState<GivingType>("tithe");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [referenceNo, setReferenceNo] = useState("");
  const [receivedAt, setReceivedAt] = useState(today());
  const [isConfidential, setIsConfidential] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsRef = needsReference(method) && method !== "in-kind";

  // The lookup runs on every keystroke but keeps only the last answer, so a slow
  // reply from an earlier letter cannot replace the list for the current one.
  useEffect(() => {
    if (!open) return;
    let live = true;
    const handle = setTimeout(() => {
      onSearchMembers(query)
        .then((rows) => {
          if (!live) return;
          setOptions(rows);
          setSearched(true);
        })
        .catch(() => {
          if (live) setOptions([]);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(handle);
    };
  }, [query, open]);

  function pick(option: { id: string; label: string; email?: string }) {
    setMemberId(option.id);
    setMemberLabel(option.label);
    setQuery(option.label);
    setOptions([]);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!memberId) {
      setError("Choose the member this giving belongs to.");
      return;
    }
    const minor = money(amount);
    if (minor === undefined || minor <= 0) {
      setError("Enter an amount above zero, like 1250.00.");
      return;
    }
    if (needsRef && !referenceNo.trim()) {
      setError("A transfer, check or e-wallet gift needs a reference number.");
      return;
    }

    setBusy(true);
    const result = await onSubmit({
      memberId,
      ...(batchId ? { batchId } : {}),
      ...(envelopeNo.trim() ? { envelopeNo: envelopeNo.trim() } : {}),
      givingType,
      amount,
      method,
      ...(referenceNo.trim() ? { referenceNo: referenceNo.trim() } : {}),
      receivedAt,
      isConfidential,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not record the gift.");
      return;
    }
    setAmount("");
    setReferenceNo("");
    setEnvelopeNo("");
    setNotes("");
    setIsConfidential(false);
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title="Record member giving"
      description="Names the giver behind one envelope or tithe, so an annual statement can be printed."
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <SubmitButton busy={busy} form="giving-dialog-form" label="Save giving" />
        </>
      }
    >
      <form id="giving-dialog-form" onSubmit={submit} className="space-y-3">
        {error && <Notice onDismiss={() => setError(null)}>{error}</Notice>}

        <Field
          label="Member"
          id="giv-member"
          hint="Search by name or member number, then pick the row so the gift lands on a real record."
        >
          <Input
            id="giv-member"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setMemberId("");
              setMemberLabel("");
            }}
            placeholder="e.g. Maria Santos or CCOS-2026-00012"
            className="h-8 text-xs"
            autoComplete="off"
            required
          />
          {memberId ? (
            <p className="mt-1 text-[10px] text-emerald-700">Credited to {memberLabel}</p>
          ) : options.length > 0 ? (
            <ul className="mt-1 max-h-40 overflow-y-auto rounded-md border border-border">
              {options.map((option) => (
                <li key={option.id}>
                  <button
                    type="button"
                    onClick={() => pick(option)}
                    className="block w-full px-2 py-1 text-left text-[11px] hover:bg-accent"
                  >
                    {option.label}
                    {option.email ? <span className="text-muted-foreground"> · {option.email}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : searched && query.trim() ? (
            <p className="mt-1 text-[10px] text-muted-foreground">
              No member matches that. Add them in Church Membership first.
            </p>
          ) : null}
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Kind of gift" id="giv-type">
            <select
              id="giv-type"
              value={givingType}
              onChange={(e) => setGivingType(e.target.value as GivingType)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {givingTypes.map((type) => (
                <option key={type} value={type}>
                  {givingTypeLabels[type]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Amount" id="giv-amount">
            <Input
              id="giv-amount"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-8 text-xs tabular-nums"
              required
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Date received" id="giv-date">
            <Input
              id="giv-date"
              type="date"
              value={receivedAt}
              onChange={(e) => setReceivedAt(e.target.value)}
              className="h-8 text-xs"
              required
            />
          </Field>
          <Field label="Envelope no. (optional)" id="giv-envelope">
            <Input
              id="giv-envelope"
              value={envelopeNo}
              onChange={(e) => setEnvelopeNo(e.target.value)}
              className="h-8 text-xs"
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Method" id="giv-method">
            <select
              id="giv-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {paymentMethods
                .filter((m) => m !== "in-kind")
                .map((m) => (
                  <option key={m} value={m}>
                    {paymentMethodLabels[m]}
                  </option>
                ))}
            </select>
          </Field>
          <Field label={needsRef ? "Reference no." : "Reference (optional)"} id="giv-ref">
            <Input
              id="giv-ref"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              className="h-8 text-xs"
            />
          </Field>
        </div>

        <Field
          label="Offering batch (optional)"
          id="giv-batch"
          hint="Tie this envelope to the Sunday batch it was counted in. Leave it blank for a gift given at another time."
        >
          <select
            id="giv-batch"
            value={batchId}
            onChange={(e) => setBatchId(e.target.value)}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="">Not in a batch</option>
            {batches.map((batch) => (
              <option key={batch.id} value={batch.id}>
                {batch.label}
              </option>
            ))}
          </select>
        </Field>

        <label className="flex items-start gap-2 text-[11px]">
          <input
            type="checkbox"
            checked={isConfidential}
            onChange={(e) => setIsConfidential(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5"
          />
          <span>
            Confidential pastoral gift
            <span className="block text-[10px] text-muted-foreground">
              Counted in the member's total, but never itemised on the printed statement.
            </span>
          </span>
        </label>

        <Field label="Notes (optional)" id="giv-notes">
          <Textarea
            id="giv-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="text-xs"
          />
        </Field>

        <p className="text-[10px] text-muted-foreground">
          This does not post income again — the money was already counted in the batch or the donation. It only
          records who gave it.
        </p>
      </form>
    </Modal>
  );
}
