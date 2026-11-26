import { describe, expect, it } from "vitest";

import { linkVerdict } from "@/features/membership/identity-directory";

// Joining two identities is the one action here that cannot be spotted by
// reading the code afterwards: a wrong link silently hands one church's member
// another church's history. So every refusal is proved in its own words.
describe("linkVerdict", () => {
  const base = {
    sourceId: "per_mem_a",
    targetId: "per_mem_b",
    sourceChurches: ["Grace Community Church"],
    targetChurches: ["Hope Chapel"],
    sourceAlreadyLinked: false,
  };

  it("allows two identities held by different churches", () => {
    expect(linkVerdict(base)).toEqual({ ok: true });
  });

  it("refuses a person joined to themselves", () => {
    const same = linkVerdict({ ...base, targetId: "per_mem_a" });
    expect(same.ok).toBe(false);
    expect(same.ok === false && same.reason).toContain("same person");
  });

  it("refuses a person who is already part of another identity", () => {
    const twice = linkVerdict({ ...base, sourceAlreadyLinked: true });
    expect(twice.ok).toBe(false);
    expect(twice.ok === false && twice.reason).toContain("Undo that link first");
  });

  it("refuses two identities that sit in the same church", () => {
    // Two rows for one person in one church would make a scan ambiguous again,
    // which is the whole problem the registry exists to remove.
    const clash = linkVerdict({ ...base, targetChurches: ["Grace Community Church"] });
    expect(clash.ok).toBe(false);
    expect(clash.ok === false && clash.reason).toContain("Grace Community Church");
    expect(clash.ok === false && clash.reason).toContain("never right");
  });

  it("names the church that clashed, not just the fact of a clash", () => {
    const clash = linkVerdict({
      ...base,
      sourceChurches: ["Grace Community Church", "Hope Chapel"],
      targetChurches: ["Hope Chapel"],
    });
    expect(clash.ok === false && clash.reason).toContain("Hope Chapel");
  });

  it("refuses when either person was not chosen", () => {
    expect(linkVerdict({ ...base, sourceId: "   " }).ok).toBe(false);
    expect(linkVerdict({ ...base, targetId: "" }).ok).toBe(false);
  });

  it("ignores surrounding spaces rather than refusing on them", () => {
    expect(linkVerdict({ ...base, sourceId: " per_mem_a ", targetId: " per_mem_b " })).toEqual({
      ok: true,
    });
  });
});
