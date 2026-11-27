import { Hono } from "hono";
import { z } from "zod";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// A visitor's cookie choice, written down where it can be produced later.
//
// No session: the person answering a banner on a public page has no account,
// and demanding one would be a worse trade than keeping nothing. What is stored
// is deliberately thin — a random key the visitor's own browser made up, which
// notice was on screen, what was chosen, and when. No IP address and no user
// agent, because the proof does not need them and they are personal data.
//
// The same answer is returned whether a row was written or the request was a
// repeat of one already stored, so a double-click is harmless and a stranger
// learns nothing about what is already on file.

const consentInputSchema = z.object({
  subjectKey: z.string().trim().min(8).max(80),
  bannerVersion: z.string().trim().min(1).max(40),
  decision: z.enum(["accept_all", "decline_all", "custom"]),
  functional: z.boolean(),
  analytics: z.boolean(),
  marketing: z.boolean(),
  // The browser's own clock. Kept for display only; the server's clock is the
  // one that stands up as evidence.
  decidedAt: z.string().trim().max(40).optional(),
});

export const publicConsentApi = new Hono();

publicConsentApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

publicConsentApi.post("/", async (c) => {
  const input = consentInputSchema.parse(await readBody(c));
  const { recordCookieConsent } = await import("@/features/privacy/cookie-consent.server");
  // Where the choice was made. The origin is the page's own address and is
  // already gated by the CORS allowlist, so it is not a value a stranger gets
  // to invent on somebody else's page.
  const origin = c.req.header("origin") ?? "";
  let siteHost: string | null = null;
  try {
    siteHost = origin ? new URL(origin).host : null;
  } catch {
    siteHost = null;
  }
  const result = await recordCookieConsent({ ...input, siteHost });
  return c.json({ stored: result.stored });
});

publicConsentApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
