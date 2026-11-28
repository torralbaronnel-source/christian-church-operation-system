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

import { normalizeSlug } from "@/lib/church-directory";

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

/**
 * A row in the organizational directory: a region, a district or a church.
 *
 * The directory draws all three rungs with one shape, so a screen never needs
 * three separate components to show the same tree.
 */
export const directoryLevels = ["region", "district", "church"] as const;
export type DirectoryLevel = (typeof directoryLevels)[number];

/** Which rung may be created *inside* another. `null` means the top of the tree. */
export function childLevelOf(level: DirectoryLevel | null): DirectoryLevel | null {
  if (level === null) return "region";
  if (level === "region") return "district";
  if (level === "district") return "church";
  return null;
}

/** The word a person would use for the thing created at that rung. */
export const addLevelLabels: Record<DirectoryLevel, string> = {
  region: "Add region",
  district: "Add district",
  church: "Register church",
};

/** A place counts as live unless it was archived, so unknown text never hides one. */
export function isArchivedStatus(status: string | null | undefined): boolean {
  return (status ?? "").trim().toLowerCase() === "archived";
}

/**
 * Whether a new place would duplicate one that already exists.
 *
 * Two districts called "District 1" in the same region are indistinguishable in
 * the directory, and two churches with the same name in one district are worse:
 * a leader picks the wrong row and administers the wrong church. So a duplicate
 * inside one parent is refused.
 *
 * The same name elsewhere is left alone: a church in another district has
 * different siblings, so a genuine second "Saint Mary" is never touched by this.
 *
 * Names are compared after folding case, accents and spacing, so "Grace  Church"
 * and "grace church" are caught as the same name.
 */
export function duplicateVerdict(input: {
  level: DirectoryLevel;
  name: string;
  /** Places of the same level already inside the destination, by name. */
  siblings: readonly string[];
}): RuleVerdict {
  const folded = foldName(input.name);
  if (!folded) return { ok: false, reason: "Type a name first." };
  const clash = input.siblings.find((sibling) => foldName(sibling) === folded);
  if (!clash) return { ok: true };
  const place = input.level === "church" ? "church" : input.level;
  return {
    ok: false,
    reason: `Another ${place} here is already called ${clash}. Use a different name, or pick the existing one instead of adding a second.`,
  };
}

/** Lowercase, no accents, single spaces — how two names are compared for a clash. */
export function foldName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export type ImportRow = { line: number; name: string; address: string };
export type ImportProblem = { line: number; reason: string };
export type ChurchImport = {
  rows: ImportRow[];
  problems: ImportProblem[];
};

/**
 * Read a pasted CSV of churches before anything is created.
 *
 * A spreadsheet is the only practical way to bring a network of churches in, but
 * a half-applied file is worse than a refused one: the operator never learns which
 * rows landed. So this reads the whole file first and reports every row that cannot
 * be used, while the good rows are handed back for a single confirmed import.
 *
 * Two columns are enough: the church name, and its address (`slug.coss.life`).
 * A header row is recognised and skipped. Blank lines are ignored rather than
 * reported, because trailing newlines are normal in every spreadsheet export.
 */
export function parseChurchImport(input: {
  text: string;
  /** Names already inside the destination district, so a repeat is caught up front. */
  existing?: readonly string[];
}): ChurchImport {
  const rows: ImportRow[] = [];
  const problems: ImportProblem[] = [];
  const seen = new Set((input.existing ?? []).map(foldName));

  const lines = input.text.replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((raw, index) => {
    const line = index + 1;
    if (!raw.trim()) return;
    if (index === 0 && looksLikeHeader(raw)) return;

    const cells = splitCsvLine(raw);
    const name = (cells[0] ?? "").trim();
    const address = (cells[1] ?? "").trim();

    if (!name) {
      problems.push({ line, reason: "This row has no church name." });
      return;
    }
    const folded = foldName(name);
    if (seen.has(folded)) {
      problems.push({
        line,
        reason: `"${name}" is already in this district or already appears above in this file.`,
      });
      return;
    }
    seen.add(folded);
    rows.push({ line, name, address: normalizeSlug(address || name) });
  });

  return { rows, problems };
}

/** "Church name" / "church,address" — a first row that names the columns. */
function looksLikeHeader(line: string): boolean {
  const cells = splitCsvLine(line).map(foldName);
  return cells[0] === "name" || cells[0] === "church" || cells[0] === "church name";
}

