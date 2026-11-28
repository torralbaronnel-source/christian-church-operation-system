import { describe, expect, it } from "vitest";
import {
  isPolicyKey,
  isPolicyState,
  policyEditable,
  policyKeyDescriptions,
  policyKeyLabels,
  policyKeys,
  policyStateLabels,
  policyStates,
  resolvePolicy,
} from "@/features/organization/organization-directory";

// The policy engine decides what a whole network of churches may do, so the
// cases below are the ones that would cost real trust if they were wrong:
//
//   - a parent's prohibition can never be lifted by a unit below it
//   - only independent and hybrid organizations let a unit differ at all
//   - an unset rule reads as unset, never as permission
//   - a unit's choice that loses is reported as overruled, not silently ignored

describe("policy catalogue", () => {
  it("keeps the nine rules the governance document lists", () => {
    expect(policyKeys).toHaveLength(9);
    expect(policyKeys).toEqual([
      "member_registry",
      "member_registration",
      "member_transfers",
      "attendance",
      "events",
      "prayer",
      "finance",
      "leadership",
      "roles",
    ]);
  });

  it("names and describes every rule, so no screen has to invent wording", () => {
    for (const key of policyKeys) {
      expect(policyKeyLabels[key].length).toBeGreaterThan(3);
      expect(policyKeyDescriptions[key].length).toBeGreaterThan(20);
    }
  });

  it("recognises the three states and nothing else", () => {
    expect(policyStates).toEqual(["inherited", "customized", "restricted"]);
    for (const state of policyStates) expect(isPolicyState(state)).toBe(true);
    expect(isPolicyState("allowed")).toBe(false);
    expect(isPolicyState("")).toBe(false);
    expect(isPolicyState("RESTRICTED")).toBe(false);
    expect(policyStateLabels.restricted).toBe("Restricted");
  });

  it("recognises only rules it keeps", () => {
    expect(isPolicyKey("finance")).toBe(true);
    expect(isPolicyKey("payroll")).toBe(false);
  });
});

describe("resolvePolicy", () => {
  it("reports nothing set when neither side declared a rule", () => {
    const answer = resolvePolicy({ governance: "centralized" });
    expect(answer.effective).toBe("inherited");
    expect(answer.decidedBy).toBe("nobody");
    expect(answer.overruled).toBe(false);
  });

  it("lets the parent's rule bind a unit that declared nothing", () => {
    const answer = resolvePolicy({ governance: "centralized", parent: "restricted" });
    expect(answer.effective).toBe("restricted");
    expect(answer.decidedBy).toBe("parent");
  });

  it("never lets a unit lift the parent's prohibition, even when hybrid", () => {
    const answer = resolvePolicy({
      governance: "hybrid",
      parent: "restricted",
      local: "customized",
    });
    expect(answer.effective).toBe("restricted");
    expect(answer.decidedBy).toBe("parent");
    expect(answer.note).toMatch(/no unit below may lift it/i);
  });

  it("lets a hybrid unit keep its own exception", () => {
    const answer = resolvePolicy({
      governance: "hybrid",
      parent: "inherited",
      local: "customized",
    });
    expect(answer.effective).toBe("customized");
    expect(answer.decidedBy).toBe("unit");
    expect(answer.overruled).toBe(false);
  });

  it("overrules a unit's exception under a centralized organization and says so", () => {
    const answer = resolvePolicy({
      governance: "centralized",
      parent: "inherited",
      local: "customized",
    });
    expect(answer.effective).toBe("inherited");
    expect(answer.overruled).toBe(true);
    expect(answer.note).toMatch(/cannot set their own/i);
  });

  it("overrules the same request under a federated organization", () => {
    const answer = resolvePolicy({
      governance: "federated",
      parent: "customized",
      local: "restricted",
    });
    // A unit may still close something to itself; restriction is never overruled.
    expect(answer.effective).toBe("restricted");
    expect(answer.decidedBy).toBe("unit");
  });

  it("ignores the parent entirely for an independent organization", () => {
    const answer = resolvePolicy({
      governance: "independent",
      parent: "restricted",
      local: "customized",
    });
    expect(answer.effective).toBe("customized");
    expect(answer.decidedBy).toBe("unit");
    expect(answer.overruled).toBe(false);
  });

  it("says nobody above sets a rule for an independent organization", () => {
    const answer = resolvePolicy({ governance: "independent", parent: "restricted" });
    expect(answer.effective).toBe("inherited");
    expect(answer.decidedBy).toBe("nobody");
    expect(answer.note).toMatch(/nobody above it/i);
  });

  it("keeps a unit's own prohibition even under a centralized parent", () => {
    const answer = resolvePolicy({
      governance: "centralized",
      parent: "inherited",
      local: "restricted",
    });
    expect(answer.effective).toBe("restricted");
    expect(answer.decidedBy).toBe("unit");
  });

  it("treats an unknown governance value as centralized rather than open", () => {
    const answer = resolvePolicy({
      governance: "nonsense",
      parent: "restricted",
      local: "customized",
    });
    expect(answer.effective).toBe("restricted");
    expect(answer.decidedBy).toBe("parent");
  });

  it("ignores a state it cannot read instead of granting it", () => {
    const answer = resolvePolicy({ governance: "hybrid", local: "allowed" });
    expect(answer.effective).toBe("inherited");
    expect(answer.decidedBy).toBe("nobody");
  });
});

describe("policyEditable", () => {
  it("allows units to set their own rule only for independent and hybrid", () => {
    expect(policyEditable("independent").ok).toBe(true);
    expect(policyEditable("hybrid").ok).toBe(true);
  });

  it("refuses under centralized and federated, naming the model", () => {
    for (const model of ["centralized", "federated"] as const) {
      const verdict = policyEditable(model);
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) {
        expect(verdict.reason).toMatch(new RegExp(model, "i"));
        expect(verdict.reason).toMatch(/cannot set their own/i);
      }
    }
  });
});
