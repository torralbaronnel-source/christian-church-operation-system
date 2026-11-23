import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import {
  acceptTransfer,
  cancelTransfer,
  clearTransfer,
  declineTransfer,
  destinationChurches,
  listTransfers,
  requestTransfer,
  type TransfersResult,
} from "./transfers.server";
import type { TransferRecord } from "./transfers-directory";

// Client-callable server functions for member transfers.
// They validate the shape of the input only; the tenant scoping and the
// permission checks live in transfers.server.ts and the shared portal guard.
// Moving a member between tenants needs membership write, and settling a
// transfer needs membership delete: it takes a person off the sending roll.

const churchInput = z.object({ churchId: z.string().optional() });

export const listTransfersFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.parse(data ?? {}))
  .handler(async ({ data }): Promise<TransferRecord[]> => {
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    return listTransfers(access.churchId);
  });

export const destinationChurchesFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.parse(data ?? {}))
  .handler(async ({ data }): Promise<{ id: string; name: string; slug: string }[]> => {
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    return destinationChurches(access.churchId);
  });

export const requestTransferFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput
      .extend({
        draft: z.object({
          memberId: z.string().min(1, "Choose the member who is moving."),
          toChurchId: z.string().min(1, "Choose the church the member is moving to."),
          reason: z.string().optional(),
          effectiveOn: z.string().optional(),
        }),
        actor: z.string().trim().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<TransfersResult<TransferRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "write");
    return requestTransfer(data.draft, data.actor, access.churchId);
  });

export const clearTransferFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.extend({ id: z.string().min(1), actor: z.string().trim().min(1) }).parse(data))
  .handler(async ({ data }): Promise<TransfersResult<TransferRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "write");
    return clearTransfer(data.id, data.actor, access.churchId);
  });

export const acceptTransferFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.extend({ id: z.string().min(1), actor: z.string().trim().min(1) }).parse(data))
  .handler(async ({ data }): Promise<TransfersResult<TransferRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "delete");
    return acceptTransfer(data.id, data.actor, access.churchId);
  });

export const declineTransferFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    churchInput.extend({ id: z.string().min(1), actor: z.string().trim().min(1), note: z.string().trim().min(5, "Say why the transfer is declined.") }).parse(data),
  )
  .handler(async ({ data }): Promise<TransfersResult<TransferRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "delete");
    return declineTransfer(data.id, data.actor, data.note, access.churchId);
  });

export const cancelTransferFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.extend({ id: z.string().min(1), actor: z.string().trim().min(1) }).parse(data))
  .handler(async ({ data }): Promise<TransfersResult<TransferRecord>> => {
    const access = await requirePortalAccess(data.churchId, "membership", "write");
    return cancelTransfer(data.id, data.actor, access.churchId);
  });
