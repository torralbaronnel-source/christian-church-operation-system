import { Hono } from "hono";
import { z } from "zod";
import { requireAction, requirePortalAccess } from "@/lib/auth-session.server";
import { tierGuard, tierOfTab, tabFromSearch } from "@/features/prayer/prayer-directory";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// Prayer Requests, served by `ccos-api`.
//
// Two halves. `publicPrayerApi` is reachable by anyone on a church's own website:
// it takes a need, shows the public wall, and counts a guest's prayer. It never
// returns a name the sender asked to hide and never returns another wall.
//
// `prayerApi` is the portal. Every route asks the shared session guard for the
// wall it touches *before* the domain helper runs, and the wall a request lives
// on is read from the database — never taken from the browser.

const churchRef = z.string().min(1).nullish();

const tierSchema = z.enum(["public", "intercessory", "pastoral"]);
const urgencySchema = z.enum(["normal", "urgent", "critical"]);
const emailSchema = z.union([z.string().trim().email("Enter a valid email address."), z.literal("")]).optional();

const submission = {
  title: z.string().trim().min(4, "Give the request a short title.").max(120),
  description: z.string().trim().min(10, "Write at least a sentence about what to pray for.").max(2000),
  category: z.string().trim().max(40).optional(),
  confidentiality: tierSchema.default("public"),
  urgency: urgencySchema.default("normal"),
  isAnonymous: z.boolean().default(false),
  requesterEmail: emailSchema,
  requesterPhone: z.string().trim().max(30).optional(),
  // The honeypot. A person leaves it empty; a bot fills every field it finds.
  website: z.string().optional(),
};

const portalSubmitInput = z.object({
  ...submission,
  churchId: churchRef,
  requesterName: z.string().trim().max(120).optional(),
});

const publicSubmitInput = z.object({
  ...submission,
  slug: z.string().trim().min(1),
  requesterName: z
    .string()
    .trim()
    .min(2, "Your name is required — or tick that you would like to stay anonymous."),
});

/** Whether this reader may let a screened request onto the public wall. */
async function mayModerate(access: {
  churchId: string;
  person: { email: string } | null;
  developer: boolean;
}): Promise<boolean> {
  if (access.developer) return true;
  if (!access.person) return false;
  const decision = await requireAction({
    actorEmail: access.person.email,
    churchId: access.churchId,
    resource: "prayer",
    action: "approve",
  });
  return decision.allowed;
}

/**
 * The church named in a body, read before the schema runs.
 *
 * The guard must be asked first: a stranger should be told to sign in, not told
 * which box they filled in wrongly. That is why the body is read leniently here
 * and validated afterwards.
 */
