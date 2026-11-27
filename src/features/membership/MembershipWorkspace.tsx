import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Search, Table2, Users, LayoutGrid, Home, HardDrive, ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Empty, Notice, Pill } from "@/features/events/events-ui";
import { ministryDirectory } from "@/lib/ministry-directory";
import {
  archiveMemberFn,
  createMemberFn,
  currentChurchNameFn,
  listMembersFn,
  listMembersPageFn,
  memberAttendanceFn,
  mergeDaughterRollFn,
  daughterChurchesFn,
  nextMemberNoFn,
  renumberRollFn,
  updateMemberFn,
  type MemberPageResult,
} from "./membership.functions";
import { useActiveChurch } from "@/lib/active-church";
import type { SharedScope } from "@/features/organization/shared-scope";
import { churchTagFor } from "@/features/organization/shared-scope";
import { demoBadge, demoChurch, isDemoChurch } from "@/lib/demo-church";
import { demoArchiveMember, demoCreateMember, demoHouseholds, demoLastCheckins, demoMemberRecords, demoNextMemberNo, demoUpdateMember } from "./demo-membership";
import { isModuleActive } from "@/lib/auth-directory";
import { useAuth } from "@/lib/auth-query";
import {
  canArchiveMember,
  canEditMember,
  canEditNotesOnly,
  canViewPastoralNotes,
  filterMembers,
  fullName,
  memberMetrics,
  ministryOptions,
  normalizeMinistry,
  pageSummary,
  type LifecycleTab,
  type MemberDraft,
  type MemberRecord,
} from "./membership-directory";
import { householdForMemberFn, listHouseholdsFn } from "@/features/households/households.functions";
import { MemberForm } from "./MemberForm";
import { MemberWorkspace, MemberCard, MetricTile, Avatar, MemberNoBadge, MilestoneBadge, StatusBadge, ContactCell } from "./membership-ui";
import { isMaskedContact } from "@/features/privacy/privacy-directory";
import { MembershipPass } from "./MembershipPass";
import { MemberMilestones } from "@/features/certificates/MemberMilestones";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  householdRoleLabels,
  matchesHouseholdSelection,
  memberHouseholdLinks,
  type HouseholdRecord,
} from "@/features/households/households-directory";
import { HouseholdsPanel } from "@/features/households/HouseholdsPanel";
import { TransfersPanel } from "@/features/transfers/TransfersPanel";
import { MemberGivingPanel } from "@/features/finance/MemberGivingPanel";

type Pane =
  | { kind: "none" }
  | { kind: "add" }
  | { kind: "view"; member: MemberRecord }
  | { kind: "edit"; member: MemberRecord }
  | { kind: "pass"; member: MemberRecord }
  | { kind: "families" }
  | { kind: "transfers" }
  | { kind: "archive"; member: MemberRecord };

function toDraft(member: MemberRecord): MemberDraft {
  return {
    title: member.title,
    firstName: member.firstName,
    lastName: member.lastName,
    email: member.email,
    phone: member.phone,
    socialMedia: member.socialMedia,
    homeAddress: member.homeAddress,
    birthday: member.birthday,
    civilStatus: member.civilStatus,
    emergencyContact: member.emergencyContact,
    emergencyPhone: member.emergencyPhone,
    householdName: member.householdName,
    familyRole: member.familyRole,
    familyNotes: member.familyNotes,
    status: member.status,
    firstVisitDate: member.firstVisitDate,
    salvationDate: member.salvationDate,
    waterBaptismDate: member.waterBaptismDate,
    membershipClassDate: member.membershipClassDate,
    ministry: member.ministry,
    servingTitle: member.servingTitle,
    pastoralNotes: member.pastoralNotes,
  };
}

