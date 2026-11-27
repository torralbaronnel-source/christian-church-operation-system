import { describe, expect, test } from "vitest";

import {
  connectionFacts,
  independentChurches,
  organizationTabs,
  platformOnlyLogins,
  plural,
  portalOpenings,
  sharedLogins,
  structureGaps,
  tabFacts,
  tabMeta,
  type LoginGroup,
} from "@/features/organization/organization-tabs";

/** A church row shaped like the hierarchy read the console already has. */
function church(overrides: {
  churchId: string;
  name?: string;
  slug?: string;
  status?: string;
  districtId?: string | null;
  districtName?: string | null;
  memberCount?: number;
  organizationId?: string | null;
}) {
  return {
    churchId: overrides.churchId,
    name: overrides.name ?? `Church ${overrides.churchId}`,
    slug: overrides.slug ?? overrides.churchId,
    status: overrides.status ?? "active",
    districtId: overrides.districtId ?? null,
    districtName: overrides.districtName ?? null,
    memberCount: overrides.memberCount ?? 0,
    organizationId: overrides.organizationId ?? null,
  };
}

function organization(overrides: {
  id: string;
  name?: string;
  governance?: string;
  headquartersName?: string | null;
}) {
  return {
    id: overrides.id,
    name: overrides.name ?? `Org ${overrides.id}`,
    governance: overrides.governance ?? "centralized",
    headquartersName: overrides.headquartersName ?? null,
    churchCount: 0,
    memberCount: 0,
  };
}

describe("the module is three jobs", () => {
  test("names three tabs, each with a purpose", () => {
    expect(organizationTabs).toEqual(["structure", "governance", "access"]);
    for (const name of organizationTabs) {
      expect(tabMeta[name].label.length).toBeGreaterThan(0);
      expect(tabMeta[name].purpose.length).toBeGreaterThan(0);
    }
  });

  test("gives each tab a fact line that names what it counts", () => {
    const facts = tabFacts({
      regions: 1,
      districts: 2,
      churches: 3,
      organizations: 1,
      seats: 4,
      sharedLogins: 0,
    });
    expect(facts.structure).toBe("1 region · 2 districts · 3 churches");
    expect(facts.governance).toContain("1 organization");
    expect(facts.access).toBe("4 seats · 0 shared logins");
  });

  test("plural() reads as a sentence for one and for many", () => {
    expect(plural(1, "church", "churches")).toBe("1 church");
    expect(plural(2, "church", "churches")).toBe("2 churches");
    expect(plural(0, "church", "churches")).toBe("0 churches");
  });
});

describe("structure gaps", () => {
  test("a church in no district is reported as blocking a regional seat", () => {
    const gaps = structureGaps([church({ churchId: "a", districtId: null })]);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.blocksSeat).toBe(true);
    expect(gaps[0]?.reason).toContain("no district");
  });

  test("a placed church that is not active is a record to restore, not a lockout", () => {
    const gaps = structureGaps([
      church({ churchId: "a", districtId: "d1", status: "paused" }),
    ]);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.blocksSeat).toBe(false);
    expect(gaps[0]?.reason).toContain("paused");
  });

  test("an active, placed church is never listed", () => {
    expect(structureGaps([church({ churchId: "a", districtId: "d1" })])).toEqual([]);
  });

  test("a church in no district sorts above one that only needs restoring", () => {
    const gaps = structureGaps([
      church({ churchId: "restore", districtId: "d1", status: "paused" }),
      church({ churchId: "unplaced", districtId: null }),
    ]);
    expect(gaps.map((gap) => gap.churchId)).toEqual(["unplaced", "restore"]);
  });
});

