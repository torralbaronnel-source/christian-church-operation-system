import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  ArrowRight,
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronRight,
  Crown,
  ExternalLink,
  GitBranch,
  History,
  KeyRound,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  EmptyState,
  Field,
  MetaPill,
  Mono,
  Panel,
  PageHeader,
  RowAction,
  Stat,
} from "@/components/dev/dev-ui";
import { platformStaffQuery } from "@/lib/platform-staff-query";
import { normalizeSlug } from "@/lib/church-directory";
import {
  addLevelLabels,
  breadcrumbFor,
  churchRelationshipTypes,
  duplicateVerdict,
  governanceDescriptions,
  governanceLabels,
  governanceModels,
  governanceSummary,
  groupPlacementsByRegion,
  isArchivedStatus,
  isGovernanceModel,
  matchesOrganization,
  normalizeOrgSlug,
  orgLevelLabels,
  orgLevels,
  orgSlugVerdict,
  parseChurchImport,
  placeStatusLabels,
  policyKeyLabels,
  policyKeyDescriptions,
  policyKeys,
  policyStateLabels,
  policyStates,
  relationshipTypeLabels,
  seatPlaceLabel,
  type ChurchRelationshipType,
  type DirectoryLevel,
  type GovernanceModel,
  type ImportRow,
  type OrgLevel,
  type PlaceStatus,
  type PolicyState,
} from "./organization-directory";
import type {
  ChurchRelationshipView,
  OrganizationalSeatView,
  PlaceHistoryEntry,
  StaffReach,
} from "./organization.server";
import {
  delegationLevelLabels,
  grantableLevels,
  type DelegationLevel,
} from "./delegation-directory";
import {
  bulkLinkPlan,
  connectionLines,
  linkableChurchesOf,
  organizationFacts,
  ownedChurchesOf,
} from "./organization-connections";
import {
  createDistrictFn,
  createOrganizationFn,
  createRegionFn,
  createRelationshipFn,
  delegateSeatFn,
  endRelationshipFn,
  importChurchesFn,
  loadHierarchyFn,
  loadOrganizationsFn,
  loadPoliciesFn,
  loadPlaceHistoryFn,
  loadReachFn,
  loadRelationshipsFn,
  loadSeatsFn,
  organizeChurchFn,
  organizeChurchesBulkFn,
  placeChurchFn,
  registerChurchInDistrictFn,
  revokeSeatFn,
  savePolicyFn,
  saveSeatFn,
  setHeadquartersFn,
  setPlaceStatusFn,
  updateOrganizationFn,
  type HierarchyPayload,
  type OrganizationView,
  type PoliciesPayload,
} from "./organization.functions";
import {
  connectionFacts,
  independentChurches,
  organizationTabs,
  platformOnlyLogins,
  plural,
  portalOpenings,
  sharedLogins,
  structureGaps,
  tabFacts,
  tabMeta,
  type OrganizationTab,
} from "./organization-tabs";
import {
  duplicateLoginsFn,
  type LoginRow,
} from "@/features/access-provisioning/login-identity.functions";

// Console → Organization, drawn as a directory rather than a set of forms.
//
// One workspace does three jobs, and the separation matters:
//
//   - Grouping (Region → District → Church) decides where a church is found in
//     the console. Selecting a place opens its own workspace, and creating the
//     next rung happens *inside* it, so the parent is inherited rather than
//     chosen again from a dropdown.
//   - Relationships record which church planted which. They live apart from the
//     grouping on purpose: a daughter church may sit in another district or
//     region entirely.
//   - Seats narrow a staff member's reach to one place.
//
// None of it opens a church's records. A region leader administers the churches
// below them; reading a member's giving or a pastoral note still needs that
// church's own role, which the rules file enforces (`hierarchyRecordAccess`).

type AddMode = "region" | "district" | "register" | "import" | "move" | null;

type Selection =
  | { level: "region"; id: string }
  | { level: "district"; id: string }
  | { level: "church"; id: string }
  | null;

const tabIcons = { layers: Layers, shield: ShieldCheck, key: KeyRound } as const;

