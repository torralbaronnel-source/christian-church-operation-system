import { describe, expect, it } from "vitest";
import {
  brandingFor,
  churchForHostname,
  dnsRecordsFor,
  domainsFor,
  formatChurchId,
  normalizeSlug,
  sampleChurches,
  statusTotals,
  subdomainFor,
} from "@/lib/church-directory";

describe("Developer portal tenant helpers", () => {
  it("normalizes slugs to lowercase words joined by single dashes", () => {
    expect(normalizeSlug("Grace Community Church")).toBe("grace-community-church");
    expect(normalizeSlug("  Hope   Assembly!! ")).toBe("hope-assembly");
    expect(normalizeSlug("---")).toBe("");
  });

  it("builds a permanent church id from the slug", () => {
    expect(formatChurchId("grace", 1)).toBe("cch_grace_01");
    expect(formatChurchId("Grace Community", 12)).toBe("cch_grace_community_12");
  });

  it("maps a hostname back to its church, subdomain or custom domain", () => {
    const grace = sampleChurches[0];
    const hope = sampleChurches[1];
    if (!grace || !hope) throw new Error("Missing fixture");
    expect(churchForHostname(sampleChurches, subdomainFor(grace))?.id).toBe(grace.id);
    expect(churchForHostname(sampleChurches, "https://portal.gracechurch.ph/")?.id).toBe(grace.id);
    expect(churchForHostname(sampleChurches, subdomainFor(hope).toUpperCase())?.id).toBe(hope.id);
    expect(churchForHostname(sampleChurches, "unknown.nextlevelpanel.site")).toBeNull();
  });

  it("lists the free subdomain first and then the custom domain", () => {
    const grace = sampleChurches[0];
    if (!grace) throw new Error("Missing fixture");
    expect(subdomainFor(grace)).toBe("grace.nextlevelpanel.site");
    expect(domainsFor(grace)).toEqual(["grace.nextlevelpanel.site", "portal.gracechurch.ph"]);
    expect(dnsRecordsFor(grace)).toHaveLength(2);
  });

  it("keeps church branding white-label, never CCOS", () => {
    const grace = sampleChurches[0];
    if (!grace) throw new Error("Missing fixture");
    const branding = brandingFor(grace);
    expect(branding.portalTitle).toBe("Grace Community Church");
    expect(branding.primaryColor).toBe("#172B4D");
    expect(branding.accentColor).toBe("#315EAB");
  });

  it("totals only active churches for the active counter", () => {
    const totals = statusTotals(sampleChurches);
    expect(totals.total).toBe(sampleChurches.length);
    expect(totals.active).toBe(2);
    expect(totals.members).toBe(1662);
    expect(totals.admins).toBe(4);
  });
});
