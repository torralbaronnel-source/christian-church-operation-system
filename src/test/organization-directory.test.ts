// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  addLevelLabels,
  archiveVerdict,
  breadcrumbFor,
  childLevelOf,
  duplicateVerdict,
  foldName,
  isArchivedStatus,
  isPlaceStatus,
  matchesOrganization,
  parseChurchImport,
  placeStatusLabels,
  seatPlaceLabel,
  type DirectoryLevel,
  type PlaceStatus,
} from "@/features/organization/organization-directory";

// The organizational directory draws one tree out of three rungs and one
// workspace per selection. The rules that decide what can be created where, and
// what the search finds, are pure — so they are pinned here rather than only in
// a screen nobody can open without a staff password.

describe("what may be created inside a place", () => {
  it("walks Region → District → Church down the tree", () => {
    expect(childLevelOf(null)).toBe("region");
    expect(childLevelOf("region")).toBe("district");
    expect(childLevelOf("district")).toBe("church");
  });

  it("stops at a church, because there is nothing to create inside one", () => {
    // A church has its own details, not a child rung. Returning anything here
    // would offer an action that cannot exist.
    expect(childLevelOf("church")).toBeNull();
  });

  it("names the action in the words a person would use", () => {
    expect(addLevelLabels.region).toBe("Add region");
    expect(addLevelLabels.district).toBe("Add district");
    expect(addLevelLabels.church).toBe("Register church");
  });
});

describe("archived places", () => {
  it("treats only the word archived as archived", () => {
    expect(isArchivedStatus("archived")).toBe(true);
    expect(isArchivedStatus("ARCHIVED")).toBe(true);
    expect(isArchivedStatus(" active ")).toBe(false);
  });

  it("never hides a place whose status is missing or unknown", () => {
    // Older rows and future statuses must still draw. Reading a null as archived
    // would quietly remove a church from the tree.
    expect(isArchivedStatus(null)).toBe(false);
    expect(isArchivedStatus(undefined)).toBe(false);
    expect(isArchivedStatus("")).toBe(false);
    expect(isArchivedStatus("pending")).toBe(false);
  });
});

describe("directory search", () => {
  it("matches nothing typed, so the whole tree shows", () => {
    expect(matchesOrganization({ query: "", name: "Grace Community" })).toBe(true);
    expect(matchesOrganization({ query: "   ", name: "Grace Community" })).toBe(true);
  });

  it("ignores case and spacing", () => {
    expect(matchesOrganization({ query: "GRACE", name: "Grace Community" })).toBe(true);
    expect(matchesOrganization({ query: "  grace  ", name: "Grace Community" })).toBe(true);
  });

  it("finds a church by its path, not only by its own name", () => {
    // Typing the district to see what sits inside it is the everyday use: the
    // church's own name never mentions the district at all.
    expect(
      matchesOrganization({
        query: "quezon city",
        name: "Central Church",
        path: "Philippines › NCR › Quezon City",
      }),
    ).toBe(true);
  });

  it("finds a church by the code it is addressed at", () => {
    expect(matchesOrganization({ query: "grace-manila", name: "Grace", code: "grace-manila" })).toBe(
      true,
    );
  });

  it("returns nothing for a term nobody has", () => {
    expect(matchesOrganization({ query: "zzz", name: "Grace Community", code: "grace" })).toBe(
      false,
    );
  });
});

describe("breadcrumbs", () => {
  it("joins the path with one separator", () => {
    expect(breadcrumbFor(["Philippines", "NCR", "Quezon City"])).toBe(
      "Philippines › NCR › Quezon City",
    );
  });

  it("skips missing rungs instead of leaving a gap", () => {
    expect(breadcrumbFor([null, "NCR", undefined, "Quezon City"])).toBe("NCR › Quezon City");
    expect(breadcrumbFor([])).toBe("");
  });
});

describe("how a seat reads", () => {
  it("says the level and names its place", () => {
    expect(seatPlaceLabel({ level: "region", regionName: "NCR" })).toBe("NCR");
    expect(seatPlaceLabel({ level: "district", districtName: "Quezon City" })).toBe(
      "Quezon City",
    );
    expect(seatPlaceLabel({ level: "church", churchName: "Central" })).toBe("Central");
  });

  it("keeps the level when its place is gone", () => {
    // The seat still exists even if the place it named was removed, so it must
    // not read as the whole platform.
    expect(seatPlaceLabel({ level: "district", districtName: null })).toContain(
      "district that no longer exists",
    );
  });

  it("calls a platform seat the whole platform", () => {
    expect(seatPlaceLabel({ level: "platform" })).toBe("Whole platform");
  });

  it("does not read a region seat as a district seat", () => {
    // Guards the mistake of passing the wrong column: a region seat with only a
    // district name must not silently borrow that district's wording.
    expect(seatPlaceLabel({ level: "region", districtName: "Quezon City" })).toContain(
      "no longer exists",
    );
  });
});

describe("the directory rung list", () => {
  it("covers exactly the three levels the tree draws", () => {
    const levels: DirectoryLevel[] = ["region", "district", "church"];
    for (const level of levels) {
      expect(childLevelOf(level)).not.toBe("region");
      expect(addLevelLabels[level]).toBeTruthy();
    }
  });
});

