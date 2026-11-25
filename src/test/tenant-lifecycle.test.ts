import { describe, expect, it } from "vitest";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import {
  formatBytes,
  lifecycleRefusal,
  lifecycleSummary,
  purgeConfirmationPhrase,
  purgeConfirmed,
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

  it("keeps every tenant folder under the church's own id or address", () => {
    const prefixes = tenantStoragePrefixes("cch_gnccc_01", "gnccc");
    expect(prefixes).toContain("COSS profile picture/gnccc/");
    expect(prefixes).toContain("branding/cch_gnccc_01/");
    for (const prefix of prefixes) expect(prefix.endsWith("/")).toBe(true);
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
