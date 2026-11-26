import { afterEach, describe, expect, it } from "vitest";
import { applyChurchTheme, tabIconHref } from "@/lib/church-theme";

/**
 * A church's own mark in its own browser tab.
 *
 * These tests drive a real DOM the way a browser does: the page declares three
 * icon links, a church's brand is applied, and the links must end up pointing at
 * the church's file. The undo path is tested too, because a visitor who leaves a
 * church's page must not keep that church's icon on the platform's own address.
 */

function headWithPlatformIcons() {
  document.head.innerHTML = "";
  const add = (rel: string, href: string, extra: Record<string, string> = {}) => {
    const link = document.createElement("link");
    link.rel = rel;
    link.href = href;
    for (const [key, value] of Object.entries(extra)) link.setAttribute(key, value);
    document.head.appendChild(link);
  };
  add("icon", "/favicon.ico", { type: "image/x-icon" });
  add("icon", "/favicon.png", { type: "image/png", sizes: "512x512" });
  add("apple-touch-icon", "/apple-touch-icon.png", { sizes: "180x180" });
}

const brand = {
  id: "cch_a",
  slug: "grace",
  name: "Grace Church",
  logoUrl: null,
  faviconUrl: null,
  primaryColor: "#1d4ed8",
  accentColor: "#0d9488",
};

afterEach(() => {
  document.head.innerHTML = "";
  document.documentElement.removeAttribute("style");
});

describe("the file a church's tab shows", () => {
  it("prefers the uploaded favicon", () => {
    expect(tabIconHref({ faviconUrl: "https://files.coss.life/grace/icon.png", logoUrl: "https://files.coss.life/grace/logo.png" })).toBe(
      "https://files.coss.life/grace/icon.png",
    );
  });

  it("falls back to the square logo when only a logo was uploaded", () => {
    expect(tabIconHref({ faviconUrl: null, logoUrl: "https://files.coss.life/grace/logo.png" })).toBe(
      "https://files.coss.life/grace/logo.png",
    );
  });

  it("uses the Apple icon when that is the only file", () => {
    expect(tabIconHref({ appleTouchIconUrl: "https://files.coss.life/grace/touch.png" })).toBe(
      "https://files.coss.life/grace/touch.png",
    );
  });

  it("refuses anything that is not a real web address", () => {
    // An empty box, a leftover placeholder and a bare file name are all refused,
    // so a mistyped field never becomes a broken tab icon.
    expect(tabIconHref({ faviconUrl: "", logoUrl: "   " })).toBeNull();
    expect(tabIconHref({ faviconUrl: "grace-icon.png" })).toBeNull();
    expect(tabIconHref({ faviconUrl: "http://insecure.test/icon.png" })).toBeNull();
  });

  it("has nothing to offer when the church supplied no mark at all", () => {
    expect(tabIconHref({})).toBeNull();
  });
});

describe("applying a church's brand to the page", () => {
  it("points every icon link at the church's file and undoes it on leaving", () => {
    headWithPlatformIcons();
    const undo = applyChurchTheme({ ...brand, faviconUrl: "https://files.coss.life/grace/icon.png" });

    const icons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'));
    expect(icons).toHaveLength(2);
    for (const link of icons) {
      expect(link.href).toBe("https://files.coss.life/grace/icon.png");
      // The old type and size no longer describe the new file, so they are gone.
      expect(link.hasAttribute("type")).toBe(false);
      expect(link.hasAttribute("sizes")).toBe(false);
    }
    const apple = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    // The church has no Apple icon of its own, so its favicon stands in.
    expect(apple?.href).toBe("https://files.coss.life/grace/icon.png");

    undo();
    expect(icons[0]?.href).toBe(`${location.protocol}//${location.host}/favicon.ico`);
    expect(icons[1]?.href).toBe(`${location.protocol}//${location.host}/favicon.png`);
    expect(apple?.href).toBe(`${location.protocol}//${location.host}/apple-touch-icon.png`);
  });

  it("leaves the platform's icons alone when the church has no mark", () => {
    headWithPlatformIcons();
    applyChurchTheme({ ...brand, faviconUrl: null, logoUrl: null });
    const icons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'));
    for (const link of icons) expect(link.href).toContain("/favicon");
  });

  it("does nothing at all when there is no church", () => {
    headWithPlatformIcons();
    const undo = applyChurchTheme(undefined);
    expect(document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href).toContain("/favicon.ico");
    expect(typeof undo).toBe("function");
  });
});
