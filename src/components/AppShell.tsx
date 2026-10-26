import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { LayoutDashboard, Users, ClipboardCheck, CalendarDays, UserCheck, BarChart3, ShieldCheck } from "lucide-react";

const nav = [
  { to: "/", label: "Overview", icon: LayoutDashboard },
  { to: "/members", label: "Members", icon: Users },
  { to: "/registrations", label: "Registrations", icon: ClipboardCheck },
  { to: "/events", label: "Events", icon: CalendarDays },
  { to: "/attendance", label: "Attendance", icon: UserCheck },
  { to: "/reports", label: "Reports", icon: BarChart3 },
  { to: "/admin", label: "Users & Audit", icon: ShieldCheck },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex">
        <div className="px-6 py-7">
          <p className="flex items-center gap-2 text-lg font-bold tracking-tight"><span className="grid h-7 w-7 place-items-center rounded-lg bg-primary text-sm text-primary-foreground">K</span>Koinonia</p>
          <p className="mt-1 pl-9 text-xs text-muted-foreground">Church CRM</p>
        </div>
        <nav className="flex flex-col gap-0.5 px-3">
          {nav.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              preload="intent"
              activeOptions={{ exact: to === "/" }}
              className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground data-[status=active]:bg-sidebar-primary data-[status=active]:text-sidebar-primary-foreground"
            >
              <Icon className="h-4 w-4" /> {label}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <nav className="flex gap-1 overflow-x-auto border-b border-border bg-card px-3 py-2 md:hidden">
          {nav.map(({ to, label }) => (
            <Link key={to} to={to} activeOptions={{ exact: to === "/" }} className="whitespace-nowrap rounded px-3 py-1.5 text-sm data-[status=active]:bg-primary data-[status=active]:text-primary-foreground">
              {label}
            </Link>
          ))}
        </nav>
        <main className="flex-1 px-6 py-8 md:px-10">{children}</main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export function ComingSoon({ items }: { items: string[] }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card p-8">
      <p className="text-sm text-muted-foreground">Planned pages for this module:</p>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {items.map((i) => (
          <li key={i} className="rounded-lg border border-border bg-background px-4 py-3 text-sm text-foreground">{i}</li>
        ))}
      </ul>
    </div>
  );
}
