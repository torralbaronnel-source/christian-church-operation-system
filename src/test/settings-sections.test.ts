import { describe, expect, it } from "vitest";
import {
  sectionDefaults,
  sectionSearchKeys,
  settingsSectionIds,
  settingsSections,
} from "@/lib/section-nav";

// Settings is divided into parts picked from the side bar, and the address says
// which part is open. These tests hold the list and the address key together,
// so a part can never exist in one place and not the other.

describe("settings sections", () => {
  it("holds exactly the five parts of the settings page", () => {
    expect(settingsSectionIds).toEqual(["profile", "security", "preferences", "notifications", "church"]);
  });

  it("gives every part a label and its own icon", () => {
    for (const entry of settingsSections) {
      expect(entry.label.trim().length).toBeGreaterThan(0);
      expect(entry.icon).toBeTruthy();
    }
    // Two parts sharing one icon would make the side bar hard to read.
    const icons = new Set(settingsSections.map((entry) => entry.icon.displayName ?? entry.icon.name));
    expect(icons.size).toBe(settingsSections.length);
  });

  it("keeps the church part for administrators only", () => {
    const church = settingsSections.find((entry) => entry.id === "church");
    expect(church?.adminOnly).toBe(true);
    // Every personal part stays open to whoever is signed in.
    const personal = settingsSections.filter((entry) => entry.id !== "church");
    expect(personal.every((entry) => !entry.adminOnly)).toBe(true);
  });

  it("reads its part from the address bar key, with a real default", () => {
    expect(sectionSearchKeys.settings).toBe("section");
    expect(sectionDefaults.settings).toBe("profile");
    // A default that is not one of the parts would open a blank card.
    expect(settingsSectionIds).toContain(sectionDefaults.settings);
  });
});
