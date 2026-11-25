// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  groupPlacementsByRegion,
  orgLevelLabels,
  orgLevels,
  type PlacementForTree,
} from "@/features/organization/organization-directory";

// The console draws Region → District → Church from the flat church list, so the
// grouping is pure and lives in the rules file. These tests hold it to the one
// rule people get wrong: a church reaches a region *through* its district.

function church(name: string, districtId: string | null, regionId: string | null): PlacementForTree {
  return {
    churchId: `cch_${name.toLowerCase().replace(/\s+/g, "-")}`,
    name,
    districtId,
    districtName: districtId ? `District for ${name}` : null,
    regionId,
    regionName: regionId ? `Region for ${name}` : null,
  };
}

describe("grouping churches into a hierarchy", () => {
  it("puts each church under its own district and region", () => {
    const tree = groupPlacementsByRegion([
      { ...church("Grace", "dst_a", "reg_1"), districtName: "District 1", regionName: "Region North" },
      { ...church("Hope", "dst_a", "reg_1"), districtName: "District 1", regionName: "Region North" },
      { ...church("Cornerstone", "dst_b", "reg_1"), districtName: "District 2", regionName: "Region North" },
      { ...church("Calvary", "dst_c", "reg_2"), districtName: "District 3", regionName: "Region South" },
    ]);

    expect(tree.regions.map((region) => region.name)).toEqual(["Region North", "Region South"]);
    expect(tree.regions[0]?.churchCount).toBe(3);
    expect(tree.regions[0]?.districts.map((district) => district.name)).toEqual([
      "District 1",
      "District 2",
    ]);
    expect(tree.regions[0]?.districts[0]?.churches.map((row) => row.name)).toEqual([
      "Grace",
      "Hope",
    ]);
    expect(tree.regions[1]?.churchCount).toBe(1);
    expect(tree.unplaced).toEqual([]);
  });

  it("keeps a church out of every region until it is placed in a district", () => {
    // A church may carry a region id and still have no district. It reaches the
    // region through the district, so without one it belongs to no region.
    const tree = groupPlacementsByRegion([
      church("Grace", null, "reg_1"),
      church("Hope", "dst_a", "reg_1"),
    ]);

    expect(tree.regions[0]?.churchCount).toBe(1);
    expect(tree.unplaced.map((row) => row.name)).toEqual(["Grace"]);
  });

  it("lists every church as unplaced when nothing is grouped yet", () => {
    const tree = groupPlacementsByRegion([
      church("Grace", null, null),
      church("Hope", null, null),
    ]);

    expect(tree.regions).toEqual([]);
    expect(tree.unplaced.map((row) => row.name)).toEqual(["Grace", "Hope"]);
  });

  it("still draws a half-filled record instead of dropping it", () => {
    const tree = groupPlacementsByRegion([
      { churchId: "cch_x", name: "Mystery", districtId: "dst_x", regionId: "reg_x" },
    ]);

    expect(tree.regions[0]?.name).toBe("Unnamed region");
    expect(tree.regions[0]?.districts[0]?.name).toBe("Unnamed district");
    expect(tree.regions[0]?.districts[0]?.churches.map((row) => row.name)).toEqual(["Mystery"]);
  });

  it("sorts churches, districts and regions by name so the screen is steady", () => {
    const tree = groupPlacementsByRegion([
      { ...church("Zion", "dst_2", "reg_b"), districtName: "Beta", regionName: "Zulu" },
      { ...church("Alpha", "dst_1", "reg_a"), districtName: "Gamma", regionName: "Alpha" },
      { ...church("Blessed", "dst_1", "reg_a"), districtName: "Gamma", regionName: "Alpha" },
    ]);

    expect(tree.regions.map((region) => region.name)).toEqual(["Alpha", "Zulu"]);
    expect(tree.regions[0]?.districts[0]?.churches.map((row) => row.name)).toEqual([
      "Alpha",
      "Blessed",
    ]);
  });
});

describe("level wording", () => {
  it("names every level the console can offer", () => {
    for (const level of orgLevels) {
      expect(orgLevelLabels[level]).toBeTruthy();
    }
    expect(orgLevelLabels.platform).toBe("Whole platform");
  });
});
