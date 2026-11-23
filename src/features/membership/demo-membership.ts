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

/** Put the bundled starting roll back. */
export function demoReset(): DemoMembershipResult<true> {
  resetDemoMembers();
  return { ok: true, data: true };
}

export { isDemoChurch };
