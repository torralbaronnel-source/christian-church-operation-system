import { Hono } from "hono";
import { z } from "zod";
import { brandingDraftSchema, logoSlotFields } from "@/features/branding/branding-directory";
import { getBranding, saveBranding, uploadBrandImage } from "@/features/branding/branding.server";
import { refusalStatus, messageFor } from "./route-helpers";
import { churchOnlyInputSchema as churchInput } from "@/schemas/common.schema";

// The branding endpoints, served by the `ccos-api` worker.
//
// They are the transport only: the same `branding.server.ts` functions the app
// used to call in-process do the work, and they still derive the church id from
// the session through `requirePortalAccess`. A caller that names another
// church is refused there, not here.

const slots = logoSlotFields.map((field) => field.key);

const uploadInput = churchInput.extend({
  slot: z.enum(slots as [string, ...string[]]),
  fileName: z.string().trim().min(1).max(160),
  contentType: z.string().trim().min(1),
  dataBase64: z.string().min(1),
});

export const brandingApi = new Hono();

brandingApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/** The church's saved brand, or its starter brand when nothing is saved yet. */
brandingApi.post("/read", async (c) => {
  const parsed = churchInput.safeParse(await body(c));
  if (!parsed.success) return c.json({ error: "Invalid church." }, 400);
  return c.json(await getBranding(parsed.data.churchId));
});

/** Save the branding. The draft is validated before a single row is written. */
brandingApi.post("/save", async (c) => {
  const parsed = churchInput.extend({ draft: brandingDraftSchema }).safeParse(await body(c));
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid branding.";
    return c.json({ error: message }, 400);
  }
  return c.json(await saveBranding(parsed.data.churchId, parsed.data.draft));
});

/** Put a brand image in the R2 bucket and return its public address. */
brandingApi.post("/upload", async (c) => {
  const parsed = uploadInput.safeParse(await body(c));
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid upload.";
    return c.json({ error: message }, 400);
  }
  const { churchId, slot, fileName, contentType, dataBase64 } = parsed.data;
  return c.json(await uploadBrandImage(churchId, slot, fileName, contentType, dataBase64));
});

// A refused call still answers with the server's own words, and with a status
// that matches the reason, so the browser shows "Sign in required." rather than
// a generic server error. Nothing is swallowed: the message always travels.
brandingApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});

/**
 * The request body as JSON.
 *
 * A body that is not JSON at all becomes an empty object, so the schema above
 * answers "Invalid …" in its own words instead of crashing on a parse error.
 */
async function body(c: { req: { json: () => Promise<unknown> } }): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return {};
  }
}
