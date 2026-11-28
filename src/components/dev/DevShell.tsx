import { platformRoleLabels, type PlatformStaff } from "@/lib/platform-access";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  ArrowUpRight,
  LogOut,
  Building2,
  Globe,
  History,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  MailPlus,
  Network,
  BookUser,
  Palette,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  devSections,
  sectionTitles,
  type DevSearch,
  type DevSection,
} from "@/lib/dev-search";

const icons: Record<DevSection, LucideIcon> = {
  health: Server,
  overview: LayoutDashboard,
  requests: Inbox,
  churches: Building2,
  organization: Network,
  registry: BookUser,
  logins: MailPlus,
  admins: UsersRound,
  people: UsersRound,
  tickets: LifeBuoy,
  domains: Globe,
  themes: Palette,
  audit: History,
  privacy: ShieldCheck,
  records: Trash2,
};

const navGroups: { label: string; items: DevSection[] }[] = [
  { label: "Platform", items: ["overview", "requests", "churches", "organization", "registry", "logins", "admins", "health"] },
  { label: "Team", items: ["people", "tickets", "audit", "privacy", "records"] },
  { label: "White-label", items: ["domains", "themes"] },
];

/**
 * Console chrome: a fixed rail on desktop, a slide-over drawer on phones, and a
 * top bar that carries the search box and the environment chip.
 */
export function DevShell({
  section,
  search,
  onSearch,
  onNavigate,
  children,
  staff,
  onSignOut,
  pendingRequests = 0,
}: {
  section: DevSection;
  search: DevSearch;
  onSearch: (query: string) => void;
  onNavigate: (section: DevSection) => void;
  children: React.ReactNode;
  staff: PlatformStaff;
  onSignOut: () => void;
  /** Waiting applications, shown as a badge beside Portal Requests. */
  pendingRequests?: number;
}) {
  const [navOpen, setNavOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Rail */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-border bg-card lg:flex">
        <BrandBlock />
        <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Console sections">
          {navGroups.map((group) => (
            <div key={group.label} className="mb-4">
              <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => (
                  <NavItem
                    key={item}
                    item={item}
                    active={section === item}
                    badge={item === "requests" ? pendingRequests : 0}
                    onClick={() => onNavigate(item)}
                  />
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="border-t border-border p-2">
          <Button asChild variant="ghost" size="sm" className="h-8 w-full justify-start text-[11px]">
            <Link to="/">
              <ArrowUpRight className="mr-1.5 h-3.5 w-3.5" />
              Open church app
            </Link>
          </Button>
        </div>
      </aside>

      {/* Phone drawer */}
      {navOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-foreground/20"
            onClick={() => setNavOpen(false)}
            aria-hidden
          />
          <div className="absolute inset-y-0 left-0 flex w-64 flex-col border-r border-border bg-card">
            <div className="flex items-center justify-between pr-2">
              <BrandBlock />
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={() => setNavOpen(false)}
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <nav className="flex-1 overflow-y-auto px-2 py-2">
              {devSections.map((item) => (
                <NavItem
                  key={item}
                  item={item}
                  active={section === item}
                  badge={item === "requests" ? pendingRequests : 0}
                  onClick={() => {
                    onNavigate(item);
                    setNavOpen(false);
                  }}
                />
              ))}
            </nav>
          </div>
        </div>
      )}

      <div className="lg:pl-56">
        {/* Top bar */}
        <header className="sticky top-0 z-20 border-b border-border bg-card/90 backdrop-blur">
          <div className="flex items-center gap-2 px-4 py-2.5 md:px-6">
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-[11px] lg:hidden"
              onClick={() => setNavOpen(true)}
            >
              Menu
            </Button>
            <div className="relative w-full max-w-xs">
              <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search.q}
                onChange={(event) => onSearch(event.target.value)}
                placeholder="Search churches, IDs, domains…"
                aria-label="Search churches"
                className="h-8 pl-7 pr-7 text-xs"
              />
              {search.q && (
                <button
                  type="button"
                  onClick={() => onSearch("")}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <div className="min-w-0 text-right">
                <span className="block max-w-36 truncate text-xs font-medium">{staff.fullName}</span>
                <span className="block text-[10px] text-muted-foreground">{platformRoleLabels[staff.platformRole]}</span>
              </div>
              <Button variant="ghost" size="icon" title="Sign out" aria-label="Sign out" onClick={onSignOut}><LogOut className="h-4 w-4" /></Button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-5 md:px-6 md:py-6">{children}</main>
      </div>
    </div>
  );
}

function BrandBlock() {
  return (
    <div className="flex items-center gap-2 border-b border-border px-4 py-3">
      <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-md bg-white ring-1 ring-border">
        <img src="/brand/coss-mark.png" alt="" className="h-6 w-6 object-contain" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[12px] font-semibold leading-tight">COSS Console</span>
        <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
          Platform staff
        </span>
      </span>
    </div>
  );
}

function NavItem({
  item,
  active,
  badge = 0,
  onClick,
}: {
  item: DevSection;
  active: boolean;
  badge?: number;
  onClick: () => void;
}) {
  const Icon = icons[item];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] font-medium transition-colors ${
        active
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{sectionTitles[item]}</span>
      {badge > 0 && (
        <span
          className={`ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
            active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-amber-100 text-amber-800"
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}
