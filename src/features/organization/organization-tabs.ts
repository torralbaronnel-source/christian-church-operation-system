import { portalUrlForSlug } from "@/lib/portal-requests-directory";

import { governanceDescriptions, governanceLabels } from "./organization-directory";

/**
 * The Organization module is three jobs, not one long page.
 *
 * Grouping a church, deciding who owns its records, and deciding who may open its
 * portal are different questions asked by different people. Putting them on one
 * scrolling page meant an operator had to read past two of them to reach the third,
 * and the page grew a 3,000-line component holding three unrelated sets of state.
 *
 * The split below is that boundary. These are display rules only: every write
 * still goes through the same server actions, and nothing here authorises
 * anything. A tab that says a church is "open" is describing a stored row, not
 * granting access — the API re-derives that on every request.
 */
export const organizationTabs = ["structure", "governance", "access"] as const;
export type OrganizationTab = (typeof organizationTabs)[number];

export const tabMeta: Record<
  OrganizationTab,
  { label: string; purpose: string; icon: "layers" | "shield" | "key" }
> = {
  structure: {
    label: "Structure",
    purpose: "Where each church is found: regions, districts, and the churches inside them.",
    icon: "layers",
  },
  governance: {
    label: "Governance",
    purpose: "Who owns which records, the model they follow, and how records are shared.",
    icon: "shield",
  },
  access: {
    label: "Access & portal",
    purpose: "The seats that reach each place, and the addresses that open a church portal.",
    icon: "key",
  },
};

/** "1 church" / "2 churches" — a count next to a noun always reads as a sentence. */
export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("en-PH")} ${count === 1 ? one : many}`;
}

export type TabFactsInput = {
  regions: number;
  districts: number;
  churches: number;
  organizations: number;
  seats: number;
  /** Addresses that open more than one church with the same password. */
  sharedLogins: number;
};

/**
 * One short fact line per tab, so an operator can see what sits behind a tab
 * without opening it. Kept out of the badge itself: a bare number ("2") next to
 * "Structure" says nothing about what the 2 counts.
 */
export function tabFacts(input: TabFactsInput): Record<OrganizationTab, string> {
  return {
    structure: `${plural(input.regions, "region", "regions")} · ${plural(input.districts, "district", "districts")} · ${plural(input.churches, "church", "churches")}`,
    governance: `${plural(input.organizations, "organization", "organizations")} · ${plural(input.churches, "church owned", "churches owned")}`,
    access: `${plural(input.seats, "seat", "seats")} · ${plural(input.sharedLogins, "shared login", "shared logins")}`,
  };
}

export type StructureChurchInput = {
  churchId: string;
  name: string;
  slug: string;
  status: string;
  districtId: string | null;
  memberCount: number;
};

export type StructureGap = {
  churchId: string;
  name: string;
  /** What is missing, in the operator's words. */
  reason: string;
  /** True when the gap keeps a regional seat from reaching the church at all. */
  blocksSeat: boolean;
};

/**
 * The churches that need a decision before the structure is finished.
 *
 * Two gaps matter and they are not the same severity. A church in no district is
 * invisible to every regional seat, because a region reaches a church *through* its
 * district — so that one blocks someone's work. A church that is not active is a
 * record to restore, and nobody is locked out by it. They are reported together
 * but not as equals.
 */
export function structureGaps(churches: StructureChurchInput[]): StructureGap[] {
  const gaps: StructureGap[] = [];
  for (const church of churches) {
    if (!church.districtId) {
      gaps.push({
        churchId: church.churchId,
        name: church.name,
        reason: "In no district — a regional seat cannot reach it.",
        blocksSeat: true,
      });
      continue;
    }
    if (church.status !== "active") {
      gaps.push({
        churchId: church.churchId,
        name: church.name,
        reason: `Status is ${church.status}. Nothing inside it was deleted.`,
        blocksSeat: false,
      });
    }
  }
  return gaps.sort((left, right) => Number(right.blocksSeat) - Number(left.blocksSeat));
}

export type OrganizationInput = {
  id: string;
  name: string;
  governance: string;
  headquartersName: string | null;
  churchCount: number;
  memberCount: number;
};

export type ConnectionFact = {
  organizationId: string;
  name: string;
  modelLabel: string;
  /** What the model actually permits, taken from the shared governance table. */
  modelSentence: string;
  /** True when a unit below may set its own policy under this model. */
  unitsMayDiffer: boolean;
  churchCount: number;
  memberCount: number;
  motherName: string | null;
  /** Owned churches that sit in no district, so a regional seat misses them. */
  unplaced: number;
};

/**
 * One row per organization, stating the three connections without adjectives.
 *
 * `unitsMayDiffer` comes from the stored model, not from the screen: it is the same
 * `parentMayOverride` question the server asks before letting a church hold its own
 * policy, restated here as a label. If the two ever disagree the server wins.
 */
export function connectionFacts(
  organizations: OrganizationInput[],
  churches: (StructureChurchInput & { organizationId: string | null })[],
): ConnectionFact[] {
  return organizations
    .map((organization) => {
      const owned = churches.filter((church) => church.organizationId === organization.id);
      return {
        organizationId: organization.id,
        name: organization.name,
        modelLabel: governanceLabels[organization.governance as keyof typeof governanceLabels] ?? organization.governance,
        modelSentence:
          governanceDescriptions[
            organization.governance as keyof typeof governanceDescriptions
          ] ?? "No description is stored for this model.",
        unitsMayDiffer: organization.governance === "federated" || organization.governance === "hybrid",
        churchCount: owned.length,
        memberCount: owned.reduce((total, church) => total + (church.memberCount ?? 0), 0),
        motherName: organization.headquartersName,
        unplaced: owned.filter((church) => !church.districtId).length,
      };
    })
    .sort((left, right) => right.churchCount - left.churchCount || left.name.localeCompare(right.name));
}

/**
 * Churches that belong to no organization.
 *
 * They are not a fault — an independent church is the platform's normal case — but
 * an operator reading a governance page needs to know that these churches are
 * outside every policy on it, so no sharing rule above them applies.
 */
export function independentChurches(
  churches: (StructureChurchInput & { organizationId: string | null })[],
): StructureChurchInput[] {
  return churches.filter((church) => !church.organizationId);
}

export type PortalOpening = {
  churchId: string;
  name: string;
  /** The address a person types to reach this church's portal. */
  address: string;
  status: string;
  rollSize: number;
  /** Where it sits, or a sentence saying it sits nowhere. */
  place: string;
  /** The organization whose records these are, or that they are its own. */
  records: string;
};

/**
 * The portal door for each church: its own address, and whose records sit behind it.
 *
 * The address is derived from the slug through the same helper the portal-requests
 * screen uses, so a church's door cannot be spelled two ways in two screens. That
 * helper returns a bare host (`grace.coss.life`), so the scheme is added here: the
 * value is used as a link, and a bare host handed to a link would open a path on
 * the console's own domain instead of the church's. The custom-domain case is
 * deliberately not guessed here: a church on its own domain still resolves through
 * the platform address, and inventing a second URL from a field this page never
 * loads would be a lie the operator cannot check.
 */
export function portalOpenings(
  churches: (StructureChurchInput & {
    organizationId: string | null;
    districtName: string | null;
  })[],
  organizations: { id: string; name: string }[],
): PortalOpening[] {
  const names = new Map(organizations.map((organization) => [organization.id, organization.name]));
  return churches
    .map((church) => ({
      churchId: church.churchId,
      name: church.name,
      address: `https://${portalUrlForSlug(church.slug)}`,
      status: church.status,
      rollSize: church.memberCount ?? 0,
      place: church.districtName ?? "In no district",
      records: church.organizationId ? names.get(church.organizationId) ?? "An organization" : "Its own records",
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export type SharedLogin = {
  email: string;
  churchCount: number;
  /** True when this address also signs in to the platform console. */
  platform: boolean;
  /** How many distinct accounts this address still points at; 1 is healthy. */
  logins: number;
};

