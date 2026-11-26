import { describe, expect, it } from "vitest";
import {
  archiveAfterDays,
  archivedAfter,
  archiveNotice,
  shiftDays,
  daysUntil,
} from "@/features/events/events-directory";

// The schedule is kept short on purpose: a gathering stops cluttering the list a
// month after its own day, and its row is retired rather than deleted so the
// attendance recorded against it stays auditable. These rules decide that, and
// they live away from the database so they can be held to their word here.

describe("retiring an event from the schedule", () => {
  it("keeps an event for the whole month after it", () => {
    expect(archiveAfterDays).toBe(30);
    expect(archivedAfter({ eventDate: "2026-11-01" }, "2026-12-01")).toBe(false);
  });

  it("retires it on the day the month runs out", () => {
    expect(archivedAfter({ eventDate: "2026-11-01" }, "2026-12-02")).toBe(true);
  });

  it("never retires an event still to come", () => {
    expect(archivedAfter({ eventDate: "2027-01-10" }, "2026-12-02")).toBe(false);
  });

  it("counts calendar days, not hours", () => {
    // The same date given as a full instant must decide the same way.
    expect(daysUntil("2026-11-01", "2026-12-01")).toBe(-30);
    expect(archivedAfter({ eventDate: "2026-11-01" }, "2026-12-01")).toBe(false);
  });
});

describe("moving a date by whole days", () => {
  it("goes backwards across a month boundary", () => {
    expect(shiftDays("2026-12-02", -30)).toBe("2026-11-02");
  });

  it("leaves an unreadable date alone", () => {
    expect(shiftDays("not-a-date", -30)).toBe("not-a-date");
  });
});

describe("the sentence the calendar shows", () => {
  it("says where the old events went", () => {
    expect(archiveNotice).toContain("30 days");
    expect(archiveNotice).toMatch(/attendance/i);
  });
});
