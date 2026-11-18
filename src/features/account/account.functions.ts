import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getAccountProfile, saveAccountProfile, type AccountResult } from "./account.server";
import type { AccountProfile } from "./account-directory";

// Public (client-callable) server functions for the account area. Input is
// validated here; saving and the audit entry stay in account.server.ts.

const draftSchema = z.object({
  fullName: z.string(),
  jobTitle: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  churchName: z.string().nullable().optional(),
  density: z.enum(["comfortable", "compact"]),
  landingPath: z.string().min(1),
  sidebarCollapsed: z.boolean(),
  clock24h: z.boolean(),
});

export const getAccountProfileFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<AccountProfile> => getAccountProfile(),
);

export const saveAccountProfileFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => draftSchema.parse(data))
  .handler(async ({ data }): Promise<AccountResult<AccountProfile>> => saveAccountProfile(data));
