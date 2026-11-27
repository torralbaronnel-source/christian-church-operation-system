// Shared, frontend-safe rules for Prayer Requests.
//
// Nothing here touches the database or a cookie, so the church screens, the
// public website and the server all read one set of rules. The three walls are
// the heart of it: a request belongs to exactly one of them, and what a person
// is allowed to see on that wall is decided here rather than in a screen.

/** The three walls a request can live on, in the order the tabs show them. */
export const prayerTiers = ["public", "intercessory", "pastoral"] as const;
export type PrayerTier = (typeof prayerTiers)[number];

/** The tab a wall is shown on. `pastors` is the wall's `pastoral` tier. */
export const prayerTabs = ["public", "intercessory", "pastors"] as const;
export type PrayerTab = (typeof prayerTabs)[number];

export type PrayerTierInfo = {
  id: PrayerTier;
  tab: PrayerTab;
  label: string;
  short: string;
  hint: string;
  /** What the submitter is told this wall means. */
  promise: string;
};

export const prayerTierInfo: PrayerTierInfo[] = [
  {
    id: "public",
    tab: "public",
    label: "Public wall",
    short: "Public",
    hint: "Visible to the church and to friends praying online.",
    promise: "The church family and anyone praying online can see and pray for this.",
  },
  {
    id: "intercessory",
    tab: "intercessory",
    label: "Prayer warriors",
    short: "Warriors",
    hint: "Kept within the trusted intercessory team.",
    promise: "Only the prayer warriors team sees this, and they pray by name.",
  },
  {
    id: "pastoral",
    tab: "pastors",
    label: "Pastors only",
    short: "Pastors",
    hint: "Strict pastoral confidence. Elders and clergy only.",
    promise: "Only the pastors and elders see this. It is never shown on the wall.",
  },
];

/** The wall a tab shows. */
export function tierOfTab(tab: PrayerTab): PrayerTier {
  return tab === "pastors" ? "pastoral" : tab;
}

/** The tab a wall is shown on. */
export function tabOfTier(tier: PrayerTier): PrayerTab {
  return tier === "pastoral" ? "pastors" : tier;
}

/** A tab named by a URL, defaulting to the public wall. */
export function tabFromSearch(raw: string | undefined): PrayerTab {
  return (prayerTabs as readonly string[]).includes(raw ?? "") ? (raw as PrayerTab) : "public";
}

/**
 * The permission each wall asks for.
 *
 * The public wall is the module itself, so any member with read access to Prayer
 * Requests may open it. The other two name their own resource, which the
 * permission matrix already lists, so a church can grant the warriors wall
 * without granting the pastors vault.
 */
export function tierGuard(tier: PrayerTier): { resource: string; action: "read" } {
  if (tier === "public") return { resource: "prayer", action: "read" };
  return { resource: tier === "pastoral" ? "prayer.pastoral" : "prayer.intercessory", action: "read" };
}

/** The categories a request can be filed under, with the words a screen shows. */
export const prayerCategories = [
  { id: "healing", label: "Healing & health" },
  { id: "family", label: "Family & marriage" },
  { id: "provision", label: "Work & provision" },
  { id: "spiritual", label: "Faith & growth" },
  { id: "salvation", label: "Salvation of a loved one" },
  { id: "thanksgiving", label: "Thanksgiving" },
  { id: "general", label: "Other need" },
] as const;

export type PrayerCategory = (typeof prayerCategories)[number]["id"];

export function categoryLabel(id: string): string {
  return prayerCategories.find((entry) => entry.id === id)?.label ?? "Other need";
}

export const prayerUrgencies = ["normal", "urgent", "critical"] as const;
export type PrayerUrgency = (typeof prayerUrgencies)[number];

/** `urgent` and `critical` both raise the flag beside a card; `critical` is a crisis. */
export function isUrgent(urgency: string): boolean {
  return urgency === "urgent" || urgency === "critical";
}

