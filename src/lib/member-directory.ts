export type MemberStatus = "Active" | "New Convert" | "Visitor" | "Inactive";
export const memberStatuses: MemberStatus[] = ["Active", "New Convert", "Visitor", "Inactive"];

export type MemberRecord = {
  memberNo: string;
  title?: string;
  firstName: string;
  lastName: string;
  servingTitle?: string;
  phone: string;
  email: string;
  ministry: string | null;
  status: MemberStatus;
  homeAddress?: string;
  socialMedia?: string;
  birthday?: string;
  civilStatus?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
  household?: string;
  familyRole?: string;
  familyNotes?: string;
  firstVisit?: string;
  salvation?: string;
  waterBaptism?: string;
  membershipClass?: string;
  pastoralNotes?: string;
  /**
   * Which church's roll this person was found on, and how often they have been
   * marked present there. Both are optional because only the check-in desk asks
   * for them — a demo roll has neither, and a directory row never pays for the
   * history.
   */
  churchId?: string;
  attendanceCount?: number;
  lastPresentAt?: string;
};

export function normalizeMinistry(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return !trimmed || trimmed === "Unassigned" ? null : trimmed;
}

/** Display name with optional title prefix, e.g. "Ptr. Juan Dela Cruz". */
export function fullName(m: Pick<MemberRecord, "title" | "firstName" | "lastName">): string {
  return [m.title, m.firstName, m.lastName].filter((p) => p && p.trim()).join(" ");
}

export function updateMemberRecord(member: MemberRecord, changes: Omit<MemberRecord, "memberNo">): MemberRecord {
  return { ...member, ...changes, memberNo: member.memberNo, ministry: normalizeMinistry(changes.ministry) };
}

/** Permanent number: never reused, even after a member is removed. */
export function formatMemberNo(seq: number, year = 2026) {
  return `CCOS-${year}-${String(seq).padStart(5, "0")}`;
}

/** Member picker used by the attendance check-in desk. */
export function memberOptions(query: string, members: MemberRecord[] = sampleMembers): MemberRecord[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return members.filter((member) =>
    `${member.memberNo} ${member.firstName} ${member.lastName} ${member.ministry ?? ""} ${member.servingTitle ?? ""}`
      .toLowerCase()
      .includes(needle),
  );
}

/** Look one member up by permanent number (e.g. CCOS-2026-0001). */
export function findMember(
  memberNo: string,
  members: MemberRecord[] = sampleMembers,
): MemberRecord | undefined {
  const needle = memberNo.trim().toUpperCase();
  return members.find((member) => member.memberNo.toUpperCase() === needle);
}

export const sampleMembers: MemberRecord[] = [
  { memberNo: formatMemberNo(1), title: "Ptr.", firstName: "Juan", lastName: "Dela Cruz", phone: "0917 123 4567", email: "juan@example.com", ministry: "Music Team (Worship)", servingTitle: "Lead Vocalist", status: "Active", civilStatus: "Married", household: "Dela Cruz", familyRole: "head" },
  { memberNo: formatMemberNo(2), firstName: "Maria", lastName: "Santos", phone: "0918 222 3344", email: "maria@example.com", ministry: "Kids Department", servingTitle: "Kids Teacher", status: "Active", civilStatus: "Married", household: "Dela Cruz", familyRole: "spouse" },
  { memberNo: formatMemberNo(3), firstName: "Paolo", lastName: "Reyes", phone: "0920 555 1010", email: "paolo@example.com", ministry: "Production & Tech Team", status: "New Convert", household: "Reyes", familyRole: "head" },
  { memberNo: formatMemberNo(4), firstName: "Ana", lastName: "Garcia", phone: "0915 777 8899", email: "ana@example.com", ministry: null, status: "Visitor", household: "Dela Cruz", familyRole: "child" },
];
