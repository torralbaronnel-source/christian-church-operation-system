import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  cashChainOutstanding,
  cashChainStep,
  cashChainLabels,
  cashChainSteps,
  cashChainSummary,
  depositRuleError,
  formatMoney,
  handoverRuleError,
  unbankedMinor,
  type BatchRecord,
} from "./finance-directory";
import { recordCollectionFn, recordDepositFn, recordHandoverFn } from "./finance.functions";

// The Sunday cash chain, on one panel inside the batch details.
//
// It shows all four steps at once — collected, counted, handed, banked — with
// the finished ones ticked, and offers only the NEXT step as a form. A treasury
// officer therefore cannot bank money that was never handed over, and an usher
// cannot reopen a bag that already left the counting room: the rule is checked
// on the server too, in finance.server.ts, never only here.

type Done = { ok: boolean; error?: string; warning?: string };

export function CashChainPanel({
  batch,
  churchId,
  accounts = [],
  onDone,
}: {
  batch: BatchRecord;
  churchId?: string | null | undefined;
  accounts?: { id: string; name: string }[];
  onDone: (result: Done) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [bagNo, setBagNo] = useState(batch.bagNo ?? "");
  const [headUsher, setHeadUsher] = useState(batch.headUsher ?? "");
  const [handedBy, setHandedBy] = useState(batch.counter1 ?? "");
  const [receivedBy, setReceivedBy] = useState("");
  const [depositAmount, setDepositAmount] = useState(
    (batch.totalMinor / 100).toFixed(2),
  );
  const [depositRef, setDepositRef] = useState("");
  // Where the bag is banked. Defaulting to the account the batch already parked
  // money in keeps the common case one click.
  const [depositAccountId, setDepositAccountId] = useState(
    batch.depositAccountId ?? batch.targetAccountId ?? accounts[0]?.id ?? "",
  );

  const done = cashChainStep(batch);
  const next = cashChainOutstanding(batch)[0];
  const doneIndex = done ? cashChainSteps.indexOf(done) : -1;

  const send = async (call: () => Promise<Done>) => {
    setBusy(true);
    setError(undefined);
    const result = await call();
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "That step could not be saved.");
      return;
    }
    onDone(result);
  };

  const submitCollection = () => {
    // The same rule the server enforces, checked first so the message shows
    // without a round trip.
    if (!bagNo.trim()) return setError("Enter the sealed bag number.");
    if (!headUsher.trim()) return setError("Name the head usher who collected the bag.");
    void send(() =>
      recordCollectionFn({
        data: { id: batch.id, bagNo: bagNo.trim(), headUsher: headUsher.trim(), churchId: churchId ?? null },
      }) as Promise<Done>,
    );
  };

  const submitHandover = () => {
    const rule = handoverRuleError(batch, handedBy, receivedBy);
    if (rule) return setError(rule);
    void send(() =>
      recordHandoverFn({
        data: { id: batch.id, handedBy: handedBy.trim(), receivedBy: receivedBy.trim(), churchId: churchId ?? null },
      }) as Promise<Done>,
    );
  };

  const submitDeposit = () => {
    const minor = Math.round(Number(depositAmount) * 100);
    const rule = depositRuleError(batch, minor, depositRef);
    if (rule) return setError(rule);
    void send(() =>
      recordDepositFn({
        data: {
          id: batch.id,
          amount: depositAmount,
          reference: depositRef.trim(),
          ...(depositAccountId ? { accountId: depositAccountId } : {}),
          churchId: churchId ?? null,
        },
      }) as Promise<Done>,
    );
  };

  return (
    <div className="space-y-3 border-t border-border pt-3">
      <div>
        <p className="text-[11px] font-semibold text-foreground">Sunday cash chain</p>
        <p className="mt-0.5 text-[10px] text-muted-foreground">{cashChainSummary(batch)}</p>
      </div>

      <ol className="space-y-1" aria-label="Cash chain steps">
        {cashChainSteps.map((step, index) => {
          const reached = doneIndex >= index;
          const isNext = next === step;
          return (
            <li
              key={step}
              className="flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="flex items-center gap-1.5">
                <span
                  className={
                    reached
                      ? "inline-block h-2.5 w-2.5 rounded-full bg-emerald-500"
                      : isNext
                        ? "inline-block h-2.5 w-2.5 rounded-full border border-primary bg-primary/20"
                        : "inline-block h-2.5 w-2.5 rounded-full border border-border"
                  }
                  aria-hidden
                />
                <span className={reached ? "text-foreground" : "text-muted-foreground"}>
                  {cashChainLabels[step]}
                </span>
              </span>

              {step === "counted" && reached && (
                <span className="tabular-nums text-muted-foreground">
                  {formatMoney(batch.totalMinor)} · {batch.counter1} / {batch.counter2}
                </span>
              )}
              {step === "collected" && reached && (batch.bagNo || batch.headUsher) && (
                <span className="truncate text-muted-foreground">
                  {batch.bagNo ? `Bag ${batch.bagNo}` : ""}
                  {batch.bagNo && batch.headUsher ? " · " : ""}
                  {batch.headUsher ?? ""}
                </span>
              )}
              {step === "handed" && reached && batch.handoverAt && (
                <span className="text-muted-foreground">{batch.handoverAt.slice(0, 10)}</span>
              )}
              {step === "deposit" && reached && (
                <span className="tabular-nums text-muted-foreground">
                  {formatMoney(batch.depositMinor ?? 0)}
                  {unbankedMinor(batch) > 0 ? ` · ${formatMoney(unbankedMinor(batch))} short` : ""}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-[10px] text-destructive">
          {error}
        </p>
      )}

      {next === "collected" && (
        <div className="space-y-2">
          <p className="text-[10px] text-muted-foreground">
            The head usher seals the bag at the end of service and writes the number on it.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <Label htmlFor="bag-no" className="text-[10px]">Sealed bag number</Label>
              <Input id="bag-no" value={bagNo} onChange={(event) => setBagNo(event.target.value)} placeholder="Bag 001" className="h-7 text-[11px]" />
            </div>
            <div>
              <Label htmlFor="head-usher" className="text-[10px]">Head usher</Label>
              <Input id="head-usher" value={headUsher} onChange={(event) => setHeadUsher(event.target.value)} placeholder="Full name" className="h-7 text-[11px]" />
            </div>
          </div>
          <Button size="sm" className="text-xs" disabled={busy} onClick={submitCollection}>
            {busy ? "Saving…" : "Record collection"}
          </Button>
        </div>
      )}

      {next === "handed" && (
        <div className="space-y-2">
          <p className="text-[10px] text-muted-foreground">
            The two counters hand the counted money to the treasury. Two different people take part.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <Label htmlFor="handed-by" className="text-[10px]">Handed over by (counter)</Label>
              <Input id="handed-by" value={handedBy} onChange={(event) => setHandedBy(event.target.value)} placeholder="Full name" className="h-7 text-[11px]" />
            </div>
            <div>
              <Label htmlFor="received-by" className="text-[10px]">Received by (treasury)</Label>
              <Input id="received-by" value={receivedBy} onChange={(event) => setReceivedBy(event.target.value)} placeholder="Full name" className="h-7 text-[11px]" />
            </div>
          </div>
          <Button size="sm" className="text-xs" disabled={busy} onClick={submitHandover}>
            {busy ? "Saving…" : "Record handover"}
          </Button>
        </div>
      )}

      {next === "deposit" && (
        <div className="space-y-2">
          <p className="text-[10px] text-muted-foreground">
            The treasurer banks the money. Only the amount that reached the bank is posted to the ledger.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <Label htmlFor="deposit-amount" className="text-[10px]">Amount banked (₱)</Label>
              <Input id="deposit-amount" inputMode="decimal" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} className="h-7 text-[11px]" />
            </div>
            <div>
              <Label htmlFor="deposit-ref" className="text-[10px]">Deposit slip reference</Label>
              <Input id="deposit-ref" value={depositRef} onChange={(event) => setDepositRef(event.target.value)} placeholder="Slip / transaction no." className="h-7 text-[11px]" />
            </div>
          </div>
          <Button size="sm" className="text-xs" disabled={busy} onClick={submitDeposit}>
            {busy ? "Saving…" : "Record deposit & post to ledger"}
          </Button>
        </div>
      )}

      {!next && (
        <p className="text-[10px] text-emerald-700">
          Chain complete — counted, handed over and banked. The batch is locked.
        </p>
      )}
    </div>
  );
}
