import { and, asc, desc, eq, inArray, isNotNull, like, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import {
  auditLogs,
  churchMembers,
  churchRelationships,
  churches,
  districts,
  organizationalMemberships,
  organizationalPolicies,
  organizations,
  platformUsers,
  policyVersions,
  regions,
} from "@/lib/schema";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  archiveVerdict,
  canSeeChurch,
  churchRelationshipTypes,
  isArchivedStatus,
  isChurchRelationshipType,
  isGovernanceModel,
  isOrgLevel,
  isPlaceStatus,
  normalizeOrgSlug,
  orgScopeVerdict,
  orgSlugVerdict,
  isPolicyKey,
  isPolicyState,
  policyEditable,
  policyKeyDescriptions,
  policyKeyLabels,
  policyKeys,
  policyStateLabels,
  resolvePolicy,
  relationshipTypeLabels,
  relationshipVerdict,
  type ChurchPlacement,
  type ChurchRelationshipType,
  type OrgLevel,
  type OrgScope,
  type PlaceStatus,
  type RelationshipLink,
} from "./organization-directory";
import { delegationVerdict, type DelegationLevel } from "./delegation-directory";

// Server-only work for the organizational hierarchy.
//
// The rules live in `organization-directory.ts`; this file is the part that
// touches Turso. Two invariants hold throughout:
//   - grouping never moves data. A church keeps its members, gifts and events
//     when it joins a district, changes district, or leaves one;
//   - nothing here deletes a church. Ending a relationship or clearing a district
//     leaves both churches standing.

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

function now(): string {
  return new Date().toISOString();
}

/**
 * The audit actor, present only when there is one.
 *
 * `exactOptionalPropertyTypes` refuses an explicit `undefined`, so the field is
 * spread in rather than set to `undefined` — an audit row written from a script
 * simply has no actor, which is different from an empty one.
 */
function auditActor(actor: string | undefined): { actor?: string } {
  return actor ? { actor } : {};
}

export type ChurchPlacementRow = ChurchPlacement & {
  name: string;
  slug: string;
  status: string;
  districtName: string | null;
  districtStatus: string | null;
  regionName: string | null;
  regionId: string | null;
  districtId: string | null;
  /** Live member roll size, so a district can show what it actually holds. */
  memberCount: number;
  /** The organization that owns this church's records, if any. */
  organizationId: string | null;
};

export type RegionWithDistricts = {
  id: string;
  name: string;
  description: string | null;
  countryCode: string | null;
  status: string;
  districts: { id: string; name: string; description: string | null; status: string; churchCount: number }[];
  churchCount: number;
};

/** Every church with where it sits, for the console's directory view. */
export async function listChurchPlacements(): Promise<ChurchPlacementRow[]> {
  const db = await getDb();
  const rows = await db
    .select({
      churchId: churches.id,
      name: churches.name,
      slug: churches.slug,
      status: churches.status,
      districtId: churches.districtId,
      districtName: districts.name,
      districtStatus: districts.status,
      regionId: districts.regionId,
      regionName: regions.name,
      organizationId: churches.organizationId,
    })
    .from(churches)
    .leftJoin(districts, eq(churches.districtId, districts.id))
    .leftJoin(regions, eq(districts.regionId, regions.id))
    .orderBy(asc(churches.name));

  // One grouped count per church, rather than a count per row: the directory
  // draws hundreds of churches and must not turn into hundreds of queries.
  const counts = await db
    .select({
      churchId: churchMembers.churchId,
      total: sql<number>`count(*)`,
    })
    .from(churchMembers)
    .groupBy(churchMembers.churchId);
  const members = new Map(counts.map((row) => [row.churchId, Number(row.total)]));

  return rows.map((row) => ({
    churchId: row.churchId,
    name: row.name,
    slug: row.slug,
    status: row.status,
    districtId: row.districtId ?? null,
    districtName: row.districtName ?? null,
    districtStatus: row.districtStatus ?? null,
    regionId: row.regionId ?? null,
    regionName: row.regionName ?? null,
    memberCount: members.get(row.churchId) ?? 0,
    organizationId: row.organizationId ?? null,
  }));
}

/** Regions with their districts and how many churches sit in each. */
export async function listRegions(): Promise<RegionWithDistricts[]> {
  const db = await getDb();
  const [regionRows, districtRows, placements] = await Promise.all([
    db.select().from(regions).orderBy(asc(regions.name)),
    db.select().from(districts).orderBy(asc(districts.name)),
    listChurchPlacements(),
  ]);

  return regionRows.map((region) => {
    const mine = districtRows.filter((district) => district.regionId === region.id);
    return {
      id: region.id,
      name: region.name,
      description: region.description,
      countryCode: region.countryCode,
      status: region.status,
      districts: mine.map((district) => ({
        id: district.id,
        name: district.name,
        description: district.description,
        status: district.status,
        churchCount: placements.filter((church) => church.districtId === district.id).length,
      })),
      churchCount: placements.filter((church) => church.regionId === region.id).length,
    };
  });
}

/** A region's name identifies it, so a second region with the same name is refused. */
export async function createRegion(input: {
  name: string;
  description?: string | null;
  countryCode?: string | null;
  actor?: string;
}): Promise<RegionWithDistricts> {
  const name = input.name.trim();
  const db = await getDb();
  const clash = await db.select({ id: regions.id }).from(regions).where(eq(regions.name, name)).limit(1);
  if (clash.length > 0) {
    throw new Error("A region with that name already exists. Choose another name.");
  }

  const id = newId("rgn");
  await db.insert(regions).values({
    id,
    name,
    description: input.description?.trim() || null,
    countryCode: input.countryCode?.trim().toUpperCase() || null,
    updatedAt: now(),
  });
  await writeAudit({
    action: "create",
    entity: "regions",
    entityId: id,
    ...auditActor(input.actor),
    summary: `Created region ${name}.`,
    after: { name, description: input.description ?? null, countryCode: input.countryCode ?? null },
  });

  const created = (await listRegions()).find((region) => region.id === id);
  if (!created) throw new Error("That region was not found after it was created.");
  return created;
}

