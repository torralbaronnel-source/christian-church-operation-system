// @vitest-environment node
// Mail that arrives at the platform's own addresses.
//
// A receiving webhook is metadata only, so the words have to be read back from
// the provider before anything can be forwarded. These tests pin that round
// trip, and the two promises around it: support mail reaches the owner, and a
// reply to `noreply` is answered with nothing at all.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import { inboundProof, isReceivingEvent, receivedEmailId, SUPPORT_FORWARD_TARGET } from "@/lib/email-routing";
import { fetchReceivedEmail } from "@/lib/email.server";
import { decodeWebhookSecret } from "@/lib/webhook-signature";

const SECRET = "test-inbound-secret";
const savedSecret = process.env["INBOUND_EMAIL_SECRET"];
const savedKey = process.env["RESEND_API_KEY"];

type Captured = { url: string; method: string; body?: Record<string, unknown> };

/**
 * Stands in for Resend: one call to read an arrived message back, one to send.
 *
 * The two are told apart by their URL, so a test can assert that a message which
 * needs no lookup never made one.
 */
function stubMailService(
  options: {
    received?: Record<string, unknown>;
    receiveStatus?: number;
  } = {},
) {
  const calls: Captured[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => {
    const captured: Captured = { url: String(url), method: (init?.method ?? "GET").toUpperCase() };
    if (init?.body) captured.body = JSON.parse(init.body) as Record<string, unknown>;
    calls.push(captured);

    if (String(url).includes("/emails/receiving/")) {
      const status = options.receiveStatus ?? 200;
      if (status !== 200) {
        return new Response(JSON.stringify({ message: "Not found" }), { status });
      }
      return new Response(JSON.stringify({ id: "em_arrived", ...options.received }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: "em_sent" }), { status: 200 });
  });
  return calls;
}

