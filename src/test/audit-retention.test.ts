import { describe, expect, it } from "vitest";
import { AUDIT_RETENTION_DAYS, auditCutoff, auditExpired } from "@/features/audit-log/audit-directory";

// The change trail is kept for 15 days and then deleted. These pin the window
// itself, because a retention rule that is off by a day quietly deletes
// tomorrow's review material.

describe("audit retention window", () => {
  it("keeps fifteen days", () => {
    expect(AUDIT_RETENTION_DAYS).toBe(15);
  });

  it("puts the cutoff fifteen days before the given day", () => {
    const now = new Date("2026-12-01T09:00:00.000Z");
    expect(auditCutoff(now)).toBe("2026-11-16");
  });

  it("keeps a row written today", () => {
    const now = new Date("2026-12-01T09:00:00.000Z");
    expect(auditExpired("2026-12-01T08:00:00.000Z", now)).toBe(false);
  });

  it("keeps a row exactly on the boundary day", () => {
    const now = new Date("2026-12-01T09:00:00.000Z");
    expect(auditExpired("2026-11-16T08:00:00.000Z", now)).toBe(false);
  });

  it("deletes a row one day past the boundary", () => {
    const now = new Date("2026-12-01T09:00:00.000Z");
    expect(auditExpired("2026-11-15T08:00:00.000Z", now)).toBe(true);
  });

  it("never treats an empty timestamp as expired", () => {
    expect(auditExpired("", new Date("2026-12-01T09:00:00.000Z"))).toBe(false);
  });

  it("follows a different window when one is passed", () => {
    const now = new Date("2026-12-01T09:00:00.000Z");
    expect(auditCutoff(now, 30)).toBe("2026-11-01");
    expect(auditExpired("2026-11-10T08:00:00.000Z", now, 30)).toBe(false);
  });
});
