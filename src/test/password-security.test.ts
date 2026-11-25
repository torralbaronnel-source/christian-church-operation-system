import { describe, expect, it } from "vitest";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import { refusalStatus } from "@/api/route-helpers";
import {
  PASSWORD_ATTEMPT_LIMIT,
  PASSWORD_ATTEMPT_WINDOW_SECONDS,
} from "@/lib/password-throttle.server";
import { passwordStrength, validatePassword } from "@/features/access-provisioning/credential-directory";
import {
  buildPasswordChangedEmail,
  escapeHtml,
  passwordChangedSubject,
  passwordChangedText,
  philippineTimestamp,
} from "@/lib/email-templates";
import { sendTransactionalEmail } from "@/lib/email.server";

// Enterprise password security: the rules the screen shows, the notice the
// member receives, and the endpoint that ties them together.
const ORIGIN = "https://gnccc.coss.life";

function call(path: string, body: unknown = {}) {
  const request = new Request(`https://ccos-api.example${path}`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

describe("password strength meter", () => {
  it("asks for a password before showing anything", () => {
    const empty = passwordStrength("");
    expect(empty.tier).toBe("empty");
    expect(empty.score).toBe(0);
    expect(empty.complete).toBe(false);
    // The rule list is shown from the first keystroke, not after submitting.
    expect(empty.checks).toHaveLength(4);
  });

  it("calls a short, plain password weak and names what is missing", () => {
    const weak = passwordStrength("abc");
    expect(weak.tier).toBe("weak");
    expect(weak.complete).toBe(false);
    const failing = weak.checks.filter((check) => !check.met).map((check) => check.key);
    expect(failing).toContain("length");
    expect(failing).toContain("number");
    expect(failing).toContain("symbol");
  });

  it("calls a full password strong and complete", () => {
    const strong = passwordStrength("Faith-8392-Praise!");
    expect(strong.tier).toBe("strong");
    expect(strong.complete).toBe(true);
    expect(strong.score).toBe(100);
    // Every rule the meter lists is also a rule the server accepts.
    expect(validatePassword("Faith-8392-Praise!")).toBeNull();
  });

  it("scores a longer, more varied password above a shorter one", () => {
    const short = passwordStrength("Faith1!");
    const long = passwordStrength("Faith-8392-Praise!");
    expect(long.score).toBeGreaterThan(short.score);
  });

  it("marks each rule it lists as satisfied or not", () => {
    const checks = passwordStrength("faith8392").checks;
    const length = checks.find((check) => check.key === "length");
    const mixedCase = checks.find((check) => check.key === "mixedCase");
    expect(length?.met).toBe(true);
    expect(mixedCase?.met).toBe(false);
  });
});

describe("password changed email", () => {
  const input = {
    memberName: "Maria <Santos>",
    churchName: "Goodnews Christian Community Church",
    ipAddress: "203.0.113.9",
    userAgent: "Mozilla/5.0 (Windows NT 10.0)",
    timestamp: "2026-12-13 14:05 PHT",
    supportUrl: "https://coss.life/support",
    revokedSessions: 2,
  };

  it("escapes a name that contains markup", () => {
    expect(escapeHtml("<script>alert(1)</script>")).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
    const html = buildPasswordChangedEmail(input);
    expect(html).not.toContain("<Santos>");
    expect(html).toContain("Maria &lt;Santos&gt;");
  });

  it("names the church, the time, the address and the device", () => {
    const html = buildPasswordChangedEmail(input);
    expect(html).toContain("Goodnews Christian Community Church");
    expect(html).toContain("2026-12-13 14:05 PHT");
    expect(html).toContain("203.0.113.9");
    expect(html).toContain("Windows NT 10.0");
    // The way back if it was not them.
    expect(html).toContain("https://coss.life/support");
    expect(html).toContain("2 other signed-in device(s) were signed out");
  });

  it("says so plainly in the plain-text version too", () => {
    const text = passwordChangedText(input);
    expect(text).toContain("Maria <Santos>");
    expect(text).toContain("203.0.113.9");
    expect(text).toContain("If you did not");
  });

  it("puts the church name in the subject line", () => {
    expect(passwordChangedSubject("Grace Church")).toBe(
      "Your Grace Church portal password was changed",
    );
  });

  it("stamps the time in Philippine time", () => {
    // 06:05 UTC is 14:05 in Manila (UTC+8).
    const stamp = philippineTimestamp(new Date("2026-12-13T06:05:00Z"));
    expect(stamp).toBe("2026-12-13 14:05 PHT");
  });
});

describe("transactional email client", () => {
  it("reports a failure instead of throwing when it cannot send", async () => {
    // No network in tests: whatever the reason, the caller must get a result,
    // because a mail outage may never undo a password that WorkOS accepted.
    const result = await sendTransactionalEmail({ to: "", subject: "Test", html: "<p>hi</p>" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
  });
});

describe("password attempt limit", () => {
  it("allows five guesses in a quarter hour", () => {
    expect(PASSWORD_ATTEMPT_LIMIT).toBe(5);
    expect(PASSWORD_ATTEMPT_WINDOW_SECONDS).toBe(900);
  });
});

describe("password change endpoint", () => {
  it("answers a rate-limited caller with 429, not a plain refusal", () => {
    // The screen can then say "slow down" instead of "wrong password".
    expect(refusalStatus("Too many attempts. Try again in 15 minutes.")).toBe(429);
    expect(refusalStatus("That current password is not right.")).toBe(400);
  });

  it("refuses an anonymous caller", async () => {
    const response = await call("/api/account/change-password", {
      currentPassword: "Faith-8392-Praise!",
      newPassword: "Hope-1234-Glory!",
    });
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: string };
    expect(body.error.toLowerCase()).toContain("sign in");
  });

  it("asks for the current password before anything else", async () => {
    const response = await call("/api/account/change-password", {
      currentPassword: "",
      newPassword: "Hope-1234-Glory!",
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error.toLowerCase()).toContain("current password");
  });

  it("asks for a new password", async () => {
    const response = await call("/api/account/change-password", {
      currentPassword: "Faith-8392-Praise!",
      newPassword: "",
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error.toLowerCase()).toContain("new password");
  });
});
