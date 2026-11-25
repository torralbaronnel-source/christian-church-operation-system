import { Hono } from "hono";
import { z } from "zod";
import { requireDevAccess } from "@/lib/dev-access.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// Church portal requests, served by `ccos-api` in two halves.
//
// `publicRequestsApi` is the only endpoint on the platform a stranger may call:
// it takes an application from the website form. It never returns console data.
// `platformRequestsApi` is the review side, and every route in it asks for a
// platform staff session before it reads or writes anything.

const submitInput = z.object({
  churchName: z.string().trim().min(2, "Church name is required."),
  desiredSlug: z.string().trim().min(1, "The address you would like is required."),
  denominationOrNetwork: z.string().trim().max(120).optional(),
  city: z.string().trim().min(1, "City is required."),
  province: z.string().trim().min(1, "Province is required."),
  requesterFullName: z.string().trim().min(2, "Your full name is required."),
  requesterRole: z.string().trim().min(2, "Your role in the church is required."),
  requesterEmail: z.string().trim().email("Enter a valid email address."),
  requesterPhone: z.string().trim().min(7, "A mobile number is required."),
  approxCongregationSize: z.string().trim().min(1, "Choose your congregation size."),
  currentSystemUsed: z.string().trim().max(160).optional(),
  requestReason: z.string().trim().min(20, "Tell us in a sentence what you need — at least 20 characters."),
  targetLaunchDate: z.string().trim().max(60).optional(),
  priorityModules: z.array(z.string()).max(20).optional(),
  // The honeypot. A person leaves it empty; a bot fills every field it finds.
  website: z.string().optional(),
});

const reviewInput = z.object({
  id: z.string().trim().min(1, "Choose a request."),
  status: z.enum(["pending", "under_review", "approved"]).optional(),
  reviewerNotes: z.string().max(2000).nullable().optional(),
});

const rejectInput = z.object({
  id: z.string().trim().min(1, "Choose a request."),
  reason: z.string().trim().min(3, "Enter why the request is being declined."),
  notify: z.boolean().default(true),
});

const approveInput = z.object({
  id: z.string().trim().min(1, "Choose a request."),
  reviewerNotes: z.string().max(2000).nullable().optional(),
  sendWelcomeEmail: z.boolean().default(true),
});

export const publicRequestsApi = new Hono();

publicRequestsApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/**
 * POST /api/public/portal-requests — a church asks for its own portal.
 *
 * The address the caller is coming from travels with the row, because the rate
 * limit is per address: three applications in ten minutes is a person retyping a
 * form, the tenth is not.
 */
publicRequestsApi.post("/portal-requests", async (c) => {
  const data = submitInput.parse(await readBody(c));
  const { submitPortalRequest } = await import("@/lib/portal-requests.server");
  const forwarded = c.req.header("x-forwarded-for") ?? "";
  const result = await submitPortalRequest(data, {
    ip: c.req.header("cf-connecting-ip") ?? forwarded.split(",")[0]?.trim() ?? "",
    userAgent: c.req.header("user-agent") ?? "",
  });
  if (!result.ok) {
    return c.json({ error: result.error }, refusalStatus(result.error));
  }
  return c.json(result, 201);
});

publicRequestsApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});

export const platformRequestsApi = new Hono();

platformRequestsApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/** POST /api/platform/portal-requests/list — every application, newest first. */
platformRequestsApi.post("/list", async (c) => {
  await requireDevAccess("read");
  const { listPortalRequests } = await import("@/lib/portal-requests.server");
  return c.json(await listPortalRequests());
});

/** POST /api/platform/portal-requests/detail — one application with its trail. */
platformRequestsApi.post("/detail", async (c) => {
  const data = z.object({ id: z.string().trim().min(1, "Choose a request.") }).parse(await readBody(c));
  await requireDevAccess("read");
  const { getPortalRequest } = await import("@/lib/portal-requests.server");
  return c.json(await getPortalRequest(data.id));
});

/** POST /api/platform/portal-requests/review — move it, and record what was written. */
platformRequestsApi.post("/review", async (c) => {
  const data = reviewInput.parse(await readBody(c));
  const staff = await requireDevAccess();
  const { reviewPortalRequest } = await import("@/lib/portal-requests.server");
  return c.json(
    await reviewPortalRequest(data.id, {
      status: data.status,
      reviewerNotes: data.reviewerNotes,
      reviewedBy: staff.id,
    }),
  );
});

/** POST /api/platform/portal-requests/approve — one click, tenant live. */
platformRequestsApi.post("/approve", async (c) => {
  const data = approveInput.parse(await readBody(c));
  const staff = await requireDevAccess();
  const { approvePortalRequest } = await import("@/lib/portal-requests.server");
  const result = await approvePortalRequest(data.id, {
    reviewerNotes: data.reviewerNotes,
    reviewedBy: staff.id,
    sendWelcomeEmail: data.sendWelcomeEmail,
  });
  // A refusal still answers 200 with `ok: false`, like every other console write:
  // the console reads the sentence and shows it instead of handling a status code.
  return c.json(result);
});

/** POST /api/platform/portal-requests/reject — decline, with a reason. */
platformRequestsApi.post("/reject", async (c) => {
  const data = rejectInput.parse(await readBody(c));
  const staff = await requireDevAccess();
  const { rejectPortalRequest } = await import("@/lib/portal-requests.server");
  const result = await rejectPortalRequest(data.id, {
    reason: data.reason,
    notify: data.notify,
    reviewedBy: staff.id,
  });
  return c.json(result);
});

platformRequestsApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
