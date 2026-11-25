import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess } from "@/lib/auth-session.server";
import type { TransferRecord } from "@/features/transfers/transfers-directory";
import type { TransfersResult } from "@/features/transfers/transfers.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import { churchOnlyInputSchema as churchInput } from "@/schemas/common.schema";

// The member-transfer endpoints, served by the `ccos-api` worker.
//
// Transport only: same input, same `requirePortalAccess(…, "membership", …)`
// guard, same `transfers.server.ts` function. Moving a member between tenants
// needs membership write, and settling one needs membership delete, because
// acceptance takes a person off the sending roll — those permissions did not
// move, they are asked for here exactly as the app asked for them.



const actorInput = churchInput.extend({
  id: z.string().min(1),
  actor: z.string().trim().min(1),
});

export const transfersApi = new Hono();

transfersApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

transfersApi.post("/list", async (c) => {
  const data = churchInput.parse((await readBody(c)) ?? {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  const { listTransfers } = await import("@/features/transfers/transfers.server");
  const list: TransferRecord[] = await listTransfers(access.churchId);
  return c.json(list);
});

transfersApi.post("/destinations", async (c) => {
  const data = churchInput.parse((await readBody(c)) ?? {});
  const access = await requirePortalAccess(data.churchId, "membership", "read");
  const { destinationChurches } = await import("@/features/transfers/transfers.server");
  return c.json(await destinationChurches(access.churchId));
});

transfersApi.post("/request", async (c) => {
  const data = churchInput
    .extend({
      draft: z.object({
        memberId: z.string().min(1, "Choose the member who is moving."),
        toChurchId: z.string().min(1, "Choose the church the member is moving to."),
        reason: z.string().optional(),
        effectiveOn: z.string().optional(),
      }),
      actor: z.string().trim().min(1),
    })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  const { requestTransfer } = await import("@/features/transfers/transfers.server");
  const result: TransfersResult<TransferRecord> = await requestTransfer(
    data.draft,
    data.actor,
    access.churchId,
  );
  return c.json(result);
});

transfersApi.post("/clear", async (c) => {
  const data = actorInput.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  const { clearTransfer } = await import("@/features/transfers/transfers.server");
  const result: TransfersResult<TransferRecord> = await clearTransfer(
    data.id,
    data.actor,
    access.churchId,
  );
  return c.json(result);
});

transfersApi.post("/accept", async (c) => {
  const data = actorInput.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "delete");
  const { acceptTransfer } = await import("@/features/transfers/transfers.server");
  const result: TransfersResult<TransferRecord> = await acceptTransfer(
    data.id,
    data.actor,
    access.churchId,
  );
  return c.json(result);
});

transfersApi.post("/decline", async (c) => {
  const data = actorInput
    .extend({ note: z.string().trim().min(5, "Say why the transfer is declined.") })
    .parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "delete");
  const { declineTransfer } = await import("@/features/transfers/transfers.server");
  const result: TransfersResult<TransferRecord> = await declineTransfer(
    data.id,
    data.actor,
    data.note,
    access.churchId,
  );
  return c.json(result);
});

transfersApi.post("/cancel", async (c) => {
  const data = actorInput.parse(await readBody(c));
  const access = await requirePortalAccess(data.churchId, "membership", "write");
  const { cancelTransfer } = await import("@/features/transfers/transfers.server");
  const result: TransfersResult<TransferRecord> = await cancelTransfer(
    data.id,
    data.actor,
    access.churchId,
  );
  return c.json(result);
});

transfersApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
