import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { auditLogs, churches, customPermissions, moduleHeads, people, personRoleAssignments, rolePermissions, roles, userPermissionOverrides } from "@/lib/schema";
import { grantSchema, overrideSchema, resolveAccess, permissionResources, permissionActions, customResourceId, createResourceSchema, isCustomResource, isKnownResource, mergeRoleList, roleIsOwnedBy, sharedRoleRefusal, assignmentIsLive, liveAssignments, liveRoleNames, mergedRoleGrants, roleNamesLabel, type AccessAssignment, type AccessPerson, type AccessRole, type AccessWorkspace, type Grant, type PermissionAction, type savePersonAccessSchema, type saveRoleSchema } from "./permissions-directory";
import type { z } from "zod";
import { churchAllowsAction, type ChurchStatus } from "@/lib/church-directory";
import { readScope } from "@/lib/church-scope.server";

/**
 * The roles a sister church of this organization has made shareable.
 *
 * A shared role is a template this church may hand out, never rewrite: the
 * grants stay filed under the church that created them, so there is exactly one
 * place to change them. Resolved through the `roles` agreement subject, so a
 * church that closed it sees only its own roles, and an independent church pays
 * one read and gets nothing back.
 */
async function sharedRolesFor(churchId: string): Promise<AccessRole[]> {
  const scope = await readScope(churchId, "roles");
  const others = scope.churchIds.filter((id) => id !== churchId);
  if (!others.length) return [];
  const db = await getDb();
  const [roleRows, grants] = await Promise.all([
    db.select().from(roles).where(inArray(roles.churchId, others)),
    db.select().from(rolePermissions).where(inArray(rolePermissions.churchId, others)),
  ]);
  const nameOf = (id: string) => scope.churchNames[scope.churchIds.indexOf(id)] ?? id;
  return roleRows
    .map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description ?? "",
      grants: grants
        .filter((g) => g.roleId === row.id && isKnownResource(g.resource))
        .map((g) => grantSchema.parse(g)),
      churchId: row.churchId ?? "",
      churchName: nameOf(row.churchId ?? ""),
    }))
    .sort((a, b) => a.churchName.localeCompare(b.churchName) || a.name.localeCompare(b.name));
}

/**
 * The grants of one role that belongs to a sister church.
 *
 * Read only when a person's stored role is not one of this church's own, which
 * is the uncommon case — a seat handed a shared template. The everyday check
 * pays nothing extra, because the role is already in the workspace read.
 */
async function sharedRoleGrants(
  churchId: string,
  roleId: string,
): Promise<{ name: string; grants: Grant[] } | null> {
  const db = await getDb();
  const [row] = await db
    .select({ id: roles.id, name: roles.name, churchId: roles.churchId })
    .from(roles)
    .where(eq(roles.id, roleId))
    .limit(1);
  const owner = (row?.churchId ?? "").trim();
  if (!row || !owner || owner === churchId) return null;
  const scope = await readScope(churchId, "roles");
  if (!scope.churchIds.includes(owner)) return null;
  const grants = await db
    .select()
    .from(rolePermissions)
    .where(and(eq(rolePermissions.churchId, owner), eq(rolePermissions.roleId, roleId)));
  return {
    name: row.name,
    grants: grants.filter((g) => isKnownResource(g.resource)).map((g) => grantSchema.parse(g)),
  };
}

/** Every grant a person's live roles give them, own roles and shared ones alike. */
async function resolveLiveRoles(
  churchId: string,
  workspace: AccessWorkspace,
  person: AccessPerson,
): Promise<{ grants: Grant[]; names: string[] }> {
  // The merge is done on the roles this church owns; anything left over belongs to
  // a sister church and is read on demand, which keeps the everyday check free.
  const { grants, missingRoleIds } = mergedRoleGrants(person, workspace.roles);
  // The label is read from the same rule the grants are, so a person is never
  // named with an office that grants nothing here - an organization-wide
  // appointment stays on the record without becoming their church role.
  const names = liveRoleNames(person, workspace.roles);
  if (!missingRoleIds.length) return { grants, names };
  const shared = await Promise.all(missingRoleIds.map((id) => sharedRoleGrants(churchId, id)));
  for (const role of shared) {
    if (!role) continue;
    grants.push(...role.grants);
    names.push(role.name);
  }
  return { grants, names };
}

