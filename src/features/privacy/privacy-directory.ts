// Data privacy rules that both the browser and the server read.
//
// Nothing here touches the database or the network, so a screen can show exactly
// the same masking rule the API applies. That matters: if the two ever disagree,
// the screen becomes a promise the server does not keep.

/** The five things a church asks a person to agree to, kept apart on purpose. */
export const consentTypes = [
  {
    id: "membership_onboarding",
    label: "Membership record",
    description: "Your name, contact details and household, kept so the church can care for you.",
  },
  {
    id: "directory_listing",
    label: "Church directory",
    description: "Showing your name and photo to other members in the church directory.",
  },
  {
    id: "media_release",
    label: "Photos and video",
    description: "Using your photo or video from services and events on the church's page.",
  },
  {
    id: "broadcast_sms",
    label: "Text announcements",
    description: "Sending you service reminders and announcements by text message.",
  },
  {
    id: "qr_checkin",
    label: "Check-in records",
    description: "Recording your attendance at services, events and children's ministry.",
  },
  {
    id: "prayer_wall",
    label: "Prayer requests",
    description: "Keeping a prayer need you sent, and showing it wherever you chose to share it.",
  },
] as const;

export type ConsentType = (typeof consentTypes)[number]["id"];
export const consentTypeIds = consentTypes.map((type) => type.id) as ConsentType[];

export function isConsentType(value: string): value is ConsentType {
  return (consentTypeIds as string[]).includes(value);
}

/** Where a consent was captured. A paper form signed in the office is still proof. */
export const consentChannels = ["web_portal", "kiosk", "paper_signed", "admin_entry"] as const;
export type ConsentChannel = (typeof consentChannels)[number];

/**
 * The sentence a person is shown before they tick the box, per RA 10173 s.12.
 *
 * It names the church as the controller, says what the data is for, and states
 * the rights that follow — a notice that only says "we collect your data" is not
 * informed consent.
 */
export function privacyNotice(churchName: string): string {
  const church = churchName.trim() || "this church";
  return `I consent to ${church} collecting and processing my personal data for ministry, pastoral care and fellowship in accordance with the Philippine Data Privacy Act (RA 10173). I understand I can review, correct, or ask for my data to be erased at any time.`;
}

/** The short notice shown on a public form, where no membership exists yet. */
export function guestPrivacyNotice(churchName: string): string {
  const church = churchName.trim() || "this church";
  return `The details you send go to ${church} and are used only to respond to what you sent. Ask ${church} at any time to correct or erase them.`;
}

/**
 * `+63 917 123 4567` becomes `6391-***-4567`, so a number is recognisable to the
 * person who already knows it but cannot be harvested or guessed.
 *
 * Anything shorter than a real Philippine mobile number is hidden outright: in a
 * seven-digit number, a four-digit prefix and suffix is most of the number.
 */
export function maskPhone(phone: string | null | undefined): string | null {
  const value = (phone ?? "").trim();
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length < 10) return "***";
  return `${digits.slice(0, 4)}-***-${digits.slice(-4)}`;
}

/** `joy@gmail.com` becomes `j****@gmail.com`. A short address keeps one letter and no more. */
export function maskEmail(email: string | null | undefined): string | null {
  const value = (email ?? "").trim();
  if (!value) return null;
  const at = value.lastIndexOf("@");
  if (at < 1) return "***";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  return `${local.slice(0, 1)}${"*".repeat(Math.max(1, Math.min(5, local.length - 1)))}@${domain}`;
}

/**
 * True when a contact value the server sent carries no recoverable detail.
 *
 * The screen uses this to decide between a link and plain text: an empty or
 * masked value gets no `tel:` or `mailto:`, because dialling `0917-***-4567`
 * would reach a stranger.
 */
export function isMaskedContact(value: string | null | undefined): boolean {
  const text = (value ?? "").trim();
  if (!text) return true;
  return text.includes("***") || text.includes("*@");
}

