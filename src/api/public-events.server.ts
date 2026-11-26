import { Hono } from "hono";
import { churchIdForSlug } from "@/features/prayer/prayer.server";
import { loadEvents } from "@/features/events/events.server";
import { splitEvents } from "@/features/yesteam/yesteam-directory";

// The YES TEAM youth page's events, served by `ccos-api`.
//
// This is the public side of the church calendar: a visitor on the youth page
// has no account, so the route reads the church by its address and returns only
// the fields the page already draws — title, date, time, place, description. It
// never returns who checked in, how many did, or any other record of the church.

export const publicEventsApi = new Hono();

publicEventsApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/**
 * GET /api/public/churches/:slug/events — the church calendar, split in two.
 *
 * An address that does not exist is a 404 with a plain sentence, because the
 * page has to say something a visitor can read.
 */
publicEventsApi.get("/:slug/events", async (c) => {
  const slug = c.req.param("slug");
  const churchId = await churchIdForSlug(slug);
  if (!churchId) return c.json({ error: "That church address was not found." }, 404);

  const snapshot = await loadEvents(churchId);
  const { upcoming, past } = splitEvents(snapshot.events, todayIsoFrom(c.req.header("cf-timezone")));

  const shape = (event: (typeof snapshot.events)[number]) => ({
    id: event.id,
    title: event.title,
    description: event.description ?? "",
    location: event.location,
    eventDate: event.eventDate,
    startsAt: event.startsAt ?? "",
    endsAt: event.endsAt ?? "",
  });

  return c.json({
    ok: true,
    upcoming: upcoming.slice(0, 3).map(shape),
    past: past.slice(0, 9).map(shape),
    counts: { upcoming: upcoming.length, past: past.length },
  });
});

/**
 * The visitor's own calendar day.
 *
 * The worker runs in UTC, so a youth page read at 7 a.m. in Manila would be
 * looking at yesterday and call an event past while it is still today. The
 * visitor's browser sends its timezone; this reads that date, and falls back to
 * UTC when it cannot.
 */
function todayIsoFrom(timezone: string | undefined): string {
  try {
    const zone = (timezone ?? "").split(",")[0]?.trim() || "UTC";
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (!year || !month || !day) return new Date().toISOString().slice(0, 10);
    return `${year}-${month}-${day}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
