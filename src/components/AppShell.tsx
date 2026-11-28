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
import { ChurchSwitcher } from "@/components/ChurchSwitcher";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ministryDirectory } from "@/lib/ministry-directory";
import { financeNavSearch, readableFinanceNav } from "@/lib/finance-sections";
import {
  brandingSections,
  certificateSections,
  landingPageSections,
  prayerSections,
  settingsSections,
} from "@/lib/section-nav";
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
  openSections,
  activePath,
  onToggleMinistries,
  onToggleMemberViews,
  onToggleUserManagement,
  onToggleSection,
  onNavigate,
}: {
  collapsed: boolean;
  ministriesOpen: boolean;
  memberViewsOpen: boolean;
  userManagementOpen: boolean;
  openSections: Record<string, boolean>;
  activePath: string;
  onToggleMinistries: () => void;
  onToggleMemberViews: () => void;
  onToggleUserManagement: () => void;
  onToggleSection: (page: string, open: boolean) => void;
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
  // Finance shows five doors — money received, money spent, church money, reports
  // and tax — and each door appears only when this person may open one of the areas
  // behind it. The areas keep their own grants, so nothing widens here.
  const financeLinks = readableFinanceNav(auth.authenticated ? auth.user.permissions : null);
  const ministryActive = activePath.startsWith("/ministries");
  const activeSection = useRouterState({
    select: (state) => ((state.location.search as { section?: string }).section ?? "overview"),
  });
  // Two doors open the same area — reports, and tax inside it — so the address says
  // which door the person actually came through.
  const activeFocus = useRouterState({
    select: (state) => (state.location.search as { focus?: string }).focus,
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
  // Which part of a divided page is open. Four pages keep their parts in this
  // side bar instead of a strip inside the page, so the address says which one
  // is showing. A page folds open on its own when it is the one being read.
  const openPart = useRouterState({
    select: (state) => state.location.search as { tab?: string; kind?: string; section?: string },
  });
  const partOpen = (page: string) => openSections[page] ?? activePath === `/${page}`;
  // The church's own words for the menu: a parish reading "Ministries" is not
  // the same church as one that calls them "Life Groups".
  const terms = useChurchTerminology();
  // `min-h-11` on a phone is the 44px a thumb needs; the desktop rail keeps its
  // compact 32px rows, where a mouse pointer does the aiming.
  const itemClass = (active: boolean) =>
    `flex min-h-11 items-center gap-2.5 rounded-md px-2.5 text-xs font-medium transition-colors md:min-h-8 ${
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
          }).map(({ to, label, icon: Icon }) => {
            // Church Membership, Certificates and Prayer Requests each hold a few
            // views of their own, so they fold and list them under the link.
            const folds = to === "/members" || to === "/certificates" || to === "/prayer";
            const open = to === "/members" ? memberViewsOpen : partOpen(to.slice(1));
            const toggle = to === "/members" ? onToggleMemberViews : () => onToggleSection(to.slice(1), !open);
            const part =
              to === "/certificates" ? (openPart.kind ?? "baptism") : (openPart.tab ?? "public");
            // An open list carries the selection on the part itself, so the parent
            // and the part are never lit at the same time. A folded one lights up
            // instead, because there is no part on screen to light.
            const atFirstPart = !folds || !open;
            return (
              <Fragment key={to}>
                <div className={folds ? "flex items-center gap-1" : undefined}>
                  <Link
                    to={to}
                    onClick={onNavigate}
                    title={collapsed ? label : undefined}
                    className={`${itemClass(activePath === to && atFirstPart)} min-w-0 flex-1`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!collapsed && <span className="truncate">{label}</span>}
                  </Link>
                  {folds && !collapsed && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`${open ? "Collapse" : "Expand"} ${label}`}
                      aria-expanded={open}
                      title={`${open ? "Collapse" : "Expand"} ${label}`}
                      className="h-7 w-7 shrink-0 text-muted-foreground"
                      onClick={toggle}
                    >
                      {open ? <ChevronDown /> : <ChevronRight />}
                    </Button>
                  )}
                </div>
                {to === "/members" && open && !collapsed && (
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
                {to === "/certificates" && open && !collapsed && (
                  <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                    {certificateSections.map((entry) => (
                      <Link
                        key={entry.id}
                        to="/certificates"
                        search={(previous: Record<string, unknown>) => ({
                          ...previous,
                          kind: entry.id === "baptism" ? undefined : entry.id,
                        })}
                        onClick={onNavigate}
                        title={entry.label}
                        className={`flex min-h-7 items-center gap-2 rounded-md px-2 text-[11px] font-medium transition-colors ${
                          activePath === "/certificates" && part === entry.id
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                        }`}
                      >
                        <entry.icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{entry.label}</span>
                      </Link>
                    ))}
                  </div>
                )}
                {to === "/prayer" && open && !collapsed && (
                  <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                    {prayerSections.map((entry) => (
                      <Link
                        key={entry.id}
                        to="/prayer"
                        search={(previous: Record<string, unknown>) => ({
                          ...previous,
                          tab: entry.id === "public" ? undefined : entry.id,
                        })}
                        onClick={onNavigate}
                        title={entry.label}
                        className={`flex min-h-7 items-center gap-2 rounded-md px-2 text-[11px] font-medium transition-colors ${
                          activePath === "/prayer" && part === entry.id
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                        }`}
                      >
                        <entry.icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{entry.label}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </Fragment>
            );
          })}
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
      {canSee("finance", "finance") && financeLinks.length > 0 && <div className="mt-5">
        <Link
          to="/finance"
          onClick={onNavigate}
          title={collapsed ? "Finance overview" : undefined}
          className={`mb-1 flex items-center rounded-md px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground ${
            collapsed ? "justify-center" : ""
          }`}
        >
          {collapsed ? <Wallet className="h-3 w-3" /> : <span>Finance</span>}
        </Link>
        <div className="space-y-0.5">
          {financeLinks.map((group) => {
            const target = financeNavSearch(group);
            const active =
              activePath === "/finance" &&
              activeSection === target.section &&
              (target.focus ? activeFocus === target.focus : !activeFocus);
            const Icon = group.icon;
            return (
              <Link
                key={group.id}
                to="/finance"
                search={target}
                onClick={onNavigate}
                title={collapsed ? group.label : undefined}
                className={itemClass(active)}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{group.label}</span>}
              </Link>
            );
          })}
        </div>
      </div>}

      <div className="mt-5">
        {!collapsed && (
          <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase text-muted-foreground">System</p>
        )}
        <div className="space-y-0.5">
          {systemLinks.filter(item => canSee(item.to.slice(1), item.to.slice(1))).map(({ to, label, icon: Icon }) => {
            // The church website, its appearance, User Management and Settings all
            // hold a few parts of their own, so they fold like Church Membership does.
            const folds =
              to === "/users-roles" || to === "/landing-page" || to === "/branding" || to === "/settings";
            const open = to === "/users-roles" ? userManagementOpen : partOpen(to.slice(1));
            const toggle = to === "/users-roles" ? onToggleUserManagement : () => onToggleSection(to.slice(1), !open);
            const part =
              to === "/landing-page"
                ? (openPart.tab ?? "hero")
                : to === "/settings"
                  ? (openPart.section ?? "profile")
                  : (openPart.tab ?? "assets");
            // The part carries the selection while the list is open (see above).
            const atFirstPart = !folds || !open;
            return (
              <Fragment key={to}>
                <div className={folds ? "flex items-center gap-1" : undefined}>
                  <Link
                    to={to}
                    onClick={onNavigate}
                    title={collapsed ? label : undefined}
                    className={`${itemClass(activePath === to && atFirstPart)} min-w-0 flex-1`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!collapsed && <span className="truncate">{label}</span>}
                  </Link>
                  {folds && !collapsed && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`${open ? "Collapse" : "Expand"} ${label}`}
                      aria-expanded={open}
                      title={`${open ? "Collapse" : "Expand"} ${label}`}
                      className="h-7 w-7 shrink-0 text-muted-foreground"
                      onClick={toggle}
                    >
                      {open ? <ChevronDown /> : <ChevronRight />}
                    </Button>
                  )}
                </div>
                {to === "/landing-page" && open && !collapsed && (
                  <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                    {landingPageSections.map((entry) => (
                      <Link
                        key={entry.id}
                        to="/landing-page"
                        search={(previous: Record<string, unknown>) => ({
                          ...previous,
                          tab: entry.id === "hero" ? undefined : entry.id,
                        })}
                        onClick={onNavigate}
                        title={entry.label}
                        className={`flex min-h-10 items-center gap-2 rounded-md px-2 text-[11px] font-medium transition-colors md:min-h-7 ${
                          activePath === "/landing-page" && part === entry.id
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                        }`}
                      >
                        <entry.icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{entry.label}</span>
                      </Link>
                    ))}
                  </div>
                )}
                {to === "/branding" && open && !collapsed && (
                  <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                    {brandingSections.map((entry) => (
                      <Link
                        key={entry.id}
                        to="/branding"
                        search={(previous: Record<string, unknown>) => ({
                          ...previous,
                          tab: entry.id === "assets" ? undefined : entry.id,
                        })}
                        onClick={onNavigate}
                        title={entry.label}
                        className={`flex min-h-10 items-center gap-2 rounded-md px-2 text-[11px] font-medium transition-colors md:min-h-7 ${
                          activePath === "/branding" && part === entry.id
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                        }`}
                      >
                        <entry.icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{entry.label}</span>
                      </Link>
                    ))}
                  </div>
                )}
                {to === "/settings" && open && !collapsed && (
                  <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                    {settingsSections
                      .filter(
                        (entry) =>
                          !entry.adminOnly ||
                          !auth.authenticated ||
                          Boolean(auth.user.permissions["settings"]?.["write"]),
                      )
                      .map((entry) => (
                        <Link
                          key={entry.id}
                          to="/settings"
                          search={(previous: Record<string, unknown>) => ({
                            ...previous,
                            section: entry.id === "profile" ? undefined : entry.id,
                          })}
                          onClick={onNavigate}
                          title={entry.label}
                          className={`flex min-h-10 items-center gap-2 rounded-md px-2 text-[11px] font-medium transition-colors md:min-h-7 ${
                            activePath === "/settings" && part === entry.id
                              ? "bg-accent text-accent-foreground"
                              : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                          }`}
                        >
                          <entry.icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{entry.label}</span>
                        </Link>
                      ))}
                  </div>
                )}
                {to === "/users-roles" && open && !collapsed && (
                  <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                    {userManagementViews.map((entry) => (
                      <Link
                        key={entry.id}
                        to="/users-roles"
                        search={{ tab: entry.id === "users" ? undefined : entry.id }}
                        onClick={onNavigate}
                        title={entry.label}
                        className={`flex min-h-10 items-center gap-2 rounded-md px-2 text-[11px] font-medium transition-colors md:min-h-7 ${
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
            );
          })}
        </div>
      </div>
    </nav>
  );
}

