import { useEffect, useMemo, useState } from "react";
import { Link2, Loader2, MailCheck, Search, ShieldAlert, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, MetaPill, PageHeader, Panel, RowAction } from "@/components/dev/dev-ui";
import {
  duplicateLoginsFn,
  repairLoginFn,
  type LoginRow,
} from "@/features/access-provisioning/login-identity.functions";

// The Logins screen.
//
// One email address is one login, platform-wide. Before this existed, four
// creation flows each decided for themselves whether to look the address up, and
// the one that forgot minted a second account — which is why an admin sometimes
// needed two passwords for two churches.
//
// This screen answers the two questions an operator has:
//   which addresses exist, and what does each one open?
//   is any address pointing at two accounts, and how do I fix that in one press?
//
// The repair is additive by design: every church row is pointed at the login that
// is kept, so nobody loses access to a church they were granted.

const sourceLabel = (row: LoginRow): string => {
  const parts: string[] = [];
  if (row.platform) parts.push("Platform console");
  if (row.churches.length > 0) {
    parts.push(row.churches.length === 1 ? "1 church" : `${row.churches.length} churches`);
  }
  return parts.join(" · ") || "No live access";
};

export function LoginsSection({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<LoginRow[]>([]);
  const [duplicates, setDuplicates] = useState<LoginRow[]>([]);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [repairing, setRepairing] = useState("");
  const [query, setQuery] = useState("");

  async function load() {
    setBusy(true);
    setError("");
    try {
      const answer = await duplicateLoginsFn();
      setRows(answer.all);
      setDuplicates(answer.duplicates);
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
          ? `Repaired. ${result.changed ?? 0} record(s) now point at one login, and no church lost access.`
          : (result.error ?? "That repair was refused."),
      );
      if (result.ok) await load();
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "That repair was refused.");
    } finally {
      setRepairing("");
    }
  }

  // The list is filtered on the client because it is one small read: every address
  // on the platform fits in a single answer, and re-reading it per keystroke would
  // spend a request to filter data already in hand.
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (row) =>
        row.email.includes(needle) ||
        row.churches.some((churchId) => churchId.toLowerCase().includes(needle)),
    );
  }, [rows, query]);

  const sharingCount = rows.filter((row) => row.churches.length > 1 || row.platform).length;

  return (
    <>
      <PageHeader
        title="Logins"
        description="One email address is one login. Church, admin, portal and platform access all point at the same account, so the same credentials open every church a person holds."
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

      {/* The headline number: how many addresses already open more than one place.
          That is the whole point of the guardrail, so it is stated, not implied. */}
      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        <Tile label="Addresses" value={rows.length} hint="Every distinct work address." />
        <Tile
          label="Open more than one place"
          value={sharingCount}
          hint="One password, several churches."
        />
        <Tile
          label="Duplicates"
          value={duplicates.length}
          hint={duplicates.length === 0 ? "Nothing to repair." : "One address, two logins."}
          tone={duplicates.length > 0 ? "bad" : "good"}
        />
      </div>

      <Panel
        title="Duplicate logins"
        description="Two different accounts for one address. Repairing points every record at the login you keep; nothing is deleted and no church loses the access it granted."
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
                : "Every address resolves to exactly one login. A new church, an added admin and a granted portal user all link to the account that already exists."
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {duplicates.map((row) => (
              <div key={row.email} className="flex flex-wrap items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{row.email}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {row.workosUserIds.length} accounts · {sourceLabel(row)}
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
                        <Loader2
                          className="h-3 w-3 animate-spin text-muted-foreground"
                          aria-hidden
                        />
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

      {/* The full list sits beside the repair queue: an operator needs to see what
          each address opens, not only the two that are broken. */}
      <div className="mt-3" />
      <Panel
        title="Every address"
        description="What each login opens today. A person who runs two churches has one row here, not two."
        actions={
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search address or church"
              className="h-7 w-56 pl-7 text-[11px]"
              aria-label="Search logins"
            />
          </div>
        }
      >
        {shown.length === 0 ? (
          <EmptyState
            icon={busy ? Loader2 : Users}
            title={busy ? "Reading the registry…" : query ? "No address matches" : "No logins yet"}
            text={
              busy
                ? "Asking the platform which addresses exist."
                : query
                  ? "Nothing on the platform matches that search. Clear it to see every address."
                  : "Provisioning a church or adding an admin creates the first one automatically."
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {shown.map((row) => (
              <div key={row.email} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-muted text-[10px] font-semibold uppercase text-muted-foreground">
                  {row.email.slice(0, 1)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{row.email}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {sourceLabel(row)} · {row.rows} {row.rows === 1 ? "record" : "records"}
                  </p>
                </div>
                {row.duplicate ? (
                  <MetaPill>{row.workosUserIds.length} logins</MetaPill>
                ) : row.churches.length > 1 || row.platform ? (
                  <MetaPill>Shared login</MetaPill>
                ) : (
                  <MetaPill>{row.churches.length === 1 ? "One church" : "No church"}</MetaPill>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>
          Guardrails are on. Creating a church, adding an admin, changing an admin&apos;s email or
          granting portal access checks this registry first: an address that already signs in is
          linked to the new church, never created again. The unique index on the address refuses a
          duplicate even if a future screen forgets to ask.
        </span>
      </div>
    </>
  );
}

function Tile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  tone?: "good" | "bad";
}) {
  const colour =
    tone === "bad"
      ? "border-red-300 bg-red-50 text-red-800"
      : tone === "good"
        ? "border-emerald-300 bg-emerald-50 text-emerald-800"
        : "border-border bg-card text-foreground";
  return (
    <div className={`rounded-md border px-3 py-2 ${colour}`}>
      <p className="text-[10px] uppercase tracking-wide opacity-70">{label}</p>
      <p className="mt-0.5 text-lg font-semibold leading-none">{value}</p>
      <p className="mt-1 text-[10px] opacity-70">{hint}</p>
    </div>
  );
}
