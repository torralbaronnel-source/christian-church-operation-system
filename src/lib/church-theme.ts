import type { ChurchBrand } from "./auth-directory";
/** Tenant branding only changes semantic tokens, never component-specific colors. */
export function applyChurchTheme(church?: ChurchBrand) {
  if (!church) return () => undefined;
  const root = document.documentElement;
  const oldPrimary = root.style.getPropertyValue("--primary"); const oldRing = root.style.getPropertyValue("--ring");
  if (/^#[\da-f]{6}$/i.test(church.primaryColor)) root.style.setProperty("--primary", church.primaryColor);
  if (/^#[\da-f]{6}$/i.test(church.accentColor)) root.style.setProperty("--ring", church.accentColor);
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]'); const oldIcon = icon?.href;
  if (icon && church.faviconUrl && /^https:\/\//i.test(church.faviconUrl)) icon.href = church.faviconUrl;
  return () => { root.style.setProperty("--primary", oldPrimary); root.style.setProperty("--ring", oldRing); if (icon && oldIcon) icon.href = oldIcon; };
}