function post(body: unknown, query = `?key=${SECRET}`) {
  const request = new Request(`https://ccos-api.example/api/email/inbound${query}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

/** What Resend actually posts when somebody writes to support@coss.life. */
function receivedNotice() {
  return {
    type: "email.received",
    created_at: "2026-12-20T01:15:00.000Z",
    data: {
      email_id: "em_arrived",
      from: "Ana Reyes <Ana@Goodnews.test>",
      to: ["support@coss.life"],
      subject: "Portal login problem",
      message_id: "<abc@goodnews.test>",
      attachments: [],
    },
  };
}

beforeEach(() => {
  process.env["INBOUND_EMAIL_SECRET"] = SECRET;
  process.env["RESEND_API_KEY"] = "re_test_key";
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (savedSecret === undefined) delete process.env["INBOUND_EMAIL_SECRET"];
  else process.env["INBOUND_EMAIL_SECRET"] = savedSecret;
  if (savedKey === undefined) delete process.env["RESEND_API_KEY"];
  else process.env["RESEND_API_KEY"] = savedKey;
});

describe("which notices are about a message that arrived", () => {
  it("accepts the receiving event", () => {
    expect(isReceivingEvent(receivedNotice())).toBe(true);
  });

  it("drops a sending event, whose id names mail the platform posted", () => {
    expect(isReceivingEvent({ type: "email.sent", data: { email_id: "em_out" } })).toBe(false);
    expect(isReceivingEvent({ type: "email.delivered", data: { email_id: "em_out" } })).toBe(false);
  });

  it("accepts a sender that posts the whole message and names no type", () => {
    expect(isReceivingEvent({ from: "a@b.test", to: ["support@coss.life"], text: "hi" })).toBe(true);
  });
});

describe("finding the message that has to be read back", () => {
  it("reads the id out of the wrapped notice", () => {
    expect(receivedEmailId(receivedNotice())).toBe("em_arrived");
  });

  it("reads a flat payload the same way", () => {
    expect(receivedEmailId({ email_id: "em_flat" })).toBe("em_flat");
  });

  it("never mistakes an event id for the message id", () => {
    // Looking this up would fetch a message the platform itself sent.
    expect(receivedEmailId({ type: "email.sent", id: "evt_123" })).toBe("");
    expect(receivedEmailId({})).toBe("");
    expect(receivedEmailId(null)).toBe("");
  });
});

describe("reading a message back from the provider", () => {
  it("asks for the message by id, with the key and inline images left as links", async () => {
    const calls = stubMailService({ received: { text: "I cannot sign in.", subject: "Help" } });
    const result = await fetchReceivedEmail("em_arrived");
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(
      "https://api.resend.com/emails/receiving/em_arrived?html_format=cid",
    );
    expect(calls[0]!.method).toBe("GET");
  });

  it("reports a refusal instead of pretending the message was empty", async () => {
    stubMailService({ receiveStatus: 404 });
    const result = await fetchReceivedEmail("em_missing");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Not found");
  });

  it("refuses to call out with no key, and says which setting is missing", async () => {
    delete process.env["RESEND_API_KEY"];
    const calls = stubMailService();
    const result = await fetchReceivedEmail("em_arrived");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("RESEND_API_KEY");
    expect(calls).toHaveLength(0);
  });
});

describe("the endpoint a mail provider calls", () => {
  it("forwards the real words of a metadata-only notice", async () => {
    const calls = stubMailService({
      received: {
        from: "Ana Reyes <ana@goodnews.test>",
        to: ["support@coss.life"],
        subject: "Portal login problem",
        text: "I cannot sign in.\nIt says the password is wrong.",
      },
    });
    const response = await post(receivedNotice());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, action: "forwarded" });

    // One read of the message, one send of the forward.
    expect(calls).toHaveLength(2);
    const sent = calls[1]!;
    expect(sent.method).toBe("POST");
    expect(sent.body?.["to"]).toEqual([SUPPORT_FORWARD_TARGET]);
    expect(sent.body?.["reply_to"]).toBe("ana@goodnews.test");
    expect(String(sent.body?.["text"] ?? sent.body?.["html"])).toContain("I cannot sign in.");
  });

  it("does nothing for a reply to noreply, and never reads the message", async () => {
    const calls = stubMailService();
    const response = await post({
      type: "email.received",
      data: { email_id: "em_arrived", from: "ana@goodnews.test", to: ["noreply@coss.life"] },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, action: "ignored" });
    expect(calls).toHaveLength(0);
  });

  it("ignores a delivery notice sent to the same endpoint", async () => {
    const calls = stubMailService();
    const response = await post({
      type: "email.sent",
      data: { email_id: "em_out", to: ["member@goodnews.test"] },
    });
    expect(await response.json()).toEqual({ ok: true, action: "ignored" });
    expect(calls).toHaveLength(0);
  });

  it("still forwards when the message carries no readable text", async () => {
    const calls = stubMailService({ received: { to: ["support@coss.life"], html: "" } });
    const response = await post(receivedNotice());
    expect(await response.json()).toEqual({ ok: true, action: "forwarded" });
    const sent = calls[1]!;
    expect(String(sent.body?.["text"])).toContain("without readable text");
  });

  it("reads the words out of an HTML-only message", async () => {
    const calls = stubMailService({
      received: {
        from: "ana@goodnews.test",
        to: ["support@coss.life"],
        subject: "Help",
        html: "<p>Please help me <b>sign in</b>.</p>",
      },
    });
    await post(receivedNotice());
    const sent = calls[1]!;
    expect(String(sent.body?.["text"])).toContain("Please help me sign in.");
  });

  it("answers 502 when the message cannot be read, so the provider retries", async () => {
    stubMailService({ receiveStatus: 500 });
    const response = await post(receivedNotice());
    expect(response.status).toBe(502);
  });

  it("refuses every call when no secret is configured", async () => {
    delete process.env["INBOUND_EMAIL_SECRET"];
    const calls = stubMailService();
    const response = await post(receivedNotice());
    expect(response.status).toBe(503);
    // An unset secret must never leave an open forwarding relay.
    expect(calls).toHaveLength(0);
  });

  it("refuses the wrong key", async () => {
    const calls = stubMailService();
    const response = await post(receivedNotice(), "?key=not-the-secret");
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("accepts the secret from a header as well as the URL", async () => {
    stubMailService({ received: { to: ["support@coss.life"], text: "hello there" } });
    const request = new Request("https://ccos-api.example/api/email/inbound", {
      method: "POST",
      headers: { "content-type": "application/json", "x-ccos-inbound-secret": SECRET },
      body: JSON.stringify(receivedNotice()),
    });
    const response = await runWithRequest(request, () => apiApp.fetch(request));
    expect(response.status).toBe(200);
  });

  it("accepts the clean address, proved by reading the message back", async () => {
    // The address a mail provider is given: no password in it, nothing to rotate.
    const calls = stubMailService({
      received: { from: "ana@goodnews.test", to: ["support@coss.life"], text: "Please help." },
    });
    const response = await post(receivedNotice(), "");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, action: "forwarded" });
    // One read of the message, one send of the forward.
    expect(calls).toHaveLength(2);
  });

  it("refuses a clean call whose message does not answer", async () => {
    // A stranger can guess the address, but not an id that exists in the account.
    const calls = stubMailService({ receiveStatus: 404 });
    const response = await post(receivedNotice(), "");
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(1);
    expect(calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("refuses a clean call that names no message to read", async () => {
    // The words are already in the body, so nothing can be read back: there is
    // no evidence at all that this came from the provider.
    const calls = stubMailService();
    const response = await post(
      { from: "ana@goodnews.test", to: ["support@coss.life"], text: "forged" },
      "",
    );
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });
});

describe("how a call to the inbound address proved itself", () => {
  const base = {
    hasSigningSecret: false,
    hasSignatureHeader: false,
    hasSharedSecret: true,
    presentedSecret: false,
    sharedSecretMatches: false,
    canLookUp: true,
  };

  it("takes the provider's signature when one is offered", () => {
    expect(inboundProof({ ...base, hasSigningSecret: true, hasSignatureHeader: true })).toBe(
      "signature",
    );
  });

  it("accepts the shared secret when it matches", () => {
    expect(inboundProof({ ...base, presentedSecret: true, sharedSecretMatches: true })).toBe(
      "shared-secret",
    );
  });

  it("refuses a key that was offered but is wrong", () => {
    expect(inboundProof({ ...base, presentedSecret: true, sharedSecretMatches: false })).toBe(
      "refused",
    );
  });

  it("refuses an unsigned call when a signing secret is configured", () => {
    expect(inboundProof({ ...base, hasSigningSecret: true })).toBe("refused");
  });

  it("stays closed when no guard was ever configured", () => {
    expect(inboundProof({ ...base, hasSharedSecret: false })).toBe("unconfigured");
  });

  it("falls back to the message itself only when it can be read back", () => {
    expect(inboundProof(base)).toBe("provider-lookup");
    expect(inboundProof({ ...base, canLookUp: false })).toBe("refused");
  });
});

describe("the signing secret the provider's dashboard shows", () => {
  // The name the secret is stored under, as it is written in the dashboard.
  const SIGNING_SECRET = `whsec_${btoa("ccos-inbound-signing-key-32-bytes")}`;
  const savedSigning = process.env["RESEND_WEBHOOK_SIGNING_SECRET"];
  const savedShort = process.env["RESEND_WEBHOOK_SECRET"];

  beforeEach(() => {
    process.env["RESEND_WEBHOOK_SIGNING_SECRET"] = SIGNING_SECRET;
    delete process.env["RESEND_WEBHOOK_SECRET"];
  });

  afterEach(() => {
    if (savedSigning === undefined) delete process.env["RESEND_WEBHOOK_SIGNING_SECRET"];
    else process.env["RESEND_WEBHOOK_SIGNING_SECRET"] = savedSigning;
    if (savedShort === undefined) delete process.env["RESEND_WEBHOOK_SECRET"];
    else process.env["RESEND_WEBHOOK_SECRET"] = savedShort;
  });

  /** The signature the provider would put on this exact body. */
  async function signedHeaders(bodyText: string, secret = SIGNING_SECRET) {
    const key = decodeWebhookSecret(secret);
    if (!key) throw new Error("the test signing secret is not readable");
    const id = "msg_test_1";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      key,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const digest = await crypto.subtle.sign(
      "HMAC",
      cryptoKey,
      new TextEncoder().encode(`${id}.${timestamp}.${bodyText}`),
    );
    let binary = "";
    for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
    return { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${btoa(binary)}` };
  }

  function postSigned(bodyText: string, headers: Record<string, string>, query = "") {
    const request = new Request(`https://ccos-api.example/api/email/inbound${query}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: bodyText,
    });
    return runWithRequest(request, () => apiApp.fetch(request));
  }

  it("refuses a call that carries no signature once that secret is configured", async () => {
    // Configured means it is required: guessing the clean address is not enough.
    const calls = stubMailService();
    const response = await postSigned(JSON.stringify(receivedNotice()), {});
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("accepts the provider's signed call and forwards it", async () => {
    const calls = stubMailService({
      received: { from: "ana@goodnews.test", to: ["support@coss.life"], text: "Please help." },
    });
    const bodyText = JSON.stringify(receivedNotice());
    const response = await postSigned(bodyText, await signedHeaders(bodyText));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, action: "forwarded" });
    expect(calls).toHaveLength(2);
  });

  it("refuses a signature made with a different secret", async () => {
    const calls = stubMailService({ received: { text: "hello" } });
    const bodyText = JSON.stringify(receivedNotice());
    const wrong = `whsec_${btoa("some-other-secret-entirely-32by")}`;
    const response = await postSigned(bodyText, await signedHeaders(bodyText, wrong));
    expect(response.status).toBe(401);
    expect(calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("still accepts the plain key for a sender that cannot sign", async () => {
    stubMailService({
      received: { from: "ana@goodnews.test", to: ["support@coss.life"], text: "Please help." },
    });
    const response = await postSigned(JSON.stringify(receivedNotice()), {}, `?key=${SECRET}`);
    expect(response.status).toBe(200);
  });
});
