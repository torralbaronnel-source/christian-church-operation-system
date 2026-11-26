import { apiRequest } from "@/lib/api-client";

// Client-callable calls for the console's central membership registry,
// travelling to `ccos-api`.
//
// Every one of these is refused without a platform staff session. The rules
// (which churches may be joined, and which kind of tie) are decided on the
// server; a refusal arrives here as one sentence and is shown as-is.

export type MemberAffiliation = {
  id: string;
  memberId: string;
  memberName: string;
  memberNumber: string;
  memberChurchId: string;
  memberChurchName: string;
  churchId: string;
  churchName: string;
  role: string;
  status: string;
  startedOn: string | null;
  endedOn: string | null;
  notes: string | null;
};

export type AffiliationTargets = {
  organizationId: string | null;
  organizationName: string | null;
  churches: { id: string; name: string }[];
};

export function listMemberAffiliations(memberId: string): Promise<MemberAffiliation[]> {
  return apiRequest<MemberAffiliation[]>("/platform/membership/affiliations", {
    method: "POST",
    body: { memberId },
  });
}

export type RegistryPerson = {
  id: string;
  name: string;
  number: string;
  churchId: string;
  churchName: string;
};

export function listRegistryPeople(): Promise<RegistryPerson[]> {
  return apiRequest<RegistryPerson[]>("/platform/membership/directory", {
    method: "POST",
    body: { limit: 100 },
  });
}

export function affiliationTargets(memberId: string): Promise<AffiliationTargets> {
  return apiRequest<AffiliationTargets>("/platform/membership/targets", {
    method: "POST",
    body: { memberId },
  });
}

export function affiliateMember(input: {
  memberId: string;
  churchId: string;
  role: "primary" | "participating";
  notes?: string;
}): Promise<{ id: string; memberId: string; churchId: string; role: string }> {
  return apiRequest("/platform/membership/affiliate", { method: "POST", body: input });
}

export function endAffiliation(affiliationId: string): Promise<{ id: string; status: string }> {
  return apiRequest("/platform/membership/end-affiliation", {
    method: "POST",
    body: { affiliationId },
  });
}
