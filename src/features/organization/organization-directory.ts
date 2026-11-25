// Organizational grouping and church relationships: the rules, with no database.
//
// Two ideas live here and they must never be confused:
//
//   1. GROUPING (Region → District → Church) decides which churches a leader may
//      see and administer. It never decides what may be read inside one.
//   2. RELATIONSHIP (mother/daughter, church plant, partner, affiliated) records a
//      bond between two churches that stays true even when they end up in
//      different districts or regions — a mother church may plant a daughter
//      anywhere.
//
// Both ends of every link stay independent data tenants. Nothing here copies,
// moves or shares a single member, gift or event.

/** The four bonds a church may record with another church. */
export const churchRelationshipTypes = [
  "mother-daughter",
  "church-plant",
  "partner",
  "affiliated",
] as const;

export type ChurchRelationshipType = (typeof churchRelationshipTypes)[number];

/** Plain words for a screen, so no page has to invent its own wording. */
export const relationshipTypeLabels: Record<ChurchRelationshipType, string> = {
  "mother-daughter": "Mother and daughter church",
  "church-plant": "Church plant",
  partner: "Partner church",
  affiliated: "Affiliated church",
};

export function isChurchRelationshipType(value: string): value is ChurchRelationshipType {
  return (churchRelationshipTypes as readonly string[]).includes(value);
}

/**
 * Whether the bond only makes sense in one direction.
 *
 * A mother church and its daughter, or the church that planted another, name a
 * parent and a child — a circle there would mean nothing. Partnership and
 * affiliation read the same from both sides, so they are stored once and their
 * reverse is refused as the same fact written backwards.
 */
export function isDirectional(type: ChurchRelationshipType): boolean {
  return type === "mother-daughter" || type === "church-plant";
}

/** One bond as it is stored, reduced to what the rules need. */
export type RelationshipLink = {
  parentChurchId: string;
  childChurchId: string;
  type: ChurchRelationshipType;
};

export type RuleVerdict = { ok: true } | { ok: false; reason: string };

/**
 * Whether a new bond may be recorded.
 *
 * `existing` is every bond already stored, across the whole platform, because a
 * circle can run through churches that are nowhere near each other: A mothers B
 * in Manila, B plants C in Cebu, and C must not then become A's mother.
 */
export function relationshipVerdict(input: {
  parentChurchId: string;
  childChurchId: string;
  type: ChurchRelationshipType;
  existing: readonly RelationshipLink[];
}): RuleVerdict {
  const parent = input.parentChurchId.trim();
  const child = input.childChurchId.trim();

  if (!parent) return { ok: false, reason: "Choose the church this relationship starts from." };
  if (!child) return { ok: false, reason: "Choose the church this relationship points to." };
  if (parent === child) return { ok: false, reason: "A church cannot be related to itself." };

  const same = input.existing.some(
    (link) =>
      link.type === input.type &&
      link.parentChurchId === parent &&
      link.childChurchId === child,
  );
  if (same) return { ok: false, reason: "That relationship is already recorded." };

  if (!isDirectional(input.type)) {
    const mirrored = input.existing.some(
      (link) =>
        link.type === input.type &&
        link.parentChurchId === child &&
        link.childChurchId === parent,
    );
    if (mirrored) {
      return {
        ok: false,
        reason: "That church is already recorded as the other end of this relationship.",
      };
    }
  } else if (reaches(input.existing, child, parent)) {
    return { ok: false, reason: "That would make the relationship run in a circle." };
  }

  return { ok: true };
}

/** Whether `from` already leads to `to` by following parent → child bonds. */
function reaches(links: readonly RelationshipLink[], from: string, to: string): boolean {
  const seen = new Set<string>();
  const queue: string[] = [from];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    if (current === to) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const link of links) {
      if (link.parentChurchId === current) queue.push(link.childChurchId);
    }
  }
  return false;
}

/** Every level a platform staff member's authority can reach. */
export const orgLevels = ["platform", "region", "district", "church"] as const;
export type OrgLevel = (typeof orgLevels)[number];

export function isOrgLevel(value: string): value is OrgLevel {
  return (orgLevels as readonly string[]).includes(value);
}

/**
 * One staff member's reach.
 *
 * `platform` keeps today's global reach (that is what the console already does
 * for an owner). Every other level names exactly one region, district or church,
 * and a level without its place reaches nothing — a missing field is never read
 * as "everything".
 */
export type OrgScope = {
  level: OrgLevel;
  regionId?: string | null;
  districtId?: string | null;
  churchId?: string | null;
};

/** Where a church sits, as the database resolves it (district joined to region). */
export type ChurchPlacement = {
  churchId: string;
  districtId?: string | null;
  regionId?: string | null;
};

/** The scope column a level must fill, so a seat can never point at the wrong rung. */
export function scopeFieldFor(level: OrgLevel): "regionId" | "districtId" | "churchId" | null {
  if (level === "region") return "regionId";
  if (level === "district") return "districtId";
  if (level === "church") return "churchId";
  return null;
}

