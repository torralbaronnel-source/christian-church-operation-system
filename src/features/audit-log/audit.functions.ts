import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { listAuditEntries } from "./audit.server";
import type { AuditEntry } from "./audit-directory";

// Client-callable wrapper for the audit trail. Read-only by design.

export const listAuditEntriesFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<AuditEntry[]> => listAuditEntries(),
);

export const listEntityAuditFn = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ entityId: z.string().min(1) }).parse(data))
  .handler(async ({ data }): Promise<AuditEntry[]> => {
    const all = await listAuditEntries(500);
    return all.filter((entry) => entry.entityId === data.entityId);
  });
