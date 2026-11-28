import { isGovernanceModel, type GovernanceModel } from "@/features/organization/organization-directory";

/**
 * Access across churches that share one organization.
 *
 * Two churches inside a centralized organization are one house with two wings:
 * the same person may serve both, and a leader of the whole network may act
 * beyond the wing they happen to be standing in. Tenancy is not erased by that
 * — an independent church, a federated unit with its own rule, and a policy a
 * parent has restricted all stay shut — so every decision here is deny-by-
 * default and names the reason it refused.
 *
 * The rules are pure so they can be read and tested without a database.
 */

/** What the organization says about this subject, and what the person holds. */
export type OrganizationAccessInput = {
  /** The organization both churches belong to, when they share one. */
  organizationId: string | null | undefined;
  /** The organization's governance model. Anything unknown is treated as centralized. */
  governance: string | null | undefined;
  /** The caller's own church. */
  fromChurchId: string | null | undefined;
  /** The church the caller wants to reach. */
  toChurchId: string | null | undefined;
  /** True when the caller holds an organization-scope grant for this resource. */
  organizationGrant: boolean;
  /** True when the requested church has restricted this subject to itself. */
  unitRestricted?: boolean;
  /** True when the parent has prohibited this subject below it. */
  parentRestricted?: boolean;
};

export type OrganizationAccessDecision = {
  allowed: boolean;
  /** Plain wording for the audit line and the refusal message. */
  reason: string;
};

const deny = (reason: string): OrganizationAccessDecision => ({ allowed: false, reason });

/**
 * The subjects that never travel between churches, whatever any agreement says.
 *
 * An organization agreement is about *records* — the member register, the
 * attendance sheet, the events calendar. It was never about a church's own
 * housekeeping, and it was never about anything confidential. Naming them here,
 * in one list both the acting path and the reading path consult, is what keeps a
 * closed subject closed: before this existed, a subject with no agreement was
 * carried into a sister church by the grant alone, so branding and the pastors'
 * vault were reachable by anyone holding that permission in both churches.
 */
export const ownChurchResources = [
  "settings",
  "branding",
  "platform-branding",
  "landing-page",
  "support",
  "pastoral-care",
  "account",
] as const;

export type CrossChurchVerdict = {
  /** False when the subject belongs to one church alone. */
  shared: boolean;
  /** Plain wording for a refusal and for the audit line. */
  reason: string;
};

/**
 * May this subject be reached with a sister church at all?
 *
 * Asked before any agreement is read, and answered the same way by a request
 * and by a list, so the two can never disagree about what is shared.
 *
 * The prayer wall is the one deliberate split: the bare subject `prayer` is the
 * public wall the organization governs, while every prayer sub-resource — the
 * intercessors' wall, the pastors' vault — stays inside its own church.
 */
export function crossChurchVerdict(resource: string): CrossChurchVerdict {
  const raw = (resource ?? "").trim();
  if (!raw) return { shared: false, reason: "No subject was named" };
  if (raw.startsWith("prayer.")) {
    return { shared: false, reason: "A private prayer wall stays inside its own church" };
  }
  const root = raw.split(".")[0] ?? raw;
  const shut = ownChurchResources as readonly string[];
  if (shut.includes(root) || shut.includes(raw)) {
    return { shared: false, reason: "That belongs to one church alone, so no agreement carries it" };
  }
  return { shared: true, reason: "This subject may travel between churches of one organization" };
}

/**
 * May a caller acting in `fromChurchId` reach `toChurchId`?
 *
 * Order matters, and it is the order that people get wrong: a prohibition
 * always wins, then self-restriction, then the governance model, and only a
 * remaining case reaches the grant itself.
 */
export function organizationAccess(input: OrganizationAccessInput): OrganizationAccessDecision {
  const from = input.fromChurchId?.trim() ?? "";
  const to = input.toChurchId?.trim() ?? "";
  if (!from || !to) return deny("No church context");
  if (from === to) return { allowed: true, reason: "Same church" };

  const organizationId = input.organizationId?.trim() ?? "";
  if (!organizationId) {
    return deny("These churches do not share an organization");
  }

  const model: GovernanceModel = isGovernanceModel(input.governance ?? "") ? (input.governance as GovernanceModel) : "centralized";

  // A church that runs on its own, and one that has closed this to itself, are
  // both out of reach from a sibling — whatever grant a caller happens to hold.
  if (model === "independent") return deny("This church runs on its own");
  if (input.unitRestricted) return deny("That church has restricted this to itself");
  if (input.parentRestricted) return deny("The organization has prohibited this below it");

  // Sharing an organization is a boundary, not a permission. Without an
  // organization-scope grant the caller stays inside their own church.
  if (!input.organizationGrant) return deny("No organization-scope permission for this");

  return {
    allowed: true,
    reason:
      model === "centralized"
        ? "Same organization, central authority"
        : "Same organization, permitted by its governance",
  };
}

/**
 * The grants an organization-scope permission hands a caller across sibling
 * churches.
 *
 * The person keeps their own church untouched; this only decides what they may
 * additionally do in a sister church of the same organization. Actions are
 * copied one for one and a read is added beside any other action, because a
 * permission engine that can write somewhere it cannot read is a permission
 * engine that lies in the audit log.
 */
export type OrganizationGrant = { resource: string; actions: readonly string[] };

export function siblingGrants(
  decision: OrganizationAccessDecision,
  grants: readonly OrganizationGrant[],
): { resource: string; action: string }[] {
  if (!decision.allowed) return [];
  const out = new Map<string, { resource: string; action: string }>();
  for (const grant of grants) {
    for (const action of grant.actions) {
      out.set(`${grant.resource}:${action}`, { resource: grant.resource, action });
    }
    out.set(`${grant.resource}:read`, { resource: grant.resource, action: "read" });
  }
  return [...out.values()];
}

/** One sentence a refused screen can show instead of a bare "denied". */
export function organizationAccessMessage(decision: OrganizationAccessDecision): string {
  return decision.allowed ? decision.reason : `Cross-church access denied: ${decision.reason}.`;
}
