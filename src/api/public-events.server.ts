import { Hono } from "hono";
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches, churchEvents } from "@/lib/schema";
import { splitEvents } from "@/features/yesteam/yesteam-directory";

// The YES TEAM youth page's events, served by `ccos-api`.
//
// This is the public side of the church calendar: a visitor on the youth page
// has no account, so the route reads the church by its address and returns only
// the fields the page already draws — title, date, time, place, the picture, the
// story and the one-line description. It never returns who checked in, how many
// did, or any other record of the church.
//
// The portal's own `loadEvents()` cannot be used here: it resolves the tenant
// through the signed-in session, so a stranger calling it is told to sign in. This
// route reads the same two tables directly instead, and returns nothing beyond
// what is printed on a public web page.

export const publicEventsApi = new Hono();

publicEventsApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/**
 * GET /api/public/churches/:slug/events — the church calendar, split in two.
 *
 * An address that does not exist is a 404 with a plain sentence, because the page
 * has to say something a visitor can read.
 */
publicEventsApi.get("/:slug/events", async (c) => {
  const slug = c.req.param("slug");

  const db = await getDb();
  const [church] = await db
    .select({ id: churches.id })
    .from(churches)
    .where(eq(churches.slug, slug))
    .limit(1);
  if (!church) return c.json({ error: "That church address was not found." }, 404);

  const rows = await db
    .select({
      id: churchEvents.id,
      title: churchEvents.title,
      description: churchEvents.description,
      body: churchEvents.body,
      coverImageUrl: churchEvents.coverImageUrl,
      location: churchEvents.location,
      eventDate: churchEvents.eventDate,
      startsAt: churchEvents.startsAt,
      endsAt: churchEvents.endsAt,
    })
    .from(churchEvents)
    // A retired event is off the public calendar but still in the church's own
    // records, with its attendance intact.
    .where(and(eq(churchEvents.churchId, church.id), isNull(churchEvents.archivedAt)));

  // Today is the visitor's own day, not the worker's: the worker runs in UTC, so
  // a page read at 7 a.m. in Manila would otherwise call today's event past.
  const { upcoming, past } = splitEvents(rows, todayIn(c.req.header("cf-timezone")));

  const shape = (row: (typeof rows)[number]) => ({
    id: row.id,
    title: row.title,
    description: row.description ?? "",
    body: row.body ?? "",
    coverImageUrl: row.coverImageUrl ?? "",
    location: row.location,
    eventDate: row.eventDate,
    startsAt: row.startsAt ?? "",
    endsAt: row.endsAt ?? "",
  });

  return c.json({
    ok: true,
    upcoming: upcoming.slice(0, 3).map(shape),
    past: past.slice(0, 9).map(shape),
    counts: { upcoming: upcoming.length, past: past.length },
  });
});

/**
 * The visitor's own calendar day, as YYYY-MM-DD.
 *
 * The browser sends its timezone; that date is read here. When it cannot be
 * trusted — a missing or unknown zone — the UTC day is used instead, so the page
 * never fails over a header.
 */
function todayIn(timezone: string | undefined): string {
  const fallback = new Date().toISOString().slice(0, 10);
  const zone = (timezone ?? "").split(",")[0]?.trim();
  if (!zone) return fallback;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (!year || !month || !day) return fallback;
    return `${year}-${month}-${day}`;
  } catch {
    return fallback;
  }
}
