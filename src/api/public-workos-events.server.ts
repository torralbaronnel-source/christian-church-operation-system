import { Hono } from "hono";
import { verifyWebhookSignature } from "@/lib/webhook-signature";

// The one place WorkOS may call into COSS.life.
//
// The rule this endpoint exists to honour: authentication success in the provider
// is not portal authorization here. A verified event may only *close* a door or
// *move* an address. It can never open a door, grant a role, or create a
// membership — there is no code path below that does.
//
// The address is public, so the proof has to be the signature: WorkOS signs the
// message id, the timestamp and the exact bytes of the body with a secret only it
// and this server hold. The body is therefore read as raw text before parsing; a
// re-serialised body would change the bytes and fail every signature.
//
// Refusing when the secret is absent is deliberate. An unconfigured receiver must
// not become an open door that quietly accepts unproven events as truth.

export const publicWorkosEventsApi = new Hono();

publicWorkosEventsApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

publicWorkosEventsApi.post("/", async (c) => {
  const secret = (process.env["WORKOS_WEBHOOK_SECRET"] ?? "").trim();
  if (!secret) {
    return c.json({ error: "The event receiver is not configured." }, 503);
  }

  const body = await c.req.text();
  const check = await verifyWebhookSignature({
    secret,
    id: c.req.header("webhook-id") ?? "",
    timestamp: c.req.header("webhook-timestamp") ?? "",
    signatureHeader: c.req.header("webhook-signature") ?? "",
    body,
  });
  if (!check.ok) {
    // 401 so the provider retries, and the reason is logged rather than the body:
    // a refused call may not be trusted enough to print.
    console.warn("[workos-events] refused:", check.reason);
    return c.json({ error: "That event could not be verified." }, 401);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return c.json({ error: "That event was not readable." }, 400);
  }
  if (!parsed || typeof parsed !== "object") {
    return c.json({ error: "That event was not readable." }, 400);
  }

  const { applyIdentityEvent } = await import("@/lib/identity-events.server");
  const result = await applyIdentityEvent(parsed as {
    id?: unknown;
    event?: unknown;
    data?: unknown;
  });

  // 200 for an ignored event as well: a provider that keeps retrying something we
  // will never act on is noise, and the log says what was decided.
  console.info(`[workos-events] ${result.outcome}: ${result.detail}`);
  return c.json({ outcome: result.outcome });
});
