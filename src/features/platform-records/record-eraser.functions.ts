import { apiRequest } from "@/lib/api-client";

// The console's calls to the record eraser. The browser never decides who may
// delete: the endpoint asks the platform session for the Owner's permission again,
// so a modified page still cannot delete anything.

export type EraserPreview = {
  matched: number;
  recordLabel: string;
  confirmPhrase: string;
};

export type EraserOutcome = {
  removed: number;
  summary: string;
};

export const previewRecordsFn = (input: {
  data: { churchId: string; recordId: string; personRef: string };
}): Promise<EraserPreview> =>
  apiRequest<EraserPreview>(`/api/platform/records/${encodeURIComponent(input.data.churchId)}/preview`, {
    method: "POST",
    body: { recordId: input.data.recordId, personRef: input.data.personRef },
  });

export const eraseRecordsFn = (input: {
  data: { churchId: string; recordId: string; personRef: string; confirm: string; reason: string };
}): Promise<EraserOutcome> =>
  apiRequest<EraserOutcome>(`/api/platform/records/${encodeURIComponent(input.data.churchId)}/erase`, {
    method: "POST",
    body: {
      recordId: input.data.recordId,
      personRef: input.data.personRef,
      confirm: input.data.confirm,
      reason: input.data.reason,
    },
  });
