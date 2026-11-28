import { useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { PortalSkeleton } from "@/components/portal-skeletons";
import { LOADING_TEXT, useLoadingGate } from "@/lib/use-loading-gate";
import { AuthContext, authQuery, domainChurchQuery } from "@/lib/auth-query";
import { ChurchLanding } from "@/features/church-landing/ChurchLanding";
import { showsPublicSite } from "@/features/church-landing/public-site";
import { ShieldCheck, PowerOff } from "lucide-react";
import { applyChurchTheme } from "@/lib/church-theme";
import { isModuleActive, PlatformSessionError } from "@/lib/auth-directory";
import { demoChurch, demoEnabledModules, isDemoMode } from "@/lib/demo-church";
import { currentHostResolution, servesDeveloperConsole } from "@/lib/host-resolution";
import { PlatformLanding } from "@/features/platform-landing/PlatformLanding";
import { YesTeamLanding } from "@/features/yesteam/YesTeamLanding";
/** The one church address that shows a ministry page instead of the church page. */
const YOUTH_MINISTRY_SLUG = "yesteam";

export function PortalSession({ children }: { children: ReactNode }) {
  const { data, isPending, error } = useQuery(authQuery);
  // The session check is the portal's first real wait, so the skeleton is held
  // under the same gate as every other screen and released together with the
  // shell. A blank return before the gate keeps the page from flashing a
  // placeholder for a single frame.
  const loadingGate = useLoadingGate(isPending, Boolean(data));
  const navigate = useNavigate(); const pathname = useRouterState({ select: s => s.location.pathname });
  const section = useRouterState({ select: s => (s.location.search as { section?: string }).section ?? "overview" });
  const user = data?.authenticated ? data.user : undefined;
  // Demo mode lets a visitor with no account in, and only as far as the bundled demo
  // church: every portal write refuses the demo id, so nothing can reach the database.
  const demo = !data?.authenticated && isDemoMode();
  // Where this page is running: the platform's own address, or a church's. A
  // church host is never offered the console, and the platform root never shows
  // a church's welcome page.
  const host = currentHostResolution();
  const platformRoot = servesDeveloperConsole(host);
  // A visitor with no account on a church's own address sees that church's public
  // welcome page. Only the entry path qualifies: any other route still asks them
  // to sign in, so no portal page is reachable without an account.
  const { data: hostChurch, isPending: hostPending } = useQuery({ ...domainChurchQuery, enabled: !isPending && !data?.authenticated && !demo && pathname === "/" && !platformRoot });
  useEffect(() => applyChurchTheme(user?.church), [user]);
  // The console only exists on the platform's own address. Redirecting from here
  // regardless of host is what carried a church's visitor to /dev on that
  // church's own domain, so the console is only offered where it is served.
  useEffect(() => { if (error instanceof PlatformSessionError && platformRoot) void navigate({ to: "/dev" }); }, [error, navigate, platformRoot]);
  // Signed out: the entry path shows a church's welcome page when the request
  // arrived on that church's own address. Every other case — and the platform's
  // own host — still goes to the sign-in screen, so no portal page opens without
  // an account.
  useEffect(() => {
    if (!data || data.authenticated || data.developer || demo) return;
    // The platform's own root is the product page, so a signed-out arrival there
    // is not turned away to a sign-in screen it did not ask for.
    if (platformRoot && pathname === "/") return;
    // A church address with nothing to show — the module switched off, or the
    // page still a draft — asks the visitor to sign in, exactly like any other
    // address that has no public page. Before, only a missing church did that,
    // so an unpublished page stayed live for everyone.
    if (pathname !== "/" || (!hostPending && !showsPublicSite(hostChurch))) void navigate({ to: "/login", search: {} });
  }, [data, demo, hostChurch, hostPending, navigate, pathname, platformRoot]);
  if (isPending) return loadingGate ? <PortalSkeleton label={LOADING_TEXT} /> : null;
  if (error) return <div role="alert" className="grid min-h-screen place-items-center bg-background text-sm text-destructive">Could not verify your session. Please refresh.</div>;
  // The platform's own address is the shop window: a visitor who is not signed in
  // sees the product page there, never a church's portal. Each church has its own
  // address to sign in at, and a signed-in church user keeps the dashboard here.
  if (platformRoot && pathname === "/" && data && !data.authenticated && !data.developer && !demo) {
    return <PlatformLanding />;
  }
  // Signed out on a church address: the public welcome page comes before the portal.
  // Only a church with a page to show gets one; the module switch and the publish
  // switch both decide, and a church that is turned away is sent to sign in above.
  const publicSite = hostChurch && showsPublicSite(hostChurch) ? hostChurch : null;
  if (data && !data.authenticated && !data.developer && !demo && pathname === "/" && publicSite) {
    // One address gets the ministry's own page instead of the standard church
    // welcome page: the youth group has its own brand and its own photographs.
    // Everything behind it — the calendar, the events page — is still the church's.
    if (publicSite.slug === YOUTH_MINISTRY_SLUG) {
      return <YesTeamLanding slug={publicSite.slug} />;
    }
    return <ChurchLanding provided={publicSite} />;
  }
  // A visitor with no account and no public page to show is on their way to the
  // sign-in screen; the entry path used to fall through to the dashboard here,
  // which flashed a screen they may not see before the redirect landed.
  if (!data || (!data.authenticated && !data.developer && !demo)) return null;
  // Older cached or incomplete responses must not reach the church shell.
  if (data.authenticated && (!user?.church || !user.permissions)) return <div role="alert" className="grid min-h-screen place-items-center bg-background text-sm text-destructive">Your church session is incomplete. Please sign in again.</div>;
  // Branding is part of a church's settings: the server guard checks the
  // "settings" permission, so the page must not look for a "branding" module
  // or grant that no role holds — that mismatch is what showed "Access restricted".
  const resource = pathname.startsWith("/members") ? "membership" : pathname.startsWith("/ministries") ? "ministries" : pathname.startsWith("/branding") ? "settings" : pathname === "/" ? "dashboard" : pathname.slice(1).split("/")[0] ?? "dashboard";
  const denied = data.authenticated && !user?.permissions?.[resource === "finance" ? `finance.${section}` : resource]?.["read"];
  // A module the developer console left off is closed to every role, the
  // Platform Owner included, even when the address is typed directly.
  // The demo carries its own module list: a module it cannot fill would open on a
  // "could not load" card, so a typed address is turned away here as well.
  const demoModules = demo ? demoEnabledModules : undefined;
  const moduleOff = resource !== "dashboard" && (data.authenticated ? !isModuleActive(user?.church, resource) : demoModules ? !demoModules.includes(resource) : false);
  return <AuthContext.Provider value={data}>{moduleOff ? <div className="grid min-h-screen place-items-center bg-background p-6"><div className="max-w-sm text-center"><PowerOff className="mx-auto mb-3 h-6 w-6 text-muted-foreground" /><h1 className="text-lg font-semibold">Module not activated</h1><p className="mt-2 text-sm text-muted-foreground">This module is not enabled for {user?.church.name ?? demoChurch.name}. Contact your platform administrator to activate it.</p><a href="/" className="mt-4 block text-sm text-primary">Back to dashboard</a></div></div> : denied ? <div className="grid min-h-screen place-items-center bg-background p-6"><div className="text-center"><ShieldCheck className="mx-auto mb-3 h-6 w-6 text-muted-foreground" /><h1 className="text-lg font-semibold">Access restricted</h1><p className="mt-2 text-sm text-muted-foreground">Ask your church administrator for access to this page.</p><a href="/login" className="mt-4 block text-sm text-primary">Return to sign in</a></div></div> : children}</AuthContext.Provider>;
}
