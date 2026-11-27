import { describe, expect, it } from "vitest";
import {
  fillPercent,
  headcountByMinistry,
  missingFromRoll,
  type RosterEntry,
} from "@/features/events/events-directory";

// The register rules behind the attendance desk: how full the room is, who is
// still missing, and where the crowd comes from. They are pure, so the numbers
// a pastor reads are proved here rather than guessed at on screen.

const roll: RosterEntry[] = [
  { memberNo: "CCOS-2026-00001", name: "Juan Dela Cruz", ministry: "Worship" },
  { memberNo: "CCOS-2026-00002", name: "Maria Reyes", ministry: "Worship" },
  { memberNo: "CCOS-2026-00003", name: "Pedro Santos", ministry: "Youth" },
  { memberNo: "CCOS-2026-00004", name: "Ana Bautista" },
];

describe("fillPercent", () => {
  it("is blank when the event set no capacity", () => {
    expect(fillPercent(12, undefined)).toBeNull();
    expect(fillPercent(12, 0)).toBeNull();
  });

  it("is the share of the room in whole percent", () => {
    expect(fillPercent(10, 40)).toBe(25);
    expect(fillPercent(18, 40)).toBe(45);
  });

  it("never draws past its own track", () => {
    // 14 people in a room of 10 is still a full bar, not 140%.
    expect(fillPercent(14, 10)).toBe(100);
  });

  it("is zero before anybody arrives", () => {
    expect(fillPercent(0, 30)).toBe(0);
  });
});

describe("missingFromRoll", () => {
  it("names everyone with no check-in row", () => {
    const result = missingFromRoll(roll, [{ memberNo: "CCOS-2026-00002" }]);
    expect(result.total).toBe(3);
    expect(result.missing.map((person) => person.name)).toEqual([
      "Juan Dela Cruz",
      "Pedro Santos",
      "Ana Bautista",
    ]);
  });

  it("is empty once the whole roll is present", () => {
    const all = roll.map((person) => ({ memberNo: person.memberNo }));
    expect(missingFromRoll(roll, all)).toEqual({ missing: [], total: 0 });
  });

  it("matches a number whatever case it is written in", () => {
    const result = missingFromRoll(roll, [{ memberNo: "ccos-2026-00003" }]);
    expect(result.total).toBe(3);
    expect(result.missing.some((person) => person.memberNo === "CCOS-2026-00003")).toBe(false);
  });

  it("does not count one person twice", () => {
    const doubled: RosterEntry[] = [...roll, { memberNo: " ccos-2026-00001 ", name: "Juan again" }];
    expect(missingFromRoll(doubled, []).total).toBe(roll.length);
  });

  it("carries the true total past the list cap", () => {
    const big: RosterEntry[] = Array.from({ length: 60 }, (_, index) => ({
      memberNo: `CCOS-2026-${String(index + 1).padStart(5, "0")}`,
      name: `Member ${index + 1}`,
    }));
    const result = missingFromRoll(big, [], 40);
    expect(result.missing).toHaveLength(40);
    expect(result.total).toBe(60);
  });
});

describe("headcountByMinistry", () => {
  it("tallies each ministry and puts the busiest first", () => {
    const split = headcountByMinistry([
      { ministry: "Worship" },
      { ministry: "Youth" },
      { ministry: "Worship" },
    ]);
    expect(split).toEqual([
      { ministry: "Worship", present: 2 },
      { ministry: "Youth", present: 1 },
    ]);
  });

  it("puts anyone without a ministry under its own heading", () => {
    expect(headcountByMinistry([{}, { ministry: "  " }])).toEqual([
      { ministry: "No ministry", present: 2 },
    ]);
  });

  it("has nothing to say before anybody arrives", () => {
    expect(headcountByMinistry([])).toEqual([]);
  });
});
