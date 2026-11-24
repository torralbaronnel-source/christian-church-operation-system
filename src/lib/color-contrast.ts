// WCAG 2.1 contrast maths for church branding.
//
// Why this exists: a church may pick gold, lime or pale yellow as its primary
// colour. Painting white text on those makes every button unreadable, so the
// foreground is calculated from the background instead of guessed. Nothing here
// touches the database: it is pure arithmetic on a hex string.

const HEX = /^#[\da-f]{6}$/i;

/** True when the string is a plain 6-digit hex colour like `#172B4D`. */
export function isHexColor(value: string | null | undefined): value is string {
  return Boolean(value) && HEX.test(value as string);
}

/** One colour channel, linearised as WCAG 2.1 defines it. */
function channel(value: number): number {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** Relative luminance of a hex colour: 0 is black, 1 is white. */
export function relativeLuminance(hex: string): number {
  if (!isHexColor(hex)) return 1;
  const clean = hex.replace("#", "");
  return (
    0.2126 * channel(parseInt(clean.slice(0, 2), 16)) +
    0.7152 * channel(parseInt(clean.slice(2, 4), 16)) +
    0.0722 * channel(parseInt(clean.slice(4, 6), 16))
  );
}

/** Contrast ratio between two colours, from 1:1 to 21:1. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

export const lightForeground = "#ffffff";
export const darkForeground = "#0f172a";

/**
 * Text colour that reads best on this background.
 *
 * `#ffffff` or `#0f172a`, whichever gives the higher contrast ratio — so a
 * church's yellow button gets dark text and its navy button gets white text,
 * and no button ever ships unreadable.
 */
export function contrastingForeground(hex: string): typeof lightForeground | typeof darkForeground {
  if (!isHexColor(hex)) return lightForeground;
  return contrastRatio(hex, lightForeground) >= contrastRatio(hex, darkForeground)
    ? lightForeground
    : darkForeground;
}

/** `#RRGGBB` plus an alpha byte, for tinted surfaces and focus rings. */
export function withAlpha(hex: string, alpha: number): string {
  if (!isHexColor(hex)) return "transparent";
  const byte = Math.max(0, Math.min(255, Math.round(alpha * 255)))
    .toString(16)
    .padStart(2, "0");
  return `${hex}${byte}`;
}

/** A plain-language verdict for the preview panel: AA is 4.5:1 for body text. */
export function contrastVerdict(background: string, foreground: string): string {
  const ratio = contrastRatio(background, foreground);
  const rounded = ratio.toFixed(1);
  if (ratio >= 7) return `${rounded}:1 — passes AAA`;
  if (ratio >= 4.5) return `${rounded}:1 — passes AA`;
  if (ratio >= 3) return `${rounded}:1 — large text only`;
  return `${rounded}:1 — too low to read`;
}
