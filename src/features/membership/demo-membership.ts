// Local-only versions of the membership actions, for the demo church.
//
// These mirror the server functions' shapes exactly, so the workspace never
// needs a second code path through the UI. They touch localStorage and stop
// there: no fetch, no server function, no database write.
import {
  demoChurchId,
  isDemoChurch,
  readDemoMembers,
  writeDemoMembers,
  resetDemoMembers,
  type DemoMember,
} from "@/lib/demo-church";
import {
  planHouseholds,
  type HouseholdRecord,
} from "@/features/households/households-directory";
import {
  formatMemberId,
  formatPermanentMemberNo,
  nextSequenceFrom,
  normalizeMinistry,
  type MemberDraft,
  type MemberRecord,
} from "@/features/membership/membership-directory";

export type DemoMembershipResult<T> =
  | { ok: true; data: T; warning?: string }
  | { ok: false; error: string };

/** The demo roll shaped like the real member records the screens render. */
export function demoMemberRecords(): MemberRecord[] {
  return readDemoMembers().map(toRecord);
}

function toRecord(member: DemoMember): MemberRecord {
  return {
    id: member.id,
    churchId: demoChurchId,
    permanentMemberNo: member.permanentMemberNo,
    title: member.title,
    firstName: member.firstName,
    lastName: member.lastName,
    email: member.email,
    phone: member.phone,
    socialMedia: member.socialMedia,
    homeAddress: member.homeAddress,
    birthday: member.birthday,
    civilStatus: member.civilStatus,
    emergencyContact: member.emergencyContact,
    emergencyPhone: member.emergencyPhone,
    householdName: member.householdName,
    familyRole: member.familyRole,
    familyNotes: member.familyNotes,
    status: member.status,
    firstVisitDate: member.firstVisitDate,
    salvationDate: member.salvationDate,
    waterBaptismDate: member.waterBaptismDate,
    membershipClassDate: member.membershipClassDate,
    ministry: normalizeMinistry(member.ministry),
    servingTitle: member.servingTitle,
    pastoralNotes: member.pastoralNotes,
  };
}

function fromDraft(id: string, permanentMemberNo: string, draft: MemberDraft): DemoMember {
  return {
    id,
    churchId: demoChurchId,
    permanentMemberNo,
    firstName: draft.firstName,
    lastName: draft.lastName,
    status: draft.status,
    ministry: normalizeMinistry(draft.ministry),
    ...(draft.title ? { title: draft.title } : {}),
    ...(draft.email ? { email: draft.email } : {}),
    ...(draft.phone ? { phone: draft.phone } : {}),
    ...(draft.socialMedia ? { socialMedia: draft.socialMedia } : {}),
    ...(draft.homeAddress ? { homeAddress: draft.homeAddress } : {}),
    ...(draft.birthday ? { birthday: draft.birthday } : {}),
    ...(draft.civilStatus ? { civilStatus: draft.civilStatus } : {}),
    ...(draft.emergencyContact ? { emergencyContact: draft.emergencyContact } : {}),
    ...(draft.emergencyPhone ? { emergencyPhone: draft.emergencyPhone } : {}),
    ...(draft.householdName ? { householdName: draft.householdName } : {}),
    ...(draft.familyRole ? { familyRole: draft.familyRole } : {}),
    ...(draft.familyNotes ? { familyNotes: draft.familyNotes } : {}),
    ...(draft.firstVisitDate ? { firstVisitDate: draft.firstVisitDate } : {}),
    ...(draft.salvationDate ? { salvationDate: draft.salvationDate } : {}),
    ...(draft.waterBaptismDate ? { waterBaptismDate: draft.waterBaptismDate } : {}),
    ...(draft.membershipClassDate ? { membershipClassDate: draft.membershipClassDate } : {}),
    ...(draft.servingTitle ? { servingTitle: draft.servingTitle } : {}),
    ...(draft.pastoralNotes ? { pastoralNotes: draft.pastoralNotes } : {}),
  };
}

/** The next demo member number, from the numbers already used. */
export function demoNextMemberNo(): string {
  const members = readDemoMembers();
  return formatPermanentMemberNo(nextSequenceFrom(members.map((member) => member.permanentMemberNo)));
}

