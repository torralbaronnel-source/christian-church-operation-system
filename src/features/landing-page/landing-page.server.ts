import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churches, churchLandingPages } from "@/lib/schema";
import { missingChurchMessage, otherChurchMessage, resolveTenant } from "@/lib/tenant.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import {
  cleanAnnouncements,
  cleanChannels,
  cleanServices,
  firstLandingError,
  generateStarterLandingPage,
  readAnnouncements,
  readChannels,
  readServices,
  type ChurchLandingPageChange,
  type ChurchLandingPageData,
} from "./landing-page-directory";

// Server-only database work for the church public landing page.
// Every read and write below is scoped to ONE church id, resolved by the shared
// tenant rule, so one church's website can never be assembled from another
// church's record. Never import this from a route/component file.

export type LandingResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

type LandingRow = typeof churchLandingPages.$inferSelect;

function textOf(value: string | null | undefined): string {
  return value?.trim() ?? "";
}

/** Read the stored page, or the starter page when the church has none yet. */
function toData(row: LandingRow | undefined, church: { id: string; name: string; slug: string }): ChurchLandingPageData {
  if (!row) {
    return generateStarterLandingPage({ id: church.id, name: church.name, slug: church.slug });
  }
  return {
    churchId: row.churchId,
    isPublished: row.isPublished === 1,
    hero: {
      badge: textOf(row.heroBadge),
      title: textOf(row.heroTitle),
      subtitle: textOf(row.heroSubtitle),
      imageUrl: textOf(row.heroImageUrl),
      primaryCtaText: textOf(row.heroPrimaryCtaText),
      primaryCtaLink: textOf(row.heroPrimaryCtaLink),
      secondaryCtaText: textOf(row.heroSecondaryCtaText),
      secondaryCtaLink: textOf(row.heroSecondaryCtaLink),
    },
    services: readServices(row.servicesJson),
    announcements: readAnnouncements(row.announcementsJson),
    pastor: {
      name: textOf(row.pastorName),
      title: textOf(row.pastorTitle),
      imageUrl: textOf(row.pastorImageUrl),
      greeting: textOf(row.pastorGreeting),
      message: textOf(row.pastorMessage),
      quote: textOf(row.pastorQuote),
    },
    giving: {
      title: textOf(row.givingTitle),
      verse: textOf(row.givingVerse),
      instructions: textOf(row.givingInstructions),
      channels: readChannels(row.givingChannelsJson),
    },
    contact: {
      campusAddress: textOf(row.campusAddress),
      googleMapsUrl: textOf(row.googleMapsUrl),
      phone: textOf(row.contactPhone),
      email: textOf(row.contactEmail),
      facebookUrl: textOf(row.facebookUrl),
      youtubeUrl: textOf(row.youtubeUrl),
      instagramUrl: textOf(row.instagramUrl),
    },
  };
}

async function landingRow(churchId: string): Promise<LandingRow | undefined> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(churchLandingPages)
    .where(eq(churchLandingPages.churchId, churchId))
    .limit(1);
  return row;
}

/** The page the customizer edits: stored content, or the starter filled with the church's own details. */
export async function getLandingPage(churchId?: string | null): Promise<ChurchLandingPageData> {
  const { church, notFound } = await resolveTenant(churchId);
  if (notFound) throw new Error(otherChurchMessage);
  if (!church) throw new Error(missingChurchMessage);
  return toData(await landingRow(church.id), church);
}

