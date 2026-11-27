// The Admins board: one row per person, not one row per church.
//
// The defect these tests pin: `church_admins` holds one row per church, so an
// operator running two churches saw their own name twice with no explanation and
// concluded the console was duplicating records. The board groups by address.

import { describe, expect, test } from "vitest";
import {
  adminBoardTotals,
  adminLoginSummary,
  adminStatusLabel,
  groupAdminLogins,
  removeSeatRefusal,
  seatCountLabel,
  seatsInChurch,
  type AdminSourceRow,
} from "@/lib/admin-directory";

function row(
  churchId: string,
  churchName: string,
  id: string,
  email: string,
  extra: Partial<AdminSourceRow["admin"]> = {},
): AdminSourceRow {
  return {
    churchId,
    churchName,
    admin: { id, email, fullName: "Joyful Papilla", status: "active", ...extra },
  };
}

describe("groupAdminLogins", () => {
  test("two churches with the same address are one login with two seats", () => {
    const logins = groupAdminLogins([
      row("c1", "ACLC", "a1", "joy@example.com", { workosUserId: "user_1", memberNo: "M-1" }),
      row("c2", "SBC", "a2", "joy@example.com", { workosUserId: "user_1", memberNo: "M-2" }),
    ]);

    expect(logins).toHaveLength(1);
    expect(logins[0]!.seats).toHaveLength(2);
    expect(logins[0]!.churches).toEqual(["c1", "c2"]);
    expect(logins[0]!.health).toBe("ok");
  });

  test("says in words that one password opens both churches", () => {
    const logins = groupAdminLogins([
      row("c1", "ACLC", "a1", "joy@example.com", { workosUserId: "user_1", memberNo: "M-1" }),
      row("c2", "SBC", "a2", "joy@example.com", { workosUserId: "user_1", memberNo: "M-2" }),
    ]);

    expect(adminLoginSummary(logins[0]!)).toBe("1 password opens 2 churches");
  });

  test("two different logins for one address is a duplicate, and named as one", () => {
    const logins = groupAdminLogins([
      row("c1", "ACLC", "a1", "joy@example.com", { workosUserId: "user_1", memberNo: "M-1" }),
      row("c2", "SBC", "a2", "JOY@example.com", { workosUserId: "user_2", memberNo: "M-2" }),
    ]);

    expect(logins).toHaveLength(1);
    expect(logins[0]!.health).toBe("duplicate");
    expect(logins[0]!.identities).toEqual(["user_1", "user_2"]);
    expect(adminLoginSummary(logins[0]!)).toContain("2 accounts share this address");
  });

  test("a seat with no login yet is unlinked, not silently fine", () => {
    const logins = groupAdminLogins([row("c1", "ACLC", "a1", "new@example.com")]);
    expect(logins[0]!.health).toBe("unlinked");
  });

  test("a seat that never reached the roll is off-roll", () => {
    const logins = groupAdminLogins([
      row("c1", "ACLC", "a1", "joy@example.com", { workosUserId: "user_1" }),
    ]);
    expect(logins[0]!.health).toBe("off-roll");
  });

  test("a blank address is never dropped", () => {
    const logins = groupAdminLogins([row("c1", "ACLC", "a1", "")]);
    expect(logins).toHaveLength(1);
    expect(logins[0]!.email).toBe("");
  });

  test("the worse problem sorts first", () => {
    const logins = groupAdminLogins([
      row("c1", "ACLC", "a1", "ok@example.com", { workosUserId: "user_1", memberNo: "M-1" }),
      row("c2", "SBC", "a2", "dup@example.com", { workosUserId: "user_2", memberNo: "M-2" }),
      row("c3", "CCC", "a3", "dup@example.com", { workosUserId: "user_3", memberNo: "M-3" }),
    ]);
    expect(logins[0]!.health).toBe("duplicate");
  });
});

describe("removeSeatRefusal", () => {
  test("refuses to remove a church's only admin", () => {
    const rows = [row("c1", "ACLC", "a1", "joy@example.com")];
    expect(removeSeatRefusal(rows, "a1")).toContain("only admin");
  });

  test("allows removal when someone else holds a seat there", () => {
    const rows = [
      row("c1", "ACLC", "a1", "joy@example.com"),
      row("c1", "ACLC", "a2", "other@example.com"),
    ];
    expect(removeSeatRefusal(rows, "a1")).toBeNull();
  });

  test("a seat that is already gone says so", () => {
    expect(removeSeatRefusal([], "a1")).toContain("no longer on this church");
  });
});

describe("board totals and wording", () => {
  const logins = groupAdminLogins([
    row("c1", "ACLC", "a1", "joy@example.com", { workosUserId: "user_1", memberNo: "M-1" }),
    row("c2", "SBC", "a2", "joy@example.com", { workosUserId: "user_1", memberNo: "M-2" }),
    row("c3", "CCC", "a3", "new@example.com"),
  ]);

  test("counts logins, seats and shared logins apart", () => {
    const totals = adminBoardTotals(logins);
    expect(totals.logins).toBe(2);
    expect(totals.seats).toBe(3);
    expect(totals.shared).toBe(1);
    expect(totals.unlinked).toBe(1);
  });

  test("counts seats inside one church", () => {
    const joy = logins.find((login) => login.email === "joy@example.com")!;
    expect(seatsInChurch(joy, "c1")).toBe(1);
    expect(seatsInChurch(joy, "c9")).toBe(0);
  });

  test("status is spelled out, not a raw enum value", () => {
    expect(adminStatusLabel("active")).toBe("Active");
    expect(adminStatusLabel("mixed")).toBe("Mixed");
  });

  test("seat counts read as a sentence", () => {
    expect(seatCountLabel(1)).toBe("1 seat");
    expect(seatCountLabel(3)).toBe("3 seats");
  });
});
