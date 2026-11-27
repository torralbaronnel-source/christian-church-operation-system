import { describe, expect, it } from "vitest";
import {
  plainAge,
  summarizeAttendance,
  weekStartOf,
  type AttendanceVisit,
} from "@/features/membership/attendance-history-directory";
import { inactivityWindowStart, matchesInactiveAttendance } from "@/features/membership/membership-directory";

/**
 * How active one person is, judged from their own check-ins.
 *
 * The value of this file is the cross-check: the standing a profile shows must
 * agree with the "Inactive Members" tab, which uses its own rule. Two screens
 * disagreeing about whether somebody still comes to church is the kind of thing
 * a pastor notices immediately.
 */

const TODAY = "2026-06-15"; // a Monday, so weeks line up readably

/** A plain local date `daysAgo` before today - the way the desk writes dates. */
function isoDay(daysAgo: number): string {
  const date = new Date(`${TODAY}T00:00:00`);
  date.setDate(date.getDate() - daysAgo);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** A visit `daysAgo` before today, at 09:00, the way the desk writes it. */
function visit(daysAgo: number, title = "Sunday Service"): AttendanceVisit {
  return { at: `${isoDay(daysAgo)}T09:00:00.000Z`, eventTitle: title };
}

describe("how active a member is", () => {
  it("says so plainly when nobody has ever checked them in", () => {
    const summary = summarizeAttendance([], TODAY);
    expect(summary.standing).toBe("never");
    expect(summary.total).toBe(0);
    expect(summary.lastPresentAt).toBeNull();
    expect(summary.headline).toContain("No attendance");
  });

  it("calls a weekly attender regular", () => {
    const visits = Array.from({ length: 10 }, (_, index) => visit(index * 7));
    const summary = summarizeAttendance(visits, TODAY);
    expect(summary.standing).toBe("regular");
    expect(summary.weeksPresent).toBeGreaterThanOrEqual(8);
    expect(summary.total).toBe(10);
  });

  it("calls somebody away a month fading, and says when they were last in", () => {
    const summary = summarizeAttendance([visit(35), visit(70)], TODAY);
    expect(summary.standing).toBe("fading");
    expect(summary.daysSinceLast).toBe(35);
    expect(summary.headline).toContain("5 weeks ago");
  });

  it("calls a long absence not attending, in the tab's own three-month window", () => {
    const summary = summarizeAttendance([visit(120)], TODAY);
    expect(summary.standing).toBe("lapsed");
    expect(summary.headline).toContain("over three months");
  });

  it("never contradicts the Inactive Members tab", () => {
    const cases = [
      [] as AttendanceVisit[],
      [visit(3)],
      [visit(35)],
      [visit(80)],
      [visit(120)],
      [visit(3), visit(10), visit(17)],
      [visit(200), visit(3)],
    ];
    const lastSeen: Record<string, string> = {};
    for (const [index, visits] of cases.entries()) {
      const summary = summarizeAttendance(visits, TODAY);
      if (summary.lastPresentAt) lastSeen[`M${index}`] = summary.lastPresentAt;
      const inactive = matchesInactiveAttendance({ permanentMemberNo: `M${index}` }, lastSeen, TODAY);
      // The tab counts a person it has never seen as inactive, so "never" and
      // "not attending" are the two standings that must agree with it.
      const away = summary.standing === "lapsed" || summary.standing === "never";
      expect([away, inactive]).toEqual([inactive, inactive]);
    }
  });

  it("does not call a three-week-old convert lapsed for the nine weeks before they joined", () => {
    const joined = (() => {
      const date = new Date(`${TODAY}T00:00:00`);
      date.setDate(date.getDate() - 20);
      return date.toISOString().slice(0, 10);
    })();
    const summary = summarizeAttendance([visit(7), visit(14)], TODAY, 12, joined);
    // Only the weeks since they joined are judged.
    expect(summary.weeksObserved).toBeLessThanOrEqual(4);
    expect(summary.standing).toBe("regular");
    expect(summary.strip.every((week) => week.weekStart >= weekStartOf(joined))).toBe(true);
  });

  it("calls an occasional attender occasional, not regular", () => {
    const summary = summarizeAttendance([visit(2), visit(30), visit(62)], TODAY);
    expect(summary.standing).toBe("occasional");
    expect(summary.weeksPresent).toBe(3);
    expect(summary.weeksObserved).toBe(12);
  });

  it("counts this year separately from all time", () => {
    const lastYear = { at: "2025-12-21T09:00:00.000Z", eventTitle: "Christmas Service" };
    const summary = summarizeAttendance([visit(2), lastYear], TODAY);
    expect(summary.total).toBe(2);
    expect(summary.thisYear).toBe(1);
  });

  it("starts weeks on Monday, so a Sunday service belongs to the week before it", () => {
    // 2026-06-14 is a Sunday; its week starts Monday 2026-06-08.
    expect(weekStartOf("2026-06-14")).toBe("2026-06-08");
    expect(weekStartOf("2026-06-15")).toBe("2026-06-15");
  });

  it("grows the strip oldest first and marks only the weeks actually attended", () => {
    const attended = visit(1);
    const summary = summarizeAttendance([attended], TODAY);
    expect(summary.strip).toHaveLength(12);
    const present = summary.strip.filter((week) => week.present);
    expect(present).toHaveLength(1);
    // Sunday's service belongs to the week that began the Monday before it.
    expect(present[0]?.weekStart).toBe(weekStartOf(attended.at));
  });

  it("puts an absence in plain words", () => {
    expect(plainAge(0)).toBe("today");
    expect(plainAge(1)).toBe("yesterday");
    expect(plainAge(9)).toBe("9 days ago");
    expect(plainAge(21)).toBe("3 weeks ago");
    expect(plainAge(120)).toBe("4 months ago");
  });

  it("agrees with the tab on where the three months end", () => {
    expect(inactivityWindowStart(TODAY)).toBe("2026-03-15");
    // Exactly three months is the last day still inside the window, so neither
    // rule calls it an absence yet - the two must not disagree by one day.
    expect(summarizeAttendance([visit(90)], TODAY).standing).not.toBe("lapsed");
    expect(summarizeAttendance([visit(120)], TODAY).standing).toBe("lapsed");
  });
});