/** Store the page. Lists are cleaned first, so no blank row is ever saved. */
export async function saveLandingPage(
  changes: ChurchLandingPageChange,
  updatedBy: string | null,
  churchId?: string | null,
): Promise<LandingResult<ChurchLandingPageData>> {
  try {
    const { church, notFound } = await resolveTenant(churchId);
    if (notFound) throw new Error(otherChurchMessage);
    if (!church) throw new Error(missingChurchMessage);

    const current = toData(await landingRow(church.id), church);
    const next: ChurchLandingPageData = {
      churchId: church.id,
      isPublished: changes.isPublished ?? current.isPublished,
      hero: { ...current.hero, ...changes.hero },
      services: cleanServices(changes.services ?? current.services),
      announcements: cleanAnnouncements(changes.announcements ?? current.announcements),
      pastor: { ...current.pastor, ...changes.pastor },
      giving: {
        ...current.giving,
        ...changes.giving,
        channels: cleanChannels(changes.giving?.channels ?? current.giving.channels),
      },
      contact: { ...current.contact, ...changes.contact },
    };

    const message = firstLandingError(next);
    if (message) return { ok: false, error: message };

    const db = await getDb();
    const id = `clp_${church.slug.replace(/[^a-z0-9]+/gi, "_")}_01`;
    const values = {
      id,
      churchId: church.id,
      isPublished: next.isPublished ? 1 : 0,
      heroBadge: nullable(next.hero.badge),
      heroTitle: nullable(next.hero.title),
      heroSubtitle: nullable(next.hero.subtitle),
      heroImageUrl: nullable(next.hero.imageUrl),
      heroPrimaryCtaText: nullable(next.hero.primaryCtaText),
      heroPrimaryCtaLink: nullable(next.hero.primaryCtaLink),
      heroSecondaryCtaText: nullable(next.hero.secondaryCtaText),
      heroSecondaryCtaLink: nullable(next.hero.secondaryCtaLink),
      servicesJson: JSON.stringify(next.services),
      announcementsJson: JSON.stringify(next.announcements),
      givingChannelsJson: JSON.stringify(next.giving.channels),
      pastorName: nullable(next.pastor.name),
      pastorTitle: nullable(next.pastor.title),
      pastorImageUrl: nullable(next.pastor.imageUrl),
      pastorGreeting: nullable(next.pastor.greeting),
      pastorMessage: nullable(next.pastor.message),
      pastorQuote: nullable(next.pastor.quote),
      givingTitle: nullable(next.giving.title),
      givingVerse: nullable(next.giving.verse),
      givingInstructions: nullable(next.giving.instructions),
      campusAddress: nullable(next.contact.campusAddress),
      googleMapsUrl: nullable(next.contact.googleMapsUrl),
      contactPhone: nullable(next.contact.phone),
      contactEmail: nullable(next.contact.email),
      facebookUrl: nullable(next.contact.facebookUrl),
      youtubeUrl: nullable(next.contact.youtubeUrl),
      instagramUrl: nullable(next.contact.instagramUrl),
      updatedBy,
      updatedAt: new Date().toISOString(),
    };

    await db
      .insert(churchLandingPages)
      .values(values)
      .onConflictDoUpdate({ target: churchLandingPages.churchId, set: values });

    const saved = await getLandingPage(church.id);
    await writeAudit({
      action: "update",
      entity: "church_landing_page",
      entityId: id,
      churchId: church.id,
      summary: `Updated the public landing page of ${church.name}`,
      after: { published: String(next.isPublished), services: String(next.services.length) },
    }).catch(() => undefined);

    return { ok: true, data: saved };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save the landing page." };
  }
}

function nullable(value: string): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed ? trimmed : null;
}

/**
 * The public page for a visitor who opened a church's own address.
 *
 * Published pages are returned as stored; an unpublished one is withheld, and
 * a church with no page at all gets its starter page. This never exposes a
 * church's portal data — only what the church chose to publish.
 */
export async function publicLandingPage(slug: string): Promise<ChurchLandingPageData | null> {
  const db = await getDb();
  const [church] = await db
    .select({ id: churches.id, name: churches.name, slug: churches.slug, status: churches.status })
    .from(churches)
    .where(eq(churches.slug, slug))
    .limit(1);
  if (!church || church.status !== "active") return null;
  const row = await landingRow(church.id);
  if (row && row.isPublished !== 1) return null;
  return toData(row, church);
}
