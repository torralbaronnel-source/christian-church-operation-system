import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarPlus, CalendarDays, Clock, MapPin, Search, Users, ScanLine, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  attendanceQueue,
  attendanceStateLabels,
  attendanceStateOf,
  capacityFill,
  dateChip,
  emptyBoardMessage,
  eventStatusOf,
  formatEventDate,
  formatTimeRange,
  localDateIso,
  type EventRecord,
} from "./events-directory";
import { Empty, Pill, type Tone } from "./events-ui";

/**
 * The Attendance page before an event is chosen: a board of the events that
 * have a register waiting, today first.
 *
 * This is deliberately not a second copy of the events page. The events page
 * asks what is happening; this page asks what needs counting, so every row
 * carries the thing a desk acts on — how many came against the roll and the
 * room, and one way in.
 */

const stateTones: Record<string, Tone> = {
  "in-progress": "green",
  full: "blue",
  "nobody-yet": "amber",
  "not-started": "gray",
  past: "gray",
  "empty-roll": "amber",
};

type BoardFilter = "all" | "today" | "upcoming" | "past";

const filterLabels: Record<BoardFilter, string> = {
  all: "All",
  today: "Today",
  upcoming: "Upcoming",
  past: "Past",
};

export function AttendanceHub({ events, rollTotal }: { events: EventRecord[]; rollTotal: number }) {
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [query, setQuery] = useState("");
  const today = localDateIso();

  const queue = useMemo(() => attendanceQueue(events, today), [events, today]);

  const counts = {
    all: events.length,
    today: queue.today.length,
    upcoming: queue.upcoming.length,
    past: queue.past.length,
  };

  // A search cuts across every group rather than only the open tab, because an
  // usher looking for "Sunday service" does not know which day it was.
  const needle = query.trim().toLowerCase();
  const matches = (event: EventRecord) =>
    !needle ||
    `${event.title} ${event.location} ${event.ministry ?? ""}`.toLowerCase().includes(needle);

  const groups: { key: BoardFilter; heading: string; rows: EventRecord[] }[] = [];
  if (filter === "all" || filter === "today") {
    if (queue.today.length > 0) groups.push({ key: "today", heading: "Happening today", rows: queue.today });
  }
  if (filter === "all" || filter === "upcoming") {
    if (queue.upcoming.length > 0) groups.push({ key: "upcoming", heading: "Coming up", rows: queue.upcoming });
  }
  if (filter === "all" || filter === "past") {
    if (queue.past.length > 0) groups.push({ key: "past", heading: "Recently finished", rows: queue.past });
  }

  const visible = groups
    .map((group) => ({ ...group, rows: group.rows.filter(matches) }))
    .filter((group) => group.rows.length > 0);

  if (events.length === 0) {
    const message = emptyBoardMessage(events);
    return (
      <div className="rounded-xl border border-border bg-card">
        <Empty
          icon={CalendarPlus}
          title={message.heading}
          text={message.body}
          action={
            <Button asChild size="sm" className="text-xs">
              <Link to="/events">{message.actionLabel}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* The board's own number: how many desks are waiting, and how many
          members sit behind them. It answers "is this page useful today?" */}
      <div className="grid gap-2.5 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card px-3.5 py-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Waiting today</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-2xl font-semibold leading-none">{counts.today}</span>
            <span className="text-[10px] text-muted-foreground">
              {counts.today === 1 ? "event" : "events"}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card px-3.5 py-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">On the roll</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-2xl font-semibold leading-none">{rollTotal}</span>
            <span className="text-[10px] text-muted-foreground">
              {rollTotal === 1 ? "member" : "members"}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card px-3.5 py-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Coming up</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-2xl font-semibold leading-none">{counts.upcoming}</span>
            <span className="text-[10px] text-muted-foreground">scheduled ahead</span>
          </p>
        </div>
      </div>

      {/* Filter and search in one bar, so the two ways of narrowing the board
          are not learned as separate things. */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
        <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 p-1">
          {(Object.keys(filterLabels) as BoardFilter[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              className={`evt-press inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors duration-150 ${
                filter === key
                  ? "bg-background text-foreground ring-1 ring-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => setFilter(key)}
            >
              {filterLabels[key]}
              <span className="tabular-nums text-muted-foreground">{counts[key]}</span>
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(change) => setQuery(change.target.value)}
            placeholder="Find an event by name or place"
            className="evt-input h-9 pl-8 text-xs"
            autoComplete="off"
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-border bg-card">
          <Empty
            icon={Search}
            title={`Nothing matches “${query.trim()}”`}
            text="Clear the search, or switch the filter back to All to see every event."
            action={
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-xs"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Show every event
              </Button>
            }
          />
        </div>
      ) : (
        visible.map((group) => (
          <section key={group.key} className="space-y-2">
            <div className="flex items-baseline justify-between gap-3 px-0.5">
              <h2 className="text-xs font-semibold">{group.heading}</h2>
              <span className="tabular-nums text-[10px] text-muted-foreground">
                {group.rows.length}
              </span>
            </div>
            <ul className="space-y-2">
              {group.rows.map((event, index) => (
                <EventRow key={event.id} event={event} index={index} today={today} rollTotal={rollTotal} />
              ))}
            </ul>
          </section>
        ))
      )}

      <p className="px-0.5 text-[10px] leading-relaxed text-muted-foreground">
        Events retire from this board a month after their date, so the list stays short. Nothing is deleted —
        the attendance already recorded stays on the event.
      </p>
    </div>
  );
}

function EventRow({
  event,
  index,
  today,
  rollTotal,
}: {
  event: EventRecord;
  index: number;
  today: string;
  rollTotal: number;
}) {
  const chip = dateChip(event.eventDate);
  const status = eventStatusOf(event, today);
  const state = attendanceStateOf(event, event.checkinCount, rollTotal, today);
  const fill = capacityFill(event.checkinCount, event.capacity);
  const live = status === "today";

  return (
    <li className="evt-card" style={{ animationDelay: `${Math.min(index, 8) * 60}ms` }}>
      <div
        className={`group flex flex-wrap items-center gap-3 rounded-xl border bg-card p-2.5 transition-colors duration-150 ${
          live ? "border-emerald-300 bg-emerald-50/40" : "border-border hover:border-foreground/20"
        }`}
      >
        {/* The poster's own date tab, so a board row and a card read the same. */}
        <span className="grid w-11 shrink-0 place-items-center rounded-lg border border-border bg-background py-1">
          <span className="text-[9px] font-semibold tracking-wide text-muted-foreground">{chip.month}</span>
          <span className="tabular-nums text-base font-semibold leading-none">{chip.day}</span>
          <span className="text-[9px] text-muted-foreground">{chip.weekday}</span>
        </span>

        <div className="flex min-w-0 flex-1 items-center gap-3">
          {/* The event's own poster, at every width. It used to be hidden below
              the small breakpoint, which is exactly where a board is read most —
              the usher scanning at the door. An event with no uploaded cover
              keeps the same slot with a calendar mark, so a row never looks
              like a picture that failed to load. */}
          <span className="grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-gradient-to-br from-primary/12 via-muted to-muted/40 sm:h-11 sm:w-16">
            {event.coverImageUrl ? (
              <img
                src={event.coverImageUrl}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <CalendarDays className="h-4 w-4 text-primary/35" aria-hidden />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold leading-tight">{event.title}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" aria-hidden />
                {formatTimeRange(event.startsAt, event.endsAt)}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" aria-hidden />
                {event.location}
              </span>
              {event.ministry ? <span className="truncate">{event.ministry}</span> : null}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={stateTones[state] ?? "gray"}>{attendanceStateLabels[state]}</Pill>
          <span className="inline-flex items-center gap-1 tabular-nums text-[10px] text-muted-foreground">
            <Users className="h-3 w-3" aria-hidden />
            {event.checkinCount}
            {rollTotal > 0 ? ` / ${rollTotal}` : ""}
          </span>
          {fill ? (
            <span className="hidden items-center gap-1.5 sm:inline-flex">
              <span className="h-1 w-12 overflow-hidden rounded-full bg-muted">
                <span
                  className={`block h-full rounded-full ${fill.full ? "bg-emerald-500" : "bg-primary"}`}
                  style={{ width: `${fill.percent}%` }}
                />
              </span>
              <span className="tabular-nums text-[10px] text-muted-foreground">{fill.percent}%</span>
            </span>
          ) : null}
          <Button asChild size="sm" className="evt-press h-8 text-[11px]">
            <Link to="/attendance" search={{ eventId: event.id }}>
              <ScanLine className="mr-1 h-3.5 w-3.5" /> Take attendance
              <ChevronRight className="ml-1 h-3 w-3 opacity-70" />
            </Link>
          </Button>
        </div>
      </div>
    </li>
  );
}
