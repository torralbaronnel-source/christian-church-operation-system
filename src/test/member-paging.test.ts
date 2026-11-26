import { describe, expect, it } from "vitest";
import {
  clampPage,
  memberPageSize,
  pageSummary,
  pageWindow,
  renumberPlan,
} from "@/features/membership/membership-directory";

// Paging and renumbering are the two rules that keep a big church cheap to read
// and a merged roll honest. Both are pure, so they are tested without a database.

describe("pageWindow", () => {
  it("counts from zero on the first page", () => {
    expect(pageWindow(1)).toEqual({ limit: memberPageSize, offset: 0 });
  });

  it("skips one page per page turned", () => {
    expect(pageWindow(3, 10)).toEqual({ limit: 10, offset: 20 });
  });

  it("never produces a negative offset from a nonsense page", () => {
    expect(pageWindow(0, 10).offset).toBe(0);
  });
});

describe("clampPage", () => {
  it("keeps a real page", () => {
    expect(clampPage(2, 60, 25)).toBe(2);
  });

  it("stops at the last page a short roll can serve", () => {
    expect(clampPage(9, 60, 25)).toBe(3);
  });

  it("falls back to the first page when there is nothing on the roll", () => {
    expect(clampPage(4, 0, 25)).toBe(1);
  });

  it("treats a missing page as the first one", () => {
    expect(clampPage(undefined, 60, 25)).toBe(1);
  });
});

describe("pageSummary", () => {
  it("names the window and the whole roll", () => {
    expect(pageSummary(2, 312)).toBe("Showing 26–50 of 312");
  });

  it("does not claim rows past the end", () => {
    expect(pageSummary(3, 60)).toBe("Showing 51–60 of 60");
  });

  it("says plainly that the roll is empty", () => {
    expect(pageSummary(1, 0)).toBe("No members yet");
  });
});

describe("renumberPlan", () => {
  const hero = (id: string, permanentMemberNo: string, createdAt: string) => ({
    id,
    permanentMemberNo,
    createdAt,
  });

  it("leaves a clean roll alone", () => {
    expect(
      renumberPlan([hero("a", "CCOS-2026-00001", "2026-01-01"), hero("b", "CCOS-2026-00002", "2026-01-02")]),
    ).toEqual([]);
  });

  it("keeps the first holder and moves the second off the shared number", () => {
    const plan = renumberPlan([
      hero("a", "CCOS-2026-00001", "2026-01-01"),
      hero("b", "CCOS-2026-00001", "2026-02-01"),
    ]);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ id: "b", from: "CCOS-2026-00001", to: "CCOS-2026-00002" });
  });

  it("gives every colliding church its own number", () => {
    // Three churches joined, each with their own count starting at 00001.
    const plan = renumberPlan([
      hero("grace-1", "CCOS-2026-00001", "2026-01-01"),
      hero("hope-1", "CCOS-2026-00001", "2026-02-01"),
      hero("faith-1", "CCOS-2026-00001", "2026-03-01"),
    ]);
    expect(plan.map((move) => move.id)).toEqual(["hope-1", "faith-1"]);
    expect(new Set(plan.map((move) => move.to)).size).toBe(2);
    expect([...plan.map((move) => move.to), "CCOS-2026-00001"]).not.toContain(undefined);
  });

  it("never hands out a number another row already prints", () => {
    const rows = [
      hero("a", "CCOS-2026-00001", "2026-01-01"),
      hero("b", "CCOS-2026-00001", "2026-01-02"),
      hero("c", "CCOS-2026-00002", "2026-01-03"),
    ];
    const plan = renumberPlan(rows);
    const allAfter = [...rows.filter((row) => row.id !== "b").map((row) => row.permanentMemberNo), plan[0]?.to];
    expect(new Set(allAfter).size).toBe(allAfter.length);
  });

  it("keeps the year of the record being changed", () => {
    const plan = renumberPlan([
      hero("new", "CCOS-2026-00005", "2026-01-01"),
      hero("old", "CCOS-2025-00005", "2026-01-02"),
      hero("also-old", "CCOS-2025-00006", "2026-01-03"),
      hero("dup", "CCOS-2025-00005", "2026-01-04"),
    ]);
    // The moved row keeps its own year, 2025, and gains a free count.
    expect(plan[0]?.to.startsWith("CCOS-2025-")).toBe(true);
    expect(plan[0]?.to).toBe("CCOS-2025-00007");
  });

  it("gives a row that lost its number a real one", () => {
    const plan = renumberPlan([hero("blank", "", "2026-01-01"), hero("keep", "CCOS-2026-00002", "2026-01-02")]);
    expect(plan).toHaveLength(1);
    expect(plan[0]?.to).toBe("CCOS-2026-00003");
  });
});