/**
 * The seats whose **default** grant holds the Confidential permission on the
 * member register, so they read a phone number unmasked.
 *
 * This is the seed, not the authority. The live decision is the Confidential
 * permission (`membership` × `view-confidential`) resolved per person and per
 * church, which is why a church can hand it to its own secretariat or take it
 * away from a seat that should not hold it. Keep this list in step with
 * `defaultRoleDefinitions`: `privacy-compliance.test.ts` pins the answers so a
 * silent drift between the two shows up as a failure rather than a leak.
 *
 * RA 10173 draws the line here rather than at "can open the member list": a
 * department head needs the roster, but not fifty phone numbers they could carry
 * home in a pocket.
 */
const defaultUnmaskedContactRoles = new Set(["church-admin", "senior-pastor", "associate-pastor"]);

export function mayReadUnmaskedContacts(roleSlug: string | null | undefined): boolean {
  return defaultUnmaskedContactRoles.has((roleSlug ?? "").trim().toLowerCase());
}

/**
 * The three visibility tiers, decided by the Confidential permission.
 *
 * Contact details and demographics both hang on `membership` ×
 * `view-confidential` — the column Access labels **Confidential** — so masking
 * follows a grant an admin can change, never a job title spelled out in code.
 * The pastoral log stays a separate, narrower grant: holding Confidential over
 * the register is not the same as being trusted with what a person told a pastor.
 *
 * Both callers pass what the permission engine answered, so this stays a pure
 * mapping and no branch here can grant more than it was told.
 */
export function capabilitiesFromPermissions(input: {
  /** `membership` × `view-confidential`. */
  confidential: boolean;
  /** `membership.pastoral-notes` × `view-confidential`, never implied by the above. */
  pastoral: boolean;
}): RedactCapabilities {
  return {
    contacts: input.confidential,
    demographics: input.confidential,
    pastoral: input.pastoral,
  };
}

/**
 * What platform staff may see in a church's member directory.
 *
 * A platform session carries a platform role slug (`platform-owner`), which is not
 * one of the church seats above — so an operator who signed in through the console
 * and then opened a church portal was shown masked numbers on their own platform.
 * Platform staff already hold read access to every tenant's records through the
 * console, so masking them protects nobody and only costs them the one thing they
 * need: the real number to ring about a broken church. Every tier is unmasked here;
 * the sharp boundary stays where it belongs, between church seats.
 */
const unmaskedPlatformRoles = new Set(["owner", "admin", "moderator"]);

export function platformCapabilities(platformRole: string | null | undefined): RedactCapabilities {
  if (unmaskedPlatformRoles.has((platformRole ?? "").trim().toLowerCase())) {
    return { contacts: true, demographics: true, pastoral: true };
  }
  // An unrecognised tier reads nothing raw: a missing field is not a promotion.
  return { contacts: false, demographics: false, pastoral: false };
}

/** Money a viewer may not read, in the currency sign the church already prints. */
export function maskAmount(): string {
  return "₱ ***.**";
}

/** A member record as one viewer is allowed to see it. */
export type RedactableMember = {
  phone?: string | null;
  email?: string | null;
  homeAddress?: string | null;
  emergencyContact?: string | null;
  emergencyPhone?: string | null;
  birthday?: string | null;
  civilStatus?: string | null;
  familyNotes?: string | null;
  socialMedia?: string | null;
  pastoralNotes?: string | null;
};

export type RedactCapabilities = {
  /** Contact details: staff and assigned leaders hold this. */
  contacts: boolean;
  /** Birthdays, civil status, family notes: church admins and the secretariat. */
  demographics: boolean;
  /** The confidential pastoral log: ordained pastors and designated elders. */
  pastoral: boolean;
};

/** Everything the public directory shows, and nothing else. */
export const directoryVisibleFields = [
  "firstName",
  "lastName",
  "title",
  "avatarUrl",
  "ministry",
  "status",
] as const;

/**
 * Apply the visibility tiers to one member record.
 *
 * A hidden field is blanked or masked, never simply omitted: the screen keeps its
 * shape, and a reader can tell that something exists but is not theirs to see.
 */
