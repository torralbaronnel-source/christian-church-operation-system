// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  governanceDescriptions,
  governanceLabels,
  governanceModels,
  governanceSummary,
  isGovernanceModel,
  normalizeOrgSlug,
  orgSlugVerdict,
  parentMayOverride,
} from "@/features/organization/organization-directory";

// An organization is the ownership boundary a mother church governs: whose
// records a church's are, and how much authority the parent holds. The rules are
// pure, so they are pinned here rather than only in a screen behind a staff
// sign-in.

describe("which governance models exist", () => {
  it("offers the four models a denomination may pick", () => {
    expect(governanceModels).toEqual(["centralized", "federated", "independent", "hybrid"]);
  });

  it("gives every model a label and a one-line meaning", () => {
    for (const model of governanceModels) {
      expect(governanceLabels[model]).toBeTruthy();
      expect(governanceDescriptions[model]).toBeTruthy();
    }
  });

  it("recognises only the models it knows", () => {
    expect(isGovernanceModel("centralized")).toBe(true);
    expect(isGovernanceModel("hybrid")).toBe(true);
    expect(isGovernanceModel("Centralized")).toBe(false);
    expect(isGovernanceModel("franchise")).toBe(false);
  });
});

describe("whether a unit may set its own policy", () => {
  it("keeps a centralized network's units on the parent's policy", () => {
    expect(parentMayOverride("centralized")).toBe(false);
    expect(parentMayOverride("federated")).toBe(false);
  });

  it("lets independent and hybrid units differ from the parent", () => {
    expect(parentMayOverride("independent")).toBe(true);
    expect(parentMayOverride("hybrid")).toBe(true);
  });

  it("says which of the two applies in one line", () => {
    expect(governanceSummary("centralized")).toBe("Centralized - units inherit the parent's policy.");
    expect(governanceSummary("federated")).toBe("Federated - units inherit the parent's policy.");
    expect(governanceSummary("hybrid")).toBe("Hybrid - units may set their own policy.");
  });

  it("reads an unknown model as centralized rather than failing", () => {
    expect(governanceSummary("something-else")).toBe(
      "Centralized - units inherit the parent's policy.",
    );
  });
});

describe("an organization's address", () => {
  it("folds a written name into a slug", () => {
    expect(normalizeOrgSlug("Grace Network")).toBe("grace-network");
    expect(normalizeOrgSlug("  Grace  Network!  ")).toBe("grace-network");
  });

  it("refuses an address that is too short", () => {
    const short = orgSlugVerdict("ab");
    expect(short.ok).toBe(false);
    expect(short.ok ? "" : short.reason).toBe("The address must be at least 3 characters.");
  });

  it("accepts a well-formed address", () => {
    expect(orgSlugVerdict("grace-network").ok).toBe(true);
    expect(orgSlugVerdict("grace_network").ok).toBe(true);
  });
});
