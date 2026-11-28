import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches, organizations, organizationalPolicies, people } from "@/lib/schema";
import { organizationAccess, crossChurchVerdict, type OrganizationAccessDecision } from "./organization-access-directory";
import { isPolicyKey, policyStateOf, resolvePolicy, type PolicyKey } from "@/features/organization/organization-directory";

/**
 * Does this subject reach across the organization, or stay in its own church?
 *
 * This is the one place the two churches of a centralized organization are
 * connected. It reads the organization both churches belong to, its governance
 * model, and the policy row covering the subject — so the answer is the same
 * whether a screen asks or the permission engine does.
 */
export async function organizationReach(input: {
  fromChurchId: string;
  toChurchId: string;
  /** The permission resource being asked about, e.g. `membership` or `finance.expenses`. */
  resource: string;
}): Promise<OrganizationAccessDecision> {
  const from = input.fromChurchId?.trim() ?? "";
  const to = input.toChurchId?.trim() ?? "";
  if (!from || !to) return { allowed: false, reason: "No church context" };
  if (from === to) return { allowed: true, reason: "Same church" };

  // Some subjects belong to one church alone. Refuse before reading any policy,
  // because a door that is meant to be shut needs no agreement to shut it — and
  // this is what stopped housekeeping and confidential subjects travelling
  // between two churches that happen to share an organization.
  const crossing = crossChurchVerdict(input.resource);
  if (!crossing.shared) return { allowed: false, reason: crossing.reason };

  const db = await getDb();
  const rows = await db
    .select({
      churchId: churches.id,
      organizationId: churches.organizationId,
      governance: organizations.governance,
    })
    .from(churches)
    .leftJoin(organizations, eq(organizations.id, churches.organizationId))
    .where(and(eq(churches.status, "active"), isNotNull(churches.organizationId)));

  const mine = rows.find((row) => row.churchId === from);
  const theirs = rows.find((row) => row.churchId === to);
  if (!mine?.organizationId || !theirs?.organizationId) {
    return { allowed: false, reason: "These churches do not share an organization" };
  }
  if (mine.organizationId !== theirs.organizationId) {
    return { allowed: false, reason: "Those two churches belong to different organizations" };
  }

  // Only a subject that names one of the agreement's own policies can be
  // governed by one; anything else is answered by the grant alone.
  const policyKey = policyKeyForResource(input.resource);
  let unitRestricted = false;
  let parentRestricted = false;
  if (policyKey) {
    const policyRows = await db
      .select({
        churchId: organizationalPolicies.churchId,
        policyKey: organizationalPolicies.policyKey,
        state: organizationalPolicies.state,
      })
      .from(organizationalPolicies)
      .where(
        and(
          eq(organizationalPolicies.organizationId, mine.organizationId),
          eq(organizationalPolicies.policyKey, policyKey),
        ),
      );
    const parent = policyStateOf(policyRows, null);
    const local = policyStateOf(policyRows, to);
    const resolved = resolvePolicy({ governance: mine.governance ?? "centralized", parent, local });
    unitRestricted = resolved.effective === "restricted" && resolved.decidedBy !== "parent";
    parentRestricted = resolved.effective === "restricted" && resolved.decidedBy === "parent";
  }

  return organizationAccess({
    organizationId: mine.organizationId,
    governance: mine.governance,
    fromChurchId: from,
    toChurchId: to,
    // A central authority reaches its units. A federated or hybrid organization
    // only reaches a unit whose own rule allows it, which `resolvePolicy`
    // already expressed above.
    organizationGrant: (mine.governance ?? "centralized") === "centralized" || policyKey === null,
    unitRestricted,
    parentRestricted,
  });
}

/**
 * Which agreement subject a permission resource falls under.
 *
 * Only the seven subjects the governance document names are mapped; everything
 * else is governed by the grant alone rather than borrowed from a policy that
 * was never about it.
 */
export function policyKeyForResource(resource: string): PolicyKey | null {
  // The prayer agreement is about the *public wall* only. The warriors wall and
  // the pastors' vault name their own resource, and their confidence is per
  // church, so an agreement about the wall never carries those two into a sister
  // church.
  if (resource.startsWith("prayer.")) return null;
  const root = resource.split(".")[0] ?? resource;
  const exact: Record<string, PolicyKey> = {
    membership: "member_registry",
    members: "member_registry",
    events: "events",
    attendance: "attendance",
    finance: "finance",
    leadership: "leadership",
    transfers: "member_transfers",
    prayer: "prayer",
    roles: "roles",
    // User Management is the screen that hands roles out, so it is governed by
    // the roles agreement. Without this the screen honoured a closed policy
    // while a cross-church request for the same subject was answered by the
    // person's seat alone.
    "users-roles": "roles",
  };
  const key = exact[root] ?? exact[resource];
  return key && isPolicyKey(key) ? key : null;
}

/**
 * The role grants a person already holds elsewhere in the same organization.
 *
 * A person who serves two churches has one login and two rolls; the role they
 * were given in their own church is the record of what they are trusted with.
 * Returning it here is what stops a centralized organization behaving like two
 * strangers — the caller still has to pass `organizationReach` first.
 */
export async function siblingChurchIds(input: {
  fromChurchId: string;
  workosUserId: string | null | undefined;
}): Promise<{ churchId: string; personId: string }[]> {
  const address = input.workosUserId?.trim();
  if (!address) return [];
  const db = await getDb();
  return db
    .select({ churchId: people.churchId, personId: people.id })
    .from(people)
    .where(and(eq(people.workosUserId, address), eq(people.status, "active")));
}
