import { describe, expect, it } from "vitest";
import { accessibleModuleCount, emptyPermissions, moduleCatalog, togglePermission, type RoleRecord } from "@/lib/roles-directory";
import { fullName } from "@/lib/member-directory";

const blankRole = (): RoleRecord => ({ id: "r1", name: "Test", description: "", userCount: 0, permissions: emptyPermissions() });

describe("togglePermission", () => {
  it("enabling write also enables read", () => {
    const next = togglePermission(blankRole(), "finance", "write");
    expect(next.permissions["finance"]).toEqual({ read: true, write: true, delete: false });
  });

  it("enabling delete also enables read", () => {
    const next = togglePermission(blankRole(), "membership", "delete");
    expect(next.permissions["membership"]).toEqual({ read: true, write: false, delete: true });
  });

  it("disabling read clears write and delete", () => {
    const withAccess = togglePermission(togglePermission(blankRole(), "events", "write"), "events", "delete");
    const next = togglePermission(withAccess, "events", "read");
    expect(next.permissions["events"]).toEqual({ read: false, write: false, delete: false });
  });

  it("does not mutate the original role", () => {
    const role = blankRole();
    togglePermission(role, "settings", "read");
    expect(role.permissions["settings"]?.read).toBe(false);
  });
});

describe("emptyPermissions", () => {
  it("covers every module in the catalog", () => {
    const perms = emptyPermissions();
    expect(Object.keys(perms).sort()).toEqual(moduleCatalog.map((m) => m.id).sort());
    expect(accessibleModuleCount(blankRole())).toBe(0);
  });
});

describe("fullName", () => {
  it("prefixes the title when present", () => {
    expect(fullName({ title: "Ptr.", firstName: "Juan", lastName: "Dela Cruz" })).toBe("Ptr. Juan Dela Cruz");
  });

  it("omits the title when blank", () => {
    expect(fullName({ title: " ", firstName: "Maria", lastName: "Santos" })).toBe("Maria Santos");
    expect(fullName({ firstName: "Maria", lastName: "Santos" })).toBe("Maria Santos");
  });
});
