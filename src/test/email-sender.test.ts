// The envelope every security email travels in.
//
// One verified sending domain covers the whole platform, so what makes a mail
// look like a particular church is the display name — not a per-church
// subdomain, which would need its own DNS records and its own verification.

import { afterEach, describe, expect, it } from "vitest";
import { PLATFORM_SUPPORT_ADDRESS, sendingIdentity } from "@/lib/email.server";

const savedFrom = process.env["RESEND_FROM_EMAIL"];

afterEach(() => {
  if (savedFrom === undefined) delete process.env["RESEND_FROM_EMAIL"];
  else process.env["RESEND_FROM_EMAIL"] = savedFrom;
});

describe("sending identity", () => {
  it("puts the church's own name on the envelope, on the platform domain", () => {
    delete process.env["RESEND_FROM_EMAIL"];
    const identity = sendingIdentity({ churchName: "Goodnews Christian Community Church" });
    expect(identity.from).toBe("Goodnews Christian Community Church <noreply@coss.life>");
  });

  it("defaults to a plain platform sender when no church name is offered", () => {
    delete process.env["RESEND_FROM_EMAIL"];
    expect(sendingIdentity({}).from).toBe("COSS <noreply@coss.life>");
  });

  it("lets a deployment choose its own sending address", () => {
    process.env["RESEND_FROM_EMAIL"] = "mail.example.org";
    expect(sendingIdentity({ churchName: "Grace" }).from).toBe("Grace <mail.example.org>");
  });

  it("sends replies to a real inbox, never to noreply", () => {
    delete process.env["RESEND_FROM_EMAIL"];
    expect(sendingIdentity({ churchName: "Grace" }).replyTo).toBe(PLATFORM_SUPPORT_ADDRESS);
    expect(sendingIdentity({ churchName: "Grace", replyTo: "office@grace.test" }).replyTo).toBe(
      "office@grace.test",
    );
  });

  it("cannot be tricked into naming a different address by a church name", () => {
    const identity = sendingIdentity({ churchName: "Grace <evil@attacker.test>\r\n" });
    expect(identity.from).toBe("Grace evil@attacker.test <noreply@coss.life>");
    expect(identity.from).not.toContain("<evil@attacker.test>");
    expect(identity.from).not.toContain("\n");
  });
});