export async function accessWorkspace(
  churchId: string,
  options: { withSharedRoles?: boolean } = {},
): Promise<AccessWorkspace> {
  const db = await getDb();
  const [church] = await db.select().from(churches).where(eq(churches.id, churchId));
  if (!church) throw new Error("Church not found");
  const [roleRows, grants, personRows, assignments, overrides, heads, customRows] = await Promise.all([
    db.select().from(roles).where(eq(roles.churchId, churchId)),
    db.select().from(rolePermissions).where(eq(rolePermissions.churchId, churchId)),
    db.select().from(people).where(eq(people.churchId, churchId)),
    db.select().from(personRoleAssignments).where(eq(personRoleAssignments.churchId, churchId)),
    db.select().from(userPermissionOverrides).where(eq(userPermissionOverrides.churchId, churchId)),
    db.select().from(moduleHeads).where(eq(moduleHeads.churchId, churchId)),
    db.select().from(customPermissions).where(eq(customPermissions.churchId, churchId)),
  ]);
  // A stored grant can name a resource that has since been retired from the
  // catalogue, e.g. the finance team tab that moved into User Management. Such a
  // grant is dead weight, not a reason to fail: it is dropped here so one retired
  // name can never deny a member every other permission they still hold.
  const ownRoles: AccessRole[] = roleRows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description ?? "",
    grants: grants
      .filter((g) => g.roleId === r.id && isKnownResource(g.resource))
      .map((g) => grantSchema.parse(g)),
    churchId,
  }));
  // Only the screens that hand roles out pay for the sister churches' roles; a
  // permission check reads them on demand, through `sharedRoleGrants`. Reads are
  // the budget on the free tier, and the check runs on every protected request.
  // The merge drops a sister's role whose slug this church already has, so one
  // role is never listed twice just because both churches seeded it.
  const workspaceRoles: AccessRole[] = options.withSharedRoles
    ? mergeRoleList(ownRoles, await sharedRolesFor(churchId))
    : ownRoles;
  // One person may hold several roles at once. Every appointment is listed, live
  // and lapsed, so the screen can show an expiring office and a revoked one rather
  // than pretending the person has a single job title.
  const assignmentsOf = (personId: string): AccessAssignment[] =>
    assignments
      .filter((row) => row.personId === personId)
      .map((row) => ({
        id: row.id,
        roleId: row.roleId,
        // A row written before appointments carried a status reads as an active
        // one: that is what every one of them meant.
        status: row.status ?? "active",
        assignedAt: row.assignedAt ?? "",
        expiresAt: row.expiresAt ?? null,
        assignedBy: row.assignedBy ?? "",
        scope: row.scope ?? "church",
      }));
  return { churchId, roles: workspaceRoles, resources: customRows.map(r => ({ id: r.id, name: r.name })), people: personRows.map(p => {
    const appointments = assignmentsOf(p.id);
    const live = appointments.filter((row) => assignmentIsLive(row));
    return {
      id: p.id,
      fullName: p.fullName,
      status: p.status,
      roleSlug: p.roleSlug,
      // The first live role, for the places that show one label.
      roleId: live[0]?.roleId ?? appointments[0]?.roleId ?? null,
      assignments: appointments,
      overrides: overrides.filter(o => o.personId === p.id && isKnownResource(o.resource)).map(o => overrideSchema.parse(o)),
      heads: heads.filter(h => h.personId === p.id).map(h => ({ resource: h.resource, title: h.customTitle, canDelegate: h.canDelegate })),
    };
  }) };
}
function audit(actor: string, churchId: string, entityId: string, summary: string, before: unknown, after: unknown) {
  return { id: crypto.randomUUID(), actor, action: "update", entity: "permissions", entityId, churchId, summary, beforeJson: JSON.stringify(before), afterJson: JSON.stringify(after) };
}
export async function createCustomPermission(churchId: string, input: z.infer<typeof createResourceSchema>, actor: string) {
  const db = await getDb();
  const [church] = await db.select({ id: churches.id }).from(churches).where(eq(churches.id, churchId)).limit(1);
  if (!church) throw new Error("Church not found");
  const name = input.name.trim();
  const id = customResourceId(name);
  if (!id) throw new Error("Give the permission a name with letters or numbers");
  const existing = await db.select({ id: customPermissions.id }).from(customPermissions).where(and(eq(customPermissions.churchId, churchId), eq(customPermissions.id, id))).limit(1);
  if (existing.length) throw new Error("This church already has a permission with that name");
  await db.transaction(async tx => {
    await tx.insert(customPermissions).values({ id, churchId, name, createdBy: actor });
    await tx.insert(auditLogs).values(audit(actor, churchId, id, `Created granular permission ${name}`, null, { resource: id, name }));
  });
  return { id, name };
}
export async function saveAccessRole(churchId: string, input: z.infer<typeof saveRoleSchema>, actor: string) {
  const db = await getDb();
  const workspace = await accessWorkspace(churchId, { withSharedRoles: true });
  const existing = input.id ? workspace.roles.find(r => r.id === input.id) : undefined;
  if (input.id && !existing) throw new Error("Role not found in this church");
  // A role a sister church owns is handed out here, never rewritten here. Its
  // grants are that church's authority, and two screens editing one row would
  // quietly change what a sister's people may do.
  if (existing && !roleIsOwnedBy(existing, churchId)) throw new Error(sharedRoleRefusal(existing));
  const id = existing?.id ?? crypto.randomUUID();
  const grants = Array.from(new Map(input.grants.map(g => [`${g.resource}:${g.action}`, g])).values());
  // A custom permission must belong to this church; one borrowed from another
  // tenant would grant access nobody here created.
  for (const g of grants) if (isCustomResource(g.resource) && !workspace.resources?.some(r => r.id === g.resource)) throw new Error("That permission belongs to another church");
  for (const g of [...grants]) if (g.action !== "read" && !grants.some(r => r.resource === g.resource && r.action === "read")) grants.push({ resource: g.resource, action: "read" });
  await db.transaction(async tx => {
    if (existing) await tx.update(roles).set({ name: input.name, description: input.description }).where(and(eq(roles.id, id), eq(roles.churchId, churchId)));
    else await tx.insert(roles).values({ id, churchId, slug: `custom-${id}`, name: input.name, description: input.description });
    await tx.delete(rolePermissions).where(and(eq(rolePermissions.churchId, churchId), eq(rolePermissions.roleId, id)));
    if (grants.length) await tx.insert(rolePermissions).values(grants.map(g => ({ ...g, id: crypto.randomUUID(), churchId, roleId: id })));
    await tx.insert(auditLogs).values(audit(actor, churchId, id, `Updated role ${input.name}`, existing ?? null, { ...input, grants }));
  });
}
export async function savePersonAccess(churchId: string, personId: string, input: z.infer<typeof savePersonAccessSchema>, actor: string) {
  const db = await getDb();
  const workspace = await accessWorkspace(churchId, { withSharedRoles: true });
  const before = workspace.people.find(p => p.id === personId);
  if (!before) throw new Error("Person not found in this church");
  // The screen sends the whole set of roles the person should hold. The older
  // single-role shape is still accepted so a client built before multi-role keeps
  // working, and both funnel into one list.
  const asked = input.roles?.length ? input.roles : input.roleId ? [{ roleId: input.roleId, expiresAt: null }] : [];
  const wanted = Array.from(new Map(asked.map(row => [row.roleId, row])).values());
  for (const row of wanted) if (!workspace.roles.some(role => role.id === row.roleId)) throw new Error("Role belongs to another church");
  for (const o of input.overrides) if (isCustomResource(o.resource) && !workspace.resources?.some(r => r.id === o.resource)) throw new Error("That permission belongs to another church");
  const roleName = (roleId: string) => workspace.roles.find(role => role.id === roleId)?.name ?? "a role from another church";
  const day = (value: string | null | undefined) => (value ?? "").trim().slice(0, 10) || null;
  // Only roles this church can see are settled here. An appointment against a role
  // whose sharing has since been closed is left exactly as it is, so closing a
  // policy can never quietly strip somebody of a role that was given to them.
  const visible = before.assignments.filter(row => workspace.roles.some(role => role.id === row.roleId));
  const askedRoleIds = new Set(wanted.map(row => row.roleId));
  const dropping = visible.filter(row => !askedRoleIds.has(row.roleId));
  const adding = wanted.filter(row => !before.assignments.some(a => a.roleId === row.roleId));
  const keeping = wanted.filter(row => before.assignments.some(a => a.roleId === row.roleId));
  await db.transaction(async tx => {
    // A removed role takes away only what it gave: the person's other roles and
    // their individual exceptions are untouched by this delete.
    if (dropping.length) await tx.delete(personRoleAssignments).where(inArray(personRoleAssignments.id, dropping.map(row => row.id)));
    for (const row of keeping) {
      await tx.update(personRoleAssignments)
        .set({ expiresAt: day(row.expiresAt), status: "active" })
        .where(and(
          eq(personRoleAssignments.churchId, churchId),
          eq(personRoleAssignments.personId, personId),
          eq(personRoleAssignments.roleId, row.roleId),
        ));
    }
    if (adding.length) await tx.insert(personRoleAssignments).values(adding.map(row => ({
      id: crypto.randomUUID(),
      churchId,
      personId,
      roleId: row.roleId,
      status: "active",
      assignedAt: new Date().toISOString(),
      expiresAt: day(row.expiresAt),
      assignedBy: actor,
      scope: "church",
    })));
    await tx.delete(userPermissionOverrides).where(and(eq(userPermissionOverrides.churchId, churchId), eq(userPermissionOverrides.personId, personId)));
    const overrides = Array.from(new Map(input.overrides.map(o => [`${o.resource}:${o.action}`, o])).values());
    if (overrides.length) await tx.insert(userPermissionOverrides).values(overrides.map(o => ({ ...o, id: crypto.randomUUID(), churchId, personId, reason: input.reason, updatedBy: actor })));
    await tx.delete(moduleHeads).where(and(eq(moduleHeads.churchId, churchId), eq(moduleHeads.personId, personId)));
    const heads = Array.from(new Map(input.heads.map(h => [h.resource, h])).values());
    if (heads.length) await tx.insert(moduleHeads).values(heads.map(h => ({ id: crypto.randomUUID(), churchId, personId, resource: h.resource, customTitle: h.title, canDelegate: h.canDelegate })));
    await tx.insert(auditLogs).values(audit(actor, churchId, personId, `Updated access for ${before.fullName}: ${input.reason}`, before, input));
    // Each appointment change is its own line, so a role somebody was given is
    // never confused with a one-off exception in the history.
    const roleLines = [
      ...adding.map(row => audit(actor, churchId, personId, `Gave ${roleName(row.roleId)} to ${before.fullName}${day(row.expiresAt) ? ` until ${day(row.expiresAt)}` : ""}: ${input.reason}`, null, { roleId: row.roleId, expiresAt: day(row.expiresAt) })),
      ...dropping.map(row => audit(actor, churchId, personId, `Took ${roleName(row.roleId)} from ${before.fullName}: ${input.reason}`, { roleId: row.roleId }, null)),
    ];
    if (roleLines.length) await tx.insert(auditLogs).values(roleLines);
  });
}
export async function effectivePersonAccess(churchId: string, personId: string, resource: string, action: PermissionAction) {
  const workspace = await accessWorkspace(churchId);
  const person = workspace.people.find(p => p.id === personId);
  if (!person || person.status !== "active") return { allowed: false, source: "Inactive or missing user" };
  const db = await getDb();
  const [church] = await db.select().from(churches).where(eq(churches.id, churchId));
  // An archived church keeps its history readable but may be written to by nobody
  // until it is reactivated; a suspended or pending one is shut entirely.
  if (!church || !churchAllowsAction(church.status as ChurchStatus, action)) {
    return { allowed: false, source: church?.status === "archived" ? "Archived church is read-only" : "Inactive church" };
  }
  let enabled: string[] = [];
  try { enabled = JSON.parse(church.enabledModules); } catch { return { allowed: false, source: "Module disabled" }; }
  // A seat may hold roles this church does not own: templates shared by a sister
  // church of the same organization. They are fetched only when the role is not
  // already here, so an ordinary seat still costs no extra read. Every live role
  // is merged - a Treasurer who is also a Youth Leader gets the union of both.
  const grants: Grant[] = (await resolveLiveRoles(churchId, workspace, person)).grants;
  for (const head of person.heads) {
    for (const key of ["read", "write", "edit", "create", "approve", "verify", "export", "roster"] as const) grants.push({ resource: head.resource, action: key });
    if (head.canDelegate) grants.push({ resource: head.resource, action: "delegate" });
  }
  return resolveAccess(grants, person.overrides, resource, action, enabled);
}

