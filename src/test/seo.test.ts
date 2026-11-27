import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { faqStructuredData, pageDescription, pageTitle, siteUrl, structuredData } from "@/lib/seo";

/**
 * The two public files and the product page's metadata.
 *
 * A robots file that blocks the product page, or a metadata blob that describes
 * the wrong product, is invisible in the app and only shows up in a search
 * result weeks later. These read the shipped files so that cannot happen quietly.
 */

function publicFile(name: string): string {
  return readFileSync(resolve(process.cwd(), "public", name), "utf8");
}

describe("the product page metadata", () => {
  it("keeps the title and description within what a search result shows", () => {
    expect(pageTitle.length).toBeGreaterThan(20);
    expect(pageTitle.length).toBeLessThan(65);
    expect(pageDescription.length).toBeGreaterThan(70);
    expect(pageDescription.length).toBeLessThan(160);
  });

  it("names the product and the address it lives at", () => {
    expect(pageTitle).toContain("COSS.life");
    expect(siteUrl).toBe("https://coss.life");
    expect(pageDescription.toLowerCase()).toContain("church");
  });

  it("describes itself with structured data a crawler can read", () => {
    expect(structuredData["@type"]).toBe("SoftwareApplication");
    expect(structuredData.name).toBe("COSS.life");
    expect(structuredData.url).toBe("https://coss.life");
    expect(structuredData.featureList.length).toBeGreaterThan(4);
    // No price is published, so no number is claimed.
    expect(JSON.stringify(structuredData)).not.toMatch(/"price"\s*:\s*\d/);
  });

  it("answers the questions the page actually shows", () => {
    expect(faqStructuredData.mainEntity.length).toBeGreaterThan(3);
    for (const entry of faqStructuredData.mainEntity) {
      expect(entry.name.endsWith("?")).toBe(true);
      expect(entry.acceptedAnswer.text.length).toBeGreaterThan(40);
    }
  });
});

describe("public/robots.txt", () => {
  const robots = publicFile("robots.txt");

  it("lets crawlers reach the product page and the request form", () => {
    expect(robots).toMatch(/User-agent: \*/);
    expect(robots).toMatch(/^Allow: \/$/m);
    expect(robots).toMatch(/^Allow: \/get-started$/m);
    expect(robots).toMatch(/^Allow: \/platform$/m);
  });

  it("keeps the signed-in app and the API out of a search index", () => {
    for (const path of ["/members", "/finance", "/attendance", "/prayer", "/dev", "/api/"]) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
  });

  it("points at a sitemap, and only one the site really serves", () => {
    // A Sitemap line naming a file that does not exist is worse than no line at
    // all: it tells a crawler the site is broken. This test used to forbid the
    // line outright, because no sitemap was served. One is served now, so the
    // rule it was protecting is checked directly — the file must exist, must be
    // a real urlset, and must list the pages worth finding.
    const declared = robots.match(/^Sitemap:\s*(\S+)$/m);
    expect(declared).not.toBeNull();
    expect(declared![1]).toBe("https://coss.life/sitemap.xml");

    const sitemap = publicFile("sitemap.xml");
    expect(sitemap).toContain("<urlset");
    for (const page of ["https://coss.life/", "/platform", "/get-started"]) {
      expect(sitemap).toContain(page);
    }
  });
});

describe("public/llm.txt", () => {
  const llm = publicFile("llm.txt");

  it("introduces the product by its real name and address", () => {
    expect(llm).toContain("# COSS.life - Church Operations System (CCOS)");
    expect(llm).toContain("https://coss.life");
  });

  it("lists the pages that exist", () => {
    for (const page of ["https://coss.life/", "/platform", "/get-started", "/login", "/terms", "/privacy"]) {
      expect(llm).toContain(page);
    }
  });

  it("claims no price, because none has been set", () => {
    expect(llm).toMatch(/quoted per church/i);
    expect(llm).not.toMatch(/[₱$]\s?\d/);
  });
});
