// The credential mails and the inbound-mail rules.
//
// Every assertion here is about a promise the platform makes to somebody who is
// not looking at a screen: the password is in the message they were promised,
// support mail reaches the inbox that is read, and a reply to `noreply` is
// answered with nothing at all.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  inboundDecision,
  inboundSecretMatches,
  normalizeAddress,
  recipientList,
  SUPPORT_FORWARD_TARGET,
  forwardedSubject,
  NO_REPLY_ADDRESSES,
} from "@/lib/email-routing";
import {
  buildGeneratedPasswordEmail,
  buildPortalWelcomeEmail,
  buildSupportForwardEmail,
  generatedPasswordText,
  portalWelcomeText,
} from "@/lib/email-templates";
import { generateTempPassword } from "@/features/access-provisioning/credential-directory";
import {
  sendGeneratedPasswordEmail,
  sendPortalWelcomeEmail,
  sendSupportForwardEmail,
} from "@/lib/credential-email.server";

const savedKey = process.env["RESEND_API_KEY"];
const savedFrom = process.env["RESEND_FROM_EMAIL"];

/** Captures what actually went to Resend, so a test reads the real request. */
function captureResend() {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body?: string }) => {
    bodies.push(JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>);
    return new Response(JSON.stringify({ id: "em_test" }), { status: 200 });
  });
  return bodies;
}

beforeEach(() => {
  process.env["RESEND_API_KEY"] = "re_test_key";
  delete process.env["RESEND_FROM_EMAIL"];
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (savedKey === undefined) delete process.env["RESEND_API_KEY"];
  else process.env["RESEND_API_KEY"] = savedKey;
  if (savedFrom === undefined) delete process.env["RESEND_FROM_EMAIL"];
  else process.env["RESEND_FROM_EMAIL"] = savedFrom;
});

describe("where an inbound message is sent", () => {
  it("carries support mail to the owner's own inbox", () => {
    expect(inboundDecision(["support@coss.life"])).toBe("forward");
    expect(SUPPORT_FORWARD_TARGET).toBe("torralba.ronnel@gmail.com");
  });

  it("does nothing at all for a reply to noreply", () => {
    for (const address of NO_REPLY_ADDRESSES) {
      expect(inboundDecision([address])).toBe("ignore");
    }
  });

  it("still reads a reply that was typed with capitals or a display name", () => {
    expect(inboundDecision(["Noreply <NoReply@COSS.life>"])).toBe("ignore");
    expect(inboundDecision(["Support <Support@COSS.life>"])).toBe("forward");
  });

  it("forwards when support is on the message, even with noreply beside it", () => {
    // Somebody addressed support on purpose: that is a request for help.
    expect(inboundDecision(["noreply@coss.life", "support@coss.life"])).toBe("forward");
  });

  it("drops an address the platform does not own, rather than relaying it", () => {
    expect(inboundDecision(["someone@elsewhere.test"])).toBe("ignore");
    expect(inboundDecision([])).toBe("ignore");
  });
});

describe("reading the address fields a mail service sends", () => {
  it("handles a string, a list and a list of objects", () => {
    expect(recipientList("Support@COSS.life")).toEqual(["support@coss.life"]);
    expect(recipientList(["a@b.test", "C@D.test"])).toEqual(["a@b.test", "c@d.test"]);
    expect(recipientList([{ email: "Support@COSS.life", name: "Support" }])).toEqual([
      "support@coss.life",
    ]);
  });

  it("strips the display name and the mailto prefix", () => {
    expect(normalizeAddress("Pastor Ana <Ana@Church.org>")).toBe("ana@church.org");
    expect(normalizeAddress("mailto:Ana@Church.org")).toBe("ana@church.org");
  });
});

