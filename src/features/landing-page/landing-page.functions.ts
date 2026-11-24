import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import { getLandingPage, saveLandingPage, type LandingResult } from "./landing-page.server";
import type { ChurchLandingPageData, ChurchLandingPageChange } from "./landing-page-directory";

// Client-callable server functions for the Landing Page Studio.
// They only validate the input shape; the tenant scoping and the permission
// check live in landing-page.server.ts and the shared portal guard, so a hidden
// button can never edit another church's website.

const churchInput = z.object({ churchId: z.string().optional() });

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

export const getLandingPageFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.parse(data ?? {}))
  .handler(async ({ data }): Promise<ChurchLandingPageData> => {
    const access = await requirePortalAccess(data.churchId, "landing-page", "read");
    return getLandingPage(access.churchId);
  });

export const saveLandingPageFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput.extend({ changes: changeSchema }).parse(data),
  )
  .handler(async ({ data }): Promise<LandingResult<ChurchLandingPageData>> => {
    const access = await requirePortalAccess(data.churchId, "landing-page", "write");
    return saveLandingPage(data.changes as ChurchLandingPageChange, access.person?.id ?? null, access.churchId);
  });
