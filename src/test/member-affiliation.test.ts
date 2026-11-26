import { describe, expect, it } from "vitest";
import {
  affiliationLabels,
  affiliationRoleVerdict,
  affiliationSummary,
  affiliationVerdict,
  isAffiliationRole,
  isLiveAffiliation,
} from "@/features/membership/member-affiliation-directory";

// The central membership registry's rules.
//
// A person is one record. Affiliating them to a second church adds a tie, and
// this file pins the two things that must never drift: the cross-organization
// rule, and the fact that one member is never duplicated.

describe("who may be affiliated across churches", () => {
  it("accepts two churches inside the same organization", () => {
    expect(
      affiliationVerdict({
        memberChurchId: "cch_a_01",
        targetChurchId: "cch_b_01",
        memberChurchOrganizationId: "org_1",
        targetChurchOrganizationId: "org_1",
      }),
    ).toEqual({ ok: true });
  });

  it("refuses a church in another organization, in plain words", () => {
    const verdict = affiliationVerdict({
      memberChurchId: "cch_a_01",
      targetChurchId: "cch_z_01",
      memberChurchOrganizationId: "org_1",
      targetChurchOrganizationId: "org_2",
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toContain("different organization");
      expect(verdict.reason).toContain("cannot reach into another organization");
    }
  });

  it("refuses when either church stands outside an organization", () => {
    const verdict = affiliationVerdict({
      memberChurchId: "cch_a_01",
      targetChurchId: "cch_solo_01",
      memberChurchOrganizationId: "org_1",
      targetChurchOrganizationId: null,
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain("same organization");
  });

  it("refuses both churches standing outside an organization", () => {
    const verdict = affiliationVerdict({
      memberChurchId: "cch_loose_01",
      targetChurchId: "cch_loose_02",
      memberChurchOrganizationId: "",
      targetChurchOrganizationId: undefined,
    });
    expect(verdict.ok).toBe(false);
  });

  it("refuses the member's own church, because that tie already exists", () => {
    const verdict = affiliationVerdict({
      memberChurchId: "cch_a_01",
      targetChurchId: "cch_a_01",
      memberChurchOrganizationId: "org_1",
      targetChurchOrganizationId: "org_1",
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain("already this member's own church");
  });

  it("asks for two choices when a side is missing", () => {
    const verdict = affiliationVerdict({
      memberChurchId: "",
      targetChurchId: "cch_b_01",
      memberChurchOrganizationId: "org_1",
      targetChurchOrganizationId: "org_1",
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("Choose a member and a church.");
  });
});

describe("which role a tie may take", () => {
  it("accepts a role the member does not already hold here", () => {
    expect(affiliationRoleVerdict("participating", [])).toEqual({ ok: true });
    expect(affiliationRoleVerdict("primary", ["participating"])).toEqual({ ok: true });
  });

  it("refuses a repeat of the same kind, naming it", () => {
    const verdict = affiliationRoleVerdict("participating", ["participating"]);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.reason).toContain("participating member");
      expect(verdict.reason).toContain("already recorded");
    }
  });

  it("recognizes only the two kinds a tie can be", () => {
    expect(isAffiliationRole("primary")).toBe(true);
    expect(isAffiliationRole("participating")).toBe(true);
    expect(isAffiliationRole("owner")).toBe(false);
    expect(isAffiliationRole(null)).toBe(false);
    expect(affiliationLabels.participating).toBe("Participating member");
  });
});

describe("a tie that ended", () => {
  it("counts only while it is active", () => {
    expect(isLiveAffiliation("active")).toBe(true);
    expect(isLiveAffiliation(" ACTIVE ")).toBe(true);
    expect(isLiveAffiliation("ended")).toBe(false);
    expect(isLiveAffiliation("")).toBe(false);
    expect(isLiveAffiliation(null)).toBe(false);
  });
});

describe("how one person's reach reads", () => {
  it("says so when the person belongs to one church only", () => {
    expect(
      affiliationSummary({ primaryChurchName: "Grace Manila", participatingChurchNames: [] }),
    ).toBe("Grace Manila only");
  });

  it("names the second church", () => {
    expect(
      affiliationSummary({
        primaryChurchName: "Grace Manila",
        participatingChurchNames: ["Grace Quezon City"],
      }),
    ).toBe("Grace Manila, also at Grace Quezon City");
  });

  it("lists several without an Oxford comma, so it reads as one sentence", () => {
    expect(
      affiliationSummary({
        primaryChurchName: "Grace Manila",
        participatingChurchNames: ["Grace QC", "Grace Pasig"],
      }),
    ).toBe("Grace Manila, also at Grace QC and Grace Pasig");
  });

  it("ignores blank names rather than printing an empty tie", () => {
    expect(
      affiliationSummary({ primaryChurchName: "Grace Manila", participatingChurchNames: ["  "] }),
    ).toBe("Grace Manila only");
  });
});
