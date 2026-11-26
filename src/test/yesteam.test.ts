import { describe, expect, it } from "vitest";
import {
  dateBadge,
  eventDetail,
  eventsPortalUrl,
  isUpcoming,
  splitEvents,
  todayIso,
} from "@/features/yesteam/yesteam-directory";

// What the YES TEAM page promises about its calendar.
//
// These pin the promises a visitor can see: an event on today's date is still
// "upcoming" (the attendance desk can still mark people present that day), a
// date nobody can read is never sold as a future promise, and the badge and the
// detail line read like English rather than like database values.

describe("what counts as upcoming", () => {
  it("keeps an event on today's own date", () => {
    expect(isUpcoming({ eventDate: "2026-11-15" }, "2026-11-15")).toBe(true);
  });

  it("calls tomorrow upcoming and yesterday past", () => {
    expect(isUpcoming({ eventDate: "2026-11-16" }, "2026-11-15")).toBe(true);
    expect(isUpcoming({ eventDate: "2026-11-14" }, "2026-11-15")).toBe(false);
  });

  it("never promises a date it cannot read", () => {
    expect(isUpcoming({ eventDate: "" }, "2026-11-15")).toBe(false);
    expect(isUpcoming({ eventDate: "November 15" }, "2026-11-15")).toBe(false);
  });
});

describe("the two lists the page draws", () => {
  const today = "2026-11-15";

  it("splits the calendar and orders each side for reading", () => {
    const { upcoming, past } = splitEvents(
      [
        { eventDate: "2026-11-22", title: "Later" },
        { eventDate: "2026-11-15", title: "Today" },
        { eventDate: "2026-10-01", title: "Older" },
        { eventDate: "2026-11-01", title: "Recent" },
      ],
      today,
    );
    expect(upcoming.map((event) => event.title)).toEqual(["Today", "Later"]);
    expect(past.map((event) => event.title)).toEqual(["Recent", "Older"]);
  });

  it("puts an unreadable date on the past side, not the future", () => {
    const { upcoming, past } = splitEvents([{ eventDate: "??", title: "Unclear" }], today);
    expect(upcoming).toEqual([]);
    expect(past.map((event) => event.title)).toEqual(["Unclear"]);
  });
});

describe("how a date and a time read on the page", () => {
  it("makes the short badge", () => {
    expect(dateBadge("2026-11-15")).toBe("NOV 15");
    expect(dateBadge("2026-12-06")).toBe("DEC 06");
    expect(dateBadge("not-a-date")).toBe("");
  });

  it("turns a stored clock time into a readable one", () => {
    expect(eventDetail({ startsAt: "18:00", endsAt: "20:00", location: "Main hall" })).toBe(
      "6:00 PM – 8:00 PM · Main hall",
    );
  });

  it("does not repeat a time it cannot read", () => {
    expect(eventDetail({ startsAt: "", endsAt: "", location: "Main hall" })).toBe("Main hall");
    expect(eventDetail({ startsAt: "25:99", endsAt: "", location: "" })).toBe("");
  });
});

describe("where 'See all events' goes", () => {
  it("goes to the church's own address", () => {
    expect(eventsPortalUrl("yesteam")).toBe("https://yesteam.coss.life/events");
    expect(eventsPortalUrl(" Yes Team ")).toBe("https://yes-team.coss.life/events");
  });

  it("falls back to this page when no address is known", () => {
    expect(eventsPortalUrl("")).toBe("/events");
  });
});

describe("today in the church's own calendar", () => {
  it("pads one-digit months and days", () => {
    expect(todayIso(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
