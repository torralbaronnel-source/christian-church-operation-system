// The rules behind every message the platform sends.
//
// Kept free of database and network calls so both halves of the delivery path -
// the request that asks for a message and the queue consumer that sends it -
// agree on the same answers: may this be sent, has it been sent already, when
// should a failure be tried again, and may this person switch it off.

/**
 * A message kind is the unit of policy: it decides whether a person may mute it
 * and whether it also belongs in the in-app inbox.
 *
 * A kind with `preference: null` cannot be muted. Sign-in, password and privacy
 * notices are how somebody keeps control of their own account, so silencing them
 * would take a right away rather than respect a choice.
 */
export type NotificationKind =
  | "welcome"
  | "portal_received"
  | "portal_decision"
  | "password_reset"
  | "credential_handover"
  | "crisis_alert"
  | "breach_notice"
  | "roster_reminder"
  | "event_reminder"
  | "birthday_greeting"
  | "giving_acknowledgement"
  | "general";

export type NotificationPolicy = {
  /** The account switch that mutes this kind, or null when it cannot be muted. */
  preference: "roster" | "events" | "giving" | null;
  /** Whether a short copy also lands in the person's in-app inbox. */
  inApp: boolean;
  /** What the message is for, in one line, for the console and the docs. */
  about: string;
};

export const NOTIFICATION_POLICIES: Record<NotificationKind, NotificationPolicy> = {
  welcome: {
    preference: null,
    inApp: false,
    about: "A church portal is ready and its admin can sign in.",
  },
  portal_received: {
    preference: null,
    inApp: false,
    about: "A church applied for a portal and the application was received.",
  },
  portal_decision: {
    preference: null,
    inApp: false,
    about: "The platform answered an application: provisioned or declined.",
  },
  password_reset: {
    preference: null,
    inApp: false,
    about: "A one-use link to set a new password.",
  },
  credential_handover: {
    preference: null,
    inApp: false,
    about: "A generated first password, handed to the person it belongs to.",
  },
  crisis_alert: {
    preference: null,
    inApp: true,
    about: "A confidential prayer need marked urgent reached the pastors.",
  },
  breach_notice: {
    preference: null,
    inApp: false,
    about: "A privacy incident involving the church's records.",
  },
  roster_reminder: {
    preference: "roster",
    inApp: true,
    about: "A serving assignment is coming up.",
  },
  event_reminder: {
    preference: "events",
    inApp: true,
    about: "An event the person is part of is coming up.",
  },
  birthday_greeting: {
    preference: "events",
    inApp: true,
    about: "A member's birthday today, to the pastors who keep in touch.",
  },
  giving_acknowledgement: {
    preference: "giving",
    inApp: true,
    about: "A gift was recorded in the person's name.",
  },
  general: { preference: null, inApp: true, about: "Anything else worth telling someone." },
};

/** The account column that mutes a kind, or null when it cannot be muted. */
export function preferenceFor(
  kind: string,
): "lineupAlerts" | "eventReminders" | "givingReceipts" | null {
  const policy = NOTIFICATION_POLICIES[kind as NotificationKind];
  if (!policy || policy.preference === null) return null;
  if (policy.preference === "roster") return "lineupAlerts";
  if (policy.preference === "events") return "eventReminders";
  return "givingReceipts";
}

/** Whether a short copy also belongs in the in-app inbox. */
export function alsoInApp(kind: string): boolean {
  return NOTIFICATION_POLICIES[kind as NotificationKind]?.inApp ?? true;
}

/**
 * Apply a person's stored switches.
 *
 * An unknown switch value is treated as on: the columns default to on, and a
 * missing read must not silently swallow a message somebody asked for.
 */
export function allowedByPreferences(
  kind: string,
  preferences: {
    lineupAlerts?: boolean | null | undefined;
    eventReminders?: boolean | null | undefined;
    givingReceipts?: boolean | null | undefined;
  },
): boolean {
  const column = preferenceFor(kind);
  if (column === null) return true;
  const value = preferences[column];
  return value === undefined || value === null ? true : value;
}

/**
 * A key that identifies one message, so a retried request cannot send it twice.
 *
 * Only the parts that make the message unique belong here - who it is for, what
 * it is about, and the thing it refers to. The subject and body stay out, because
 * rewording a template must not produce a second copy.
 */
export function buildDedupeKey(kind: string, parts: (string | number | null | undefined)[]): string {
  const clean = parts
    .map((part) => String(part ?? "").trim().toLowerCase())
    .filter((part) => part !== "")
    .join(":");
  return `${kind}:${clean}`;
}

/** How many tries a message gets before it is left as failed for a human to see. */
export const MAX_DELIVERY_ATTEMPTS = 5;

/** Whether this message may still be tried again. */
export function canAttempt(status: string, attempts: number): boolean {
  if (status === "sent" || status === "skipped") return false;
  return attempts < MAX_DELIVERY_ATTEMPTS;
}

/**
 * When to try a failed delivery again.
 *
 * Widening gaps: a mail outage is usually seconds long, so the first retry is
 * quick, and a provider having a bad hour should not be hammered. Returns null
 * once the tries are used up, which is the point a person should be told.
 */
export function nextAttemptAt(attempts: number, now: Date = new Date()): string | null {
  const minutes = [1, 5, 15, 60, 240][attempts];
  if (minutes === undefined) return null;
  return new Date(now.getTime() + minutes * 60_000).toISOString();
}

/** A due check the retry sweep can make against a stored `scheduled_for`. */
export function isDue(scheduledFor: string | null, now: Date = new Date()): boolean {
  if (!scheduledFor) return true;
  const when = Date.parse(scheduledFor);
  if (Number.isNaN(when)) return true;
  return when <= now.getTime();
}

/**
 * The kinds of work a queue message may carry.
 *
 * Deliberately a short list: a queue that accepts any string becomes a place
 * where a typo disables a real job without anyone noticing.
 */
export const QUEUE_MESSAGE_TYPES = ["notification", "report", "media"] as const;
export type QueueMessageType = (typeof QUEUE_MESSAGE_TYPES)[number];

export type QueueMessage =
  | { type: "notification"; id: string }
  | { type: "report"; churchId: string; report: string; requestedBy?: string }
  | { type: "media"; churchId: string; key: string; action: "index" | "purge" };

/** Whether a message is one this platform will act on. */
export function isQueueMessage(value: unknown): value is QueueMessage {
  if (!value || typeof value !== "object") return false;
  const type = (value as { type?: unknown }).type;
  return typeof type === "string" && (QUEUE_MESSAGE_TYPES as readonly string[]).includes(type);
}