/** One CSV line into cells, honouring doubled quotes so "Grace, Too" stays whole. */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === "," && !quoted) {
      cells.push(cell);
      cell = "";
      continue;
    }
    cell += char;
  }
  cells.push(cell);
  return cells;
}

/** The two states a place may be in. Nothing here is ever deleted. */
export const placeStatuses = ["active", "archived"] as const;
export type PlaceStatus = (typeof placeStatuses)[number];

export function isPlaceStatus(value: string): value is PlaceStatus {
  return (placeStatuses as readonly string[]).includes(value);
}

export const placeStatusLabels: Record<PlaceStatus, string> = {
  active: "Active",
  archived: "Archived",
};

/**
 * Whether a region or district may be archived, and what to say when it may not.
 *
 * Archiving is how a place is retired: nothing is deleted, so a dissolved district
 * can be brought back with the same id and its churches never lose their parish.
 * The one thing archiving must not do is hide a place that still holds live work —
 * a district with churches inside it, or a region with districts still running —
 * because those churches would quietly fall out of the directory while still
 * holding their own members and money.
 *
 * Restoring is always allowed: bringing a place back changes nothing about what
 * sits inside it.
 */
export function archiveVerdict(input: {
  level: "region" | "district";
  status: PlaceStatus;
  /** Churches still inside, for a district. */
  churchCount?: number;
  /** Districts still running inside, for a region. */
  liveDistrictCount?: number;
}): RuleVerdict {
  if (input.status === "active") return { ok: true };

  const churches = input.churchCount ?? 0;
  if (input.level === "district" && churches > 0) {
    return {
      ok: false,
      reason:
        churches === 1
          ? "That district still holds one church. Move it to another district first, then archive this one."
          : `That district still holds ${churches} churches. Move them to another district first, then archive this one.`,
    };
  }

  const districts = input.liveDistrictCount ?? 0;
  if (input.level === "region" && districts > 0) {
    return {
      ok: false,
      reason:
        districts === 1
          ? "That region still holds one active district. Archive that district first, then this region."
          : `That region still holds ${districts} active districts. Archive them first, then this region.`,
    };
  }

  return { ok: true };
}

/**
 * Whether a directory row matches what was typed.
 *
 * Matching is case-insensitive and covers the name, the code and the full path,
 * so typing "ncr central" finds a church whose own name never mentions either
 * word. An empty query matches everything — searching for nothing shows the tree.
 */