export function redactMemberForViewer<T extends RedactableMember>(
  member: T,
  capabilities: RedactCapabilities,
): T {
  const next: T = { ...member };
  if (!capabilities.contacts) {
    next.phone = maskPhone(member.phone);
    next.email = maskEmail(member.email);
    next.homeAddress = null;
    next.socialMedia = null;
    next.emergencyPhone = maskPhone(member.emergencyPhone);
  }
  if (!capabilities.demographics) {
    next.birthday = null;
    next.civilStatus = null;
    next.familyNotes = null;
    next.emergencyContact = null;
  }
  if (!capabilities.pastoral) {
    // The field is dropped rather than blanked, so a confidential note never
    // leaves the server at all — a mask still travels over the wire.
    const { pastoralNotes: _confidential, ...rest } = next;
    return rest as T;
  }
  return next;
}

/**
 * How long each kind of record may sit untouched before it is archived or
 * anonymised (RA 10173 s.11[e] — no keeping data without a lawful need).
 *
 * `months: null` means it stays: an active member's record is the whole point of
 * the roll, and a financial ledger is kept for the statutory audit period.
 */
export const retentionRules = [
  {
    id: "inactive_members",
    label: "Members marked inactive",
    months: 24,
    action: "Archive from active lists and search; the roll number is kept.",
  },
  {
    id: "visitor_checkins",
    label: "Visitor check-in names",
    months: 12,
    action: "Clear the visitor's name from old check-ins; the count stays.",
  },
  {
    id: "prayer_public",
    label: "Public prayer needs that were answered",
    months: 12,
    action: "Archive answered public needs, keeping the praise report.",
  },
  {
    id: "financial_records",
    label: "Giving and expense records",
    months: 84,
    action: "Kept for the seven-year audit period, then archived.",
  },
  {
    id: "active_members",
    label: "Active member records",
    months: null,
    action: "Kept while the person is a member.",
  },
] as const;

export type RetentionRuleId = (typeof retentionRules)[number]["id"];

/** What a person may ask the church to do with their record. */
export const dataRequestTypes = [
  {
    id: "correction",
    label: "Correct my details",
    description: "A wrong name, number, address or civil status, fixed after review.",
  },
  {
    id: "erasure",
    label: "Erase my personal data",
    description: "Your name and contact details removed; the roll number and totals stay.",
  },
] as const;

export type DataRequestType = (typeof dataRequestTypes)[number]["id"];
export const dataRequestStatuses = ["pending", "approved", "rejected", "completed"] as const;
export type DataRequestStatus = (typeof dataRequestStatuses)[number];

/** What an erased record is replaced with, quoting the law that required it. */
export const ERASED_MEMBER_NAME = "[DELETED MEMBER - DPA 10173]";
/** Marks a note left on a member whose personal data has been erased. */
export const ERASED_MEMBER_NOTE =
  "Personal data erased under RA 10173. Roll number and financial totals kept for audit.";

/** The six steps of the NPC breach drill, in the order they must happen. */
export const breachSteps = [
  {
    id: "contain",
    label: "Contain",
    detail: "Sign every session of the affected church out, so the stolen key stops working now.",
  },
  {
    id: "record",
    label: "Record",
    detail: "Write down what was exposed, when it started, and who could have seen it.",
  },
  {
    id: "notify_dpo",
    label: "Notify the DPO",
    detail: "Email the church's Data Protection Officer and the platform owner the same day.",
  },
  {
    id: "notify_npc",
    label: "Notify the NPC",
    detail: "File the breach report with the National Privacy Commission within 72 hours.",
  },
  {
    id: "notify_people",
    label: "Tell the people affected",
    detail: "Email the members whose records were exposed, in plain words and with what to do.",
  },
  {
    id: "review",
    label: "Review",
    detail: "Note what will stop it happening again, and keep the note with the incident.",
  },
] as const;

/** A data export is large enough to be worth a second pair of eyes. */
export const exportAuditThreshold = 50;

/** True when an export is big enough to notify the administrator about. */
export function needsExportAlert(recordCount: number): boolean {
  return recordCount > exportAuditThreshold;
}
