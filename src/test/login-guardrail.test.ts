// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  addressPreview,
  duplicateAddresses,
  groupAddresses,
  type AddressHolder,
} from "@/lib/login-identity-directory";
import { generatePassword, passwordProblem, MIN_PASSWORD_LENGTH } from "@/lib/credential-password";

// The rules the login guardrail runs on, with no database and no React.
//
// These pin the promised behaviour: one address is one login, the same password
// opens every church a person holds, a second identity for one address is a fault
// the console must report, and nothing is ever "mailed an invitation" any more.

const holder = (patch: Partial<AddressHolder>): AddressHolder => ({
  source: "admin",
  rowId: "adm_1",
  churchId: "cch_a",
  email: "pastor@example.test",
  workosUserId: null,
  ...patch,
});

describe("generated passwords", () => {
  it("is always long enough to satisfy the platform's own rule", () => {
    expect(passwordProblem(generatePassword())).toBeNull();
  });

  it("never uses the characters people misread when reading a slip aloud", () => {
    // A credential is handed over in person, so l, 1, 0, O and I are left out.
    for (let run = 0; run < 50; run += 1) {
      const value = generatePassword();
      expect(value).not.toMatch(/[l10OI]/);
    }
  });

  it("gives a different value every time", () => {
    const seen = new Set<string>();
    for (let run = 0; run < 200; run += 1) seen.add(generatePassword());
    // 200 draws of a 14-character password colliding would mean the generator is
    // deterministic, which is the one thing it must never be.
    expect(seen.size).toBe(200);
  });

  it("explains a short password in a sentence, not a boolean", () => {
    expect(passwordProblem("short")).toContain(`${MIN_PASSWORD_LENGTH} characters`);
    expect(passwordProblem("")).toBe("Enter a password.");
  });
});

describe("one address, one login", () => {
  it("groups the same address across churches, an admin row and platform staff", () => {
    const grouped = groupAddresses([
      holder({ source: "admin", rowId: "adm_a", churchId: "cch_a", workosUserId: "user_one" }),
      holder({ source: "portal", rowId: "ppl_b", churchId: "cch_b", workosUserId: "user_one" }),
      holder({ source: "platform", rowId: "plt_1", churchId: null, workosUserId: "user_one" }),
    ]);

    const entry = grouped.get("pastor@example.test");
    expect(entry?.rows).toHaveLength(3);
    expect(entry?.workosUserIds).toEqual(["user_one"]);
    expect(entry?.churches).toEqual(["cch_a", "cch_b"]);
    expect(entry?.platform).toBe(true);
  });

  it("does not report one identity on several churches as a duplicate", () => {
    // This is the goal, not a fault: one password, two churches.
    const holders = [
      holder({ rowId: "adm_a", churchId: "cch_a", workosUserId: "user_one" }),
      holder({ rowId: "adm_b", churchId: "cch_b", workosUserId: "user_one" }),
    ];
    expect(duplicateAddresses(holders)).toHaveLength(0);
  });

  it("reports two identities for one address as a fault", () => {
    const holders = [
      holder({ rowId: "adm_a", churchId: "cch_a", workosUserId: "user_one" }),
      holder({ rowId: "adm_b", churchId: "cch_b", workosUserId: "user_two" }),
    ];
    const report = duplicateAddresses(holders);
    expect(report).toHaveLength(1);
    expect(report[0]?.workosUserIds).toEqual(["user_one", "user_two"]);
  });

  it("treats an address with no login yet as not a duplicate", () => {
    const holders = [holder({ rowId: "adm_a" }), holder({ rowId: "adm_b", churchId: "cch_b" })];
    expect(duplicateAddresses(holders)).toHaveLength(0);
  });

  it("matches addresses regardless of case or stray spaces", () => {
    const grouped = groupAddresses([
      holder({ email: "  Pastor@Example.TEST " }),
      holder({ email: "pastor@example.test", rowId: "adm_2", churchId: "cch_b" }),
    ]);
    expect(grouped.size).toBe(1);
  });

  it("ignores rows that are not real addresses", () => {
    const grouped = groupAddresses([holder({ email: "not-an-address" }), holder({ email: "" })]);
    expect(grouped.size).toBe(0);
  });
});

describe("what the console says while typing", () => {
  it("announces a brand-new address and what will happen to it", () => {
    const sentence = addressPreview("new@example.test", [holder({})]);
    expect(sentence).toContain("New address");
    expect(sentence).toContain("credentials mailed");
  });

  it("says the password stays, so nobody expects a second one", () => {
    const sentence = addressPreview("pastor@example.test", [holder({ workosUserId: "user_one" })]);
    expect(sentence).toContain("one login");
    expect(sentence).toContain("password stays as it is");
  });

  it("names the platform console when that address also signs in there", () => {
    const sentence = addressPreview("pastor@example.test", [
      holder({ source: "platform", churchId: null, rowId: "plt_1", workosUserId: "user_one" }),
      holder({ rowId: "adm_a", workosUserId: "user_one" }),
    ]);
    expect(sentence).toContain("platform console");
    expect(sentence).toContain("1 church");
  });

  it("tells the operator to repair first when the address already has two logins", () => {
    const sentence = addressPreview("pastor@example.test", [
      holder({ rowId: "adm_a", workosUserId: "user_one" }),
      holder({ rowId: "adm_b", churchId: "cch_b", workosUserId: "user_two" }),
    ]);
    expect(sentence).toContain("2 logins");
    expect(sentence).toContain("Repair it in Logins");
  });

  it("refuses a malformed address in the same sentence style", () => {
    expect(addressPreview("nope", [])).toBe("That email address does not look right.");
    expect(addressPreview("", [])).toBe("");
  });
});
