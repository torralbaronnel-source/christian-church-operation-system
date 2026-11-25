import {
  defaultRoleBySlug,
  defaultRoleDefinitions,
  holdsFullAccess,
} from "@/features/permissions/default-roles";
import {
  permissionActions,
  permissionResources,
  resolveAccess,
} from "@/features/permissions/permissions-directory";
import { moduleCatalog, sampleRoles } from "@/lib/roles-directory";
import { describe, expect, it } from "vitest";

// Every new church gets these five baseline roles, so each one must resolve to
// a sane permission set — no grant pointing at a resource the matrix cannot
// show, and no action that would be refused for a missing `read`.
const knownResource = new Set(permissionResources.map((r) => r.id));

/** A module's read/write/delete view, derived from the grant-by-grant truth. */
function moduleLevel(grants: { resource: string; action: string }[], moduleId: string) {
  const own = grants.filter((g) => g.resource === moduleId).map((g) => g.action);
  return {
    read: own.includes("read"),
    write: own.some((a) => a === "create" || a === "edit" || a === "write"),
    delete: own.includes("delete"),
  };
}

describe("baseline church roles", () => {
  it("defines the five roles the platform ships", () => {
    const slugs = ["church-admin", "senior-pastor", "associate-pastor", "ministry-leader", "usher"];
    expect(defaultRoleDefinitions.map((r) => r.slug)).toEqual(slugs);
    expect(defaultRoleDefinitions.map((r) => r.name)).toEqual([
      "Church Admin",
      "Senior Pastor",
      "Associate Pastor",
      "Department Head",
      "Ushers",
    ]);
  });

  it("gives every role a name and a description", () => {
    for (const role of defaultRoleDefinitions) {
      expect(role.name.length).toBeGreaterThan(0);
      expect(role.description.length).toBeGreaterThan(0);
    }
  });

  it("only grants resources the access matrix knows", () => {
    for (const role of defaultRoleDefinitions) {
      for (const grant of role.grants) expect(knownResource.has(grant.resource)).toBe(true);
    }
  });

  it("adds read wherever another action is granted", () => {
    for (const role of defaultRoleDefinitions) {
      for (const grant of role.grants) {
        if (grant.action === "read") continue;
        expect(role.grants.some((g) => g.resource === grant.resource && g.action === "read")).toBe(true);
      }
    }
  });

  it("never duplicates a resource/action pair", () => {
    for (const role of defaultRoleDefinitions) {
      const keys = role.grants.map((g) => `${g.resource}:${g.action}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("gives Church Admin and Senior Pastor every action on every resource", () => {
    // All permissions means all of them: the whole matrix, resource by resource.
    const everything = permissionResources.length * permissionActions.length;
    for (const slug of ["church-admin", "senior-pastor"]) {
      const role = defaultRoleBySlug.get(slug)!;
      expect(holdsFullAccess(role)).toBe(true);
      // The only pair missing from a full set is removing a check-in.
      expect(role.grants.length).toBe(everything - 1);
    }
    expect(defaultRoleBySlug.get("church-admin")!.grants).toEqual(defaultRoleBySlug.get("senior-pastor")!.grants);
  });

  it("stops every role at the check-in it may not delete", () => {
    for (const role of defaultRoleDefinitions) {
      expect(resolveAccess(role.grants, [], "attendance", "delete").allowed).toBe(false);
    }
  });

  it("keeps the associate pastor away from money and user management", () => {
    const associate = defaultRoleBySlug.get("associate-pastor")!;
    expect(resolveAccess(associate.grants, [], "finance", "read").allowed).toBe(false);
    expect(resolveAccess(associate.grants, [], "finance", "approve").allowed).toBe(false);
    expect(resolveAccess(associate.grants, [], "users-roles", "edit").allowed).toBe(false);
    expect(resolveAccess(associate.grants, [], "settings", "edit").allowed).toBe(false);
    // But yes to shepherding: pastoral notes, care and the pastors' prayer wall.
    expect(resolveAccess(associate.grants, [], "membership.pastoral-notes", "view-confidential").allowed).toBe(true);
    expect(resolveAccess(associate.grants, [], "pastoral-care", "create").allowed).toBe(true);
    expect(resolveAccess(associate.grants, [], "prayer.pastoral", "view-confidential").allowed).toBe(true);
    // And no deleting anyone.
    expect(resolveAccess(associate.grants, [], "membership", "delete").allowed).toBe(false);
  });

  it("lets a department head run its own department only", () => {
    const head = defaultRoleBySlug.get("ministry-leader")!;
    expect(resolveAccess(head.grants, [], "ministries", "roster").allowed).toBe(true);
    expect(resolveAccess(head.grants, [], "ministries", "delegate").allowed).toBe(true);
    expect(resolveAccess(head.grants, [], "attendance", "create").allowed).toBe(true);
    expect(resolveAccess(head.grants, [], "membership", "edit").allowed).toBe(false);
    expect(resolveAccess(head.grants, [], "membership.pastoral-notes", "view-confidential").allowed).toBe(false);
    expect(resolveAccess(head.grants, [], "finance", "read").allowed).toBe(false);
  });

  it("keeps the ushers to a handful of permissions", () => {
    const usher = defaultRoleBySlug.get("usher")!;
    expect(usher.grants.length).toBeLessThanOrEqual(8);
    expect(resolveAccess(usher.grants, [], "attendance", "create").allowed).toBe(true);
    expect(resolveAccess(usher.grants, [], "membership", "read").allowed).toBe(true);
    expect(resolveAccess(usher.grants, [], "membership", "edit").allowed).toBe(false);
    expect(resolveAccess(usher.grants, [], "finance", "read").allowed).toBe(false);
  });

  it("agrees with the module levels the membership and events screens read", () => {
    const sample = new Map(sampleRoles.map((role) => [role.id, role]));
    for (const role of defaultRoleDefinitions) {
      const view = sample.get(role.slug);
      expect(view, `sampleRoles is missing ${role.slug}`).toBeDefined();
      expect(view!.name).toBe(role.name);
      for (const module of moduleCatalog) {
        expect(view!.permissions[module.id], `${role.slug} ${module.id}`).toEqual(moduleLevel(role.grants, module.id));
      }
    }
  });
});