/**
 * One address, already grouped by the login registry.
 *
 * The shape is the registry's own reply rather than a second read: the console
 * already asks it for every address and its churches, and asking twice would cost
 * two scans of the same tables to draw one page.
 */
export type LoginGroup = {
  email: string;
  workosUserIds: string[];
  churches: string[];
  platform: boolean;
};

/**
 * Addresses that open more than one church — the multi-church case working as meant.
 *
 * This is the goal of one login per address, not a fault: a person who runs two
 * churches should appear here with `churchCount: 2`. A fault is `logins > 1`, which
 * is the duplicate repair queue and is reported separately so the two are never
 * confused on screen.
 */
export function sharedLogins(groups: LoginGroup[]): SharedLogin[] {
  const rows: SharedLogin[] = [];
  for (const entry of groups) {
    if (entry.churches.length < 2) continue;
    rows.push({
      email: entry.email,
      churchCount: entry.churches.length,
      platform: entry.platform,
      logins: Math.max(entry.workosUserIds.length, 1),
    });
  }
  return rows.sort(
    (left, right) => right.churchCount - left.churchCount || left.email.localeCompare(right.email),
  );
}

/**
 * Addresses on the platform console that open no church at all.
 *
 * A platform operator running no church is a legitimate seat — they administer the
 * platform, not a congregation. It is reported as a count so nobody reads the
 * missing churches as a data fault.
 */
export function platformOnlyLogins(groups: LoginGroup[]): number {
  let count = 0;
  for (const entry of groups) {
    if (entry.platform && entry.churches.length === 0) count += 1;
  }
  return count;
}
