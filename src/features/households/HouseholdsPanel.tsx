import { useCallback, useEffect, useMemo, useState } from "react";
import { Home, Link2Off, Plus, Search, Trash2, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Choice, Empty, Notice } from "@/features/events/events-ui";
import { listMembersFn } from "@/features/membership/membership.functions";
import { fullName, type MemberRecord } from "@/features/membership/membership-directory";
import { useActiveChurch } from "@/lib/active-church";
import { isDemoChurch } from "@/lib/demo-church";
import { demoHouseholds, demoMemberRecords } from "@/features/membership/demo-membership";
import {
  assignMemberToHouseholdFn,
  createHouseholdFn,
  deleteHouseholdFn,
  listHouseholdsFn,
  syncHouseholdsFn,
  updateHouseholdFn,
} from "./households.functions";
import {
  emptyHouseholdDraft,
  householdRoleLabels,
  householdRoles,
  householdSummary,
  matchesHouseholdQuery,
  normalizeHouseholdRole,
  sortHouseholdMembers,
  validateHouseholdDraft,
  type HouseholdDraft,
  type HouseholdRecord,
} from "./households-directory";

// The Families panel: every household unit of the acting church, with the
// members linked to it. Creating a family is a name plus an optional head; the
// head is picked from this church's own roll by permanent number.

type Pane = { kind: "list" } | { kind: "create" } | { kind: "edit"; household: HouseholdRecord };

