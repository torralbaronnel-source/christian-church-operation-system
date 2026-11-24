import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { writeAudit } from "@/features/audit-log/audit.server";
import { requireDevAccess } from "./dev-access.server";
import { type ChurchRecord, type ChurchStatus } from "./church-directory";
import {
  createChurch,
  inviteChurchAdmin,
  listChurches,
  updateChurch,
  type ChurchChange,
  type ChurchResult,
} from "./churches.server";
import {
  checkChurchDomain,
  domainReportFor,
  type DomainReport,
} from "./church-domains.server";

// Public (client-callable) server functions for the `/dev` portal.
// They only validate input; the database work stays in churches.server.ts.

export const listChurchesFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<ChurchRecord[]> => { await requireDevAccess("read"); return listChurches(); },
);

const adminInput = z.object({
  fullName: z.string().trim().min(1, "Admin name is required."),
  email: z.string().trim().email("Enter a valid admin email."),
  title: z.string().trim().default("Church Administrator"),
});

const createInput = z.object({
  name: z.string().trim().min(1, "Church name is required."),
  slug: z.string(),
  legalName: z.string().optional(),
  country: z.string().optional(),
  enabledModules: z.array(z.string()).default([]),
  admin: adminInput.optional(),
});

export const createChurchFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => createInput.parse(data))
  .handler(async ({ data }): Promise<ChurchResult> => { await requireDevAccess(); return auditChurch(await createChurch(data), "create", "Provisioned church"); });

const updateInput = z.object({
  id: z.string().min(1),
  changes: z.object({
    name: z.string().optional(),
    customDomain: z.string().nullable().optional(),
    faviconUrl: z.string().nullable().optional(),
    logoUrl: z.string().nullable().optional(),
    primaryColor: z.string().optional(),
    accentColor: z.string().optional(),
    enabledModules: z.array(z.string()).optional(),
    // Public welcome page, shown to anyone who opens the church's own address.
    welcomeMessage: z.string().nullable().optional(),
    serviceTimes: z.array(z.object({ label: z.string().trim().min(1), time: z.string().trim().min(1) })).optional(),
    campusAddress: z.string().nullable().optional(),
    contactPhone: z.string().nullable().optional(),
    givingUrl: z.string().nullable().optional(),
    status: z.enum(["active", "pending", "suspended"]).optional(),
  }),
});

export const updateChurchFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => updateInput.parse(data))
  .handler(
    async ({ data }): Promise<ChurchResult> => {
      await requireDevAccess(); return auditChurch(await updateChurch(data.id, data.changes as ChurchChange), "update", "Updated church settings");
    },
  );

export type { ChurchStatus };

export const inviteChurchAdminFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ churchId: z.string().min(1), admin: adminInput }).parse(data),
  )
  .handler(async ({ data }): Promise<ChurchResult> => {
    await requireDevAccess(); return auditChurch(await inviteChurchAdmin(data.churchId, data.admin), "create", "Invited church administrator");
  },
  );

/** Re-check a church's domain: provider verdict + live DNS, then save it. */
export const checkChurchDomainFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }): Promise<ChurchResult> => { await requireDevAccess(); return auditChurch(await checkChurchDomain(data.id), "update", "Checked church domain"); });

/** Provider mode, edge target and what DNS currently says — for the Domain tab. */
export const domainReportFn = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }): Promise<DomainReport | null> => { await requireDevAccess("read"); return domainReportFor(data.id); });

async function auditChurch(result: ChurchResult, action: "create" | "update", summary: string): Promise<ChurchResult> {
  if (result.ok) await writeAudit({ action, entity: "church", entityId: result.church.id, churchId: result.church.id, summary: `${summary}: ${result.church.name}` }).catch(() => undefined);
  return result;
}