/**
 * Whether a seat is well formed: a region seat names a region and nothing else,
 * and two places for one seat are always a mistake.
 */
export function orgScopeVerdict(scope: OrgScope): RuleVerdict {
  const field = scopeFieldFor(scope.level);
  if (!field) return { ok: true }; // platform reach needs no place
  const chosen = (["regionId", "districtId", "churchId"] as const).filter(
    (name) => Boolean(scope[name]?.trim()),
  );
  if (chosen.length === 0) return { ok: false, reason: "Choose which place this seat covers." };
  if (chosen.length > 1) {
    return { ok: false, reason: "A seat covers one place at a time." };
  }
  if (chosen[0] !== field) {
    return { ok: false, reason: "That place does not match the level of this seat." };
  }
  return { ok: true };
}

/**
 * Whether a seat may see and administer a church's place in the platform.
 *
 * This is *grouping* only: seeing a church in the console is not the same as
 * reading its pastoral notes or its giving, which stays with that church's own
 * roles (see `hierarchyRecordAccess`).
 */
export function canSeeChurch(scope: OrgScope | null | undefined, church: ChurchPlacement): boolean {
  if (!scope) return false;
  if (scope.level === "platform") return true;
  if (scope.level === "church") return Boolean(scope.churchId) && scope.churchId === church.churchId;
  if (scope.level === "district") {
    return Boolean(scope.districtId) && Boolean(church.districtId) && scope.districtId === church.districtId;
  }
  if (scope.level === "region") {
    // The church's region is resolved through its district, so a church with no
    // district belongs to no region yet and sits outside every regional seat.
    return Boolean(scope.regionId) && Boolean(church.regionId) && scope.regionId === church.regionId;
  }
  return false;
}

/**
 * What a hierarchy seat allows inside a church's records.
 *
 * The answer is deliberately narrow: a region, district or platform leader may
 * administer the churches below them, but their records — pastoral notes,
 * giving, prayer vaults — are guarded by that church's own permissions. Only a
 * seat that *is* the church's own seat falls through to those permissions, so a
 * higher organizational level can never read a church's confidential records by
 * being higher.
 */
export function hierarchyRecordAccess(
  scope: OrgScope | null | undefined,
  churchId: string,
): "church-permissions" | "denied" {
  if (!scope) return "denied";
  if (scope.level === "church" && scope.churchId === churchId) return "church-permissions";
  return "denied";
}

/** How each level reads in the console, in words a person would say out loud. */
export const orgLevelLabels: Record<OrgLevel, string> = {
  platform: "Whole platform",
  region: "One region",
  district: "One district",
  church: "One church",
};

/** A church's place, as the console draws it. */
export type PlacementForTree = {
  churchId: string;
  name: string;
  districtId?: string | null;
  districtName?: string | null;
  regionId?: string | null;
  regionName?: string | null;
};

export type HierarchyTree = {
  regions: {
    id: string;
    name: string;
    districts: { id: string; name: string; churches: PlacementForTree[] }[];
    churchCount: number;
  }[];
  /**
   * Churches in no district. A church reaches a region *through* its district, so
   * a church with no district belongs to no region yet — it is not "somewhere
   * unknown" inside one.
   */
  unplaced: PlacementForTree[];
};

/**
 * Group the church list into Region → District → Church for display.
 *
 * Pure, and deliberately forgiving: a district row the placement does not name is
 * created from the placement itself, so a half-filled record still draws instead
 * of disappearing from the screen.
 */
export function groupPlacementsByRegion(placements: PlacementForTree[]): HierarchyTree {
  const regions = new Map<
    string,
    {
      id: string;
      name: string;
      districts: Map<string, { id: string; name: string; churches: PlacementForTree[] }>;
    }
  >();
  const unplaced: PlacementForTree[] = [];

  for (const placement of placements) {
    if (!placement.districtId || !placement.regionId) {
      unplaced.push(placement);
      continue;
    }
    const region = regions.get(placement.regionId) ?? {
      id: placement.regionId,
      name: placement.regionName ?? "Unnamed region",
      districts: new Map<string, { id: string; name: string; churches: PlacementForTree[] }>(),
    };
    const district = region.districts.get(placement.districtId) ?? {
      id: placement.districtId,
      name: placement.districtName ?? "Unnamed district",
      churches: [] as PlacementForTree[],
    };
    district.churches.push(placement);
    region.districts.set(placement.districtId, district);
    regions.set(placement.regionId, region);
  }

  return {
    regions: [...regions.values()]
      .map((region) => {
        const districts = [...region.districts.values()]
          .map((district) => ({
            ...district,
            churches: [...district.churches].sort((a, b) => a.name.localeCompare(b.name)),
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        return {
          id: region.id,
          name: region.name,
          districts,
          churchCount: districts.reduce((total, district) => total + district.churches.length, 0),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    unplaced: [...unplaced].sort((a, b) => a.name.localeCompare(b.name)),
  };
}