/** Two districts inside one region cannot share a name. */
export async function createDistrict(input: {
  regionId: string;
  name: string;
  description?: string | null;
  actor?: string;
}): Promise<{ id: string; regionId: string; name: string }> {
  const name = input.name.trim();
  const db = await getDb();
  const region = await db
    .select({ id: regions.id })
    .from(regions)
    .where(eq(regions.id, input.regionId))
    .limit(1);
  if (region.length === 0) throw new Error("That region was not found.");

  const clash = await db
    .select({ id: districts.id })
    .from(districts)
    .where(and(eq(districts.regionId, input.regionId), eq(districts.name, name)))
    .limit(1);
  if (clash.length > 0) {
    throw new Error("That district already exists in this region. Choose another name.");
  }

  const id = newId("dst");
  await db.insert(districts).values({
    id,
    regionId: input.regionId,
    name,
    description: input.description?.trim() || null,
    updatedAt: now(),
  });
  await writeAudit({
    action: "create",
    entity: "districts",
    entityId: id,
    ...auditActor(input.actor),
    summary: `Created district ${name}.`,
    after: { regionId: input.regionId, name },
  });
  return { id, regionId: input.regionId, name };
}

/**
 * Put a church in a district, move it, or clear it (`districtId: null`).
 *
 * Only the church row is touched: its members, ministries, money, attendance and
 * certificates are never read, copied or moved. A district that no longer suits a
 * church is cleared, never replaced by deleting the church.
 */
export async function setChurchDistrict(input: {
  churchId: string;
  districtId: string | null;
  actor?: string;
}): Promise<{ churchId: string; districtId: string | null }> {
  const db = await getDb();
  const found = await db
    .select({ id: churches.id, name: churches.name, districtId: churches.districtId })
    .from(churches)
    .where(eq(churches.id, input.churchId))
    .limit(1);
  const current = found[0];
  if (!current) throw new Error("That church was not found.");

  if (input.districtId) {
    const district = await db
      .select({ id: districts.id })
      .from(districts)
      .where(eq(districts.id, input.districtId))
      .limit(1);
    if (district.length === 0) throw new Error("That district was not found.");
  }

  await db
    .update(churches)
    .set({ districtId: input.districtId, updatedAt: now() })
    .where(eq(churches.id, input.churchId));

  await writeAudit({
    action: "update",
    entity: "churches",
    entityId: input.churchId,
    churchId: input.churchId,
    ...auditActor(input.actor),
    summary: input.districtId
      ? `Moved ${current.name} into a district.`
      : `Took ${current.name} out of its district.`,
    before: { districtId: current.districtId ?? null },
    after: { districtId: input.districtId },
  });
  return { churchId: input.churchId, districtId: input.districtId };
}

export type PlaceStatusResult = {
  id: string;
  level: "region" | "district";
  name: string;
  status: PlaceStatus;
};

/**
 * Archive or restore a region or district. Nothing is ever deleted.
 *
 * Retiring a place is a status change, not a removal: the row keeps its id, so a
 * dissolved district can be brought back later and its churches keep their parish.
 * Archiving refuses while live work still sits inside — a district holding
 * churches, or a region holding running districts — because those churches would
 * silently drop out of the directory while still holding members and money.
 */
export async function setPlaceStatus(input: {
  id: string;
  level: "region" | "district";
  status: string;
  actor?: string;
}): Promise<{ ok: true; place: PlaceStatusResult } | { ok: false; reason: string }> {
  if (!isPlaceStatus(input.status)) return { ok: false, reason: "Choose active or archived." };
  const db = await getDb();

  if (input.level === "region") {
    const found = await db
      .select({ id: regions.id, name: regions.name, status: regions.status })
      .from(regions)
      .where(eq(regions.id, input.id))
      .limit(1);
    const current = found[0];
    if (!current) return { ok: false, reason: "That region was not found." };

    const live = await db
      .select({ id: districts.id })
      .from(districts)
      .where(and(eq(districts.regionId, current.id), eq(districts.status, "active")));

    const verdict = archiveVerdict({
      level: "region",
      status: input.status,
      liveDistrictCount: live.length,
    });
    if (!verdict.ok) return verdict;

    await db.update(regions).set({ status: input.status, updatedAt: now() }).where(eq(regions.id, current.id));
    await writeAudit({
      action: "update",
      entity: "regions",
      entityId: current.id,
      ...auditActor(input.actor),
      summary:
        input.status === "archived"
          ? `Archived region ${current.name}. Nothing inside it was deleted.`
          : `Restored region ${current.name}.`,
      before: { status: current.status },
      after: { status: input.status },
    });
    return { ok: true, place: { id: current.id, level: "region", name: current.name, status: input.status } };
  }

  const found = await db
    .select({ id: districts.id, name: districts.name, status: districts.status, regionId: districts.regionId })
    .from(districts)
    .where(eq(districts.id, input.id))
    .limit(1);
  const current = found[0];
  if (!current) return { ok: false, reason: "That district was not found." };

  const inside = await db
    .select({ id: churches.id })
    .from(churches)
    .where(eq(churches.districtId, current.id));

  const verdict = archiveVerdict({
    level: "district",
    status: input.status,
    churchCount: inside.length,
  });
  if (!verdict.ok) return verdict;

  await db.update(districts).set({ status: input.status, updatedAt: now() }).where(eq(districts.id, current.id));
  await writeAudit({
    action: "update",
    entity: "districts",
    entityId: current.id,
    ...auditActor(input.actor),
    summary:
      input.status === "archived"
        ? `Archived district ${current.name}. Nothing inside it was deleted.`
        : `Restored district ${current.name}.`,
    before: { status: current.status, regionId: current.regionId },
    after: { status: input.status },
  });
  return { ok: true, place: { id: current.id, level: "district", name: current.name, status: input.status } };
}

export type PlaceHistoryEntry = {
  id: string;
  actor: string | null;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
  createdAt: string;
};

/**
 * What has happened to one place, newest first.
 *
 * A place's history is not only rows whose `entityId` is that place: moving a
 * church into a district logs the *church*, with the district in the before and
 * after snapshots. Both are searched, so a district's history shows what arrived
 * and what left instead of looking untouched while churches came and went.
 */
