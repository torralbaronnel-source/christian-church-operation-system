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

/** How the console looks. "system" follows the device's own setting. */
export type ThemeMode = "light" | "dark" | "system";

export const themeModes: readonly ThemeMode[] = ["light", "dark", "system"];

export const themeModeLabels: Record<ThemeMode, string> = {
  light: "Light",
  dark: "Dark",
  system: "Match device",
};

/**
 * Presence, shown as a coloured dot on the account card.
 * A volunteer on the sound desk can set "In service" and a pastor can set
 * "In prayer" without anybody having to ask where they are.
 */
export type DutyStatus = "active" | "in_service" | "in_prayer" | "off_duty";

export const dutyStatuses: readonly DutyStatus[] = ["active", "in_service", "in_prayer", "off_duty"];

export const dutyStatusLabels: Record<DutyStatus, string> = {
  active: "Active",
  in_service: "In service",
  in_prayer: "In prayer",
  off_duty: "Off duty",
};

/** The Tailwind colour class that fills the presence dot. */
export const dutyStatusDots: Record<DutyStatus, string> = {
  active: "bg-emerald-500",
  in_service: "bg-sky-500",
  in_prayer: "bg-violet-500",
  off_duty: "bg-muted-foreground/50",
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
  /** Public address of the profile photo; null means "show initials". */
  avatarUrl: string | null;
  density: AccountDensity;
  landingPath: string;
  sidebarCollapsed: boolean;
  clock24h: boolean;
  themeMode: ThemeMode;
  dutyStatus: DutyStatus;
  scannerBeep: boolean;
  lineupAlerts: boolean;
  eventReminders: boolean;
  givingReceipts: boolean;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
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
  themeMode: ThemeMode;
  scannerBeep: boolean;
  lineupAlerts: boolean;
  eventReminders: boolean;
  givingReceipts: boolean;
  emergencyContactName?: string | null | undefined;
  emergencyContactPhone?: string | null | undefined;
};

export const emptyProfile: AccountProfile = {
  id: "owner",
  fullName: "",
  jobTitle: null,
  email: null,
  phone: null,
  churchName: null,
  avatarUrl: null,
  density: "comfortable",
  landingPath: "/",
  sidebarCollapsed: false,
  clock24h: false,
  themeMode: "light",
  dutyStatus: "active",
  scannerBeep: true,
  lineupAlerts: true,
  eventReminders: true,
  givingReceipts: true,
  emergencyContactName: null,
  emergencyContactPhone: null,
};

/** Whether a theme choice asks for the dark palette, given the device setting. */
export function themePrefersDark(mode: ThemeMode, devicePrefersDark: boolean): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return devicePrefersDark;
}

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
  const emergencyPhone = draft.emergencyContactPhone?.trim();
  if (emergencyPhone && emergencyPhone.replace(/\D/g, "").length < 7) {
    return "Enter an emergency contact number with at least 7 digits.";
  }
  const emergencyName = draft.emergencyContactName?.trim();
  if (emergencyName && !emergencyPhone) {
    return "Add a number for your emergency contact so they can be reached.";
  }
  if (emergencyPhone && !emergencyName) {
    return "Add a name for your emergency contact.";
  }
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
    themeMode: draft.themeMode,
    scannerBeep: draft.scannerBeep,
    lineupAlerts: draft.lineupAlerts,
    eventReminders: draft.eventReminders,
    givingReceipts: draft.givingReceipts,
    emergencyContactName: blank(draft.emergencyContactName),
    emergencyContactPhone: blank(draft.emergencyContactPhone),
  };
}

/** What the account card shows; used by the shell and the settings preview. */
export function accountCard(profile: AccountProfile): {
  name: string;
  title: string;
  initials: string;
  avatarUrl: string | null;
} {
  return {
    name: displayName(profile),
    title: displayTitle(profile),
    initials: profileInitials(profile),
    avatarUrl: profile.avatarUrl,
  };
}

// ---------------------------------------------------------------------------
// The church pass.
//
// Every member already carries a permanent number (CCOS-2026-00042) and the
// attendance desk reads exactly that out of a scanned QR code. The pass simply
// shows that same number on a phone, so a member can be checked in on a Sunday
// without carrying anything else.

/** What a member pass shows. A login with no member record has no pass. */
export type AccountPass = {
  memberNo: string;
  fullName: string;
  churchName: string;
  ministry: string | null;
};

/** The exact text placed inside the QR code — the member number itself. */
export function passQrValue(pass: Pick<AccountPass, "memberNo">): string {
  return pass.memberNo;
}

// ---------------------------------------------------------------------------
// Profile pictures.
//
// One folder per church keeps a church's photos together and makes the bucket
// easy to read by hand:
//   COSS profile picture/<church-slug>/<file>
// The rules below are pure, so the picker can refuse a file before it travels.

/** The bucket folder that holds every church's profile pictures. */
export const avatarRootFolder = "COSS profile picture";

/** Photos above this size are refused before they are sent. */
export const avatarMaxBytes = 2 * 1024 * 1024;

export const avatarContentTypes: readonly string[] = ["image/jpeg", "image/png", "image/webp"];

/** The folder a church's photos live in, e.g. "COSS profile picture/gnccc". */
export function avatarFolder(churchSlug: string): string {
  const slug =
    churchSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "unassigned";
  return `${avatarRootFolder}/${slug}`;
}

/** First problem with a chosen photo, or undefined when it may be uploaded. */
export function validateAvatarFile(file: { type?: string | undefined; size: number }): string | undefined {
  const type = (file.type ?? "").toLowerCase();
  if (!avatarContentTypes.includes(type)) return "Choose a PNG, JPG or WebP photo.";
  if (file.size <= 0) return "That file is empty. Choose a photo.";
  if (file.size > avatarMaxBytes) return "Keep the photo under 2 MB.";
  return undefined;
}

/** The image type the first bytes prove, or null when they prove nothing.
 * The browser's word is never trusted: an executable renamed to .jpg is
 * refused here, before it can be stored under a public address. */
export function sniffImageType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a
  )
    return "image/png";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
    return "image/webp";
  return null;
}