export function demoCreateMember(draft: MemberDraft): DemoMembershipResult<MemberRecord> {
  if (!draft.firstName.trim() || !draft.lastName.trim()) {
    return { ok: false, error: "First name and last name are required." };
  }
  const members = readDemoMembers();
  const permanentMemberNo = demoNextMemberNo();
  const id = formatMemberId("demo", members.length + 1);
  const saved = fromDraft(id, permanentMemberNo, draft);
  writeDemoMembers([...members, saved]);
  return { ok: true, data: toRecord(saved) };
}

export function demoUpdateMember(id: string, changes: Partial<MemberDraft>): DemoMembershipResult<MemberRecord> {
  const members = readDemoMembers();
  const index = members.findIndex((member) => member.id === id);
  const existing = members[index];
  if (!existing) return { ok: false, error: "That demo member is no longer on this device." };
  const merged = fromDraft(existing.id, existing.permanentMemberNo, {
    ...toRecord(existing),
    ...changes,
  } as MemberDraft);
  const next = members.map((member) => (member.id === id ? merged : member));
  writeDemoMembers(next);
  return { ok: true, data: toRecord(merged) };
}

export function demoArchiveMember(id: string): DemoMembershipResult<true> {
  const members = readDemoMembers();
  if (!members.some((member) => member.id === id)) {
    return { ok: false, error: "That demo member is no longer on this device." };
  }
  writeDemoMembers(members.filter((member) => member.id !== id));
  return { ok: true, data: true };
}

/**
 * The demo church's families, built from the household names its members typed.
 * Nothing is stored separately: a family exists exactly as long as its members
 * say they belong to it, so the demo is grouped automatically and the Families
 * tab always agrees with the member profiles on this device.
 */
export function demoHouseholds(): HouseholdRecord[] {
  const plans = planHouseholds(
    demoMemberRecords().map((member) => ({
      memberId: member.id,
      householdName: member.householdName,
      familyRole: member.familyRole,
      civilStatus: member.civilStatus,
    })),
  );
  return plans.map((plan) => {
    const byId = new Map(demoMemberRecords().map((member) => [member.id, member]));
    return {
      id: `hhd_demo_${plan.familyName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
      churchId: demoChurchId,
      familyName: plan.familyName,
      headMemberId: plan.headMemberId,
      headMemberName: plan.headMemberId
        ? (() => {
            const head = byId.get(plan.headMemberId);
            return head ? `${head.firstName} ${head.lastName}` : undefined;
          })()
        : undefined,
      members: plan.members.map((entry) => {
        const member = byId.get(entry.memberId);
        return {
          memberId: entry.memberId,
          householdRole: entry.role,
          fullName: member ? `${member.firstName} ${member.lastName}` : entry.memberId,
          permanentMemberNo: member?.permanentMemberNo ?? "",
        };
      }),
    };
  });
}

/**
 * The demo church's attendance history, worked out on this device.
 *
 * The first two people were in church recently, everyone else's last visit is
 * older than the three-month window - so the Inactive Members list has real
 * rows to show without anything being read from or written to the database.
 */
export function demoLastCheckins(): Record<string, string> {
  const today = new Date();
  const daysAgo = (days: number) => {
    const date = new Date(today);
    date.setDate(date.getDate() - days);
    return date.toISOString();
  };
  const latest: Record<string, string> = {};
  demoMemberRecords().forEach((member, index) => {
    const gap = index === 0 ? 5 : index === 1 ? 20 : 200;
    latest[member.permanentMemberNo.toUpperCase()] = daysAgo(gap);
  });
  return latest;
}

/**
 * The numbers the demo dashboard shows.
 *
 * The demo has no database behind it, so the first screen of the tour read four
 * empty cards — the one thing a visitor sees and concludes the product is
 * broken. These are counted from the sample roll on this device instead.
 */
export function demoDashboardStats(): {
  members: number;
  active: number;
  checkedInThisWeek: number;
  serving: number;
  newest: MemberRecord[];
} {
  const records = demoMemberRecords();
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const checkedInThisWeek = Object.values(demoLastCheckins()).filter((value) => {
    const at = Date.parse(value);
    return !Number.isNaN(at) && at >= weekAgo;
  }).length;
  return {
    members: records.length,
    active: records.filter((member) => member.status === "active").length,
    checkedInThisWeek,
    serving: records.filter((member) => Boolean(member.ministry)).length,
    // New members are appended to the roll, so the end of it is the newest.
    newest: records.slice(-3).reverse(),
  };
}

/** Put the bundled starting roll back. */
export function demoReset(): DemoMembershipResult<true> {
  resetDemoMembers();
  return { ok: true, data: true };
}

export { isDemoChurch };