export const prayerStatuses = ["active", "answered", "archived"] as const;
export type PrayerStatus = (typeof prayerStatuses)[number];

/** One request as every screen reads it. */
export type PrayerRecord = {
  id: string;
  churchId: string;
  /**
   * The church a shared request came from, for the tag beside a row.
   *
   * Absent on a list that reads one church only, and absent on the warriors and
   * pastors walls, which are never shared: printing a church name when there is
   * only one is noise, not information.
   */
  churchName?: string | undefined;
  personId?: string | undefined;
  memberNo?: string | undefined;
  requesterName: string;
  requesterEmail?: string | undefined;
  requesterPhone?: string | undefined;
  isAnonymous: boolean;
  submissionSource: "landing_page" | "portal";
  title: string;
  description: string;
  category: string;
  confidentiality: PrayerTier;
  urgency: PrayerUrgency;
  status: PrayerStatus;
  isApproved: boolean;
  prayerCount: number;
  praiseReport?: string | undefined;
  answeredAt?: string | undefined;
  assignedPastorId?: string | undefined;
  assignedPastorName?: string | undefined;
  pastoralNotes?: string | undefined;
  createdAt: string;
  updatedAt: string;
  /** True when the person reading has already prayed for this one. */
  prayedByMe?: boolean | undefined;
};

/** The words shown in place of a name on a masked card. */
export const maskedRequesterName = "A church member";

/**
 * The name a reader may see on a given wall.
 *
 * The pastors vault sees the real name, because a crisis needs a person to call
 * and follow up with. The other two walls honour the anonymous tick, which is
 * the promise made to the person who sent it.
 */
export function displayNameFor(record: { requesterName: string; isAnonymous: boolean }, tier: PrayerTier): string {
  if (tier === "pastoral") return record.requesterName;
  return record.isAnonymous ? maskedRequesterName : record.requesterName;
}

/** What the submitter is told before sending, so nobody is surprised later. */
export function tierPromise(tier: PrayerTier): string {
  return prayerTierInfo.find((entry) => entry.id === tier)?.promise ?? "";
}

// ---------------------------------------------------------------------------
// Screening
// ---------------------------------------------------------------------------

/**
 * Words that make a public request wait for a staff member.
 *
 * This is a first pass, not a judge: the row is quarantined and a person reads
 * it, so a mistake costs a delay rather than a wrongly hidden prayer. Only the
 * public wall is screened this way — a crisis note meant for the pastors is
 * never delayed by a word list.
 */
const screeningWords = [
  "idiot",
  "stupid",
  "moron",
  "shut up",
  "scum",
  "trash",
  "kill you",
  "hate you",
  "scammer",
  "fraudster",
  "damn you",
  "go to hell",
];

export type ScreeningVerdict = { approved: boolean; reason?: string };

/** Whether a public request may appear on the wall straight away. */
export function screenPrayerText(text: string): ScreeningVerdict {
  const haystack = ` ${text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ")} `;
  const hit = screeningWords.find((word) => haystack.includes(` ${word} `) || haystack.includes(`${word} `));
  if (!hit) return { approved: true };
  return {
    approved: false,
    reason: "It held a word the wall does not publish, so a staff member reads it first.",
  };
}

// ---------------------------------------------------------------------------
// Counting and grouping
// ---------------------------------------------------------------------------

/** How many requests wait on each tab, for the little numbers beside the tabs. */
export function prayerCounts(records: PrayerRecord[]): Record<PrayerTab, number> {
  const counts: Record<PrayerTab, number> = { public: 0, intercessory: 0, pastors: 0 };
  for (const record of records) counts[tabOfTier(record.confidentiality)] += 1;
  return counts;
}

/** Only the rows of one wall. */
export function requestsOnTab(records: PrayerRecord[], tab: PrayerTab): PrayerRecord[] {
  const tier = tierOfTab(tab);
  return records.filter((record) => record.confidentiality === tier);
}

