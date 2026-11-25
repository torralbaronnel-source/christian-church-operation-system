import { describe, expect, it } from "vitest";
import {
  canReadFinanceSection,
  financeBreadcrumb,
  financeResource,
  financeSections,
  readableFinanceSections,
} from "@/lib/finance-sections";
import { permissionResources } from "@/features/permissions/permissions-directory";

// Finance is one root hub with seven sub-modules, and every sub-module asks for
// its own grant. These tests hold that shape: the retired local team tab stays
// gone, and a role trusted with one area cannot reach another by typing it.

const SUB_MODULES = ["tithes", "donations", "expenses", "transactions", "funds", "budgets", "reports"];

describe("the finance section list", () => {
  it("is the overview plus the seven sub-modules, in order", () => {
    expect(financeSections.map((section) => section.id)).toEqual(["overview", ...SUB_MODULES]);
  });

  it("no longer carries the retired finance team tab", () => {
    expect(financeSections.some((section) => section.id === ("users" as never))).toBe(false);
  });

  it("gives every section a label and a description a person can read", () => {
    for (const section of financeSections) {
      expect(section.label.length).toBeGreaterThan(2);
      expect(section.description.endsWith(".")).toBe(true);
    }
  });
});

describe("which finance areas a person may open", () => {
  const tithesOnly = { "finance.tithes": { read: true, write: true } };

  it("opens the whole module for a visitor with no account", () => {
    expect(readableFinanceSections(null).map((s) => s.id)).toEqual(financeSections.map((s) => s.id));
  });

  it("shows only the area a counter was trusted with", () => {
    expect(readableFinanceSections(tithesOnly).map((s) => s.id)).toEqual(["tithes"]);
  });

  it("refuses a typed address for an area the role does not hold", () => {
    expect(canReadFinanceSection("tithes", tithesOnly)).toBe(true);
    expect(canReadFinanceSection("budgets", tithesOnly)).toBe(false);
    expect(canReadFinanceSection("reports", tithesOnly)).toBe(false);
  });

  it("keeps the overview closed to a role with no finance grant at all", () => {
    expect(readableFinanceSections({})).toEqual([]);
    expect(canReadFinanceSection("overview", {})).toBe(false);
  });

  it("treats a write-only grant as no access to the area", () => {
    expect(canReadFinanceSection("expenses", { "finance.expenses": { create: true } })).toBe(false);
  });
});

describe("the finance trail and grant keys", () => {
  it("names the module for the root and the area inside it", () => {
    expect(financeBreadcrumb("overview")).toEqual(["Finance"]);
    expect(financeBreadcrumb("tithes")).toEqual(["Finance", "Tithes & Offerings"]);
    expect(financeBreadcrumb("reports")).toEqual(["Finance", "Financial Reports"]);
  });

  it("asks for one grant per sub-module", () => {
    expect(financeResource("overview")).toBe("finance.overview");
    expect(financeResource("budgets")).toBe("finance.budgets");
  });

  it("offers all eight keys in the access matrix and no team key", () => {
    const finance = permissionResources.map((resource) => resource.id).filter((id) => id.startsWith("finance."));
    expect(finance).toEqual(["finance.overview", ...SUB_MODULES.map((id) => `finance.${id}`)]);
    expect(permissionResources.some((resource) => resource.id === "finance.users")).toBe(false);
  });
});
