// The one demo church, bundled with the app and stored on this device only.
//
// Why this exists: the portal used to hand a church with nothing saved yet the
// shared sample roll, so a real church (GNCCC, or one not yet published) looked
// like a demo and could be edited as one. There is now exactly ONE demo tenant,
// it is clearly labelled, and its records live in localStorage — never in Turso.
// Real churches are read-only for anyone without an account, and are never
// swapped for sample data.
import { sampleMembers, type MemberRecord as DirectoryMember } from "./member-directory";
import type { MemberStatus } from "@/features/membership/membership-directory";

/** The portal's stored status slug, back to the word the sample roll shows. */
function memberStatusLabel(status: MemberStatus): DirectoryMember["status"] {
  if (status === "new_convert") return "New Convert";
  if (status === "visitor") return "Visitor";
  if (status === "inactive") return "Inactive";
  return "Active";
}

/** The sample roll's display word, turned into the portal's stored slug. */
function statusSlug(status: string): MemberStatus {
  if (status === "New Convert") return "new_convert";
  if (status === "Visitor") return "visitor";
  if (status === "Inactive") return "inactive";
  return "active";
}

/** The demo tenant. It has no row in Turso, on purpose. */
export const demoChurch = {
  id: "demo-church",
  slug: "demo",
  name: "Demo Church — sample data",
} as const;

export const demoChurchId = demoChurch.id;

/** Is this the bundled demo tenant (and not a real church)? */
export function isDemoChurch(id?: string | null): boolean {
  return Boolean(id) && id === demoChurchId;
}

/**
 * The modules the demo can really run.
 *
 * Every one of these works from the sample roll on this device. The rest read
 * the database, and a demo visitor has no account — so Finance, Events, User
 * Management, Church Branding, Settings, Ministries and Pastoral Care each
 * opened on "could not load" in the live demo. A tour of five rooms that open
 * is better than twelve doors and seven that do not.
 */
export const demoEnabledModules: readonly string[] = [
  "dashboard",
  "membership",
  "attendance",
  "certificates",
  "landing-page",
];

// Demo mode is a browser-only flag. It is what lets a visitor with no account
// open the demo at all: without it the portal sends them to the sign-in page.
// While it is on, the real churches are not offered, so a demo visitor can
// never land on GNCCC or an unpublished church.
const DEMO_MODE_KEY = "ccos.demoMode";

export function isDemoMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DEMO_MODE_KEY) === "on";
  } catch {
    return false;
  }
}

export function enterDemoMode(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DEMO_MODE_KEY, "on");
  } catch {
    // Storage blocked: the flag is lost, so the portal asks for a sign-in again.
  }
}

export function exitDemoMode(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DEMO_MODE_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** What the screens say out loud, so nobody mistakes it for a real church. */
export const demoBadge = "Demo — edits stay on this device";

export type DemoMember = {
  id: string;
  churchId: string;
  permanentMemberNo: string;
  title?: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  socialMedia?: string;
  homeAddress?: string;
  birthday?: string;
  civilStatus?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
  householdName?: string;
  familyRole?: string;
  familyNotes?: string;
  status: MemberStatus;
  firstVisitDate?: string;
  salvationDate?: string;
  waterBaptismDate?: string;
  membershipClassDate?: string;
  ministry: string | null;
  servingTitle?: string;
  pastoralNotes?: string;
};

const STORAGE_KEY = "ccos.demoMembers";

/** The bundled starting roll: the sample people, given demo ids. */
function seed(): DemoMember[] {
  return sampleMembers.map((member, index) => ({
    id: `mem_demo_${String(index + 1).padStart(3, "0")}`,
    churchId: demoChurchId,
    permanentMemberNo: member.memberNo,
    ...(member.title ? { title: member.title } : {}),
    firstName: member.firstName,
    lastName: member.lastName,
    email: member.email,
    phone: member.phone,
    ...(member.homeAddress ? { homeAddress: member.homeAddress } : {}),
    status: statusSlug(member.status),
    ministry: member.ministry,
    ...(member.civilStatus ? { civilStatus: member.civilStatus } : {}),
    ...(member.household ? { householdName: member.household } : {}),
    ...(member.familyRole ? { familyRole: member.familyRole } : {}),
    ...(member.familyNotes ? { familyNotes: member.familyNotes } : {}),
    ...(member.servingTitle ? { servingTitle: member.servingTitle } : {}),
  }));
}

/**
 * The demo roll, read from this device.
 *
 * An empty or unreadable store falls back to the bundled seed — that is the
 * demo's own starting data, not another church's. Storage being blocked leaves
 * the edits for this page only; it never falls back to the database.
 */
export function readDemoMembers(): DemoMember[] {
  if (typeof window === "undefined") return seed();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seed();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return seed();
    return parsed.filter(isDemoMember);
  } catch {
    return seed();
  }
}

/** Save the demo roll on this device. Nothing is sent to the server. */
export function writeDemoMembers(members: DemoMember[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(members));
}

/** Put the demo church back to its bundled starting roll. */
export function resetDemoMembers(): DemoMember[] {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage blocked: the seed is still what the next read returns.
    }
  }
  return seed();
}

function isDemoMember(value: unknown): value is DemoMember {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<DemoMember>;
  return typeof row.id === "string" && typeof row.firstName === "string" && typeof row.lastName === "string";
}

/** The demo roll as the check-in desk's picker expects it. */
export function demoDirectory(): DirectoryMember[] {
  return readDemoMembers().map((member) => {
    const entry: DirectoryMember = {
      memberNo: member.permanentMemberNo,
      firstName: member.firstName,
      lastName: member.lastName,
      phone: member.phone ?? "",
      email: member.email ?? "",
      ministry: member.ministry,
      status: memberStatusLabel(member.status),
    };
    if (member.title) entry.title = member.title;
    if (member.servingTitle) entry.servingTitle = member.servingTitle;
    return entry;
  });
}
