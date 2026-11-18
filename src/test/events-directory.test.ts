import { describe, expect, it } from "vitest";
import {
  attendanceDeniedMessage,
  canCreateEvent,
  canMarkAttendance,
  checkinOpen,
  eventStatusOf,
  filterEvents,
  parseMemberScan,
  scheduleDeniedMessage,
  type EventRecord,
} from "@/features/events/events-directory";

const event = (over: Partial<EventRecord> = {}): EventRecord => ({
  id: "evt_test_01",
  churchId: "cch_test_01",
  title: "Sunday Worship",
  location: "Main Sanctuary",
  eventDate: "2026-11-22",
  status: "open",
  checkinCount: 0,
  ...over,
});

describe("late-event rule", () => {
  it("allows check-in on the event's own day", () => {
    expect(checkinOpen(event({ eventDate: "2026-11-22" }), "2026-11-22")).toBe(true);
  });

  it("refuses check-in once the event date has passed", () => {
    expect(checkinOpen(event({ eventDate: "2026-11-22" }), "2026-11-23")).toBe(false);
  });

  it("refuses check-in on an event closed by an admin", () => {
    expect(checkinOpen(event({ status: "completed" }), "2026-11-22")).toBe(false);
  });

  it("reports a past event as completed", () => {
    expect(eventStatusOf(event({ eventDate: "2026-11-20" }), "2026-11-22")).toBe("completed");
    expect(eventStatusOf(event({ eventDate: "2026-11-22" }), "2026-11-22")).toBe("today");
    expect(eventStatusOf(event({ eventDate: "2026-12-01" }), "2026-11-22")).toBe("upcoming");
  });
});

describe("event scheduling permission", () => {
  it("lets a Church Admin and Senior Pastor schedule", () => {
    expect(canCreateEvent("church-admin")).toBe(true);
    expect(canCreateEvent("senior-pastor")).toBe(true);
  });

  it("refuses a ministry leader and an usher", () => {
    expect(canCreateEvent("ministry-leader")).toBe(false);
    expect(canCreateEvent("usher")).toBe(false);
    expect(scheduleDeniedMessage).toMatch(/Church Admin/);
  });
});

describe("attendance permission", () => {
  it("lets an usher mark members present", () => {
    expect(canMarkAttendance("usher")).toBe(true);
  });

  it("refuses a role without Attendance write access", () => {
    expect(canMarkAttendance("finance-officer")).toBe(false);
    expect(attendanceDeniedMessage).toMatch(/Attendance permission/);
  });
});

describe("QR payload parsing", () => {
  it("reads a bare member number", () => {
    expect(parseMemberScan("CCOS-2026-00001")).toBe("CCOS-2026-00001");
  });

  it("reads a member number inside a deep link or JSON payload", () => {
    expect(parseMemberScan("ccos://member/CCOS-2026-00007")).toBe("CCOS-2026-00007");
    expect(parseMemberScan('{"memberNo":"CCOS-2026-00042"}')).toBe("CCOS-2026-00042");
  });

  it("returns nothing for a code that is not a member code", () => {
    expect(parseMemberScan("https://example.com")).toBeUndefined();
  });
});

describe("filterEvents", () => {
  const today = "2026-11-22";
  const list = [
    event({ id: "a", title: "Sunday Worship", eventDate: "2026-11-22" }),
    event({ id: "b", title: "Youth Fellowship", eventDate: "2026-12-05", location: "Fellowship Hall" }),
    event({ id: "c", title: "Leadership Training", eventDate: "2026-11-01" }),
  ];

  it("filters by status", () => {
    expect(filterEvents(list, "", "today", today).map((e) => e.id)).toEqual(["a"]);
    expect(filterEvents(list, "", "upcoming", today).map((e) => e.id)).toEqual(["b"]);
    expect(filterEvents(list, "", "completed", today).map((e) => e.id)).toEqual(["c"]);
  });

  it("searches title and location", () => {
    expect(filterEvents(list, "fellowship", "all", today).map((e) => e.id)).toEqual(["b"]);
    expect(filterEvents(list, "worship", "all", today).map((e) => e.id)).toEqual(["a"]);
  });
});
