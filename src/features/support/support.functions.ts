import { apiRequest } from "@/lib/api-client";
import type { SupportResult } from "./support.server";
import type { TicketDraft, TicketRecord } from "./support-directory";

// Client-callable functions for the ticket desk, travelling to `ccos-api`.
//
// The exported names, argument shapes and return types are unchanged, so the
// portal page and the console panel needed no edit. A church request only ever
// calls the church endpoints; the staff ones have their own routes, and only
// those ever return an internal note.

type ChurchRef = { churchId?: string | null | undefined };

export const listChurchTicketsFn = (input?: { data?: ChurchRef }) =>
  apiRequest<TicketRecord[]>("/api/support/list", { method: "POST", body: input?.data ?? {} });

export const createChurchTicketFn = (input: {
  data: { draft: TicketDraft; churchId?: string | null | undefined };
}) =>
  apiRequest<SupportResult<TicketRecord>>("/api/support/create", {
    method: "POST",
    body: input.data,
  });

export const replyToOwnTicketFn = (input: {
  data: { ticketId: string; message: string; churchId?: string | null | undefined };
}) =>
  apiRequest<SupportResult<TicketRecord>>("/api/support/reply", {
    method: "POST",
    body: input.data,
  });

export const listAllTicketsFn = (_input?: { data?: Record<string, never> }) =>
  apiRequest<TicketRecord[]>("/api/support/queue", { method: "POST", body: {} });

export const updateTicketFn = (input: {
  data: {
    id: string;
    status?: TicketRecord["status"] | undefined;
    priority?: TicketRecord["priority"] | undefined;
    assignedStaffId?: string | null | undefined;
  };
}) =>
  apiRequest<SupportResult<TicketRecord>>("/api/support/update", {
    method: "POST",
    body: input.data,
  });

export const replyAsStaffFn = (input: {
  data: { id: string; reply: { message: string; internal: boolean } };
}) =>
  apiRequest<SupportResult<TicketRecord>>("/api/support/staff-reply", {
    method: "POST",
    body: input.data,
  });
