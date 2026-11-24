import { apiRequest } from "@/lib/api-client";
import type { MilestoneDraft, MilestoneRecord } from "./certificates-directory";
import type { CertificatesResult, MilestoneWithMember } from "./certificates.server";

// Client-callable milestone and certificate functions.
//
// They travel to the `ccos-api` worker now, so the app holds no certificate
// endpoint. Names, argument shapes and return types are unchanged, so no screen
// needed an edit; the tenant is still decided inside `certificates.server.ts`
// from the session cookie.

type ChurchRef = { churchId?: string | null | undefined };

export const listMilestonesFn = (input?: { data?: ChurchRef }) =>
  apiRequest<MilestoneWithMember[]>("/api/certificates/list", {
    method: "POST",
    body: input?.data ?? {},
  });

export const milestonesForMemberFn = (input: { data: { memberId: string } & ChurchRef }) =>
  apiRequest<MilestoneRecord[]>("/api/certificates/for-member", {
    method: "POST",
    body: input.data,
  });

export const createMilestoneFn = (input: {
  data: { memberId: string; draft: MilestoneDraft } & ChurchRef;
}) =>
  apiRequest<CertificatesResult<MilestoneRecord>>("/api/certificates/create", {
    method: "POST",
    body: input.data,
  });

export const issueCertificateFn = (input: { data: { id: string } & ChurchRef }) =>
  apiRequest<CertificatesResult<MilestoneRecord>>("/api/certificates/issue", {
    method: "POST",
    body: input.data,
  });

export const deleteMilestoneFn = (input: { data: { id: string } & ChurchRef }) =>
  apiRequest<{ ok: boolean; error?: string; warning?: string }>("/api/certificates/delete", {
    method: "POST",
    body: input.data,
  });
