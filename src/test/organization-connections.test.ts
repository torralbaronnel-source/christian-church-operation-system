import { describe, expect, test } from "vitest";
import {
  bulkLinkPlan,
  connectionLines,
  linkableChurchesOf,
  organizationFacts,
  ownedChurchesOf,
  type OrgChurchRow,
} from "@/features/organization/organization-connections";

/** Three churches: two owned here, one owned by a different organization. */
const rows: OrgChurchRow[] = [
  {
    churchId: "c1",
    name: "Bethany",
    slug: "bethany",
    organizationId: "org-a",
    regionName: "Region I",
    districtName: "District 1",
    memberCount: 40,
  },
  {
    churchId: "c2",
    name: "Cornerstone",
    slug: "cornerstone",
    organizationId: "org-a",
    memberCount: 0,
  },
  {
    churchId: "c3",
    name: "Demo Community",
    slug: "demo",
    organizationId: null,
    districtName: "District 1",
    memberCount: 51,
  },
  {
    churchId: "c4",
    name: "Ebenezer",
    slug: "ebenezer",
    organizationId: "org-b",
    regionName: "Region II",
    districtName: "District 4",
    memberCount: 12,
  },
];

const names = { "org-a": "JCFBC", "org-b": "Northern Network" };

describe("ownedChurchesOf", () => {
  test("returns only the churches this organization owns", () => {
    const owned = ownedChurchesOf("org-a", rows);
    expect(owned.map((church) => church.churchId)).toEqual(["c1", "c2"]);
  });

  test("never lists another organization's church under this one", () => {
    const owned = ownedChurchesOf("org-a", rows);
    expect(owned.some((church) => church.churchId === "c3")).toBe(false);
    expect(owned.some((church) => church.churchId === "c4")).toBe(false);
  });

  test("an organization that owns nothing owns nothing", () => {
    expect(ownedChurchesOf("org-empty", rows)).toEqual([]);
  });
});

describe("linkableChurchesOf", () => {
  test("offers every church that is not here yet", () => {
    const linkable = linkableChurchesOf({ organizationId: "org-a", churches: rows, organizationNames: names });
    expect(linkable.map((church) => church.churchId)).toEqual(["c3", "c4"]);
  });

  test("marks the church that would be taken from another organization", () => {
    const linkable = linkableChurchesOf({ organizationId: "org-a", churches: rows, organizationNames: names });
    const taken = linkable.find((church) => church.churchId === "c4");
    expect(taken?.takesFromElsewhere).toBe(true);
    expect(taken?.ownedBy).toBe("Northern Network");
  });

  test("an independent church is linkable without taking anything", () => {
    const linkable = linkableChurchesOf({ organizationId: "org-a", churches: rows, organizationNames: names });
    const free = linkable.find((church) => church.churchId === "c3");
    expect(free?.takesFromElsewhere).toBe(false);
    expect(free?.ownedBy).toBeNull();
  });

  test("an unknown owning organization is still named, never left blank", () => {
    const linkable = linkableChurchesOf({ organizationId: "org-a", churches: rows, organizationNames: {} });
    const taken = linkable.find((church) => church.churchId === "c4");
    expect(taken?.ownedBy).toBe("another organization");
  });
});

describe("bulkLinkPlan", () => {
  test("says plainly when every church is already here", () => {
    const plan = bulkLinkPlan({
      organizationId: "org-a",
      candidates: rows.filter((church) => church.organizationId === "org-a"),
      organizationNames: names,
    });
    expect(plan.willLink).toEqual([]);
    expect(plan.sentence).toBe("Every church here already belongs to this organization.");
  });

  test("names how many change hands and how many leave another organization", () => {
    const plan = bulkLinkPlan({
      organizationId: "org-a",
      candidates: rows.filter((church) => church.districtName === "District 1"),
      organizationNames: names,
    });
    // c3 is independent, c4 sits in another district, so only c3 is a candidate.
    expect(plan.willLink.map((church) => church.churchId)).toEqual(["c3"]);
    expect(plan.sentence).toBe("1 church will be linked. Its records stay its own.");
  });

  test("counts a church taken from another organization separately", () => {
    const plan = bulkLinkPlan({
      organizationId: "org-a",
      candidates: [rows[2]!, rows[3]!],
      organizationNames: names,
    });
    expect(plan.willLink).toHaveLength(2);
    expect(plan.fromElsewhere.map((church) => church.churchId)).toEqual(["c4"]);
    expect(plan.sentence).toContain("1 of them leave");
    expect(plan.sentence).toContain("Northern Network");
  });

  test("counts the churches already inside this organization", () => {
    const plan = bulkLinkPlan({ organizationId: "org-a", candidates: rows, organizationNames: names });
    expect(plan.alreadyHere).toBe(2);
  });
});

describe("organizationFacts", () => {
  test("totals the churches and the people it owns", () => {
    const facts = organizationFacts({ headquartersChurchId: "c1", owned: ownedChurchesOf("org-a", rows) });
    expect(facts.churches).toBe(2);
    expect(facts.people).toBe(40);
  });

  test("names the gaps instead of hiding them", () => {
    const facts = organizationFacts({ headquartersChurchId: null, owned: ownedChurchesOf("org-a", rows) });
    expect(facts.hasMotherChurch).toBe(false);
    expect(facts.ungrouped).toBe(1);
    expect(facts.empty).toBe(1);
    expect(facts.summary).toBe("2 churches · 40 people · no mother church named · 1 in no district · 1 with no one on the roll");
  });

  test("says nothing about a gap that is not there", () => {
    const facts = organizationFacts({
      headquartersChurchId: "c1",
      owned: ownedChurchesOf("org-a", rows).filter((church) => church.districtName),
    });
    expect(facts.summary).not.toContain("no mother church");
    expect(facts.summary).not.toContain("in no district");
  });
});

describe("connectionLines", () => {
  test("spells out grouping through the region and district", () => {
    const lines = connectionLines({ church: rows[0]!, organizationName: "JCFBC", isMotherChurch: true });
    expect(lines[0]).toEqual({ label: "Grouping", value: "Region I · District 1", warn: false });
    expect(lines[1]).toEqual({ label: "Ownership", value: "JCFBC", warn: false });
    expect(lines[2]?.value).toBe("Mother church");
  });

  test("warns when a church sits in no district", () => {
    const lines = connectionLines({ church: rows[1]!, organizationName: "JCFBC", isMotherChurch: false });
    expect(lines[0]?.warn).toBe(true);
    expect(lines[0]?.value).toBe("Independent · no region or district");
  });

  test("names a district that carries no region instead of calling the church independent", () => {
    const lines = connectionLines({ church: rows[2]!, organizationName: null, isMotherChurch: false });
    expect(lines[0]?.value).toBe("No region · District 1");
    expect(lines[0]?.warn).toBe(true);
  });

  test("an organization's church still names its own records when ownership is unset", () => {
    const lines = connectionLines({ church: rows[2]!, organizationName: null, isMotherChurch: false });
    expect(lines[1]?.value).toBe("Its own records");
  });
});