/** Resolve a complete permission snapshot with one tenant workspace read, not one read per checkbox. */
export async function personPermissionSnapshot(churchId: string, personId: string) {
  const workspace = await accessWorkspace(churchId);
  const person = workspace.people.find(p => p.id === personId && p.status === "active");
  const live = person ? await resolveLiveRoles(churchId, workspace, person) : { grants: [] as Grant[], names: [] as string[] };
  const db = await getDb(); const [church] = await db.select().from(churches).where(eq(churches.id, churchId));
  let enabled: string[] = []; try { const parsed: unknown = JSON.parse(church?.enabledModules ?? "[]"); if (Array.isArray(parsed)) enabled = parsed.filter((v): v is string => typeof v === "string"); } catch { /* Deny malformed configuration. */ }
  const grants: Grant[] = [...live.grants];
  for (const head of person?.heads ?? []) {
    for (const action of ["read", "write", "approve", "export"] as const) grants.push({ resource: head.resource, action });
    if (head.canDelegate) grants.push({ resource: head.resource, action: "delegate" });
  }
  const permissions = Object.fromEntries(permissionResources.map(resource => [resource.id, Object.fromEntries(permissionActions.map(action => [action, Boolean(person && church && churchAllowsAction(church.status as ChurchStatus, action) && resolveAccess(grants, person.overrides, resource.id, action, enabled).allowed)]))]));
  return { roleName: live.names.length ? roleNamesLabel(live.names) : null, permissions };
}
