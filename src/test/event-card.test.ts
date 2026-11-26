import { describe, expect, it } from "vitest";
import { capacityFill, dateChip } from "@/features/events/events-directory";

// The poster card prints a calendar tab over its photo and a thin meter under
// the title. Both are decided here, away from React, so a date is never sliced
// out of a locale string inside the card and the meter can be held to its word.

describe("the date tab on a card", () => {
  it("splits a day into month, day and weekday", () => {
    expect(dateChip("2026-11-29")).toEqual({ month: "NOV", day: "29", weekday: "SUN" });
  });

  it("prints the day without a leading zero", () => {
    expect(dateChip("2026-12-01").day).toBe("1");
  });

  it("gives nothing printable for an invalid date", () => {
    expect(dateChip("not-a-date")).toEqual({ month: "", day: "", weekday: "" });
  });
});

describe("the fill meter under a card", () => {
  it("says nothing when the church set no target", () => {
    // A bar with no ceiling would claim more than the church promised.
    expect(capacityFill(0, undefined)).toBeUndefined();
    expect(capacityFill(12, 0)).toBeUndefined();
  });

  it("counts towards the target", () => {
    expect(capacityFill(17, 40)).toEqual({ percent: 43, full: false, label: "17 of 40" });
  });

  it("says it is full on the day it is full", () => {
    expect(capacityFill(40, 40)).toEqual({ percent: 100, full: true, label: "40 of 40" });
  });

  it("never draws past its own track when more people come", () => {
    expect(capacityFill(52, 40)).toEqual({ percent: 100, full: true, label: "52 of 40" });
  });

  it("reads as empty before anyone arrives", () => {
    expect(capacityFill(0, 40)).toEqual({ percent: 0, full: false, label: "0 of 40" });
  });
});
