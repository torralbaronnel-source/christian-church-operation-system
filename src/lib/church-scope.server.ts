import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "./db.server";
import { churches, organizations, organizationalPolicies } from "./schema";
import {
  isPolicyKey,
  resolvePolicy,
} from "@/features/organization/organization-directory";
import { policyKeyForResource } from "@/features/permissions/organization-access.server";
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

    const parent = matching.find((row) => !row.churchId)?.state ?? null;
    for (const church of list) {
      if ((church.organizationId ?? "").trim() !== organizationId) continue;
      const local = matching.find((row) => row.churchId === church.churchId)?.state ?? null;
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
