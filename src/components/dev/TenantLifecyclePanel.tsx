import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Archive, Loader2, PlayCircle, ShieldOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/dev/dev-ui";
import type { ChurchRecord } from "@/lib/church-directory";
import {
  formatBytes,
  lifecycleRefusal,
  purgeConfirmationPhrase,
  purgeConfirmed,
  tenantSharedTables,
  tenantTierLabels,
  type TenantTier,
} from "@/features/tenant-lifecycle/tenant-lifecycle-directory";
import { changeTenantStatusFn, purgeTenantFn, readTenantManifestFn } from "@/features/tenant-lifecycle/tenant-lifecycle.functions";
import type { TenantManifest } from "@/features/tenant-lifecycle/tenant-lifecycle.server";

// The tenant lifecycle cockpit inside the developer console.
//
// A church is a bundle, not a row, so this panel counts what the church owns
// before offering anything destructive, and it never shows the purge button
// until the church's own address has been typed out.

const tierOrder: TenantTier[] = ["identity", "congregation", "operations", "finance", "web"];

export function TenantLifecyclePanel({
  church,
  readOnly,
  onChanged,
}: {
  church: ChurchRecord;
  readOnly: boolean;
  onChanged: () => void;
}) {
  const [manifest, setManifest] = useState<TenantManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true);
    setProblem(null);
    readTenantManifestFn({ data: { churchId: church.id } })
      .then((next) => {
        if (live) setManifest(next);
      })
      .catch((error: unknown) => {
        if (live) setProblem(error instanceof Error ? error.message : "The footprint could not be read.");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [church.id]);

  const grouped = useMemo(() => {
    const rows = manifest?.database.rows ?? [];
    return tierOrder
      .map((tier) => ({ tier, label: tenantTierLabels[tier], rows: rows.filter((row) => row.tier === tier) }))
      .filter((group) => group.rows.some((row) => row.count > 0 || row.uncounted));
  }, [manifest]);

  async function changeStatus(action: "suspend" | "archive" | "reactivate") {
    const refusal = lifecycleRefusal(church.status, action);
    if (refusal) {
      setProblem(refusal);
      return;
    }
    setBusy(action);
    setProblem(null);
    setNotice(null);
    try {
      const result = await changeTenantStatusFn({ data: { churchId: church.id, action } });
      setManifest(result.manifest);
      setNotice(result.message);
      onChanged();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That change could not be saved.");
    } finally {
      setBusy(null);
    }
  }

  async function purge() {
    setBusy("purge");
    setProblem(null);
    setNotice(null);
    try {
      const result = await purgeTenantFn({
        data: { churchId: church.id, confirmSlug: typed, reason: reason.trim() },
      });
      setNotice(
        [
          result.message,
          result.leftovers.length
            ? `Still found: ${result.leftovers
                .map((row) => (row.uncounted ? `${row.table} could not be counted` : `${row.table} ${row.count}`))
                .join(", ")}.`
            : "Checked afterwards: no rows left behind.",
          result.leftoverFiles.length ? `Files not removed: ${result.leftoverFiles.length}.` : "",
          result.sharedIntact
            ? "Platform settings untouched."
            : "Warning: the platform's shared settings row could not be checked, or changed. Run the manifest again before trusting this receipt."
        ]
          .filter(Boolean)
          .join(" "),
      );
      setManifest(null);
      onChanged();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The church could not be purged.");
    } finally {
      setBusy(null);
    }
  }

  const phrase = purgeConfirmationPhrase(church.slug);
  const canPurge = purgeConfirmed(typed, church.slug) && reason.trim().length >= 3 && !readOnly;

  return (
    <section className="space-y-3 border-t border-border pt-4">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Tenant life cycle
        </p>
        {loading && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
      </div>

      {problem && (
        <p role="alert" className="rounded-md bg-destructive/10 px-2 py-1.5 text-[10px] leading-snug text-destructive">
          {problem}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-md bg-emerald-50 px-2 py-1.5 text-[10px] leading-snug text-emerald-800">
          {notice}
        </p>
      )}

      <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-muted/30 px-2 py-1.5">
        {[
          { label: "Rows", value: manifest ? manifest.database.totalRecords.toLocaleString() : "—" },
          { label: "Files", value: manifest ? String(manifest.storage.fileCount) : "—" },
          { label: "Storage", value: manifest ? manifest.storage.formattedSize : "—" },
        ].map((figure) => (
          <div key={figure.label}>
            <p className="text-[9px] uppercase tracking-wide text-muted-foreground">{figure.label}</p>
            <p className="font-mono text-[11px] font-semibold tabular-nums">{figure.value}</p>
          </div>
        ))}
      </div>

      {manifest && !manifest.storage.available && (
        <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[10px] text-amber-900">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>The bucket could not be read, so the file count may be short. {manifest.storage.note ?? ""}</span>
        </p>
      )}

      {loading && !manifest ? (
        <p className="text-[10px] text-muted-foreground">Counting what this church owns…</p>
      ) : grouped.length ? (
        <div className="space-y-2">
          {grouped.map((group) => (
            <div key={group.tier}>
              <p className="text-[10px] font-medium text-foreground">{group.label}</p>
              <ul className="mt-0.5 space-y-0.5">
                {group.rows.map((row) => (
                  <li key={row.table} className="flex items-baseline justify-between gap-2 text-[10px] text-muted-foreground">
                    <span className="truncate">{row.label}</span>
                    <span className="font-mono tabular-nums">
                      {row.uncounted ? "—" : row.count.toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[10px] text-muted-foreground">This church owns no records yet.</p>
      )}

      {manifest && (
        <p className="text-[10px] leading-snug text-muted-foreground">
          Shared platform settings: {manifest.platform.rows} row{manifest.platform.rows === 1 ? "" : "s"} kept
          {manifest.platform.references > 0
            ? ` · ${manifest.platform.references} name this church, so a purge will report them`
            : " — one platform-wide row every church shares."}
        </p>
      )}

      {manifest && (
        <p className="text-[10px] leading-snug text-muted-foreground">
          Kept out of the bundle on purpose: {tenantSharedTables.map((entry) => entry.table).join(", ")}. None
          of them can hold a row for one church.
        </p>
      )}

      <div className="flex flex-wrap gap-1.5">
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-[11px]"
          disabled={readOnly || busy !== null || Boolean(lifecycleRefusal(church.status, "suspend"))}
          onClick={() => void changeStatus("suspend")}
        >
          {busy === "suspend" ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <ShieldOff className="mr-1 h-3 w-3" />}
          Suspend
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-[11px]"
          disabled={readOnly || busy !== null || Boolean(lifecycleRefusal(church.status, "archive"))}
          onClick={() => void changeStatus("archive")}
        >
          {busy === "archive" ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Archive className="mr-1 h-3 w-3" />}
          Archive
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-[11px]"
          disabled={readOnly || busy !== null || Boolean(lifecycleRefusal(church.status, "reactivate"))}
          onClick={() => void changeStatus("reactivate")}
        >
          {busy === "reactivate" ? (
            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
          ) : (
            <PlayCircle className="mr-1 h-3 w-3" />
          )}
          Reactivate
        </Button>
      </div>

      <Panel
        title="Delete this church permanently"
        description="Removes every row and every stored file. This cannot be undone, so it asks for the church's own address."
      >
        <div className="space-y-2">
          <p className="text-[10px] text-muted-foreground">
            Type <span className="font-mono font-semibold text-foreground">{phrase}</span> to unlock the button.
          </p>
          <Input
            aria-label="Type the church address to confirm"
            className="h-8 font-mono text-xs"
            placeholder={phrase}
            value={typed}
            disabled={readOnly}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Input
            aria-label="Why this church is being purged"
            className="h-8 text-xs"
            placeholder="Reason, e.g. test tenant cleanup"
            value={reason}
            disabled={readOnly}
            onChange={(event) => setReason(event.target.value)}
          />
          <Button
            variant="destructive"
            size="sm"
            className="h-7 w-full text-[11px]"
            disabled={!canPurge || busy !== null}
            onClick={() => void purge()}
          >
            {busy === "purge" ? (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            ) : (
              <Trash2 className="mr-1 h-3 w-3" />
            )}
            Deep purge (zero residue)
          </Button>
          {manifest && (
            <p className="text-[10px] text-muted-foreground">
              This would remove {manifest.database.totalRecords.toLocaleString()} rows and{" "}
              {manifest.storage.fileCount} files ({formatBytes(manifest.storage.totalBytes)}).
            </p>
          )}
        </div>
      </Panel>
    </section>
  );
}
