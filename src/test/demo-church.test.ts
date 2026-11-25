import { beforeEach, describe, expect, it } from "vitest";
import {
  demoChurch,
  demoChurchId,
  demoEnabledModules,
  enterDemoMode,
  exitDemoMode,
  isDemoChurch,
  isDemoMode,
  readDemoMembers,
} from "@/lib/demo-church";
import { moduleCatalog } from "@/lib/roles-directory";
import { visibleMemberViewLinks } from "@/features/membership/membership-directory";
import { demoDashboardStats } from "@/features/membership/demo-membership";

describe("the demo church", () => {
  beforeEach(() => window.localStorage.clear());

  it("is one named tenant and never a real church", () => {
    expect(demoChurchId).toBe("demo-church");
    expect(isDemoChurch(demoChurchId)).toBe(true);
    expect(isDemoChurch("cch_yesteam_03")).toBe(false);
    expect(isDemoChurch(undefined)).toBe(false);
    expect(demoChurch.name).toMatch(/demo/i);
  });

  it("remembers demo mode on this device only, and forgets it again", () => {
    expect(isDemoMode()).toBe(false);
    enterDemoMode();
    expect(isDemoMode()).toBe(true);
    exitDemoMode();
    expect(isDemoMode()).toBe(false);
  });
});

describe("the modules the demo offers", () => {
  beforeEach(() => window.localStorage.clear());

  it("names only modules this build really has", () => {
    const known = moduleCatalog.map((module) => module.id);
    for (const id of demoEnabledModules) expect(known).toContain(id);
  });

  it("leaves out every module that reads the database, which a demo has none of", () => {
    // Each of these opened on "could not load" for a visitor with no account.
    for (const id of ["finance", "events", "users-roles", "branding", "settings", "ministries", "pastoral-care"]) {
      expect(demoEnabledModules).not.toContain(id);
    }
  });

  it("keeps the modules that work from the sample roll on this device", () => {
    for (const id of ["dashboard", "membership", "attendance", "certificates", "landing-page"]) {
      expect(demoEnabledModules).toContain(id);
    }
  });

  it("hides the member lists whose module the demo cannot run", () => {
    const shown = visibleMemberViewLinks(demoEnabledModules).map((entry) => entry.id);
    expect(shown).toContain("all");
    expect(shown).toContain("inactive_attendance");
    // "Under Pastoral Care" belongs to the Pastoral Care module, which is off.
    expect(shown).not.toContain("under_care");
  });
});

describe("the demo dashboard", () => {
  beforeEach(() => window.localStorage.clear());

  it("counts the sample roll instead of showing four zeros", () => {
    const roll = readDemoMembers();
    const stats = demoDashboardStats();
    expect(stats.members).toBeGreaterThan(0);
    expect(stats.members).toBe(roll.length);
    expect(stats.active).toBe(roll.filter((member) => member.status === "active").length);
    expect(stats.serving).toBe(roll.filter((member) => Boolean(member.ministry)).length);
  });

  it("counts the week's check-ins from the sample attendance", () => {
    const stats = demoDashboardStats();
    // The seed leaves most of the roll older than a week, so this is neither 0
    // nor everybody: it is counted, not faked.
    expect(stats.checkedInThisWeek).toBeGreaterThan(0);
    expect(stats.checkedInThisWeek).toBeLessThan(stats.members);
  });

  it("lists the newest members on the roll, newest first", () => {
    const roll = readDemoMembers();
    const stats = demoDashboardStats();
    expect(stats.newest).toHaveLength(Math.min(3, roll.length));
    const newest = roll[roll.length - 1];
    expect(stats.newest[0]?.id).toBe(newest?.id);
  });
});
