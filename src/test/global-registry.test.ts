import { describe, expect, it } from "vitest";

import {
  filterGlobalPeople,
  globalCounts,
  globalFilterFrom,
  globalFilterLabels,
  globalPageSize,
  globalRegistryFilters,
  identityCardNote,
  matchesGlobalQuery,
  passesGlobalFilter,
  sharedNumbersOf,
  tieSummary,
  type GlobalPersonRow,
} from "@/features/membership/global-registry-directory";

// One person, one row. These cases are the ones the old pair of screens got
// wrong: the same number held by two churches, a person with no card, and a
// person whose identity was rolled into another.

function person(over: Partial<GlobalPersonRow> = {}): GlobalPersonRow {
  return {
    identityId: "per_a",
    displayName: "Juan Dela Cruz",
    memberId: "mem_a",
    churchId: "ch_a",
    churches: [{ churchId: "ch_a", name: "Grace Manila", memberNo: "CCOS-2026-00001", tie: "own" }],
    numbers: ["CCOS-2026-00001"],
    status: "No pass issued",
    livePass: false,
    liveTokenIds: [],
    linkedTo: null,
    sharedNumber: false,
    ...over,
  };
}

describe("sharedNumbersOf", () => {
  it("reports a number two churches each handed out, and marks nothing one person holds", () => {
    const shared = sharedNumbersOf([
      { identityId: "per_a", numbers: ["CCOS-2026-00001"] },
      { identityId: "per_b", numbers: ["CCOS-2026-00001"] },
      { identityId: "per_c", numbers: ["CCOS-2026-00002"] },
    ]);
    expect([...shared]).toEqual(["CCOS-2026-00001"]);
  });

  it("counts a person once even when two of their own churches share a number", () => {
    // The same human being at two churches, both counting from one: not a clash.
    const shared = sharedNumbersOf([{ identityId: "per_a", numbers: ["CCOS-2026-00001", "CCOS-2026-00001"] }]);
    expect(shared.size).toBe(0);
  });

  it("reads case and spacing as the same number", () => {
    expect(
      sharedNumbersOf([
        { identityId: "per_a", numbers: ["ccos-2026-00001 "] },
        { identityId: "per_b", numbers: ["CCOS-2026-00001"] },
      ]).size,
    ).toBe(1);
  });
});

describe("matchesGlobalQuery", () => {
  const row = person({
    churches: [
      { churchId: "ch_a", name: "Grace Manila", memberNo: "CCOS-2026-00001", tie: "own" },
      { churchId: "", name: "Hope Cebu", memberNo: "", tie: "affiliated" },
    ],
  });

  it("finds a person by name, number or the church holding them", () => {
    expect(matchesGlobalQuery(row, "juan")).toBe(true);
    expect(matchesGlobalQuery(row, "00001")).toBe(true);
    expect(matchesGlobalQuery(row, "cebu")).toBe(true);
    expect(matchesGlobalQuery(row, "   ")).toBe(true);
    expect(matchesGlobalQuery(row, "Pedro")).toBe(false);
  });
});

describe("passesGlobalFilter", () => {
  it("separates a card from no card, and a rolled-up identity from both", () => {
    const none = person();
    const live = person({ livePass: true, status: "Has a working pass", liveTokenIds: ["qr_1"] });
    const merged = person({ linkedTo: "per_other", status: "Rolled into another identity" });

    expect(passesGlobalFilter(none, "needs-pass")).toBe(true);
    expect(passesGlobalFilter(live, "needs-pass")).toBe(false);
    expect(passesGlobalFilter(live, "with-pass")).toBe(true);
    expect(passesGlobalFilter(merged, "linked")).toBe(true);
    expect(passesGlobalFilter(merged, "needs-pass")).toBe(true);
  });

  it("keeps everyone on the first chip", () => {
    expect(passesGlobalFilter(person({ linkedTo: "per_x" }), "all")).toBe(true);
  });
});

describe("globalFilterFrom", () => {
  it("accepts a known chip and never throws on a hand-typed URL", () => {
    for (const entry of globalRegistryFilters) expect(globalFilterFrom(entry)).toBe(entry);
    expect(globalFilterFrom("identities")).toBe("all");
    expect(globalFilterFrom(undefined)).toBe("all");
  });
});

describe("globalCounts", () => {
  it("counts each chip from the same rows, so a chip cannot lie", () => {
    const rows = [
      person(),
      person({ identityId: "per_b", livePass: true, liveTokenIds: ["qr_1"], sharedNumber: true }),
      person({ identityId: "per_c", linkedTo: "per_x" }),
    ];
    const counts = globalCounts(rows);
    expect(counts.all).toBe(3);
    expect(counts["with-pass"]).toBe(1);
    expect(counts["needs-pass"]).toBe(2);
    expect(counts.linked).toBe(1);
    expect(counts["shared-number"]).toBe(1);
  });
});

describe("tieSummary", () => {
  it("names the home church, then the second one", () => {
    expect(
      tieSummary([{ churchId: "ch_a", name: "Grace Manila", memberNo: "CCOS-2026-00001", tie: "own" }]),
    ).toBe("Grace Manila only");
    expect(
      tieSummary([
        { churchId: "ch_a", name: "Grace Manila", memberNo: "CCOS-2026-00001", tie: "own" },
        { churchId: "", name: "Hope Cebu", memberNo: "", tie: "affiliated" },
      ]),
    ).toBe("Grace Manila, also at Hope Cebu");
  });

  it("says plainly when no church holds the person", () => {
    expect(tieSummary([])).toBe("No church on file");
  });
});

describe("filterGlobalPeople", () => {
  it("applies the search, the chip, and the page cap in one pass", () => {
    const rows = [person(), person({ identityId: "per_b", displayName: "Pedro Santos" })];
    expect(filterGlobalPeople(rows, "pedro", "all")).toHaveLength(1);
    expect(filterGlobalPeople(rows, "", "with-pass")).toHaveLength(0);
    expect(filterGlobalPeople(rows, "nothing", "all")).toHaveLength(0);
  });

  it("caps a page so the whole platform is never read by accident", () => {
    const rows = Array.from({ length: globalPageSize + 10 }, (_value, index) =>
      person({ identityId: `per_${index}` }),
    );
    expect(filterGlobalPeople(rows, "", "all")).toHaveLength(globalPageSize);
  });
});

describe("identityCardNote", () => {
  // The card is permanent now, so the note no longer counts live cards or
  // invites the office to void one: it says there is a card, and what it does.
  it("says a permanent card exists, and what to do when there is none", () => {
    expect(identityCardNote(1)).toContain("Permanent card");
    expect(identityCardNote(1)).toContain("same code");
    expect(identityCardNote(0)).toContain("No card created yet");
  });
});

describe("the filter labels", () => {
  it("names every chip, so a button is never blank", () => {
    for (const entry of globalRegistryFilters) expect(globalFilterLabels[entry]).toBeTruthy();
  });
});