export function OrganizationSection({ canWrite }: { canWrite: boolean }) {
  const [hierarchy, setHierarchy] = useState<HierarchyPayload | null>(null);
  const [relationships, setRelationships] = useState<ChurchRelationshipView[]>([]);
  const [seats, setSeats] = useState<OrganizationalSeatView[]>([]);
  const [reach, setReach] = useState<StaffReach | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<Selection>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState<AddMode>(null);
  const [organizations, setOrganizations] = useState<OrganizationView[]>([]);
  /** The organization whose detail is open, or null for the list. */
  const [organizationFocus, setOrganizationFocus] = useState<string | null>(null);
  /** Which of the module's three jobs is open. */
  const [tab, setTab] = useState<OrganizationTab>("structure");
  /**
   * Every address and the churches it opens. Read the first time the access tab is
   * opened, never on the first paint: it scans the admin tables, and someone
   * reading the structure has no reason to pay for that.
   */
  const [logins, setLogins] = useState<LoginRow[] | null>(null);
  const [loginsError, setLoginsError] = useState("");

  const staff = useQuery(platformStaffQuery());

  async function reload() {
    setError("");
    try {
      const [nextHierarchy, nextRelationships, nextSeats, nextReach] = await Promise.all([
        loadHierarchyFn(),
        loadRelationshipsFn(),
        loadSeatsFn(),
        loadReachFn(),
      ]);
      setHierarchy(nextHierarchy);
      setRelationships(nextRelationships);
      setSeats(nextSeats);
      setReach(nextReach);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load the organization.");
    }
    // Organizations are a newer part of the console, so they load on their own:
    // an API that does not serve them yet must not blank the directory above.
    try {
      setOrganizations(await loadOrganizationsFn());
    } catch {
      setOrganizations([]);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  useEffect(() => {
    if (tab !== "access" || logins !== null) return;
    let live = true;
    duplicateLoginsFn()
      .then((payload) => {
        if (live) setLogins(payload.all);
      })
      .catch((failure: unknown) => {
        if (live)
          setLoginsError(
            failure instanceof Error ? failure.message : "Could not read the login registry.",
          );
      });
    return () => {
      live = false;
    };
  }, [tab, logins]);

  /** Every write goes through one wrapper, so a refusal reads as a sentence. */
  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(done);
      setAdding(null);
      await reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  const churches = hierarchy?.churches ?? [];
  /** A count the server did not send reads as zero, never NaN on screen. */
  const membersOf = (rows: HierarchyPayload["churches"]) =>
    rows.reduce((total, church) => total + (church.memberCount ?? 0), 0);

  const tree = useMemo(() => groupPlacementsByRegion(churches), [churches]);

  /** A row survives the search when it, or anything above it, matches. */
  const visible = useMemo(() => {
    const matches = (parts: { name: string; code?: string | null; path?: string | null }) =>
      matchesOrganization({ query, ...parts });

    return {
      regions: (hierarchy?.regions ?? []).filter((region) =>
        matches({ name: region.name, code: region.countryCode, path: null }),
      ),
      districtsByRegion: new Map(
        (hierarchy?.regions ?? []).map((region) => [
          region.id,
          (region.districts ?? []).filter((district) =>
            matches({
              name: district.name,
              path: breadcrumbFor([region.name, district.name]),
            }),
          ),
        ]),
      ),
      churchesByDistrict: new Map(
        (hierarchy?.regions ?? []).flatMap((region) =>
          (region.districts ?? []).map((district) => [
            district.id,
            churches.filter(
              (church) =>
                church.districtId === district.id &&
                matches({
                  name: church.name,
                  code: church.slug,
                  path: breadcrumbFor([region.name, district.name, church.name]),
                }),
            ),
          ]),
        ),
      ),
      unplaced: tree.unplaced.filter((church) =>
        matches({ name: church.name, path: null }),
      ),
    };
  }, [query, hierarchy, churches, tree]);

  const counts = {
    regions: (hierarchy?.regions ?? []).length,
    districts: (hierarchy?.regions ?? []).flatMap((region) => region.districts ?? []).length,
    churches: churches.length,
    members: membersOf(churches),
  };

  const gaps = useMemo(() => structureGaps(churches), [churches]);
  const connections = useMemo(
    () => connectionFacts(organizations, churches),
    [organizations, churches],
  );
  const independent = useMemo(() => independentChurches(churches), [churches]);
  const openings = useMemo(
    () => portalOpenings(churches, organizations),
    [churches, organizations],
  );
  const shared = useMemo(() => sharedLogins(logins ?? []), [logins]);
  const consoleOnly = useMemo(() => platformOnlyLogins(logins ?? []), [logins]);
  const facts = tabFacts({
    regions: counts.regions,
    districts: counts.districts,
    churches: counts.churches,
    organizations: organizations.length,
    seats: seats.length,
    sharedLogins: shared.length,
  });

  const selected = useMemo(() => {
    if (!selection) return null;
    if (selection.level === "region") {
      const region = (hierarchy?.regions ?? []).find((row) => row.id === selection.id);
      return region ? { level: "region" as const, region } : null;
    }
    if (selection.level === "district") {
      for (const region of hierarchy?.regions ?? []) {
        const district = (region.districts ?? []).find((row) => row.id === selection.id);
        if (district) return { level: "district" as const, district, region };
      }
      return null;
    }
    const church = churches.find((row) => row.churchId === selection.id);
    return church ? { level: "church" as const, church } : null;
  }, [selection, hierarchy, churches]);

  function toggle(key: string) {
    setOpen((current) => ({ ...current, [key]: !current[key] }));
  }

  function isOpen(key: string, fallback: boolean) {
    return open[key] ?? fallback;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Organization"
        description="One workspace for the whole church network: pick a region, district or church on the left and manage it on the right. Grouping decides where a church is found — never what may be read inside it."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-[11px]"
            onClick={() => void reload()}
            disabled={busy}
          >
            <RefreshCw className="h-3 w-3" aria-hidden /> Reload
          </Button>
        }
      />

      {error && (
        <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">
          {notice}
        </p>
      )}

      <Tabs
        value={tab}
        onValueChange={(next) => setTab(next as OrganizationTab)}
        className="space-y-3"
      >
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 bg-muted/60 p-1">
          {organizationTabs.map((name) => {
            const Icon = tabIcons[tabMeta[name].icon];
            const blocked = gaps.filter((gap) => gap.blocksSeat).length;
            return (
              <TabsTrigger key={name} value={name} className="h-8 gap-1.5 px-3 text-[11px]">
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {tabMeta[name].label}
                {name === "structure" && blocked > 0 && (
                  <span className="ml-0.5 rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-700">
                    {blocked}
                  </span>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <TabsContent value="structure" className="mt-0 space-y-3">
          <p className="text-[11px] text-muted-foreground">
            {tabMeta.structure.purpose}{" "}
            <span className="text-foreground">{facts.structure}</span>
          </p>

          {gaps.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-900">
                <AlertTriangle className="h-3 w-3" aria-hidden />
                {plural(gaps.length, "church needs", "churches need")} a decision
              </p>
              <ul className="mt-1 space-y-0.5">
                {gaps.slice(0, 5).map((gap) => (
                  <li
                    key={gap.churchId}
                    className="flex items-center justify-between gap-2 text-[10px] text-amber-800"
                  >
                    <span className="truncate">
                      <span className="font-medium">{gap.name}</span> — {gap.reason}
                    </span>
                    <RowAction
                      disabled={busy}
                      onClick={() => setSelection({ level: "church", id: gap.churchId })}
                    >
                      Open
                    </RowAction>
                  </li>
                ))}
              </ul>
              {gaps.length > 5 && (
                <p className="mt-1 text-[10px] text-amber-800">Showing 5 of {gaps.length}.</p>
              )}
            </div>
          )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Regions" value={counts.regions} icon={Layers} />
        <Stat label="Districts" value={counts.districts} icon={GitBranch} />
        <Stat label="Churches" value={counts.churches} icon={Building2} />
        <Stat
          label="People on the rolls"
          value={counts.members.toLocaleString("en-PH")}
          hint="Counted across every church"
          icon={Users}
        />
      </div>

      {hierarchy === null ? (
        <DirectorySkeleton />
      ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(260px,320px)_1fr]">
          <section className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="border-b border-border px-3 py-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search name, code or path"
                  aria-label="Search organizations"
                  className="h-8 pl-7 text-xs"
                />
              </div>
            </div>
            <div className="max-h-[520px] overflow-y-auto p-2">
              <button
                type="button"
                onClick={() => setSelection(null)}
                className={`mb-1 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[11px] ${
                  selection === null ? "bg-muted font-medium" : "hover:bg-muted/60"
                }`}
              >
                <Layers className="h-3 w-3 text-muted-foreground" aria-hidden />
                Whole network
                <span className="ml-auto text-[10px] text-muted-foreground">{counts.churches}</span>
              </button>

              {visible.regions.length === 0 && query.trim() !== "" && (
                <p className="px-2 py-6 text-center text-[11px] text-muted-foreground">
                  Nothing matches “{query.trim()}”.
                </p>
              )}

              {visible.regions.map((region) => {
                const key = `rgn:${region.id}`;
                const expanded = isOpen(key, true);
                const districts = visible.districtsByRegion.get(region.id) ?? [];
                return (
                  <div key={region.id} className="mt-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggle(key)}
                        aria-expanded={expanded}
                        aria-label={`${expanded ? "Collapse" : "Expand"} ${region.name}`}
                        className="grid h-5 w-5 place-items-center rounded text-muted-foreground hover:bg-muted"
                      >
                        {expanded ? (
                          <ChevronDown className="h-3 w-3" aria-hidden />
                        ) : (
                          <ChevronRight className="h-3 w-3" aria-hidden />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelection({ level: "region", id: region.id })}
                        className={`flex min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] ${
                          selection?.level === "region" && selection.id === region.id
                            ? "bg-muted font-medium"
                            : "hover:bg-muted/60"
                        }`}
                      >
                        <span className="truncate">{region.name}</span>
                        {isArchivedStatus(region.status) && <MetaPill>archived</MetaPill>}
                        <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                          {region.districts?.length ?? 0}
                        </span>
                      </button>
                    </div>

                    {expanded && (
                      <div className="ml-5 border-l border-border pl-2">
                        {districts.length === 0 && (
                          <p className="py-1 text-[10px] text-muted-foreground">
                            {query.trim() ? "No district matches." : "No district yet."}
                          </p>
                        )}
                        {districts.map((district) => {
                          const districtKey = `dst:${district.id}`;
                          const districtsOpen = isOpen(districtKey, true);
                          const rows =
                            visible.churchesByDistrict.get(district.id) ?? [];
                          return (
                            <div key={district.id}>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => toggle(districtKey)}
                                  aria-expanded={districtsOpen}
                                  aria-label={`${districtsOpen ? "Collapse" : "Expand"} ${district.name}`}
                                  className="grid h-5 w-5 place-items-center rounded text-muted-foreground hover:bg-muted"
                                >
                                  {districtsOpen ? (
                                    <ChevronDown className="h-3 w-3" aria-hidden />
                                  ) : (
                                    <ChevronRight className="h-3 w-3" aria-hidden />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelection({ level: "district", id: district.id })
                                  }
                                  className={`flex min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] ${
                                    selection?.level === "district" &&
                                    selection.id === district.id
                                      ? "bg-muted font-medium"
                                      : "hover:bg-muted/60"
                                  }`}
                                >
                                  <span className="truncate">{district.name}</span>
                                  <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                                    {district.churchCount}
                                  </span>
                                </button>
                              </div>
                              {districtsOpen && (
                                <div className="ml-5 border-l border-border pl-2">
                                  {rows.length === 0 && (
                                    <p className="py-1 text-[10px] text-muted-foreground">
                                      {query.trim() ? "No church matches." : "No church yet."}
                                    </p>
                                  )}
                                  {rows.map((church) => (
                                    <button
                                      key={church.churchId}
                                      type="button"
                                      onClick={() =>
                                        setSelection({ level: "church", id: church.churchId })
                                      }
                                      className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] ${
                                        selection?.level === "church" &&
                                        selection.id === church.churchId
                                          ? "bg-muted font-medium"
                                          : "hover:bg-muted/60"
                                      }`}
                                    >
                                      <Building2
                                        className="h-3 w-3 shrink-0 text-muted-foreground"
                                        aria-hidden
                                      />
                                      <span className="truncate">{church.name}</span>
                                      {church.status !== "active" && (
                                        <MetaPill>{church.status}</MetaPill>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {(visible.unplaced.length > 0 || tree.unplaced.length > 0) && (
                <div className="mt-2 border-t border-dashed border-border pt-2">
                  <p className="px-2 text-[10px] font-medium text-muted-foreground">
                    In no district yet
                  </p>
                  {visible.unplaced.length === 0 ? (
                    <p className="px-2 py-1 text-[10px] text-muted-foreground">
                      No match in the unplaced churches.
                    </p>
                  ) : (
                    visible.unplaced.map((church) => (
                      <button
                        key={church.churchId}
                        type="button"
                        onClick={() =>
                          setSelection({ level: "church", id: church.churchId })
                        }
                        className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] ${
                          selection?.level === "church" && selection.id === church.churchId
                            ? "bg-muted font-medium"
                            : "hover:bg-muted/60"
                        }`}
                      >
                        <Building2 className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="truncate">{church.name}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-lg border border-border bg-card">
            {selected === null ? (
              <NetworkOverview
                regions={hierarchy.regions}
                churches={churches}
                canWrite={canWrite}
                busy={busy}
                adding={adding}
                onStartAdd={() => setAdding("region")}
                onCancelAdd={() => setAdding(null)}
                onCreateRegion={(input) =>
                  run(() => createRegionFn(input), `Region ${input.name} added.`)
                }
                onSelect={(next) => setSelection(next)}
              />
            ) : selected.level === "region" ? (
              <RegionWorkspace
                region={selected.region}
                churches={churches.filter((church) => church.regionId === selected.region.id)}
                canWrite={canWrite}
                busy={busy}
                adding={adding}
                onStartAdd={() => setAdding("district")}
                onCancelAdd={() => setAdding(null)}
                onCreateDistrict={(input) =>
                  run(() => createDistrictFn(input), `District ${input.name} added.`)
                }
                onSelectDistrict={(id) => setSelection({ level: "district", id })}
                onToggleStatus={(next) =>
                  run(
                    () => setPlaceStatusFn({ id: selected.region.id, level: "region", status: next }),
                    next === "archived"
                      ? `${selected.region.name} archived. Nothing inside it was deleted.`
                      : `${selected.region.name} restored.`,
                  )
                }
              />
            ) : selected.level === "district" ? (
              <DistrictWorkspace
                district={selected.district}
                region={selected.region}
                churches={churches.filter((church) => church.districtId === selected.district.id)}
                unplaced={churches.filter((church) => !church.districtId)}
                seats={seats}
                canWrite={canWrite}
                busy={busy}
                adding={adding}
                onStartAdd={() => setAdding("register")}
                onStartImport={() => setAdding("import")}
                onStartMove={() => setAdding("move")}
                onCancelAdd={() => setAdding(null)}
                onPlace={(input) =>
                  run(
                    () => placeChurchFn(input),
                    `Church moved into ${selected.district.name}. Its records stay its own.`,
                  )
                }
                onRegister={(input) =>
                  run(
                    async () => {
                      const result = await registerChurchInDistrictFn({
                        districtId: selected.district.id,
                        name: input.name,
                        slug: input.slug,
                      });
                      if (!result.placed) {
                        throw new Error(
                          `${input.name} was created but could not be placed in ${selected.district.name}. It is listed under “In no district yet”.`,
                        );
                      }
                      return result;
                    },
                    `${input.name} registered in ${selected.district.name}.`,
                  )
                }
                onSelectChurch={(id) => setSelection({ level: "church", id })}
                onImport={(rows) =>
                  run(
                    async () => {
                      const report = await importChurchesFn({
                        districtId: selected.district.id,
                        rows,
                      });
                      if (report.failed.length > 0) {
                        throw new Error(
                      `${report.created.length} registered, ${report.failed.length} refused — ` +
                            report.failed
                              .map((row) => `line ${row.line} (${row.name}): ${row.reason}`)
                              .join("; "),
                        );
                      }
                      return report;
                    },
                    (rows.length === 1 ? "1 church" : `${rows.length} churches`) +
                      ` imported into ${selected.district.name}.`,
                  )
                }
                onSelectRegion={(id) => setSelection({ level: "region", id })}
                onToggleStatus={(next) =>
                  run(
                    () =>
                      setPlaceStatusFn({
                        id: selected.district.id,
                        level: "district",
                        status: next,
                      }),
                    next === "archived"
                      ? `${selected.district.name} archived. Nothing inside it was deleted.`
                      : `${selected.district.name} restored.`,
                  )
                }
              />
            ) : (
              <ChurchWorkspace
                church={selected.church}
                relationships={relationships}
                canWrite={canWrite}
                busy={busy}
                districts={(hierarchy.regions ?? []).flatMap((region) =>
                  (region.districts ?? []).map((district) => ({
                    id: district.id,
                    name: district.name,
                    regionName: region.name,
                  })),
                )}
                onPlace={(input) =>
                  run(
                    () => placeChurchFn(input),
                    input.districtId
                      ? "Church moved. Its records stay its own."
                      : "Church taken out of its district.",
                  )
                }
                onSelectRegion={(id) => setSelection({ level: "region", id })}
                onSelectDistrict={(id) => setSelection({ level: "district", id })}
              />
            )}
          </section>
        </div>
      )}

        </TabsContent>

        <TabsContent value="governance" className="mt-0 space-y-3">
          <p className="text-[11px] text-muted-foreground">
            {tabMeta.governance.purpose}{" "}
            <span className="text-foreground">{facts.governance}</span>
          </p>

          <Panel
            title="How these churches connect"
            description="Three separate questions: where a church is grouped, whose records it keeps, and how it stands to a mother church. The model decides which of them the units below may answer themselves."
          >
            <div className="space-y-2">
              {connections.length === 0 ? (
                <EmptyState
                  icon={Building2}
                  title="No organization yet"
                  text="Every church on the platform keeps its own records. Creating an organization is what lets two churches share a policy — never their records unless a rule says so."
                />
              ) : (
                connections.map((fact) => (
                  <div
                    key={fact.organizationId}
                    className="rounded-md border border-border px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-medium">{fact.name}</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <MetaPill>{fact.modelLabel}</MetaPill>
                        <MetaPill>{plural(fact.churchCount, "church", "churches")}</MetaPill>
                        <MetaPill>{plural(fact.memberCount, "person", "people")}</MetaPill>
                      </div>
                    </div>
                    <p className="mt-1 text-[10px] text-muted-foreground">{fact.modelSentence}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span>
                        {fact.unitsMayDiffer
                          ? "Units may set their own policy."
                          : "Units inherit the policy above."}
                      </span>
                      <span aria-hidden>·</span>
                      <span>
                        {fact.motherName
                          ? `Mother church: ${fact.motherName}`
                          : "No mother church named"}
                      </span>
                      {fact.unplaced > 0 && (
                        <>
                          <span aria-hidden>·</span>
                          <span className="text-amber-700">
                            {plural(fact.unplaced, "church sits", "churches sit")} in no district
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                ))
              )}
              {independent.length > 0 && (
                <p className="text-[10px] text-muted-foreground">
                  {plural(independent.length, "church keeps", "churches keep")} its own records,
                  outside every policy above.
                </p>
              )}
            </div>
          </Panel>

      <OrganizationsPanel
        organizations={organizations}
        churches={churches}
        canWrite={canWrite}
        busy={busy}
        focus={organizationFocus}
        onFocus={setOrganizationFocus}
        onCreate={(input) =>
          run(() => createOrganizationFn(input), `${input.name} created with the ${governanceLabels[input.governance]} model.`)
        }
        onLinkChurch={(input) =>
          run(
            () => organizeChurchFn(input),
            input.organizationId
              ? "Church linked. Its records stay its own."
              : "Church detached. It stands on its own.",
          )
        }
        onSetHeadquarters={(input) =>
          run(() => setHeadquartersFn(input), "Mother church recorded.")
        }
        onOpenChurch={(churchId) => setSelection({ level: "church", id: churchId })}
        onUpdateOrganization={(input) =>
          run(
            () => updateOrganizationFn(input),
            "Organization updated. Every unit below follows the new model from now on.",
          )
        }
        onBulkLink={async (input) => {
          setBusy(true);
          setError("");
          setNotice("");
          try {
            const result = await organizeChurchesBulkFn(input);
            const parts = [
              result.linked === 0
                ? "Nothing to link — those churches are already in this organization."
                : `${result.linked} ${result.linked === 1 ? "church" : "churches"} linked. Their records stay their own.`,
            ];
            if (result.movedFrom.length > 0) {
              parts.push(
                `${result.movedFrom.length} left ${result.movedFrom.length === 1 ? "another organization" : "other organizations"}: ${result.movedFrom.map((row) => row.name).join(", ")}.`,
              );
            }
            setNotice(parts.join(" "));
            await reload();
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : "That did not work.");
          } finally {
            setBusy(false);
          }
        }}
        onSavePolicy={(input) =>
          run(
            () => savePolicyFn(input),
            `${policyKeyLabels[input.policyKey as keyof typeof policyKeyLabels] ?? input.policyKey} set to ${policyStateLabels[input.state].toLowerCase()}.`,
          )
        }
      />

      <Panel
        title="Church relationships"
        description="Mother and daughter churches, church plants, partners. Both churches stay separate tenants, and either may sit in another district or region — this is deliberately a separate workspace from the grouping above."
      >
        <div className="space-y-3">
          {relationships.length === 0 ? (
            <EmptyState
              icon={GitBranch}
              title="No relationship recorded"
              text="Record a mother church below to name who owns what. Until then each church owns only its own records. Once a mother link exists, the mother church may edit, archive and delete its daughter's records, and may move the daughter's roll onto its own in Church Membership."
            />
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {relationships.map((relationship) => (
                <li
                  key={relationship.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium">
                      {relationship.parentName}
                      <span className="mx-1.5 text-muted-foreground">→</span>
                      {relationship.childName}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <MetaPill>{relationship.typeLabel}</MetaPill>
                      <MetaPill>{relationship.status}</MetaPill>
                      <Mono>{relationship.id}</Mono>
                    </p>
                  </div>
                  {canWrite && relationship.status === "active" && (
                    <RowAction
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => endRelationshipFn({ id: relationship.id }),
                          "Relationship ended. Both churches stay.",
                        )
                      }
                    >
                      End
                    </RowAction>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canWrite && hierarchy && (
            <RelationshipForm
              busy={busy}
              churches={hierarchy.churches}
              onCreate={(input) =>
                run(() => createRelationshipFn(input), "Relationship recorded.")
              }
            />
          )}
        </div>
      </Panel>

        </TabsContent>

        <TabsContent value="access" className="mt-0 space-y-3">
          <p className="text-[11px] text-muted-foreground">
            {tabMeta.access.purpose}{" "}
            <span className="text-foreground">{facts.access}</span>
          </p>

          <Panel
            title="Portal doors"
            description="Every church's own address. A person signs in once and reaches the churches where they hold a seat — the address decides which church they land on, never which they may open."
          >
            {openings.length === 0 ? (
              <EmptyState
                icon={Building2}
                title="No church yet"
                text="Register a church on the structure tab and its address appears here."
              />
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {openings.map((opening) => (
                  <li
                    key={opening.churchId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-medium">{opening.name}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                        <Mono>{opening.address.replace(/^https?:\/\//, "")}</Mono>
                        <MetaPill>{opening.place}</MetaPill>
                        <span>{opening.records}</span>
                        <span>
                          {plural(opening.rollSize, "person on the roll", "people on the roll")}
                        </span>
                        {opening.status !== "active" && <MetaPill>{opening.status}</MetaPill>}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <RowAction
                        disabled={busy}
                        onClick={() =>
                          window.open(opening.address, "_blank", "noopener,noreferrer")
                        }
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden /> Open portal
                      </RowAction>
                      <RowAction
                        disabled={busy}
                        onClick={() => setSelection({ level: "church", id: opening.churchId })}
                      >
                        Structure
                      </RowAction>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Shared logins"
            description="The point of one login per address: these people reach more than one church with the same password. Their churches keep their own records — sharing a login is not sharing data."
          >
            <div className="space-y-2">
              {loginsError && (
                <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                  {loginsError}
                </p>
              )}
              {logins === null && !loginsError ? (
                <p className="text-[11px] text-muted-foreground">Reading the login registry…</p>
              ) : shared.length === 0 ? (
                <EmptyState
                  icon={KeyRound}
                  title="No shared login yet"
                  text="Every address here opens exactly one church. Give a second church an admin who already signs in and it appears here."
                />
              ) : (
                <>
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {shared.map((row) => (
                      <li
                        key={row.email}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[11px] font-medium">{row.email}</p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                            <MetaPill>{plural(row.churchCount, "church", "churches")}</MetaPill>
                            {row.platform && <MetaPill>platform console</MetaPill>}
                            {row.logins > 1 && (
                              <span className="text-amber-700">
                                {plural(row.logins, "account", "accounts")} — repair on Logins
                              </span>
                            )}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[10px] text-muted-foreground">
                    {plural(shared.length, "address opens", "addresses open")} more than one church.
                    {consoleOnly > 0 &&
                      ` ${plural(consoleOnly, "address runs", "addresses run")} the console without a church.`}
                  </p>
                </>
              )}
            </div>
          </Panel>

      <Panel
        title="Staff seats"
        description="Narrow a staff member's reach to one region, district or church. A seat covers places, not records."
      >
        <div className="space-y-3">
          {reach !== null && (
            <p className="text-[11px] text-muted-foreground">
              You reach{" "}
              <span className="font-medium text-foreground">
                {reach.visibleChurchIds.length}
              </span>{" "}
              {reach.visibleChurchIds.length === 1 ? "church" : "churches"}
              {reach.seats.length === 0
                ? ", because you hold no narrowing seat."
                : " through your seats."}
            </p>
          )}
          {seats.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No narrowing seat"
              text="Every platform staff member currently reaches every church, which is the console's original behaviour."
            />
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {seats.map((seat) => (
                <li
                  key={seat.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium">{seat.staffEmail}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <MetaPill>{orgLevelLabels[seat.level]}</MetaPill>
                      <span>
                        {seatPlaceLabel({
                          level: seat.level,
                          regionName:
                            seat.level === "region" && seat.placeName
                              ? seat.placeName
                              : null,
                          districtName:
                            seat.level === "district" && seat.placeName
                              ? seat.placeName
                              : null,
                          churchName:
                            seat.level === "church" && seat.placeName ? seat.placeName : null,
                        })}
                      </span>
                      <MetaPill>{seat.status}</MetaPill>
                      {seat.title && <span>{seat.title}</span>}
                    </p>
                  </div>
                  {canWrite && seat.status === "active" && (
                    <RowAction disabled={busy} onClick={() => run(() => revokeSeatFn({ id: seat.id }), "Seat revoked.")}>
                      <Trash2 className="h-3 w-3" aria-hidden />
                    </RowAction>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canWrite && (
            <SeatForm
              busy={busy}
              staff={(staff.data ?? []).map((member) => ({ id: member.id, email: member.email }))}
              regions={(hierarchy?.regions ?? []).map((region) => ({
                id: region.id,
                name: region.name,
              }))}
              districts={(hierarchy?.regions ?? []).flatMap((region) =>
                (region.districts ?? []).map((district) => ({
                  id: district.id,
                  name: district.name,
                  regionName: region.name,
                })),
              )}
              churches={(hierarchy?.churches ?? []).map((church) => ({
                id: church.churchId,
                name: church.name,
              }))}
              onSave={(input) => run(() => saveSeatFn(input), "Seat saved.")}
            />
          )}
          {canWrite && (
            <DelegationForm
              busy={busy}
              actorLevel={
                reach === null
                  ? null
                  : reach.seats.length === 0
                    ? "platform"
                    : reach.seats.some((seat) => seat.level === "platform")
                      ? "platform"
                      : reach.seats.some((seat) => seat.level === "region")
                        ? "region"
                        : reach.seats.some((seat) => seat.level === "district")
                          ? "district"
                          : "church"
              }
              colleagueStaff={(staff.data ?? []).map((member) => ({
                id: member.id,
                email: member.email,
              }))}
              districts={(hierarchy?.regions ?? []).flatMap((region) =>
                (region.districts ?? []).map((district) => ({
                  id: district.id,
                  name: district.name,
                  churchCount: district.churchCount,
                })),
              )}
              churches={(hierarchy?.churches ?? []).map((church) => ({
                id: church.churchId,
                name: church.name,
              }))}
              onGrant={(input) =>
                run(() => delegateSeatFn(input), "Seat delegated.")
              }
            />
          )}
        </div>
      </Panel>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** The waiting state, shaped like the tree it will become. */
function DirectorySkeleton() {
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(260px,320px)_1fr]">
      {[0, 1].map((panel) => (
        <div key={panel} className="rounded-lg border border-border bg-card p-4">
          <div className="space-y-2">
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <div
                key={row}
                className="h-4 animate-pulse rounded bg-muted"
                style={{ width: `${[80, 62, 70, 54, 66, 48][row]}%` }}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * What happened to one place, loaded when the workspace opens it.
 *
 * A district's history is not only rows naming the district: moving a church in
 * logs the church, with the district in the snapshot, so both are searched — which
 * is why this list shows "added X" and "removed Y" rather than looking untouched.
 */
function PlaceActivity({ placeId }: { placeId: string }) {
  const [entries, setEntries] = useState<PlaceHistoryEntry[] | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let live = true;
    setEntries(null);
    setProblem("");
    loadPlaceHistoryFn({ id: placeId })
      .then((rows) => {
        if (live) setEntries(rows);
      })
      .catch((failure: unknown) => {
        if (live) setProblem(failure instanceof Error ? failure.message : "Could not read the history.");
      });
    return () => {
      live = false;
    };
  }, [placeId]);

  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-1.5 text-[11px] font-medium">
        <History className="h-3 w-3 text-muted-foreground" aria-hidden /> Activity
      </p>
      {problem && <p className="text-[10px] text-destructive">{problem}</p>}
      {entries === null && !problem && (
        <p className="text-[10px] text-muted-foreground">Reading the history…</p>
      )}
      {entries !== null && entries.length === 0 && (
        <p className="text-[10px] text-muted-foreground">
          Nothing recorded yet. Creating a district, moving a church or archiving a place is
          written here.
        </p>
      )}
      {entries !== null && entries.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border">
          {entries.map((entry) => (
            <li key={entry.id} className="px-3 py-1.5">
              <p className="text-[11px]">{entry.summary}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                <MetaPill>{entry.action}</MetaPill>
                <span>{entry.actor ?? "system"}</span>
                <span aria-hidden>·</span>
                <span>{new Date(entry.createdAt).toLocaleString("en-PH")}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A breadcrumb line and the level's own status, shared by all three workspaces. */
function WorkspaceHead({
  crumbs,
  title,
  status,
  busy,
  onToggleStatus,
}: {
  crumbs: { label: string; onClick?: () => void }[];
  title: string;
  status: string;
  busy?: boolean;
  onToggleStatus?: (next: PlaceStatus) => void;
}) {
  const archived = isArchivedStatus(status);
  return (
    <div className="border-b border-border px-4 py-3">
      <p className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
        {crumbs.map((crumb, index) => (
          <span key={`${crumb.label}-${index}`} className="flex items-center gap-1">
            {index > 0 && <span aria-hidden>›</span>}
            {crumb.onClick ? (
              <button
                type="button"
                onClick={crumb.onClick}
                className="rounded px-1 py-0.5 uppercase tracking-wide hover:bg-muted hover:text-foreground"
              >
                {crumb.label}
              </button>
            ) : (
              <span className="px-1 py-0.5 uppercase tracking-wide">{crumb.label}</span>
            )}
          </span>
        ))}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        <MetaPill>{placeStatusLabels[archived ? "archived" : "active"]}</MetaPill>
        {onToggleStatus && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto h-7 gap-1.5 text-[11px]"
            disabled={busy}
            onClick={() => onToggleStatus(archived ? "active" : "archived")}
          >
            <Archive className="h-3 w-3" aria-hidden />
            {archived ? "Restore" : "Archive"}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The top of the tree: the whole network, and the only place a region is added. */
function NetworkOverview({
  regions,
  churches,
  canWrite,
  busy,
  adding,
  onStartAdd,
  onCancelAdd,
  onCreateRegion,
  onSelect,
}: {
  regions: HierarchyPayload["regions"];
  churches: HierarchyPayload["churches"];
  canWrite: boolean;
  busy: boolean;
  adding: AddMode;
  onStartAdd: () => void;
  onCancelAdd: () => void;
  onCreateRegion: (input: { name: string; countryCode: string | null }) => Promise<void>;
  onSelect: (next: Selection) => void;
}) {
  if (regions.length === 0) {
    return (
      <>
        <WorkspaceHead crumbs={[{ label: "Coss.life" }]} title="Whole network" status="platform" />
        <div className="p-4">
          <EmptyState
            icon={Layers}
            title="No region yet"
            text="Add the first region, then a district inside it, then register the churches that sit in that district. Until then every church stays independent and ungrouped."
            action={
              canWrite ? (
                <RegionForm busy={busy} onCreate={onCreateRegion} />
              ) : undefined
            }
          />
        </div>
      </>
    );
  }

  return (
    <>
      <WorkspaceHead
        crumbs={[{ label: "Coss.life" }]}
        title="Whole network"
        status={`${churches.length} churches`}
      />
      <div className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">
            Pick a region on the left, or open one from this list.
          </p>
          {canWrite && !adding && (
            <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={onStartAdd}>
              <Plus className="h-3 w-3" aria-hidden /> {addLevelLabels.region}
            </Button>
          )}
        </div>

        {canWrite && adding && (
          <div className="mt-3">
            <RegionForm busy={busy} onCreate={onCreateRegion} onDone={onCancelAdd} />
          </div>
        )}

        <ul className="mt-3 divide-y divide-border rounded-md border border-border">
          {regions.map((region) => (
            <li key={region.id}>
              <button
                type="button"
                onClick={() => onSelect({ level: "region", id: region.id })}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/60"
              >
                <Layers className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-[11px] font-medium">
                  {region.name}
                </span>
                {isArchivedStatus(region.status) && <MetaPill>archived</MetaPill>}
                <span className="text-[10px] text-muted-foreground">
                  {region.districts?.length ?? 0} districts · {region.churchCount} churches
                </span>
              </button>
            </li>
          ))}
        </ul>

        {churches.filter((church) => !church.districtId).length > 0 && (
          <p className="mt-3 rounded-md border border-dashed border-border px-3 py-2 text-[10px] text-muted-foreground">
            {churches.filter((church) => !church.districtId).length} churches sit in no district
            yet. They are listed under “In no district yet” in the tree.
          </p>
        )}
      </div>
    </>
  );
}

/** A region's workspace: its districts, its people, and the district it can add. */
function RegionWorkspace({
  region,
  churches,
  canWrite,
  busy,
  adding,
  onStartAdd,
  onCancelAdd,
  onCreateDistrict,
  onSelectDistrict,
  onToggleStatus,
}: {
  region: HierarchyPayload["regions"][number];
  churches: HierarchyPayload["churches"];
  canWrite: boolean;
  busy: boolean;
  adding: AddMode;
  onStartAdd: () => void;
  onCancelAdd: () => void;
  onCreateDistrict: (input: { regionId: string; name: string }) => Promise<void>;
  onSelectDistrict: (id: string) => void;
  onToggleStatus?: (next: PlaceStatus) => void;
}) {
  const members = churches.reduce((total, church) => total + (church.memberCount ?? 0), 0);

  return (
    <>
      <WorkspaceHead
        crumbs={[{ label: "Coss.life" }, { label: region.name }]}
        title={region.name}
        status={region.status}
        busy={busy}
        {...(canWrite && onToggleStatus ? { onToggleStatus } : {})}
      />
      <div className="space-y-4 p-4">
        <div className="grid gap-2 sm:grid-cols-3">
          <Fact label="Districts" value={region.districts?.length ?? 0} />
          <Fact label="Churches" value={churches.length} />
          <Fact label="People" value={members.toLocaleString("en-PH")} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-medium">Districts</p>
          {canWrite && !adding && region.districts?.length > 0 && (
            <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={onStartAdd}>
              <Plus className="h-3 w-3" aria-hidden /> {addLevelLabels.district}
            </Button>
          )}
        </div>

        {canWrite && adding && (
          <DistrictForm
            busy={busy}
            regionId={region.id}
            regionName={region.name}
            siblings={(region.districts ?? []).map((district) => district.name)}
            onCreate={onCreateDistrict}
            onDone={onCancelAdd}
          />
        )}

        {(region.districts?.length ?? 0) === 0 ? (
          <EmptyState
            icon={GitBranch}
            title="No district in this region"
            text="A district groups churches inside this region. Adding one here already knows its region, so nobody has to pick it again."
            action={
              canWrite && !adding ? (
                <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={onStartAdd}>
                  <Plus className="h-3 w-3" aria-hidden /> {addLevelLabels.district}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {region.districts.map((district) => (
              <li key={district.id}>
                <button
                  type="button"
                  onClick={() => onSelectDistrict(district.id)}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/60"
                >
                  <GitBranch className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-[11px] font-medium">
                    {district.name}
                  </span>
                  {isArchivedStatus(district.status) && <MetaPill>archived</MetaPill>}
                  <span className="text-[10px] text-muted-foreground">
                    {district.churchCount} {district.churchCount === 1 ? "church" : "churches"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {region.description && (
          <p className="text-[11px] text-muted-foreground">{region.description}</p>
        )}

        <p className="rounded-md border border-dashed border-border px-3 py-2 text-[10px] text-muted-foreground">
          Grouping is not tenancy. A church in this region keeps its own members, giving and
          pastoral records; seeing it here never opens them.
        </p>

        <PlaceActivity placeId={region.id} />
      </div>
    </>
  );
}

/** A district's workspace: its churches, and registering one inside it. */
function DistrictWorkspace({
  district,
  region,
  churches,
  unplaced,
  seats,
  canWrite,
  busy,
  adding,
  onStartAdd,
  onStartImport,
  onStartMove,
  onCancelAdd,
  onPlace,
  onImport,
  onRegister,
  onSelectChurch,
  onSelectRegion,
  onToggleStatus,
}: {
  district: { id: string; name: string; description: string | null; status: string; churchCount: number };
  region: HierarchyPayload["regions"][number];
  churches: HierarchyPayload["churches"];
  unplaced: HierarchyPayload["churches"];
  seats: OrganizationalSeatView[];
  canWrite: boolean;
  busy: boolean;
  adding: AddMode;
  onStartAdd: () => void;
  onStartImport: () => void;
  onStartMove: () => void;
  onCancelAdd: () => void;
  onPlace: (input: { churchId: string; districtId: string | null }) => Promise<void>;
  onImport: (rows: ImportRow[]) => Promise<void>;
  onRegister: (input: { name: string; slug: string }) => Promise<void>;
  onSelectChurch: (id: string) => void;
  onSelectRegion: (id: string) => void;
  onToggleStatus?: (next: PlaceStatus) => void;
}) {
  const members = churches.reduce((total, church) => total + (church.memberCount ?? 0), 0);
  const districtSeats = seats.filter(
    (seat) => seat.status === "active" && seat.level === "district" && seat.placeName === district.name,
  );

  return (
    <>
      <WorkspaceHead
        crumbs={[{ label: region.name, onClick: () => onSelectRegion(region.id) }, { label: district.name }]}
        title={district.name}
        status={district.status}
        busy={busy}
        {...(canWrite && onToggleStatus ? { onToggleStatus } : {})}
      />
      <div className="space-y-4 p-4">
        <div className="grid gap-2 sm:grid-cols-3">
          <Fact label="Churches" value={churches.length} />
          <Fact label="People" value={members.toLocaleString("en-PH")} />
          <Fact label="District seats" value={districtSeats.length} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-medium">Churches in this district</p>
          {canWrite && !adding && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-[11px]"
                onClick={onStartImport}
              >
                <Upload className="h-3 w-3" aria-hidden /> Import churches
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-[11px]"
                onClick={onStartMove}
              >
                Move a church in
              </Button>
              <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={onStartAdd}>
                <Plus className="h-3 w-3" aria-hidden /> {addLevelLabels.church}
              </Button>
            </div>
          )}
        </div>

        {canWrite && adding === "register" && (
          <RegisterChurchForm
            busy={busy}
            districtName={district.name}
            siblings={churches.map((church) => church.name)}
            onCreate={onRegister}
            onDone={onCancelAdd}
          />
        )}

        {canWrite && adding === "import" && (
          <ChurchImportForm
            busy={busy}
            districtName={district.name}
            siblings={churches.map((church) => church.name)}
            onImport={onImport}
            onDone={onCancelAdd}
          />
        )}

        {canWrite && adding === "move" && (
          <PlacementForm
            busy={busy}
            churches={unplaced}
            districts={[{ id: district.id, name: district.name, regionName: region.name }]}
            lockedDistrictId={district.id}
            onPlace={onPlace}
            onDone={onCancelAdd}
          />
        )}

        {churches.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No church in this district yet"
            text="Register a church here and it already belongs to this district. Moving an existing one in changes a single column — its members, giving, attendance and certificates are never touched."
            action={
              canWrite && !adding ? (
                <Button
                  type="button"
                  size="sm"
                  className="h-7 gap-1.5 text-[11px]"
                  onClick={onStartAdd}
                >
                  <Plus className="h-3 w-3" aria-hidden /> {addLevelLabels.church}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-1.5 text-left font-medium">Church</th>
                  <th className="px-3 py-1.5 text-left font-medium">Code</th>
                  <th className="px-3 py-1.5 text-left font-medium">Status</th>
                  <th className="px-3 py-1.5 text-right font-medium">Members</th>
                  <th className="px-3 py-1.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {churches.map((church) => (
                  <tr key={church.churchId} className="hover:bg-muted/50">
                    <td className="px-3 py-2 font-medium">{church.name}</td>
                    <td className="px-3 py-2">
                      <Mono>{church.slug}</Mono>
                    </td>
                    <td className="px-3 py-2">
                      <MetaPill>{church.status}</MetaPill>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {(church.memberCount ?? 0).toLocaleString("en-PH")}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <RowAction onClick={() => onSelectChurch(church.churchId)}>Open</RowAction>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {district.description && (
          <p className="text-[11px] text-muted-foreground">{district.description}</p>
        )}

        <p className="rounded-md border border-dashed border-border px-3 py-2 text-[10px] text-muted-foreground">
          A district administrator reaches these churches by default. Reading a member's giving,
          prayer note or counselling record still needs that church's own role.
        </p>

        <PlaceActivity placeId={district.id} />
      </div>
    </>
  );
}

/** One church: where it sits, who it is tied to, and how to move it. */
function ChurchWorkspace({
  church,
  relationships,
  canWrite,
  busy,
  districts,
  onPlace,
  onSelectRegion,
  onSelectDistrict,
}: {
  church: HierarchyPayload["churches"][number];
  relationships: ChurchRelationshipView[];
  canWrite: boolean;
  busy: boolean;
  districts: { id: string; name: string; regionName: string }[];
  onPlace: (input: { churchId: string; districtId: string | null }) => Promise<void>;
  onSelectRegion: (id: string) => void;
  onSelectDistrict: (id: string) => void;
}) {
  const [moving, setMoving] = useState(false);
  const [bondsOpen, setBondsOpen] = useState(true);
  const bonds = relationships.filter(
    (relationship) =>
      relationship.parentChurchId === church.churchId ||
      relationship.childChurchId === church.churchId,
  );

  return (
    <>
      <WorkspaceHead
        crumbs={[
          { label: "Coss.life" },
          church.regionName && church.regionId
            ? { label: church.regionName, onClick: () => onSelectRegion(church.regionId as string) }
            : { label: "No region" },
          church.districtName && church.districtId
            ? {
                label: church.districtName,
                onClick: () => onSelectDistrict(church.districtId as string),
              }
            : { label: "No district" },
          { label: church.name },
        ]}
        title={church.name}
        status={church.status}
      />
      <div className="space-y-4 p-4">
        <div className="grid gap-2 sm:grid-cols-3">
          <Fact label="Members" value={(church.memberCount ?? 0).toLocaleString("en-PH")} />
          <Fact label="Relationships" value={bonds.length} />
          <Fact label="Address" value={`${church.slug}.coss.life`} />
        </div>

        {bonds.length > 0 && (
          <div className="rounded-md border border-border">
            <button
              type="button"
              className="flex w-full items-center justify-between border-b border-border px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground"
              onClick={() => setBondsOpen((current) => !current)}
              aria-expanded={bondsOpen}
            >
              Relationships ({bonds.length})
              <ChevronDown
                className={`h-3 w-3 transition-transform ${bondsOpen ? "" : "-rotate-90"}`}
                aria-hidden
              />
            </button>
            {bondsOpen && (
              <div className="grid gap-2 p-3">
                <BondGraph
                  churchId={church.churchId}
                  churchName={church.name}
                  bonds={bonds}
                />
                <ul className="divide-y divide-border rounded-md border border-border">
                  {bonds.map((bond) => {
                    const isParent = bond.parentChurchId === church.churchId;
                    return (
                      <li key={bond.id} className="px-3 py-2 text-[11px]">
                        <span className="font-medium">{bond.typeLabel}</span>
                        <span className="mx-1.5 text-muted-foreground">
                          {isParent ? "→" : "←"}
                        </span>
                        <span>{isParent ? bond.childName : bond.parentName}</span>
                        <MetaPill>{bond.status}</MetaPill>
                      </li>
                    );
                  })}
                </ul>
                <p className="text-[10px] text-muted-foreground">
                  A bond is recorded here, not shared data: neither church opens the other's
                  members, giving or pastoral notes because of it.
                </p>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-medium">Placement</p>
          {canWrite && !moving && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 text-[11px]"
              onClick={() => setMoving(true)}
            >
              Move to another district
            </Button>
          )}
        </div>

        {canWrite && moving && (
          <PlacementForm
            busy={busy}
            churches={[church]}
            districts={districts}
            onPlace={onPlace}
            onDone={() => setMoving(false)}
          />
        )}

        <p className="text-[11px] text-muted-foreground">
          Currently in{" "}
          <span className="font-medium text-foreground">
            {church.districtName ?? "no district"}
          </span>
          {church.regionName ? ` (${church.regionName})` : ""}. Moving it changes one column and
          leaves its records untouched.
        </p>
      </div>
    </>
  );
}

/**
 * One church's bonds, drawn.
 *
 * The relationship workspace is deliberately separate from the Region → District →
 * Church tree, so it gets its own small graph rather than another list: the church
 * sits in the middle and every recorded bond radiates from it, labelled with the
 * kind of bond and whether it is a parent or a child of this church. That makes a
 * mother church with several plants readable at a glance, and makes a bond across
 * another district visible — which is the whole point of keeping these apart.
 *
 * Drawn in SVG with plain shapes, so it needs no charting dependency and prints
 * the same on a phone as on a desktop.
 */
function BondGraph({
  churchId,
  churchName,
  bonds,
}: {
  churchId: string;
  churchName: string;
  bonds: ChurchRelationshipView[];
}) {
  const width = 320;
  const row = 34;
  const height = Math.max(row, bonds.length * row);
  const top = 8;

  return (
    <div className="overflow-x-auto rounded-md border border-border bg-muted/30 p-2">
      <svg
        viewBox={`0 0 ${width} ${height + 16}`}
        width="100%"
        role="img"
        aria-label={`Relationship graph: ${churchName} with ${bonds.length} recorded ${
          bonds.length === 1 ? "bond" : "bonds"
        }`}
        className="block"
      >
        {bonds.map((bond, index) => {
          const isParent = bond.parentChurchId === churchId;
          const y = top + index * row + row / 2;
          const other = isParent ? bond.childName : bond.parentName;
          return (
            <g key={bond.id}>
              <line
                x1={96}
                y1={height / 2 + 8}
                x2={176}
                y2={y}
                stroke="#CBD5E1"
                strokeWidth={1.5}
              />
              <rect x={0} y={top + index * row} width={96} height={row - 6} rx={4} fill="#FFFFFF" stroke="#E2E8F0" />
              <text
                x={48}
                y={top + index * row + (row - 6) / 2 + 4}
                textAnchor="middle"
                fontSize={9}
                fill="#475569"
              >
                {isParent ? "daughter" : "mother"}
              </text>
              <rect x={176} y={y - 12} width={144} height={row - 6} rx={4} fill="#FFFFFF" stroke="#E2E8F0" />
              <text x={184} y={y - 2} fontSize={9.5} fill="#0F172A">
                {other.length > 21 ? `${other.slice(0, 20)}…` : other}
              </text>
              <text x={184} y={y + 8} fontSize={8} fill="#64748B">
                {bond.typeLabel}
              </text>
            </g>
          );
        })}
        <rect
          x={98}
          y={height / 2 - 2}
          width={80}
          height={20}
          rx={4}
          fill="#1D4ED8"
        />
        <text x={138} y={height / 2 + 11} textAnchor="middle" fontSize={8.5} fill="#FFFFFF">
          {churchName.length > 13 ? `${churchName.slice(0, 12)}…` : churchName}
        </text>
      </svg>
    </div>
  );
}

/**
 * Import many churches into the open district from a pasted spreadsheet.
 *
 * The whole file is read before anything is created, so an operator sees every
 * row that cannot be used — a missing name, or one already in this district —
 * and the district is inherited from this workspace rather than re-picked.
 */
function ChurchImportForm({
  busy,
  districtName,
  siblings,
  onImport,
  onDone,
}: {
  busy: boolean;
  districtName: string;
  siblings: readonly string[];
  onImport: (rows: ImportRow[]) => Promise<void>;
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const parsed = parseChurchImport({ text, existing: siblings });

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void onImport(parsed.rows).then(() => {
          setText("");
          onDone();
        });
      }}
    >
      <Field
        label="Churches to import"
        id="import-churches"
        hint="One church per line: name, then its address. A header row and blank lines are ignored."
      >
        <textarea
          id="import-churches"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={5}
          spellCheck={false}
          placeholder={"Church name,address\nGrace Manila,grace-manila\nSaint Mary, saint-mary"}
          className="w-full rounded-md border border-input bg-background px-2 py-1.5 font-mono text-[11px] leading-relaxed"
        />
      </Field>

      {text.trim() && (
        <p className="text-[10px] text-muted-foreground">
          <span className="font-medium text-foreground">{parsed.rows.length}</span> ready to
          register, <span className="font-medium text-foreground">{parsed.problems.length}</span>{" "}
          {parsed.problems.length === 1 ? "row" : "rows"} refused.
        </p>
      )}

      {parsed.problems.length > 0 && (
        <ul className="rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-[10px] text-destructive">
          {parsed.problems.slice(0, 6).map((problem) => (
            <li key={problem.line}>
              Line {problem.line}: {problem.reason}
            </li>
          ))}
          {parsed.problems.length > 6 && <li>…and {parsed.problems.length - 6} more.</li>}
        </ul>
      )}

      <p className="text-[10px] text-muted-foreground">
        Each church is created inside {districtName}, so nobody picks the district again. A church
        that already uses an address is refused by the API with its line number instead of
        silently replacing anything.
      </p>

      <div className="flex items-center gap-1">
        <Button
          type="submit"
          size="sm"
          className="h-8 gap-1.5 text-[11px]"
          disabled={busy || parsed.rows.length === 0}
        >
          <Upload className="h-3 w-3" aria-hidden /> Import {parsed.rows.length || ""}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 text-[11px]" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * Register a church *inside* the open district.
 *
 * The district is inherited from the workspace, so the parent is never picked
 * again. Address is offered as a suggestion from the name and stays editable,
 * because it becomes the church's permanent address (`slug.coss.life`).
 */
function RegisterChurchForm({
  busy,
  districtName,
  onCreate,
  onDone,
  siblings,
}: {
  busy: boolean;
  districtName: string;
  onCreate: (input: { name: string; slug: string }) => Promise<void>;
  onDone: () => void;
  /** Churches already inside this district, so a second one with the same name is refused. */
  siblings: readonly string[];
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const suggestion = normalizeSlug(slug || name);
  const clash = duplicateVerdict({ level: "church", name, siblings });

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onCreate({ name: name.trim(), slug: suggestion }).then(() => {
          setName("");
          setSlug("");
          onDone();
        });
      }}
    >
      <Field label="Church name" id="register-name">
        <Input
          id="register-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Grace Community Church"
          className="h-8 text-xs"
        />
      </Field>
      <Field
        label="Address"
        id="register-slug"
        hint={suggestion ? `${suggestion}.coss.life — this becomes its permanent address.` : "Type a name to see the address."}
      >
        <Input
          id="register-slug"
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
          placeholder={normalizeSlug(name) || "grace-manila"}
          className="h-8 text-xs"
        />
      </Field>
      <p className="text-[10px] text-muted-foreground sm:col-span-2">
        Registered inside {districtName}, taken from this workspace. The church gets its own
        records, its own admin and no members yet.
      </p>
      {!clash.ok && name.trim() && (
        <p className="text-[10px] text-destructive sm:col-span-2">{clash.reason}</p>
      )}
      <div className="flex items-center gap-1 sm:col-span-2">
        <Button
          type="submit"
          size="sm"
          className="h-8 gap-1.5 text-[11px]"
          disabled={busy || !name.trim() || !suggestion || !clash.ok}
        >
          <Plus className="h-3 w-3" aria-hidden /> Register church
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 text-[11px]" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Fact({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-md border border-border px-3 py-2">
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-[13px] font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function RegionForm({
  busy,
  onCreate,
  onDone,
}: {
  busy: boolean;
  onCreate: (input: { name: string; countryCode: string | null }) => Promise<void>;
  onDone?: () => void;
}) {
  const [name, setName] = useState("");
  const [countryCode, setCountryCode] = useState("PH");

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_90px_auto] sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        void onCreate({ name: name.trim(), countryCode: countryCode.trim() || null }).then(() => {
          setName("");
          onDone?.();
        });
      }}
    >
      <Field label="New region" id="region-name">
        <Input
          id="region-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Region North"
          className="h-8 text-xs"
        />
      </Field>
      <Field label="Country" id="region-country">
        <Input
          id="region-country"
          value={countryCode}
          onChange={(event) => setCountryCode(event.target.value)}
          placeholder="PH"
          maxLength={2}
          className="h-8 text-xs uppercase"
        />
      </Field>
      <div className="flex items-center gap-1">
        <Button type="submit" size="sm" className="h-8 gap-1.5 text-[11px]" disabled={busy || !name.trim()}>
          <Plus className="h-3 w-3" aria-hidden /> Add
        </Button>
        {onDone && (
          <Button type="button" variant="ghost" size="sm" className="h-8 text-[11px]" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

/** The region is inherited from the open workspace, never re-picked. */
function DistrictForm({
  busy,
  regionId,
  regionName,
  onCreate,
  onDone,
  siblings,
}: {
  busy: boolean;
  regionId: string;
  regionName: string;
  onCreate: (input: { regionId: string; name: string }) => Promise<void>;
  onDone: () => void;
  /** Districts already inside this region, so a second one with the same name is refused. */
  siblings: readonly string[];
}) {
  const [name, setName] = useState("");
  const clash = duplicateVerdict({ level: "district", name, siblings });

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_auto] sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        void onCreate({ regionId, name: name.trim() }).then(() => {
          setName("");
          onDone();
        });
      }}
    >
      <Field label="New district" id="district-name" hint={`Belongs to ${regionName}, taken from this workspace.`}>
        <Input
          id="district-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="District 1"
          className="h-8 text-xs"
        />
      </Field>
      {!clash.ok && name.trim() && (
        <p className="text-[10px] text-destructive sm:col-span-2">{clash.reason}</p>
      )}
      <div className="flex items-center gap-1">
        <Button
          type="submit"
          size="sm"
          className="h-8 gap-1.5 text-[11px]"
          disabled={busy || !name.trim() || !clash.ok}
        >
          <Plus className="h-3 w-3" aria-hidden /> Add
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 text-[11px]" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function PlacementForm({
  busy,
  churches,
  districts,
  lockedDistrictId,
  onPlace,
  onDone,
}: {
  busy: boolean;
  churches: { churchId: string; name: string }[];
  districts: { id: string; name: string; regionName: string }[];
  lockedDistrictId?: string;
  onPlace: (input: { churchId: string; districtId: string | null }) => Promise<void>;
  onDone: () => void;
}) {
  const [churchId, setChurchId] = useState("");
  const [districtId, setDistrictId] = useState(lockedDistrictId ?? "");
  const chosen = churchId || churches[0]?.churchId || "";

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        void onPlace({ churchId: chosen, districtId: districtId || null }).then(onDone);
      }}
    >
      <Field label="Church" id="place-church">
        <select
          id="place-church"
          value={chosen}
          onChange={(event) => setChurchId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {churches.length === 0 && <option value="">No church left to move</option>}
          {churches.map((church) => (
            <option key={church.churchId} value={church.churchId}>
              {church.name}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label="District"
        id="place-district"
        hint="Empty keeps the church ungrouped. Its records are untouched either way."
      >
        <select
          id="place-district"
          value={districtId}
          onChange={(event) => setDistrictId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          <option value="">No district</option>
          {districts.map((district) => (
            <option key={district.id} value={district.id}>
              {district.regionName} › {district.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="flex items-center gap-1">
        <Button type="submit" size="sm" className="h-8 gap-1.5 text-[11px]" disabled={busy || !chosen}>
          <Building2 className="h-3 w-3" aria-hidden /> Place
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-8 text-[11px]" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RelationshipForm({
  busy,
  churches,
  onCreate,
}: {
  busy: boolean;
  churches: { churchId: string; name: string }[];
  onCreate: (input: {
    parentChurchId: string;
    childChurchId: string;
    type: ChurchRelationshipType;
    notes: string | null;
  }) => Promise<void>;
}) {
  const [parentChurchId, setParentChurchId] = useState("");
  const [childChurchId, setChildChurchId] = useState("");
  const [type, setType] = useState<ChurchRelationshipType>("mother-daughter");
  const [notes, setNotes] = useState("");

  const parent = parentChurchId || churches[0]?.churchId || "";
  const child =
    childChurchId || churches.find((church) => church.churchId !== parent)?.churchId || "";

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onCreate({
          parentChurchId: parent,
          childChurchId: child,
          type,
          notes: notes.trim() || null,
        }).then(() => setNotes(""));
      }}
    >
      <Field label="From church" id="rel-parent">
        <select
          id="rel-parent"
          value={parent}
          onChange={(event) => setParentChurchId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {churches.map((church) => (
            <option key={church.churchId} value={church.churchId}>
              {church.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="To church" id="rel-child">
        <select
          id="rel-child"
          value={child}
          onChange={(event) => setChildChurchId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {churches.map((church) => (
            <option key={church.churchId} value={church.churchId}>
              {church.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Kind" id="rel-type">
        <select
          id="rel-type"
          value={type}
          onChange={(event) => setType(event.target.value as ChurchRelationshipType)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {churchRelationshipTypes.map((value) => (
            <option key={value} value={value}>
              {relationshipTypeLabels[value]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Note" id="rel-notes" hint="Optional. A circle or a church related to itself is refused.">
        <Input
          id="rel-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Planted in 2024"
          className="h-8 text-xs"
        />
      </Field>
      <div className="sm:col-span-2">
        <Button
          type="submit"
          size="sm"
          className="h-8 gap-1.5 text-[11px]"
          disabled={busy || !parent || !child || parent === child}
        >
          <GitBranch className="h-3 w-3" aria-hidden /> Record relationship
        </Button>
      </div>
    </form>
  );
}

function SeatForm({
  busy,
  staff,
  regions,
  districts,
  churches,
  onSave,
}: {
  busy: boolean;
  staff: { id: string; email: string }[];
  regions: { id: string; name: string }[];
  districts: { id: string; name: string; regionName: string }[];
  churches: { id: string; name: string }[];
  onSave: (input: {
    staffId: string;
    level: OrgLevel;
    regionId?: string | null;
    districtId?: string | null;
    churchId?: string | null;
    title?: string | null;
  }) => Promise<void>;
}) {
  const [staffId, setStaffId] = useState("");
  const [level, setLevel] = useState<OrgLevel>("region");
  const [placeId, setPlaceId] = useState("");
  const [title, setTitle] = useState("");

  const chosenStaff = staffId || staff[0]?.id || "";
  const places = level === "region" ? regions : level === "district" ? districts : churches;
  const chosenPlace = placeId || places[0]?.id || "";

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({
          staffId: chosenStaff,
          level,
          regionId: level === "region" ? chosenPlace : null,
          districtId: level === "district" ? chosenPlace : null,
          churchId: level === "church" ? chosenPlace : null,
          title: title.trim() || null,
        }).then(() => setTitle(""));
      }}
    >
      <Field label="Staff member" id="seat-staff">
        <select
          id="seat-staff"
          value={chosenStaff}
          onChange={(event) => setStaffId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {staff.length === 0 && <option value="">No platform staff yet</option>}
          {staff.map((member) => (
            <option key={member.id} value={member.id}>
              {member.email}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Level" id="seat-level">
        <select
          id="seat-level"
          value={level}
          onChange={(event) => {
            setLevel(event.target.value as OrgLevel);
            setPlaceId("");
          }}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {orgLevels
            .filter((value) => value !== "platform")
            .map((value) => (
              <option key={value} value={value}>
                {orgLevelLabels[value]}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Place" id="seat-place">
        <select
          id="seat-place"
          value={chosenPlace}
          onChange={(event) => setPlaceId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {places.length === 0 && <option value="">Nothing to choose yet</option>}
          {places.map((place) => (
            <option key={place.id} value={place.id}>
              {"regionName" in place ? `${place.regionName} › ${place.name}` : place.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Seat title" id="seat-title" hint="Optional, shown beside the seat.">
        <Input
          id="seat-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Regional overseer"
          className="h-8 text-xs"
        />
      </Field>
      <div className="sm:col-span-2">
        <Button
          type="submit"
          size="sm"
          className="h-8 gap-1.5 text-[11px]"
          disabled={busy || !chosenStaff || !chosenPlace}
        >
          <Users className="h-3 w-3" aria-hidden /> Save seat
        </Button>
      </div>
    </form>
  );
}

/**
 * Handing a colleague a seat.
 *
 * The rungs on offer come from the asking person's own reach: a church seat may
 * pass on only a church seat, and a leader holding nothing is shown no form at
 * all rather than one that refuses. The sentence under the picker says how far
 * the seat reaches before the button is pressed, so nobody delegates blind.
 */
function DelegationForm({
  busy,
  actorLevel,
  colleagueStaff,
  districts,
  churches,
  onGrant,
}: {
  busy: boolean;
  actorLevel: OrgLevel | null;
  colleagueStaff: { id: string; email: string }[];
  districts: { id: string; name: string; churchCount: number }[];
  churches: { id: string; name: string }[];
  onGrant: (input: {
    targetStaffId: string;
    level: DelegationLevel;
    placeId: string;
    title?: string | null;
  }) => Promise<void>;
}) {
  const levels = grantableLevels(actorLevel);
  const [staffId, setStaffId] = useState("");
  const [level, setLevel] = useState<DelegationLevel>(levels[0] ?? "church");
  const [placeId, setPlaceId] = useState("");
  const [title, setTitle] = useState("");

  if (levels.length === 0) {
    return (
      <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
        Your account holds no seat yet, so there is nothing for you to delegate. A seat has to be
        granted to you first.
      </p>
    );
  }

  const chosenStaff = staffId || colleagueStaff[0]?.id || "";
  const places: { id: string; name: string; churchCount: number }[] =
    level === "district"
      ? districts
      : churches.map((church) => ({ ...church, churchCount: 1 }));
  const chosenPlace = placeId || places[0]?.id || "";
  const chosenMeta = places.find((place) => place.id === chosenPlace) ?? null;

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onGrant({
          targetStaffId: chosenStaff,
          level,
          placeId: chosenPlace,
          title,
        }).then(() => setTitle(""));
      }}
    >
      <Field label="Colleague" id="delegate-staff">
        <select
          id="delegate-staff"
          value={chosenStaff}
          onChange={(event) => setStaffId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {colleagueStaff.length === 0 && <option value="">No other staff yet</option>}
          {colleagueStaff.map((member) => (
            <option key={member.id} value={member.id}>
              {member.email}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Seat covers" id="delegate-level">
        <select
          id="delegate-level"
          value={level}
          onChange={(event) => {
            setLevel(event.target.value as DelegationLevel);
            setPlaceId("");
          }}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {levels.map((value) => (
            <option key={value} value={value}>
              {delegationLevelLabels[value]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Place" id="delegate-place">
        <select
          id="delegate-place"
          value={chosenPlace}
          onChange={(event) => setPlaceId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {places.length === 0 && <option value="">Nothing to choose yet</option>}
          {places.map((place) => (
            <option key={place.id} value={place.id}>
              {place.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Seat title" id="delegate-title" hint="Optional, shown beside the seat.">
        <Input
          id="delegate-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Branch administrator"
          className="h-8 text-xs"
        />
      </Field>
      <p className="sm:col-span-2 text-[11px] text-muted-foreground">
        {chosenMeta === null
          ? "Choose where this seat reaches."
          : `This seat reaches ${chosenMeta.churchCount} ${
              chosenMeta.churchCount === 1 ? "church" : "churches"
            }, and you can only delegate places you administer.`}
      </p>
      <div className="sm:col-span-2">
        <Button
          type="submit"
          size="sm"
          className="h-8 gap-1.5 text-[11px]"
          disabled={busy || !chosenStaff || !chosenPlace}
        >
          <ShieldCheck className="h-3 w-3" aria-hidden /> Grant seat
        </Button>
      </div>
    </form>
  );
}

/**
 * Organizations: who owns a church's records, and which governance model its
 * parent works under.
 *
 * Deliberately a separate workspace from the Region - District - Church directory
 * above: grouping says where a church is found, an organization says whose
 * records those are. Linking a church here moves one column and nothing else.
 */
function OrganizationsPanel({
  organizations,
  churches,
  canWrite,
  busy,
  focus,
  onFocus,
  onCreate,
  onLinkChurch,
  onSetHeadquarters,
  onSavePolicy,
  onOpenChurch,
  onUpdateOrganization,
  onBulkLink,
}: {
  organizations: OrganizationView[];
  churches: HierarchyPayload["churches"];
  canWrite: boolean;
  busy: boolean;
  focus: string | null;
  onFocus: (id: string | null) => void;
  onCreate: (input: { name: string; slug: string; governance: GovernanceModel }) => Promise<void>;
  onLinkChurch: (input: { churchId: string; organizationId: string | null }) => Promise<void>;
  onSetHeadquarters: (input: { organizationId: string; churchId: string | null }) => Promise<void>;
  onOpenChurch: (churchId: string) => void;
  onUpdateOrganization: (input: {
    organizationId: string;
    governance?: string;
    name?: string;
  }) => Promise<void>;
  onBulkLink: (input: { churchIds: string[]; organizationId: string }) => Promise<void>;
  onSavePolicy: (input: {
    organizationId: string;
    churchId: string | null;
    policyKey: string;
    state: PolicyState;
  }) => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [governance, setGovernance] = useState<GovernanceModel>("centralized");
  const [slugTouched, setSlugTouched] = useState(false);
  const [linked, setLinked] = useState<Record<string, string | null>>({});
  const [bulkDistrict, setBulkDistrict] = useState("");

  const slugValue = slugTouched ? slug : normalizeOrgSlug(name);
  const slugCheck = orgSlugVerdict(slugValue);
  const open = focus ? organizations.find((row) => row.id === focus) ?? null : null;

  // What this organization actually owns, and how each of those churches connects.
  // The list is filtered from the full directory rather than passed in already
  // filtered, because the picker below still needs every church to choose from.
  const owned = useMemo(
    () => (open ? ownedChurchesOf(open.id, churches) : []),
    [open, churches],
  );
  const organizationNames = useMemo(
    () => Object.fromEntries(organizations.map((row) => [row.id, row.name])),
    [organizations],
  );
  const facts = useMemo(
    () => organizationFacts({ headquartersChurchId: open?.headquartersChurchId ?? null, owned }),
    [open, owned],
  );

  // The districts that actually hold churches, so the bulk picker never offers one
  // that would link nothing.
  const districtNames = useMemo(
    () =>
      Array.from(
        new Set(churches.map((church) => (church.districtName ?? "").trim()).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b)),
    [churches],
  );
  const bulkPlan = useMemo(
    () =>
      bulkLinkPlan({
        organizationId: open?.id ?? "",
        candidates: bulkDistrict
          ? churches.filter((church) => (church.districtName ?? "").trim() === bulkDistrict)
          : [],
        organizationNames,
      }),
    [open, churches, bulkDistrict, organizationNames],
  );
  const linkable = useMemo(
    () => linkableChurchesOf({ organizationId: open?.id ?? "", churches, organizationNames }),
    [open, churches, organizationNames],
  );

  if (open) {
    return (
      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onFocus(null)}
              className="text-[10px] uppercase tracking-wide text-muted-foreground hover:underline"
            >
              Organizations
            </button>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm font-semibold">
              {open.name}
              {isArchivedStatus(open.status) && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                  Archived
                </span>
              )}
            </p>
            <p className="text-[11px] text-muted-foreground">{governanceSummary(open.governance)}</p>
            <p className="mt-1 text-[10px] text-muted-foreground">{facts.summary}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {!facts.hasMotherChurch && facts.churches > 0 && (
                <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700">
                  <AlertTriangle className="h-2.5 w-2.5" aria-hidden /> No mother church named
                </span>
              )}
              {facts.ungrouped > 0 && (
                <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  <Layers className="h-2.5 w-2.5" aria-hidden /> {facts.ungrouped} outside every district
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-start gap-2 text-right">
            <div className="flex flex-wrap gap-2">
              <Fact label="Churches" value={facts.churches} />
              <Fact label="People" value={facts.people.toLocaleString("en-PH")} />
            </div>
            {canWrite && (
              <label className="flex flex-col gap-1 text-left">
                <span className="text-[9px] uppercase tracking-wide text-muted-foreground">Model</span>
                <select
                  aria-label="Governance model"
                  className="h-7 rounded border border-border bg-background px-2 text-[11px]"
                  value={open.governance}
                  disabled={busy}
                  onChange={(event) =>
                    void onUpdateOrganization({ organizationId: open.id, governance: event.target.value })
                  }
                >
                  {governanceModels.map((model) => (
                    <option key={model} value={model}>
                      {governanceLabels[model]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        <div className="space-y-4 p-4">
          <div>
            <p className="mb-1.5 text-[11px] font-medium">
              Owned churches
              {owned.length > 0 && (
                <span className="ml-1.5 font-normal text-muted-foreground">
                  {owned.length} — only the churches whose records this organization holds
                </span>
              )}
            </p>
            {owned.length === 0 ? (
              <p className="rounded-md border border-dashed border-border px-3 py-4 text-[11px] text-muted-foreground">
                No churches yet. Link one from the directory below.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {owned.map((church) => {
                  const isHq = open.headquartersChurchId === church.churchId;
                  return (
                    <li key={church.churchId} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                          {isHq && <Crown className="h-3 w-3 text-emerald-600" aria-hidden />}
                          {church.name}
                          <Mono>{church.slug}</Mono>
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                          {connectionLines({
                            church,
                            organizationName: open.name,
                            isMotherChurch: isHq,
                          }).map((line) => (
                            <span key={line.label} className={line.warn ? "text-amber-700" : undefined}>
                              <span className="uppercase tracking-wide">{line.label}:</span> {line.value}
                            </span>
                          ))}
                          {(church.memberCount ?? 0) > 0 && (
                            <span>{(church.memberCount ?? 0).toLocaleString("en-PH")} people</span>
                          )}
                        </div>
                      </div>
                      {isHq && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">
                          Mother church
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 gap-1 text-[10px]"
                        disabled={busy}
                        onClick={() => onOpenChurch(church.churchId)}
                      >
                        Open <ArrowRight className="h-3 w-3" aria-hidden />
                      </Button>
                      {canWrite && !isHq && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px]"
                          disabled={busy}
                          onClick={() =>
                            void onSetHeadquarters({ organizationId: open.id, churchId: church.churchId })
                          }
                        >
                          Make mother church
                        </Button>
                      )}
                      {canWrite && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px]"
                          disabled={busy}
                          onClick={() => void onLinkChurch({ churchId: church.churchId, organizationId: null })}
                        >
                          Detach
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {canWrite && (
            <div className="rounded-md border border-border p-3">
              <p className="mb-2 text-[11px] font-medium">Link a church into this organization</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Church to link"
                  className="h-7 rounded border border-border bg-background px-2 text-[11px]"
                  value={linked[open.id] ?? ""}
                  onChange={(event) => setLinked((current) => ({ ...current, [open.id]: event.target.value }))}
                >
                  <option value="">Choose a church…</option>
                  {linkable.map((church) => (
                    <option key={church.churchId} value={church.churchId}>
                      {church.name}
                      {church.takesFromElsewhere ? ` — currently in ${church.ownedBy}` : ""}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 text-[11px]"
                  disabled={busy || !(linked[open.id] ?? "")}
                  onClick={() =>
                    void onLinkChurch({ churchId: linked[open.id] ?? "", organizationId: open.id })
                  }
                >
                  Link
                </Button>
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground">
                Linking moves ownership of the church&apos;s records. It never copies a member, gift or event,
                and detaching leaves the church standing exactly as it is.
              </p>
            </div>
          )}

          {canWrite && (
            <div className="rounded-md border border-border p-3">
              <p className="mb-1 flex items-center gap-1.5 text-[11px] font-medium">
                <Link2 className="h-3 w-3" aria-hidden /> Link a whole district at once
              </p>
              <p className="mb-2 text-[10px] text-muted-foreground">
                Grouping a network by hand is one press per church. This links every church in a
                district in one call, and says what changes hands before it does.
              </p>
              {districtNames.length === 0 ? (
                <p className="text-[10px] text-muted-foreground">
                  No church sits in a district yet. Place them in the directory above first.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label="District to link"
                    className="h-7 rounded border border-border bg-background px-2 text-[11px]"
                    value={bulkDistrict}
                    onChange={(event) => setBulkDistrict(event.target.value)}
                  >
                    <option value="">Choose a district…</option>
                    {districtNames.map((districtName) => (
                      <option key={districtName} value={districtName}>
                        {districtName}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 text-[11px]"
                    disabled={busy || bulkPlan.willLink.length === 0}
                    onClick={() =>
                      void onBulkLink({
                        churchIds: bulkPlan.willLink.map((church) => church.churchId),
                        organizationId: open.id,
                      })
                    }
                  >
                    {bulkPlan.willLink.length === 0
                      ? "Link district"
                      : `Link ${bulkPlan.willLink.length} ${bulkPlan.willLink.length === 1 ? "church" : "churches"}`}
                  </Button>
                </div>
              )}
              {bulkDistrict !== "" && (
                <p className="mt-2 flex items-start gap-1 text-[10px] text-muted-foreground">
                  {bulkPlan.fromElsewhere.length > 0 && (
                    <AlertTriangle className="mt-0.5 h-2.5 w-2.5 shrink-0 text-amber-600" aria-hidden />
                  )}
                  <span>{bulkPlan.sentence}</span>
                </p>
              )}
            </div>
          )}

          <PolicyPanel
            organizationId={open.id}
            governance={open.governance}
            churches={churches}
            canWrite={canWrite}
            busy={busy}
            onSave={(input) => onSavePolicy(input)}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <p className="text-[11px] font-medium">Organizations</p>
        {canWrite && !creating && (
          <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => setCreating(true)}>
            <Plus className="h-3 w-3" aria-hidden /> Add organization
          </Button>
        )}
      </div>

      {creating && canWrite && (
        <div className="space-y-2 border-b border-border bg-muted/30 p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground">Name</span>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Grace Network"
                className="h-7 text-[11px]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground">Address</span>
              <Input
                value={slugValue}
                onChange={(event) => {
                  setSlugTouched(true);
                  setSlug(event.target.value);
                }}
                placeholder="grace-network"
                className="h-7 text-[11px]"
              />
            </label>
          </div>
          {!slugCheck.ok && slugValue.trim() !== "" && (
            <p className="text-[10px] text-rose-600">{slugCheck.reason}</p>
          )}
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground">
              Governance model
            </span>
            <select
              aria-label="Governance model"
              className="h-7 w-full rounded border border-border bg-background px-2 text-[11px]"
              value={governance}
              onChange={(event) => setGovernance(event.target.value as GovernanceModel)}
            >
              {governanceModels.map((model) => (
                <option key={model} value={model}>
                  {governanceLabels[model]}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[10px] text-muted-foreground">
              {governanceDescriptions[governance]}
            </span>
          </label>
          <div className="flex gap-1.5">
            <Button
              type="button"
              size="sm"
              className="h-7 text-[11px]"
              disabled={busy || name.trim().length < 2 || !slugCheck.ok}
              onClick={() =>
                void onCreate({ name: name.trim(), slug: slugValue, governance }).then(() => {
                  setCreating(false);
                  setName("");
                  setSlug("");
                  setSlugTouched(false);
                  setGovernance("centralized");
                })
              }
            >
              Create organization
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-[11px]"
              onClick={() => setCreating(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      <div className="p-2">
        {organizations.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11px] text-muted-foreground">
            No organization yet. A church can run on its own, so this is not required.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {organizations.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => onFocus(row.id)}
                  className="flex w-full flex-wrap items-center gap-2 px-2 py-2 text-left hover:bg-muted/60"
                >
                  <Layers className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-medium">{row.name}</span>
                    <span className="block text-[10px] text-muted-foreground">
                      {governanceLabels[isGovernanceModel(row.governance) ? row.governance : "centralized"]}
                      {row.headquartersName ? ` · mother church ${row.headquartersName}` : ""}
                    </span>
                  </span>
                  {isArchivedStatus(row.status) && (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      Archived
                    </span>
                  )}
                  <span className="text-[10px] text-muted-foreground">
                    {row.churchCount} {row.churchCount === 1 ? "church" : "churches"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * The policy engine.
 *
 * Seven rules, each with three possible states, and the answer for a unit is
 * *resolved* rather than stored: the organization's own choice and the unit's
 * choice are read together, and `resolvePolicy` says which one actually binds.
 * That is why this panel shows both columns -- a leader needs to see that their
 * unit inherits a rule, not just what the rule says.
 *
 * Nothing here changes what a church can do today. The tables start empty, and
 * an unset rule reads as "neither side has set a rule for this".
 */
function PolicyPanel({
  organizationId,
  governance,
  churches,
  canWrite,
  busy,
  onSave,
}: {
  organizationId: string;
  governance: string;
  churches: HierarchyPayload["churches"];
  canWrite: boolean;
  busy: boolean;
  onSave: (input: {
    organizationId: string;
    churchId: string | null;
    policyKey: string;
    state: PolicyState;
  }) => Promise<void>;
}) {
  const [unitId, setUnitId] = useState<string | null>(null);
  const [payload, setPayload] = useState<PoliciesPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    loadPoliciesFn({ organizationId, churchId: unitId })
      .then((next) => {
        if (live) setPayload(next);
      })
      .catch((failure: unknown) => {
        if (live) setError(failure instanceof Error ? failure.message : "Could not read the rules.");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [organizationId, unitId]);

  /** Re-read after a write without rebuilding the whole page. */
  async function save(policyKey: string, state: PolicyState) {
    await onSave({ organizationId, churchId: unitId, policyKey, state });
    try {
      setPayload(await loadPoliciesFn({ organizationId, churchId: unitId }));
    } catch {
      /* the reload above already reports a real failure */
    }
  }

  const owned = churches.filter((church) => church.organizationId === organizationId);
  const unit = unitId ? owned.find((church) => church.churchId === unitId) ?? null : null;

  return (
    <div className="rounded-md border border-border p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-medium">Policy</p>
        <select
          aria-label="Policy applies to"
          className="h-7 rounded border border-border bg-background px-2 text-[11px]"
          value={unitId ?? ""}
          onChange={(event) => setUnitId(event.target.value || null)}
        >
          <option value="">The whole organization</option>
          {owned.map((church) => (
            <option key={church.churchId} value={church.churchId}>
              {church.name}
            </option>
          ))}
        </select>
      </div>

      {error !== "" && <p className="mb-2 text-[10px] text-rose-600">{error}</p>}
      {loading && payload === null && (
        <p className="text-[11px] text-muted-foreground">Reading the rules…</p>
      )}

      {payload && payload.editable === false && unitId && (
        <p className="mb-2 rounded border border-border bg-muted/40 px-2 py-1.5 text-[10px] text-muted-foreground">
          {payload.editableReason}
        </p>
      )}

      {payload && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="py-1.5 pr-2 font-medium">Rule</th>
                <th className="py-1.5 pr-2 font-medium">Organization</th>
                <th className="py-1.5 pr-2 font-medium">{unit ? unit.name : "In force now"}</th>
              </tr>
            </thead>
            <tbody>
              {payload.policies.map((policy) => {
                const state = policy.localState ?? policy.parentState;
                const canEditHere = canWrite && (unitId === null || payload.editable);
                return (
                  <tr key={policy.key} className="border-b border-border/60 align-top">
                    <td className="py-1.5 pr-2">
                      <p className="font-medium">{policy.label}</p>
                      <p className="text-[10px] text-muted-foreground">{policy.description}</p>
                    </td>
                    <td className="py-1.5 pr-2 text-muted-foreground">
                      {policy.parentState
                        ? policy.parentState.charAt(0).toUpperCase() + policy.parentState.slice(1)
                        : "Not set"}
                    </td>
                    <td className="py-1.5 pr-2">
                      {canEditHere ? (
                        <select
                          aria-label={`Rule for ${policy.label}`}
                          className="h-7 rounded border border-border bg-background px-2 text-[11px]"
                          value={state ?? "inherited"}
                          disabled={busy}
                          onChange={(event) => void save(policy.key, event.target.value as PolicyState)}
                        >
                          {policyStates.map((value) => (
                            <option key={value} value={value}>
                              {policyStateLabels[value]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-medium">{policy.effectiveLabel}</span>
                      )}
                      <p
                        className={policy.overruled ? "text-[10px] text-rose-600" : "text-[10px] text-muted-foreground"}
                      >
                        {policy.note}
                      </p>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
