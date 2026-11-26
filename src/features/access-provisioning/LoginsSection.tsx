import { useEffect, useState } from "react";
import { Link2, Loader2, MailCheck, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, MetaPill, PageHeader, Panel, RowAction } from "@/components/dev/dev-ui";
import { duplicateLoginsFn, repairLoginFn } from "@/features/access-provisioning/login-identity.functions";

// The Logins screen.
//
// One email address is one login. The registry behind this screen records that,
// so a church, an admin or a portal user can never quietly mint a second account
// for someone who already signs in. This screen shows the addresses that are
// registered and, if one ever pointed at two accounts, offers the one press that
// repairs it without taking access away from any church.

type Duplicate = { email: string; workosUserIds: string[]; churches: string[] };

export function LoginsSection({ canWrite }: { canWrite: boolean }) {
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [repairing, setRepairing] = useState("");

  async function load() {
    setBusy(true);
    setError("");
    try {
      setDuplicates(await duplicateLoginsFn());
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The logins list did not answer.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function repair(email: string, keepWorkosUserId: string) {
    setRepairing(email);
    setNotice("");
    try {
      const result = await repairLoginFn({ data: { email, keepWorkosUserId } });
      setNotice(
        result.ok
          ? `Repaired. ${result.changed ?? 0} church record(s) now point at one login, and no access was removed.`
          : (result.error ?? "That repair was refused."),
      );
      if (result.ok) await load();
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "That repair was refused.");
    } finally {
      setRepairing("");
    }
  }

  return (
    <>
      <PageHeader
        title="Logins"
        description="One email address is one login. Church, admin and portal access all point at the same account, so nobody is ever invited or created twice for the same address."
      />

      {notice && (
        <div className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">
          {notice}
        </div>
      )}
      {error && (
        <div className="mb-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">
          {error}
        </div>
      )}

      <Panel
        title="Duplicate logins"
        description="Two different accounts for one address. Repairing points every church record at the login you keep; nothing is deleted and no church loses the access it granted."
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-[11px]"
            onClick={() => void load()}
            disabled={busy}
          >
            {busy ? "Reading…" : "Refresh"}
          </Button>
        }
      >
        {duplicates.length === 0 ? (
          <EmptyState
            icon={MailCheck}
            title={busy ? "Reading the registry…" : "No duplicate logins"}
            text={
              busy
                ? "Asking the platform which addresses point at more than one account."
                : "Every address resolves to exactly one login. A new church, an invited admin and a granted portal user all link to the existing account instead of creating another."
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {duplicates.map((row) => (
              <div key={row.email} className="flex flex-wrap items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{row.email}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {row.workosUserIds.length} accounts · churches: {row.churches.join(", ") || "none"}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {row.workosUserIds.map((id, index) => (
                      <MetaPill key={id}>
                        {index === 0 ? "keep " : "drop "}
                        {id}
                      </MetaPill>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {canWrite ? (
                    <>
                      <RowAction
                        onClick={() => void repair(row.email, row.workosUserIds[0] ?? "")}
                        disabled={busy || repairing === row.email}
                      >
                        <Link2 className="mr-1 inline h-3 w-3" aria-hidden />
                        {repairing === row.email ? "Repairing…" : "Keep first, repair"}
                      </RowAction>
                      {repairing === row.email && (
                        <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" aria-hidden />
                      )}
                    </>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">Read only</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>
          Guardrails are on. Creating a church, inviting an admin or granting portal access checks this
          registry first: an address that already signs in is linked to the new church, never invited or
          created again. The unique index on the address refuses a duplicate even if a future screen forgets
          to ask.
        </span>
      </div>
    </>
  );
}
