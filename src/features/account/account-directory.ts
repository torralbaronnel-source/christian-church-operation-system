// Pure rules for the user account area: what a profile looks like, what counts
// as valid, and the preference options the settings form offers.
//
// Identity (who you are) belongs to WorkOS. This module only owns the display
// details and preferences CCOS stores for the signed-in person, and it never
// touches a password or a token.

export type AccountDensity = "comfortable" | "compact";

export const accountDensities: readonly AccountDensity[] = ["comfortable", "compact"];

export const densityLabels: Record<AccountDensity, string> = {
  comfortable: "Comfortable",
  compact: "Compact",
};

/** Where a person may land after signing in. */
export const landingOptions = [
  { value: "/", label: "Dashboard" },
  { value: "/members", label: "Church Membership" },
  { value: "/events", label: "Schedule an Event" },
  { value: "/attendance", label: "Attendance" },
  { value: "/finance", label: "Finance" },
] as const;

export type AccountProfile = {
  id: string;
  fullName: string;
  jobTitle: string | null;
  email: string | null;
  phone: string | null;
  churchName: string | null;
  density: AccountDensity;
  landingPath: string;
  sidebarCollapsed: boolean;
  clock24h: boolean;
};

export type AccountDraft = {
  fullName: string;
  jobTitle?: string | null | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  churchName?: string | null | undefined;
  density: AccountDensity;
  landingPath: string;
  sidebarCollapsed: boolean;
  clock24h: boolean;
};

export const emptyProfile: AccountProfile = {
  id: "owner",
  fullName: "",
  jobTitle: null,
  email: null,
  phone: null,
  churchName: null,
  density: "comfortable",
  landingPath: "/",
  sidebarCollapsed: false,
  clock24h: false,
};

/** Initials for the avatar, e.g. "Juan Dela Cruz" → "JD". */
export function profileInitials(profile: Pick<AccountProfile, "fullName">): string {
  const parts = profile.fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? "" : "";
  return `${first}${last}`.toUpperCase();
}

/** A name to show in the sidebar; never a blank line. */
export function displayName(profile: Pick<AccountProfile, "fullName">): string {
  const name = profile.fullName.trim();
  return name || "Your account";
}

/** The subtitle under the name in the account card. */
export function displayTitle(profile: Pick<AccountProfile, "jobTitle" | "email">): string {
  const title = profile.jobTitle?.trim();
  if (title) return title;
  return profile.email?.trim() || "Signed in";
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** First problem in a profile draft, or undefined when it may be saved. */
export function validateAccountDraft(draft: AccountDraft): string | undefined {
  if (!draft.fullName.trim()) return "Enter your name so the sidebar can show who is signed in.";
  if (draft.fullName.trim().length > 80) return "Keep your name under 80 characters.";
  const email = draft.email?.trim();
  if (email && !emailPattern.test(email)) return "That email address does not look right — check it and try again.";
  const phone = draft.phone?.trim();
  if (phone && phone.replace(/\D/g, "").length < 7) return "Enter a phone number with at least 7 digits.";
  if (!landingOptions.some((option) => option.value === draft.landingPath)) {
    return "Choose one of the listed start pages.";
  }
  return undefined;
}

/** Trim a validated draft into the shape the database stores. */
export function normalizeAccountDraft(draft: AccountDraft): AccountDraft {
  const blank = (value: string | null | undefined): string | null => {
    const text = value?.trim();
    return text ? text : null;
  };
  return {
    fullName: draft.fullName.trim(),
    jobTitle: blank(draft.jobTitle),
    email: blank(draft.email),
    phone: blank(draft.phone),
    churchName: blank(draft.churchName),
    density: draft.density,
    landingPath: draft.landingPath,
    sidebarCollapsed: draft.sidebarCollapsed,
    clock24h: draft.clock24h,
  };
}

/** What the account card shows; used by the shell and the settings preview. */
export function accountCard(profile: AccountProfile): {
  name: string;
  title: string;
  initials: string;
} {
  return {
    name: displayName(profile),
    title: displayTitle(profile),
    initials: profileInitials(profile),
  };
}
