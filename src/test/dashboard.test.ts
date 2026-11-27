import { describe, expect, it } from "vitest";
import {
  careRows,
  givingMonths,
  growthOf,
  ministrySpread,
  monthWindow,
  presentInWeek,
  upcomingEvents,
  weeklyAttendance,
  type DashboardMember,
  type DashboardMoney,
} from "@/features/dashboard/dashboard-directory";

/**
 * The dashboard's numbers.
 *
 * Read like the reporting skill says: a percentage needs a base, a small base is
 * a count, a transfer is not giving, and an archived record is not a member. Each
 * rule is proved here so the screen only ever prints what these tests allow.
 */

const TODAY = "2026-06-15";

function daysAgo(days: number): string {
  const date = new Date(`${TODAY}T00:00:00`);
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

function member(overrides: Partial<DashboardMember> & { id: string }): DashboardMember {
  return {
    permanentMemberNo: "CCOS-2026-00001",
    firstName: "Joy",
    lastName: "Papilla",
    status: "active",
    ministry: "Worship",
    ...overrides,
  };
}

describe("week by week attendance", () => {
  it("counts people, not check-ins, so a double scan is still one person", () => {
    const series = weeklyAttendance(
      [
        { memberNo: "CCOS-2026-00001", memberName: "Joy", checkedInAt: `${TODAY}T09:00:00Z` },
        { memberNo: "CCOS-2026-00001", memberName: "Joy", checkedInAt: `${TODAY}T10:00:00Z` },
        { memberNo: "CCOS-2026-00002", memberName: "Ron", checkedInAt: `${TODAY}T09:30:00Z` },
      ],
      TODAY,
      4,
    );
    expect(series[series.length - 1]?.count).toBe(2);
    expect(series).toHaveLength(4);
  });

  it("reads oldest first, ending with the week we are in", () => {
    const series = weeklyAttendance([], TODAY, 8);
    expect(series[series.length - 1]?.weekStart).toBe("2026-06-15");
    expect(series[0]?.weekStart).toBe("2026-04-27");
  });

  it("counts a Sunday check-in in the week that started the Monday before", () => {
    const people = presentInWeek(
      [{ memberNo: "CCOS-2026-00003", memberName: "Ada", checkedInAt: "2026-06-14T09:00:00Z" }],
      "2026-06-08",
    );
    expect(people).toBe(1);
    expect(presentInWeek([], "2026-06-08")).toBe(0);
  });
});

describe("change on the week before", () => {
  it("refuses a percentage when nothing happened the week before", () => {
    const growth = growthOf(4, 0, "people");
    expect(growth.percent).toBeNull();
    expect(growth.sentence).toContain("none the week before");
  });

  it("prints counts below ten instead of a noisy percentage", () => {
    const growth = growthOf(6, 5, "people");
    expect(growth.percent).toBeNull();
    expect(growth.sentence).toContain("up from 5");
  });

  it("uses a percentage on a base big enough to mean something", () => {
    const growth = growthOf(60, 50, "people");
    expect(growth.percent).toBe(20);
    expect(growth.sentence).toContain("up 20%");
  });

  it("says so when nothing moved at all", () => {
    expect(growthOf(0, 0).sentence).toContain("No people in either week");
    expect(growthOf(20, 20, "people").sentence).toContain("about the same");
  });
});

describe("who needs a visit", () => {
  it("keeps the longest absence first and leaves archived people out", () => {
    const rows = careRows(
      [
        member({ id: "m1", permanentMemberNo: "A1" }),
        member({ id: "m2", permanentMemberNo: "A2" }),
        member({ id: "m3", permanentMemberNo: "A3", status: "archived" }),
        member({ id: "m4", permanentMemberNo: "A4" }),
      ],
      { A1: `${daysAgo(120)}T09:00:00Z`, A2: `${daysAgo(200)}T09:00:00Z`, A4: `${daysAgo(3)}T09:00:00Z` },
      TODAY,
      10,
    );
    expect(rows.map((row) => row.id)).toEqual(["m2", "m1"]);
    expect(rows[0]?.because).toContain("months ago");
  });

  it("includes somebody never seen, and says exactly that", () => {
    const rows = careRows([member({ id: "m1", permanentMemberNo: "A1" })], {}, TODAY, 10);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.because).toBe("No check-in ever recorded");
    expect(rows[0]?.daysSinceLast).toBeNull();
  });

  it("names a new convert who has not been to a service yet", () => {
    const rows = careRows([member({ id: "m1", status: "new_convert" })], {}, TODAY, 10);
    expect(rows[0]?.because).toContain("New convert");
  });

  it("caps the list so the dashboard stays a dashboard", () => {
    const members = Array.from({ length: 9 }, (_, index) =>
      member({ id: `m${index}`, permanentMemberNo: `A${index}` }),
    );
    expect(careRows(members, {}, TODAY, 6)).toHaveLength(6);
  });

  it("leaves out somebody who was in church last month", () => {
    const rows = careRows(
      [member({ id: "m1", permanentMemberNo: "A1" })],
      { A1: `${daysAgo(30)}T09:00:00Z` },
      TODAY,
      10,
    );
    expect(rows).toHaveLength(0);
  });
});

