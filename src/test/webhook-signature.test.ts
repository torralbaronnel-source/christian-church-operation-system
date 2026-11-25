// @vitest-environment node
// Proof that a webhook is the provider's, not a stranger's.
//
// The inbound address is public, so the guard has to be the provider's own
// signature over the exact bytes it sent. These tests pin that check and the
// promise around it: a signed call needs no password in the address, a wrong
// one is refused, and an old one cannot be replayed.

import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import {
  decodeWebhookSecret,
  signatureValues,
  verifyWebhookSignature,
} from "@/lib/webhook-signature";

// A stand-in signing secret, shaped exactly like the provider's: base64 under a
// `whsec_` prefix. It is not a real key and never leaves this file.
const SIGNING_SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";

const savedKey = process.env["RESEND_API_KEY"];
const savedInbound = process.env["INBOUND_EMAIL_SECRET"];
const savedSigning = process.env["RESEND_WEBHOOK_SECRET"];

/** The signature the provider would send for this id, time and body. */
function sign(id: string, timestamp: string, body: string, secret = SIGNING_SECRET): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

beforeEach(() => {
  process.env["RESEND_API_KEY"] = "re_test_key";
  process.env["INBOUND_EMAIL_SECRET"] = "test-inbound-secret";
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const [name, value] of [
    ["RESEND_API_KEY", savedKey],
    ["INBOUND_EMAIL_SECRET", savedInbound],
    ["RESEND_WEBHOOK_SECRET", savedSigning],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("reading the provider's signature", () => {
  it("finds the usable values in a header that lists others too", () => {
    expect(signatureValues("v1,abc123 v1,def456")).toEqual(["abc123", "def456"]);
    expect(signatureValues("v2,old v1,good")).toEqual(["good"]);
    expect(signatureValues("nonsense")).toEqual([]);
    expect(signatureValues("")).toEqual([]);
  });

  it("strips the prefix, and says so when the secret is not a key at all", () => {
    const key = decodeWebhookSecret(SIGNING_SECRET);
    expect(key).not.toBeNull();
    expect(key?.length).toBeGreaterThan(0);
    expect(decodeWebhookSecret("")).toBeNull();
  });

  it("accepts a body signed by the provider", async () => {
    const body = '{"type":"email.received"}';
    const timestamp = String(nowSeconds());
    const check = await verifyWebhookSignature({
      secret: SIGNING_SECRET,
      id: "msg_1",
      timestamp,
      signatureHeader: `v1,${sign("msg_1", timestamp, body)}`,
      body,
    });
    expect(check.ok).toBe(true);
  });

  it("refuses a body that changed after it was signed", async () => {
    const timestamp = String(nowSeconds());
    const signed = sign("msg_1", timestamp, '{"to":["support@coss.life"]}');
    const check = await verifyWebhookSignature({
      secret: SIGNING_SECRET,
      id: "msg_1",
      timestamp,
      signatureHeader: `v1,${signed}`,
      body: '{"to":["attacker@elsewhere.test"]}',
    });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toContain("does not match");
  });

  it("refuses a signature made with a different secret", async () => {
    const body = "{}";
    const timestamp = String(nowSeconds());
    const other = sign("msg_1", timestamp, body, "whsec_c29tZXRoaW5nZWxzZQ==");
    const check = await verifyWebhookSignature({
      secret: SIGNING_SECRET,
      id: "msg_1",
      timestamp,
      signatureHeader: `v1,${other}`,
      body,
    });
    expect(check.ok).toBe(false);
  });

  it("refuses an old signed call, so it cannot be replayed tomorrow", async () => {
    const body = "{}";
    const timestamp = String(nowSeconds() - 60 * 60);
    const check = await verifyWebhookSignature({
      secret: SIGNING_SECRET,
      id: "msg_1",
      timestamp,
      signatureHeader: `v1,${sign("msg_1", timestamp, body)}`,
      body,
    });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toContain("too old");
  });

  it("names what is missing instead of failing silently", async () => {
    const base = { secret: SIGNING_SECRET, id: "msg_1", timestamp: "1", body: "{}" };
    const noId = await verifyWebhookSignature({
      ...base,
      id: "",
      signatureHeader: "v1,abc",
    });
    expect(noId.ok).toBe(false);
    if (!noId.ok) expect(noId.reason).toContain("message id");

    const noSignature = await verifyWebhookSignature({ ...base, signatureHeader: "" });
    expect(noSignature.ok).toBe(false);
    if (!noSignature.ok) expect(noSignature.reason).toContain("signature");

    const notATime = await verifyWebhookSignature({
      ...base,
      timestamp: "yesterday",
      signatureHeader: "v1,abc",
    });
    expect(notATime.ok).toBe(false);
    if (!notATime.ok) expect(notATime.reason).toContain("timestamp");
  });
});

type Captured = { url: string; method: string; body?: Record<string, unknown> };

/** Stands in for the provider: the forward is the only call a signed notice makes. */
function stubMailService(): Captured[] {
  const calls: Captured[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => {
    const captured: Captured = { url: String(url), method: (init?.method ?? "GET").toUpperCase() };
    if (init?.body) captured.body = JSON.parse(init.body) as Record<string, unknown>;
    calls.push(captured);
    return new Response(JSON.stringify({ id: "em_sent" }), { status: 200 });
  });
  return calls;
}

/** A signed call to the endpoint, the way the provider makes one. */
function postSigned(
  payload: unknown,
  options: { keyInUrl?: boolean; tamper?: boolean } = {},
) {
  const body = JSON.stringify(payload);
  const id = "msg_signed_1";
  const timestamp = String(nowSeconds());
  const signature = sign(id, timestamp, body);
  const query = options.keyInUrl ? "?key=test-inbound-secret" : "";
  const request = new Request(`https://ccos-api.example/api/email/inbound${query}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": `v1,${options.tamper ? `${signature.slice(0, -4)}beef` : signature}`,
    },
    body,
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

describe("a signed call to the endpoint", () => {
  it("needs no password in the address at all", async () => {
    process.env["RESEND_WEBHOOK_SECRET"] = SIGNING_SECRET;
    const calls = stubMailService();
    const response = await postSigned({
      type: "email.received",
      data: { email_id: "em_1", from: "ana@goodnews.test", to: ["noreply@coss.life"] },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, action: "ignored" });
    expect(calls).toHaveLength(0);
  });

  it("still forwards support mail once the signature is good", async () => {
    process.env["RESEND_WEBHOOK_SECRET"] = SIGNING_SECRET;
    const calls = stubMailService();
    const response = await postSigned({
      type: "email.received",
      data: {
        from: "Ana Reyes <ana@goodnews.test>",
        to: ["support@coss.life"],
        subject: "Portal login problem",
        text: "I cannot sign in.",
      },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, action: "forwarded" });
    const sent = calls[calls.length - 1]!;
    expect(sent.body?.["reply_to"]).toBe("ana@goodnews.test");
  });

  it("refuses a call whose signature does not match, without forwarding", async () => {
    process.env["RESEND_WEBHOOK_SECRET"] = SIGNING_SECRET;
    const calls = stubMailService();
    const response = await postSigned(
      {
        type: "email.received",
        data: { from: "spam@elsewhere.test", to: ["support@coss.life"], text: "buy this" },
      },
      { tamper: true },
    );
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("refuses an unsigned call when only a signing secret is set", async () => {
    process.env["RESEND_WEBHOOK_SECRET"] = SIGNING_SECRET;
    delete process.env["INBOUND_EMAIL_SECRET"];
    const request = new Request("https://ccos-api.example/api/email/inbound", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "email.received", data: { to: ["support@coss.life"] } }),
    });
    const response = await runWithRequest(request, () => apiApp.fetch(request));
    expect(response.status).toBe(401);
  });

  it("keeps the shared key working for a sender that cannot sign", async () => {
    delete process.env["RESEND_WEBHOOK_SECRET"];
    const calls = stubMailService();
    const request = new Request("https://ccos-api.example/api/email/inbound?key=test-inbound-secret", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "email.received",
        data: { from: "ana@goodnews.test", to: ["noreply@coss.life"] },
      }),
    });
    const response = await runWithRequest(request, () => apiApp.fetch(request));
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(0);
  });
});
