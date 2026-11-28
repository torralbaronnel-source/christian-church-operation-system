import { describe, expect, it } from "vitest";
import {
  accessSummary,
  groupResourcesByModule,
  resourceGroupId,
  resourceGroupLabel,
  roleCoverage,
  type AccessResource,
  type AccessRole,
} from "@/features/permissions/permissions-directory";

// These rules feed the access governance screens: the directory groups modules by
// family, and each role card shows how much of the matrix it actually opens. A
// wrong number here would tell an admin that a role reaches more (or less) than
// the server would honour, so the cases below pin the arithmetic.

const catalogue: AccessResource[] = [
  { id: "finance", name: "Finance" },
  { id: "finance.records", name: "Finance · Records" },
  { id: "membership", name: "Membership" },
  { id: "attendance", name: "Attendance" },
  { id: "custom.weekly-offering-slip", name: "Weekly offering slip sign-off" },
];

function role(grants: AccessRole["grants"]): AccessRole {
  return { id: "role-1", slug: "treasurer", name: "Treasurer", description: "", grants };
}

describe("resource families", () => {
  it("reads the family from the resource id", () => {
    expect(resourceGroupId("finance.records")).toBe("finance");
    expect(resourceGroupId("attendance")).toBe("attendance");
  });

  it("names a known family in plain words", () => {
    expect(resourceGroupLabel("finance.records")).toBe("Finance");
    expect(resourceGroupLabel("ministries.ushering")).toBe("Ministries");
  });

  it("capitalises an unknown family instead of showing a raw slug", () => {
    expect(resourceGroupLabel("custom.weekly-offering-slip")).toBe("Custom");
  });

  it("groups every resource exactly once", () => {
    const groups = groupResourcesByModule(catalogue);
    const flat = groups.flatMap((group) => group.resources.map((resource) => resource.id));
    expect(flat).toEqual(catalogue.map((resource) => resource.id));
  });

  it("keeps the catalogue order instead of sorting families alphabetically", () => {
    const groups = groupResourcesByModule(catalogue);
    expect(groups.map((group) => group.id)).toEqual([
      "finance",
      "membership",
      "attendance",
      "custom",
    ]);
    expect(groups[0]?.resources).toHaveLength(2);
  });
});

describe("role coverage", () => {
  it("reports zero for a role that holds nothing", () => {
    expect(roleCoverage(role([]), [])).toEqual({ granted: 0, possible: 0, percent: 0 });
    const empty = roleCoverage(role([]), catalogue, ["read"]);
    expect(empty.percent).toBe(0);
    expect(empty.possible).toBe(catalogue.length);
  });

  it("counts every action of every resource as one tick", () => {
    const covered = roleCoverage(role([{ resource: "finance.records", action: "read" }]), [
      { id: "finance.records", name: "Finance · Records" },
    ], ["read", "edit"]);
    expect(covered).toEqual({ granted: 1, possible: 2, percent: 50 });
  });

  it("credits a family-wide grant to its members, the way the engine reads it", () => {
    const covered = roleCoverage(
      role([{ resource: "finance", action: "read" }]),
      [
        { id: "finance", name: "Finance" },
        { id: "finance.records", name: "Finance · Records" },
      ],
      ["read"],
    );
    // Both rows resolve as allowed, so the meter never understates the role.
    expect(covered.granted).toBe(2);
    expect(covered.percent).toBe(100);
  });

  it("never claims a non-read action without read", () => {
    const covered = roleCoverage(
      role([{ resource: "finance.records", action: "edit" }]),
      [{ id: "finance.records", name: "Finance · Records" }],
      ["edit"],
    );
    // resolveAccess refuses edit without read, so the meter agrees with the server.
    expect(covered.granted).toBe(0);
    expect(covered.percent).toBe(0);
  });
});

describe("access summary", () => {
  it("counts people, roles and individual exceptions", () => {
    const summary = accessSummary({
      churchId: "cch_1",
      roles: [role([]), { ...role([]), id: "role-2", name: "Usher" }],
      resources: [{ id: "custom.a", name: "A" }],
      people: [
        {
          id: "per_1",
          fullName: "Juan Dela Cruz",
          roleSlug: "member",
          status: "active",
          roleId: "role-1",
          assignments: [{ id: "as_1", roleId: "role-1", status: "active", assignedAt: "", expiresAt: null, assignedBy: "", scope: "church" }],
          overrides: [{ resource: "finance", action: "read", effect: "allow" }],
          heads: [],
        },
        {
          id: "per_2",
          fullName: "Maria Reyes",
          roleSlug: "member",
          status: "invited",
          roleId: null,
          assignments: [],
          overrides: [],
          heads: [],
        },
      ],
    });
    expect(summary).toEqual({ people: 2, activePeople: 1, roles: 2, exceptions: 1, custom: 1 });
  });

  it("counts an empty church as zeros rather than failing", () => {
    expect(accessSummary({ churchId: "cch_1", roles: [], people: [] })).toEqual({
      people: 0,
      activePeople: 0,
      roles: 0,
      exceptions: 0,
      custom: 0,
    });
  });
});
