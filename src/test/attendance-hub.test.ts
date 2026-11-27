import { describe, expect, it } from "vitest";
import {
  attendanceQueue,
  attendanceStateLabels,
  attendanceStateOf,
  emptyBoardMessage,
  type EventRecord,
} from "@/features/events/events-directory";

const TODAY = "2026-11-26";

function event(overrides: Partial<EventRecord> & Pick<EventRecord, "id" | "eventDate">): EventRecord {
  return {
    churchId: "cch_test_01",
    title: "Sunday Service",
    location: "Sanctuary",
    status: "open",
    checkinCount: 0,
    ...overrides,
  };
}

describe("attendanceStateOf", () => {
  it("says a church with no roll has nothing to chase, whatever the date", () => {
    expect(attendanceStateOf(event({ id: "evt_1", eventDate: TODAY }), 0, 0, TODAY)).toBe("empty-roll");
    expect(attendanceStateOf(event({ id: "evt_2", eventDate: "2026-01-04" }), 3, 0, TODAY)).toBe("empty-roll");
  });

  it("never calls a future event 'nobody came'", () => {
    expect(attendanceStateOf(event({ id: "evt_1", eventDate: "2026-12-25" }), 0, 200, TODAY)).toBe("not-started");
  });

  it("reads today's event by how the desk is going", () => {
    const today = attendanceStateOf(event({ id: "evt_1", eventDate: TODAY }), 0, 200, TODAY);
    expect(today).toBe("nobody-yet");
    expect(attendanceStateOf(event({ id: "evt_2", eventDate: TODAY }), 4, 200, TODAY)).toBe("in-progress");
  });

  it("calls the room full only against a real capacity", () => {
    expect(
      attendanceStateOf(event({ id: "evt_1", eventDate: TODAY, capacity: 40 }), 40, 200, TODAY),
    ).toBe("full");
    expect(
      attendanceStateOf(event({ id: "evt_2", eventDate: TODAY, capacity: 40 }), 39, 200, TODAY),
    ).toBe("in-progress");
    // No capacity means there is no ceiling to be full against.
    expect(attendanceStateOf(event({ id: "evt_3", eventDate: TODAY }), 900, 200, TODAY)).toBe("in-progress");
  });

  it("tells a past event apart from one that never filled", () => {
    expect(attendanceStateOf(event({ id: "evt_1", eventDate: "2026-11-20" }), 12, 200, TODAY)).toBe("past");
    expect(attendanceStateOf(event({ id: "evt_2", eventDate: "2026-11-20" }), 0, 200, TODAY)).toBe("nobody-yet");
  });

  it("has a plain sentence for every state, so no row is label-less", () => {
    for (const label of Object.values(attendanceStateLabels)) {
      expect(label.length).toBeGreaterThan(0);
      expect(label.endsWith(".")).toBe(false);
    }
  });
});

describe("attendanceQueue", () => {
  it("puts today first, then the soonest upcoming, then the last finished", () => {
    const queue = attendanceQueue(
      [
        event({ id: "evt_later", eventDate: "2026-12-03", startsAt: "09:00" }),
        event({ id: "evt_past_old", eventDate: "2026-10-01" }),
        event({ id: "evt_today", eventDate: TODAY }),
        event({ id: "evt_soon", eventDate: "2026-11-29" }),
        event({ id: "evt_past_recent", eventDate: "2026-11-22" }),
      ],
      TODAY,
    );
    expect(queue.today.map((row) => row.id)).toEqual(["evt_today"]);
    expect(queue.upcoming.map((row) => row.id)).toEqual(["evt_soon", "evt_later"]);
    // The last service is the one anyone asks about, so it comes first.
    expect(queue.past.map((row) => row.id)).toEqual(["evt_past_recent", "evt_past_old"]);
  });

  it("orders the same day by start time, and puts an unscheduled time first", () => {
    const queue = attendanceQueue(
      [
        event({ id: "evt_evening", eventDate: TODAY, startsAt: "18:00" }),
        event({ id: "evt_all_day", eventDate: TODAY }),
        event({ id: "evt_morning", eventDate: TODAY, startsAt: "07:30" }),
      ],
      TODAY,
    );
    expect(queue.today.map((row) => row.id)).toEqual(["evt_all_day", "evt_morning", "evt_evening"]);
  });

  it("keeps every event exactly once, so nothing silently disappears", () => {
    const events = [
      event({ id: "evt_a", eventDate: "2026-11-01" }),
      event({ id: "evt_b", eventDate: TODAY }),
      event({ id: "evt_c", eventDate: "2026-12-01" }),
    ];
    const queue = attendanceQueue(events, TODAY);
    const total = queue.today.length + queue.upcoming.length + queue.past.length;
    expect(total).toBe(events.length);
  });
});

describe("emptyBoardMessage", () => {
  it("explains what the page is for when there has never been an event", () => {
    const message = emptyBoardMessage([]);
    expect(message.actionLabel).toBe("Schedule an event");
    expect(message.body.toLowerCase()).toContain("schedule an event first");
  });

  it("does not reuse the first-visit sentence for a church whose events all retired", () => {
    const message = emptyBoardMessage([event({ id: "evt_1", eventDate: "2026-01-01" })]);
    expect(message.heading).not.toBe(emptyBoardMessage([]).heading);
    expect(message.body.toLowerCase()).toContain("retired");
  });
});
