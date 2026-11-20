import { describe, expect, it } from "vitest";
import { extractHost, isPlatformHost, normalizeDomain } from "@/lib/host-resolution";
import { DEFAULT_PLATFORM_DOMAIN, churchSubdomainFor, edgeTargetDefault, platformDomain } from "@/lib/platform-domain";

describe("normalizeDomain", () => {
  it("strips protocol, port, path and trailing dot", () => {
    expect(normalizeDomain("https://Portal.GraceChurch.ph:8443/login")).toBe("portal.gracechurch.ph");
    expect(normalizeDomain("  grace.nextlevelpanel.site.  ")).toBe("grace.nextlevelpanel.site");
    expect(normalizeDomain(null)).toBe("");
  });
});

describe("platform domain", () => {
  it("derives church subdomains and the edge target from one setting", () => {
    expect(platformDomain()).toBe(DEFAULT_PLATFORM_DOMAIN);
    expect(churchSubdomainFor("grace")).toBe(`grace.${DEFAULT_PLATFORM_DOMAIN}`);
    expect(edgeTargetDefault()).toBe(`edge.${DEFAULT_PLATFORM_DOMAIN}`);
  });
});

describe("isPlatformHost", () => {
  it("treats the platform and its preview hosts as platform", () => {
    expect(isPlatformHost(DEFAULT_PLATFORM_DOMAIN)).toBe(true);
    expect(isPlatformHost("localhost")).toBe(true);
    expect(isPlatformHost("id-preview--abc.lovable.app")).toBe(true);
    expect(isPlatformHost("id-preview--abc.lovableproject.com")).toBe(true);
    expect(isPlatformHost("preview.lovable.dev")).toBe(true);
    expect(isPlatformHost("portal.gracechurch.ph")).toBe(false);
  });
});

describe("extractHost", () => {
  it("prefers the forwarded host over the internal request URL", () => {
    const resolved = extractHost({ forwardedHost: churchSubdomainFor("grace"), url: "http://localhost:8080/login" });
    expect(resolved.rawHost).toBe(churchSubdomainFor("grace"));
    expect(resolved.subdomainSlug).toBe("grace");
    expect(resolved.isPlatformRoot).toBe(false);
  });

  it("resolves a church subdomain as a tenant, not the platform root", () => {
    const resolved = extractHost({ host: churchSubdomainFor("grace"), url: "http://localhost/" });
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
    const resolved = extractHost({ url: `https://${DEFAULT_PLATFORM_DOMAIN}/login` });
    expect(resolved.isPlatformRoot).toBe(true);
    expect(resolved.customDomain).toBeNull();
    expect(resolved.subdomainSlug).toBeNull();
  });

  it("reads only the first host when a proxy stacks several into one header", () => {
    const resolved = extractHost({ forwardedHost: `${churchSubdomainFor("grace")}, edge.example.com`, url: "http://localhost/" });
    expect(resolved.rawHost).toBe(churchSubdomainFor("grace"));
    expect(resolved.subdomainSlug).toBe("grace");
    expect(resolved.customDomain).toBeNull();
  });

  it("does not mistake a comma-separated preview host for a church domain", () => {
    const resolved = extractHost({
      forwardedHost: "id-preview--abc.lovable.app, proxy.internal",
      url: "http://localhost:8080/login",
    });
    expect(resolved.rawHost).toBe("id-preview--abc.lovable.app");
    expect(resolved.isPlatformRoot).toBe(true);
    expect(resolved.customDomain).toBeNull();
  });
});
