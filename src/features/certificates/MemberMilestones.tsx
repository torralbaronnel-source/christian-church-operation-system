import { useCallback, useEffect, useState } from "react";
import { Award, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  emptyMilestoneDraft,
  isCertifiable,
  milestoneKinds,
  milestoneLabels,
  sortMilestones,
  validateMilestoneDraft,
  firstMilestoneError,
  type MilestoneDraft,
  type MilestoneKind,
  type MilestoneRecord,
} from "./certificates-directory";
import { createMilestoneFn, deleteMilestoneFn, issueCertificateFn, milestonesForMemberFn } from "./certificates.functions";

// The journey tab of a member profile: every recorded step, plus the form that
// records the next one. A milestone with a certificate shows its permanent
// number; one without offers to issue it, and that number never changes after.
//
// The demo church stores nothing, so this panel is not rendered for it.

export function MemberMilestones({
  memberId,
  churchId,
  canWrite,
  canDelete,
}: {
  memberId: string;
  churchId?: string | null | undefined;
  canWrite: boolean;
  canDelete: boolean;
}) {
  const [records, setRecords] = useState<MilestoneRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<MilestoneDraft>(emptyMilestoneDraft);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await milestonesForMemberFn({ data: { memberId, churchId: churchId ?? null } });
      setRecords(sortMilestones(result));
      setError(undefined);
    } catch {
      setRecords([]);
      setError("The milestones could not be loaded. Refresh to try again.");
    }
    setLoading(false);
  }, [memberId, churchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    const rule = firstMilestoneError(validateMilestoneDraft(draft));
    if (rule) return setError(rule);
    setBusy(true);
    setError(undefined);
    const result = await createMilestoneFn({ data: { memberId, draft, churchId: churchId ?? null } });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setAdding(false);
    setDraft(emptyMilestoneDraft);
    setNotice(`${milestoneLabels[result.data.kind]} recorded.`);
    if (result.warning) setNotice(result.warning);
    await load();
  };

  const issue = async (record: MilestoneRecord) => {
    setBusy(true);
    setError(undefined);
    const result = await issueCertificateFn({ data: { id: record.id, churchId: churchId ?? null } });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setNotice(`Certificate ${result.data.certificateNo} issued.`);
    await load();
  };

  const remove = async (record: MilestoneRecord) => {
    setBusy(true);
    setError(undefined);
    const result = await deleteMilestoneFn({ data: { id: record.id, churchId: churchId ?? null } });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setNotice("Milestone removed.");
    await load();
  };

  return (
    <div className="space-y-2.5">
      {notice && (
        <p className="rounded-md border border-border bg-accent/40 px-2 py-1.5 text-[10px] text-foreground">{notice}</p>
      )}
      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-[10px] text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-[11px] text-muted-foreground">Loading the journey…</p>
      ) : records.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          No milestones recorded yet. Record the decision, baptism or membership class to start the journey.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {records.map((record) => (
            <li key={record.id} className="px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <Award className="h-3 w-3 shrink-0 text-muted-foreground" />
                <span className="text-[11px] font-medium">{milestoneLabels[record.kind]}</span>
                <span className="text-[10px] tabular-nums text-muted-foreground">{record.occurredOn}</span>
                {record.certificateNo && (
                  <span className="rounded border border-emerald-200 bg-emerald-50 px-1 py-0.5 text-[10px] text-emerald-700">
                    {record.certificateNo}
                  </span>
                )}
                <span className="ml-auto flex shrink-0 items-center gap-1">
                  {canWrite && isCertifiable(record.kind) && !record.certificateNo && (
                    <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[10px]" disabled={busy} onClick={() => void issue(record)}>
                      Issue certificate
                    </Button>
                  )}
                  {canDelete && !record.certificateNo && (
                    <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[10px] text-muted-foreground" disabled={busy} onClick={() => void remove(record)}>
                      Remove
                    </Button>
                  )}
                </span>
              </div>
              {(record.officiant || record.location || record.witness) && (
                <p className="mt-0.5 pl-5 text-[10px] text-muted-foreground">
                  {[record.officiant, record.location, record.witness && `Witness: ${record.witness}`]
                    .filter((part) => part && part.trim())
                    .join(" · ")}
                </p>
              )}
              {record.notes && (
                <p className="mt-0.5 whitespace-pre-wrap break-words pl-5 text-[10px] text-muted-foreground">{record.notes}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      {canWrite && !adding && (
        <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setAdding(true)}>
          <Plus className="mr-1 h-3 w-3" /> Record a milestone
        </Button>
      )}

      {canWrite && adding && (
        <div className="space-y-2 rounded-md border border-border p-2.5">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <Label htmlFor="milestone-kind" className="text-[10px]">Milestone</Label>
              <select
                id="milestone-kind"
                value={draft.kind}
                onChange={(event) => setDraft({ ...draft, kind: event.target.value as MilestoneKind })}
                className="h-7 w-full rounded-md border border-input bg-background px-2 text-[11px]"
              >
                {milestoneKinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {milestoneLabels[kind]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="milestone-date" className="text-[10px]">Date</Label>
              <Input
                id="milestone-date"
                type="date"
                value={draft.occurredOn}
                onChange={(event) => setDraft({ ...draft, occurredOn: event.target.value })}
                className="h-7 text-[11px]"
              />
            </div>
            <div>
              <Label htmlFor="milestone-officiant" className="text-[10px]">Officiant</Label>
              <Input
                id="milestone-officiant"
                value={draft.officiant ?? ""}
                onChange={(event) => setDraft({ ...draft, officiant: event.target.value })}
                placeholder="Ptr. Juan Dela Cruz"
                className="h-7 text-[11px]"
              />
            </div>
            <div>
              <Label htmlFor="milestone-location" className="text-[10px]">Place</Label>
              <Input
                id="milestone-location"
                value={draft.location ?? ""}
                onChange={(event) => setDraft({ ...draft, location: event.target.value })}
                placeholder="Main sanctuary"
                className="h-7 text-[11px]"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="milestone-notes" className="text-[10px]">Notes (optional)</Label>
            <Textarea
              id="milestone-notes"
              value={draft.notes ?? ""}
              onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
              rows={2}
              className="text-[11px]"
            />
          </div>
          <div className="flex gap-1">
            <Button size="sm" className="text-xs" disabled={busy} onClick={() => void save()}>
              {busy ? "Saving…" : "Save milestone"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-xs"
              disabled={busy}
              onClick={() => {
                setAdding(false);
                setError(undefined);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
