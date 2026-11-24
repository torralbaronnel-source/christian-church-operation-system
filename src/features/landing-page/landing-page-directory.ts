// The shape of a church's public landing page, plus the starter content every
// church begins with.
//
// Same pattern as the other *-directory.ts modules: pure types and helpers that
// never touch the database, so the customizer form and the public page can both
// import them.

export type LandingService = {
  id: string;
  name: string;
  day: string;
  time: string;
  venue: string;
  description: string;
};

export type LandingAnnouncement = {
  id: string;
  title: string;
  category: string;
  body: string;
  date: string;
  pinned: boolean;
  active: boolean;
  actionLabel: string;
  actionUrl: string;
};

export type LandingGivingChannel = {
  id: string;
  provider: string;
  accountName: string;
  accountNumber: string;
  instructions: string;
};

export type ChurchLandingPageData = {
  churchId: string;
  isPublished: boolean;
  hero: {
    badge: string;
    title: string;
    subtitle: string;
    imageUrl: string;
    primaryCtaText: string;
    primaryCtaLink: string;
    secondaryCtaText: string;
    secondaryCtaLink: string;
  };
  services: LandingService[];
  announcements: LandingAnnouncement[];
  pastor: {
    name: string;
    title: string;
    imageUrl: string;
    greeting: string;
    message: string;
    quote: string;
  };
  giving: {
    title: string;
    verse: string;
    instructions: string;
    channels: LandingGivingChannel[];
  };
  contact: {
    campusAddress: string;
    googleMapsUrl: string;
    phone: string;
    email: string;
    facebookUrl: string;
    youtubeUrl: string;
    instagramUrl: string;
  };
};

/** What the customizer can change; every field optional so a patch is small. */
export type ChurchLandingPageChange = Partial<Omit<ChurchLandingPageData, "churchId">>;

const BLANK = {
  badge: "",
  heroTitle: "",
  subtitle: "",
  image: "",
  primaryText: "",
  primaryLink: "",
  secondaryText: "",
  secondaryLink: "",
};

/**
 * The starter page for a church that has never opened the customizer.
 *
 * It is deliberately plain: the church's own name and colours, and one service
 * time so the page reads as a real page rather than an empty template. Nothing
 * here invents an address, a bank account or a pastor's name — those would be
 * wrong for most churches and read as fact once published.
 */
export function generateStarterLandingPage(church: {
  id: string;
  name: string;
  slug: string;
  campusAddress?: string | null;
  contactPhone?: string | null;
  welcomeMessage?: string | null;
}): ChurchLandingPageData {
  return {
    churchId: church.id,
    isPublished: true,
    hero: {
      badge: "Welcome home",
      title: `Welcome to ${church.name}`,
      subtitle:
        church.welcomeMessage?.trim() ||
        "A Christ-centered family devoted to worshipping God, loving people, and making disciples.",
      imageUrl: BLANK.image,
      primaryCtaText: "Join us this Sunday",
      primaryCtaLink: "#services",
      secondaryCtaText: "See our announcements",
      secondaryCtaLink: "#announcements",
    },
    services: [
      {
        id: "svc_01",
        name: "Sunday Worship Service",
        day: "Sunday",
        time: "9:00 AM",
        venue: "Main Sanctuary",
        description: "Praise, prayer, and verse-by-verse preaching of the Word.",
      },
    ],
    announcements: [],
    pastor: {
      name: "",
      title: "",
      imageUrl: BLANK.image,
      greeting: "",
      message: "",
      quote: "",
    },
    giving: {
      title: "Giving & stewardship",
      verse:
        "Each of you should give what you have decided in your heart to give — 2 Corinthians 9:7",
      instructions: "",
      channels: [],
    },
    contact: {
      campusAddress: church.campusAddress?.trim() ?? "",
      googleMapsUrl: "",
      phone: church.contactPhone?.trim() ?? "",
      email: "",
      facebookUrl: "",
      youtubeUrl: "",
      instagramUrl: "",
    },
  };
}