export async function listPlaceHistory(input: {
  id: string;
  limit?: number;
}): Promise<PlaceHistoryEntry[]> {
  const db = await getDb();
  const needle = `%${input.id}%`;
  const rows = await db
    .select()
    .from(auditLogs)
    .where(
      or(
        eq(auditLogs.entityId, input.id),
        like(auditLogs.beforeJson, needle),
        like(auditLogs.afterJson, needle),
      ),
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(input.limit ?? 50);

  return rows.map((row) => ({
    id: row.id,
    actor: row.actor,
    action: row.action,
    entity: row.entity,
    entityId: row.entityId,
    summary: row.summary,
    createdAt: row.createdAt,
  }));
}

export type ChurchRelationshipView = {
  id: string;
  parentChurchId: string;
  parentName: string;
  childChurchId: string;
  childName: string;
  type: ChurchRelationshipType;
  typeLabel: string;
  status: string;
  notes: string | null;
  endedAt: string | null;
};

/** Every recorded bond, with both churches named. */
export async function listChurchRelationships(): Promise<ChurchRelationshipView[]> {
  const db = await getDb();
  const [rows, churchRows] = await Promise.all([
    db.select().from(churchRelationships).orderBy(asc(churchRelationships.createdAt)),
    db.select({ id: churches.id, name: churches.name }).from(churches),
  ]);
  const names = new Map(churchRows.map((church) => [church.id, church.name]));
  return rows.map((row) => {
    const type: ChurchRelationshipType = isChurchRelationshipType(row.relationshipType)
      ? row.relationshipType
      : "affiliated";
    return {
      id: row.id,
      parentChurchId: row.parentChurchId,
      parentName: names.get(row.parentChurchId) ?? "Removed church",
      childChurchId: row.childChurchId,
      childName: names.get(row.childChurchId) ?? "Removed church",
      type,
      typeLabel: relationshipTypeLabels[type],
      status: row.status,
      notes: row.notes,
      endedAt: row.endedAt,
    };
  });
}

/**
 * Record a relationship between two churches.
 *
 * The rules are checked against every live bond, not only this pair, so a circle
 * that runs through a third church is caught. A refusal is returned as a sentence
 * rather than thrown, because "that would run in a circle" is an answer a person
 * acts on, not a server fault.
 */
export async function createChurchRelationship(input: {
  parentChurchId: string;
  childChurchId: string;
  type: string;
  notes?: string | null;
  actor?: string;
}): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!isChurchRelationshipType(input.type)) {
    return {
      ok: false,
      reason: `Choose one of: ${churchRelationshipTypes
        .map((type) => relationshipTypeLabels[type])
        .join(", ")}.`,
    };
  }

  const db = await getDb();
  const ids = [input.parentChurchId, input.childChurchId];
  const found = await db
    .select({ id: churches.id })
    .from(churches)
    .where(inArray(churches.id, ids));
  const known = new Set(found.map((row) => row.id));
  const missing = ids.find((id) => !known.has(id));
  if (missing) return { ok: false, reason: "One of those churches was not found." };

  const live = await db
    .select({
      parentChurchId: churchRelationships.parentChurchId,
      childChurchId: churchRelationships.childChurchId,
      relationshipType: churchRelationships.relationshipType,
    })
    .from(churchRelationships)
    .where(eq(churchRelationships.status, "active"));

  const existing: RelationshipLink[] = live
    .filter((row) => isChurchRelationshipType(row.relationshipType))
    .map((row) => ({
      parentChurchId: row.parentChurchId,
      childChurchId: row.childChurchId,
      type: row.relationshipType as ChurchRelationshipType,
    }));

  const verdict = relationshipVerdict({
    parentChurchId: input.parentChurchId,
    childChurchId: input.childChurchId,
    type: input.type,
    existing,
  });
  if (!verdict.ok) return verdict;

  const id = newId("rel");
  await db.insert(churchRelationships).values({
    id,
    parentChurchId: input.parentChurchId,
    childChurchId: input.childChurchId,
    relationshipType: input.type,
    notes: input.notes?.trim() || null,
    createdBy: input.actor ?? null,
    updatedAt: now(),
  });
  await writeAudit({
    action: "create",
    entity: "church_relationships",
    entityId: id,
    ...auditActor(input.actor),
    summary: `Recorded ${relationshipTypeLabels[input.type]}.`,
    after: {
      parentChurchId: input.parentChurchId,
      childChurchId: input.childChurchId,
      type: input.type,
    },
  });
  return { ok: true, id };
}

/**
 * End a relationship. History stays; neither church is touched.
 *
 * A bond recorded by mistake is ended the same way, because "ended" and "never
 * existed" must not be told apart by a later reader of the audit trail.
 */
export async function endChurchRelationship(input: {
  id: string;
  actor?: string;
}): Promise<{ id: string; status: "ended" }> {
  const db = await getDb();
  const found = await db
    .select()
    .from(churchRelationships)
    .where(eq(churchRelationships.id, input.id))
    .limit(1);
  const current = found[0];
  if (!current) throw new Error("That relationship was not found.");
  if (current.status === "ended") return { id: current.id, status: "ended" };

  const stamp = now();
  await db
    .update(churchRelationships)
    .set({ status: "ended", endedAt: stamp, updatedAt: stamp })
    .where(eq(churchRelationships.id, input.id));

  await writeAudit({
    action: "update",
    entity: "church_relationships",
    entityId: current.id,
    ...auditActor(input.actor),
    summary: "Ended a church relationship.",
    before: { status: current.status },
    after: { status: "ended", endedAt: stamp },
  });
  return { id: current.id, status: "ended" };
}

export type OrganizationalSeatView = {
  id: string;
  staffId: string;
  staffEmail: string;
  level: OrgLevel;
  regionId: string | null;
  districtId: string | null;
  churchId: string | null;
  placeName: string | null;
  title: string | null;
  status: string;
};

