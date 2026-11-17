import { createFileRoute } from "@tanstack/react-router";
import { Users, UserCheck, Church, CalendarDays, Activity } from "lucide-react";
import { PageHeader } from "@/components/AppShell";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Dashboard — Church OS" },
      { name: "description", content: "Overview of members, attendance, ministries and events in your church." },
      { property: "og:title", content: "Dashboard — Church OS" },
      { property: "og:description", content: "Overview of members, attendance, ministries and events in your church." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

const kpis = [
  { label: "Members", icon: Users },
  { label: "Attendance this week", icon: UserCheck },
  { label: "Ministries", icon: Church },
  { label: "Upcoming events", icon: CalendarDays },
];

function Dashboard() {
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  return (
    <>
      <PageHeader title="Dashboard" subtitle={today} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map(({ label, icon: Icon }) => (
          <div key={label} className="rounded-lg border border-border bg-card p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <Icon className="h-4 w-4 text-muted-foreground" />
            </div>
            <p className="mt-3 text-3xl font-bold tracking-tight text-foreground">0</p>
          </div>
        ))}
      </div>
      <section className="mt-6 rounded-lg border border-border bg-card">
        <h2 className="border-b border-border px-5 py-4 text-sm font-semibold text-foreground">Recent activity</h2>
        <div className="flex flex-col items-center px-5 py-14 text-center">
          <Activity className="h-5 w-5 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">No activity yet. New members, check-ins and schedules will show here.</p>
        </div>
      </section>
    </>
  );
}
