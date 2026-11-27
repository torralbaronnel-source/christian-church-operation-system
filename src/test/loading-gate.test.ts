import { describe, expect, it } from "vitest";
import { GATE_MS, remainingGateMs, shouldShowSkeleton, skeletonReleaseClass } from "@/lib/loading-motion";

/**
 * The gate is the only rule standing between a skeleton and a flicker, so these
 * pin its arithmetic rather than the screen that draws it.
 */
describe("the 150ms loading gate", () => {
  it("is 150ms", () => {
    expect(GATE_MS).toBe(150);
  });

  it("waits the whole gate when nothing has elapsed", () => {
    expect(remainingGateMs(1000, 1000)).toBe(150);
  });

  it("shortens as time passes", () => {
    expect(remainingGateMs(1000, 1100)).toBe(50);
  });

  it("asks for nothing once the gate has already passed", () => {
    expect(remainingGateMs(1000, 1200)).toBe(0);
  });

  it("never asks for nothing when the clock went backwards", () => {
    // A system clock adjust must not hand back a negative wait, which would turn
    // the timer into an instant release and reintroduce the flicker.
    expect(remainingGateMs(1000, 900)).toBe(150);
  });

  it("does not pad a response that took longer than the gate", () => {
    // A screen that waited 400ms has already paid the gate; adding more would be
    // dead time in front of data the person can see.
    expect(remainingGateMs(1000, 1400)).toBe(0);
  });
});

describe("when a skeleton is drawn", () => {
  it("is drawn while loading with nothing to show", () => {
    expect(shouldShowSkeleton(true, false)).toBe(true);
  });

  it("is not drawn once the data has arrived", () => {
    expect(shouldShowSkeleton(true, true)).toBe(false);
  });

  it("is not drawn when nothing is loading, data or not", () => {
    expect(shouldShowSkeleton(false, false)).toBe(false);
    expect(shouldShowSkeleton(false, true)).toBe(false);
  });
});

describe("the release class", () => {
  it("carries the fade only after release", () => {
    expect(skeletonReleaseClass(false)).toBe("portal-skeleton");
    expect(skeletonReleaseClass(true)).toBe("portal-skeleton is-released");
  });
});
