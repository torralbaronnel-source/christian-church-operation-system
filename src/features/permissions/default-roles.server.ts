import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches, rolePermissions, roles } from "@/lib/schema";
import { permissionResources } from "./permissions-directory";
import { defaultRoleDefinitions, type DefaultRoleDefinition } from "./default-roles";

/** Every resource id the access matrix knows about, so a seeded grant is always visible. */
const knownResources = new Set(permissionResources.map((resource) => resource.id));

export type ProvisionRolesResult = {
  churchId: string;
  created: string[];
  grants: number;
  skipped: string[];
};

function cleanGrants(def: DefaultRoleDefinition) {
  const seen = new Set<string>();
  return def.grants
    .filter((grant) => knownResources.has(grant.resource))
    .filter((grant) => {
      const key = `${grant.resource}:${grant.action}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/**
 * Seed the five baseline roles into one church.
 *
 * Idempotent: a role whose slug already exists in that church is left exactly
 * as it is (its grants may have been edited by the church), so running this
 * twice never overwrites someone's work.
 */
export async function provisionDefaultRoles(churchId: string): Promise<ProvisionRolesResult> {
  const db = await getDb();
  const [church] = await db.select({ id: churches.id }).from(churches).where(eq(churches.id, churchId)).limit(1);
  if (!church) throw new Error("That church no longer exists.");

  const existing = await db
    .select({ id: roles.id, slug: roles.slug })
    .from(roles)
    .where(eq(roles.churchId, churchId));

  const created: string[] = [];
  const skipped: string[] = [];
  let grants = 0;

  for (const def of defaultRoleDefinitions) {
    if (existing.some((row) => row.slug === def.slug)) {
      skipped.push(def.slug);
      continue;
    }
    const roleId = `rol_${crypto.randomUUID()}`;
    const clean = cleanGrants(def);
    await db.transaction(async (tx) => {
      await tx.insert(roles).values({
        id: roleId,
        churchId,
        slug: def.slug,
        name: def.name,
        description: def.description,
      });
      if (clean.length) {
        await tx.insert(rolePermissions).values(
          clean.map((grant) => ({
            id: `rpm_${crypto.randomUUID()}`,
            churchId,
            roleId,
            resource: grant.resource,
            action: grant.action,
          })),
        );
      }
    });
    created.push(def.slug);
    grants += clean.length;
  }

  return { churchId, created, grants, skipped };
}

/** Which of the baseline roles a church is still missing. */
export async function missingDefaultRoles(churchId: string): Promise<string[]> {
  const db = await getDb();
  const existing = await db.select({ slug: roles.slug }).from(roles).where(and(eq(roles.churchId, churchId)));
  return defaultRoleDefinitions
    .map((role) => role.slug)
    .filter((slug) => !existing.some((row) => row.slug === slug));
}
