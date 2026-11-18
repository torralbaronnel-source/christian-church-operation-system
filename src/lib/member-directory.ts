export type MemberStatus = "Active" | "New Convert" | "Visitor" | "Inactive";
export const memberStatuses: MemberStatus[] = ["Active", "New Convert", "Visitor", "Inactive"];

export type MemberRecord = {
  memberNo: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  ministry: string;
  status: MemberStatus;
};

/** Permanent number: never reused, even after a member is removed. */
export function formatMemberNo(seq: number, year = 2026) {
  return `CCOS-${year}-${String(seq).padStart(5, "0")}`;
}

export const sampleMembers: MemberRecord[] = [
  { memberNo: formatMemberNo(1), firstName: "Juan", lastName: "Dela Cruz", phone: "0917 123 4567", email: "juan@example.com", ministry: "Music Team (Worship)", status: "Active" },
  { memberNo: formatMemberNo(2), firstName: "Maria", lastName: "Santos", phone: "0918 222 3344", email: "maria@example.com", ministry: "Kids Department", status: "Active" },
  { memberNo: formatMemberNo(3), firstName: "Paolo", lastName: "Reyes", phone: "0920 555 1010", email: "paolo@example.com", ministry: "Production & Tech Team", status: "New Convert" },
  { memberNo: formatMemberNo(4), firstName: "Ana", lastName: "Garcia", phone: "0915 777 8899", email: "ana@example.com", ministry: "Unassigned", status: "Visitor" },
];
