import { Link, useRouterState } from "@tanstack/react-router";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import {
  Award,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Church,
  Globe,
  HeartHandshake,
  LayoutDashboard,
  LifeBuoy,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { AccountCard } from "@/components/AccountCard";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ministryDirectory } from "@/lib/ministry-directory";
import { financeSections } from "@/lib/finance-sections";
import { visibleMemberViewLinks } from "@/features/membership/membership-directory";
import { profileInitials, themePrefersDark, type AccountProfile } from "@/features/account/account-directory";
import { getAccountProfileFn } from "@/features/account/account.functions";
import { useActiveChurch } from "@/lib/active-church";
import { demoEnabledModules, isDemoMode } from "@/lib/demo-church";
import { useChurchTerminology } from "@/lib/terminology";
import { authRequest, clearSessionToken, useAuth } from "@/lib/auth-query";
import { useQueryClient } from "@tanstack/react-query";

type FixedRoute = "/" | "/events" | "/attendance" | "/members" | "/certificates" | "/support" | "/landing-page" | "/users-roles" | "/settings" | "/branding" | "/prayer";

const systemLinks: { to: FixedRoute; label: string; icon: LucideIcon }[] = [
  // The church website is a system-level setting like branding: same module and
  // resource name as its path, so the section's own read check already gates it.
  { to: "/landing-page", label: "Landing Page", icon: Globe },
  { to: "/branding", label: "Church branding", icon: Palette },
  { to: "/users-roles", label: "User Management", icon: ShieldCheck },
  { to: "/settings", label: "Settings", icon: Settings },
];

/** The three views User Management holds, picked from the sidebar. */
const userManagementViews: { id: string; label: string }[] = [
  { id: "users", label: "Users" },
  { id: "roles", label: "Roles" },
  { id: "permissions", label: "Permissions" },
];

const administrationLinks: { to: FixedRoute; label: string; icon: LucideIcon }[] = [
  { to: "/events", label: "Schedule an Event", icon: CalendarDays },
  { to: "/attendance", label: "Attendance", icon: UserCheck },
  { to: "/members", label: "Church Membership", icon: Users },
  // Prayer sits with the people it cares for, not with the money or the diary.
  { to: "/prayer", label: "Prayer Requests", icon: HeartHandshake },
  { to: "/certificates", label: "Certificates", icon: Award },
  { to: "/support", label: "Support", icon: LifeBuoy },
];

/** The module a sidebar link is gated by, where the path alone does not say it. */
const linkModules: Partial<Record<FixedRoute, string>> = {
  "/members": "membership",
  "/support": "support",
  // Branding is gated by the settings module, because that is what existing
  // churches already have switched on; the read check below also accepts a
  // "branding" grant, so a media lead can reach it without full settings.
  "/branding": "settings",
};