export function HouseholdsPanel({ canWrite, canDelete }: { canWrite: boolean; canDelete: boolean }) {
  const { churchId } = useActiveChurch();
  const [households, setHouseholds] = useState<HouseholdRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [pane, setPane] = useState<Pane>({ kind: "list" });
  const [draft, setDraft] = useState<HouseholdDraft>(emptyHouseholdDraft);
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [linkTarget, setLinkTarget] = useState<HouseholdRecord | null>(null);
  const [linkMemberId, setLinkMemberId] = useState("");
  const [linkRole, setLinkRole] = useState<string>("child");

  const load = useCallback(async () => {
    setLoading(true);
    // Nothing is asked of the server until the acting church is known: asking
    // early is what made a demo visitor see "Sign in required."
    if (!churchId) return;
    // The demo church keeps its families on this device, built from what its
    // members typed — the same rule the database uses, with no write.
    if (isDemoChurch(churchId)) {
      setHouseholds(demoHouseholds());
      setMembers(demoMemberRecords());
      setError(undefined);
      setLoading(false);
      return;
    }
    try {
      const [families, roll] = await Promise.all([
        listHouseholdsFn({ data: { churchId } }),
        listMembersFn({ data: { churchId } }).catch(() => ({ ok: false as const, error: "" })),
      ]);
      setHouseholds(families);
      setMembers(roll.ok ? roll.data : []);
      setError(undefined);
    } catch (loadError) {
      setHouseholds([]);
      setError(loadError instanceof Error ? loadError.message : "Could not load the families.");
    } finally {
      setLoading(false);
    }
  }, [churchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(
    () => households.filter((household) => matchesHouseholdQuery(household, query)),
    [households, query],
  );

  const startCreate = () => {
    setDraft(emptyHouseholdDraft);
    setError(undefined);
    setPane({ kind: "create" });
  };

  const startEdit = (household: HouseholdRecord) => {
    setDraft({
      familyName: household.familyName,
      address: household.address,
      notes: household.notes,
      headMemberId: household.headMemberId,
    });
    setError(undefined);
    setPane({ kind: "edit", household });
  };

  const submit = async () => {
    const message = validateHouseholdDraft(draft);
    if (message.familyName) {
      setError(message.familyName);
      return;
    }
    setBusy(true);
    setError(undefined);
    const result =
      pane.kind === "edit"
        ? await updateHouseholdFn({ data: { id: pane.household.id, changes: draft, churchId } })
        : await createHouseholdFn({ data: { draft, churchId } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(
      pane.kind === "edit" ? `${result.data.familyName} family updated.` : `${result.data.familyName} family created.`,
    );
    setPane({ kind: "list" });
    await load();
  };

  const remove = async (household: HouseholdRecord) => {
    setBusy(true);
    const result = await deleteHouseholdFn({ data: { id: household.id, churchId } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(`${household.familyName} family removed. Every member record was kept.`);
    await load();
  };

  const openLink = (household: HouseholdRecord) => {
    const firstFree = members.find((member) => !household.members.some((entry) => entry.memberId === member.id));
    setLinkMemberId(firstFree?.id ?? "");
    setLinkRole(household.members.some((entry) => entry.householdRole === "head") ? "child" : "head");
    setLinkTarget(household);
  };

  const submitLink = async () => {
    if (!linkTarget || !linkMemberId) return;
    setBusy(true);
    const result = await assignMemberToHouseholdFn({
      data: { memberId: linkMemberId, householdId: linkTarget.id, role: linkRole, churchId },
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const family = result.data;
    setNotice(family ? `${linkTarget.familyName} family now has ${family.members.length} member(s).` : "Member unlinked.");
    setLinkTarget(null);
    await load();
  };

  const unlink = async (memberId: string) => {
    setBusy(true);
    const result = await assignMemberToHouseholdFn({
      data: { memberId, householdId: null, role: null, churchId },
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice("Member unlinked from the family. Their record was kept.");
    await load();
  };

  // The sweep: every member whose profile names a family is filed into it,
  // creating the family if it does not exist yet. Running it twice changes
  // nothing the second time, so it is safe to press again.
  const groupAutomatically = async () => {
    // The demo church has no database to sweep: its families are already worked
    // out from the members on this device, so a reload is the whole job.
    if (isDemoChurch(churchId)) {
      await load();
      setNotice("Demo families are worked out from the members on this device.");
      return;
    }
    setBusy(true);
    setError(undefined);
    const result = await syncHouseholdsFn({ data: { churchId } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const { created, linked } = result.data;
    setNotice(
      created === 0 && linked === 0
        ? "Everyone who named a family is already grouped — nothing new to file."
        : `Grouped automatically: ${created} new ${created === 1 ? "family" : "families"}, ${linked} ${linked === 1 ? "member" : "members"} filed.`,
    );
    await load();
  };

  if (pane.kind !== "list") {
    return (
      <div className="flex max-h-[80dvh] flex-col gap-3 overflow-y-auto p-4">
        <div>
          <h3 className="text-sm font-semibold">
            {pane.kind === "edit" ? `Edit ${pane.household.familyName} family` : "New family unit"}
          </h3>
        </div>
        {error && <Notice onDismiss={() => setError(undefined)}>{error}</Notice>}
        <label className="block space-y-1">
          <span className="text-[11px] font-medium">Family name</span>
          <Input
            value={draft.familyName}
            placeholder="Dela Cruz"
            onChange={(event) => setDraft((prev) => ({ ...prev, familyName: event.target.value }))}
            className="h-8 text-xs"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-medium">Home address</span>
          <Input
            value={draft.address ?? ""}
            placeholder="123 Mabini St., Quezon City"
            onChange={(event) => setDraft((prev) => ({ ...prev, address: event.target.value }))}
            className="h-8 text-xs"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-medium">Notes</span>
          <Textarea
            value={draft.notes ?? ""}
            onChange={(event) => setDraft((prev) => ({ ...prev, notes: event.target.value }))}
            placeholder="Anything the care team should remember about this family…"
            className="min-h-20 text-xs"
          />
        </label>
        <p className="text-[11px] text-muted-foreground">
          Link members to this family from each member&apos;s Family tab. A family is only a grouping — removing it never
          removes a person.
        </p>
        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button size="sm" variant="ghost" onClick={() => setPane({ kind: "list" })} disabled={busy} className="text-xs">
            Cancel
          </Button>
          <Button size="sm" onClick={() => void submit()} disabled={busy} className="text-xs">
            {busy ? "Saving…" : pane.kind === "edit" ? "Save changes" : "Create family"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex max-h-[80dvh] flex-col gap-3 overflow-hidden p-4">
      <div>
        <h3 className="text-sm font-semibold">Family units</h3>
      </div>

      {notice && (
        <Notice tone="blue" onDismiss={() => setNotice(undefined)}>
          {notice}
        </Notice>
      )}
      {error && <Notice onDismiss={() => setError(undefined)}>{error}</Notice>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search family name, address or member…"
            className="h-8 w-full rounded-md border border-input bg-background pl-7 pr-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>
        <Button size="sm" onClick={startCreate} disabled={!canWrite} className="h-8 text-[11px]">
          <Plus className="h-3.5 w-3.5" /> New family
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void groupAutomatically()}
          disabled={!canWrite || busy}
          title="File every member who typed a family name into that family"
          className="h-8 text-[11px]"
        >
          <Users className="h-3.5 w-3.5" /> Group automatically
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <p className="p-6 text-center text-xs text-muted-foreground">Loading the families…</p>
        ) : rows.length === 0 ? (
          <Empty
            icon={Home}
            title={households.length === 0 ? "No families yet" : "No family matches this search"}
            text={
              households.length === 0
                ? "Families are created from what each member typed on their profile. Press “Group automatically” to file them now."
                : "Try another family name, address or member."
            }
            action={
              canWrite && households.length === 0 ? (
                <Button size="sm" onClick={startCreate} className="text-xs">
                  <Plus className="h-3.5 w-3.5" /> New family
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-2">
            {rows.map((household) => (
              <div key={household.id} className="rounded-md border border-border bg-card p-2.5">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-semibold">{householdSummary(household)}</p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {household.headMemberName ? `Head: ${household.headMemberName}` : "Head of family not set"}
                      {household.address ? ` · ${household.address}` : ""}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => openLink(household)}
                        className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
                      >
                        <UserPlus className="h-3 w-3" />
                      </button>
                    )}
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => startEdit(household)}
                        className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
                      >
                        Edit
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void remove(household)}
                        disabled={busy}
                        className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {household.members.length > 0 ? (
                  <ul className="mt-2 space-y-1 border-t border-border pt-2">
                    {sortHouseholdMembers(household.members).map((member) => (
                      <li key={member.memberId} className="flex items-center gap-2 text-[11px]">
                        <Users className="h-3 w-3 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">{member.fullName}</span>
                        <span className="shrink-0 rounded border border-border bg-muted/40 px-1 py-0.5 text-[10px] text-muted-foreground">
                          {householdRoleLabels[normalizeHouseholdRole(member.householdRole)]}
                        </span>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => void unlink(member.memberId)}
                            disabled={busy}
                            title="Unlink member"
                            className="shrink-0 rounded border border-border px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Link2Off className="h-3 w-3" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 flex items-center gap-1 border-t border-border pt-2 text-[10px] text-muted-foreground">
                    <Link2Off className="h-3 w-3" /> No members linked yet — link them from each member&apos;s Family tab.
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="text-[10px] text-muted-foreground">
        {rows.length} of {households.length} families · Children and relatives are the ones Kids Church pairs with a
        guardian&apos;s pass.
      </p>

      {/* Link a member of this church into a family */}
      <Dialog open={Boolean(linkTarget)} onOpenChange={(open) => !open && setLinkTarget(null)}>
        <DialogContent className="w-[calc(100%-1rem)] max-w-md rounded-t-xl p-4 sm:rounded-lg">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">
              {linkTarget ? `Link a member to ${linkTarget.familyName} family` : "Link a member"}
            </h3>
            {members.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                This church has no members saved yet. Add members in the Membership workspace first.
              </p>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium">Member</span>
                  <select
                    value={linkMemberId}
                    onChange={(event) => setLinkMemberId(event.target.value)}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {members.map((member) => (
                      <option key={member.id} value={member.id}>
                        {fullName(member)} — {member.permanentMemberNo}
                      </option>
                    ))}
                  </select>
                </label>
                <Choice
                  id="household-link-role"
                  value={linkRole}
                  onChange={setLinkRole}
                  options={householdRoleChoices}
                />
                <div className="flex justify-end gap-2 border-t border-border pt-3">
                  <Button size="sm" variant="ghost" onClick={() => setLinkTarget(null)} disabled={busy} className="text-xs">
                    Cancel
                  </Button>
                  <Button size="sm" onClick={() => void submitLink()} disabled={busy || !linkMemberId} className="text-xs">
                    {busy ? "Linking…" : "Link member"}
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Roles offered when linking a member to a family. */
export const householdRoleChoices = householdRoles.map((role) => ({
  value: role as string,
  label: householdRoleLabels[role],
}));
