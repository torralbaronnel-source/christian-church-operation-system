import { useCallback, useEffect, useRef, useState } from "react";
import { Award, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveChurch } from "@/lib/active-church";
import { useAuth } from "@/lib/auth-query";
import { demoChurch, isDemoChurch } from "@/lib/demo-church";
import {
  isCertifiable,
  issuedCertificates,
  milestoneLabels,
  type MilestoneKind,
} from "./certificates-directory";
import { listMilestonesFn } from "./certificates.functions";
import type { MilestoneWithMember } from "./certificates.server";

// The certificate register: every milestone this church has recorded, grouped
// by the kind of certificate it can produce. Numbers are permanent, so the list
// is a register, not a template gallery — reprinting shows the same number.
//
// The kind is picked from the side bar, so it arrives as a prop; the page keeps
// its whole width for the register itself.
//
// The demo church has no milestones bundled, so the register honestly says so
// instead of showing made-up certificates.

export function CertificatesPanel({ kind }: { kind: MilestoneKind }) {
  const { churchId } = useActiveChurch();
  const auth = useAuth();
  const [records, setRecords] = useState<MilestoneWithMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const demo = isDemoChurch(churchId);

  // Which church the list on screen belongs to. A reply that arrives after the
  // reader has moved to another church is dropped, so one church's roll can never
  // land on another's page — and the demo never leaves an error behind.
  const shownChurch = useRef(churchId);
  shownChurch.current = churchId;

  const load = useCallback(async () => {
    // Nothing is asked of the server until the church is known: a demo visitor has
    // no account, so a call made a moment too early would put an error on a page
    // that is working fine.
    if (!churchId) return;
    setLoading(true);
    if (isDemoChurch(churchId)) {
      setRecords([]);
      setError(undefined);
      setLoading(false);
      return;
    }
    try {
      const result = await listMilestonesFn({ data: { churchId } });
      if (shownChurch.current !== churchId) return;
      setRecords(result);
      setError(undefined);
    } catch {
      if (shownChurch.current !== churchId) return;
      setRecords([]);
      setError("Certificates could not be loaded. Refresh to try again.");
    }
    setLoading(false);
  }, [churchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const canPrint = auth.authenticated ? Boolean(auth.user.permissions["membership"]?.["read"]) : true;
  const shown = issuedCertificates(records, kind);
  const awaiting = records.filter((record) => record.kind === kind && !record.certificateNo);

  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">
          {error}
        </p>
      )}

      {demo && (
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          This is the packaged demo church — {demoChurch.name}. Its certificate register is empty and
          nothing here is saved to the database.
        </p>
      )}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading the register…</p>
      ) : shown.length === 0 && awaiting.length === 0 ? (
        <div className="flex min-h-32 flex-col items-center justify-center border-y border-border px-5 py-8 text-center">
          <Award className="mb-2 h-4 w-4 text-muted-foreground" />
          <p className="text-xs font-medium text-foreground">No {milestoneLabels[kind].toLowerCase()} certificates yet</p>
          <p className="mt-1 max-w-lg text-xs text-muted-foreground">
            Record the milestone on a member&apos;s profile, then issue the certificate from there.
          </p>
        </div>
      ) : (
        <>
          {shown.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead className="border-b border-border bg-muted/40 text-[10px] uppercase text-muted-foreground">
                  <tr>
                    {["Certificate no.", "Member", "Date", "Officiant", "Issued", ""].map((heading) => (
                      <th key={heading} className="whitespace-nowrap px-3 py-2 text-left font-semibold">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shown.map((record) => (
                    <tr key={record.id} className="hover:bg-muted/30">
                      <td data-label="No." className="whitespace-nowrap px-3 py-2 font-medium tabular-nums">{record.certificateNo}</td>
                      <td data-lead className="px-3 py-2">
                        {record.memberName}
                        <span className="ml-1 text-muted-foreground">({record.permanentMemberNo})</span>
                      </td>
                      <td data-label="Date" className="whitespace-nowrap px-3 py-2 tabular-nums">{record.occurredOn}</td>
                      <td data-label="Officiant" className="px-3 py-2 text-muted-foreground">{record.officiant ?? "—"}</td>
                      <td data-label="Issued" className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {(record.issuedAt ?? "").slice(0, 10) || "—"}
                      </td>
                      <td data-label="Actions" className="whitespace-nowrap px-3 py-2 text-right">
                        {canPrint && (
                          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[10px]" onClick={() => window.print()}>
                            <Printer className="mr-1 h-3 w-3" /> Print
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {isCertifiable(kind) && awaiting.length > 0 && (
            <div className="rounded-md border border-border bg-card px-3 py-2">
              <p className="text-[11px] font-medium text-foreground">
                {awaiting.length} {awaiting.length === 1 ? "record is" : "records are"} waiting for a certificate
              </p>
              <ul className="mt-1 space-y-0.5 text-[10px] text-muted-foreground">
                {awaiting.slice(0, 5).map((record) => (
                  <li key={record.id}>
                    {record.memberName} · {record.occurredOn}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[10px] text-muted-foreground">
                Open the member&apos;s profile to issue it — the number is assigned once and never changes.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
