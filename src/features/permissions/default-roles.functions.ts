import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireDevAccess } from "@/lib/dev-access.server";

// Client-callable server functions for the baseline role seed. The database
// work stays in default-roles.server.ts; this one needs the console sign-in
// because it writes to every church's role table.

const churchInput = z.object({ churchId: z.string().min(1) });

/** Seed the six baseline roles into one church (idempotent). */
export const provisionDefaultRolesFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => churchInput.parse(data))
  .handler(async ({ data }) => {
    await requireDevAccess();
    const { provisionDefaultRoles } = await import("./default-roles.server");
    return provisionDefaultRoles(data.churchId);
  });

/** Which baseline roles a church is still missing. */
export const missingDefaultRolesFn = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => churchInput.parse(data))
  .handler(async ({ data }) => {
    await requireDevAccess("read");
    const { missingDefaultRoles } = await import("./default-roles.server");
    return missingDefaultRoles(data.churchId);
  });
