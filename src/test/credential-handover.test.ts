import { describe, expect, it } from "vitest";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import {
  credentialSlipText,
  generateTempPassword,
  maskPassword,
  passwordToProvision,
  validatePassword,
} from "@/features/access-provisioning/credential-directory";

// Headless credential handover: the rules a church admin depends on.
//   - the generated password is readable out loud and long enough;
//   - a hand-typed password is refused with a sentence naming what is wrong;
//   - the slip is plain text that survives an SMS or Messenger paste;
//   - the worker owns the endpoints, and refuses an anonymous caller before it
//     looks at the body (a missing field must never look like a missing login).
// The credential routes live under the access sub-app, whose middleware blocks a
// write whose `origin` is not a platform host before it looks at any session. A
// real church admin writes from their own church subdomain, so that is the
// origin used here — it is the tenant guard, not the origin check, that must
// answer the anonymous caller.
const ORIGIN = "https://gnccc.coss.life";

function call(path: string, body: unknown = {}) {
  const request = new Request(`https://ccos-api.example${path}`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

describe("credential rules", () => {
  it("generates a password a person can read aloud", () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const password = generateTempPassword();
      // 14 characters: two words, a four-digit block and one symbol.
      expect(password.length).toBeGreaterThanOrEqual(14);
      expect(validatePassword(password)).toBeNull();
      expect(password).toMatch(/^[A-Za-z]+-\d{4}-[A-Za-z]+[!#$&*]$/);
    }
  });

  it("refuses a short password with a sentence that says why", () => {
    expect(validatePassword("")).toBe("Enter a password, or choose to generate one.");
    expect(validatePassword("abc")).toBe("Use at least 8 characters.");
  });

  it("refuses a long password with no number or symbol", () => {
    expect(validatePassword("abcdefghij")).toBe("Add at least one number or symbol, like 7 or !.");
    expect(validatePassword("abcdefg7")).toBeNull();
    expect(validatePassword("abcdefg!")).toBeNull();
  });

  it("masks the password without shortening it below a visible minimum", () => {
    expect(maskPassword("short")).toHaveLength(8);
    expect(maskPassword("Faith-8392-Praise!")).toHaveLength(18);
  });

  it("builds a slip that reads as a message, church name first", () => {
    const text = credentialSlipText({
      churchName: "Grace New Covenant Christian Church",
      loginUrl: "https://gnccc.example.church/login",
      email: "brother.john@example.com",
      password: "Faith-8392-Praise!",
      passwordSet: true,
      roleName: "Ushers",
      fullName: "John Doe",
    });
    const lines = text.split("\n");
    expect(lines[0]).toBe("Grace New Covenant Christian Church — Member Portal Access");
    expect(text).toContain("Portal link: https://gnccc.example.church/login");
    expect(text).toContain("Email / login: brother.john@example.com");
    expect(text).toContain("Temporary password: Faith-8392-Praise!");
    expect(text).toContain("Assigned role: Ushers");
    expect(text).toContain("change your password");
    // Never a WorkOS link: the whole point is that the member never sees one.
    expect(text).not.toContain("workos.com");
  });

  it("says the password did not change when a second church adopts a login", () => {
    // A person on two churches keeps one identity. The second church must not print
    // a password it never set: that would tell them a false password and lock them
    // out of both churches at once.
    const text = credentialSlipText({
      churchName: "Hope Community Church",
      loginUrl: "https://hope.example.church/login",
      email: "brother.john@example.com",
      password: "",
      passwordSet: false,
      roleName: "Guest Preacher",
      fullName: "John Doe",
    });
    expect(text).toContain("keep the one you already use");
    expect(text).not.toContain("Temporary password:");
  });
});

describe("credential endpoints on ccos-api", () => {
  it("serves the CRM member search and refuses an anonymous caller", async () => {
    const response = await call("/api/churches/cch_gnccc_01/access/unlinked-members", {
      query: "",
    });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Sign in to manage permissions." });
  });

  it("refuses provisioning a member without naming one", async () => {
    const response = await call("/api/churches/cch_gnccc_01/access/provision-member", {});
    // The tenant guard answers first: an anonymous write is not allowed to learn
    // anything about the body it sent.
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Sign in to manage permissions." });
  });

  it("serves the password reset path and refuses without a session", async () => {
    const response = await call(
      "/api/churches/cch_gnccc_01/access/people/ppl_gnccc_01/reset-password",
      {
        customPassword: null,
      },
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Sign in to manage permissions." });
  });

  it("serves the self-service password change and refuses without a session", async () => {
    const response = await call("/api/account/change-password", {
      currentPassword: "old-password",
      newPassword: "BrandNew2026!",
    });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Sign in required." });
  });

  it("names the missing field when a change arrives with no current password", async () => {
    const response = await call("/api/account/change-password", { newPassword: "BrandNew2026!" });
    expect(response.status).toBe(400);
    // The shared helper labels the absent box, which is clearer than the schema's
    // raw report — pin the sentence a person actually reads.
    await expect(response.json()).resolves.toEqual({ error: "Current password is required." });
  });
});

// What the dialog posts when it grants access.
//
// The screen used to show a freshly generated password in every case, including
// for a person who already signs in somewhere else — where the worker ignored it
// and kept their old one. That read as though the screen was about to change a
// login it never touched, which is exactly what a church admin asked about.
//
// One rule now decides, and the case that made it necessary is pinned first.
describe("the password a grant posts", () => {
  const onScreen = "Faith-4467-Vine$";

  it("posts nothing for a login that already exists, so it is never replaced", () => {
    expect(
      passwordToProvision({ hasLogin: true, resetExisting: false, mode: "auto", typed: onScreen }),
    ).toBeNull();
    // Even a password typed by hand must not slip through while the reset is off.
    expect(
      passwordToProvision({ hasLogin: true, resetExisting: false, mode: "custom", typed: onScreen }),
    ).toBeNull();
  });

  it("posts the password on screen when the operator asks for the reset", () => {
    // The fault this fixes: leaving the reset on "generate" posted nothing, so
    // the slip would claim a change that never happened.
    expect(
      passwordToProvision({ hasLogin: true, resetExisting: true, mode: "auto", typed: onScreen }),
    ).toBe(onScreen);
    expect(
      passwordToProvision({ hasLogin: true, resetExisting: true, mode: "custom", typed: onScreen }),
    ).toBe(onScreen);
  });

  it("lets the worker mint the password for a brand-new login", () => {
    // Posting nothing is what keeps a browser from pinning a weak password: the
    // worker generates the one it actually hands over.
    expect(
      passwordToProvision({ hasLogin: false, resetExisting: false, mode: "auto", typed: onScreen }),
    ).toBeNull();
  });

  it("posts exactly what was typed for a brand-new login", () => {
    expect(
      passwordToProvision({
        hasLogin: false,
        resetExisting: false,
        mode: "custom",
        typed: "  Harbor-Reader-2026  ",
      }),
    ).toBe("Harbor-Reader-2026");
  });
});