/** Every seat that narrows a staff member's reach, with the place named. */
export async function listOrganizationalSeats(): Promise<OrganizationalSeatView[]> {
  const db = await getDb();
  const [rows, staffRows, regionRows, districtRows, churchRows] = await Promise.all([
    db.select().from(organizationalMemberships).orderBy(asc(organizationalMemberships.createdAt)),
    db.select({ id: platformUsers.id, email: platformUsers.email }).from(platformUsers),
    db.select({ id: regions.id, name: regions.name }).from(regions),
    db.select({ id: districts.id, name: districts.name }).from(districts),
    db.select({ id: churches.id, name: churches.name }).from(churches),
  ]);
  const staff = new Map(staffRows.map((row) => [row.id, row.email]));
  const places = new Map<string, string>([
    ...regionRows.map((row) => [row.id, row.name] as const),
    ...districtRows.map((row) => [row.id, row.name] as const),
    ...churchRows.map((row) => [row.id, row.name] as const),
  ]);

  return rows.map((row) => ({
    id: row.id,
    staffId: row.staffId,
    staffEmail: staff.get(row.staffId) ?? "Removed staff member",
    level: isOrgLevel(row.level) ? row.level : "platform",
    regionId: row.regionId,
    districtId: row.districtId,
    churchId: row.churchId,
    placeName:
      places.get(row.regionId ?? "") ??
      places.get(row.districtId ?? "") ??
      places.get(row.churchId ?? "") ??
      null,
    title: row.title,
    status: row.status,
  }));
}

/**
 * Grant one staff member's reach.
 *
 * A malformed seat — a region level naming a district — is refused before
 * anything is written, because a seat pointing at the wrong rung would silently
 * reach the wrong churches. Granting the same place twice returns the seat that
 * already covers it instead of writing a duplicate row.
 */
export async function saveOrganizationalSeat(input: {
  staffId: string;
  level: string;
  regionId?: string | null;
  districtId?: string | null;
  churchId?: string | null;
  title?: string | null;
  actor?: string;
}): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  if (!isOrgLevel(input.level)) return { ok: false, reason: "Choose a level for this seat." };

  const scope: OrgScope = {
    level: input.level,
    regionId: input.regionId?.trim() || null,
    districtId: input.districtId?.trim() || null,
    churchId: input.churchId?.trim() || null,
  };
  const verdict = orgScopeVerdict(scope);
  if (!verdict.ok) return verdict;

  const db = await getDb();
  const staff = await db
    .select({ id: platformUsers.id })
    .from(platformUsers)
    .where(eq(platformUsers.id, input.staffId))
    .limit(1);
  if (staff.length === 0) return { ok: false, reason: "That staff member was not found." };

  if (scope.regionId) {
    const place = await db
      .select({ id: regions.id })
      .from(regions)
      .where(eq(regions.id, scope.regionId))
      .limit(1);
    if (place.length === 0) return { ok: false, reason: "That region was not found." };
  }
  if (scope.districtId) {
    const place = await db
      .select({ id: districts.id })
      .from(districts)
      .where(eq(districts.id, scope.districtId))
      .limit(1);
    if (place.length === 0) return { ok: false, reason: "That district was not found." };
  }
  if (scope.churchId) {
    const place = await db
      .select({ id: churches.id })
      .from(churches)
      .where(eq(churches.id, scope.churchId))
      .limit(1);
    if (place.length === 0) return { ok: false, reason: "That church was not found." };
  }

  const seats = await listOrganizationalSeats();
  const already = seats.find(
    (seat) =>
      seat.staffId === input.staffId &&
      seat.status === "active" &&
      seat.level === scope.level &&
      (seat.regionId ?? null) === scope.regionId &&
      (seat.districtId ?? null) === scope.districtId &&
      (seat.churchId ?? null) === scope.churchId,
  );
  if (already) return { ok: true, id: already.id };

  const id = newId("orm");
  await db.insert(organizationalMemberships).values({
    id,
    staffId: input.staffId,
    level: scope.level,
    regionId: scope.regionId,
    districtId: scope.districtId,
    churchId: scope.churchId,
    title: input.title?.trim() || null,
    updatedAt: now(),
  });

  await writeAudit({
    action: "create",
    entity: "organizational_memberships",
    entityId: id,
    ...auditActor(input.actor),
    summary: `Set a ${scope.level} seat.`,
    after: { ...scope, title: input.title ?? null },
  });
  return { ok: true, id };
}

/** Take a seat away. The staff member keeps their platform tier, not the place. */
export async function revokeOrganizationalSeat(input: {
  id: string;
  actor?: string;
}): Promise<{ id: string; status: "revoked" }> {
  const db = await getDb();
  const found = await db
    .select()
    .from(organizationalMemberships)
    .where(eq(organizationalMemberships.id, input.id))
    .limit(1);
  const current = found[0];
  if (!current) throw new Error("That seat was not found.");

  await db
    .update(organizationalMemberships)
    .set({ status: "revoked", updatedAt: now() })
    .where(eq(organizationalMemberships.id, input.id));

  await writeAudit({
    action: "update",
    entity: "organizational_memberships",
    entityId: current.id,
    ...auditActor(input.actor),
    summary: "Took an organizational seat away.",
    before: { status: current.status },
    after: { status: "revoked" },
  });
  return { id: current.id, status: "revoked" };
}

export type StaffReach = {
  /** The seats as granted, so a screen can show exactly what was given. */
  seats: OrgScope[];
  /** Churches this staff member may see and administer in the console. */
  visibleChurchIds: string[];
};

/**
 * What one staff member can reach, resolved from their live seats.
 *
 * No seat at all keeps today's behaviour for the platform tier: an owner or admin
 * with no narrowing seat is still global. A staff member who holds seats is
 * limited to the union of them, so a region seat and a district seat reach both.
 *
 * This is reach over *places*, never over records: what may be read inside a
 * church stays with that church's own permissions
 * (`hierarchyRecordAccess` in the rules file).
 */
export async function staffReach(staffId: string): Promise<StaffReach> {
  const db = await getDb();
  const [rows, placements] = await Promise.all([
    db
      .select()
      .from(organizationalMemberships)
      .where(
        and(
          eq(organizationalMemberships.staffId, staffId),
          eq(organizationalMemberships.status, "active"),
        ),
      ),
    listChurchPlacements(),
  ]);

  const seats: OrgScope[] = rows.map((row) => ({
    level: isOrgLevel(row.level) ? row.level : "platform",
    regionId: row.regionId,
    districtId: row.districtId,
    churchId: row.churchId,
  }));

  if (seats.length === 0) {
    return { seats: [], visibleChurchIds: placements.map((church) => church.churchId) };
  }

  const visible = placements.filter((church) =>
    seats.some((seat) => canSeeChurch(seat, church)),
  );
  return { seats, visibleChurchIds: visible.map((church) => church.churchId) };
}

// ---------------------------------------------------------------------------
// Organizations: the ownership boundary a mother church governs.
// ---------------------------------------------------------------------------

