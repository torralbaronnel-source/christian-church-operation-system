import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import {
  staffReplySchema,
  ticketDraftSchema,
  ticketPriorities,
  ticketStatuses,
} from "@/features/support/support-directory";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import { churchOnlyInputSchema as churchInput } from "@/schemas/common.schema";

// The support ticket endpoints, served by the `ccos-api` worker.
//
// Transport only: same input, same guards, same `support.server.ts` functions.
// A church never sees an internal note, because the church endpoints only ever
// call the church helpers — the staff ones are the only path that returns the
// whole thread, and they ask for a platform session first.



export const supportApi = new Hono();

supportApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

supportApi.post("/list", async (c) => {
  const data = churchInput.parse((await readBody(c)) ?? {});
  const access = await requirePortalAccess(data.churchId, "support", "read");
  const { listChurchTickets } = await import("@/features/support/support.server");
  return c.json(await listChurchTickets(access.churchId));
});

supportApi.post("/create", async (c) => {
  const data = churchInput.extend({ draft: ticketDraftSchema }).parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "support", "create");
  const { createChurchTicket } = await import("@/features/support/support.server");
  return c.json(await createChurchTicket(data.draft, access.churchId));
});

supportApi.post("/reply", async (c) => {
  const data = churchInput
    .extend({
      ticketId: z.string().min(1, "Choose the ticket."),
      message: z.string().trim().min(1, "Write your message.").max(4000),
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "support", "write");
  const { replyToOwnTicket } = await import("@/features/support/support.server");
  return c.json(await replyToOwnTicket(data.ticketId, data.message, access.churchId));
});

/** Every ticket on the platform, for the console queue. Platform staff only. */
supportApi.post("/queue", async (c) => {
  const { listAllTickets } = await import("@/features/support/support.server");
  return c.json(await listAllTickets());
});

supportApi.post("/update", async (c) => {
  const data = z
    .object({
      id: z.string().min(1, "Choose the ticket."),
      status: z.enum(ticketStatuses).optional(),
      priority: z.enum(ticketPriorities).optional(),
      assignedStaffId: z.string().nullable().optional(),
    })
    .parse(await readBody(c));
  const { updateTicket } = await import("@/features/support/support.server");
  return c.json(
    await updateTicket(data.id, {
      ...(data.status ? { status: data.status } : {}),
      ...(data.priority ? { priority: data.priority } : {}),
      ...(data.assignedStaffId !== undefined ? { assignedStaffId: data.assignedStaffId } : {}),
    }),
  );
});

supportApi.post("/staff-reply", async (c) => {
  const data = z
    .object({
      id: z.string().min(1, "Choose the ticket."),
      reply: staffReplySchema,
    })
    .parse(await readBody(c));
  const { replyAsStaff } = await import("@/features/support/support.server");
  return c.json(await replyAsStaff(data.id, data.reply.message, data.reply.internal));
});

supportApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
