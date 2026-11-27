import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarDays,
  HeartHandshake,
  HandCoins,
  UserCheck,
  Users,
} from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { useActiveChurch } from "@/lib/active-church";
import { formatMoney } from "@/features/finance/finance-directory";
import type { DashboardSnapshot } from "./dashboard.server";
import { dashboardSnapshotFn } from "./dashboard.functions";

/**
 * The first screen a church actually needs.
 *
 * Four questions, in the order a pastor asks them on a Monday: how many people
 * do we have, who came last week, who has stopped coming, and what is next.
 * Giving joins them only when this person may read the books.
 *
 * Every number arrives from one read, so the page cannot show two figures that
 * disagree with each other, and every figure names the period it covers.
 */

function Tile({
  label,
  value,
  hint,
  icon: Icon,
  to,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  icon: typeof Users;
  to?: string;
  tone?: "default" | "warn" | "alert";
}) {
  const valueTone =
    tone === "alert" ? "text-destructive" : tone === "warn" ? "text-amber-700" : "text-foreground";
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      </div>
      <p className={`mt-1.5 text-2xl font-semibold tabular-nums ${valueTone}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </>
  );
  const className =
    "rounded-lg border border-border bg-card px-4 py-3 text-left transition-colors hover:border-primary/40";
  return to ? (
    <Link to={to} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

function SectionCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: { label: string; to: string };
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 className="text-[12px] font-semibold text-foreground">{title}</h2>
        {action && (
          <Link to={action.to} className="flex items-center gap-1 text-[11px] font-medium text-primary">
            {action.label} <ArrowRight className="h-3 w-3" aria-hidden />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-6 text-center text-[11px] text-muted-foreground">{children}</p>;
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="h-[86px] animate-pulse rounded-lg border border-border bg-muted/40" />
        ))}
      </div>
      <div className="h-40 animate-pulse rounded-lg border border-border bg-muted/40" />
      <div className="h-52 animate-pulse rounded-lg border border-border bg-muted/40" />
    </div>
  );
}

export function ChurchDashboard() {
  const { churchId } = useActiveChurch();
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let live = true;
    setBusy(true);
    setError(null);
    dashboardSnapshotFn({ data: { churchId: churchId ?? undefined } })
      .then((result) => {
        if (!live) return;
        setSnapshot(result);
        setBusy(false);
      })
      .catch((thrown: unknown) => {
        if (!live) return;
        // The server's own sentence, never a generic "check the connection".
        setError(thrown instanceof Error && thrown.message ? thrown.message : "The dashboard could not be loaded.");
        setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [churchId]);

  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  if (busy) {
    return (
      <>
        <PageHeader title="Dashboard" subtitle={today} />
        <Skeleton />
      </>
    );
  }

  if (error || !snapshot) {
    return (
      <>
        <PageHeader title="Dashboard" subtitle={today} />
        <div className="rounded-lg border border-border bg-card px-4 py-5">
          <p className="text-sm font-medium text-foreground">This page could not be loaded.</p>
          <p className="mt-1 text-[11px] text-muted-foreground">{error ?? "No figures came back."}</p>
        </div>
      </>
    );
  }

  // A brand-new church is not an error state: it is the one moment where the
  // dashboard should teach the next step instead of drawing empty charts.
  if (snapshot.members.total === 0 && snapshot.events.length === 0) {
    return (
      <>
        <PageHeader title="Dashboard" subtitle={`${snapshot.churchName} · ${today}`} />
        <div className="rounded-lg border border-border bg-card px-5 py-8 text-center">
          <Users className="mx-auto h-5 w-5 text-muted-foreground" aria-hidden />
          <p className="mt-3 text-sm font-semibold text-foreground">Start with your roll</p>
          <p className="mx-auto mt-1 max-w-md text-[11px] text-muted-foreground">
            Add your first member, then schedule a service. This page fills itself from what you record —
            nothing here is typed twice.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link to="/members" className="rounded-md bg-primary px-3 py-1.5 text-[11px] font-medium text-primary-foreground">
              Add a member
            </Link>
            <Link to="/events" className="rounded-md border border-border px-3 py-1.5 text-[11px] font-medium text-foreground">
              Schedule a service
            </Link>
          </div>
        </div>
      </>
    );
  }

  const peak = Math.max(1, ...snapshot.attendance.series.map((week) => week.count));
  const growth = snapshot.attendance.growth;

  return (
    <>
      <PageHeader title="Dashboard" subtitle={`${snapshot.churchName} · ${today}`} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          label="Members"
          value={String(snapshot.members.total)}
          hint={`${snapshot.members.active} active · ${snapshot.members.newConverts} new`}
          icon={Users}
          to="/members"
        />
        <Tile
          label="Present this week"
          value={String(snapshot.attendance.thisWeek)}
          hint={growth.sentence}
          icon={UserCheck}
          to="/attendance"
        />
        <Tile
          label="Needs a visit"
          value={snapshot.attendanceRecorded ? String(snapshot.careTotal) : "—"}
          hint={
            !snapshot.attendanceRecorded
              ? "Mark a service first"
              : snapshot.careTotal === 0
                ? "Everyone seen in the last 3 months"
                : "Not seen in over 3 months"
          }
          icon={HeartHandshake}
          tone={snapshot.attendanceRecorded && snapshot.careTotal > 0 ? "warn" : "default"}
          to="/members?view=inactive_attendance"
        />
        {snapshot.giving ? (
          <Tile
            label={`Giving this month`}
            value={formatMoney(snapshot.giving.thisMonthMinor)}
            hint={`Last month ${formatMoney(snapshot.giving.lastMonthMinor)}`}
            icon={HandCoins}
            to="/finance"
          />
        ) : (
          <Tile
            label="Upcoming services"
            value={String(snapshot.events.length)}
            hint={snapshot.events[0] ? `Next: ${snapshot.events[0].when}` : "Nothing scheduled"}
            icon={CalendarDays}
            to="/events"
          />
        )}
      </div>

      <div className="mt-4">
        <SectionCard title="Who came, week by week" action={{ label: "Attendance", to: "/attendance" }}>
          {snapshot.attendance.series.length === 0 ? (
            <EmptyLine>No check-ins recorded yet. Open a service to start the register.</EmptyLine>
          ) : (
            <div className="px-4 py-3">
              <div className="flex h-28 items-end gap-1.5">
                {snapshot.attendance.series.map((week) => (
                  <div key={week.weekStart} className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                      {week.count > 0 ? week.count : ""}
                    </span>
                    <div
                      className={`w-full rounded-t ${week.count > 0 ? "bg-primary" : "bg-muted"}`}
                      style={{ height: `${Math.max(4, Math.round((week.count / peak) * 88))}px` }}
                      title={`Week of ${week.label} — ${week.count} present`}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex gap-1.5">
                {snapshot.attendance.series.map((week) => (
                  <span key={week.weekStart} className="flex-1 text-center text-[9px] text-muted-foreground">
                    {week.label}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground">
                People present each week, newest on the right. {growth.sentence}.
              </p>
            </div>
          )}
        </SectionCard>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <SectionCard
          title="Needs a visit"
          action={
            snapshot.attendanceRecorded
              ? { label: `See all ${snapshot.careTotal}`, to: "/members?view=inactive_attendance" }
              : { label: "Take attendance", to: "/attendance" }
          }
        >
          {!snapshot.attendanceRecorded ? (
            <EmptyLine>
              No service has been recorded yet, so there is nobody to call. Mark your first attendance and this
              list shows only the people who stop coming.
            </EmptyLine>
          ) : snapshot.care.length === 0 ? (
            <EmptyLine>Nobody has dropped off. Every member was in church within three months.</EmptyLine>
          ) : (
            <ul className="divide-y divide-border">
              {snapshot.care.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-medium text-foreground">{row.name}</p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {row.permanentMemberNo}
                      {row.ministry ? ` · ${row.ministry}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-[10px] text-amber-700">{row.because}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Next services" action={{ label: "Schedule", to: "/events" }}>
          {snapshot.events.length === 0 ? (
            <EmptyLine>Nothing scheduled. Set a service and the register opens itself.</EmptyLine>
          ) : (
            <ul className="divide-y divide-border">
              {snapshot.events.map((event) => (
                <li key={event.id} className="flex items-center justify-between gap-3 px-4 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-medium text-foreground">{event.title}</p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {event.location ?? "No location"}
                      {event.startsAt ? ` · ${event.startsAt}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-[10px] font-medium text-muted-foreground">{event.when}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      {snapshot.ministries.length > 0 && (
        <div className="mt-4">
          <SectionCard title="Where people serve" action={{ label: "Ministries", to: "/ministries" }}>
            <dl className="divide-y divide-border">
              {snapshot.ministries.map((row) => (
                <div key={row.name} className="flex items-center justify-between gap-3 px-4 py-2">
                  <dt className="truncate text-[12px] text-foreground">{row.name}</dt>
                  <dd className="flex items-center gap-2">
                    <span
                      className="h-1.5 rounded-full bg-primary/70"
                      style={{ width: `${Math.max(6, Math.round((row.count / Math.max(1, snapshot.ministries[0]!.count)) * 64))}px` }}
                      aria-hidden
                    />
                    <span className="w-6 text-right text-[11px] font-medium tabular-nums text-foreground">
                      {row.count}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          </SectionCard>
        </div>
      )}
    </>
  );
}
