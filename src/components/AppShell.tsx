import { Link, useRouterState } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import {
  LayoutDashboard, Users, UserCheck, Church, CalendarDays, Wallet, HeartHandshake,
  ShieldCheck, Settings, PanelLeftClose, PanelLeftOpen, Bell, Search, type LucideIcon,
} from "lucide-react";

type NavItem = { to: string; label: string; icon: LucideIcon };
export const navGroups: { label: string; items: NavItem[] }[] = [
  {
    label: "Workspace",
    items: [
      { to: "/", label: "Overview", icon: LayoutDashboard },
      { to: "/members", label: "Members", icon: Users },
      { to: "/attendance", label: "Attendance", icon: UserCheck },
      { to: "/ministries", label: "Ministries", icon: Church },
      { to: "/events", label: "Events", icon: CalendarDays },
      { to: "/finance", label: "Finance", icon: Wallet },
      { to: "/pastoral-care", label: "Pastoral Care", icon: HeartHandshake },
    ],
  },
  {
    label: "Administration",
    items: [
      { to: "/users-roles", label: "Users & Roles", icon: ShieldCheck },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const current = navGroups.flatMap((g) => g.items).find((i) => i.to === pathname);

  return (
    <div className="flex min-h-screen w-full bg-background">
      <aside className={`hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] md:flex ${collapsed ? "w-14" : "w-56"}`}>
        <div className="flex h-12 items-center gap-2 border-b border-sidebar-border px-3">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground">YC</span>
          {!collapsed && <span className="text-[13px] font-semibold">Your Church</span>}
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3">
          {navGroups.map((g) => (
            <div key={g.label} className="mb-4">
              {!collapsed && <p className="mb-1 px-3 text-[10px] font-semibold uppercase text-muted-foreground">{g.label}</p>}
              {g.items.map(({ to, label, icon: Icon }) => (
                <Link
                  key={to}
                  to={to}
                  preload="intent"
                  title={label}
                  activeOptions={{ exact: to === "/" }}
                  className="flex items-center gap-2.5 rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground data-[status=active]:bg-accent data-[status=active]:text-accent-foreground"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {!collapsed && label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="flex items-center gap-2 border-t border-sidebar-border px-4 py-2.5 text-[11px] text-muted-foreground hover:text-foreground"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <><PanelLeftClose className="h-4 w-4" /> Collapse</>}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 items-center justify-between gap-4 border-b border-border bg-card px-4 md:px-6">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">Your Church</span>
            <span className="text-muted-foreground">/</span>
            <span className="font-medium text-foreground">{current?.label ?? "Page"}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground sm:flex">
              <Search className="h-3 w-3" /> Search
            </div>
            <Bell className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="grid h-7 w-7 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">RT</span>
          </div>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-border bg-card px-3 py-2 md:hidden">
          {navGroups.flatMap((g) => g.items).map(({ to, label }) => (
            <Link key={to} to={to} activeOptions={{ exact: to === "/" }} className="whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground data-[status=active]:bg-accent data-[status=active]:text-accent-foreground">
              {label}
            </Link>
          ))}
        </nav>
        <main className="flex-1 px-4 py-6 md:px-6">{children}</main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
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
    <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-card px-6 py-20 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-lg bg-accent text-accent-foreground"><Icon className="h-5 w-5" /></span>
      <h2 className="mt-4 text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