describe("retiring a place instead of deleting it", () => {
  it("only knows the two states a place may be in", () => {
    expect(isPlaceStatus("active")).toBe(true);
    expect(isPlaceStatus("archived")).toBe(true);
    expect(isPlaceStatus("deleted")).toBe(false);
    expect(isPlaceStatus("")).toBe(false);
    const both: PlaceStatus[] = ["active", "archived"];
    for (const status of both) expect(placeStatusLabels[status]).toBeTruthy();
  });

  it("lets an empty district or region go quiet", () => {
    expect(archiveVerdict({ level: "district", status: "archived", churchCount: 0 }).ok).toBe(true);
    expect(
      archiveVerdict({ level: "region", status: "archived", liveDistrictCount: 0 }).ok,
    ).toBe(true);
  });

  it("refuses to hide a district that still holds churches", () => {
    const one = archiveVerdict({ level: "district", status: "archived", churchCount: 1 });
    expect(one.ok).toBe(false);
    if (!one.ok) expect(one.reason).toContain("one church");

    const many = archiveVerdict({ level: "district", status: "archived", churchCount: 12 });
    expect(many.ok).toBe(false);
    if (!many.ok) expect(many.reason).toContain("12 churches");
  });

  it("refuses to hide a region whose districts are still running", () => {
    const one = archiveVerdict({ level: "region", status: "archived", liveDistrictCount: 1 });
    expect(one.ok).toBe(false);
    if (!one.ok) expect(one.reason).toContain("one active district");

    const many = archiveVerdict({ level: "region", status: "archived", liveDistrictCount: 5 });
    expect(many.ok).toBe(false);
    if (!many.ok) expect(many.reason).toContain("5 active districts");
  });

  it("always allows bringing a place back", () => {
    // Restoring changes nothing about what sits inside, so a district still
    // holding churches comes straight back without a second confirmation.
    expect(archiveVerdict({ level: "district", status: "active", churchCount: 12 }).ok).toBe(true);
    expect(archiveVerdict({ level: "region", status: "active", liveDistrictCount: 5 }).ok).toBe(
      true,
    );
  });

  it("reads an archived place as hidden even when the text is messy", () => {
    expect(isArchivedStatus("Archived")).toBe(true);
    expect(isArchivedStatus("  ARCHIVED ")).toBe(true);
    expect(isArchivedStatus("active")).toBe(false);
    expect(isArchivedStatus(null)).toBe(false);
  });
});

describe("duplicate names inside one parent", () => {
  it("refuses a district that repeats one already in the region", () => {
    const verdict = duplicateVerdict({
      level: "district",
      name: "District 1",
      siblings: ["District 1", "District 2"],
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toContain("already called District 1");
  });

  it("folds case, accents and spacing before comparing", () => {
    // A leader who types the same name with different spacing is adding the
    // church they already have, and the directory must say so rather than
    // quietly building a second identical row.
    expect(
      duplicateVerdict({ level: "church", name: "grace  church", siblings: ["Grace Church"] })
        .ok,
    ).toBe(false);
    expect(
      duplicateVerdict({ level: "church", name: "Nuestra Señora", siblings: ["Nuestra Senora"] })
        .ok,
    ).toBe(false);
    expect(foldName("  Grace   Church ")).toBe("grace church");
  });

  it("allows a new name, and a duplicate elsewhere is not this rule's business", () => {
    // Siblings are the places inside ONE parent, so a church named Saint Mary in
    // another district never reaches this check.
    expect(
      duplicateVerdict({ level: "church", name: "Saint Mary", siblings: ["Grace Church"] }).ok,
    ).toBe(true);
    expect(duplicateVerdict({ level: "district", name: "District 3", siblings: [] }).ok).toBe(true);
  });

  it("asks for a name instead of refusing an empty one", () => {
    const verdict = duplicateVerdict({ level: "district", name: "   ", siblings: ["District 1"] });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.reason).toBe("Type a name first.");
  });
});

describe("a pasted spreadsheet of churches", () => {
  it("reads a name and an address per line, skipping the header", () => {
    const parsed = parseChurchImport({
      text: "Church name,address\nGrace Manila,grace-manila\nNew Life,",
    });
    expect(parsed.problems).toHaveLength(0);
    expect(parsed.rows).toEqual([
      { line: 2, name: "Grace Manila", address: "grace-manila" },
      // A blank address is suggested from the name, exactly as the single
      // registration form does, so a spreadsheet may leave that column out.
      { line: 3, name: "New Life", address: "new-life" },
    ]);
  });

  it("ignores blank lines instead of reporting them", () => {
    const parsed = parseChurchImport({ text: "Grace\n\n\nCrossroads" });
    expect(parsed.rows.map((row) => row.name)).toEqual(["Grace", "Crossroads"]);
    expect(parsed.problems).toHaveLength(0);
  });

  it("reports a repeat inside the file and a repeat already in the district", () => {
    const parsed = parseChurchImport({
      text: "Grace Church\nGrace Church",
      existing: ["Grace Church"],
    });
    // Both rows clash: the first against the live district, the second against
    // the file itself. Either way nothing is created twice.
    expect(parsed.rows).toHaveLength(0);
    expect(parsed.problems).toHaveLength(2);
    expect(parsed.problems[0]?.reason).toContain("already in this district");
  });

  it("keeps a quoted name with a comma in one piece", () => {
    const parsed = parseChurchImport({ text: '"Grace, Too",grace-too' });
    expect(parsed.rows[0]).toEqual({ line: 1, name: "Grace, Too", address: "grace-too" });
  });

  it("says which line has no name rather than dropping it silently", () => {
    const parsed = parseChurchImport({ text: "Grace\n,no-name-here" });
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.problems[0]).toEqual({ line: 2, reason: "This row has no church name." });
  });
});
