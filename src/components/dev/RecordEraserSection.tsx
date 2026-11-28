import { useMemo, useState } from "react";
import { AlertTriangle, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "./dev-ui";
import {
  erasableRecords,
  eraserConfirmationPhrase,
  eraserExcludedTables,
  eraserRefusal,
} from "@/features/platform-records/record-eraser-directory";
import { eraseRecordsFn, previewRecordsFn, type EraserPreview } from "@/features/platform-records/record-eraser.functions";

/**
 * The Platform Owner's record eraser.
 *
 * Three things are deliberate. The kind of record is chosen before anything is
 * typed, so a delete is never a vague "some data". The count is shown before the
 * confirmation, because the phrase names a person rather than a number. And the
 * delete button stays disabled until the phrase matches exactly, so a stray click
 * cannot destroy a service history.
 *
 * `mayErase` is presentation only: the endpoint asks the session for the Owner's
 * permission again, so editing this page in a browser changes nothing.
 */
export function RecordEraserSection({
  mayErase,
  churches,
  selectedId,
  onSelect,
  onDeleted,
}: {
  mayErase: boolean;
  churches: { id: string; name: string; slug: string }[];
  selectedId: string;
  onSelect: (churchId: string) => void;
  onDeleted?: () => void;
}) {
  const [recordId, setRecordId] = useState(erasableRecords[0]?.id ?? "");
  const [personRef, setPersonRef] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const [preview, setPreview] = useState<EraserPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const record = useMemo(
    () => erasableRecords.find((entry) => entry.id === recordId) ?? erasableRecords[0]!,
    [recordId],
  );
  const scope = { churchId: selectedId, personRef };
  const phrase = eraserConfirmationPhrase(record, scope);

  // The same refusal the server will give, so a disabled button and a refused
  // request never tell two different stories.
  const refusal = eraserRefusal({
    recordId: record.id,
    scope,
    confirm,
    reason,
    platformRole: mayErase ? "owner" : "admin",
  });

  function reset(): void {
    setPreview(null);
    setConfirm("");
    setError(null);
    setDone(null);
  }

  async function check(): Promise<void> {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      setPreview(await previewRecordsFn({ data: { churchId: selectedId, recordId: record.id, personRef } }));
    } catch (caught) {
      setPreview(null);
      setError(caught instanceof Error ? caught.message : "Could not count those records.");
    } finally {
      setBusy(false);
    }
  }

  async function erase(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const result = await eraseRecordsFn({
        data: { churchId: selectedId, recordId: record.id, personRef, confirm, reason },
      });
      setDone(result.summary);
      setPreview(null);
      setConfirm("");
      setPersonRef("");
      onDeleted?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The delete did not go through.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <section className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-[12px] text-amber-900">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <p className="leading-relaxed">
          Deleting a record cannot be undone. Every deletion is written to the platform audit log and to the church's
          own data-access log, with your name and the reason you give.
          {!mayErase && " Only the Platform Owner may use this screen; you can look, but the delete is refused."}
        </p>
      </section>

      <Panel title="Who and what" description="Choose the church that owns the record, then the person and the kind of record.">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-[11px] font-medium">
            Church that owns the record
            <select
              className="mt-1 h-11 w-full rounded-md border border-border bg-background px-2 text-xs sm:h-9 sm:text-[11px]"
              value={selectedId}
              onChange={(event) => {
                onSelect(event.target.value);
                reset();
              }}
            >
              <option value="">Choose a church…</option>
              {churches.map((church) => (
                <option key={church.id} value={church.id}>
                  {church.name} ({church.slug})
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[11px] font-medium">
            {record.person.label.charAt(0).toUpperCase() + record.person.label.slice(1)}
            <Input
              className="mt-1 h-11 sm:h-9"
              value={personRef}
              onChange={(event) => {
                setPersonRef(event.target.value);
                reset();
              }}
              placeholder={record.person.hint}
            />
          </label>
        </div>

        <fieldset className="mt-3">
          <legend className="text-[11px] font-medium">Kind of record</legend>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
            {erasableRecords.map((entry) => {
              const active = entry.id === record.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => {
                    setRecordId(entry.id);
                    reset();
                  }}
                  aria-pressed={active}
                  className={`min-h-11 rounded-lg border px-3 py-2 text-left text-[11px] transition-colors sm:min-h-0 ${
                    active ? "border-foreground/40 bg-muted/60" : "border-border hover:bg-muted/40"
                  }`}
                >
                  <span className="block font-medium">{entry.label}</span>
                  <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">{entry.blurb}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="mt-3 block text-[11px] font-medium">
          Why is this being deleted?
          <Input
            className="mt-1 h-11 sm:h-9"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setDone(null);
            }}
            placeholder="Recorded with the deletion, for example: member asked in writing."
            maxLength={300}
          />
        </label>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 sm:h-8"
            disabled={busy || !selectedId || !personRef.trim()}
            onClick={() => void check()}
          >
            <Search className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Check what would be deleted
          </Button>
          {preview && (
            <p className="text-[11px] text-muted-foreground">
              <span className="font-semibold text-foreground">{preview.matched.toLocaleString()}</span>{" "}
              {preview.recordLabel.toLowerCase()} would be deleted.
            </p>
          )}
        </div>
      </Panel>

      <Panel
        title="Confirm the deletion"
        description="Typing the phrase is the last step. It names the person, so a phrase typed for one person can never delete another's records."
      >
        <p className="select-all rounded-md border border-border bg-muted/40 px-2 py-1.5 font-mono text-[11px]">{phrase}</p>
        <Input
          className="mt-2 h-11 font-mono text-xs sm:h-9"
          value={confirm}
          onChange={(event) => {
            setConfirm(event.target.value);
            setDone(null);
          }}
          placeholder="Type the phrase exactly"
          aria-label="Confirmation phrase"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="destructive"
            className="h-11 sm:h-8"
            disabled={busy || refusal !== null}
            onClick={() => void erase()}
          >
            <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Delete permanently
          </Button>
          {refusal && confirm.length > 0 && <p className="text-[11px] text-muted-foreground">{refusal}</p>}
        </div>
        {error && <p className="mt-2 text-[11px] font-medium text-rose-700">{error}</p>}
        {done && <p className="mt-2 text-[11px] font-medium text-emerald-700">{done}</p>}
      </Panel>

      <Panel title="What this screen will not delete" description="Each of these has a different, safer door." padded={false}>
        <ul className="divide-y divide-border">
          {eraserExcludedTables.map((entry) => (
            <li key={entry.table} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-3">
              <span className="font-mono text-[10px] text-muted-foreground sm:w-52 sm:shrink-0">{entry.table}</span>
              <span className="text-[11px] leading-relaxed">{entry.reason}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