export function MembershipWorkspace({ role }: { role: string }) {
  const auth = useAuth();
  const { churchId } = useActiveChurch();
  // The household filter, the list being shown, the page and the search text all
  // live in the URL, so a shared link and the back button both bring the same
  // list back. "all" means no family filter.
  const search = useSearch({ from: "/members" });
  const navigate = useNavigate({ from: "/members" });
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [churchName, setChurchName] = useState("Your Church");
  const [previewNo, setPreviewNo] = useState("CCOS-2026-00001");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  // Loaded only when someone asks: a church that is nobody's mother should not
  // pay a read for the question on every visit.
  const [daughters, setDaughters] = useState<{ churchId: string; name: string; members: number }[]>([]);
  const [mergeTarget, setMergeTarget] = useState("");
  const [query, setQuery] = useState<string>(search.q ?? "");
  const [ministry, setMinistry] = useState<string>(search.ministry ?? "all");
  // The page the directory is showing. Held in the URL with the search text,
  // so a shared link opens the same page and the back button returns to it.
  const page = search.page ?? 1;
  const [totalPages, setTotalPages] = useState(1);
  const [totalMembers, setTotalMembers] = useState(0);
  // Only the paged rows come from the server now; the tiles are counted over
  // the whole roll server-side, so they never describe just one page.
  const [counts, setCounts] = useState<MemberPageResult["counts"]>({
    total: 0,
    active: 0,
    newConverts: 0,
    baptized: 0,
  });
  // Every ministry the church uses, sent with each page so the filter is whole.
  const [serverMinistries, setServerMinistries] = useState<string[]>([]);
  // How many numbers two members share. Non-zero only after two rolls were
  // joined, and the button beside the notice settles it.
  const [duplicateNumbers, setDuplicateNumbers] = useState(0);
  // Which churches this roll spans. A centralized organization reads its units as
  // one register, and the screen has to say so — otherwise two people holding the
  // same number look like a mistake instead of two members.
  const [sharedScope, setSharedScope] = useState<SharedScope | undefined>(undefined);
  // The church a row came from, printed only when the roll spans more than one.
  // A single-church list stays quiet: repeating one name down the column is noise.
  const churchTag = (rowChurchId: string | undefined) => churchTagFor(sharedScope ?? { churchIds: [], churchNames: [], shared: false, label: "", reason: "" }, rowChurchId);
  // The household filter lives in the URL, so a shared link and the back button
  // both bring the same list back. "all" means no family filter.
  const householdFilter = search.household ?? "all";
  // Which list is open. The sidebar under Church Membership sets this, so the
  // choice survives a reload and a shared link opens the same list.
  const tab: LifecycleTab = search.view ?? "all";
  const setHouseholdFilter = (value: string) => {
    void navigate({
      search: (previous) => ({
        ...previous,
        household: value === "all" ? undefined : value,
        page: undefined,
      }),
      replace: true,
    });
  };
  const [households, setHouseholds] = useState<HouseholdRecord[]>([]);
  // Each member's newest check-in, keyed by permanent number. Only the
  // Inactive Members list reads this.
  const [lastCheckins, setLastCheckins] = useState<Record<string, string>>({});
  const [density, setDensity] = useState<"table" | "cards">("table");
  const [pane, setPane] = useState<Pane>({ kind: "none" });
  const [linkedHousehold, setLinkedHousehold] = useState<HouseholdRecord | null>(null);
  const demo = isDemoChurch(churchId);
  // A church that has not switched Pastoral Care on cannot open that list, even
  // from an old link: the picked list falls back to the full roll.
  const pastoralModuleOn = auth.authenticated ? isModuleActive(auth.user.church, "pastoral-care") : true;
  const activeTab: LifecycleTab = tab === "under_care" && !pastoralModuleOn ? "all" : tab;

  // The family a member belongs to, loaded when their profile opens.
  useEffect(() => {
    if (pane.kind !== "view" || demo) {
      setLinkedHousehold(null);
      return;
    }
    let active = true;
    void householdForMemberFn({ data: { memberId: pane.member.id, churchId } })
      .then((family) => active && setLinkedHousehold(family))
      .catch(() => active && setLinkedHousehold(null));
    return () => {
      active = false;
    };
  }, [pane, churchId, demo]);

  const load = useCallback(
    async (
      actorRole: string,
      churchId?: string,
      filters: { page: number; query: string; ministry: string; view: LifecycleTab; household: string } = {
        page: 1,
        query: "",
        ministry: "all",
        view: "all",
        household: "all",
      },
    ) => {
      setLoading(true);
      // Before the acting church is known there is nobody to ask about: calling
      // the server now is what the demo visitor saw as "Sign in required."
      if (!churchId) {
        setLoading(false);
        return;
      }
      // The demo church never reaches the database: its roll is read from this
      // device, so opening it is safe for a visitor with no account.
      if (isDemoChurch(churchId)) {
        setMembers(demoMemberRecords());
        setHouseholds(demoHouseholds());
        setChurchName(demoChurch.name);
        setPreviewNo(demoNextMemberNo());
        setError(undefined);
        setTotalPages(1);
        setTotalMembers(demoMemberRecords().length);
        setLoading(false);
        return;
      }
      const [result, church, nextNo] = await Promise.all([
        listMembersPageFn({
          data: {
            churchId,
            page: filters.page,
            ...(filters.query ? { query: filters.query } : {}),
            ...(filters.ministry !== "all" ? { ministry: filters.ministry } : {}),
            ...(filters.view !== "all" ? { view: filters.view } : {}),
            ...(filters.household !== "all" ? { household: filters.household } : {}),
          },
        }),
        currentChurchNameFn({ data: { churchId } }),
        nextMemberNoFn({ data: { churchId } }),
      ]);
      if (result.ok) {
        setMembers(result.data.members);
        setCounts(result.data.counts);
        setServerMinistries(result.data.ministries);
        setDuplicateNumbers(result.data.duplicates);
        setSharedScope(result.data.scope);
        setTotalMembers(result.data.total);
        setTotalPages(Math.max(1, Math.ceil(result.data.total / result.data.pageSize)));
        setError(undefined);
        // The server clamps a page it cannot serve, so the URL is corrected to
        // the page actually shown rather than left claiming page 9 of 3.
        if (result.data.page !== filters.page) {
          void navigate({ search: (previous) => ({ ...previous, page: result.data.page }), replace: true });
        }
      } else {
        setMembers([]);
        setCounts({ total: 0, active: 0, newConverts: 0, baptized: 0 });
        setTotalMembers(0);
        setTotalPages(1);
        setSharedScope(undefined);
        setError(result.error);
      }
      if (church) setChurchName(church);
      if (nextNo) setPreviewNo(nextNo);
      setLoading(false);
    },
    [navigate],
  );

  useEffect(() => {
    void load(role, churchId, { page, query, ministry, view: activeTab, household: householdFilter });
    // The search text is debounced by the browser's own keystroke pacing: each
    // change here starts one request, and the newest answer wins in the state.
  }, [load, role, churchId, page, query, ministry, activeTab, householdFilter]);

  // Families of the acting church, used by the family filter and by the check-in
  // desk's guardian-to-children pairing.
  useEffect(() => {
    let active = true;
    if (!churchId) return;
    if (isDemoChurch(churchId)) {
      // Demo families are worked out from the members stored on this device.
      setHouseholds(demoHouseholds());
      return;
    }
    void listHouseholdsFn({ data: { churchId } })
      .then((families) => active && setHouseholds(families))
      .catch(() => active && setHouseholds([]));
    return () => {
      active = false;
    };
  }, [churchId]);
  const householdLinks = useMemo(() => memberHouseholdLinks(households), [households]);

  // Attendance history for the acting church, asked for only when it is needed.
  useEffect(() => {
    let active = true;
    if (!churchId || isDemoChurch(churchId)) {
      // The demo church answers from this device: a few people were in church
      // recently, the rest have not been seen for months.
      setLastCheckins(isDemoChurch(churchId) ? demoLastCheckins() : {});
      return;
    }
    void memberAttendanceFn({ data: { churchId } })
      .then((result) => active && setLastCheckins(result.ok ? result.data : {}))
      .catch(() => active && setLastCheckins({}));
    return () => {
      active = false;
    };
  }, [churchId]);
  // The demo church keeps its whole roll on this device, so it is still filtered
  // and searched here. A real church's filtering happens in the database, which
  // is what makes a search reach members who are not on the open page.
  const rows = useMemo(
    () =>
      demo
        ? filterMembers(members, {
            query,
            tab: activeTab,
            ministry: ministry === "all" ? null : ministry,
            lastCheckinByMember: lastCheckins,
          }).filter((member) => matchesHouseholdSelection(member.id, householdLinks, householdFilter))
        : members,
    [demo, members, query, activeTab, ministry, lastCheckins, householdLinks, householdFilter],
  );
  // The tiles describe the whole roll, not the page on screen: for a real church
  // the server counts them, and the demo church counts its own device roll.
  const metrics = useMemo(
    () =>
      demo
        ? memberMetrics(members)
        : {
            total: counts.total,
            active: counts.active,
            activePercent: counts.total > 0 ? Math.round((counts.active / counts.total) * 100) : 0,
            newConverts: counts.newConverts,
            baptized: counts.baptized,
            baptizedPercent: counts.total > 0 ? Math.round((counts.baptized / counts.total) * 100) : 0,
          },
    [demo, members, counts],
  );
  const ministries = useMemo(
    () =>
      (demo ? ministryOptions(members) : serverMinistries).concat(
        ministryDirectory
          .map((entry) => entry.name)
          .filter((name) => !(demo ? ministryOptions(members) : serverMinistries).includes(name)),
      ),
    [demo, members, serverMinistries],
  );

  const canEdit = auth.authenticated
    ? Boolean(auth.user.permissions["membership"]?.["write"])
    // The demo church is the one place a visitor with no account may edit, and
    // only because the edits stay on this device. A real church is read-only
    // for them, whatever role label the page shows.
    : isDemoChurch(churchId);
  const canArchive = auth.authenticated ? Boolean(auth.user.permissions["membership"]?.["delete"]) : isDemoChurch(churchId);
  const canNotes = auth.authenticated
    ? Boolean(auth.user.permissions["membership.pastoral-notes"]?.["read"]) && isModuleActive(auth.user.church, "pastoral-care")
    : canViewPastoralNotes(role);

  const refreshAfterSave = async (message: string) => {
    setPane({ kind: "none" });
    setNotice(message);
    await load(role, churchId, { page, query, ministry, view: activeTab, household: householdFilter });
  };

  const renumber = async () => {
    setBusy(true);
    setError(undefined);
    const result = await renumberRollFn({ data: { churchId } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const moved = result.data.moved;
    setNotice(
      result.warning ??
        `Renumbered ${moved.length} member${moved.length === 1 ? "" : "s"}. Every number on the roll is now its own.`,
    );
    await load(role, churchId, { page, query, ministry, view: activeTab, household: householdFilter });
  };

  // A mother church owns everything below it, so joining two churches means
  // moving the daughter's people onto this roll. The list is loaded on demand:
  // most churches are nobody's mother, and paying a read for that on every visit
  // would be a read spent on nothing.
  const lookForDaughters = async () => {
    setBusy(true);
    setError(undefined);
    const rows = await daughterChurchesFn({ data: { churchId } });
    setBusy(false);
    setDaughters(rows);
    setMergeTarget(rows[0]?.churchId ?? "");
    if (!rows.length) setNotice("No church records this one as its mother church.");
  };

  const mergeDaughter = async () => {
    if (!mergeTarget) return;
    setBusy(true);
    setError(undefined);
    const result = await mergeDaughterRollFn({ data: { churchId, daughterChurchId: mergeTarget } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(result.warning ?? `Moved ${result.data.moved} members onto this roll.`);
    setDaughters([]);
    setMergeTarget("");
    await load(role, churchId, { page, query, ministry, view: activeTab, household: householdFilter });
  };

  const submitCreate = async (draft: MemberDraft) => {
    setBusy(true);
    setError(undefined);
    const result = isDemoChurch(churchId)
      ? demoCreateMember(draft)
      : await createMemberFn({ data: { ...draft, role, churchId } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await refreshAfterSave(`${fullName(result.data)} added as ${result.data.permanentMemberNo}.`);
    if (result.warning) setNotice(result.warning);
  };

  const submitEdit = async (member: MemberRecord, draft: MemberDraft) => {
    setBusy(true);
    setError(undefined);
    const changes = { ...draft };
    if (auth.authenticated && !auth.user.permissions["membership.pastoral-notes"]?.["write"]) delete changes.pastoralNotes;
    const result = isDemoChurch(churchId)
      ? demoUpdateMember(member.id, changes)
      : await updateMemberFn({ data: { id: member.id, role, changes, churchId } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await refreshAfterSave(`${fullName(result.data)} updated.`);
    if (result.warning) setNotice(result.warning);
  };

  const archive = async (member: MemberRecord) => {
    setBusy(true);
    const result = isDemoChurch(churchId)
      ? demoArchiveMember(member.id)
      : await archiveMemberFn({ data: { id: member.id, role, churchId } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await refreshAfterSave(`${fullName(member)} archived. Their number stays retired.`);
    if (result.warning) setNotice(result.warning);
  };

  const copyNumber = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`${value} copied to the clipboard.`);
    } catch {
      setNotice(`Copy failed — the number is ${value}.`);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <MetricTile label="Total souls in care" value={metrics.total} hint="Members and visitors on the roll" />
        <MetricTile
          label="Active worshippers"
          value={metrics.active}
          hint={`${metrics.activePercent}% of the directory`}
          tone="positive"
        />
        <MetricTile
          label="New converts & first-timers"
          value={metrics.newConverts}
          hint="Needs follow-up from the care team"
          tone={metrics.newConverts > 0 ? "attention" : "default"}
        />
        <MetricTile
          label="Water baptized"
          value={`${metrics.baptizedPercent}%`}
          hint={`${metrics.baptized} of ${metrics.total} members`}
        />
      </div>

      {notice && (
        <Notice tone="blue" onDismiss={() => setNotice(undefined)}>
          {notice}
        </Notice>
      )}
      {sharedScope?.shared && (
        <Notice tone="blue">
          <strong>{sharedScope.label}.</strong> {" "}
          This roll reads {sharedScope.churchNames.join(", ")} together, because their organization
          shares its member register. Every new member is still filed in this church’s own record.
        </Notice>
      )}
      {duplicateNumbers > 0 && (
        <Notice tone="amber">
          {duplicateNumbers === 1
            ? "Two members on this roll print the same member number."
            : `${duplicateNumbers} member numbers are shared by more than one member.`}{" "}
          This happens when two churches are joined into one. Renumbering gives the later
          holders a number nobody else has — no member is removed and no number is reused.
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="ml-2 h-7 text-[11px]"
            disabled={busy || !canEdit}
            onClick={() => void renumber()}
          >
            {busy ? "Renumbering…" : "Renumber the roll"}
          </Button>
        </Notice>
      )}
      {canEdit && (
        <section className="rounded-lg border border-border bg-card p-3">
          <p className="text-[11px] font-medium">Daughter churches</p>
          <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
            This church owns everything below it. Moving a daughter&rsquo;s roll here files her
            people on this roll: she keeps every number she already prints, and a member whose
            number is already used here takes the next free one. Passes keep working.
          </p>
          {daughters.length === 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2 h-7 text-[11px]"
              disabled={busy}
              onClick={() => void lookForDaughters()}
            >
              {busy ? "Checking…" : "Check for daughter churches"}
            </Button>
          ) : (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select
                value={mergeTarget}
                onChange={(event) => setMergeTarget(event.target.value)}
                className="h-7 rounded-md border border-border bg-background px-2 text-[11px]"
              >
                {daughters.map((daughter) => (
                  <option key={daughter.churchId} value={daughter.churchId}>
                    {daughter.name}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                className="h-7 text-[11px]"
                disabled={busy || !mergeTarget}
                onClick={() => void mergeDaughter()}
              >
                {busy ? "Moving…" : "Move her roll here"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-[11px]"
                disabled={busy}
                onClick={() => {
                  setDaughters([]);
                  setMergeTarget("");
                }}
              >
                Cancel
              </Button>
            </div>
          )}
        </section>
      )}
      {error && (
        <Notice onDismiss={() => setError(undefined)}>
          {error}
          {!canEdit && " Only roles with membership write access can change records."}
        </Notice>
      )}

      <section className="overflow-hidden rounded-lg border border-border bg-card">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-2.5">
          <div className="relative min-w-[180px] flex-1">
            <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => {
                const value = event.target.value;
                setQuery(value);
                void navigate({
                  search: (previous) => ({ ...previous, q: value.trim() ? value : undefined, page: undefined }),
                  replace: true,
                });
              }}
              placeholder="Search name, member no, phone or ministry…"
              className="h-8 w-full rounded-md border border-input bg-background pl-7 pr-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          <select
            value={householdFilter}
            onChange={(event) => setHouseholdFilter(event.target.value)}
            aria-label="Filter by family"
            className="h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="all">All families</option>
            <option value="none">Not in a family yet</option>
            {households.map((family) => (
              <option key={family.id} value={family.id}>
                {family.familyName} family
              </option>
            ))}
          </select>

          <select
            value={ministry}
            onChange={(event) => {
              const value = event.target.value;
              setMinistry(value);
              void navigate({
                search: (previous) => ({
                  ...previous,
                  ministry: value === "all" ? undefined : value,
                  page: undefined,
                }),
                replace: true,
              });
            }}
            aria-label="Filter by ministry"
            className="h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="all">All ministries</option>
            {ministries.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setDensity((value) => (value === "table" ? "cards" : "table"))}
            aria-label={density === "table" ? "Switch to card view" : "Switch to table view"}
            className="h-8 text-[11px]"
          >
            {density === "table" ? <LayoutGrid className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
            {density === "table" ? "Cards" : "Table"}
          </Button>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setPane({ kind: "families" })}
            className="h-8 text-[11px]"
          >
            <Home className="h-3.5 w-3.5" /> Families
          </Button>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setPane({ kind: "transfers" })}
            className="h-8 text-[11px]"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" /> Transfers
          </Button>

          <Button
            size="sm"
            onClick={() => {
              setError(undefined);
              setPane({ kind: "add" });
            }}
            disabled={!canEdit}
            className="h-8 text-[11px]"
          >
            <Plus className="h-3.5 w-3.5" /> Add Member
          </Button>
        </div>

        {loading ? (
          <p className="p-8 text-center text-xs text-muted-foreground">Loading the directory…</p>
        ) : members.length === 0 ? (
          <Empty
            icon={Users}
            title="No members yet"
            text="Add the first person to the church roll. Every member gets a permanent number and a QR pass."
            action={
              canEdit ? (
                <Button size="sm" onClick={() => setPane({ kind: "add" })} className="text-xs">
                  <Plus className="h-3.5 w-3.5" /> Add Member
                </Button>
              ) : undefined
            }
          />
        ) : rows.length === 0 ? (
          <p className="p-8 text-center text-xs text-muted-foreground">
            No members match this search or filter.
          </p>
        ) : density === "cards" ? (
          <div className="grid gap-2 p-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((member) => (
              <MemberCard
                key={member.id}
                member={member}
                onOpen={() => setPane({ kind: "view", member })}
                onPass={() => setPane({ kind: "pass", member })}
              />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-muted/40 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2.5 py-2 font-medium">Member No</th>
                  <th className="px-2.5 py-2 font-medium">Name & Title</th>
                  <th className="hidden px-2.5 py-2 font-medium lg:table-cell">Contact</th>
                  <th className="hidden px-2.5 py-2 font-medium sm:table-cell">Journey</th>
                  <th className="px-2.5 py-2 font-medium">Ministry & Role</th>
                  <th className="px-2.5 py-2 font-medium">Status</th>
                  <th className="px-2.5 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((member) => {
                  const ministryName = normalizeMinistry(member.ministry);
                  return (
                    <tr
                      key={member.id}
                      className="group border-t border-border hover:bg-muted/30"
                    >
                      <td className="whitespace-nowrap px-2.5 py-2">
                        <MemberNoBadge value={member.permanentMemberNo} onCopy={() => void copyNumber(member.permanentMemberNo)} />
                        {churchTag(member.churchId) && (
                          <span className="mt-1 block text-[10px] text-muted-foreground">
                            {churchTag(member.churchId)}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2">
                        <button
                          type="button"
                          onClick={() => setPane({ kind: "view", member })}
                          className="flex min-w-0 items-center gap-2 text-left"
                        >
                          <Avatar member={member} />
                          <span className="min-w-0">
                            <span className="block truncate text-[12px] font-medium">{fullName(member)}</span>
                            {member.servingTitle && (
                              <span className="block truncate text-[10px] text-muted-foreground">
                                {member.servingTitle}
                              </span>
                            )}
                          </span>
                        </button>
                      </td>
                      <td className="hidden max-w-[210px] px-2.5 py-2 lg:table-cell">
                        <ContactCell phone={member.phone} email={member.email} />
                      </td>
                      <td className="hidden whitespace-nowrap px-2.5 py-2 sm:table-cell">
                        <MilestoneBadge member={member} />
                      </td>
                      <td className="px-2.5 py-2 text-[11px]">
                        {ministryName ? (
                          <span className="inline-flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                            <span className="truncate">
                              {ministryName}
                              {member.servingTitle ? ` • ${member.servingTitle}` : ""}
                            </span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2">
                        <StatusBadge status={member.status} />
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2">
                        <div className="flex justify-end gap-1 opacity-60 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={() => setPane({ kind: "view", member })}
                            className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => setPane({ kind: "pass", member })}
                            className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
                          >
                            QR
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => setPane({ kind: "edit", member })}
                              className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:bg-accent"
                            >
                              Edit
                            </button>
                          )}
                          {canArchive && (
                            <button
                              type="button"
                              onClick={() => setPane({ kind: "archive", member })}
                              className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            >
                              Archive
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {/* The pager. A church of a thousand members reads one page at a time,
            and the search box above still reaches everyone on the roll. */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
          <span>{demo ? `${rows.length} of ${members.length} members on this device` : pageSummary(page, totalMembers)}</span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-[10px]"
              disabled={loading || page <= 1}
              onClick={() =>
                void navigate({ search: (previous) => ({ ...previous, page: page - 1 > 1 ? page - 1 : undefined }), replace: true })
              }
            >
              Previous
            </Button>
            <span className="px-1">Page {page} of {demo ? 1 : totalPages}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-[10px]"
              disabled={loading || page >= (demo ? 1 : totalPages)}
              onClick={() => void navigate({ search: (previous) => ({ ...previous, page: page + 1 }), replace: true })}
            >
              Next
            </Button>
          </div>
          <Pill tone="blue">{churchName}</Pill>
          {demo && <Pill tone="green">{demoBadge}</Pill>}
        </div>
      </section>

      {/* Add / edit */}
      <Dialog open={pane.kind === "add" || pane.kind === "edit"} onOpenChange={(open) => !open && !busy && setPane({ kind: "none" })}>
        <DialogContent className="flex max-h-[92dvh] w-[calc(100%-2rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-lg bg-card p-0">
          {pane.kind === "add" && (
            <MemberForm
              key="add"
              previewNo={previewNo}
              roleSlug={role}
              busy={busy}
              error={error}
              onCancel={() => !busy && setPane({ kind: "none" })}
              onSubmit={(draft) => void submitCreate(draft)}
            />
          )}
          {pane.kind === "edit" && (
            <MemberForm
              key={pane.member.id}
              initial={{ record: toDraft(pane.member), memberNo: pane.member.permanentMemberNo }}
              previewNo={pane.member.permanentMemberNo}
              roleSlug={role}
              busy={busy}
              error={error}
              onCancel={() => !busy && setPane({ kind: "none" })}
              onSubmit={(draft) => void submitEdit(pane.member, draft)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Family units */}
      <Dialog open={pane.kind === "families"} onOpenChange={(open) => !open && setPane({ kind: "none" })}>
        <DialogContent className="w-[calc(100%-1rem)] max-w-3xl overflow-hidden rounded-t-xl p-0 sm:rounded-lg">
          {pane.kind === "families" && <HouseholdsPanel canWrite={canEdit} canDelete={canArchive} />}
        </DialogContent>
      </Dialog>

      <Dialog open={pane.kind === "transfers"} onOpenChange={(open) => !open && setPane({ kind: "none" })}>
        <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-t-xl p-0 sm:rounded-lg">
          {pane.kind === "transfers" && (
            <div className="p-3">
              <h3 className="mb-2 text-sm font-semibold">Member transfers</h3>
              <TransfersPanel canWrite={canEdit} canSettle={canArchive} />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* View workspace — a two-column card on desktop, a bottom sheet on mobile */}
      <Dialog open={pane.kind === "view"} onOpenChange={(open) => !open && setPane({ kind: "none" })}>
        <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-5xl overflow-y-auto rounded-t-xl p-0 sm:rounded-lg">
          {pane.kind === "view" && (
            <>
              <div className="border-b border-border px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Avatar member={pane.member} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{fullName(pane.member)}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {normalizeMinistry(pane.member.ministry) ?? "No ministry"}
                      {pane.member.servingTitle ? ` • ${pane.member.servingTitle}` : ""}
                    </p>
                  </div>
                  <StatusBadge status={pane.member.status} />
                  <MemberNoBadge value={pane.member.permanentMemberNo} onCopy={() => void copyNumber(pane.member.permanentMemberNo)} />
                </div>
              </div>
              <MemberWorkspace
                member={pane.member}
                churchName={churchName}
                canViewNotes={canNotes}
                household={linkedHousehold}
                onEdit={() => setPane({ kind: "edit", member: pane.member })}
                onArchive={() => setPane({ kind: "archive", member: pane.member })}
                milestonePanel={
                  demo ? null : (
                    <MemberMilestones
                      memberId={pane.member.id}
                      churchId={churchId}
                      canWrite={canEdit}
                      canDelete={canArchive}
                    />
                  )
                }
              />
              {/* Their year of giving, opened from the record the spec names. */}
              {!demo && (
                <div className="border-t border-border px-4 py-3">
                  <MemberGivingPanel
                    memberId={pane.member.id}
                    memberName={fullName(pane.member)}
                    churchId={churchId}
                  />
                </div>
              )}
              <div className="sticky bottom-0 flex gap-1 border-t border-border bg-card px-2 py-1 md:hidden">
                {/* Dialling a masked number would reach a stranger, so the call
                    and SMS buttons only appear when the server sent the real one. */}
                {!isMaskedContact(pane.member.phone) && (
                  <>
                    <a href={`tel:${(pane.member.phone ?? "").replace(/\s/g, "")}`} className="flex flex-1 flex-col items-center rounded-md py-1 text-[10px] font-medium text-primary">
                      Call
                    </a>
                    <a href={`sms:${(pane.member.phone ?? "").replace(/\s/g, "")}`} className="flex flex-1 flex-col items-center rounded-md py-1 text-[10px] font-medium text-primary">
                      SMS
                    </a>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setPane({ kind: "pass", member: pane.member })}
                  className="flex flex-1 items-center justify-center rounded-md py-1 text-[10px] font-medium text-primary"
                >
                  Show QR
                </button>
                <button
                  type="button"
                  onClick={() => setPane({ kind: "edit", member: pane.member })}
                  disabled={!canEdit}
                  className="flex flex-1 items-center justify-center rounded-md py-1 text-[10px] font-medium text-primary disabled:text-muted-foreground"
                >
                  Edit
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* QR pass */}
      <Dialog open={pane.kind === "pass"} onOpenChange={(open) => !open && setPane({ kind: "none" })}>
        <DialogContent className="max-w-sm">
          {pane.kind === "pass" && (
            <MembershipPass member={pane.member} churchName={churchName} onNotice={setNotice} />
          )}
        </DialogContent>
      </Dialog>

      {/* Archive confirmation */}
      <AlertDialog open={pane.kind === "archive"} onOpenChange={(open) => !open && !busy && setPane({ kind: "none" })}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive this member?</AlertDialogTitle>
            <AlertDialogDescription>
              {pane.kind === "archive" &&
                `${fullName(pane.member)} (${pane.member.permanentMemberNo}) leaves the directory. The permanent number stays retired and is never given to anyone else. The archive is written to the audit log.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (pane.kind === "archive") void archive(pane.member);
              }}
            >
              {busy ? "Archiving…" : "Archive"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
