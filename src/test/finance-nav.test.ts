import { describe, expect, it } from "vitest";
import {
  canReadFinanceSection,
  financeNav,
  financeNavGroupFor,
  financeNavSearch,
  financeResource,
  financeSectionIds,
  financeSections,
  readableFinanceNav,
  readableSectionsIn,
} from "@/lib/finance-sections";
import { permissionResources } from "@/features/permissions/permissions-directory";

/**
 * The Finance module is five doors, not eight screens.
 *
 * The eight sub-modules are how the books are organised; the five doors are how a
 * treasurer asks for them. These tests hold both halves of that: the door list a
 * person actually sees, and the rule that a door is only a lens — the grant behind
 * each area is unchanged, so sitting a screen beside one you may open does not
 * open it for you.
 */

const DOORS = ["received", "spent", "money", "reports", "tax"];

const LABELS = [
  "Record Money Received",
  "Record Money Spent",
  "Manage Church Money",
  "View Financial Reports",
  "Tax & Compliance",
];

describe("the five finance doors", () => {
  it("is the five workflows, in the order a treasurer works", () => {
    expect(financeNav.map((group) => group.id)).toEqual(DOORS);
    expect(financeNav.map((group) => group.label)).toEqual(LABELS);
  });

  it("gives every door a short name for a collapsed side bar and a sentence", () => {
    for (const group of financeNav) {
      expect(group.shortLabel.length).toBeGreaterThan(2);
      expect(group.shortLabel.length).toBeLessThanOrEqual(group.label.length);
      expect(group.description.endsWith(".")).toBe(true);
    }
  });

  it("keeps every existing area reachable, so no screen was dropped", () => {
    const inside = financeNav.flatMap((group) => group.sections);
    for (const section of financeSectionIds.filter((id) => id !== "overview")) {
      expect(inside).toContain(section);
    }
  });

  it("opens each door on an area it actually contains", () => {
    for (const group of financeNav) {
      expect(group.sections).toContain(group.entry);
    }
  });

  it("leaves the overview as the hub landing rather than a sixth door", () => {
    expect(financeNav.some((group) => group.sections.includes("overview"))).toBe(false);
    expect(financeNavGroupFor("overview")).toBeUndefined();
  });

  it("files each area under the door a treasurer would look in", () => {
    expect(financeNavGroupFor("tithes")?.id).toBe("received");
    expect(financeNavGroupFor("donations")?.id).toBe("received");
    expect(financeNavGroupFor("expenses")?.id).toBe("spent");
    expect(financeNavGroupFor("funds")?.id).toBe("money");
    expect(financeNavGroupFor("transactions")?.id).toBe("money");
    expect(financeNavGroupFor("reports")?.id).toBe("reports");
    expect(financeNavGroupFor("budgets")?.id).toBe("reports");
  });

  it("sends the tax door to the BIR side of the reports and the reports door to statements", () => {
    const tax = financeNav.find((group) => group.id === "tax")!;
    const reports = financeNav.find((group) => group.id === "reports")!;
    expect(financeNavSearch(tax)).toEqual({ section: "reports", focus: "tax" });
    expect(financeNavSearch(reports)).toEqual({ section: "reports" });
  });
});

describe("a door is a lens, never a new permission", () => {
  it("asks for the grant each area already had", () => {
    for (const group of financeNav) {
      for (const section of group.sections) {
        expect(financeResource(section)).toBe(`finance.${section}`);
      }
    }
  });

  it("adds no grant named after a door", () => {
    const keys = permissionResources.map((resource) => resource.id).filter((id) => id.startsWith("finance."));
    expect(keys).toEqual(["finance.overview", ...financeSections.filter((s) => s.id !== "overview").map((s) => `finance.${s.id}`)]);
    // A door id that is not also the name of an area must never become a key.
    // "reports" is both — that key is the area's own grant, not the door's.
    for (const id of ["received", "spent", "money", "tax"]) {
      expect(keys).not.toContain(`finance.${id}`);
    }
    expect(financeSectionIds).not.toContain("tax");
  });

  it("still refuses a typed address for an area inside a door the person may open", () => {
    // She counts offerings, so Money received is her door — but donations inside it
    // is a different area with a different grant, and typing it must stay refused.
    const counter = { "finance.tithes": { read: true } };
    expect(readableFinanceNav(counter).map((group) => group.id)).toEqual(["received"]);
    expect(canReadFinanceSection("tithes", counter)).toBe(true);
    expect(canReadFinanceSection("donations", counter)).toBe(false);
  });

  it("shows only the areas inside a door that the person may open", () => {
    const counter = { "finance.tithes": { read: true } };
    const received = readableFinanceNav(counter)[0]!;
    expect(readableSectionsIn(received, counter).map((section) => section.id)).toEqual(["tithes"]);
  });

  it("keeps the order the door lists its areas in", () => {
    const both = { "finance.tithes": { read: true }, "finance.donations": { read: true } };
    const received = readableFinanceNav(both)[0]!;
    expect(received.sections).toEqual(["tithes", "donations"]);
    expect(readableSectionsIn(received, both).map((section) => section.id)).toEqual(["tithes", "donations"]);
  });
});

describe("which doors a person may open", () => {
  it("opens all five for a visitor with no account", () => {
    expect(readableFinanceNav(null).map((group) => group.id)).toEqual(DOORS);
  });

  it("shows nothing to a role with no finance grant at all", () => {
    expect(readableFinanceNav({})).toEqual([]);
  });

  it("gives the reports grant both the reports door and the tax door", () => {
    const reader = { "finance.reports": { read: true } };
    expect(readableFinanceNav(reader).map((group) => group.id)).toEqual(["reports", "tax"]);
  });

  it("keeps the tax door shut when the reports grant is missing", () => {
    const spender = { "finance.expenses": { read: true } };
    const doors = readableFinanceNav(spender).map((group) => group.id);
    expect(doors).toEqual(["spent"]);
    expect(doors).not.toContain("tax");
  });

  it("shows the church money door to a role trusted with either half of it", () => {
    expect(readableFinanceNav({ "finance.funds": { read: true } }).map((g) => g.id)).toEqual(["money"]);
    expect(readableFinanceNav({ "finance.transactions": { read: true } }).map((g) => g.id)).toEqual(["money"]);
  });

  it("treats a write-only grant inside a door as no access to it", () => {
    expect(readableFinanceNav({ "finance.budgets": { create: true } })).toEqual([]);
  });
});
