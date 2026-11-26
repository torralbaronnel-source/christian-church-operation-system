// Which pages bring their own full-screen frame, instead of the church app shell.
//
// Why this exists: these are the public side of CCOS — the marketing page, the
// request form, the terms, the sign-in screen and the developer console. The
// church shell means "you are inside a church workspace", so wrapping one of
// them in it puts a church sidebar around a page that has nothing to do with a
// church (in demo mode it even printed "Demo Church — sample data" over the
// request form). The list lives here rather than inline in the root layout, so a
// test can hold it to its rules.
//
// The console now has its own address (`dev.coss.life`, see platform-domain.ts),
// so the second argument below decides the same thing for the whole console
// site at once.

const PLATFORM_LEVEL_PATHS: readonly string[] = [
  "/platform",
  "/get-started",
  "/terms",
  "/privacy",
  "/login",
  "/dev",
  "/console",
];

/**
 * One spelling of a path, so "/get-started/" and "/get-started" agree.
 *
 * A typed address can arrive with a trailing slash; without this the request
 * form fell back into the church shell for that spelling.
 */
export function normalizePathname(pathname: string): string {
  if (!pathname) return "/";
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

/**
 * Does this page render on its own, outside the church app shell?
 *
 * `onConsoleHost` carries one more rule: the console's own address is a whole
 * separate site, so *every* path there is its own page — the console front page
 * at `/`, the console workspace at `/console` — and none of it belongs inside a
 * church's sidebar.
 */
export function isPlatformLevelPath(pathname: string, onConsoleHost = false): boolean {
  if (onConsoleHost) return true;
  const path = normalizePathname(pathname);
  // The console has nested sections (/console, /console/requests…), so it is a
  // prefix, and so is the old /dev address that now only forwards there.
  if (path === "/dev" || path.startsWith("/dev/")) return true;
  if (path === "/console" || path.startsWith("/console/")) return true;
  // A permanent member pass opens a page of its own: the person holding the card
  // has no account, so dropping them into a church's sidebar would ask them to
  // sign in to see the card in their hand.
  if (path === "/q" || path.startsWith("/q/")) return true;
  return PLATFORM_LEVEL_PATHS.includes(path);
}
