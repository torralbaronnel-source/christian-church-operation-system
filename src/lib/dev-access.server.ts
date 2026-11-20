import { SignJWT, jwtVerify } from "jose";
import { getCookie } from "@tanstack/react-start/server";
import { getRequest } from "@tanstack/react-start/server";
import { sameOrigin } from "./auth-directory";
export const devCookieName = "ccos_dev_session";
function key() { const value = process.env["DEV_PORTAL_KEY"]?.trim(); return value ? new TextEncoder().encode(value) : null; }
export async function issueDevSession() {
  const secret = key();
  if (!secret) throw new Error("Developer access is not configured.");
  return new SignJWT({ scope: "platform" }).setProtectedHeader({ alg: "HS256" }).setIssuer("ccos-dev").setAudience("ccos-console").setExpirationTime("2h").sign(secret);
}
export async function hasDevSession(token?: string) {
  const secret = key();
  if (!secret || !token) return false;
  try { const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"], issuer: "ccos-dev", audience: "ccos-console" }); return payload["scope"] === "platform"; } catch { return false; }
}
export async function requireDevAccess() {
  if (!await hasDevSession(getCookie(devCookieName))) throw new Error("Sign in to the developer console first.");
  const request = getRequest(); if (request.method !== "GET" && !sameOrigin(request)) throw new Error("Same-origin request required.");
}
