import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "./db.server";
import { churches, churchRelationships, organizations, organizationalPolicies } from "./schema";
import { recordOwnership, type Ownership } from "@/features/organization/record-ownership";
import {
  isPolicyKey,
  policyStateOf,
  resolvePolicy,
} from "@/features/organization/organization-directory";
import { policyKeyForResource } from "@/features/permissions/organization-access.server";
import { crossChurchVerdict } from "@/features/permissions/organization-access-directory";
import { sharedScope, type ScopeChurch, type SharedScope } from "@/features/organization/shared-scope";

/**
 * The churches one portal's lists read, resolved from the database.
 *
 * This is the function a list read calls instead of filtering a single
 * `church_id`. It answers with the open church alone unless a stored rule says
 * otherwise, so an independent church behaves exactly as it did before sharing
 * existed and no screen has to ask twice.
 *
 * Cost is three reads, not one per sister: the churches, the organization's
 * governance, and the policy rows for this subject. Reads are the budget on the
 * free tier, so this stays flat as a network grows.
 */
export async function readScope(churchId: string, resource: string): Promise<SharedScope> {
  const own = churchId?.trim() ?? "";
  if (!own) return { churchIds: [], churchNames: [], shared: false, label: "No church", reason: "No church context" };

  const db = await getDb();
  const rows = await db
    .select({
      churchId: churches.id,
      slug: churches.slug,
      name: churches.name,
      status: churches.status,
      organizationId: churches.organizationId,
    })
    .from(churches)
    .orderBy(asc(churches.createdAt));

  const list: ScopeChurch[] = rows.map((row) => ({
    churchId: row.churchId,
    slug: row.slug,
    name: row.name,
    status: row.status,
    organizationId: row.organizationId,
  }));

  const mine = list.find((row) => row.churchId === own);
  if (!mine) {
    return { churchIds: [], churchNames: [], shared: false, label: "Unknown church", reason: "That church does not exist" };
  }

  const organizationId = (mine.organizationId ?? "").trim();
  // No organization above it: one church, one register. Saves the other reads.
  if (!organizationId) {
    return sharedScope({ churchId: own, churches: list });
  }

  // A subject that belongs to one church alone never joins a sister's rows,
  // whatever the organization is set to. This is the reading half of the same
  // rule the request path asks, so the two can never disagree.
  const crossing = crossChurchVerdict(resource);
  if (!crossing.shared) {
    return sharedScope({ churchId: own, churches: list, ownChurchOnly: true });
  }

  const [organization] = await db
    .select({ governance: organizations.governance })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  const policyKey = policyKeyForResource(resource);
  let parentRestricted = false;
  const restrictedChurchIds: string[] = [];
  const optedInChurchIds: string[] = [];

  if (policyKey && isPolicyKey(policyKey)) {
    // One query for this subject only: the policy rows for every church of the
    // organization, keyed by the subject the resource maps to.
    const matching = await db
      .select({
        churchId: organizationalPolicies.churchId,
        state: organizationalPolicies.state,
      })
      .from(organizationalPolicies)
      .where(
        and(
          eq(organizationalPolicies.organizationId, organizationId),
          eq(organizationalPolicies.policyKey, policyKey),
        ),
      );

    const parent = policyStateOf(matching, null);
    for (const church of list) {
      if ((church.organizationId ?? "").trim() !== organizationId) continue;
      const local = policyStateOf(matching, church.churchId);
      const resolved = resolvePolicy({ governance: organization?.governance ?? "centralized", parent, local });
      if (resolved.effective !== "restricted") {
        if (resolved.effective === "customized" && resolved.decidedBy === "unit") {
          optedInChurchIds.push(church.churchId);
        }
        continue;
      }
      if (resolved.decidedBy === "parent") parentRestricted = true;
      else if (church.churchId) restrictedChurchIds.push(church.churchId);
    }
  }

  return sharedScope({
    churchId: own,
    governance: organization?.governance ?? null,
    organizationId,
    churches: list,
    parentRestricted,
    restrictedChurchIds,
    optedInChurchIds,
  });
}

/**
 * The ids a query filters with, ready for `inArray`.
 *
 * Kept separate so a caller that only needs the filter never imports the whole
 * scope object, and so an empty scope can never become `inArray(column, [])`,
 * which SQLite reads as "match nothing" and would blank a screen.
 */
export async function readChurchIds(churchId: string, resource: string): Promise<string[]> {
  const scope = await readScope(churchId, resource);
  return scope.churchIds.length > 0 ? scope.churchIds : [churchId];
}

/**
 * The mother church of one church, from the stored relationship rows.
 *
 * Returns null when nobody is recorded as its mother, which is the honest answer
 * for an independent church and for a daughter whose link was never made.
 */
export async function motherChurchIdOf(churchId: string): Promise<string | null> {
  const child = churchId?.trim() ?? "";
  if (!child) return null;
  const db = await getDb();
  const [row] = await db
    .select({ parentChurchId: churchRelationships.parentChurchId })
    .from(churchRelationships)
    .where(
      and(
        eq(churchRelationships.childChurchId, child),
        eq(churchRelationships.status, "active"),
      ),
    )
    .limit(1);
  const parent = (row?.parentChurchId ?? "").trim();
  return parent && parent !== child ? parent : null;
}

/**
 * May the open church change this record?
 *
 * Same church, or the open church is the record's mother church. The mother
 * link is read from the database, never from the request, so a caller cannot
 * claim ownership by naming a church. Two reads at most, and one when the
 * record is the church's own — which is the common case.
 */
export async function ownsRecordOf(input: {
  viewerChurchId: string;
  recordChurchId: string;
  viewerName?: string;
}): Promise<Ownership> {
  const viewer = input.viewerChurchId?.trim() ?? "";
  const record = input.recordChurchId?.trim() ?? "";
  if (!viewer || !record) {
    return { owns: false, via: "none", reason: "No church context for this record." };
  }
  const mother = viewer === record ? null : await motherChurchIdOf(record);
  return recordOwnership({
    viewerChurchId: viewer,
    recordChurchId: record,
    recordMotherChurchId: mother,
    ...(input.viewerName ? { viewerName: input.viewerName } : {}),
  });
}

/**
 * The churches that record this one as their mother church.
 *
 * Used by the roll merge, which is the one action a mother church takes *for* a
 * daughter. Read from the stored link, so it never depends on a name typed in.
 */
export async function daughterChurchesOf(
  churchId: string,
): Promise<{ churchId: string; name: string; slug: string; members: number }[]> {
  const parent = churchId?.trim() ?? "";
  if (!parent) return [];
  const db = await getDb();
  const rows = await db
    .select({
      churchId: churches.id,
      name: churches.name,
      slug: churches.slug,
    })
    .from(churchRelationships)
    .innerJoin(churches, eq(churches.id, churchRelationships.childChurchId))
    .where(
      and(
        eq(churchRelationships.parentChurchId, parent),
        eq(churchRelationships.status, "active"),
      ),
    )
    .orderBy(asc(churches.name));

  return rows.map((row) => ({ churchId: row.churchId, name: row.name, slug: row.slug, members: 0 }));
}

/** Every active church in one organization, for a screen that explains the scope. */
export async function organizationChurches(organizationId: string): Promise<{ churchId: string; name: string; slug: string }[]> {
  const id = organizationId?.trim() ?? "";
  if (!id) return [];
  const db = await getDb();
  const rows = await db
    .select({ churchId: churches.id, name: churches.name, slug: churches.slug })
    .from(churches)
    .where(inArray(churches.organizationId, [id]))
    .orderBy(asc(churches.name));
  return rows;
}
