import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// Server-only gate for the platform `/dev` portal.
//
// The plan left the protection mechanism open, so this uses one shared key from
// DEV_PORTAL_KEY. When the key is unset the portal stays open (development only),
// and the UI says so plainly instead of pretending it is protected.
export type DevAccessState = { enforced: boolean };

function portalKey(): string {
  return (process.env["DEV_PORTAL_KEY"] ?? "").trim();
}

export const getDevAccess = createServerFn({ method: "GET" }).handler(
  async (): Promise<DevAccessState> => ({ enforced: portalKey().length > 0 }),
);

export const unlockDevPortal = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ key: z.string() }).parse(data))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const expected = portalKey();
    if (!expected) return { ok: true };
    return { ok: data.key.trim() === expected };
  });
