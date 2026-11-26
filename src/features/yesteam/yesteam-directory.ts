// Which of an event list is still ahead, and which has already happened.
//
// The public YES TEAM page shows upcoming events first and then the photos from
// the ones that are done, so the split has to agree with the church portal: an
// event counts as past on the morning after its own date, never before, because
// the attendance desk can still mark people present on the day itself.
//
// Kept apart from the database and from React so a test can hold each rule to its
// word.

import type { EventRecord } from "@/features/events/events-directory";

/** Today in the church's own calendar, as YYYY-MM-DD. */
export function todayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Is this event still to come? An event today is still to come. */
export function isUpcoming(event: Pick<EventRecord, "eventDate">, today = todayIso()): boolean {
  const date = (event.eventDate ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  return date >= today;
}

/**
 * The two lists the page draws, newest-first for the past.
 *
 * A date that cannot be read is treated as past rather than upcoming: it is
 * better to show an unclear event's photo than to promise a date that may
 * already have gone by.
 */
export function splitEvents<T extends Pick<EventRecord, "eventDate">>(
  events: readonly T[],
  today = todayIso(),
): { upcoming: T[]; past: T[] } {
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const event of events) {
    if (isUpcoming(event, today)) upcoming.push(event);
    else past.push(event);
  }
  upcoming.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
  past.sort((a, b) => b.eventDate.localeCompare(a.eventDate));
  return { upcoming, past };
}

/** A short pill for the date badge: "NOV 15". */
export function dateBadge(eventDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((eventDate ?? "").trim());
  if (!match) return "";
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const month = months[Number(match[2]) - 1];
  if (!month) return "";
  return `${month} ${match[3]}`;
}

/**
 * One plain line of detail under an event's title: the time first, then where.
 *
 * The portal stores start and end as HH:MM, so they are turned into a readable
 * clock time here rather than shown raw.
 */
export function eventDetail(event: Pick<EventRecord, "startsAt" | "endsAt" | "location">): string {
  const start = clockTime(event.startsAt);
  const end = clockTime(event.endsAt);
  const time = start && end ? `${start} – ${end}` : start;
  const place = (event.location ?? "").trim();
  if (time && place) return `${time} · ${place}`;
  return time || place;
}

function clockTime(value: string | undefined): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? "").trim());
  if (!match) return "";
  const hour = Number(match[1]);
  const minute = match[2];
  if (hour < 0 || hour > 23) return "";
  const suffix = hour >= 12 ? "PM" : "AM";
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  return `${shown}:${minute} ${suffix}`;
}

export type SocialLink = {
  /** Short label shown beside the icon. */
  label: string;
  href: string;
};

/**
 * The youth group's own accounts, shown as a bar at the very top of the page.
 *
 * Only the three the ministry gave us are listed. A link is kept only when it is
 * an https address on the platform it names, so a typo cannot turn a button into
 * a dead end or into a link to somewhere else entirely.
 */
export function yesTeamSocials(): SocialLink[] {
  const candidates: SocialLink[] = [
    { label: "Facebook", href: "https://www.facebook.com/JCFBCYesTeam" },
    { label: "Instagram", href: "https://www.instagram.com/jcfbc.yesteam" },
    { label: "TikTok", href: "https://www.tiktok.com/@jcfbc.yesteam" },
  ];
  return candidates.filter((link) => isSocialAddress(link));
}

/** Is this link an https address on the site its label names? */
export function isSocialAddress(link: SocialLink): boolean {
  const hosts: Record<string, string> = {
    Facebook: "facebook.com",
    Instagram: "instagram.com",
    TikTok: "tiktok.com",
  };
  const host = hosts[link.label];
  if (!host) return false;
  try {
    const url = new URL(link.href);
    if (url.protocol !== "https:") return false;
    const name = url.hostname.toLowerCase();
    return name === host || name.endsWith(`.${host}`);
  } catch {
    return false;
  }
}

/**
 * The address the portal's own events page lives at, for the "See all events"
 * button. It points at the church's own address, never at the platform's.
 *
 * A church address is lowercase letters, numbers and single hyphens, so anything
 * else — a stray space, a capital — is removed rather than carried into a link
 * that would not resolve.
 */
export function eventsPortalUrl(slug: string): string {
  const clean = (slug ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (!clean) return "/events";
  return `https://${clean}.coss.life/events`;
}
