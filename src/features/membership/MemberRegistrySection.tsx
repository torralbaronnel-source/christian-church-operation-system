import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, BookUser, Building2, Link2, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, MetaPill, PageHeader, Panel, RowAction } from "@/components/dev/dev-ui";
import { affiliationLabels } from "./member-affiliation-directory";
import {
  affiliateMember,
  affiliationTargets,
  endAffiliation,
  listMemberAffiliations,
  listRegistryPeople,
} from "./member-affiliation.functions";
import type { MemberAffiliation } from "./member-affiliation.functions";

// The console's central membership registry.
//
// A person is one record. This workspace shows the ties that record holds: the
// church they are registered at, plus any other church in the same organization
// they also belong to. It never offers a church in another organization, because
// the server would refuse it and the form should not propose what it will refuse.

type Row = { id: string; name: string; number: string; churchName: string };

export function MemberRegistrySection({ canWrite }: { canWrite: boolean }) {
  const [needle, setNeedle] = useState("");
  const [memberId, setMemberId] = useState<string>("");
  const [ties, setTies] = useState<MemberAffiliation[]>([]);
  const [targets, setTargets] = useState<{ organizationName: string | null; churches: { id: string; name: string }[] }>({
    organizationName: null,
    churches: [],
  });
  const [churchId, setChurchId] = useState("");
  const [role, setRole] = useState<"primary" | "participating">("participating");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // The people list comes from the registry's own directory read.
  const people = useQuery({
    queryKey: ["platform", "membership", "people"],
    queryFn: listRegistryPeople,
  });

  useEffect(() => {
    if (!memberId) return;
    let live = true;
    setError(null);
    void (async () => {
      try {
        const [list, options] = await Promise.all([
          listMemberAffiliations(memberId),
          affiliationTargets(memberId),
        ]);
        if (!live) return;
        setTies(list);
        setTargets({ organizationName: options.organizationName, churches: options.churches });
      } catch (err) {
        if (live) setError((err as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [memberId]);

  const filtered = useMemo(() => {
    const list = people.data ?? [];
    const term = needle.trim().toLowerCase();
    if (!term) return list;
    return list.filter((row) => `${row.name} ${row.number} ${row.churchName}`.toLowerCase().includes(term));
  }, [needle, people.data]);

  const selected = filtered.find((row) => row.id === memberId) ?? null;
  const liveTies = ties.filter((tie) => tie.status === "active");

  async function addTie() {
    if (!memberId || !churchId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await affiliateMember({ memberId, churchId, role, ...(notes.trim() ? { notes: notes.trim() } : {}) });
      setNotice(`Recorded: ${affiliationLabels[role].toLowerCase()} of ${targets.churches.find((c) => c.id === churchId)?.name ?? created.churchId}.`);
      const [list] = await Promise.all([listMemberAffiliations(memberId)]);
      setTies(list);
      setChurchId("");
      setNotes("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function endTie(id: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await endAffiliation(id);
      setNotice("Ended. The record stays, marked ended.");
      const list = await listMemberAffiliations(memberId);
      setTies(list);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Central membership registry"
        description="One person, one record. A member can also belong to other churches in the same organization — their own church, their number and their record never move."
      />

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">{error}</div>
      )}
      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">{notice}</div>
      )}

      <Panel
        title="Find a person"
        description="Search by name, member number or church."
        actions={
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} />
            <Input
              value={needle}
              onChange={(event) => setNeedle(event.target.value)}
              placeholder="Search people…"
              className="h-7 w-56 pl-7 text-[11px]"
              aria-label="Search people"
            />
          </div>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon={BookUser}
            title="No people to show"
            text="The registry lists people already recorded in a church, with the member number that church issued."
          />
        ) : (
          <ul className="divide-y divide-border">
            {filtered.slice(0, 12).map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium">{row.name}</p>
                  <p className="truncate text-[10px] text-muted-foreground">
                    {row.number} · {row.churchName}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={row.id === memberId ? "default" : "outline"}
                  className="h-7 px-2 text-[11px]"
                  onClick={() => setMemberId(row.id)}
                >
                  {row.id === memberId ? "Selected" : "Open"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {memberId && (
        <Panel
          title="Church affiliations"
          description={
            targets.organizationName
              ? `Only churches inside ${targets.organizationName} can be joined.`
              : "This person's church belongs to no organization, so there is nothing to join yet."
          }
        >
          <div className="space-y-3">
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2">
              <p className="text-[11px] font-medium">
                {selected ? selected.name : "Member"} · {selected?.number ?? ""}
              </p>
              <p className="text-[10px] text-muted-foreground">
                Registered at {selected?.churchName ?? "—"}
                {liveTies.length > 0 ? ` · also at ${liveTies.map((tie) => tie.churchName).join(", ")}` : ""}
              </p>
            </div>

            {liveTies.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                No second church yet. Add one below and the person stays one record.
              </p>
            ) : (
              <table className="w-full text-left text-[11px]">
                <thead className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Church</th>
                    <th className="py-1 pr-2 font-medium">Tie</th>
                    <th className="py-1 pr-2 font-medium">Since</th>
                    <th className="py-1 font-medium" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ties.map((tie) => (
                    <tr key={tie.id} className={tie.status === "active" ? "" : "text-muted-foreground"}>
                      <td className="py-1.5 pr-2">{tie.churchName}</td>
                      <td className="py-1.5 pr-2">
                        <MetaPill>{affiliationLabels[tie.role as "primary" | "participating"] ?? tie.role}</MetaPill>
                        {tie.status !== "active" && <MetaPill>ended</MetaPill>}
                      </td>
                      <td className="py-1.5 pr-2">{tie.startedOn ?? "—"}</td>
                      <td className="py-1.5 text-right">
                        {canWrite && tie.status === "active" && (
                          <RowAction onClick={() => void endTie(tie.id)} disabled={busy}>
                            End
                          </RowAction>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {canWrite && targets.churches.length > 0 && (
              <div className="grid gap-2 border-t border-border pt-3 sm:grid-cols-2">
                <Field label="Church" id="affiliation-church">
                  <select
                    id="affiliation-church"
                    value={churchId}
                    onChange={(event) => setChurchId(event.target.value)}
                    className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px]"
                  >
                    <option value="">Choose a church…</option>
                    {targets.churches
                      .filter((church) => church.id !== liveTies.find((tie) => tie.churchId === church.id)?.churchId)
                      .map((church) => (
                        <option key={church.id} value={church.id}>
                          {church.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Kind of tie" id="affiliation-role">
                  <select
                    id="affiliation-role"
                    value={role}
                    onChange={(event) => setRole(event.target.value as "primary" | "participating")}
                    className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px]"
                  >
                    <option value="participating">{affiliationLabels.participating}</option>
                    <option value="primary">{affiliationLabels.primary}</option>
                  </select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Note (optional)" id="affiliation-notes" hint="Kept with the tie, never shown to the other church.">
                    <Input
                      id="affiliation-notes"
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                      className="h-8 text-[11px]"
                      placeholder="Why this tie was recorded"
                    />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 px-3 text-[11px]"
                    onClick={() => void addTie()}
                    disabled={busy || !churchId}
                  >
                    <Link2 className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
                    {busy ? "Recording…" : "Add affiliation"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Panel>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <InfoCard
          icon={<Users className="h-3.5 w-3.5" strokeWidth={1.75} />}
          title="One record per person"
          body="A member's number, own church and history stay put. An affiliation is an extra tie, not a copy."
        />
        <InfoCard
          icon={<Building2 className="h-3.5 w-3.5" strokeWidth={1.75} />}
          title="Same organization only"
          body="A branch cannot reach into another organization's people. The server refuses it, and this form never offers it."
        />
        <InfoCard
          icon={<ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />}
          title="Ending keeps the history"
          body="Ended ties stay on file with their dates, so where a person belonged is never rewritten."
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
