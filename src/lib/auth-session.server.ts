// Server-only session recognition for CCOS.
//
// Two tiers sign in here: church people (tenant staff) and platform operators
// (owner / admin / moderator). A platform operator is resolved from
// `platform_users` and is NEVER looked up in, or written to, a church's people
// roll — that is what keeps church directories clean.
//
// Never import this from a route or a component file.

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { people, platformUsers } from "@/lib/schema";
import { effectivePersonAccess } from "@/features/permissions/permissions.server";
import type { PermissionAction } from "@/features/permissions/permissions-directory";

export type PlatformRole = "owner" | "admin" | "moderator";

export const platformRoles: readonly PlatformRole[] = ["owner", "admin", "moderator"];

export const platformRoleLabels: Record<PlatformRole, string> = {
  owner: "Platform Owner",
  admin: "Platform Admin",
  moderator: "Platform Moderator",
};

/** Role slugs that stand in for each platform tier, matching the role catalog. */
export const platformRoleSlugs: Record<PlatformRole, string> = {
  owner: "platform-owner",
  admin: "platform-admin",
  moderator: "platform-moderator",
};

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === "string" && (platformRoles as readonly string[]).includes(value);
}

/** The synthetic profile shown by /me. It is never written to a tenant table. */
export type PlatformProfile = {
  id: string;
  email: string;
  fullName: string;
  jobTitle: string;
  roleSlug: string;
  platformRole: PlatformRole;
  churchId: null;
  tenant: false;
  synthetic: true;
};

export type SessionIdentity =
  | { tier: "platform"; profile: PlatformProfile }
  | { tier: "tenant"; personId: string; churchId: string; fullName: string; roleSlug: string };

export type ActionDecision = { allowed: boolean; reason: string };

const base = (email: string | null | undefined) => email?.trim().toLowerCase() ?? "";

/** The platform operator behind a WorkOS user id or email, if any. */
export async function findPlatformUser(input: { workosUserId?: string | null | undefined; email?: string | null | undefined }) {
  const db = await getDb();
  const email = base(input.email);
  const workosUserId = input.workosUserId?.trim() ?? "";
  if (workosUserId) {
    const [row] = await db.select().from(platformUsers).where(eq(platformUsers.workosUserId, workosUserId)).limit(1);
    if (row) return row;
  }
  if (!email) return null;
  const [row] = await db.select().from(platformUsers).where(eq(platformUsers.email, email)).limit(1);
  return row ?? null;
}

/** An invisible, synthetic profile for a platform operator — no tenant row exists. */
export function platformProfile(row: {
  id: string;
  email: string;
  fullName: string;
  platformRole: string;
}): PlatformProfile {
  const role = isPlatformRole(row.platformRole) ? row.platformRole : "moderator";
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    jobTitle: platformRoleLabels[role],
    roleSlug: platformRoleSlugs[role],
    platformRole: role,
    churchId: null,
    tenant: false,
    synthetic: true,
  };
}

/**
 * Who is signed in, from a WorkOS session payload or the developer console.
 * A platform operator wins over any tenant record, so they never appear twice.
 */
export async function resolveIdentity(input: {
  workosUserId?: string | null | undefined;
  email?: string | null | undefined;
  churchId?: string | null | undefined;
}): Promise<SessionIdentity | null> {
  const operator = await findPlatformUser(input);
  if (operator && operator.status === "active") return { tier: "platform", profile: platformProfile(operator) };
  const email = base(input.email);
  const churchId = input.churchId?.trim() ?? "";
  if (!email || !churchId) return null;
  const db = await getDb();
  const [person] = await db
    .select()
    .from(people)
    .where(and(eq(people.email, email), eq(people.churchId, churchId), eq(people.status, "active")))
    .limit(1);
  if (!person) return null;
  return { tier: "tenant", personId: person.id, churchId, fullName: person.fullName, roleSlug: person.roleSlug };
}

/**
 * May this actor perform `action` on `resource` in this church?
 * Platform Owners bypass every check; everyone else goes through the role
 * grants, overrides and module-head rules. Deny by default.
 */
export async function requireAction(input: {
  actorEmail?: string | null | undefined;
  actorWorkosUserId?: string | null | undefined;
  actorName?: string | null | undefined;
  churchId?: string | null | undefined;
  resource: string;
  action: PermissionAction;
}): Promise<ActionDecision> {
  const operator = await findPlatformUser({ email: input.actorEmail, workosUserId: input.actorWorkosUserId });
  if (operator && operator.status === "active") {
    const role: PlatformRole = isPlatformRole(operator.platformRole) ? operator.platformRole : "moderator";
    if (role === "owner") return { allowed: true, reason: "Platform Owner bypass" };
    // Admins and moderators only hold the platform tools named in their grants.
    if (input.action === "read") return { allowed: true, reason: `${platformRoleLabels[role]} read` };
    return { allowed: false, reason: `${platformRoleLabels[role]} may not ${input.action} church records` };
  }

  const churchId = input.churchId?.trim();
  if (!churchId) return { allowed: false, reason: "No church selected" };
  const db = await getDb();
  const email = base(input.actorEmail);
  const name = input.actorName?.trim() ?? "";
  const rows = email
    ? await db.select().from(people).where(and(eq(people.email, email), eq(people.churchId, churchId), eq(people.status, "active"))).limit(1)
    : name
      ? await db.select().from(people).where(and(eq(people.fullName, name), eq(people.churchId, churchId), eq(people.status, "active"))).limit(1)
      : [];
  const person = rows[0];
  if (!person) return { allowed: false, reason: "Your account is not on this church's staff roll" };
  const decision = await effectivePersonAccess(churchId, person.id, input.resource, input.action);
  return { allowed: decision.allowed, reason: decision.source };
}
