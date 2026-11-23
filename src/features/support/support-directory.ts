// Types and pure rules for the IT & support ticket desk.
//
// Same split as the rest of the app: this module is frontend-safe (no database,
// no server imports), so the portal, the console and the tests can all share it.
import { z } from "zod";

export const ticketTypes = ["bug", "feature_request", "question", "access_issue"] as const;
export type TicketType = (typeof ticketTypes)[number];

export const ticketTypeLabels: Record<TicketType, string> = {
  bug: "Bug / Error",
  feature_request: "Feature request",
  question: "Ask for help",
  access_issue: "Access problem",
};

/** The same labels, short enough for a table column. */
export const ticketTypeLabelsShort: Record<TicketType, string> = {
  bug: "Bug",
  feature_request: "Idea",
  question: "Help",
  access_issue: "Access",
};

export const ticketTypeHints: Record<TicketType, string> = {
  bug: "Something is not working as expected.",
  feature_request: "An idea or a new module the church needs.",
  question: "Guidance on settings, roles or devices.",
  access_issue: "A user cannot sign in or reach a screen.",
};

export const ticketPriorities = ["low", "normal", "high", "urgent"] as const;
export type TicketPriority = (typeof ticketPriorities)[number];

export const ticketPriorityLabels: Record<TicketPriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent (blocks Sunday)",
};

export const ticketStatuses = ["open", "in_review", "in_progress", "resolved"] as const;
export type TicketStatus = (typeof ticketStatuses)[number];

export const ticketStatusLabels: Record<TicketStatus, string> = {
  open: "Open",
  in_review: "In review",
  in_progress: "In progress",
  resolved: "Resolved",
};

/** The module a ticket is about. `general` covers anything not listed. */
export const ticketModules = [
  "general",
  "membership",
  "attendance",
  "events",
  "finance",
  "ministries",
  "domains",
  "auth",
] as const;
export type TicketModule = (typeof ticketModules)[number];

export const ticketModuleLabels: Record<TicketModule, string> = {
  general: "General / not sure",
  membership: "Church membership",
  attendance: "Attendance & check-in",
  events: "Events & schedules",
  finance: "Finance",
  ministries: "Ministries",
  domains: "Domain & DNS",
  auth: "Sign in & accounts",
};

export type TicketMessage = {
  id: string;
  ticketId: string;
  senderType: "church_user" | "platform_staff";
  senderName: string;
  message: string;
  /** Internal notes are console-only; the portal never receives them. */
  internal: boolean;
  createdAt: string;
};

export type TicketExtra = { churchName?: string | undefined; assignedStaffName?: string | undefined };

export type TicketRecord = {
  id: string;
  churchId: string;
  churchName?: string | undefined;
  ticketNumber: number;
  title: string;
  description: string;
  type: TicketType;
  module: TicketModule;
  priority: TicketPriority;
  status: TicketStatus;
  createdByName: string;
  createdByEmail: string;
  createdByPersonId?: string | undefined;
  assignedStaffName?: string | undefined;
  assignedStaffId?: string | undefined;
  systemContext?: string | undefined;
  resolvedAt?: string | undefined;
  createdAt: string;
  updatedAt: string;
  messages: TicketMessage[];
};

/** The reference shown everywhere, e.g. `TCK-1042`. */
export function formatTicketNumber(value: number): string {
  return `TCK-${value}`;
}

const oneOf = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values);

export const ticketDraftSchema = z.object({
  title: z.string().trim().min(5, "Give the issue a short title.").max(120),
  description: z.string().trim().min(10, "Describe what happened in a sentence or two.").max(4000),
  type: oneOf(ticketTypes),
  module: oneOf(ticketModules),
  priority: oneOf(ticketPriorities),
  systemContext: z.string().max(600).optional(),
});
export type TicketDraft = z.infer<typeof ticketDraftSchema>;

export const staffReplySchema = z.object({
  message: z.string().trim().min(1, "Write a reply first.").max(4000),
  internal: z.boolean(),
});

/** Does this ticket still need work? Resolved ones are the "done" pile. */
export function isOpenTicket(ticket: { status: TicketStatus }) {
  return ticket.status !== "resolved";
}

/** Priority first, then oldest — the order a support desk actually works in. */
const priorityRank: Record<TicketPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export function sortForTriage<T extends { priority: TicketPriority; createdAt: string }>(tickets: T[]): T[] {
  return [...tickets].sort((a, b) => {
    const byPriority = priorityRank[a.priority] - priorityRank[b.priority];
    if (byPriority !== 0) return byPriority;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

/** Newest first, which is what a church wants to see in its own portal. */
export function sortNewestFirst<T extends { createdAt: string }>(tickets: T[]): T[] {
  return [...tickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Counts for the console KPI row. */
export function ticketCounts(tickets: { status: TicketStatus; priority: TicketPriority; type: TicketType }[]) {
  return {
    urgent: tickets.filter((t) => t.priority === "urgent" && t.status !== "resolved").length,
    open: tickets.filter((t) => t.status === "open").length,
    inProgress: tickets.filter((t) => t.status === "in_progress" || t.status === "in_review").length,
    resolved: tickets.filter((t) => t.status === "resolved").length,
    bugs: tickets.filter((t) => t.type === "bug" && t.status !== "resolved").length,
    ideas: tickets.filter((t) => t.type === "feature_request" && t.status !== "resolved").length,
  };
}

/** Filter the console queue by the search box and the status/type chips. */
export function filterTickets<T extends { ticketNumber: number; title: string; createdByName: string; status: TicketStatus; type: TicketType; priority: TicketPriority; churchName?: string | undefined }>(
  tickets: T[],
  options: { query?: string; status?: TicketStatus | "all"; type?: TicketType | "all"; priority?: TicketPriority | "all" },
): T[] {
  const needle = (options.query ?? "").trim().toLowerCase();
  return tickets.filter((ticket) => {
    if (options.status && options.status !== "all" && ticket.status !== options.status) return false;
    if (options.type && options.type !== "all" && ticket.type !== options.type) return false;
    if (options.priority && options.priority !== "all" && ticket.priority !== options.priority) return false;
    if (!needle) return true;
    return `${formatTicketNumber(ticket.ticketNumber)} ${ticket.ticketNumber} ${ticket.title} ${ticket.createdByName} ${ticket.churchName ?? ""}`
      .toLowerCase()
      .includes(needle);
  });
}

/** First error message for the submit form, or null when the draft is valid. */
export function firstTicketDraftError(draft: Partial<TicketDraft>): string | null {
  const result = ticketDraftSchema.safeParse({
    type: "bug",
    module: "general",
    priority: "normal",
    ...draft,
  });
  if (result.success) return null;
  return result.error.issues[0]?.message ?? "Check the form and try again.";
}