export function matchesOrganization(input: {
  query: string;
  name: string;
  code?: string | null;
  path?: string | null;
}): boolean {
  const query = input.query.trim().toLowerCase();
  if (!query) return true;
  const haystack = [input.name, input.code ?? "", input.path ?? ""]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

/**
 * The path to one place, as a breadcrumb: "Philippines › NCR › Quezon City".
 * Missing pieces are skipped rather than drawn as blanks, so a top-level region
 * reads as just its own name.
 */
export function breadcrumbFor(parts: readonly (string | null | undefined)[]): string {
  return parts
    .map((part) => (part ?? "").trim())
    .filter((part) => part.length > 0)
    .join(" › ");
}

/**
 * How a seat reads once it is granted: the level in words plus the place it names.
 * A seat whose place has gone keeps its level, because the seat itself still exists.
 */
export function seatPlaceLabel(input: {
  level: OrgLevel;
  regionName?: string | null;
  districtName?: string | null;
  churchName?: string | null;
}): string {
  if (input.level === "platform") return "Whole platform";
  if (input.level === "region") return input.regionName ?? "A region that no longer exists";
  if (input.level === "district") return input.districtName ?? "A district that no longer exists";
  return input.churchName ?? "A church that no longer exists";
}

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

/**
 * The governance models an organization may declare.
 *
 * The engine is the same for every model; this setting says how much authority
 * the parent holds over its units, so another denomination is not forced into
 * this project's own centralized arrangement.
 */
export const governanceModels = ["centralized", "federated", "independent", "hybrid"] as const;
export type GovernanceModel = (typeof governanceModels)[number];

export const governanceLabels: Record<GovernanceModel, string> = {
  centralized: "Centralized",
  federated: "Federated",
  independent: "Independent",
  hybrid: "Hybrid",
};

export const governanceDescriptions: Record<GovernanceModel, string> = {
  centralized: "The parent organization has full administrative authority over its units.",
  federated: "Organizations cooperate while keeping their own ownership and administration.",
  independent: "Each church runs on its own, with no mandatory parent above it.",
  hybrid: "Central authority for some modules, independent management for the rest.",
};

export function isGovernanceModel(value: string): value is GovernanceModel {
  return (governanceModels as readonly string[]).includes(value);
}

/**
 * Whether a unit below may set its own policy instead of inheriting the parent's.
 *
 * `centralized` and `federated` are the two cases people mix up: a federation
 * lets units differ, a centralized network does not. This is the one place that
 * distinction lives, so no screen has to decide it again.
 */
export function parentMayOverride(governance: GovernanceModel | string): boolean {
  return governance === "independent" || governance === "hybrid";
}

/** A governance model as a person reads it in one line. */
export function governanceSummary(governance: GovernanceModel | string): string {
  const model: GovernanceModel = isGovernanceModel(governance) ? governance : "centralized";
  return parentMayOverride(model)
    ? `${governanceLabels[model]} - units may set their own policy.`
    : `${governanceLabels[model]} - units inherit the parent's policy.`;
}

/**
 * An organization's permanent address: lowercase letters, digits and single
 * hyphens, at least three characters, like a church's own slug.
 */
export function normalizeOrgSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function orgSlugVerdict(value: string): RuleVerdict {
  const slug = normalizeOrgSlug(value);
  if (slug.length < 3) return { ok: false, reason: "The address must be at least 3 characters." };
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return { ok: false, reason: "Use only lowercase letters, numbers and single hyphens." };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Policy engine: which rules bind a unit, and who decided them.
// ---------------------------------------------------------------------------

/**
 * The policies an organization can set for the units beneath it.
 *
 * These are the rows of the governance document's policy inheritance table, in
 * the order a person would read them, and each one is a real capability of this
 * application rather than a placeholder.
 */
export const policyKeys = [
  "member_registry",
  "member_registration",
  "member_transfers",
  "attendance",
  "events",
  "prayer",
  "finance",
  "leadership",
  "roles",
] as const;
export type PolicyKey = (typeof policyKeys)[number];

export const policyKeyLabels: Record<PolicyKey, string> = {
  member_registry: "Membership registry",
  member_registration: "Registering members",
  member_transfers: "Transferring members",
  attendance: "Attendance",
  events: "Events",
  prayer: "Prayer requests",
  finance: "Finance",
  leadership: "Leadership assignment",
  roles: "Roles and permissions",
};

/** One line per policy, in the words a church administrator would use. */
export const policyKeyDescriptions: Record<PolicyKey, string> = {
  member_registry: "Who keeps the member register: the parent for the whole network, or each unit its own.",
  member_registration: "Whether a unit may register new people itself, or must ask the parent.",
  member_transfers: "Whether a unit may move a person to another church, or only ask for the move.",
  attendance: "Whether the parent sees every unit's attendance, or each unit keeps its own.",
  events: "Whether events are network-wide or each unit's own.",
  prayer:
    "Whether a church's prayer wall is read across the network, or each church keeps its own requests.",
  finance: "Whether giving is centrally overseen or each unit keeps its own books.",
  leadership: "Whether the parent appoints a unit's leaders, or the unit appoints its own.",
  roles:
    "Whether a unit may hand out the roles another church created, or only the roles it made itself. A shared role can be given, never rewritten.",
};

export function isPolicyKey(value: string): value is PolicyKey {
  return (policyKeys as readonly string[]).includes(value);
}

/**
 * The three states the document asks for.
 *
 * `inherited` follows the parent, `customized` is an approved local exception,
 * and `restricted` is a prohibition nobody below may lift.
 */
export const policyStates = ["inherited", "customized", "restricted"] as const;
export type PolicyState = (typeof policyStates)[number];

export const policyStateLabels: Record<PolicyState, string> = {
  inherited: "Inherited",
  customized: "Customized",
  restricted: "Restricted",
};

export function isPolicyState(value: string): value is PolicyState {
  return (policyStates as readonly string[]).includes(value);
}

/** Who actually decided the rule a unit is living under right now. */
export type PolicyDecider = "parent" | "unit" | "nobody";

export type PolicyResolution = {
  effective: PolicyState;
  decidedBy: PolicyDecider;
  /** True when the unit tried to differ and the governance model forbids it. */
  overruled: boolean;
  note: string;
};

function readState(value: PolicyState | string | null | undefined): PolicyState | null {
  return value && isPolicyState(value) ? value : null;
}

/**
 * One side's state for a policy, when more than one row exists for it.
 *
 * Two rows for the same key can be written, because a NULL `church_id` never
 * matches itself in an upsert, and SQLite returns rows in no promised order - so
 * "the first one wins" made sharing depend on storage layout. Live data had
 * exactly that: `member_registry` carried both `inherited` and `customized` for
 * the organization itself.
 *
 * Deny wins, as everywhere else: if any row closes the subject, it is closed;
 * otherwise the most explicit open state stands.
 */
export function policyStateOf(
  rows: readonly { churchId: string | null; state: string | null }[],
  churchId: string | null,
): PolicyState | null {
  const wanted = (churchId ?? "").trim();
  const states = rows
    .filter((row) => (row.churchId ?? "").trim() === wanted)
    .map((row) => readState(row.state))
    .filter((state): state is PolicyState => state !== null);
  if (states.includes("restricted")) return "restricted";
  if (states.includes("customized")) return "customized";
  if (states.includes("inherited")) return "inherited";
  return null;
}

/**
 * What a unit is actually governed by, given the model and both sides' choices.
 *
 * The one distinction people get wrong is the order of precedence. A stronger
 * restriction never loses: if the parent prohibits something, a centralized or
 * federated unit cannot switch it on, whatever it has set for itself. Only an
 * `independent` organization stands apart from its parent entirely, which is why
 * that case is answered first and separately.
 */
export function resolvePolicy(input: {
  governance: GovernanceModel | string;
  parent?: PolicyState | string | null;
  local?: PolicyState | string | null;
}): PolicyResolution {
  const parent = readState(input.parent);
  const local = readState(input.local);
  const model: GovernanceModel = isGovernanceModel(input.governance) ? input.governance : "centralized";

  if (model === "independent") {
    if (local && local !== "inherited") {
      return {
        effective: local,
        decidedBy: "unit",
        overruled: false,
        note:
          local === "restricted"
            ? "This church runs on its own, and has closed this to itself."
            : "This church runs on its own, so its own choice stands.",
      };
    }
    return {
      effective: "inherited",
      decidedBy: "nobody",
      overruled: false,
      note: "This church runs on its own, so nobody above it sets this.",
    };
  }

  const parentRestricts = parent === "restricted";
  const localRestricts = local === "restricted";
  if (parentRestricts || localRestricts) {
    return {
      effective: "restricted",
      decidedBy: parentRestricts ? "parent" : "unit",
      overruled: false,
      note: parentRestricts
        ? "The organization prohibits this, and no unit below may lift it."
        : "This unit has closed this to itself.",
    };
  }

  if (parentMayOverride(model) && local === "customized") {
    return {
      effective: "customized",
      decidedBy: "unit",
      overruled: false,
      note: "This unit has an approved exception to the organization's rule.",
    };
  }

  // Setting a local exception is not a silent no-op: say it was overruled, so the
  // screen can explain why the choice did not take effect.
  const overruled = !parentMayOverride(model) && local === "customized";
  if (parent && parent !== "inherited") {
    return {
      effective: parent,
      decidedBy: "parent",
      overruled,
      note: overruled
        ? `This organization is ${model}, so units follow its policy and cannot set their own.`
        : "This unit follows the organization's policy.",
    };
  }

  return {
    effective: "inherited",
    decidedBy: "nobody",
    overruled,
    note: overruled
      ? `This organization is ${model}, so units follow its policy and cannot set their own.`
      : "Neither the organization nor this unit has set a rule for this.",
  };
}

/**
 * Whether this unit is allowed to set its own state for a policy at all.
 *
 * Kept apart from `resolvePolicy` because a form needs to know this *before*
 * anybody chooses: a centralized organization should not offer a customize
 * control that the server will silently discard.
 */
export function policyEditable(governance: GovernanceModel | string): RuleVerdict {
  if (parentMayOverride(governance)) return { ok: true };
  const model: GovernanceModel = isGovernanceModel(governance) ? governance : "centralized";
  return {
    ok: false,
    reason: `This organization is ${governanceLabels[model].toLowerCase()}, so units inherit its policy and cannot set their own.`,
  };
}