function Navigation({
  collapsed,
  ministriesOpen,
  memberViewsOpen,
  userManagementOpen,
  activePath,
  onToggleMinistries,
  onToggleMemberViews,
  onToggleUserManagement,
  onNavigate,
}: {
  collapsed: boolean;
  ministriesOpen: boolean;
  memberViewsOpen: boolean;
  userManagementOpen: boolean;
  activePath: string;
  onToggleMinistries: () => void;
  onToggleMemberViews: () => void;
  onToggleUserManagement: () => void;
  onNavigate?: () => void;
}) {
  const auth = useAuth();
  // A link shows only when the church has the module switched on in the developer
  // console *and* this person holds read access. Either one missing hides it.
  // The demo offers only the modules that run on this device: the rest would open
  // on a "could not load" card, because a demo visitor has no account.
  const demo = !auth.authenticated && isDemoMode();
  const activeModules = auth.authenticated ? auth.user.church.enabledModules ?? [] : demo ? demoEnabledModules : undefined;
  const moduleOn = (moduleId: string) => activeModules === undefined || activeModules.includes(moduleId);
  const canSee = (moduleId: string, resource: string) =>
    moduleOn(moduleId) && (!auth.authenticated || Boolean(auth.user.permissions[resource]?.["read"]));
  const canRead = (resource: string) => !auth.authenticated || Boolean(auth.user.permissions[resource]?.["read"]);
  const ministryActive = activePath.startsWith("/ministries");
  const activeSection = useRouterState({
    select: (state) => ((state.location.search as { section?: string }).section ?? "overview"),
  });
  // The list picked under Church Membership. "all" is the unfiltered roll.
  const memberView = useRouterState({
    select: (state) => ((state.location.search as { view?: string }).view ?? "all"),
  });
  const memberViews = visibleMemberViewLinks(activeModules);
  // The list picked under User Management. "users" is the default view.
  const userManagementView = useRouterState({
    select: (state) => ((state.location.search as { tab?: string }).tab ?? "users"),
  });
  // The church's own words for the menu: a parish reading "Ministries" is not
  // the same church as one that calls them "Life Groups".
  const terms = useChurchTerminology();
  const itemClass = (active: boolean) =>
    `flex min-h-8 items-center gap-2.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
      active
        ? "bg-accent text-accent-foreground"
        : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
    }`;

  return (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2 py-3">
      <Link
        to="/"
        onClick={onNavigate}
        title={collapsed ? "Dashboard" : undefined}
        className={itemClass(activePath === "/")}
      >
        <LayoutDashboard className="h-4 w-4 shrink-0" />
        {!collapsed && <span>Dashboard</span>}
      </Link>

      <div className="mt-5">
        {!collapsed && (
          <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase text-muted-foreground">
            Administration
          </p>
        )}
        <div className="space-y-0.5">
          {administrationLinks.filter(item => {
            const module = linkModules[item.to] ?? item.to.slice(1);
            // A media lead holds the "branding" grant and not "settings", so the
            // appearance link must accept either one; churches that only grant
            // settings keep the link exactly as before.
            if (item.to === "/branding") {
              return moduleOn(module) && (!auth.authenticated || Boolean(auth.user.permissions["branding"]?.["read"] || auth.user.permissions["settings"]?.["read"]));
            }
            return canSee(module, module);
          }).map(({ to, label, icon: Icon }) => (
            <Fragment key={to}>
              {
                /*
                 * Church Membership carries its own list of views, so it gets a
                 * chevron: the lists can be folded away when the person is done
                 * with them, the way Ministries already folds.
                 */
              }
              <div className={to === "/members" ? "flex items-center gap-1" : undefined}>
                <Link
                  to={to}
                  onClick={onNavigate}
                  title={collapsed ? label : undefined}
                  className={`${itemClass(activePath === to && (to !== "/members" || memberView === "all"))} min-w-0 flex-1`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </Link>
                {to === "/members" && !collapsed && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={memberViewsOpen ? "Collapse membership views" : "Expand membership views"}
                    aria-expanded={memberViewsOpen}
                    title={memberViewsOpen ? "Collapse membership views" : "Expand membership views"}
                    className="h-7 w-7 shrink-0 text-muted-foreground"
                    onClick={onToggleMemberViews}
                  >
                    {memberViewsOpen ? <ChevronDown /> : <ChevronRight />}
                  </Button>
                )}
              </div>
              {to === "/members" && memberViewsOpen && !collapsed && (
                <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                  {memberViews.map((entry) => (
                    <Link
                      key={entry.id}
                      to="/members"
                      search={(previous: Record<string, unknown>) => ({
                        ...previous,
                        view: entry.id === "all" ? undefined : entry.id,
                      })}
                      onClick={onNavigate}
                      title={entry.label}
                      className={`flex min-h-7 items-center gap-2 rounded-md px-2 text-[11px] font-medium transition-colors ${
                        activePath === "/members" && memberView === entry.id
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                      }`}
                    >
                      <span className="truncate">{entry.label}</span>
                    </Link>
                  ))}
                </div>
              )}
            </Fragment>
          ))}
        </div>
      </div>

      {canSee("ministries", "ministries") && <div className="mt-5">
        <div className="flex items-center gap-1">
          <Link
            to="/ministries"
            onClick={onNavigate}
            title={collapsed ? "Ministries" : undefined}
            className={`${itemClass(ministryActive)} min-w-0 flex-1`}
          >
            <Church className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="truncate">{terms.ministryTerm}</span>}
          </Link>
          {!collapsed && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={ministriesOpen ? "Collapse ministries" : "Expand ministries"}
              aria-expanded={ministriesOpen}
              title={ministriesOpen ? "Collapse ministries" : "Expand ministries"}
              className="h-7 w-7 shrink-0 text-muted-foreground"
              onClick={onToggleMinistries}
            >
              {ministriesOpen ? <ChevronDown /> : <ChevronRight />}
            </Button>
          )}
        </div>

        {ministriesOpen && !collapsed && (
          <div className="ml-4 mt-1 space-y-0.5 border-l border-border pl-2">
            {ministryDirectory.map(({ id, name, icon: Icon }) => (
              <Link
                key={id}
                to="/ministries/$ministryId"
                params={{ ministryId: id }}
                onClick={onNavigate}
                title={name}
                className={`flex min-h-7 items-center gap-2 rounded-md px-2 text-[11px] font-medium transition-colors ${
                  activePath === `/ministries/${id}`
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{name}</span>
              </Link>
            ))}
          </div>
        )}
      </div>}
      {canSee("finance", "finance") && <div className="mt-5">
        {!collapsed ? (
          <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase text-muted-foreground">Finance</p>
        ) : (
          <div className="mx-2 mb-1 flex justify-center text-muted-foreground"><Wallet className="h-3 w-3" /></div>
        )}
        <div className="space-y-0.5">
          {financeSections.filter(section => canRead(`finance.${section.id}`)).map(({ id, label, icon: Icon }) => (
            <Link
              key={id}
              to="/finance"
              search={{ section: id === "overview" ? undefined : id }}
              onClick={onNavigate}
              title={collapsed ? label : undefined}
              className={itemClass(activePath === "/finance" && activeSection === id)}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{label}</span>}
            </Link>
          ))}
        </div>
      </div>}

      <div className="mt-5">
        {!collapsed && (
          <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase text-muted-foreground">System</p>
        )}
        <div className="space-y-0.5">
          {systemLinks.filter(item => canSee(item.to.slice(1), item.to.slice(1))).map(({ to, label, icon: Icon }) => (
            <Fragment key={to}>
              {
                /*
                 * User Management carries its own three views, so it folds like
                 * Church Membership: the lists can be put away when done with them.
                 */
              }
              <div className={to === "/users-roles" ? "flex items-center gap-1" : undefined}>
                <Link
                  to={to}
                  onClick={onNavigate}
                  title={collapsed ? label : undefined}
                  className={`${itemClass(activePath === to && (to !== "/users-roles" || userManagementView === "users"))} min-w-0 flex-1`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </Link>
                {to === "/users-roles" && !collapsed && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={
                      userManagementOpen
                        ? "Collapse user management views"
                        : "Expand user management views"
                    }
                    aria-expanded={userManagementOpen}
                    title={
                      userManagementOpen
                        ? "Collapse user management views"
                        : "Expand user management views"
                    }
                    className="h-7 w-7 shrink-0 text-muted-foreground"
                    onClick={onToggleUserManagement}
                  >
                    {userManagementOpen ? <ChevronDown /> : <ChevronRight />}
                  </Button>
                )}
              </div>
              {to === "/users-roles" && userManagementOpen && !collapsed && (
                <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                  {userManagementViews.map((entry) => (
                    <Link
                      key={entry.id}
                      to="/users-roles"
                      search={{ tab: entry.id === "users" ? undefined : entry.id }}
                      onClick={onNavigate}
                      title={entry.label}
                      className={`flex min-h-7 items-center gap-2 rounded-md px-2 text-[11px] font-medium transition-colors ${
                        activePath === "/users-roles" && userManagementView === entry.id
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                      }`}
                    >
                      <span className="truncate">{entry.label}</span>
                    </Link>
                  ))}
                </div>
              )}
            </Fragment>
          ))}
        </div>
      </div>
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const auth = useAuth(); const cache = useQueryClient();
  async function logout() { await authRequest("logout", { method: "POST" }).catch(() => undefined); clearSessionToken(); cache.clear(); window.location.assign(auth.authenticated ? `/login?church=${encodeURIComponent(auth.user.church.slug)}` : "/login"); }
  const [collapsed, setCollapsed] = useState(false);
  const [ministriesOpen, setMinistriesOpen] = useState(true);
  const [memberViewsOpen, setMemberViewsOpen] = useState(true);
  const [userManagementOpen, setUserManagementOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profile, setProfile] = useState<AccountProfile | undefined>(undefined);
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  // The saved preferences decide how the console opens: collapsed sidebar and
  // the account card details both come from the same row.
  useEffect(() => {
    let alive = true;
    getAccountProfileFn()
      .then((next) => {
        if (!alive) return;
        setProfile(next);
        setCollapsed(next.sidebarCollapsed);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // The chosen theme is applied to the page itself, so every screen follows it.
  // "Match device" keeps listening, in case the machine switches at dusk.
  useEffect(() => {
    const mode = profile?.themeMode ?? "light";
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle("dark", themePrefersDark(mode, media.matches));
    apply();
    if (mode !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [profile?.themeMode]);

  const churchLabel = auth.authenticated ? auth.user.church.name : profile?.churchName?.trim() || "Your Church";
  const currentMinistry = ministryDirectory.find((ministry) => pathname === `/ministries/${ministry.id}`);
  const currentLabel = currentMinistry?.name ??
    (administrationLinks.find((item) => item.to === pathname)?.label ??
      (systemLinks.find((item) => item.to === pathname)?.label ??
        (pathname === "/finance" ? "Finance" : pathname === "/" ? "Dashboard" : pathname === "/ministries" ? "Ministries" : "Page")));

  return (
    <div className="flex min-h-screen w-full bg-background">
      <aside
        className={`hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] md:sticky md:top-0 md:flex md:h-screen ${collapsed ? "w-14" : "w-56"}`}
      >
        <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-sidebar-border px-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
          {!collapsed && (
            <span className="flex min-w-0 items-center gap-2">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
                {auth.authenticated && auth.user.church.logoUrl ? <img src={auth.user.church.logoUrl} alt="" className="h-6 w-6 object-contain" /> : <Church className="h-3.5 w-3.5" />}
              </span>
              <span className="truncate text-[13px] font-semibold">{churchLabel}</span>
            </span>
          )}
        </div>
        <Navigation
          collapsed={collapsed}
          ministriesOpen={ministriesOpen}
          memberViewsOpen={memberViewsOpen}
          userManagementOpen={userManagementOpen}
          activePath={pathname}
          onToggleMinistries={() => setMinistriesOpen((open) => !open)}
          onToggleMemberViews={() => setMemberViewsOpen((open) => !open)}
          onToggleUserManagement={() => setUserManagementOpen((open) => !open)}
        />
        <div className="border-t border-sidebar-border p-2">
          <AccountCard
            profile={profile}
            collapsed={collapsed}
            signedIn={auth.authenticated}
            onSignOut={() => void logout()}
            onProfileSaved={setProfile}
          />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3 md:px-5">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 md:hidden" aria-label="Open menu">
                  <Menu />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="flex w-72 flex-col gap-0 p-0 sm:max-w-xs">
                <div className="flex h-12 items-center gap-2 border-b border-border px-3">
                  <span className="grid h-7 w-7 place-items-center rounded-md bg-primary text-primary-foreground">
                    <Church className="h-4 w-4" />
                  </span>
                  <SheetTitle className="text-[13px]">{churchLabel}</SheetTitle>
                  <SheetClose asChild>
                    <Button type="button" variant="ghost" size="icon" aria-label="Close menu" className="ml-auto h-8 w-8">
                      <X />
                    </Button>
                  </SheetClose>
                </div>
                <Navigation
                  collapsed={false}
                  ministriesOpen={ministriesOpen}
                  memberViewsOpen={memberViewsOpen}
                  userManagementOpen={userManagementOpen}
                  activePath={pathname}
                  onToggleMinistries={() => setMinistriesOpen((open) => !open)}
                  onToggleMemberViews={() => setMemberViewsOpen((open) => !open)}
                  onToggleUserManagement={() => setUserManagementOpen((open) => !open)}
                  onNavigate={() => setMobileOpen(false)}
                />
                <div className="border-t border-border p-2">
                  <AccountCard
                    profile={profile}
                    signedIn={auth.authenticated}
                    onNavigate={() => setMobileOpen(false)}
                    onSignOut={() => {
                      setMobileOpen(false);
                      void logout();
                    }}
                    onProfileSaved={setProfile}
                  />
                </div>
              </SheetContent>
            </Sheet>
            <span className="hidden text-muted-foreground sm:inline">/</span>
            <span className="truncate font-medium text-foreground">{currentLabel}</span>
            <ChurchSwitcher />
          </div>
          <Link to="/settings" className="shrink-0" title="Account settings">
            <span className="grid h-7 w-7 place-items-center overflow-hidden rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
              {profile?.avatarUrl ? (
                <img src={profile.avatarUrl} alt="" className="h-7 w-7 object-cover" />
              ) : (
                profileInitials({ fullName: profile?.fullName ?? "" })
              )}
            </span>
          </Link>
        </header>
        <main className="flex-1 px-4 py-5 md:px-6 md:py-6">{children}</main>
      </div>
    </div>
  );
}

/**
 * The church this portal is showing, with a picker when more than one exists.
 * Switching remounts the page data, so one tenant's rows never stay on screen.
 */
function ChurchSwitcher() {
  const { churches, churchId, selectChurch } = useActiveChurch();
  if (!churches.length) return null;
  const active = churches.find((church) => church.id === churchId) ?? churches[0];
  if (!active) return null;

  if (churches.length === 1) {
    return (
      <span className="ml-2 truncate text-[11px] text-muted-foreground" title={active.name}>
        {active.name}
      </span>
    );
  }

  return (
    <select
      aria-label="Church this portal is showing"
      value={active.id}
      onChange={(event) => {
        selectChurch(event.target.value);
        // Re-render every page against the new church.
        window.location.reload();
      }}
      className="ml-2 h-7 max-w-44 rounded-md border border-border bg-card px-2 text-[11px] font-medium text-foreground"
    >
      {churches.map((church) => (
        <option key={church.id} value={church.id}>
          {church.name}
        </option>
      ))}
    </select>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold text-foreground">{title}</h1>
        {subtitle && <p className="mt-1 text-[13px] text-muted-foreground">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export function EmptyModule({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-card px-6 py-16 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-lg bg-accent text-accent-foreground">
        <Icon className="h-5 w-5" />
      </span>
      <h2 className="mt-4 text-sm font-semibold text-foreground">{title}</h2>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground">{text}</p>
    </div>
  );
}