import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { listAuditEntries } from "./audit.server";
import type { AuditEntry } from "./audit-directory";

// Client-callable wrapper for the audit trail. Read-only by design.

export const listAuditEntriesFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ churchId: z.string().min(1).nullish() }).catch({ churchId: undefined }).parse(data ?? {}),
  )
  .handler(async ({ data }): Promise<AuditEntry[]> => listAuditEntries(300, data.churchId));

export const listEntityAuditFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({ entityId: z.string().min(1), churchId: z.string().min(1).nullish() })
      .parse(data),
  )
  .handler(async ({ data }): Promise<AuditEntry[]> => {
    const all = await listAuditEntries(500, data.churchId);
    return all.filter((entry) => entry.entityId === data.entityId);
  });
