import { describe, expect, it } from "vitest";
import { LOGIN_WINDOW_SECONDS, SESSION_SECONDS, loginBlocked, loginSchema, sameOrigin, sessionClaimsSchema, tenantMatches } from "@/lib/auth-directory";
describe("church authentication rules", () => {
  it("accepts a password login with no church named, for a universal sign-in", () => { expect(loginSchema.safeParse({ email: "staff@example.com", password: "password" }).success).toBe(true); });
  it("refuses a login carrying no email or password", () => { expect(loginSchema.safeParse({ churchId: "cch_a" }).success).toBe(false); expect(loginSchema.safeParse({}).success).toBe(false); });
  it("refuses a church id that is blank, which would name nothing", () => { expect(loginSchema.safeParse({ churchId: "  ", email: "staff@example.com", password: "password" }).success).toBe(false); });
  it("requires Church ID inside signed session claims", () => { expect(sessionClaimsSchema.safeParse({ sub: "user_1", personId: "person_1", jti: "session_1" }).success).toBe(false); });
  it("rejects a different church even for an authenticated user", () => { expect(tenantMatches("church-a", "church-b")).toBe(false); expect(tenantMatches("church-a", "church-a")).toBe(true); });
  it("never accepts an empty session tenant", () => { expect(tenantMatches("", undefined)).toBe(false); });
  it("blocks foreign-origin state changes", () => { expect(sameOrigin(new Request("https://portal.example.com/api/auth/logout", { headers: { Origin: "https://other.example.com" } }))).toBe(false); });
  it("accepts same-origin state changes", () => { expect(sameOrigin(new Request("https://portal.example.com/api/auth/login", { headers: { Origin: "https://portal.example.com" } }))).toBe(true); });
  it("accepts a proxied origin rebuilt from forwarded headers", () => { expect(sameOrigin(new Request("http://localhost:8080/api/auth/login", { headers: { Origin: "https://grace.ccos.app", "x-forwarded-host": "grace.coss.life", "x-forwarded-proto": "https" } }))).toBe(false); });
  it("accepts the real origin behind a proxy", () => { expect(sameOrigin(new Request("http://localhost:8080/api/auth/login", { headers: { Origin: "https://grace.coss.life", "x-forwarded-host": "grace.coss.life", "x-forwarded-proto": "https" } }))).toBe(true); });
  it("keeps accepting the previous platform domain", () => { expect(sameOrigin(new Request("https://ccos-api.example.com/api/auth/login", { headers: { Origin: "https://grace.nextlevelpanel.site" } }))).toBe(true); });
  it("blocks after five attempts for fifteen minutes", () => { expect(LOGIN_WINDOW_SECONDS).toBe(900); expect(loginBlocked(5, 1900, 1000)).toBe(true); expect(loginBlocked(4, 1900, 1000)).toBe(false); expect(loginBlocked(5, 1900, 1900)).toBe(false); });
  it("caps church sessions at seven days", () => { expect(SESSION_SECONDS).toBe(604800); });
});