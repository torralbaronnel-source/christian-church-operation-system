import { describe, expect, it } from "vitest";

import {
  displayNameOf,
  filterFrom,
  identityPageSize,
  matchesIdentityQuery,
  passStateOf,
  passesFilter,
} from "@/features/membership/identity-directory";

// The sheet an office reads has to answer two questions without a database: whose
// card is this, and does the card still work? Each rule here is one of those
// answers, and the cases are the ones a real registry actually holds.
describe("passStateOf", () => {
  it("says a person has a working pass only when a card is live", () => {
    expect(passStateOf({ status: "active", liveTokens: 1 }).label).toBe("Has a working pass");
    expect(passStateOf({ status: "active", liveTokens: 1 }).tone).toBe("active");
  });

  it("says no pass is issued when the registry holds none", () => {
    expect(passStateOf({ status: "active", liveTokens: 0 }).label).toBe("No pass issued");
  });

  it("never calls a rolled-up identity two people", () => {
    // One human being, two rows merged into one: the sheet says so plainly.
    const merged = passStateOf({ status: "merged", liveTokens: 2 });
    expect(merged.label).toBe("Rolled into another identity");
    expect(merged.tone).toBe("merged");
    // The link alone is enough, even if the status text is stale.
    expect(passStateOf({ status: "active", mergedIntoId: "per_other", liveTokens: 1 }).tone).toBe(
      "merged",
    );
  });

  it("reports an erased identity as erased even with a card still on file", () => {
    expect(passStateOf({ status: "erased", liveTokens: 3 }).tone).toBe("revoked");
  });
});

describe("displayNameOf", () => {
  it("joins the parts and skips what is missing", () => {
    expect(displayNameOf({ title: "Ptr.", firstName: "Abigail", lastName: "Abad" })).toBe(
      "Ptr. Abigail Abad",
    );
    expect(displayNameOf({ title: null, firstName: "Juan", lastName: "Dela Cruz" })).toBe(
      "Juan Dela Cruz",
    );
    expect(displayNameOf({ firstName: "  Juan  ", lastName: "" })).toBe("Juan");
    expect(displayNameOf({})).toBe("");
  });
});

describe("matchesIdentityQuery", () => {
  const row = { displayName: "Ptr. Abigail Abad", memberNo: "CCOS-2026-00001" };

  it("finds a person by any part of their name, in any case", () => {
    expect(matchesIdentityQuery(row, "abigail")).toBe(true);
    expect(matchesIdentityQuery(row, "ABAD")).toBe(true);
    expect(matchesIdentityQuery(row, "ptr.")).toBe(true);
  });

  it("finds a person by the number on their card", () => {
    expect(matchesIdentityQuery(row, "2026-00001")).toBe(true);
    expect(matchesIdentityQuery(row, "ccos-2026")).toBe(true);
  });

  it("shows everyone when the box is empty, and nobody when nothing fits", () => {
    expect(matchesIdentityQuery(row, "   ")).toBe(true);
    expect(matchesIdentityQuery(row, "Pedro")).toBe(false);
  });
});

describe("filterFrom", () => {
  it("accepts a known chip and reads anything else as everyone", () => {
    expect(filterFrom("with-pass")).toBe("with-pass");
    expect(filterFrom("merged")).toBe("merged");
    // A hand-typed URL, or a value from an older version of the page.
    expect(filterFrom("nonsense")).toBe("all");
    expect(filterFrom(undefined)).toBe("all");
  });
});

describe("passesFilter", () => {
  const live = { livePass: true, status: "Has a working pass" };
  const none = { livePass: false, status: "No pass issued" };
  const merged = { livePass: false, status: "Rolled into another identity" };

  it("keeps everyone on the first chip", () => {
    expect(passesFilter(live, "all")).toBe(true);
    expect(passesFilter(none, "all")).toBe(true);
  });

  it("separates a working card from a person with none", () => {
    expect(passesFilter(live, "with-pass")).toBe(true);
    expect(passesFilter(none, "with-pass")).toBe(false);
    expect(passesFilter(none, "without-pass")).toBe(true);
    expect(passesFilter(live, "without-pass")).toBe(false);
  });

  it("keeps rolled-up identities in their own chip, not with the pass-less", () => {
    expect(passesFilter(merged, "merged")).toBe(true);
    expect(passesFilter(merged, "without-pass")).toBe(false);
    expect(passesFilter(none, "merged")).toBe(false);
  });
});

describe("the page size", () => {
  it("bounds one page so it can never read the whole registry", () => {
    expect(identityPageSize).toBe(40);
    expect(identityPageSize).toBeLessThan(100);
  });
});
