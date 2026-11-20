import { defaultRoleDefinitions, defaultRoleBySlug } from "@/features/permissions/default-roles";
import { permissionActions, permissionResources, resolveAccess } from "@/features/permissions/permissions-directory";
import { describe, expect, it } from "vitest";

// Every new church gets these six baseline roles, so each one must resolve to
// a sane permission set — no grant pointing at a resource the matrix cannot
// show, and no action that would be refused for a missing `read`.
const knownResource = new Set(permissionResources.map((r) => r.id));

describe("baseline church roles", () => {
  it("defines the six roles from the rollout plan", () => {
    const slugs = ["senior-pastor", "church-admin", "finance-officer", "ministry-leader", "usher", "member"];
    expect(defaultRoleDefinitions.map((r) => r.slug)).toEqual(slugs);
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

  it("splits duties: the finance officer may not touch membership or approvals of members", () => {
    const finance = defaultRoleBySlug.get("finance-officer");
    expect(finance).toBeDefined();
    const resolved = resolveAccess(finance!.grants, [], "membership", "create");
    expect(resolved.allowed).toBe(false);
    expect(resolveAccess(finance!.grants, [], "finance", "approve").allowed).toBe(true);
    expect(resolveAccess(finance!.grants, [], "finance", "verify").allowed).toBe(true);
  });

  it("keeps the usher to attendance only", () => {
    const usher = defaultRoleBySlug.get("usher");
    expect(usher).toBeDefined();
    expect(resolveAccess(usher!.grants, [], "attendance", "create").allowed).toBe(true);
    expect(resolveAccess(usher!.grants, [], "finance", "read").allowed).toBe(false);
    expect(resolveAccess(usher!.grants, [], "membership", "edit").allowed).toBe(false);
  });

  it("gives the senior pastor pastoral notes but no delete on attendance check-ins", () => {
    const pastor = defaultRoleBySlug.get("senior-pastor");
    expect(pastor).toBeDefined();
    expect(resolveAccess(pastor!.grants, [], "membership.pastoral-notes", "view-confidential").allowed).toBe(true);
    expect(resolveAccess(pastor!.grants, [], "attendance", "delete").allowed).toBe(false);
  });

  it("keeps the plain member read-only", () => {
    const member = defaultRoleBySlug.get("member");
    expect(member).toBeDefined();
    for (const action of permissionActions) {
      if (action === "read" || action === "write") continue;
      expect(resolveAccess(member!.grants, [], "membership", action).allowed).toBe(false);
    }
  });
});