describe("how churches connect", () => {
  const churches = [
    church({ churchId: "a", districtId: "d1", memberCount: 10, organizationId: "org1" }),
    church({ churchId: "b", districtId: null, memberCount: 5, organizationId: "org1" }),
    church({ churchId: "c", districtId: "d1", memberCount: 7, organizationId: null }),
  ];

  test("counts only the churches the organization owns, never the whole platform", () => {
    const [first] = connectionFacts(
      [organization({ id: "org1", name: "Network", headquartersName: "Mother" })],
      churches,
    );
    expect(first?.churchCount).toBe(2);
    expect(first?.memberCount).toBe(15);
    expect(first?.motherName).toBe("Mother");
  });

  test("says which way the model leans, from the shared governance table", () => {
    const [central, federated] = connectionFacts(
      [organization({ id: "c1", governance: "centralized" }), organization({ id: "f1", governance: "federated" })],
      churches,
    );
    expect(central?.modelLabel).toBe("Centralized");
    expect(central?.unitsMayDiffer).toBe(false);
    expect(central?.modelSentence).toContain("full administrative authority");
    expect(federated?.unitsMayDiffer).toBe(true);
  });

  test("counts owned churches that sit in no district", () => {
    const [first] = connectionFacts([organization({ id: "org1" })], churches);
    expect(first?.unplaced).toBe(1);
  });

  test("an organization with no church still appears, at zero", () => {
    const [first] = connectionFacts([organization({ id: "empty" })], churches);
    expect(first?.churchCount).toBe(0);
    expect(first?.memberCount).toBe(0);
  });

  test("independent churches are the ones outside every policy", () => {
    expect(independentChurches(churches).map((row) => row.churchId)).toEqual(["c"]);
  });
});

describe("portal doors", () => {
  test("each church gets its own address, built from its slug", () => {
    const [opening] = portalOpenings(
      [church({ churchId: "a", name: "Grace", slug: "grace", districtName: "District 1" })],
      [],
    );
    expect(opening?.address.startsWith("https://")).toBe(true);
    expect(opening?.address).toContain("grace");
    expect(opening?.place).toBe("District 1");
  });

  test("a church in no district says so instead of leaving the cell blank", () => {
    const [opening] = portalOpenings([church({ churchId: "a" })], []);
    expect(opening?.place).toBe("In no district");
  });

  test("names whose records sit behind the door", () => {
    const rows = portalOpenings(
      [
        church({ churchId: "a", name: "Owned", organizationId: "org1" }),
        church({ churchId: "b", name: "Alone", organizationId: null }),
      ],
      [{ id: "org1", name: "Northern Network" }],
    );
    expect(rows.find((row) => row.churchId === "a")?.records).toBe("Northern Network");
    expect(rows.find((row) => row.churchId === "b")?.records).toBe("Its own records");
  });

  test("lists churches by name so the page has a stable order", () => {
    const rows = portalOpenings(
      [
        church({ churchId: "b", name: "Zion" }),
        church({ churchId: "a", name: "Alpha" }),
      ],
      [],
    );
    expect(rows.map((row) => row.name)).toEqual(["Alpha", "Zion"]);
  });
});

describe("shared logins", () => {
  const rows: LoginGroup[] = [
    { email: "two@church.ph", workosUserIds: ["user_1"], churches: ["a", "b"], platform: false },
    { email: "one@church.ph", workosUserIds: ["user_2"], churches: ["a"], platform: false },
    { email: "ops@church.ph", workosUserIds: ["user_3"], churches: ["a", "b", "c"], platform: true },
    { email: "staff@coss.life", workosUserIds: ["user_4"], churches: [], platform: true },
  ];

  test("lists only addresses that open more than one church", () => {
    const shared = sharedLogins(rows);
    expect(shared.map((row) => row.email)).toEqual(["ops@church.ph", "two@church.ph"]);
    expect(shared.every((row) => row.churchCount >= 2)).toBe(true);
  });

  test("an address that also runs the console is marked as such", () => {
    const shared = sharedLogins(rows);
    expect(shared.find((row) => row.email === "ops@church.ph")?.platform).toBe(true);
    expect(shared.find((row) => row.email === "two@church.ph")?.platform).toBe(false);
  });

  test("two accounts for one address is reported as a repair, not as sharing", () => {
    const [row] = sharedLogins([
      { email: "dup@church.ph", workosUserIds: ["user_a", "user_b"], churches: ["a", "b"], platform: false },
    ]);
    expect(row?.logins).toBe(2);
    expect(row?.churchCount).toBe(2);
  });

  test("counts console staff who run no church, without listing them as shared", () => {
    expect(platformOnlyLogins(rows)).toBe(1);
    expect(sharedLogins(rows).map((row) => row.email)).not.toContain("staff@coss.life");
  });
});
