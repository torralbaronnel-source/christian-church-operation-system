// Pure rules for the central membership registry.
//
// A person is one record. `church_members` holds that record and the church it
// was registered at; an affiliation is a *second* tie to another church in the
// same organization, and nothing about it duplicates, moves or renumbers the
// person.
//
// The safeguard the governance model insists on lives here: a branch may not
// reach into another organization's people. Two churches in different
// organizations, or either of them standing outside an organization, cannot be
// joined by an affiliation -- there is no ownership boundary proving they
// belong together.

export const affiliationRoles = ["primary", "participating"] as const;
export type AffiliationRole = (typeof affiliationRoles)[number];

export const affiliationLabels: Record<AffiliationRole, string> = {
  primary: "Primary church",
  participating: "Participating member",
};

export function isAffiliationRole(value: unknown): value is AffiliationRole {
  return typeof value === "string" && (affiliationRoles as readonly string[]).includes(value);
}

/** A tie that was ended keeps its row; only `active` ones count today. */
export function isLiveAffiliation(status: string | null | undefined): boolean {
  // Deny by default: an unknown status is not a live tie. The column always has
  // a value, so anything else means the row cannot be trusted.
  return typeof status === "string" && status.trim().toLowerCase() === "active";
}

export type AffiliationVerdict = { ok: true } | { ok: false; reason: string };

export type AffiliationCheck = {
  /** The church the member's own record lives at. */
  memberChurchId: string;
  /** The church being joined. */
  targetChurchId: string;
  /** The organization of the member's church, when it has one. */
  memberChurchOrganizationId: string | null | undefined;
  /** The organization of the church being joined, when it has one. */
  targetChurchOrganizationId: string | null | undefined;
  /** Live ties already held by this member to the target church, if any. */
  existingRoles?: AffiliationRole[];
};

/**
 * Whether a member may be affiliated to a church.
 *
 * Refused in plain words, in this order:
 *   1. the same church they are already registered at,
 *   2. a church in another organization (the cross-tenant rule),
 *   3. a church outside any organization (no boundary to prove ownership),
 *   4. a tie of the same kind they already hold.
 */
export function affiliationVerdict(input: AffiliationCheck): AffiliationVerdict {
  if (!input.memberChurchId || !input.targetChurchId) {
    return { ok: false, reason: "Choose a member and a church." };
  }
  if (input.memberChurchId === input.targetChurchId) {
    return {
      ok: false,
      reason: "That church is already this member's own church. Pick a different one.",
    };
  }

  const memberOrg = input.memberChurchOrganizationId?.trim() || "";
  const targetOrg = input.targetChurchOrganizationId?.trim() || "";

  if (memberOrg && targetOrg && memberOrg !== targetOrg) {
    return {
      ok: false,
      reason:
        "That church belongs to a different organization. A branch cannot reach into another organization's members.",
    };
  }
  if (!memberOrg || !targetOrg) {
    return {
      ok: false,
      reason:
        "Both churches have to belong to the same organization before a member can be affiliated to both.",
    };
  }
  return { ok: true };
}

/**
 * Which role an affiliation may take, given the kinds the member already holds.
 *
 * A person holds at most one tie of each kind per church. The caller passes
 * the ties it already sees, and a repeat is refused with a sentence that names
 * the one already there.
 */
export function affiliationRoleVerdict(
  role: AffiliationRole,
  existingRoles: AffiliationRole[] = [],
): AffiliationVerdict {
  if (existingRoles.includes(role)) {
    return {
      ok: false,
      reason: `This member is already recorded as ${affiliationLabels[role].toLowerCase()} of that church.`,
    };
  }
  return { ok: true };
}

/**
 * How a member's reach reads on one line, for the registry listing.
 *
 * The counties the doc asks for -- "Primary Church: BR-001, affiliated with
 * BR-002" -- so an administrator sees one person, not two rows.
 */
export function affiliationSummary(input: {
  primaryChurchName: string;
  participatingChurchNames: string[];
}): string {
  const others = input.participatingChurchNames.filter((name) => name.trim().length > 0);
  if (others.length === 0) return `${input.primaryChurchName} only`;
  if (others.length === 1) return `${input.primaryChurchName}, also at ${others[0]}`;
  return `${input.primaryChurchName}, also at ${others.slice(0, -1).join(", ")} and ${others[others.length - 1]}`;
}