function churchIdIn(body: unknown): string | null {
  const value = (body as { churchId?: unknown } | null)?.churchId;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export const prayerApi = new Hono();

prayerApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/** POST /api/prayer/list — one wall, gated by that wall's own permission. */
prayerApi.post("/list", async (c) => {
  const data = z.object({ churchId: churchRef, tab: z.string().optional() }).parse((await readBody(c)) ?? {});
  const tab = tabFromSearch(data.tab);
  const guard = tierGuard(tierOfTab(tab));
  const access = await requirePortalAccess(data.churchId, guard.resource, guard.action);
  const { listPrayerTab } = await import("@/features/prayer/prayer.server");
  return c.json(
    await listPrayerTab(access.churchId, tab, {
      viewerPersonId: access.person?.id ?? null,
      canModerate: await mayModerate(access),
    }),
  );
});

/** POST /api/prayer/submit — a signed-in member's request, bound to their record. */
prayerApi.post("/submit", async (c) => {
  const body = await readBody(c);
  const access = await requirePortalAccess(churchIdIn(body), "prayer", "create");
  const data = portalSubmitInput.parse(body);
  // A signed-in member's name comes from their own record, not from the browser.
  const requesterName = (access.person?.fullName ?? data.requesterName ?? "").trim();
  if (!requesterName) throw new Error("Tell us your name, or tick that you would like to stay anonymous.");
  const { createPrayerRequest } = await import("@/features/prayer/prayer.server");
  return c.json(
    await createPrayerRequest(
      access.churchId,
      { ...data, requesterName, requesterEmail: data.requesterEmail || access.person?.email },
      { personId: access.person?.id ?? null },
    ),
  );
});

/** POST /api/prayer/pray — "I prayed for this", once per member. */
prayerApi.post("/pray", async (c) => {
  const body = await readBody(c);
  const access = await requirePortalAccess(churchIdIn(body), "prayer", "read");
  const data = z.object({ churchId: churchRef, id: z.string().trim().min(1, "Choose a request.") }).parse(body);
  const { prayForRequest } = await import("@/features/prayer/prayer.server");
  return c.json(await prayForRequest(access.churchId, data.id, { personId: access.person?.id ?? null }));
});

/** POST /api/prayer/praise — mark a need answered, guarded by its own wall. */
prayerApi.post("/praise", async (c) => {
  const body = await readBody(c);
  const known = await requirePortalAccess(churchIdIn(body), "prayer", "read");
  const data = z
    .object({
      churchId: churchRef,
      id: z.string().trim().min(1, "Choose a request."),
      praiseReport: z.string().trim().min(3, "Write a line about how God answered.").max(2000),
    })
    .parse(body);
  const { prayerTierOf, recordPraiseReport } = await import("@/features/prayer/prayer.server");
  // The wall is read from the database, so a public-only grant cannot mark a
  // pastors' request answered.
  const tier = await prayerTierOf(known.churchId, data.id);
  if (!tier) return c.json({ ok: false, error: "That prayer request was not found." });
  const guard = tierGuard(tier);
  const access = await requirePortalAccess(known.churchId, guard.resource, "write");
  return c.json(
    await recordPraiseReport(access.churchId, data.id, data.praiseReport, {
      actor: access.person?.fullName ?? undefined,
    }),
  );
});

/** POST /api/prayer/approve — let a screened request onto the wall, or hide it. */
prayerApi.post("/approve", async (c) => {
  const body = await readBody(c);
  const access = await requirePortalAccess(churchIdIn(body), "prayer", "approve");
  const data = z
    .object({ churchId: churchRef, id: z.string().trim().min(1, "Choose a request."), approved: z.boolean() })
    .parse(body);
  const { setPrayerApproval } = await import("@/features/prayer/prayer.server");
  return c.json(await setPrayerApproval(access.churchId, data.id, data.approved));
});

/** POST /api/prayer/pastoral-note — the pastors' own note and follow-up owner. */
prayerApi.post("/pastoral-note", async (c) => {
  const body = await readBody(c);
  const access = await requirePortalAccess(churchIdIn(body), "prayer.pastoral", "write");
  const data = z
    .object({
      churchId: churchRef,
      id: z.string().trim().min(1, "Choose a request."),
      notes: z.string().trim().min(3, "Write at least a short note.").max(2000),
      assignedPastorId: z.string().trim().min(1).nullish(),
    })
    .parse(body);
  const { savePrayerPastoralNote } = await import("@/features/prayer/prayer.server");
  return c.json(
    await savePrayerPastoralNote(access.churchId, data.id, {
      notes: data.notes,
      assignedPastorId: data.assignedPastorId,
    }),
  );
});

/** POST /api/prayer/sheet — the weekly sheet the intercessory team carries. */
prayerApi.post("/sheet", async (c) => {
  const body = await readBody(c);
  const access = await requirePortalAccess(churchIdIn(body), "prayer", "export");
  const { churchPrayerSheet } = await import("@/features/prayer/prayer.server");
  return c.json(await churchPrayerSheet(access.churchId));
});

prayerApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});

// ---------------------------------------------------------------------------
// The church's own website
// ---------------------------------------------------------------------------

export const publicPrayerApi = new Hono();

publicPrayerApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/** The address a submission came from: the hourly limit is per address. */
function callerMeta(c: { req: { header: (name: string) => string | undefined } }) {
  const forwarded = c.req.header("x-forwarded-for") ?? "";
  return {
    ip: c.req.header("cf-connecting-ip") ?? forwarded.split(",")[0]?.trim() ?? "",
    userAgent: c.req.header("user-agent") ?? "",
  };
}

/** POST /api/public/churches/:slug/prayer-requests — anyone may send a need. */
publicPrayerApi.post("/:slug/prayer-requests", async (c) => {
  const data = publicSubmitInput.parse({ ...((await readBody(c)) as object), slug: c.req.param("slug") });
  const { submitPublicPrayer } = await import("@/features/prayer/prayer.server");
  const result = await submitPublicPrayer(data.slug, data, callerMeta(c));
  // A refusal here is always about what was sent — a missing name, a held word, a
  // church address that does not exist — so it says which, with the matching status.
  if (!result.ok) return c.json({ error: result.error }, /not found/i.test(result.error) ? 404 : 400);
  return c.json(result, 201);
});

/** POST /api/public/churches/:slug/prayer-wall — the approved wall, names masked. */
publicPrayerApi.post("/:slug/prayer-wall", async (c) => {
  const { publicPrayerWall } = await import("@/features/prayer/prayer.server");
  const result = await publicPrayerWall(c.req.param("slug"));
  if (!result.ok) return c.json({ error: result.error }, 404);
  return c.json(result);
});

/** POST /api/public/churches/:slug/pray — a guest counts once per browser. */
publicPrayerApi.post("/:slug/pray", async (c) => {
  const data = z.object({ id: z.string().trim().min(1, "Choose a request.") }).parse((await readBody(c)) ?? {});
  const { churchIdForSlug, prayForRequest } = await import("@/features/prayer/prayer.server");
  const churchId = await churchIdForSlug(c.req.param("slug"));
  if (!churchId) return c.json({ error: "That church address was not found." }, 404);
  return c.json(await prayForRequest(churchId, data.id, { meta: callerMeta(c) }));
});

publicPrayerApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