describe("giving, with the ledger's own filter", () => {
  const rows: DashboardMoney[] = [
    { kind: "inflow", amountMinor: 100_00, occurredAt: `${TODAY}T10:00:00Z`, status: "posted", sourceType: "offering" },
    { kind: "inflow", amountMinor: 50_00, occurredAt: `${TODAY}T11:00:00Z`, status: "posted", sourceType: "donation" },
    // None of these are giving: a transfer, an adjustment and a voided row.
    { kind: "inflow", amountMinor: 900_00, occurredAt: `${TODAY}T12:00:00Z`, status: "posted", sourceType: "transfer" },
    { kind: "inflow", amountMinor: 800_00, occurredAt: `${TODAY}T12:00:00Z`, status: "posted", sourceType: "adjustment" },
    { kind: "inflow", amountMinor: 700_00, occurredAt: `${TODAY}T12:00:00Z`, status: "void", sourceType: "offering" },
    { kind: "outflow", amountMinor: 30_00, occurredAt: `${TODAY}T12:00:00Z`, status: "posted", sourceType: "expense" },
    { kind: "inflow", amountMinor: 40_00, occurredAt: "2026-05-10T09:00:00Z", status: "posted", sourceType: "offering" },
  ];

  it("counts offerings and donations, and nothing else", () => {
    const months = givingMonths(rows, 2, TODAY);
    expect(months[months.length - 1]?.incomeMinor).toBe(150_00);
    expect(months[months.length - 2]?.incomeMinor).toBe(40_00);
  });

  it("returns the months oldest first, one entry per month", () => {
    const months = givingMonths(rows, 6, TODAY);
    expect(months.map((point) => point.month)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"]);
  });

  it("crosses a year boundary without losing a month", () => {
    expect(monthWindow(1, "2027-01-15")).toMatchObject({ start: "2026-12-01", end: "2026-12-31" });
  });
});

describe("what is next", () => {
  it("keeps today, drops yesterday, and says Tomorrow in words", () => {
    const events = upcomingEvents(
      [
        { id: "e1", title: "Yesterday", eventDate: daysAgo(1) },
        { id: "e2", title: "Today", eventDate: TODAY },
        { id: "e3", title: "Tomorrow", eventDate: "2026-06-16" },
      ],
      TODAY,
      4,
    );
    expect(events.map((event) => event.id)).toEqual(["e2", "e3"]);
    expect(events[0]?.when).toBe("Today");
    expect(events[1]?.when).toBe("Tomorrow");
  });

  it("caps the list", () => {
    const events = Array.from({ length: 7 }, (_, index) => ({
      id: `e${index}`,
      title: `Service ${index}`,
      eventDate: `2026-06-${String(20 + index).padStart(2, "0")}`,
    }));
    expect(upcomingEvents(events, TODAY, 4)).toHaveLength(4);
  });
});

describe("where people serve", () => {
  it("counts each ministry, biggest first, skipping the archived and the unassigned", () => {
    const spread = ministrySpread([
      member({ id: "a", ministry: "Worship" }),
      member({ id: "b", ministry: "Worship" }),
      member({ id: "c", ministry: "Youth" }),
      member({ id: "d", ministry: "  " }),
      member({ id: "e", ministry: "Youth", status: "archived" }),
    ]);
    expect(spread).toEqual([
      { name: "Worship", count: 2 },
      { name: "Youth", count: 1 },
    ]);
  });
});