export type OrganizationView = {
  id: string;
  name: string;
  slug: string;
  governance: string;
  description: string | null;
  countryCode: string | null;
  status: string;
  headquartersChurchId: string | null;
  headquartersName: string | null;
  churchCount: number;
  memberCount: number;
};

export type OrganizationChurchRow = {
 churchId: string;
  name: string;
  slug: string;
  status: string;
  districtName: string | null;
  regionName: string | null;
  memberCount: number;
  /** True when this church is the organization's mother church / headquarters. */
  isHeadquarters: boolean;
};

/** Every organization with its size, for the console's registry. */
export async function listOrganizations(): Promise<OrganizationView[]> {
  const db = await getDb();
  const rows = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      governance: organizations.governance,
      description: organizations.description,
      countryCode: organizations.countryCode,
      status: organizations.status,
      headquartersChurchId: organizations.headquartersChurchId,
      headquartersName: sql<
        string | null
      >`(select hq.name from churches hq where hq.id = ${organizations.headquartersChurchId})`,
    })
    .from(organizations)
    .orderBy(asc(organizations.name));

  // Two grouped reads rather than a query per organization, so the registry stays
  // fast with a hundred organizations in it.
  const churchCounts = await db
    .select({ organizationId: churches.organizationId, total: sql<number>`count(*)` })
    .from(churches)
    .where(isNotNull(churches.organizationId))
    .groupBy(churches.organizationId);

  const churchIds = await db
    .select({ churchId: churches.id, organizationId: churches.organizationId })
    .from(churches)
    .where(isNotNull(churches.organizationId));
  const memberCounts = await db
    .select({ churchId: churchMembers.churchId, total: sql<number>`count(*)` })
    .from(churchMembers)
    .groupBy(churchMembers.churchId);
  const membersByChurch = new Map(memberCounts.map((row) => [row.churchId, Number(row.total)]));
  const membersByOrg = new Map<string, number>();
  for (const row of churchIds) {
    const orgId = row.organizationId;
    if (!orgId) continue;
    membersByOrg.set(orgId, (membersByOrg.get(orgId) ?? 0) + (membersByChurch.get(row.churchId) ?? 0));
  }

  const counts = new Map(churchCounts.map((row) => [row.organizationId ?? "", Number(row.total)]));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    governance: row.governance,
    description: row.description ?? null,
    countryCode: row.countryCode ?? null,
    status: row.status,
    headquartersChurchId: row.headquartersChurchId ?? null,
    headquartersName: row.headquartersName ?? null,
    churchCount: counts.get(row.id) ?? 0,
    memberCount: membersByOrg.get(row.id) ?? 0,
  }));
}

/** The churches an organization owns, with where each sits. */
export async function listOrganizationChurches(organizationId: string): Promise<OrganizationChurchRow[]> {
  const db = await getDb();
  const org = await db
    .select({ id: organizations.id, headquartersChurchId: organizations.headquartersChurchId })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  if (org.length === 0) throw new Error("That organization was not found.");
  const headquartersId = org[0]!.headquartersChurchId ?? null;

  const rows = await db
    .select({
      churchId: churches.id,
      name: churches.name,
      slug: churches.slug,
      status: churches.status,
      districtName: districts.name,
      regionName: regions.name,
    })
    .from(churches)
    .leftJoin(districts, eq(churches.districtId, districts.id))
    .leftJoin(regions, eq(districts.regionId, regions.id))
    .where(eq(churches.organizationId, organizationId))
    .orderBy(asc(churches.name));

  return rows.map((row) => ({
    churchId: row.churchId,
    name: row.name,
    slug: row.slug,
    status: row.status,
    districtName: row.districtName ?? null,
    regionName: row.regionName ?? null,
    memberCount: 0,
    isHeadquarters: row.churchId === headquartersId,
  }));
}

/** Create an organization. A name and address are unique across the platform. */
export async function createOrganization(input: {
  name: string;
  slug: string;
  governance?: string;
  description?: string | null;
  countryCode?: string | null;
  actor?: string;
}): Promise<{ id: string; name: string; slug: string; governance: string }> {
  const name = input.name.trim();
  if (name.length < 2) throw new Error("An organization name is required.");
  const slug = normalizeOrgSlug(input.slug || name);
  const slugCheck = orgSlugVerdict(slug);
  if (!slugCheck.ok) throw new Error(slugCheck.reason);
  const governance = input.governance && isGovernanceModel(input.governance) ? input.governance : "centralized";

  const db = await getDb();
  const nameClash = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.name, name))
    .limit(1);
  if (nameClash.length > 0) {
    throw new Error("An organization with that name already exists. Choose another name.");
  }
  const slugClash = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  if (slugClash.length > 0) {
    throw new Error("That address is already taken. Choose another one.");
  }

  const id = newId("org");
  await db.insert(organizations).values({
    id,
    name,
    slug,
    governance,
    description: input.description?.trim() || null,
    countryCode: input.countryCode?.trim().toUpperCase() || null,
    updatedAt: now(),
  });
  await writeAudit({
    action: "create",
    entity: "organizations",
    entityId: id,
    ...auditActor(input.actor),
    summary: `Created organization ${name}.`,
    after: { name, slug, governance },
  });
  return { id, name, slug, governance };
}

/**
 * Link a church to an organization, move it to another, or detach it
 * (`organizationId: null`).
 *
 * Only one column moves. The church keeps every member, gift, event and
 * certificate it had, and detaching leaves it standing alone rather than
 * deleting it.
 */
export async function setChurchOrganization(input: {
  churchId: string;
  organizationId: string | null;
  actor?: string;
}): Promise<{ churchId: string; organizationId: string | null }> {
  const db = await getDb();
  const church = await db
    .select({ id: churches.id, name: churches.name, organizationId: churches.organizationId })
    .from(churches)
    .where(eq(churches.id, input.churchId))
    .limit(1);
  if (church.length === 0) throw new Error("That church was not found.");
  const current = church[0]!;

  if (input.organizationId) {
    const org = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, input.organizationId))
      .limit(1);
    if (org.length === 0) throw new Error("That organization was not found.");
  }

  await db
    .update(churches)
    .set({ organizationId: input.organizationId, updatedAt: now() })
    .where(eq(churches.id, input.churchId));

  await writeAudit({
    action: "update",
    entity: "churches",
    entityId: input.churchId,
    ...auditActor(input.actor),
    summary: input.organizationId
      ? `Linked ${current.name} to an organization.`
      : `Detached ${current.name} from its organization.`,
    before: { organizationId: current.organizationId ?? null },
    after: { organizationId: input.organizationId },
  });
  return { churchId: input.churchId, organizationId: input.organizationId };
}

