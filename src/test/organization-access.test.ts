import { describe, expect, it } from "vitest";
import {
  organizationAccess,
  organizationAccessMessage,
  siblingGrants,
  type OrganizationAccessInput,
} from "@/features/permissions/organization-access-directory";
import { policyKeyForResource } from "@/features/permissions/organization-access.server";

const org = "org_jcfbc";

const base = (over: Partial<OrganizationAccessInput> = {}): OrganizationAccessInput => ({
  organizationId: org,
  governance: "centralized",
  fromChurchId: "cch_tbchurch_03",
  toChurchId: "cch_yesteam_03",
  organizationGrant: true,
  ...over,
});

describe("organizationAccess", () => {
  it("lets a centralized organization's own church reach its sister church", () => {
    const decision = organizationAccess(base());
    expect(decision.allowed).toBe(true);
    expect(decision.reason).toBe("Same organization, central authority");
  });

  it("always allows the church the caller is already in", () => {
    const decision = organizationAccess(base({ toChurchId: "cch_tbchurch_03" }));
    expect(decision.allowed).toBe(true);
    expect(decision.reason).toBe("Same church");
  });

  it("refuses two churches that share no organization", () => {
    const decision = organizationAccess(base({ organizationId: null }));
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe("These churches do not share an organization");
  });

  it("refuses a church that runs on its own, even with a grant", () => {
    const decision = organizationAccess(base({ governance: "independent" }));
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe("This church runs on its own");
  });

  it("refuses when the target church has restricted the subject to itself", () => {
    const decision = organizationAccess(base({ unitRestricted: true }));
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe("That church has restricted this to itself");
  });

  it("refuses when the parent has prohibited the subject below it", () => {
    const decision = organizationAccess(base({ parentRestricted: true }));
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe("The organization has prohibited this below it");
  });

  it("refuses a sibling church without an organization-scope permission", () => {
    const decision = organizationAccess(base({ organizationGrant: false }));
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe("No organization-scope permission for this");
  });

  it("refuses a missing church context rather than guessing one", () => {
    expect(organizationAccess(base({ toChurchId: "  " })).allowed).toBe(false);
    expect(organizationAccess(base({ fromChurchId: "" })).allowed).toBe(false);
  });

  it("treats an unknown governance model as centralized, never as open", () => {
    const decision = organizationAccess(base({ governance: "something-new" }));
    expect(decision.allowed).toBe(true);
    expect(decision.reason).toBe("Same organization, central authority");
  });
});

describe("siblingGrants", () => {
  it("hands over the granted actions plus a read beside each of them", () => {
    const decision = organizationAccess(base());
    const grants = siblingGrants(decision, [{ resource: "membership", actions: ["write"] }]);
    expect(grants).toEqual([
      { resource: "membership", action: "write" },
      { resource: "membership", action: "read" },
    ]);
  });

  it("hands over nothing at all when the organization refuses", () => {
    const decision = organizationAccess(base({ unitRestricted: true }));
    expect(siblingGrants(decision, [{ resource: "finance", actions: ["read", "approve"] }])).toEqual([]);
  });
});

describe("organizationAccessMessage", () => {
  it("names the reason in a refusal instead of a bare denial", () => {
    expect(organizationAccessMessage({ allowed: false, reason: "This church runs on its own" })).toBe(
      "Cross-church access denied: This church runs on its own.",
    );
  });

  it("returns the plain reason when access is allowed", () => {
    expect(organizationAccessMessage({ allowed: true, reason: "Same church" })).toBe("Same church");
  });
});

describe("policyKeyForResource", () => {
  it("maps each permission root to the agreement subject that governs it", () => {
    expect(policyKeyForResource("membership")).toBe("member_registry");
    expect(policyKeyForResource("membership.pastoral-notes")).toBe("member_registry");
    expect(policyKeyForResource("events")).toBe("events");
    expect(policyKeyForResource("attendance")).toBe("attendance");
    expect(policyKeyForResource("finance.expenses")).toBe("finance");
    expect(policyKeyForResource("leadership")).toBe("leadership");
  });

  it("leaves an unmapped subject to the grant alone rather than borrowing a policy", () => {
    expect(policyKeyForResource("prayer.pastoral")).toBeNull();
    expect(policyKeyForResource("support")).toBeNull();
  });
});
