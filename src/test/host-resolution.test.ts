import { describe, expect, it } from "vitest";
import { extractHost, isPlatformHost, normalizeDomain } from "@/lib/host-resolution";

describe("normalizeDomain", () => {
  it("strips protocol, port, path and trailing dot", () => {
    expect(normalizeDomain("https://Portal.GraceChurch.ph:8443/login")).toBe("portal.gracechurch.ph");
    expect(normalizeDomain("  grace.ccos.app.  ")).toBe("grace.ccos.app");
    expect(normalizeDomain(null)).toBe("");
  });
});

describe("isPlatformHost", () => {
  it("treats the platform and its preview hosts as platform", () => {
    expect(isPlatformHost("ccos.app")).toBe(true);
    expect(isPlatformHost("localhost")).toBe(true);
    expect(isPlatformHost("id-preview--abc.lovable.app")).toBe(true);
    expect(isPlatformHost("portal.gracechurch.ph")).toBe(false);
  });
});

describe("extractHost", () => {
  it("prefers the forwarded host over the internal request URL", () => {
    const resolved = extractHost({ forwardedHost: "grace.ccos.app", url: "http://localhost:8080/login" });
    expect(resolved.rawHost).toBe("grace.ccos.app");
    expect(resolved.subdomainSlug).toBe("grace");
    expect(resolved.isPlatformRoot).toBe(false);
  });

  it("resolves a church subdomain as a tenant, not the platform root", () => {
    const resolved = extractHost({ host: "grace.ccos.app", url: "http://localhost/" });
    expect(resolved.subdomainSlug).toBe("grace");
    expect(resolved.customDomain).toBeNull();
    expect(resolved.isPlatformRoot).toBe(false);
  });

  it("resolves a custom domain as the tenant", () => {
    const resolved = extractHost({ host: "portal.gracechurch.ph", url: "http://localhost/" });
    expect(resolved.customDomain).toBe("portal.gracechurch.ph");
    expect(resolved.subdomainSlug).toBeNull();
    expect(resolved.isPlatformRoot).toBe(false);
  });

  it("treats the bare platform host as no tenant", () => {
    const resolved = extractHost({ url: "https://ccos.app/login" });
    expect(resolved.isPlatformRoot).toBe(true);
    expect(resolved.customDomain).toBeNull();
    expect(resolved.subdomainSlug).toBeNull();
  });
});
