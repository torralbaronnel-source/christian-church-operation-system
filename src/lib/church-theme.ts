import type { ChurchBrand } from "./auth-directory";
import { contrastingForeground, isHexColor, withAlpha } from "./color-contrast";

/**
 * The browser tab an address shows. A church may upload two files; either one
 * is allowed to stand in for the other, because a congregation that supplied
 * only a square logo still expects its own mark in the tab rather than the
 * platform's.
 */
export type TabIcon = {
  faviconUrl?: string | null | undefined;
  appleTouchIconUrl?: string | null | undefined;
  logoIconUrl?: string | null | undefined;
  logoUrl?: string | null | undefined;
};

/** The first of the four uploaded marks that is actually a web address. */
export function tabIconHref(church: TabIcon): string | null {
  for (const candidate of [
    church.faviconUrl,
    church.appleTouchIconUrl,
    church.logoIconUrl,
    church.logoUrl,
  ]) {
    const value = candidate?.trim() ?? "";
    if (/^https:\/\/[^\s]+$/i.test(value)) return value;
  }
  return null;
}

/** The three sidebar looks a church can choose between. */
export type SidebarStyle = "light" | "brand" | "dark";

/** The four corner-radius steps, in rems. */
export const radiusMap: Record<string, string> = {
  compact: "0.25rem", // 4px
  standard: "0.375rem", // 6px
  rounded: "0.5rem", // 8px
  smooth: "0.75rem", // 12px
};

export function isSidebarStyle(value: unknown): value is SidebarStyle {
  return value === "light" || value === "brand" || value === "dark";
}

/**
 * The sidebar surface and its text colours for a chosen style.
 *
 * `brand` is painted with the church's own primary colour, so its text colour is
 * the calculated contrast colour rather than a fixed white — a church with a
 * pale primary still gets readable menu labels. `dark` is a fixed charcoal, so
 * its colours are fixed too.
 */
export function sidebarPalette(
  style: SidebarStyle,
  primary: string,
  accent: string,
): { surface: string; foreground: string; muted: string; activeSurface: string; activeForeground: string; border: string } {
  if (style === "brand" && isHexColor(primary)) {
    const onPrimary = contrastingForeground(primary);
    return {
      surface: primary,
      foreground: onPrimary,
      muted: withAlpha(onPrimary, 0.75),
      activeSurface: isHexColor(accent) ? accent : withAlpha(onPrimary, 0.16),
      activeForeground: contrastingForeground(isHexColor(accent) ? accent : primary),
      border: withAlpha(onPrimary, 0.18),
    };
  }
  if (style === "dark") {
    return {
      surface: "#0B0F19",
      foreground: "#F4F4F5",
      muted: "#A1A1AA",
      activeSurface: isHexColor(accent) ? withAlpha(accent, 0.22) : "#1F2937",
      activeForeground: "#FFFFFF",
      border: "rgba(255,255,255,0.10)",
    };
  }
  return {
    surface: "#FFFFFF",
    foreground: "#334155",
    muted: "#64748B",
    activeSurface: isHexColor(accent) ? withAlpha(accent, 0.12) : "#F1F5F9",
    activeForeground: isHexColor(primary) ? primary : "#172B4D",
    border: "rgba(15,23,42,0.10)",
  };
}

/**
 * Tenant branding only changes semantic tokens, never component-specific colors.
 *
 * Every value is written to the document root and handed back as an undo
 * function, so leaving a church's portal restores the neutral platform theme.
 */
export function applyChurchTheme(church?: ChurchBrand) {
  if (!church) return () => undefined;
  const root = document.documentElement;
  const keys = [
    "--primary",
    "--primary-foreground",
    "--accent",
    "--accent-foreground",
    "--ring",
    "--radius",
    "--sidebar",
    "--sidebar-foreground",
    "--sidebar-accent",
    "--sidebar-accent-foreground",
    "--sidebar-border",
  ] as const;
  const previous = new Map(keys.map((key) => [key, root.style.getPropertyValue(key)] as const));

  if (isHexColor(church.primaryColor)) {
    root.style.setProperty("--primary", church.primaryColor);
    root.style.setProperty("--primary-foreground", contrastingForeground(church.primaryColor));
  }
  if (isHexColor(church.accentColor)) {
    root.style.setProperty("--accent", church.accentColor);
    root.style.setProperty("--accent-foreground", contrastingForeground(church.accentColor));
    root.style.setProperty("--ring", withAlpha(church.accentColor, 0.5));
  }
  if (church.borderRadius && radiusMap[church.borderRadius]) {
    root.style.setProperty("--radius", radiusMap[church.borderRadius] as string);
  }

  const style: SidebarStyle = isSidebarStyle(church.sidebarStyle) ? church.sidebarStyle : "light";
  if (style !== "light") {
    const palette = sidebarPalette(style, church.primaryColor, church.accentColor);
    root.style.setProperty("--sidebar", palette.surface);
    root.style.setProperty("--sidebar-foreground", palette.foreground);
    root.style.setProperty("--sidebar-accent", palette.activeSurface);
    root.style.setProperty("--sidebar-accent-foreground", palette.activeForeground);
    root.style.setProperty("--sidebar-border", palette.border);
  }

  // Every icon link in the head is rewritten, not just the first one: the page
  // declares a .ico, a .png and an Apple touch icon, and a browser picks among
  // them by size. Changing only the first leaves a church's tab inconsistent
  // between a desktop and a phone.
  const icons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'));
  const oldIcons = icons.map((link) => link.href);
  const iconHref = tabIconHref(church);
  if (iconHref) {
    for (const link of icons) {
      link.href = iconHref;
      link.removeAttribute("type");
      link.removeAttribute("sizes");
    }
  }

  const apple = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  const oldApple = apple?.href;
  const appleHref = church.appleTouchIconUrl?.trim() || iconHref;
  if (apple && appleHref && /^https:\/\//i.test(appleHref)) apple.href = appleHref;

  return () => {
    for (const [key, value] of previous) root.style.setProperty(key, value);
    icons.forEach((link, index) => {
      const had = oldIcons[index];
      if (had) link.href = had;
    });
    if (apple && oldApple) apple.href = oldApple;
  };
}
