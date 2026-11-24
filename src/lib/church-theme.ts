import type { ChurchBrand } from "./auth-directory";
import { contrastingForeground, isHexColor, withAlpha } from "./color-contrast";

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

  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const oldIcon = icon?.href;
  const iconHref = church.logoIconUrl ?? church.faviconUrl;
  if (icon && iconHref && /^https:\/\//i.test(iconHref)) icon.href = iconHref;

  const apple = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  const oldApple = apple?.href;
  if (apple && church.appleTouchIconUrl && /^https:\/\//i.test(church.appleTouchIconUrl)) {
    apple.href = church.appleTouchIconUrl;
  }

  return () => {
    for (const [key, value] of previous) root.style.setProperty(key, value);
    if (icon && oldIcon) icon.href = oldIcon;
    if (apple && oldApple) apple.href = oldApple;
  };
}
