import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  GitBranch,
  Layers,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, MetaPill, Mono, Panel, PageHeader, RowAction } from "@/components/dev/dev-ui";
import { platformStaffQuery } from "@/lib/platform-staff-query";
import {
  churchRelationshipTypes,
  groupPlacementsByRegion,
  orgLevelLabels,
  orgLevels,
  relationshipTypeLabels,
  type ChurchRelationshipType,
  type OrgLevel,
} from "./organization-directory";
import type {
  ChurchRelationshipView,
  OrganizationalSeatView,
  StaffReach,
} from "./organization.server";
import {
  createDistrictFn,
  createRegionFn,
  createRelationshipFn,
  endRelationshipFn,
  loadHierarchyFn,
  loadReachFn,
  loadRelationshipsFn,
  loadSeatsFn,
  placeChurchFn,
  revokeSeatFn,
  saveSeatFn,
  type HierarchyPayload,
} from "./organization.functions";

// Console → Organization.
//
// Two different jobs sit on one screen, and the separation matters:
//   - Grouping: Region → District → Church, and which church planted which. This
//     decides who may *find* a church in the console.
//   - Seats: which staff member's reach is narrowed to one place. With no seat a
//     platform owner or admin keeps the whole platform, as before.
//
// Neither job opens a church's records. A region leader administers the churches
// below them; reading a member's giving or pastoral note still needs that church's
// own role, which the rules file enforces (`hierarchyRecordAccess`).

