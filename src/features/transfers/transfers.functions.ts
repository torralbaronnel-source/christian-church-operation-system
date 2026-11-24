import { apiRequest } from "@/lib/api-client";
import type { TransferRecord } from "./transfers-directory";
import type { TransfersResult } from "./transfers.server";

// Client-callable transfer functions.
//
// They travel to the `ccos-api` worker now, so the app itself holds no transfer
// endpoint. The exported names, argument shapes and return types are unchanged,
// so the screens calling them needed no edit. Moving a member between tenants
// still needs membership write, and settling a transfer still needs membership
// delete — asked for inside `transfers.server.ts` from the session cookie.

type ChurchRef = { churchId?: string | null | undefined };

type Wrapped<T> = { data: T };

export const listTransfersFn = (input: Wrapped<ChurchRef>): Promise<TransferRecord[]> =>
  apiRequest<TransferRecord[]>("/api/transfers/list", { method: "POST", body: input.data ?? {} });

export const destinationChurchesFn = (
  input: Wrapped<ChurchRef>,
): Promise<{ id: string; name: string; slug: string }[]> =>
  apiRequest<{ id: string; name: string; slug: string }[]>("/api/transfers/destinations", {
    method: "POST",
    body: input.data ?? {},
  });

export const requestTransferFn = (input: {
  data: {
    actor: string;
    draft: {
      memberId: string;
      toChurchId: string;
      reason?: string | undefined;
      effectiveOn?: string | undefined;
    };
  } & ChurchRef;
}): Promise<TransfersResult<TransferRecord>> =>
  apiRequest<TransfersResult<TransferRecord>>("/api/transfers/request", {
    method: "POST",
    body: input.data,
  });

export const clearTransferFn = (input: {
  data: { id: string; actor: string } & ChurchRef;
}): Promise<TransfersResult<TransferRecord>> =>
  apiRequest<TransfersResult<TransferRecord>>("/api/transfers/clear", {
    method: "POST",
    body: input.data,
  });

export const acceptTransferFn = (input: {
  data: { id: string; actor: string } & ChurchRef;
}): Promise<TransfersResult<TransferRecord>> =>
  apiRequest<TransfersResult<TransferRecord>>("/api/transfers/accept", {
    method: "POST",
    body: input.data,
  });

export const declineTransferFn = (input: {
  data: { id: string; actor: string; note: string } & ChurchRef;
}): Promise<TransfersResult<TransferRecord>> =>
  apiRequest<TransfersResult<TransferRecord>>("/api/transfers/decline", {
    method: "POST",
    body: input.data,
  });

export const cancelTransferFn = (input: {
  data: { id: string; actor: string } & ChurchRef;
}): Promise<TransfersResult<TransferRecord>> =>
  apiRequest<TransfersResult<TransferRecord>>("/api/transfers/cancel", {
    method: "POST",
    body: input.data,
  });
