import { useEffect, useMemo, useState } from "react";
import {
  BookUser,
  Fingerprint,
  Link2,
  QrCode,
  Search,
  ShieldOff,
  Undo2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, MetaPill, PageHeader, Panel, RowAction } from "@/components/dev/dev-ui";
import {
  globalCounts,
  globalFilterFrom,
  globalFilterLabels,
  globalRegistryFilters,
  identityCardNote,
  tieSummary,
  type GlobalPersonRow,
  type GlobalRegistryFilter,
} from "./global-registry-directory";
import {
  issueGlobalPassFn,
  linkGlobalPeopleFn,
  listGlobalPeopleFn,
  revokeGlobalPassFn,
  sharedNumbersFn,
  unlinkGlobalPersonFn,
} from "./global-registry.functions";

// The Global Registry.
//
// It replaces the two screens that used to answer the same question separately - a
// central membership registry that knew which churches held a person, and an
// identity registry that knew whether their card still worked. One row per person
// now answers both, and the tidying that used to need three clicks (find the
// person, open their record, find their church) is a button on the row.

export function GlobalRegistrySection({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<GlobalPersonRow[]>([]);
  const [shared, setShared] = useState<{ number: string; people: number }[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<GlobalRegistryFilter>("all");
  const [open, setOpen] = useState<GlobalPersonRow | null>(null);
  const [joinTarget, setJoinTarget] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);

  async function load(nextQuery = query, nextFilter = filter) {
    setBusy(true);
    setError("");
    try {
      const [people, numbers] = await Promise.all([
        listGlobalPeopleFn({ data: { query: nextQuery, filter: nextFilter } }),
        sharedNumbersFn(),
      ]);
      setRows(people);
      setShared(numbers);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The registry did not answer.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load("", "all");
    // Read once on open: every later read is asked for by a control.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = useMemo(() => globalCounts(rows), [rows]);

  /** Hand out a card without leaving this screen. */
  async function issuePass(row: GlobalPersonRow) {
    if (!canWrite) return;
    setBusy(true);
    setNotice("");
    try {
      const issued = await issueGlobalPassFn({ data: { memberId: row.memberId } });
      setNotice(
        issued.ok
          ? `A card is ready for ${row.displayName}. The pass it replaces no longer works.`
          : (issued.error ?? "That card could not be created."),
      );
      await load();
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "That card could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function voidPass(row: GlobalPersonRow) {
    if (!canWrite || row.liveTokenIds.length === 0) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await revokeGlobalPassFn({
        data: { tokenId: row.liveTokenIds[0]!, reason: "Voided from the global registry." },
      });
      setNotice(
        result.ok
          ? `${row.displayName}'s card is void. Create a new one to hand out.`
          : (result.error ?? "That card could not be voided."),
      );
      await load();
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "That card could not be voided.");
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    if (!open) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await linkGlobalPeopleFn({
        data: {
          sourceId: open.identityId,
          targetId: joinTarget.trim(),
          reason: "Joined from the global registry.",
        },
      });
      setNotice(
        result.ok
          ? "Joined. Nothing was deleted: this identity now points at the one that survives."
          : (result.reason ?? "That link was refused."),
      );
      if (result.ok) {
        setJoinTarget("");
        setOpen(null);
        await load();
      }
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "That link was refused.");
    } finally {
      setBusy(false);
    }
  }

  async function unjoin() {
    if (!open) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await unlinkGlobalPersonFn({ data: { sourceId: open.identityId } });
      setNotice(
        result.ok
          ? "Link undone. That person stands on their own again."
          : (result.reason ?? "There was no link to undo."),
      );
      if (result.ok) {
        setOpen(null);
        await load();
      }
    } catch (failure) {
      setNotice(failure instanceof Error ? failure.message : "There was no link to undo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Global Registry"
        description="One person, one row: every church that holds them, and whether the card in their hand still works."
      />

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">
          {notice}
        </div>
      )}

      <Panel
        title="People"
        description="Search a name, a member number or a church. Nothing here is ever guessed: two churches sharing a number is reported, not repaired."
        actions={
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.75}
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void load();
              }}
              placeholder="Search people…"
              className="h-7 w-56 pl-7 text-[11px]"
              aria-label="Search people"
            />
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap gap-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-[11px]"
            onClick={() => void load()}
            disabled={busy}
          >
            {busy ? "Reading…" : "Search"}
          </Button>
          {globalRegistryFilters.map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => {
                setFilter(entry);
                void load(query, entry);
              }}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                filter === entry
                  ? "border-primary bg-accent text-accent-foreground"
                  : "border-border text-muted-foreground hover:bg-muted"
              }`}
            >
              {globalFilterLabels[entry]} · {counts[entry]}
            </button>
          ))}
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={BookUser}
            title="No people to show"
            text={
              query.trim()
                ? `Nobody here matches “${query.trim()}”.`
                : "The registry lists people a church has already registered. The first member a church adds creates the first identity."
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.identityId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium">{row.displayName}</p>
                  <p className="truncate text-[10px] text-muted-foreground">
                    {tieSummary(row.churches)}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1">
                    {row.numbers.map((number) => (
                      <MetaPill key={`${row.identityId}-${number}`}>{number}</MetaPill>
                    ))}
                    {row.linkedTo && <MetaPill>rolled up</MetaPill>}
                    {row.sharedNumber && <MetaPill>shared number</MetaPill>}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1">
                  <MetaPill>{row.status}</MetaPill>
                  {canWrite && (
                    <>
                      <RowAction onClick={() => void issuePass(row)} disabled={busy}>
                        {row.livePass ? "New card" : "Create card"}
                      </RowAction>
                      {row.livePass && (
                        <RowAction onClick={() => void voidPass(row)} disabled={busy}>
                          Void card
                        </RowAction>
                      )}
                    </>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => {
                      setOpen(row);
                      setNotice("");
                      setJoinTarget("");
                    }}
                  >
                    Open
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {open && (
        <Panel title="One person" description="Nothing is deleted here, and nothing is merged by guessing.">
          <div className="space-y-3">
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2">
              <p className="text-[11px] font-medium">{open.displayName}</p>
              <p className="font-mono text-[10px] text-muted-foreground">{open.identityId}</p>
              <p className="mt-1 text-[10px] text-muted-foreground">{identityCardNote(open.liveTokenIds.length)}</p>
            </div>

            <div>
              <p className="text-[11px] font-medium">Churches holding this person</p>
              <table className="mt-1 w-full text-left text-[11px]">
                <thead className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Church</th>
                    <th className="py-1 pr-2 font-medium">Number</th>
                    <th className="py-1 font-medium">Tie</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {open.churches.map((church) => (
                    <tr key={`${church.name}-${church.tie}-${church.memberNo}`}>
                      <td className="py-1.5 pr-2">{church.name}</td>
                      <td className="py-1.5 pr-2 font-mono">{church.memberNo || "—"}</td>
                      <td className="py-1.5">
                        <MetaPill>{church.tie === "own" ? "registered here" : "also belongs"}</MetaPill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                Each church keeps its own number and its own records. Holding one identity never
                shares a membership, a contact detail or a pastoral note.
              </p>
            </div>

            {canWrite && (
              <div className="border-t border-border pt-3">
                <p className="text-[11px] font-medium">Roll two records into one person</p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Only when you are certain these two records are one human being. The identity you
                  enter is kept as a pointer — nothing is deleted, and it can be undone.
                </p>
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <Field label="Identity to join to" id="join-target">
                    <Input
                      id="join-target"
                      value={joinTarget}
                      onChange={(event) => setJoinTarget(event.target.value)}
                      placeholder="e.g. per_mem_yesteam_003"
                      className="h-8 w-64 font-mono text-[11px]"
                    />
                  </Field>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 px-3 text-[11px]"
                    onClick={() => void join()}
                    disabled={busy || !joinTarget.trim()}
                  >
                    <Link2 className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
                    Join
                  </Button>
                  {open.linkedTo && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 px-3 text-[11px]"
                      onClick={() => void unjoin()}
                      disabled={busy}
                    >
                      <Undo2 className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
                      Undo link
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 px-3 text-[11px]"
                    onClick={() => setOpen(null)}
                  >
                    Close
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Panel>
      )}

      {shared.length > 0 && (
        <Panel
          title="Numbers more than one person holds"
          description="Two churches each counting from one is normal. Nothing is merged because of it — check each pair before deciding."
        >
          <ul className="flex flex-wrap gap-1.5">
            {shared.map((entry) => (
              <li key={entry.number}>
                <button
                  type="button"
                  className="rounded-full border border-border px-2.5 py-1 text-[11px] hover:bg-muted"
                  onClick={() => {
                    setFilter("shared-number");
                    setQuery(entry.number);
                    void load(entry.number, "shared-number");
                  }}
                >
                  <span className="font-mono">{entry.number}</span> · {entry.people} people
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <InfoCard
          icon={<Fingerprint className="h-3.5 w-3.5" strokeWidth={1.75} />}
          title="One row per person"
          body="A member number belongs to one church, so two churches may each hold CCOS-2026-00001. The identity behind it is what keeps them apart."
        />
        <InfoCard
          icon={<QrCode className="h-3.5 w-3.5" strokeWidth={1.75} />}
          title="A card, not a login"
          body="A member needs no email, password or account. Create a card here and they can be scanned, recorded and visited."
        />
        <InfoCard
          icon={<ShieldOff className="h-3.5 w-3.5" strokeWidth={1.75} />}
          title="Never guessed"
          body="A matching name, number or phone number never merges two records. Joining them is an explicit, recorded, undoable decision."
        />
      </div>
    </div>
  );
}

function InfoCard({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold">
        <span className="text-muted-foreground">{icon}</span>
        {title}
      </p>
      <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{body}</p>
    </div>
  );
}

/** Kept for the console's own summary line: people, churches and cards at a glance. */
export function GlobalRegistryStats({ rows }: { rows: GlobalPersonRow[] }) {
  const cards = rows.filter((row) => row.livePass).length;
  return (
    <p className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
      <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
      {rows.length} people · {cards} with a working card
    </p>
  );
}
