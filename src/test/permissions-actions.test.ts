import { permissionActionGroups, permissionActions, permissionActionLabels } from "@/features/permissions/permissions-directory";
import { platformRoleLabels, platformRoleSlugs, isPlatformRole } from "@/lib/auth-session.server";
import { describe, expect, it } from "vitest";

// The rollout plan calls for 11 granular operational actions, grouped so the
// access matrix can show them by category.
describe("operational permission actions", () => {
  it("covers the 11 named actions", () => {
    const required = ["read", "view-confidential", "create", "edit", "delete", "approve", "verify", "export", "publish", "roster", "delegate"];
    for (const action of required) expect(permissionActions).toContain(action);
    expect(required.length).toBe(11);
  });

  it("groups every action exactly once", () => {
    const grouped = permissionActionGroups.flatMap((group) => group.actions);
    for (const action of permissionActions) expect(grouped.filter((a) => a === action).length).toBe(1);
  });

  it("labels each column", () => {
    for (const action of permissionActions) expect(permissionActionLabels[action]?.length).toBeGreaterThan(0);
  });
});

describe("platform tier", () => {
  it("names each platform role", () => {
    expect(platformRoleLabels.owner).toBe("Platform Owner");
    expect(platformRoleLabels.admin).toBe("Platform Admin");
    expect(platformRoleLabels.moderator).toBe("Platform Moderator");
  });

  it("maps each platform role to a role slug", () => {
    expect(platformRoleSlugs.owner).toBe("platform-owner");
    expect(platformRoleSlugs.admin).toBe("platform-admin");
    expect(platformRoleSlugs.moderator).toBe("platform-moderator");
  });

  it("rejects unknown roles", () => {
    expect(isPlatformRole("owner")).toBe(true);
    expect(isPlatformRole("pastor")).toBe(false);
    expect(isPlatformRole(null)).toBe(false);
  });
});
