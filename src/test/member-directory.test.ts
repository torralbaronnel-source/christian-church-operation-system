import { describe, expect, it } from "vitest";
import { normalizeMinistry, sampleMembers, updateMemberRecord } from "@/lib/member-directory";

describe("Member CRM edits", () => {
  it("stores missing ministry as null rather than display text", () => {
    expect(normalizeMinistry("")).toBeNull();
    expect(normalizeMinistry("Unassigned")).toBeNull();
    expect(normalizeMinistry(null)).toBeNull();
    expect(normalizeMinistry("Worship")).toBe("Worship");
  });
  it("preserves the permanent member number during profile edits", () => {
    const member = sampleMembers[0];
    if (!member) throw new Error("Missing fixture");
    const result = updateMemberRecord(member, { ...member, firstName: "Ronnel", homeAddress: "Manila", birthday: "1990-03-12", household: "Torralba", familyNotes: "Parent", waterBaptism: "2024-01-07", pastoralNotes: "Follow up", ministry: null });
    expect(result.memberNo).toBe("CCOS-2026-00001");
    expect(result.homeAddress).toBe("Manila");
    expect(result.household).toBe("Torralba");
    expect(result.waterBaptism).toBe("2024-01-07");
    expect(result.pastoralNotes).toBe("Follow up");
    expect(result.ministry).toBeNull();
  });
});