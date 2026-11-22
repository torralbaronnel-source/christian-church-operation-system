import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { listAuditEntries } from "./audit.server";
import type { AuditEntry } from "./audit-directory";
import { devCookieName, getDevStaff } from "@/lib/dev-access.server";
import { getCookie } from "@tanstack/react-start/server";
import { requirePortalAccess } from "@/lib/auth-session.server";

// Client-callable wrapper for the audit trail. Read-only by design.

export const listAuditEntriesFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ churchId: z.string().min(1).nullish() }).catch({ churchId: undefined }).parse(data ?? {}),
  )
  .handler(async ({ data }): Promise<AuditEntry[]> => { if (await getDevStaff(getCookie(devCookieName))) return listAuditEntries(300, data.churchId); const access = await requirePortalAccess(data.churchId, "users-roles", "read"); return listAuditEntries(300, access.churchId); });

export const listEntityAuditFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({ entityId: z.string().min(1), churchId: z.string().min(1).nullish() })
      .parse(data),
  )
  .handler(async ({ data }): Promise<AuditEntry[]> => {
    const access = await requirePortalAccess(data.churchId, "users-roles", "read"); data.churchId = access.churchId;
    const all = await listAuditEntries(500, data.churchId);
    return all.filter((entry) => entry.entityId === data.entityId);
  });
