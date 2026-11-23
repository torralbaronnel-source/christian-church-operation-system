import { describe, expect, it } from "vitest";
import { parsePortalAuthState, PlatformSessionError } from "@/lib/auth-directory";

const churchSession = {
  authenticated: true,
  user: {
    id: "person-1", churchId: "church-1", email: "member@example.com", name: "Member",
    title: null, role: null, roleSlug: "member", platformRole: null,
    church: { id: "church-1", slug: "grace", name: "Grace Church", logoUrl: null,
      faviconUrl: null, primaryColor: "#172B4D", accentColor: "#315EAB", enabledModules: ["attendance"] },
    permissions: { dashboard: { read: true }, attendance: { read: false } },
  },
};

describe("portal session response boundary", () => {
  it.each(["owner", "admin", "moderator"])("routes platform %s away from tenant permission checks", platformRole => {
    expect(() => parsePortalAuthState({ authenticated: true, tier: "platform", platformRole,
      profile: { id: "staff-1" } })).toThrow(PlatformSessionError);
  });
  it("rejects an authenticated response without a church user", () => {
    expect(() => parsePortalAuthState({ authenticated: true })).toThrow("session is incomplete");
  });
  it("rejects profile-only tenant responses instead of inventing grants", () => {
    expect(() => parsePortalAuthState({ authenticated: true, tier: "tenant", profile: { churchId: "church-1" } })).toThrow("session is incomplete");
  });
  it("rejects missing permission snapshots", () => {
    const { permissions: _permissions, ...user } = churchSession.user;
    expect(() => parsePortalAuthState({ authenticated: true, user })).toThrow("session is incomplete");
  });
  it("preserves explicit read denials", () => {
    const state = parsePortalAuthState(churchSession);
    expect(state.authenticated).toBe(true);
    if (!state.authenticated) throw new Error("Expected a church session");
    expect(state.user.permissions["attendance"]?.["read"]).toBe(false);
    expect(state.user.permissions["dashboard"]?.["read"]).toBe(true);
  });
  it("rejects mismatched church IDs", () => {
    expect(() => parsePortalAuthState({ ...churchSession, user: { ...churchSession.user, churchId: "church-2" } })).toThrow("does not match");
  });
  it("preserves signed-out state", () => {
    expect(parsePortalAuthState({ authenticated: false, developer: false })).toEqual({ authenticated: false, developer: false });
  });
});