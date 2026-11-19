import { z } from "zod";
import { moduleCatalog } from "@/lib/roles-directory";
import { financeSections } from "@/lib/finance-sections";
import { ministryDirectory } from "@/lib/ministry-directory";

export const permissionActions = ["read", "write", "delete", "approve", "export", "delegate"] as const;
export type PermissionAction = typeof permissionActions[number];
export const permissionResources = [
  ...moduleCatalog,
  { id: "membership.pastoral-notes", name: "Membership · Pastoral notes" },
  ...financeSections.map(s => ({ id: `finance.${s.id}`, name: `Finance · ${s.label}` })),
  ...ministryDirectory.map(m => ({ id: `ministries.${m.id}`, name: m.name })),
];
export const grantSchema = z.object({ resource: z.string().refine(v => permissionResources.some(r => r.id === v), "Unknown resource"), action: z.enum(permissionActions) });
export const overrideSchema = grantSchema.extend({ effect: z.enum(["allow", "deny"]) });
export type Grant = z.infer<typeof grantSchema>;
export type Override = z.infer<typeof overrideSchema>;
export type AccessRole = { id: string; slug: string; name: string; description: string; grants: Grant[] };
export type ModuleHead = { resource: string; title: string; canDelegate: boolean };
export type AccessPerson = { id: string; fullName: string; roleSlug: string; status: string; roleId: string | null; overrides: Override[]; heads: ModuleHead[] };
export type AccessWorkspace = { churchId: string; roles: AccessRole[]; people: AccessPerson[] };
export const accessKey = (resource: string, action: PermissionAction) => `${resource}:${action}`;

/** Exact-resource overrides win over parent defaults. Explicit read denial blocks all dependent actions. */
export function resolveAccess(grants: Grant[], overrides: Override[], resource: string, action: PermissionAction, enabledModules?: string[]): { allowed: boolean; source: string } {
  const parent = resource.split(".")[0] ?? resource;
  if (enabledModules && !enabledModules.includes(parent)) return { allowed: false, source: "Module disabled" };
  const resolve = (key: PermissionAction) => {
    const exact = overrides.find(o => o.resource === resource && o.action === key);
    const inherited = overrides.find(o => o.resource === parent && o.action === key);
    const override = exact ?? inherited;
    if (override) return { allowed: override.effect === "allow", source: override.effect === "allow" ? "User grant" : "User denial" };
    const allowed = grants.some(g => (g.resource === resource || g.resource === parent) && g.action === key);
    return { allowed, source: allowed ? "Role default" : "No grant" };
  };
  const result = resolve(action);
  if (action !== "read" && !resolve("read").allowed) return { allowed: false, source: "Read required" };
  return result;
}
export const saveRoleSchema = z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(80), description: z.string().max(500), grants: z.array(grantSchema).max(300) });
export const savePersonAccessSchema = z.object({ roleId: z.string().nullable(), overrides: z.array(overrideSchema).max(300), heads: z.array(z.object({ resource: z.string().refine(v => permissionResources.some(r => r.id === v)), title: z.string().trim().min(1).max(80), canDelegate: z.boolean() })).max(40), reason: z.string().trim().min(3).max(500) });
