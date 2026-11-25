import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import type { ChurchLandingPageChange } from "@/features/landing-page/landing-page-directory";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import { churchOnlyInputSchema as churchInput } from "@/schemas/common.schema";

// The church website (landing page) endpoints, served by `ccos-api`.
//
// Transport only: the tenant scoping and the `landing-page` permission check
// still live in `landing-page.server.ts` and the shared portal guard, so a
// hidden button still cannot edit another church's website.



const text = z.string().max(2000).optional();
const listId = z.string().max(64).optional();

const serviceSchema = z.object({
  id: listId,
  name: z.string().trim().min(1, "Every service time needs a name.").max(120),
  day: text,
  time: text,
  venue: text,
  description: text,
});

const announcementSchema = z.object({
  id: listId,
  title: z.string().trim().min(1, "Every announcement needs a title.").max(160),
  category: text,
  body: text,
  date: text,
  pinned: z.boolean().optional(),
  active: z.boolean().optional(),
  actionLabel: text,
  actionUrl: text,
});

const channelSchema = z.object({
  id: listId,
  provider: z.string().trim().min(1, "Every giving channel needs a provider.").max(120),
  accountName: text,
  accountNumber: text,
  instructions: text,
});

const changeSchema = z.object({
  isPublished: z.boolean().optional(),
  hero: z
    .object({
      badge: text,
      title: text,
      subtitle: text,
      imageUrl: text,
      primaryCtaText: text,
      primaryCtaLink: text,
      secondaryCtaText: text,
      secondaryCtaLink: text,
    })
    .partial()
    .optional(),
  services: z.array(serviceSchema).max(30).optional(),
  announcements: z.array(announcementSchema).max(50).optional(),
  pastor: z
    .object({
      name: text,
      title: text,
      imageUrl: text,
      greeting: text,
      message: text,
      quote: text,
    })
    .partial()
    .optional(),
  giving: z
    .object({
      title: text,
      verse: text,
      instructions: text,
      channels: z.array(channelSchema).max(20).optional(),
    })
    .partial()
    .optional(),
  contact: z
    .object({
      campusAddress: text,
      googleMapsUrl: text,
      phone: text,
      email: text,
      facebookUrl: text,
      youtubeUrl: text,
      instagramUrl: text,
    })
    .partial()
    .optional(),
});

export const landingPageApi = new Hono();

landingPageApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

landingPageApi.post("/read", async (c) => {
  const data = churchInput.parse((await readBody(c)) ?? {});
  const access = await requirePortalAccess(data.churchId, "landing-page", "read");
  const { getLandingPage } = await import("@/features/landing-page/landing-page.server");
  return c.json(await getLandingPage(access.churchId));
});

landingPageApi.post("/save", async (c) => {
  const data = churchInput.extend({ changes: changeSchema }).parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "landing-page", "write");
  const { saveLandingPage } = await import("@/features/landing-page/landing-page.server");
  return c.json(
    await saveLandingPage(
      data.changes as ChurchLandingPageChange,
      access.person?.id ?? null,
      access.churchId,
    ),
  );
});

landingPageApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