export function OrganizationSection({ canWrite }: { canWrite: boolean }) {
  const [hierarchy, setHierarchy] = useState<HierarchyPayload | null>(null);
  const [relationships, setRelationships] = useState<ChurchRelationshipView[]>([]);
  const [seats, setSeats] = useState<OrganizationalSeatView[]>([]);
  const [reach, setReach] = useState<StaffReach | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
  }

  useEffect(() => {
    void reload();
  }, []);

  /** Every write goes through one wrapper, so a refusal reads as a sentence. */
  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(done);
      await reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  const tree = useMemo(
    () => groupPlacementsByRegion(hierarchy?.churches ?? []),
    [hierarchy],
  );
  const districts = useMemo(
    () =>
      (hierarchy?.regions ?? []).flatMap((region) =>
        (region.districts ?? []).map((district) => ({ ...district, regionName: region.name })),
      ),
    [hierarchy],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Organization"
        description="Group churches into districts and regions, record which church planted which, and narrow a staff member's reach to one place. Grouping decides where a church is found — never what may be read inside it."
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

      <Panel
        title="What you reach"
        description="Your own seats, resolved live. No seat means the whole platform, which is how the console already behaves."
      >
        {reach === null ? (
          <p className="text-[11px] text-muted-foreground">Loading your reach…</p>
        ) : (
          <div className="space-y-2 text-[11px]">
            <p>
              <span className="font-medium">{reach.visibleChurchIds.length}</span>{" "}
              {reach.visibleChurchIds.length === 1 ? "church" : "churches"} visible to you.
            </p>
            {reach.seats.length === 0 ? (
              <p className="text-muted-foreground">
                You hold no narrowing seat, so you reach every church. Adding a seat below
                limits a staff member to that place only.
              </p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {reach.seats.map((seat, index) => (
                  <li key={`${seat.level}-${index}`}>
                    <MetaPill>{orgLevelLabels[seat.level]}</MetaPill>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Panel>

      <Panel
        title="Region → District → Church"
        description="A church reaches a region through its district, so a church with no district sits outside every region until it is placed."
      >
        <div className="space-y-3">
          <HierarchyTreeView tree={tree} />
          {canWrite && hierarchy && (
            <>
              <RegionForm
                busy={busy}
                onCreate={(input) => run(() => createRegionFn(input), `Region ${input.name} added.`)}
              />
              <DistrictForm
                busy={busy}
                regions={hierarchy.regions}
                onCreate={(input) =>
                  run(() => createDistrictFn(input), `District ${input.name} added.`)
                }
              />
              <PlacementForm
                busy={busy}
                churches={hierarchy.churches}
                districts={districts}
                onPlace={(input) =>
                  run(
                    () => placeChurchFn(input),
                    input.districtId ? "Church placed." : "Church removed from its district.",
                  )
                }
              />
            </>
          )}
        </div>
      </Panel>

      <Panel
        title="Church relationships"
        description="Mother and daughter churches, church plants, partners. Both churches stay separate tenants, and either may sit in another district or region."
      >
        <div className="space-y-3">
          {relationships.length === 0 ? (
            <EmptyState
              icon={GitBranch}
              title="No relationship recorded"
              text="A daughter church keeps its own members, giving and administrators. Nothing here moves records between churches."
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
            <RelationshipForm busy={busy} churches={hierarchy.churches} onCreate={(input) =>
              run(() => createRelationshipFn(input), "Relationship recorded.")
            } />
          )}
        </div>
      </Panel>

      <Panel
        title="Staff seats"
        description="Narrow a staff member's reach to one region, district or church. A seat covers places, not records."
      >
        <div className="space-y-3">
          {seats.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No narrowing seat"
              text="Every platform staff member currently reaches every church, which is the console's original behaviour."
            />
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {seats.map((seat) => (
                <li key={seat.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium">{seat.staffEmail}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <MetaPill>{orgLevelLabels[seat.level]}</MetaPill>
                      <span>{seat.placeName ?? "No place named"}</span>
                      <MetaPill>{seat.status}</MetaPill>
                      {seat.title && <span>{seat.title}</span>}
                    </p>
                  </div>
                  {canWrite && seat.status === "active" && (
                    <RowAction
                      disabled={busy}
                      onClick={() =>
                        run(() => revokeSeatFn({ id: seat.id }), "Seat revoked.")
                      }
                    >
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
              staff={(staff.data ?? []).map((member) => ({
                id: member.id,
                email: member.email,
              }))}
              regions={(hierarchy?.regions ?? []).map((region) => ({
                id: region.id,
                name: region.name,
              }))}
              districts={districts}
              churches={(hierarchy?.churches ?? []).map((church) => ({
                id: church.churchId,
                name: church.name,
              }))}
              onSave={(input) => run(() => saveSeatFn(input), "Seat saved.")}
            />
          )}
        </div>
      </Panel>
    </div>
  );
}

function HierarchyTreeView({
  tree,
}: {
  tree: ReturnType<typeof groupPlacementsByRegion>;
}) {
  if (tree.regions.length === 0 && tree.unplaced.length === 0) {
    return (
      <EmptyState
        icon={Layers}
        title="No church placed yet"
        text="Add a region, then a district inside it, then place a church. Until then every church stays independent and ungrouped."
      />
    );
  }

  return (
    <div className="space-y-3">
      {tree.regions.map((region) => (
        <div key={region.id} className="rounded-md border border-border">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-1.5">
            <p className="text-[11px] font-semibold">{region.name}</p>
            <span className="text-[10px] text-muted-foreground">
              {region.churchCount} {region.churchCount === 1 ? "church" : "churches"}
            </span>
          </div>
          <ul className="space-y-2 p-3">
            {region.districts.map((district) => (
              <li key={district.id}>
                <p className="text-[11px] font-medium">{district.name}</p>
                {district.churches.length === 0 ? (
                  <p className="mt-0.5 text-[10px] text-muted-foreground">No church yet.</p>
                ) : (
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {district.churches.map((church) => (
                      <li key={church.churchId}>
                        <MetaPill>{church.name}</MetaPill>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {tree.unplaced.length > 0 && (
        <div className="rounded-md border border-dashed border-border px-3 py-2">
          <p className="text-[11px] font-medium">In no district yet</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {tree.unplaced.map((church) => (
              <li key={church.churchId}>
                <MetaPill>{church.name}</MetaPill>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function RegionForm({
  busy,
  onCreate,
}: {
  busy: boolean;
  onCreate: (input: { name: string; countryCode: string | null }) => Promise<void>;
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
      <Button type="submit" size="sm" className="h-8 gap-1.5 text-[11px]" disabled={busy || !name.trim()}>
        <Plus className="h-3 w-3" aria-hidden /> Add
      </Button>
    </form>
  );
}

function DistrictForm({
  busy,
  regions,
  onCreate,
}: {
  busy: boolean;
  regions: { id: string; name: string }[];
  onCreate: (input: { regionId: string; name: string }) => Promise<void>;
}) {
  const [regionId, setRegionId] = useState("");
  const [name, setName] = useState("");
  const chosen = regionId || regions[0]?.id || "";

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        void onCreate({ regionId: chosen, name: name.trim() }).then(() => setName(""));
      }}
    >
      <Field label="Region" id="district-region">
        <select
          id="district-region"
          value={chosen}
          onChange={(event) => setRegionId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {regions.length === 0 && <option value="">Add a region first</option>}
          {regions.map((region) => (
            <option key={region.id} value={region.id}>
              {region.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="New district" id="district-name">
        <Input
          id="district-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="District 1"
          className="h-8 text-xs"
        />
      </Field>
      <Button
        type="submit"
        size="sm"
        className="h-8 gap-1.5 text-[11px]"
        disabled={busy || !name.trim() || !chosen}
      >
        <Plus className="h-3 w-3" aria-hidden /> Add
      </Button>
    </form>
  );
}

function PlacementForm({
  busy,
  churches,
  districts,
  onPlace,
}: {
  busy: boolean;
  churches: { churchId: string; name: string }[];
  districts: { id: string; name: string; regionName: string }[];
  onPlace: (input: { churchId: string; districtId: string | null }) => Promise<void>;
}) {
  const [churchId, setChurchId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const chosen = churchId || churches[0]?.churchId || "";

  return (
    <form
      className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        void onPlace({ churchId: chosen, districtId: districtId || null });
      }}
    >
      <Field label="Church" id="place-church">
        <select
          id="place-church"
          value={chosen}
          onChange={(event) => setChurchId(event.target.value)}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {churches.length === 0 && <option value="">No church yet</option>}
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
        hint="Leaving this empty keeps the church ungrouped. Its records are untouched either way."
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
      <Button
        type="submit"
        size="sm"
        className="h-8 gap-1.5 text-[11px]"
        disabled={busy || !chosen}
      >
        <Building2 className="h-3 w-3" aria-hidden /> Place
      </Button>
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
