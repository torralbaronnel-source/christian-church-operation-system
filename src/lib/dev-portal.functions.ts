import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getCookie, setCookie } from "@tanstack/react-start/server";
import { devCookieName, hasDevSession, issueDevSession } from "./dev-access.server";

// Server-only gate for the platform `/dev` portal.
//
// The plan left the protection mechanism open, so this uses one shared key from
// DEV_PORTAL_KEY. When the key is unset the portal stays open (development only),
// and the UI says so plainly instead of pretending it is protected.
export type DevAccessState = { enforced: boolean; authenticated: boolean };

function portalKey(): string {
  return (process.env["DEV_PORTAL_KEY"] ?? "").trim();
}

export const getDevAccess = createServerFn({ method: "GET" }).handler(
  async (): Promise<DevAccessState> => ({ enforced: true, authenticated: await hasDevSession(getCookie(devCookieName)) }),
);

export const unlockDevPortal = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ key: z.string() }).parse(data))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const expected = portalKey();
    if (!expected || data.key.trim() !== expected) return { ok: false };
    setCookie(devCookieName, await issueDevSession(), { httpOnly: true, secure: process.env["NODE_ENV"] === "production", sameSite: "strict", path: "/", maxAge: 7200 });
    return { ok: true };
  });