/**
 * Change an organization's name, model or description after it exists.
 *
 * The governance model decides whether a unit may set its own policy, so it must
 * be changeable — locking it at creation means a network that reorganises has to
 * be deleted and rebuilt. `slug` is deliberately not editable here: it is the
 * address churches are reached by, and moving it would break live links.
 *
 * A name clash is refused against the other organizations only, so renaming an
 * organization to its own name is not treated as a duplicate.
 */
export async function updateOrganization(input: {
  organizationId: string;
  name?: string;
  governance?: string;
  description?: string | null;
  actor?: string;
}): Promise<{ id: string; name: string; governance: string }> {
  const db = await getDb();
  const found = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      governance: organizations.governance,
      description: organizations.description,
    })
    .from(organizations)
    .where(eq(organizations.id, input.organizationId))
    .limit(1);
  if (found.length === 0) throw new Error("That organization was not found.");
  const current = found[0]!;

  const nextName = input.name === undefined ? current.name : input.name.trim();
  if (nextName.length < 2) throw new Error("An organization name is required.");

  if (nextName !== current.name) {
    const clash = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.name, nextName))
      .limit(1);
    if (clash.length > 0 && clash[0]!.id !== input.organizationId) {
      throw new Error("An organization with that name already exists. Choose another name.");
    }
  }

  let nextGovernance = current.governance;
  if (input.governance !== undefined) {
    if (!isGovernanceModel(input.governance)) {
      throw new Error("Choose centralized, federated or independent.");
    }
    nextGovernance = input.governance;
  }

  const nextDescription =
    input.description === undefined ? current.description : input.description?.trim() || null;

  const unchanged =
    nextName === current.name &&
    nextGovernance === current.governance &&
    nextDescription === current.description;
  if (unchanged) return { id: input.organizationId, name: nextName, governance: nextGovernance };

  await db
    .update(organizations)
    .set({ name: nextName, governance: nextGovernance, description: nextDescription, updatedAt: now() })
    .where(eq(organizations.id, input.organizationId));

  await writeAudit({
    action: "update",
    entity: "organizations",
    entityId: input.organizationId,
    ...auditActor(input.actor),
    summary: `Updated organization ${nextName}.`,
    before: { name: current.name, governance: current.governance },
    after: { name: nextName, governance: nextGovernance },
  });
  return { id: input.organizationId, name: nextName, governance: nextGovernance };
}

/**
 * Link many churches into one organization in a single call.
 *
 * One read to name them, one update for the whole set, one audit entry — rather
 * than a round trip per church, which is what grouping a district by hand costs
 * today. Churches already inside this organization are skipped and counted, so a
 * repeat press changes nothing. A church moving from another organization is
 * reported by name, because that is a real decision and not a silent steal.
 */
export async function setChurchesOrganization(input: {
  churchIds: readonly string[];
  organizationId: string | null;
  actor?: string;
}): Promise<{
  linked: number;
  alreadyHere: number;
  movedFrom: { churchId: string; name: string; fromOrganizationId: string | null }[];
}> {
  const wanted = Array.from(new Set(input.churchIds.map((id) => id.trim()).filter(Boolean)));
  if (wanted.length === 0) return { linked: 0, alreadyHere: 0, movedFrom: [] };

  const db = await getDb();
  if (input.organizationId) {
    const org = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, input.organizationId))
      .limit(1);
    if (org.length === 0) throw new Error("That organization was not found.");
  }

  const rows = await db
    .select({
      id: churches.id,
      name: churches.name,
      organizationId: churches.organizationId,
    })
    .from(churches)
    .where(inArray(churches.id, wanted));

  if (rows.length !== wanted.length) {
    throw new Error("One of those churches was not found. Reload and try again.");
  }

  const toLink = rows.filter((row) => (row.organizationId ?? null) !== input.organizationId);
  const alreadyHere = rows.length - toLink.length;
  if (toLink.length === 0) return { linked: 0, alreadyHere, movedFrom: [] };

  await db
    .update(churches)
    .set({ organizationId: input.organizationId, updatedAt: now() })
    .where(
      inArray(
        churches.id,
        toLink.map((row) => row.id),
      ),
    );

  const movedFrom = toLink
    .filter((row) => Boolean(row.organizationId))
    .map((row) => ({ churchId: row.id, name: row.name, fromOrganizationId: row.organizationId ?? null }));

  await writeAudit({
    action: "update",
    entity: "organizations",
    entityId: input.organizationId ?? "none",
    ...auditActor(input.actor),
    summary: input.organizationId
      ? `Linked ${toLink.length} ${toLink.length === 1 ? "church" : "churches"} to an organization.`
      : `Detached ${toLink.length} ${toLink.length === 1 ? "church" : "churches"} from their organization.`,
    // One key per church, holding the organization it left, so the audit row reads
    // as a flat map and every church's previous owner is still recoverable.
    before: Object.fromEntries(
      toLink.map((row) => [row.id, row.organizationId ?? null] as const),
    ),
    after: { organizationId: input.organizationId },
  });

  return { linked: toLink.length, alreadyHere, movedFrom };
}

/**
 * Name a church as the organization's mother church / headquarters, or clear it.
 *
 * The headquarters must belong to the organization: naming a church it does not
 * own would give a parent authority over a church whose records are not its own.
 */
