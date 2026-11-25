import { afterEach, describe, expect, it, vi } from "vitest";

import { apiBaseFor, apiUrl } from "@/lib/api-base";
import { extractHost } from "@/lib/host-resolution";

const CONFIGURED = "https://api.coss.life";

describe("which API a page calls", () => {
  it("sends a church portal to its own address, so no second name must resolve", () => {
    const host = extractHost({ url: "https://yesteam.coss.life/login" });
    expect(host.subdomainSlug).toBe("yesteam");
    expect(apiBaseFor(host, CONFIGURED)).toBe("");
  });

  it("keeps the configured API host on the platform's own address", () => {
    const host = extractHost({ url: "https://coss.life/platform" });
    expect(host.subdomainSlug).toBeNull();
    expect(apiBaseFor(host, CONFIGURED)).toBe(CONFIGURED);
  });

  it("strips a trailing slash so joined paths never double up", () => {
    const host = extractHost({ url: "https://coss.life/" });
    expect(apiBaseFor(host, "https://api.coss.life/")).toBe("https://api.coss.life");
  });

  it("treats the platform's own labels as the platform, not as churches", () => {
    // `api`, `files` and `edge` are refused as church slugs, so they can never
    // be a tenant — a page there must not start calling itself.
    for (const url of ["https://api.coss.life/", "https://files.coss.life/", "https://edge.coss.life/"]) {
      expect(apiBaseFor(extractHost({ url }), CONFIGURED)).toBe(CONFIGURED);
    }
  });

  it("uses the same host when nothing is configured", () => {
    const host = extractHost({ url: "https://coss.life/" });
    expect(apiBaseFor(host, undefined)).toBe("");
    expect(apiBaseFor(host, "   ")).toBe("");
  });
});

describe("in the browser", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks the church's own address for its API", () => {
    vi.stubGlobal("window", {
      location: { href: "https://yesteam.coss.life/login?church=yesteam", hostname: "yesteam.coss.life" },
    });
    // A relative address: the browser resolves it against the page it is on,
    // which is the one host we know the visitor can reach.
    expect(apiUrl("/api/auth/churches/yesteam")).toBe("/api/auth/churches/yesteam");
  });
});
