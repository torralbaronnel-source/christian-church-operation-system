import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import {
  createChurchTicket,
  listAllTickets,
  listChurchTickets,
  replyAsStaff,
  replyToOwnTicket,
  updateTicket,
  type SupportResult,
} from "./support.server";
import {
  staffReplySchema,
  ticketDraftSchema,
  ticketPriorities,
  ticketStatuses,
  type TicketRecord,
} from "./support-directory";

// Client-callable server functions for the ticket desk.
//
// Shape validation lives here; tenancy and permissions live in
// support.server.ts and in the shared portal guard. A church function NEVER
// returns an internal note — the console helper is the only one that does.

const churchInput = z.object({ churchId: z.string().optional() });

export const listChurchTicketsFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.parse(data ?? {}))
  .handler(async ({ data }): Promise<TicketRecord[]> => {
    const access = await requirePortalAccess(data.churchId, "settings", "read");
    return listChurchTickets(access.churchId);
  });

export const createChurchTicketFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput.extend({ draft: ticketDraftSchema }).parse(data),
  )
  .handler(async ({ data }): Promise<SupportResult<TicketRecord>> => {
    const access = await requirePortalAccess(data.churchId, "settings", "read");
    return createChurchTicket(data.draft, access.churchId);
  });

export const replyToOwnTicketFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput
      .extend({ ticketId: z.string().min(1), message: z.string().trim().min(1).max(4000) })
      .parse(data),
  )
  .handler(async ({ data }): Promise<SupportResult<TicketRecord>> => {
    const access = await requirePortalAccess(data.churchId, "settings", "write");
    return replyToOwnTicket(data.ticketId, data.message, access.churchId);
  });

export const listAllTicketsFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({}).parse(data ?? {}))
  .handler(async (): Promise<TicketRecord[]> => listAllTickets());

export const updateTicketFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        status: z.enum(ticketStatuses).optional(),
        priority: z.enum(ticketPriorities).optional(),
        assignedStaffId: z.string().nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<SupportResult<TicketRecord>> =>
    updateTicket(data.id, {
      ...(data.status ? { status: data.status } : {}),
      ...(data.priority ? { priority: data.priority } : {}),
      ...(data.assignedStaffId !== undefined ? { assignedStaffId: data.assignedStaffId } : {}),
    }),
  );

export const replyAsStaffFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().min(1), reply: staffReplySchema }).parse(data),
  )
  .handler(async ({ data }): Promise<SupportResult<TicketRecord>> =>
    replyAsStaff(data.id, data.reply.message, data.reply.internal),
  );