export async function setOrganizationHeadquarters(input: {
  organizationId: string;
  churchId: string | null;
  actor?: string;
}): Promise<{ organizationId: string; headquartersChurchId: string | null }> {
  const db = await getDb();
  const org = await db
    .select({ id: organizations.id, name: organizations.name, headquartersChurchId: organizations.headquartersChurchId })
    .from(organizations)
    .where(eq(organizations.id, input.organizationId))
    .limit(1);
  if (org.length === 0) throw new Error("That organization was not found.");
  const place = org[0]!;

  if (input.churchId) {
    const church = await db
      .select({ id: churches.id, organizationId: churches.organizationId, name: churches.name })
      .from(churches)
      .where(eq(churches.id, input.churchId))
      .limit(1);
    if (church.length === 0) throw new Error("That church was not found.");
    const child = church[0]!;
    if (child.organizationId !== input.organizationId) {
      throw new Error(
        `${child.name} does not belong to ${place.name}. Link it first, then name it as the mother church.`,
      );
    }
  }

  await db
    .update(organizations)
    .set({ headquartersChurchId: input.churchId, updatedAt: now() })
    .where(eq(organizations.id, input.organizationId));

  await writeAudit({
    action: "update",
    entity: "organizations",
    entityId: input.organizationId,
    ...auditActor(input.actor),
    summary: input.churchId
      ? `Named the mother church of ${place.name}.`
      : `Cleared the mother church of ${place.name}.`,
    before: { headquartersChurchId: place.headquartersChurchId ?? null },
    after: { headquartersChurchId: input.churchId },
  });
  return { organizationId: input.organizationId, headquartersChurchId: input.churchId };
}

// ---------------------------------------------------------------------------
// Delegation: handing a colleague a seat that reaches no further than your own.
// ---------------------------------------------------------------------------

/** The widest rung a set of seats reaches; a staff member with none reaches everything. */
function widestLevel(seats: OrgScope[]): OrgLevel {
  if (seats.some((seat) => seat.level === "platform")) return "platform";
  if (seats.some((seat) => seat.level === "region")) return "region";
  if (seats.some((seat) => seat.level === "district")) return "district";
  return "church";
}

export type PlaceCoverage = {
  placeId: string;
  placeName: string;
  churchIds: string[];
  churchNames: string[];
};

/**
 * Which churches one place covers, so a delegation can be judged before it is
 * written.
 *
 * A district covers the churches sitting in it, resolved live: a church moved
 * into the district tomorrow is inside the seat granted today, which is why the
 * count is read again when the form is submitted rather than trusted from it.
 */
export async function placeCoverage(
  level: DelegationLevel,
  placeId: string,
): Promise<PlaceCoverage | null> {
  const db = await getDb();
  if (level === "church") {
    const rows = await db
      .select({ id: churches.id, name: churches.name })
      .from(churches)
      .where(eq(churches.id, placeId))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return { placeId: row.id, placeName: row.name, churchIds: [row.id], churchNames: [row.name] };
  }

  const districtRows = await db
    .select({ id: districts.id, name: districts.name })
    .from(districts)
    .where(eq(districts.id, placeId))
    .limit(1);
  const district = districtRows[0];
  if (!district) return null;

  const churchRows = await db
    .select({ id: churches.id, name: churches.name })
    .from(churches)
    .where(eq(churches.districtId, district.id))
    .orderBy(asc(churches.name));

  return {
    placeId: district.id,
    placeName: district.name,
    churchIds: churchRows.map((row) => row.id),
    churchNames: churchRows.map((row) => row.name),
  };
}

/**
 * Hand a colleague a seat, refused unless it reaches no further than the asking
 * leader's own.
 *
 * The existing `saveOrganizationalSeat` stays the one place a seat is written;
 * this is the guarded door in front of it. A refusal is one sentence a person
 * can act on, and nothing is written.
 */
export async function grantDelegatedSeat(input: {
  actorStaffId: string;
  targetStaffId: string;
  level: DelegationLevel;
  placeId: string;
  title?: string | null;
  actor?: string;
}): Promise<{ ok: true; id: string; placeName: string } | { ok: false; reason: string }> {
  const reach = await staffReach(input.actorStaffId);
  const actorLevel: OrgLevel = widestLevel(reach.seats);
  // A staff member holding no seat keeps the platform's full reach, exactly as
  // `requestOrgContext` reads it, so `null` here means "every church".
  const circleChurchIds = reach.seats.length === 0 ? null : reach.visibleChurchIds;

  const coverage = await placeCoverage(input.level, input.placeId);
  if (!coverage) {
    return {
      ok: false,
      reason:
        input.level === "district" ? "That district was not found." : "That church was not found.",
    };
  }

  const verdict = delegationVerdict({
    actorLevel,
    actorStaffId: input.actorStaffId,
    targetStaffId: input.targetStaffId,
    level: input.level,
    coveredChurchIds: coverage.churchIds,
    circleChurchIds,
  });
  if (!verdict.ok) return verdict;

  const saved = await saveOrganizationalSeat({
    staffId: input.targetStaffId,
    level: input.level,
    churchId: input.level === "church" ? coverage.placeId : null,
    districtId: input.level === "district" ? coverage.placeId : null,
    title: input.title ?? null,
    ...(input.actor ? { actor: input.actor } : {}),
  });
  if (!saved.ok) return saved;
  return { ok: true, id: saved.id, placeName: coverage.placeName };
}

// ---------------------------------------------------------------------------
// Policies: the rules an organization sets for its units (phase 6).
// ---------------------------------------------------------------------------

/** One policy as it binds a unit right now. */
export type ResolvedPolicy = {
  key: string;
  label: string;
  description: string;
  /** What the organization itself declared, or null when it declared nothing. */
  parentState: string | null;
  /** The unit's own choice, or null when the unit declared nothing. */
  localState: string | null;
  effective: string;
  effectiveLabel: string;
  decidedBy: string;
  overruled: boolean;
  note: string;
};

export type PolicyHistoryEntry = {
  id: string;
  policyKey: string;
  policyLabel: string;
  fromState: string | null;
  toState: string;
  actor: string | null;
  at: string;
};

/**
 * The rules binding one unit, plus what the organization has declared.
 *
 * The organization's own row and the unit's row are read in one query and
 * combined by `resolvePolicy`; nothing is written by reading. `churchId` null
 * asks for the organization's own rules only.
 */
