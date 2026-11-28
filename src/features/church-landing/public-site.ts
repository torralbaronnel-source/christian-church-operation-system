// Whether a church address shows a public page at all, or sends the visitor
// straight to sign in.
//
// Two things used to be checked nowhere: the `landing-page` module the developer
// console can switch off, and the church's own publish switch. A church whose
// page was unpublished, or whose module was off, still served its welcome page to
// every visitor — the address looked live while the studio said it was not.
//
// One rule is shared by the redirect and by the page, so the two can never
// disagree about it.

import { isModuleActive } from "@/lib/auth-directory";

/** The module that owns a church's public page. */
export const LANDING_PAGE_MODULE = "landing-page";

export type PublicSiteChurch = {
  enabledModules?: string[] | undefined;
  landingPagePublished?: boolean | null | undefined;
};

/**
 * Should this church's address show its public page?
 *
 * The module must be on — a module the console left off is off for everyone,
 * the Platform Owner included. Then the page must be published: an unpublished
 * page is a draft, and a draft is not something a visitor is shown. A church that
 * has never opened the studio has no row at all, and that counts as published,
 * which keeps its starter page working exactly as before.
 */
export function showsPublicSite(church: PublicSiteChurch | null | undefined): boolean {
  if (!church) return false;
  if (!isModuleActive(church, LANDING_PAGE_MODULE)) return false;
  return church.landingPagePublished !== false;
}
