import { createFileRoute } from "@tanstack/react-router";
import { Users, UserCheck, Church, CalendarDays, Activity } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { useAuth } from "@/lib/auth-query";
import { isDemoMode } from "@/lib/demo-church";
import { useEffect, useState } from "react";
import { demoDashboardStats } from "@/features/membership/demo-membership";
import { pageDescription, pageTitle, siteUrl, socialImage, socialImageAlt } from "@/lib/seo";
import { ConsoleSite } from "@/features/console-site/ConsoleSite";
import { ChurchDashboard } from "@/features/dashboard/DashboardPage";
import { currentHostResolution } from "@/lib/host-resolution";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: pageTitle },
      { name: "description", content: pageDescription },
      { property: "og:title", content: pageTitle },
      { property: "og:description", content: pageDescription },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${siteUrl}/` },
      { property: "og:image", content: socialImage },
      { property: "og:image:alt", content: socialImageAlt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: pageTitle },
      { name: "twitter:description", content: pageDescription },
      { name: "twitter:image", content: socialImage },
    ],
    links: [{ rel: "canonical", href: `${siteUrl}/` }],
  }),
  component: HomeRoute,
});

/**
 * The root address has two front doors.
 *
 * On `dev.coss.life` it is the console site's own front page; anywhere else it is
 * the church dashboard. The host is only known in the browser, so it is read
 * after mount — the same rule the root layout uses, which keeps the first paint
 * and the second identical instead of a hydration mismatch.
 */
function HomeRoute() {
  const [onConsoleHost, setOnConsoleHost] = useState(false);
  useEffect(() => setOnConsoleHost(currentHostResolution().isConsoleHost), []);
  if (onConsoleHost) return <ConsoleSite />;
  return <Dashboard />;
}

const kpis = [
  { label: "Members", icon: Users },
  { label: "Attendance this week", icon: UserCheck },
  { label: "Ministries", icon: Church },
  { label: "Upcoming events", icon: CalendarDays },
];

/**
 * A signed-in person gets the church dashboard. A visitor keeps the tour, with
 * the sample numbers it already showed: the branch sits here rather than inside
 * the dashboard so a visitor never pays for a read they cannot make.
 */
function Dashboard() {
  const auth = useAuth();
  if (auth.authenticated) return <ChurchDashboard />;
  return <VisitorDashboard />;
}

function VisitorDashboard() {
  // The route head describes the product page, because that is what this address
  // shows a visitor. Once the dashboard is really on screen, the tab should say so.
  useEffect(() => {
    document.title = "Dashboard - COSS.life";
  }, []);
  const auth = useAuth();
  // The demo has no database behind it, so its numbers are counted from the
  // sample roll on this device. Before this, the first screen of the tour showed
  // four empty cards — the one thing a visitor reads as "the product is broken".
  const stats = !auth.authenticated && isDemoMode() ? demoDashboardStats() : undefined;
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const cards = stats
    ? [
        { label: "Members", value: stats.members, icon: Users },
        { label: "Active members", value: stats.active, icon: UserCheck },
        { label: "Checked in this week", value: stats.checkedInThisWeek, icon: CalendarDays },
        { label: "Serving in a ministry", value: stats.serving, icon: Church },
      ]
    : kpis.map((kpi) => ({ ...kpi, value: 0 }));
  return (
    <>
      <PageHeader title="Dashboard" subtitle={today} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(({ label, value, icon: Icon }) => (
          <div key={label} className="rounded-lg border border-border bg-card p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <Icon className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-2 text-2xl font-bold text-foreground">{value}</p>
          </div>
        ))}
      </div>
      <section className="mt-6 rounded-lg border border-border bg-card">
        <h2 className="border-b border-border px-5 py-3 text-[13px] font-semibold text-foreground">
          {stats ? "Newest on the sample roll" : "Recent activity"}
        </h2>
        {stats ? (
          <>
            <ul className="divide-y divide-border">
              {stats.newest.map((member) => (
                <li key={member.id} className="px-5 py-3">
                  <p className="text-sm font-medium text-foreground">
                    {member.title ? `${member.title} ` : ""}
                    {member.firstName} {member.lastName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {member.permanentMemberNo}
                    {member.ministry ? ` · ${member.ministry}` : ""}
                  </p>
                </li>
              ))}
            </ul>
            <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
              Sample data only — open Church Membership to add a member and watch this move.
            </p>
          </>
        ) : (
          <div className="flex flex-col items-center px-5 py-14 text-center">
            <Activity className="h-5 w-5 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">No activity yet. New members, check-ins and schedules will show here.</p>
          </div>
        )}
      </section>
    </>
  );
}