export async function listPolicies(input: {
  organizationId: string;
  churchId?: string | null;
}): Promise<{
  governance: string;
  editable: boolean;
  editableReason: string | null;
  policies: ResolvedPolicy[];
}> {
  const db = await getDb();

  const orgRow = await db
    .select({ governance: organizations.governance })
    .from(organizations)
    .where(eq(organizations.id, input.organizationId))
    .limit(1);
  const governance = orgRow[0]?.governance ?? "centralized";

  const churchId = input.churchId ?? null;
  const rows = await db
    .select({
      policyKey: organizationalPolicies.policyKey,
      state: organizationalPolicies.state,
      churchId: organizationalPolicies.churchId,
    })
    .from(organizationalPolicies)
    .where(
      and(
        eq(organizationalPolicies.organizationId, input.organizationId),
        // The organization's own rule has no church, so it is always brought
        // back; the unit's own row only when one was asked for.
        churchId
          ? or(
              sql`${organizationalPolicies.churchId} is null`,
              eq(organizationalPolicies.churchId, churchId),
            )
          : undefined,
      ),
    );

  const parentByKey = new Map<string, string>();
  const localByKey = new Map<string, string>();
  for (const row of rows) {
    if (row.churchId === null) parentByKey.set(row.policyKey, row.state);
    else if (churchId && row.churchId === churchId) localByKey.set(row.policyKey, row.state);
  }

  const editable = policyEditable(governance);
  const policies: ResolvedPolicy[] = policyKeys.map((key) => {
    const resolution = resolvePolicy({
      governance,
      parent: parentByKey.get(key) ?? null,
      local: localByKey.get(key) ?? null,
    });
    return {
      key,
      label: policyKeyLabels[key],
      description: policyKeyDescriptions[key],
      parentState: parentByKey.get(key) ?? null,
      localState: localByKey.get(key) ?? null,
      effective: resolution.effective,
      effectiveLabel: policyStateLabels[resolution.effective],
      decidedBy: resolution.decidedBy,
      overruled: resolution.overruled,
      note: resolution.note,
    };
  });

  return {
    governance,
    editable: editable.ok,
    editableReason: editable.ok ? null : editable.reason,
    policies,
  };
}

/**
 * Set one rule, for the organization or for a unit, and record the change.
 *
 * Two things are refused, both before anything is written: a state the engine
 * does not recognise, and a unit trying to set its own rule under a governance
 * model that makes units inherit. A change is never silent: the row is upserted
 * and `policy_versions` gets the before and after in the same call.
 */
export async function savePolicy(input: {
  organizationId: string;
  churchId?: string | null;
  policyKey: string;
  state: string;
  note?: string | null;
  actor?: string;
}): Promise<
  { ok: true; key: string; fromState: string | null; toState: string } | { ok: false; reason: string }
> {
  if (!isPolicyKey(input.policyKey)) return { ok: false, reason: "That is not a policy this platform keeps." };
  if (!isPolicyState(input.state)) {
    return { ok: false, reason: "Choose inherited, customized or restricted." };
  }

  const db = await getDb();
  const churchId = input.churchId ?? null;

  const orgRow = await db
    .select({ governance: organizations.governance })
    .from(organizations)
    .where(eq(organizations.id, input.organizationId))
    .limit(1);
  if (!orgRow[0]) return { ok: false, reason: "That organization was not found." };

  if (churchId) {
    // A unit may only be given a rule while it actually belongs to this
    // organization; otherwise the row would bind a church that is elsewhere.
    const member = await db
      .select({ id: churches.id })
      .from(churches)
      .where(and(eq(churches.id, churchId), eq(churches.organizationId, input.organizationId)))
      .limit(1);
    if (!member[0]) {
      return { ok: false, reason: "That church does not belong to this organization." };
    }
    const editable = policyEditable(orgRow[0].governance);
    if (!editable.ok) return editable;
  }

  const existing = await db
    .select({ id: organizationalPolicies.id, state: organizationalPolicies.state })
    .from(organizationalPolicies)
    .where(
      and(
        eq(organizationalPolicies.organizationId, input.organizationId),
        eq(organizationalPolicies.policyKey, input.policyKey),
        churchId
          ? eq(organizationalPolicies.churchId, churchId)
          : sql`${organizationalPolicies.churchId} is null`,
      ),
    )
    .limit(1);

  const before = existing[0] ?? null;
  if (before && before.state === input.state) {
    // Nothing to write; saying so is better than pretending a change happened.
    return { ok: false, reason: "That rule is already set to this." };
  }

  const stamp = new Date().toISOString();
  if (before) {
    await db
      .update(organizationalPolicies)
      .set({ state: input.state, decidedBy: input.actor ?? null, updatedAt: stamp })
      .where(eq(organizationalPolicies.id, before.id));
  } else {
    await db.insert(organizationalPolicies).values({
      id: `pol_${crypto.randomUUID()}`,
      organizationId: input.organizationId,
      churchId,
      policyKey: input.policyKey,
      state: input.state,
      decidedBy: input.actor ?? null,
      createdAt: stamp,
      updatedAt: stamp,
    });
  }

  await db.insert(policyVersions).values({
    id: `pvr_${crypto.randomUUID()}`,
    organizationId: input.organizationId,
    churchId,
    policyKey: input.policyKey,
    fromState: before?.state ?? null,
    toState: input.state,
    actor: input.actor ?? null,
    note: input.note ?? null,
    createdAt: stamp,
  });

  await writeAudit({
    action: before ? "update" : "create",
    entity: "organizational_policies",
    entityId: input.organizationId,
    summary: `Policy ${policyKeyLabels[input.policyKey]} set to ${input.state} for ${
      churchId ? "a unit" : "the organization"
    }.`,
    before: before ? { state: before.state } : undefined,
    after: { state: input.state, churchId: churchId ?? "" },
    ...(input.actor ? { actor: input.actor } : {}),
  });

  return { ok: true, key: input.policyKey, fromState: before?.state ?? null, toState: input.state };
}

/** Every recorded change to one organization's policies, newest first. */
export async function listPolicyHistory(input: {
  organizationId: string;
  churchId?: string | null;
}): Promise<PolicyHistoryEntry[]> {
  const db = await getDb();
  const churchId = input.churchId ?? null;
  const rows = await db
    .select()
    .from(policyVersions)
    .where(
      churchId
        ? and(
            eq(policyVersions.organizationId, input.organizationId),
            eq(policyVersions.churchId, churchId),
          )
        : eq(policyVersions.organizationId, input.organizationId),
    )
    .orderBy(desc(policyVersions.createdAt))
    .limit(50);

  return rows.map((row) => ({
    id: row.id,
    policyKey: row.policyKey,
    policyLabel: isPolicyKey(row.policyKey) ? policyKeyLabels[row.policyKey] : row.policyKey,
    fromState: row.fromState,
    toState: row.toState,
    actor: row.actor,
    at: row.createdAt,
  }));
}