/** A blank editor state for the demo church, which starts from nothing. */
export function emptyLandingPage(churchId: string, churchName: string): ChurchLandingPageData {
  return generateStarterLandingPage({ id: churchId, name: churchName || "Your church", slug: "demo" });
}

/** Read a stored JSON list, dropping rows that are not objects. */
export function parseList<T>(raw: unknown, shape: (row: Record<string, unknown>) => T): T[] {
  const value = typeof raw === "string" ? safeJson(raw) : raw;
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (entry && typeof entry === "object" ? shape(entry as Record<string, unknown>) : null))
    .filter((entry): entry is T => entry !== null);
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function bool(value: unknown): boolean {
  return value === true || value === "true" || value === 1;
}

/** One service time, cleaned: a row without a name is dropped, not half shown. */
function toService(row: Record<string, unknown>, position: number): LandingService | null {
  const name = str(row["name"]);
  if (!name) return null;
  return {
    id: str(row["id"]) || `svc_${String(position + 1).padStart(2, "0")}`,
    name,
    day: str(row["day"]),
    time: str(row["time"]),
    venue: str(row["venue"]),
    description: str(row["description"]),
  };
}

function toAnnouncement(row: Record<string, unknown>, position: number): LandingAnnouncement | null {
  const title = str(row["title"]);
  if (!title) return null;
  return {
    id: str(row["id"]) || `anc_${String(position + 1).padStart(2, "0")}`,
    title,
    category: str(row["category"]),
    body: str(row["body"]),
    date: str(row["date"]),
    pinned: bool(row["pinned"]),
    active: row["active"] === undefined ? true : bool(row["active"]),
    actionLabel: str(row["actionLabel"]),
    actionUrl: str(row["actionUrl"]),
  };
}

function toChannel(row: Record<string, unknown>, position: number): LandingGivingChannel | null {
  const provider = str(row["provider"]);
  if (!provider) return null;
  return {
    id: str(row["id"]) || `give_${String(position + 1).padStart(2, "0")}`,
    provider,
    accountName: str(row["accountName"]),
    accountNumber: str(row["accountNumber"]),
    instructions: str(row["instructions"]),
  };
}

/** Clean a list before it is stored, so no empty row reaches the database. */
export function cleanServices(list: LandingService[]): LandingService[] {
  return list
    .map((entry, index) => toService(entry as unknown as Record<string, unknown>, index))
    .filter((entry): entry is LandingService => entry !== null);
}

export function cleanAnnouncements(list: LandingAnnouncement[]): LandingAnnouncement[] {
  return list
    .map((entry, index) => toAnnouncement(entry as unknown as Record<string, unknown>, index))
    .filter((entry): entry is LandingAnnouncement => entry !== null);
}

export function cleanChannels(list: LandingGivingChannel[]): LandingGivingChannel[] {
  return list
    .map((entry, index) => toChannel(entry as unknown as Record<string, unknown>, index))
    .filter((entry): entry is LandingGivingChannel => entry !== null);
}

export const readServices = (raw: unknown) => parseList(raw, (row) => toService(row, 0) as LandingService);
export const readAnnouncements = (raw: unknown) =>
  parseList(raw, (row) => toAnnouncement(row, 0) as LandingAnnouncement);
export const readChannels = (raw: unknown) =>
  parseList(raw, (row) => toChannel(row, 0) as LandingGivingChannel);

/** The announcements a visitor is allowed to see: active ones, pinned first. */
export function publicAnnouncements(list: LandingAnnouncement[]): LandingAnnouncement[] {
  return list
    .filter((entry) => entry.active)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date));
}

/** A page is worth publishing when it has at least one service time to show. */
export function firstLandingError(page: Pick<ChurchLandingPageData, "hero" | "services">): string | undefined {
  if (!page.hero.title.trim()) return "The hero title is required.";
  if (page.hero.title.trim().length > 140) return "The hero title is too long (140 characters max).";
  if (page.hero.subtitle.trim().length > 400) return "The hero subtitle is too long (400 characters max).";
  if (page.services.length === 0) return "Add at least one service time before publishing.";
  return undefined;
}
