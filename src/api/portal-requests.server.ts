import { Hono } from "hono";
import { z } from "zod";
import { requireDevAccess } from "@/lib/dev-access.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import {
  portalRequestApproveSchema,
  portalRequestIdSchema,
  portalRequestRejectSchema,
  portalRequestReviewSchema,
  portalRequestSubmitSchema,
} from "@/schemas/portal-requests.schema";

// Church portal requests, served by `ccos-api` in two halves.
//
// `publicRequestsApi` is the only endpoint on the platform a stranger may call:
// it takes an application from the website form. It never returns console data.
// `platformRequestsApi` is the review side, and every route in it asks for a
// platform staff session before it reads or writes anything.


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
  const data = portalRequestSubmitSchema.parse(await readBody(c));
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
  const data = portalRequestIdSchema.parse(await readBody(c));
  await requireDevAccess("read");
  const { getPortalRequest } = await import("@/lib/portal-requests.server");
  return c.json(await getPortalRequest(data.id));
});

/** POST /api/platform/portal-requests/review — move it, and record what was written. */
platformRequestsApi.post("/review", async (c) => {
  const data = portalRequestReviewSchema.parse(await readBody(c));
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
  const data = portalRequestApproveSchema.parse(await readBody(c));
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
  const data = portalRequestRejectSchema.parse(await readBody(c));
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
