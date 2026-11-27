// How churches connect to each other, and how an organization owns them.
// The rules only, with no database and no React.
//
// Three separate ideas decide whether two churches are "connected", and a screen
// that blurs them tells a leader the wrong thing:
//
//   1. GROUPING  (region → district)   where a church is found and who may see it
//   2. OWNERSHIP (organization)        whose records those are
//   3. BOND      (mother/daughter…)    a recorded relationship between two churches
//
// They are independent. A church can sit in a district of one region and belong to
// no organization at all; a daughter church can be owned by a different
// organization than its mother. Nothing here copies, moves or shares a record.

export type OrgChurchRow = {
  churchId: string;
  name: string;
  slug: string;
  organizationId?: string | null;
  regionName?: string | null;
  districtName?: string | null;
  memberCount?: number;
};

/**
 * The churches an organization actually owns.
 *
 * A panel headed "Owned churches" must never be handed every church in the
 * platform: the tile says two and the list shows three, and a leader cannot tell
 * which of them the organization is responsible for.
 */
export function ownedChurchesOf(
  organizationId: string,
  churches: readonly OrgChurchRow[],
): OrgChurchRow[] {
  return churches.filter((church) => (church.organizationId ?? null) === organizationId);
}

/** A church that could be linked, and what linking it would take it away from. */
export type LinkableChurch = {
  churchId: string;
  name: string;
  /** The name of the organization that owns it now, when that is a different one. */
  ownedBy: string | null;
  /** True when linking would move it out of another organization. */
  takesFromElsewhere: boolean;
};

/**
 * The churches that are not in this organization yet.
 *
 * A church owned by another organization is included but marked, because moving
 * it is a real decision — it is not the same as adding an independent church, and
 * the prompt that asks for permission must be able to say whose records change.
 */
export function linkableChurchesOf(input: {
  organizationId: string;
  churches: readonly OrgChurchRow[];
  organizationNames: Readonly<Record<string, string>>;
}): LinkableChurch[] {
  return input.churches
    .filter((church) => (church.organizationId ?? null) !== input.organizationId)
    .map((church) => {
      const ownerId = church.organizationId ?? null;
      return {
        churchId: church.churchId,
        name: church.name,
        ownedBy: ownerId ? (input.organizationNames[ownerId] ?? "another organization") : null,
        takesFromElsewhere: Boolean(ownerId),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** What linking a whole district would do, before anything is written. */
export type BulkLinkPlan = {
  /** Churches that would be linked, independent ones first. */
  willLink: LinkableChurch[];
  /** Churches already in this organization — linking them again changes nothing. */
  alreadyHere: number;
  /** Churches that would be taken out of another organization. */
  fromElsewhere: LinkableChurch[];
  /** One sentence a person can read before pressing the button. */
  sentence: string;
};

/**
 * The preview for "link every church in this district".
 *
 * `candidates` is already limited to the district by the caller, because a row
 * carries its district's name and not its id.
 *
 * The point of the preview is the sentence: a leader pressing one button should
 * be told how many churches change hands and how many of those leave another
 * organization, without having to count the list themselves.
 */
export function bulkLinkPlan(input: {
  organizationId: string;
  candidates: readonly OrgChurchRow[];
  organizationNames: Readonly<Record<string, string>>;
}): BulkLinkPlan {
  const linkable = linkableChurchesOf({
    organizationId: input.organizationId,
    churches: input.candidates,
    organizationNames: input.organizationNames,
  });
  const alreadyHere = input.candidates.length - linkable.length;
  const fromElsewhere = linkable.filter((church) => church.takesFromElsewhere);

  const willLinkCount = linkable.length;
  let sentence: string;
  if (willLinkCount === 0) {
    sentence = "Every church here already belongs to this organization.";
  } else if (fromElsewhere.length === 0) {
    sentence =
      willLinkCount === 1
        ? "1 church will be linked. Its records stay its own."
        : `${willLinkCount} churches will be linked. Their records stay their own.`;
  } else {
    sentence =
      `${willLinkCount} ${willLinkCount === 1 ? "church" : "churches"} will be linked, ` +
      `and ${fromElsewhere.length} of them leave ` +
      `${fromElsewhere.length === 1 ? "another organization" : "other organizations"}: ` +
      `${fromElsewhere.map((church) => church.ownedBy ?? "another organization").join(", ")}.`;
  }

  return { willLink: linkable, alreadyHere, fromElsewhere, sentence };
}

/** The numbers and the gaps the organization panel shows above its list. */
export type OrganizationFacts = {
  churches: number;
  people: number;
  /** True when this organization has named its mother church. */
  hasMotherChurch: boolean;
  /** Churches inside no district — grouped nowhere, so no regional leader sees them. */
  ungrouped: number;
  /** Churches with nobody on the roll yet. */
  empty: number;
  /** Technical one-liner: what this organization is made of, in numbers. */
  summary: string;
};

export function organizationFacts(input: {
  headquartersChurchId: string | null;
  owned: readonly OrgChurchRow[];
}): OrganizationFacts {
  const churches = input.owned.length;
  const people = input.owned.reduce((total, church) => total + (church.memberCount ?? 0), 0);
  const ungrouped = input.owned.filter((church) => !(church.districtName ?? "").trim()).length;
  const empty = input.owned.filter((church) => (church.memberCount ?? 0) === 0).length;
  const hasMotherChurch = Boolean(input.headquartersChurchId);

  const parts = [
    `${churches} ${churches === 1 ? "church" : "churches"}`,
    `${people.toLocaleString("en-PH")} ${people === 1 ? "person" : "people"}`,
  ];
  if (!hasMotherChurch && churches > 0) parts.push("no mother church named");
  if (ungrouped > 0) parts.push(`${ungrouped} in no district`);
  if (empty > 0) parts.push(`${empty} with no one on the roll`);

  return {
    churches,
    people,
    hasMotherChurch,
    ungrouped,
    empty,
    summary: parts.join(" · "),
  };
}

/** One labelled line of how a church connects, for a chip or a table cell. */
export type ConnectionLine = { label: string; value: string; warn: boolean };

/**
 * The three ways a church is connected, spelled out.
 *
 * Returned in a fixed order — grouping, ownership, bond — so two churches shown
 * side by side always read the same way down the page.
 */
export function connectionLines(input: {
  church: OrgChurchRow;
  organizationName: string | null;
  isMotherChurch: boolean;
}): ConnectionLine[] {
  const region = (input.church.regionName ?? "").trim();
  const district = (input.church.districtName ?? "").trim();
  // All four combinations are named. A church that sits in a district but carries
  // no region is a real gap — a regional leader's seat resolves through the region,
  // so that church is outside every region seat — and saying "independent" there
  // would tell a leader the opposite of the truth.
  let grouping: string;
  if (region && district) grouping = `${region} · ${district}`;
  else if (district) grouping = `No region · ${district}`;
  else if (region) grouping = `${region} · no district`;
  else grouping = "Independent · no region or district";

  return [
    { label: "Grouping", value: grouping, warn: !region || !district },
    {
      label: "Ownership",
      value: input.organizationName ?? "Its own records",
      warn: false,
    },
    {
      label: "Bond",
      value: input.isMotherChurch ? "Mother church" : region || district ? "Member church" : "Standalone",
      warn: false,
    },
  ];
}