/**
 * The church's own mark, exactly as the side bar shows it.
 *
 * One definition for the desktop rail and the phone drawer. Before this, the
 * rail showed the church's uploaded logo while the drawer drew a generic church
 * glyph in its place, so the logo the church set was missing from the menu on a
 * phone. A visitor with no account gets the COSS mark instead.
 */
function SidebarBrandMark({ size }: { size: "rail" | "drawer" }) {
  const auth = useAuth();
  const logoUrl = auth.authenticated ? auth.user.church.logoUrl : undefined;
  const box = size === "rail" ? "h-6 w-6" : "h-7 w-7";
  const glyph = size === "rail" ? "h-3.5 w-3.5" : "h-4 w-4";

  return (
    <span
      className={`grid ${box} shrink-0 place-items-center overflow-hidden rounded-md ${
        auth.authenticated ? "bg-primary text-primary-foreground" : "bg-surface"
      }`}
    >
      {logoUrl ? (
        <img src={logoUrl} alt="" className={`${box} object-contain`} />
      ) : auth.authenticated ? (
        <Church className={glyph} />
      ) : (
        <img src="/brand/coss-mark.png" alt="" className={`${box} object-contain`} />
      )}
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const auth = useAuth(); const cache = useQueryClient();
  async function logout() { await authRequest("logout", { method: "POST" }).catch(() => undefined); clearSessionToken(); cache.clear(); window.location.assign(auth.authenticated ? `/login?church=${encodeURIComponent(auth.user.church.slug)}` : "/login"); }
  const [collapsed, setCollapsed] = useState(false);
  const [ministriesOpen, setMinistriesOpen] = useState(true);
  const [memberViewsOpen, setMemberViewsOpen] = useState(true);
  const [userManagementOpen, setUserManagementOpen] = useState(true);
  // The pages that list their parts in the side bar fold away, and open by
  // themselves on the page being read. Only a click is remembered here.
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profile, setProfile] = useState<AccountProfile | undefined>(undefined);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // One click on a folded page: the open state is remembered here, and the page
  // being read opens by itself (see `partOpen` in Navigation).
  function toggleSection(page: string, open: boolean) {
    setOpenSections((current) => ({ ...current, [page]: open }));
  }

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
    <div
      data-portal-shell
      className="flex min-h-screen w-full bg-background"
      style={{
        // The notch and the home bar are part of the screen on a phone. Without
        // these the side of a page slides under a curved edge and the last card
        // sits behind the bar you swipe up from.
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
      }}
    >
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
              <SidebarBrandMark size="rail" />
              <span className="truncate text-[13px] font-semibold">{churchLabel}</span>
            </span>
          )}
        </div>
        {!collapsed && auth.authenticated && <ChurchSwitcher activeChurchId={auth.user.church.id} />}
        <Navigation
          collapsed={collapsed}
          ministriesOpen={ministriesOpen}
          memberViewsOpen={memberViewsOpen}
          userManagementOpen={userManagementOpen}
          openSections={openSections}
          activePath={pathname}
          onToggleMinistries={() => setMinistriesOpen((open) => !open)}
          onToggleMemberViews={() => setMemberViewsOpen((open) => !open)}
          onToggleUserManagement={() => setUserManagementOpen((open) => !open)}
          onToggleSection={toggleSection}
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
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3 pt-[env(safe-area-inset-top)] md:h-12 md:px-5 md:pt-0">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="h-10 w-10 md:hidden" aria-label="Open menu">
                  <Menu />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                showCloseButton={false}
                aria-describedby={undefined}
                className="flex w-[86%] max-w-80 flex-col gap-0 p-0"
              >
                <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 pt-[env(safe-area-inset-top)]">
                  <SidebarBrandMark size="drawer" />
                  <SheetTitle className="truncate text-sm">{churchLabel}</SheetTitle>
                  <SheetClose asChild>
                    <Button type="button" variant="ghost" size="icon" aria-label="Close menu" className="ml-auto h-10 w-10">
                      <X />
                    </Button>
                  </SheetClose>
                </div>
                <Navigation
                  collapsed={false}
                  ministriesOpen={ministriesOpen}
                  memberViewsOpen={memberViewsOpen}
                  userManagementOpen={userManagementOpen}
                  openSections={openSections}
                  activePath={pathname}
                  onToggleMinistries={() => setMinistriesOpen((open) => !open)}
                  onToggleMemberViews={() => setMemberViewsOpen((open) => !open)}
                  onToggleUserManagement={() => setUserManagementOpen((open) => !open)}
                  onToggleSection={toggleSection}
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
            <VisitorChurchPicker />
          </div>
          <Link to="/settings" className="shrink-0" title="Account settings">
            <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground md:h-7 md:w-7">
              {profile?.avatarUrl ? (
                <img src={profile.avatarUrl} alt="" className="h-9 w-9 object-cover md:h-7 md:w-7" />
              ) : (
                profileInitials({ fullName: profile?.fullName ?? "" })
              )}
            </span>
          </Link>
        </header>
        <main className="flex-1 px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:px-6 md:py-6">{children}</main>
      </div>
    </div>
  );
}

/**
 * The church this page is showing, with a picker when a visitor may browse several.
 *
 * This is the visitor's view, not the switcher: a signed-in person is already
 * pinned to the church their session belongs to, and moving them to another one
 * means a new session on that church's own address — which is what the imported
 * `ChurchSwitcher` does.
 */
function VisitorChurchPicker() {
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