describe("the secret that keeps the forward closed", () => {
  it("accepts only the exact secret", () => {
    expect(inboundSecretMatches("s3cret", "s3cret")).toBe(true);
    expect(inboundSecretMatches("s3creT", "s3cret")).toBe(false);
    expect(inboundSecretMatches("s3cret", "s3cret-longer")).toBe(false);
    expect(inboundSecretMatches("", "s3cret")).toBe(false);
  });

  it("refuses everything when no secret is configured", () => {
    expect(inboundSecretMatches("anything", "")).toBe(false);
    expect(inboundSecretMatches("", "")).toBe(false);
  });
});

describe("the forwarded subject line", () => {
  it("marks support mail and keeps the original words", () => {
    expect(forwardedSubject("Portal login problem")).toBe("[CCOS support] Portal login problem");
  });

  it("never lets a line break forge a second header", () => {
    expect(forwardedSubject("Hello\r\nBcc: victim@test")).toBe("[CCOS support] Hello Bcc: victim@test");
  });

  it("says something when the sender left it blank", () => {
    expect(forwardedSubject("")).toBe("[CCOS support] (no subject)");
  });
});

describe("the welcome message with the first password", () => {
  const password = generateTempPassword();

  it("carries the sign-in address, the email and the password", () => {
    const html = buildPortalWelcomeEmail({
      churchName: "Goodnews Christian Community Church",
      fullName: "Ana Reyes",
      email: "ana@goodnews.test",
      password,
      loginUrl: "https://goodnews.coss.life/login",
      roleName: "Church Administrator",
      supportEmail: "support@coss.life",
    });
    expect(html).toContain(password);
    expect(html).toContain("ana@goodnews.test");
    expect(html).toContain("https://goodnews.coss.life/login");
    expect(html).toContain("Church Administrator");
  });

  it("gives the three reminders next to the way to replace the password", () => {
    const text = portalWelcomeText({
      churchName: "Goodnews",
      fullName: "Ana Reyes",
      email: "ana@goodnews.test",
      password,
      loginUrl: "https://goodnews.coss.life/login",
      roleName: "Church Administrator",
      supportEmail: "support@coss.life",
    });
    expect(text).toContain("Three reminders:");
    expect(text).toContain("change this password in Settings");
    expect(text).toContain("Keep this message to yourself");
    expect(text).toContain("Bookmark your sign-in address");
  });

  it("escapes a church name that carries HTML instead of trusting it", () => {
    const html = buildPortalWelcomeEmail({
      churchName: "<script>alert(1)</script>",
      fullName: "Ana <b>Reyes</b>",
      email: "ana@goodnews.test",
      password,
      loginUrl: "https://goodnews.coss.life/login",
      roleName: "Member",
      supportEmail: "support@coss.life",
    });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("the generated-password message", () => {
  const password = generateTempPassword();

  it("names the administrator who generated it and when", () => {
    const text = generatedPasswordText({
      churchName: "Goodnews",
      fullName: "Ana Reyes",
      email: "ana@goodnews.test",
      password,
      loginUrl: "https://goodnews.coss.life/login",
      generatedBy: "Pastor Jun",
      timestamp: "2026-12-20 09:15 PHT",
      supportEmail: "support@coss.life",
    });
    expect(text).toContain(password);
    expect(text).toContain("Generated by: Pastor Jun");
    expect(text).toContain("2026-12-20 09:15 PHT");
    expect(text).toContain("If you did not expect this");
  });

  it("renders without a stray placeholder when the generator is unknown", () => {
    const html = buildGeneratedPasswordEmail({
      churchName: "Goodnews",
      fullName: "Ana Reyes",
      email: "ana@goodnews.test",
      password,
      loginUrl: "https://goodnews.coss.life/login",
      generatedBy: "an administrator",
      timestamp: "2026-12-20 09:15 PHT",
      supportEmail: "support@coss.life",
    });
    expect(html).toContain(password);
    expect(html).not.toContain("undefined");
  });
});

describe("what the support forward actually contains", () => {
  it("quotes the person's own words and says where a reply goes", () => {
    const html = buildSupportForwardEmail({
      fromName: "Ana Reyes",
      fromAddress: "ana@goodnews.test",
      toAddresses: ["support@coss.life"],
      subject: "Portal login problem",
      receivedAt: "2026-12-20 09:15 PHT",
      body: "I cannot sign in.\nIt says the password is wrong.",
    });
    expect(html).toContain("I cannot sign in.");
    expect(html).toContain("ana@goodnews.test");
    expect(html).toContain("Press reply");
  });
});

describe("sending the credential mails", () => {
  it("mails the welcome to the person with the password in it", async () => {
    const bodies = captureResend();
    const password = generateTempPassword();
    const outcome = await sendPortalWelcomeEmail({
      to: "ana@goodnews.test",
      churchName: "Goodnews",
      fullName: "Ana Reyes",
      password,
      loginUrl: "https://goodnews.coss.life/login",
      roleName: "Member",
      passwordSet: true,
    });
    expect(outcome.ok).toBe(true);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!["to"]).toEqual(["ana@goodnews.test"]);
    expect(String(bodies[0]!["html"])).toContain(password);
  });

  it("sends nothing when the person keeps the password they already had", async () => {
    const bodies = captureResend();
    const outcome = await sendPortalWelcomeEmail({
      to: "ana@goodnews.test",
      churchName: "Goodnews",
      fullName: "Ana Reyes",
      password: "",
      loginUrl: "https://goodnews.coss.life/login",
      roleName: "Member",
      passwordSet: false,
    });
    expect(outcome.ok).toBe(false);
    expect(bodies).toHaveLength(0);
  });

  it("mails the generated password to the person", async () => {
    const bodies = captureResend();
    const outcome = await sendGeneratedPasswordEmail({
      to: "ana@goodnews.test",
      churchName: "Goodnews",
      fullName: "Ana Reyes",
      password: "Faith-8392-Praise!",
      loginUrl: "https://goodnews.coss.life/login",
      generatedBy: "Pastor Jun",
    });
    expect(outcome.ok).toBe(true);
    expect(bodies).toHaveLength(1);
    expect(String(bodies[0]!["subject"])).toContain("new Goodnews password");
  });

  it("forwards support mail to the owner, with the sender as the reply address", async () => {
    const bodies = captureResend();
    const outcome = await sendSupportForwardEmail({
      fromName: "Ana Reyes",
      fromAddress: "ana@goodnews.test",
      toAddresses: ["support@coss.life"],
      subject: "Portal login problem",
      body: "I cannot sign in.",
      forwardTo: SUPPORT_FORWARD_TARGET,
    });
    expect(outcome.ok).toBe(true);
    expect(bodies[0]!["to"]).toEqual(["torralba.ronnel@gmail.com"]);
    // Pressing reply must answer the person, not the platform's own sender.
    expect(bodies[0]!["reply_to"]).toBe("ana@goodnews.test");
    expect(String(bodies[0]!["subject"])).toBe("[CCOS support] Portal login problem");
  });

  it("reports a mail outage instead of throwing, so a password still stands", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 500 }));
    const outcome = await sendGeneratedPasswordEmail({
      to: "ana@goodnews.test",
      churchName: "Goodnews",
      fullName: "Ana Reyes",
      password: "Faith-8392-Praise!",
      loginUrl: "https://goodnews.coss.life/login",
      generatedBy: "Pastor Jun",
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toContain("500");
  });

  it("says so plainly when no mail service is configured", async () => {
    delete process.env["RESEND_API_KEY"];
    const outcome = await sendPortalWelcomeEmail({
      to: "ana@goodnews.test",
      churchName: "Goodnews",
      fullName: "Ana Reyes",
      password: "Faith-8392-Praise!",
      loginUrl: "https://goodnews.coss.life/login",
      roleName: "Member",
      passwordSet: true,
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toContain("RESEND_API_KEY");
  });
});
