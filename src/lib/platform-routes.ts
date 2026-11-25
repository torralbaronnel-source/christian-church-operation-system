// Which pages bring their own full-screen frame, instead of the church app shell.
//
// Why this exists: these are the public side of CCOS — the marketing page, the
// request form, the terms, the sign-in screen and the developer console. The
// church shell means "you are inside a church workspace", so wrapping one of
// them in it puts a church sidebar around a page that has nothing to do with a
// church (in demo mode it even printed "Demo Church — sample data" over the
// request form). The list lives here rather than inline in the root layout, so a
// test can hold it to its rules.

const PLATFORM_LEVEL_PATHS: readonly string[] = [
  "/platform",
  "/get-started",
  "/terms",
  "/privacy",
  "/login",
  "/dev",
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

/** Does this page render on its own, outside the church app shell? */
export function isPlatformLevelPath(pathname: string): boolean {
  const path = normalizePathname(pathname);
  // The console has nested sections (/dev, /dev/requests…), so it is a prefix.
  if (path === "/dev" || path.startsWith("/dev/")) return true;
  return PLATFORM_LEVEL_PATHS.includes(path);
}
