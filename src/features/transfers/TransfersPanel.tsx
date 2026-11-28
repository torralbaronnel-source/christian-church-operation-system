import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useActiveChurch } from "@/lib/active-church";
import { useAuth } from "@/lib/auth-query";
import { isDemoChurch } from "@/lib/demo-church";
import {
  canCancel,
  canClear,
  canDecide,
  isOpenTransfer,
  noDestinationMessage,
  sortTransfers,
  transferStatusLabels,
  transferStatusTones,
  type TransferRecord,
} from "./transfers-directory";
import {
  acceptTransferFn,
  cancelTransferFn,
  clearTransferFn,
  declineTransferFn,
  destinationChurchesFn,
  listTransfersFn,
  requestTransferFn,
} from "./transfers.functions";

// The transfer desk: a member moving from this church to another one.
//
// The steps are visible on every row, so a pastor can see at a glance whether
// the sending side has cleared the person and whether the receiving side has
// accepted them. Only the sending church may clear or cancel, and only the
// receiving church may accept or decline — the buttons follow that rule, and the
// server enforces it again.

type Done = { ok: boolean; error?: string; warning?: string };

export function TransfersPanel({
  canWrite,
  canSettle,
}: {
  canWrite: boolean;
  canSettle: boolean;
}) {
  const auth = useAuth();
  const { churchId } = useActiveChurch();
  const [records, setRecords] = useState<TransferRecord[]>([]);
  const [destinations, setDestinations] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [declining, setDeclining] = useState<TransferRecord | null>(null);
  const [declineNote, setDeclineNote] = useState("");
  const [moving, setMoving] = useState(false);
  const [memberId, setMemberId] = useState("");
  const [toChurchId, setToChurchId] = useState("");
  const [reason, setReason] = useState("");
  const [effectiveOn, setEffectiveOn] = useState("");

  const demo = isDemoChurch(churchId);
  const actor = auth.authenticated ? auth.user.name : "Demo visitor";
  const myChurchId = auth.authenticated ? auth.user.churchId : (churchId ?? "");

  const load = useCallback(async () => {
    setLoading(true);
    if (isDemoChurch(churchId)) {
      setRecords([]);
      setDestinations([]);
      setError(undefined);
      setLoading(false);
      return;
    }
    try {
      const [list, targets] = await Promise.all([
        listTransfersFn({ data: { churchId } }),
        destinationChurchesFn({ data: { churchId } }),
      ]);
      setRecords(sortTransfers(list));
      setDestinations(targets);
      setError(undefined);
    } catch {
      setRecords([]);
      setDestinations([]);
      setError("Transfers could not be loaded. Refresh to try again.");
    }
    setLoading(false);
  }, [churchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (call: () => Promise<Done>, message: string) => {
    setBusy(true);
    setError(undefined);
    const result = await call();
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "That step could not be saved.");
      return;
    }
    setNotice(result.warning ?? message);
    await load();
  };

  const submitRequest = () => {
    if (!memberId.trim()) return setError("Type the member's permanent number or id.");
    if (!toChurchId) return setError("Choose the church the member is moving to.");
    void act(
      () =>
        requestTransferFn({
          data: {
            draft: { memberId: memberId.trim(), toChurchId, reason, effectiveOn: effectiveOn || undefined },
            actor,
            churchId: churchId ?? null,
          },
        }) as Promise<Done>,
      "Transfer requested.",
    ).then(() => {
      setMoving(false);
      setMemberId("");
      setToChurchId("");
      setReason("");
      setEffectiveOn("");
    });
  };

  const rows = useMemo(() => records, [records]);
  const waitingOnMe = rows.filter(
    (record) => canClear(record, myChurchId) || canDecide(record, myChurchId),
  );

  return (
    <div className="space-y-3">
      {notice && <p className="rounded-md border border-border bg-accent/40 px-2 py-1.5 text-[10px] text-foreground">{notice}</p>}
      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-[10px] text-destructive">
          {error}
        </p>
      )}

      {demo && (
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          The demo church holds no transfers and writes nothing to the database. A real church
          handles its own transfers here.
        </p>
      )}

      {!demo && waitingOnMe.length > 0 && (
        <div className="rounded-md border border-primary/40 bg-primary/5 px-3 py-2">
          <p className="text-[11px] font-medium">
            {waitingOnMe.length} {waitingOnMe.length === 1 ? "transfer needs" : "transfers need"} a decision from this church
          </p>
        </div>
      )}

      {canWrite && !demo && !moving && (
        <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setMoving(true)}>
          <ArrowRightLeft className="mr-1 h-3 w-3" /> Start a transfer
        </Button>
      )}

      {canWrite && !demo && moving && (
        <div className="space-y-2 rounded-md border border-border p-2.5">
          <p className="text-[10px] text-muted-foreground">
            The sending church asks, its pastor clears the member, then the receiving church accepts.
          </p>
          {destinations.length === 0 && (
            <p className="rounded-md border border-border bg-muted/40 px-2 py-1.5 text-[10px] text-muted-foreground">
              {noDestinationMessage}
            </p>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <Label htmlFor="transfer-member" className="text-[10px]">Member id</Label>
              <Input
                id="transfer-member"
                value={memberId}
                onChange={(event) => setMemberId(event.target.value)}
                placeholder="mem_… from the member profile"
                className="h-7 text-[11px]"
              />
            </div>
            <div>
              <Label htmlFor="transfer-church" className="text-[10px]">Receiving church</Label>
              <select
                id="transfer-church"
                value={toChurchId}
                onChange={(event) => setToChurchId(event.target.value)}
                disabled={destinations.length === 0}
                className="h-7 w-full rounded-md border border-input bg-background px-2 text-[11px]"
              >
                <option value="">{destinations.length === 0 ? "No church in this district" : "Choose a church"}</option>
                {destinations.map((church) => (
                  <option key={church.id} value={church.id}>{church.name}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="transfer-date" className="text-[10px]">Effective date</Label>
              <Input id="transfer-date" type="date" value={effectiveOn} onChange={(event) => setEffectiveOn(event.target.value)} className="h-7 text-[11px]" />
            </div>
          </div>
          <div>
            <Label htmlFor="transfer-reason" className="text-[10px]">Reason</Label>
            <Textarea id="transfer-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Family relocating, satellite campus, etc." className="text-[11px]" />
          </div>
          <div className="flex gap-1">
            <Button size="sm" className="text-xs" disabled={busy || destinations.length === 0} onClick={submitRequest}>
              {busy ? "Saving…" : "Send request"}
            </Button>
            <Button size="sm" variant="ghost" className="text-xs" disabled={busy} onClick={() => { setMoving(false); setError(undefined); }}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading transfers…</p>
      ) : rows.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">No transfers yet for this church.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {rows.map((record) => (
            <li key={record.id} className="px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium">{record.memberName}</span>
                <span className="text-[10px] text-muted-foreground">{record.permanentMemberNo}</span>
                <span className="text-[10px] text-muted-foreground">
                  {record.fromChurchName} → {record.toChurchName}
                </span>
                <span className={`rounded border px-1 py-0.5 text-[10px] ${transferStatusTones[record.status]}`}>
                  {transferStatusLabels[record.status]}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-1">
                  {canClear(record, myChurchId) && canWrite && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-[10px]"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () =>
                            clearTransferFn({ data: { id: record.id, actor, churchId: churchId ?? null } }) as Promise<Done>,
                          "Transfer cleared — the receiving church can now accept.",
                        )
                      }
                    >
                      Clear
                    </Button>
                  )}
                  {canDecide(record, myChurchId) && canSettle && (
                    <>
                      <Button
                        size="sm"
                        className="h-6 px-1.5 text-[10px]"
                        disabled={busy || record.status !== "cleared"}
                        onClick={() =>
                          void act(
                            () =>
                              acceptTransferFn({ data: { id: record.id, actor, churchId: churchId ?? null } }) as Promise<Done>,
                            "Accepted — the member now belongs to this church.",
                          )
                        }
                      >
                        <Check className="mr-0.5 h-3 w-3" /> Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-1.5 text-[10px] text-muted-foreground"
                        disabled={busy}
                        onClick={() => {
                          setDeclining(record);
                          setDeclineNote("");
                        }}
                      >
                        <X className="mr-0.5 h-3 w-3" /> Decline
                      </Button>
                    </>
                  )}
                  {canCancel(record, myChurchId) && canWrite && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-[10px] text-muted-foreground"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () =>
                            cancelTransferFn({ data: { id: record.id, actor, churchId: churchId ?? null } }) as Promise<Done>,
                          "Transfer cancelled.",
                        )
                      }
                    >
                      Cancel
                    </Button>
                  )}
                </span>
              </div>
              {record.reason && <p className="mt-0.5 text-[10px] text-muted-foreground">{record.reason}</p>}
              {record.status === "cleared" && record.clearedBy && (
                <p className="mt-0.5 text-[10px] text-muted-foreground">Cleared by {record.clearedBy}</p>
              )}
              {record.status === "declined" && record.decisionNote && (
                <p className="mt-0.5 text-[10px] text-rose-700">{record.decisionNote}</p>
              )}
              {isOpenTransfer(record.status) && record.status === "requested" && (
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Waiting for the sending pastor to clear the member.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {declining && (
        <div className="space-y-2 rounded-md border border-border p-2.5">
          <p className="text-[11px] font-medium">Decline the transfer of {declining.memberName}?</p>
          <Textarea rows={2} value={declineNote} onChange={(event) => setDeclineNote(event.target.value)} placeholder="Reason (at least 5 characters)" className="text-[11px]" />
          <div className="flex gap-1">
            <Button
              size="sm"
              className="text-xs"
              disabled={busy}
              onClick={() =>
                void act(
                  () =>
                    declineTransferFn({ data: { id: declining.id, actor, note: declineNote, churchId: churchId ?? null } }) as Promise<Done>,
                  "Transfer declined.",
                ).then(() => setDeclining(null))
              }
            >
              {busy ? "Saving…" : "Decline transfer"}
            </Button>
            <Button size="sm" variant="ghost" className="text-xs" disabled={busy} onClick={() => setDeclining(null)}>
              Keep it open
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