/**
 * What the public wall may show, and nothing else.
 *
 * A quarantined row and an archived one are excluded here rather than in the
 * screen, so the public website cannot show something a moderator has not
 * cleared even if a page forgets to filter.
 */
export function publicWallRows(records: PrayerRecord[]): PrayerRecord[] {
  return records
    .filter((record) => record.confidentiality === "public" && record.isApproved && record.status !== "archived")
    .map((record) => ({ ...record, requesterName: displayNameFor(record, "public") }));
}

/** Active requests first, then answered ones, newest first inside each group. */
export function sortForTab(records: PrayerRecord[]): PrayerRecord[] {
  const rank = (record: PrayerRecord) => (record.status === "active" ? 0 : record.status === "answered" ? 1 : 2);
  return [...records].sort((a, b) => {
    const byStatus = rank(a) - rank(b);
    if (byStatus !== 0) return byStatus;
    if (isUrgent(a.urgency) !== isUrgent(b.urgency)) return isUrgent(a.urgency) ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

/** The line under the praying-hands button. */
export function agreementLine(count: number): string {
  if (count <= 0) return "Be the first to stand in prayer for this.";
  if (count === 1) return "You and 1 other stood in agreement.";
  return `You and ${count - 1} others stood in agreement.`;
}

// ---------------------------------------------------------------------------
// Scriptures offered beside a card
// ---------------------------------------------------------------------------

export const prayerPromises = [
  {
    reference: "Philippians 4:6-7",
    text: "Do not be anxious about anything, but in every situation, by prayer and petition, with thanksgiving, present your requests to God.",
  },
  {
    reference: "Isaiah 41:10",
    text: "So do not fear, for I am with you; do not be dismayed, for I am your God. I will strengthen you and help you.",
  },
  {
    reference: "Jeremiah 29:11",
    text: "For I know the plans I have for you, plans to prosper you and not to harm you, plans to give you hope and a future.",
  },
  {
    reference: "Psalm 34:17",
    text: "The righteous cry out, and the Lord hears them; he delivers them from all their troubles.",
  },
  {
    reference: "Matthew 11:28",
    text: "Come to me, all you who are weary and burdened, and I will give you rest.",
  },
  {
    reference: "1 Peter 5:7",
    text: "Cast all your anxiety on him because he cares for you.",
  },
] as const;

// ---------------------------------------------------------------------------
// The weekly prayer sheet
// ---------------------------------------------------------------------------

/**
 * The plain text a church prints for its intercessory meeting.
 *
 * Contact details are left out on purpose: this sheet is carried to a prayer
 * meeting and left on a table, so it holds what to pray for and who asked, not
 * how to reach them. A pastors-only request is never on it either.
 */
export function prayerSheetText(records: PrayerRecord[], churchName: string, meetingOn: string): string {
  const active = sortForTab(records).filter((record) => record.status === "active" && record.confidentiality !== "pastoral");
  const lines: string[] = [];
  lines.push(`${churchName} — prayer sheet`);
  lines.push(meetingOn);
  lines.push("");
  if (active.length === 0) {
    lines.push("No requests are waiting. Spend the time in thanksgiving.");
    return lines.join("\n");
  }
  active.forEach((record, index) => {
    const name = displayNameFor(record, record.confidentiality);
    const flag = isUrgent(record.urgency) ? `  [${record.urgency.toUpperCase()}]` : "";
    lines.push(`${index + 1}. ${record.title}${flag}`);
    lines.push(`   ${categoryLabel(record.category)} · asked by ${name}`);
    lines.push(`   ${record.description.replace(/\s+/g, " ").trim()}`);
    if (record.prayerCount > 0) lines.push(`   ${record.prayerCount} have prayed so far.`);
    lines.push("");
  });
  return lines.join("\n").trimEnd();
}
