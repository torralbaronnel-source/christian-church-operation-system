import { describe, expect, it } from "vitest";
import { checkinToggle } from "@/features/events/events-directory";

// The card's check-in switch. Before this existed, "Close" only ever closed the
// desk, so an usher who pressed it by accident had no way to hand the card back.
// These tests pin the two directions, and the one case that must stay closed.

const today = "2026-11-29";

describe("checkinToggle", () => {
  it("shows an open desk as on, and says what the ushers can do", () => {
    const gate = checkinToggle({ eventDate: today, status: "open" }, today);
    expect(gate.open).toBe(true);
    expect(gate.canToggle).toBe(true);
    expect(gate.switchLabel).toBe("Check-in is open");
    expect(gate.stateLabel).toBe("Open");
    expect(gate.hint).toContain("scan passes");
  });

  it("shows a closed desk as off, and warns that nobody can be checked in", () => {
    const gate = checkinToggle({ eventDate: today, status: "completed" }, today);
    expect(gate.open).toBe(false);
    expect(gate.canToggle).toBe(true);
    expect(gate.switchLabel).toBe("Check-in is closed");
    expect(gate.hint).toContain("switch it back on");
  });

  it("can reopen a desk closed on the event's own day", () => {
    const closed = checkinToggle({ eventDate: today, status: "completed" }, today);
    expect(closed.canToggle).toBe(true);
    // Tomorrow the same event is over, and the switch is refused.
    const tomorrow = checkinToggle({ eventDate: today, status: "completed" }, "2026-11-30");
    expect(tomorrow.canToggle).toBe(false);
  });

  it("keeps a past event's desk shut, and says why instead of looking broken", () => {
    const gate = checkinToggle({ eventDate: "2026-11-01", status: "open" }, today);
    expect(gate.canToggle).toBe(false);
    expect(gate.stateLabel).toBe("Closed");
    expect(gate.hint).toContain("cannot be reopened");
  });
});
