import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import {
  formatBytes,
  lifecycleRefusal,
  lifecycleSummary,
  purgeConfirmationPhrase,
  purgeConfirmed,
  tenantDeleteArgs,
  tenantDeleteWhere,
  tenantRemnantWhere,
  tenantSharedTables,
  tenantStoragePrefixes,
  tenantTables,
  tenantTierLabels,
} from "@/features/tenant-lifecycle/tenant-lifecycle-directory";
import {
  churchAllowsAction,
  churchClosedMessage,
  churchStatusLabels,
  churchStatuses,
} from "@/lib/church-directory";

// The rules behind the tenant lifecycle cockpit. A purge is irreversible, so the
// phrase, the order of the tables and the shut-church rules are pinned here
// rather than trusted to the console's own copy.

function call(path: string) {
  const request = new Request(`https://ccos-api.example${path}`, {
    method: "POST",
    headers: { origin: "https://portal.example.church", "content-type": "application/json" },
    body: "{}",
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

describe("tenant bundle inventory", () => {
  it("names every table once, so a purge cannot delete one twice", () => {
    const names = tenantTables.map((entry) => entry.table);
    expect(new Set(names).size).toBe(names.length);
  });

  it("deletes the church's own people before their roles, and the root last", () => {
    const names = tenantTables.map((entry) => entry.table);
    expect(names.indexOf("church_auth_sessions")).toBeLessThan(names.indexOf("people"));
    expect(names.indexOf("role_permissions")).toBeLessThan(names.indexOf("roles"));
    expect(names.indexOf("church_members")).toBeLessThan(names.indexOf("households"));
    // The root row is never part of this list: it is removed after every child.
    expect(names).not.toContain("churches");
  });

  it("keys account profiles by the church-prefixed id, not a church column", () => {
    const profiles = tenantTables.find((entry) => entry.table === "account_profiles");
    expect(profiles?.key).toBe("profileId");
  });

  it("looks for a member transfer on both sides of the move", () => {
    const transfers = tenantTables.find((entry) => entry.table === "member_transfers");
    expect(transfers?.key).toBe("churchOrTarget");
  });

  it("deletes prayer responses before the requests they answer", () => {
    const names = tenantTables.map((entry) => entry.table);
    expect(names).toContain("prayer_requests");
    expect(names.indexOf("prayer_interactions")).toBeLessThan(names.indexOf("prayer_requests"));
    for (const table of ["prayer_requests", "prayer_interactions"]) {
      expect(tenantTables.find((entry) => entry.table === table)?.key).toBe("churchId");
    }
  });

  it("keeps the application a church arrived through, and says what is left to clear", () => {
    const names = tenantTables.map((entry) => entry.table);
    // The application is the platform's record, not the church's own row.
    expect(names).not.toContain("church_portal_requests");
    const shared = tenantSharedTables.find((entry) => entry.table === "church_portal_requests");
    expect(shared?.reason).toContain("link");
  });

  it("binds the church id instead of splicing it into the delete", () => {
    for (const entry of tenantTables) {
      const { clause, placeholders } = tenantDeleteWhere(entry.table, entry.key);
      // Every value position is a placeholder, so no id can ever shape the SQL.
      expect(clause.split("?").length - 1).toBe(placeholders);
      expect(clause).toContain(entry.key === "profileId" ? ".id LIKE" : ".church_id =");
    }
    // A transfer is found on both sides of the move, so it needs both bounds.
    expect(tenantDeleteWhere("member_transfers", "churchOrTarget").placeholders).toBe(2);
  });

  it("counts the sign-in attempt counters, which now name their church", () => {
    const throttle = tenantTables.find((entry) => entry.table === "church_auth_throttle");
    expect(throttle?.key).toBe("churchId");
    expect(throttle?.tier).toBe("identity");
    // Before the people who sign in, so nothing is left holding a counter.
    const names = tenantTables.map((entry) => entry.table);
    expect(names.indexOf("church_auth_throttle")).toBeLessThan(names.indexOf("people"));
  });

  it("leaves the platform's own shared tables out of the bundle, and says why", () => {
    const names = tenantTables.map((entry) => entry.table);
    const shared = tenantSharedTables.map((entry) => entry.table);
    expect(shared).toContain("platform_settings");
    for (const entry of tenantSharedTables) {
      // A shared table in the purge list would delete platform-wide data.
      expect(names).not.toContain(entry.table);
      expect(entry.reason.length).toBeGreaterThan(20);
    }
  });

  it("keeps every tenant folder under the church's own id or address", () => {
    const prefixes = tenantStoragePrefixes("cch_gnccc_01", "gnccc");
    expect(prefixes).toContain("COSS profile picture/gnccc/");
    expect(prefixes).toContain("branding/cch_gnccc_01/");
    for (const prefix of prefixes) expect(prefix.endsWith("/")).toBe(true);
  });
});

describe("the delete values a purge binds", () => {
  it("carries the wildcard with the profile prefix, so a profile is not missed", () => {
    // A bare church id matches no profile id at all. That is exactly how a
    // purged church's own administrator row outlived its church.
    expect(tenantDeleteArgs("profileId", "cch_gnccc_01")).toEqual(["cch_gnccc_01:%"]);
  });

  it("binds the church id twice for a table keyed by two churches", () => {
    expect(tenantDeleteArgs("churchOrTarget", "cch_gnccc_01")).toEqual(["cch_gnccc_01", "cch_gnccc_01"]);
  });

  it("binds one value for an ordinary tenant table", () => {
    expect(tenantDeleteArgs("churchId", "cch_gnccc_01")).toEqual(["cch_gnccc_01"]);
  });

  it("binds exactly the placeholders the clause asks for", () => {
    for (const entry of tenantTables) {
      const { clause, placeholders } = tenantDeleteWhere(entry.table, entry.key);
      expect(clause.split("?").length - 1).toBe(placeholders);
      expect(tenantDeleteArgs(entry.key, "cch_gnccc_01")).toHaveLength(placeholders);
    }
  });
});

describe("residue a row-keyed delete walks past", () => {
  it("clears the church's own storage folder, in both spellings", () => {
    const args = tenantRemnantWhere("cch_gnccc_01", "gnccc").map((entry) => entry.args.join(" "));
    expect(args).toContain("%/COSS profile picture/gnccc/%");
    expect(args).toContain("%/COSS%20profile%20picture/gnccc/%");
  });

  it("clears the sign-in counter keyed by the address rather than the id", () => {
    const throttle = tenantRemnantWhere("cch_gnccc_01", "gnccc").find((entry) => entry.table === "church_auth_throttle");
    expect(throttle?.args).toEqual(["gnccc"]);
  });

  it("never reaches a person whose email merely names the church", () => {
    // The founder's own profile carries ronnel@gnccc.ph, and it is not the
    // church's row to delete. Only the counter is keyed by the bare address; a
    // profile clause must always name a storage folder, never a plain word match.
    for (const entry of tenantRemnantWhere("cch_gnccc_01", "gnccc")) {
      if (entry.table !== "account_profiles") continue;
      for (const arg of entry.args) expect(arg).toMatch(/^%\/COSS( |%20)profile( |%20)picture\//);
    }
  });

  it("never names the platform-wide row or the audit trail", () => {
    const tables = tenantRemnantWhere("cch_gnccc_01", "gnccc").map((entry) => entry.table);
    expect(tables).not.toContain("platform_settings");
    expect(tables).not.toContain("audit_logs");
  });
});

describe("purge confirmation", () => {
  it("asks for the church's own address in the phrase", () => {
    expect(purgeConfirmationPhrase("gnccc")).toBe("DELETE gnccc");
  });

  it("refuses a near miss, a different church and an empty answer", () => {
    expect(purgeConfirmed("DELETE gnccc", "gnccc")).toBe(true);
    expect(purgeConfirmed("  DELETE gnccc  ", "gnccc")).toBe(true);
    expect(purgeConfirmed("delete gnccc", "gnccc")).toBe(false);
    expect(purgeConfirmed("DELETE", "gnccc")).toBe(false);
    expect(purgeConfirmed("DELETE grace", "gnccc")).toBe(false);
    expect(purgeConfirmed("", "gnccc")).toBe(false);
  });
});

describe("church status rules", () => {
  it("lets an active church do everything", () => {
    expect(churchAllowsAction("active", "write")).toBe(true);
    expect(churchAllowsAction("active", "read")).toBe(true);
  });

  it("makes an archived church read-only, never writable", () => {
    expect(churchAllowsAction("archived", "read")).toBe(true);
    expect(churchAllowsAction("archived", "write")).toBe(false);
    expect(churchAllowsAction("archived", "delete")).toBe(false);
  });

  it("shuts a suspended or pending church completely", () => {
    expect(churchAllowsAction("suspended", "read")).toBe(false);
    expect(churchAllowsAction("pending", "read")).toBe(false);
  });

  it("gives a shut church its own sentence at sign-in", () => {
    expect(churchClosedMessage("suspended")).toContain("suspended");
    expect(churchClosedMessage("archived")).toContain("archived");
    expect(churchClosedMessage("active")).toBeNull();
  });
});

describe("lifecycle actions", () => {
  it("suspends only an active church and reactivates only a shut one", () => {
    expect(lifecycleRefusal("active", "suspend")).toBeNull();
    expect(lifecycleRefusal("suspended", "suspend")).toContain("active church");
    expect(lifecycleRefusal("suspended", "reactivate")).toBeNull();
    expect(lifecycleRefusal("active", "reactivate")).toContain("already active");
    expect(lifecycleRefusal("archived", "archive")).toContain("already archived");
  });

  it("never blocks a purge on status alone: the typed phrase decides", () => {
    expect(lifecycleRefusal("active", "purge")).toBeNull();
    expect(lifecycleRefusal("archived", "purge")).toBeNull();
  });

  it("writes a summary that says what was kept, not only what changed", () => {
    expect(lifecycleSummary("suspend", "Grace", "gnccc")).toContain("No records were deleted");
    const purged = lifecycleSummary("purge", "Grace", "gnccc", { rows: 9065, files: 28, bytes: 14_889_728 });
    expect(purged).toContain("9,065");
    expect(purged).toContain("28 files");
    expect(purged).toContain("14.2 MB");
  });
});

describe("byte sizes", () => {
  it("reads a size the way a person would", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(14_889_728)).toBe("14.2 MB");
  });

  it("never prints a nonsense size for a damaged count", () => {
    expect(formatBytes(-5)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
    expect(formatBytes(1024 ** 3)).toBe("1.0 GB");
  });
});

describe("console grouping", () => {
  it("puts every table under a group the console can name", () => {
    for (const entry of tenantTables) {
      expect(Object.keys(tenantTierLabels)).toContain(entry.tier);
      expect(tenantTierLabels[entry.tier].length).toBeGreaterThan(0);
    }
  });

  it("names every church status, so no pill renders blank", () => {
    for (const status of churchStatuses) {
      expect(churchStatusLabels[status].length).toBeGreaterThan(0);
    }
    expect(churchStatuses).toContain("archived");
  });
});

describe("lifecycle endpoints", () => {
  it("refuses an anonymous caller on the manifest route", async () => {
    const response = await call("/api/platform/tenants/cch_gnccc_01/manifest");
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBe("Sign in to the developer console first.");
  });

  it("refuses an anonymous caller on every status change", async () => {
    for (const action of ["suspend", "archive", "reactivate"]) {
      const response = await call(`/api/platform/tenants/cch_gnccc_01/${action}`);
      expect(response.status).toBe(401);
      const body = (await response.json()) as { error?: string };
      expect(body.error).toBe("Sign in to the developer console first.");
    }
  });

  it("asks for the typed phrase before it looks at who is asking", async () => {
    const missing = await call("/api/platform/tenants/cch_gnccc_01/purge");
    expect(missing.status).toBe(400);
    const body = (await missing.json()) as { error?: string };
    expect(body.error).toBe("The church address is required.");
  });

  it("refuses a purge without a reason, even when the phrase is right", async () => {
    const request = new Request("https://ccos-api.example/api/platform/tenants/cch_gnccc_01/purge", {
      method: "POST",
      headers: { origin: "https://portal.example.church", "content-type": "application/json" },
      body: JSON.stringify({ confirmSlug: "gnccc", reason: "" }),
    });
    const response = await runWithRequest(request, () => apiApp.fetch(request));
    expect(response.status).toBe(400);
  });

  it("refuses a purge from an anonymous caller once the form is complete", async () => {
    const request = new Request("https://ccos-api.example/api/platform/tenants/cch_gnccc_01/purge", {
      method: "POST",
      headers: { origin: "https://portal.example.church", "content-type": "application/json" },
      body: JSON.stringify({ confirmSlug: "gnccc", reason: "Test tenant cleanup" }),
    });
    const response = await runWithRequest(request, () => apiApp.fetch(request));
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBe("Sign in to the developer console first.");
  });
});

// The inventory is checked against the project's own schema, because a table
// that a purge names but the database does not key by church would break the
// footprint read. This is the guard against that class of mistake.
describe("tenant bundle against the real schema", () => {
  const schema = readFileSync(resolve(process.cwd(), "src/lib/schema.ts"), "utf8");

  /** The column text of one table's definition, or null when it is absent. */
  function columnsOf(table: string): string | null {
    const start = schema.indexOf(`sqliteTable(\n  "${table}"`) >= 0 ? schema.indexOf(`sqliteTable(\n  "${table}"`) : schema.indexOf(`"${table}"`);
    if (start < 0) return null;
    const open = schema.indexOf("{", start);
    const close = schema.indexOf("sqliteTable(", open);
    return schema.slice(open, close > 0 ? close : schema.length);
  }

  it("names only tables the schema actually defines", () => {
    const missing = tenantTables.filter((entry) => columnsOf(entry.table) === null).map((entry) => entry.table);
    expect(missing).toEqual([]);
  });

  it("stores the column every count and delete depends on", () => {
    const wrong: string[] = [];
    for (const entry of tenantTables) {
      const block = columnsOf(entry.table) ?? "";
      if (entry.key === "profileId") {
        if (!block.includes('id: text("id")')) wrong.push(`${entry.table}: id`);
        continue;
      }
      if (!block.includes('text("church_id")')) wrong.push(`${entry.table}: church_id`);
      if (entry.key === "churchOrTarget" && !block.includes('text("to_church_id")')) {
        wrong.push(`${entry.table}: to_church_id`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("keeps an org-keyed or platform-wide table out of the bundle", () => {
    const names = tenantTables.map((entry) => entry.table);
    for (const shared of tenantSharedTables) expect(names).not.toContain(shared.table);
    expect(names).not.toContain("churches");
    expect(names).not.toContain("ministries");
    expect(names).not.toContain("users");
  });
});
