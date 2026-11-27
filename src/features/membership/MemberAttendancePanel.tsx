import { useEffect, useState } from "react";
import { CalendarCheck } from "lucide-react";
import {
  plainAge,
  standingLabels,
  standingTone,
  type AttendanceSummary,
} from "./attendance-history-directory";
import type { MemberAttendanceHistory } from "./membership.server";
import { memberAttendanceHistoryFn } from "./membership.functions";

/**
 * How active one member really is.
 *
 * The roll could already say the last time somebody was seen. A pastor reading a
 * single record needed the next question answered: is this person here every
 * week, here now and then, or slipping away? "Not attending" is the same
 * three-month window the Inactive Members tab uses, so a person the tab flags
 * reads the same way on their own record.
 *
 * It loads itself, because this is the fact the profile exists to answer. A
 * refusal is shown in grey: reading the roll does not always come with the
 * attendance grant, and a missing side-panel is not an alarm.
 */

const toneClasses: Record<"good" | "neutral" | "warn" | "alert", string> = {
  good: "text-emerald-700",
  neutral: "text-muted-foreground",
  warn: "text-amber-700",
  alert: "text-destructive",
};

function shortDate(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function MemberAttendancePanel({
  memberId,
  churchId,
}: {
  memberId: string;
  churchId?: string | null | undefined;
}) {
  const [history, setHistory] = useState<MemberAttendanceHistory | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let live = true;
    setBusy(true);
    memberAttendanceHistoryFn({ data: { id: memberId, churchId: churchId ?? undefined } })
      .then((result) => {
        if (!live) return;
        if (result.ok) {
          setHistory(result.data);
          setRefused(null);
        } else {
          setHistory(null);
          setRefused(result.error);
        }
        setBusy(false);
      })
      .catch(() => {
        if (!live) return;
        setHistory(null);
        setRefused("Attendance history could not be loaded.");
        setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [memberId, churchId]);

  if (busy) {
    return (
      <div className="space-y-2" aria-busy>
        <div className="h-3 w-24 animate-pulse rounded bg-muted" />
        <div className="h-5 w-2/3 animate-pulse rounded bg-muted" />
        <div className="h-6 w-full animate-pulse rounded bg-muted" />
      </div>
    );
  }

  if (refused) return <p className="text-[11px] text-muted-foreground">{refused}</p>;
  if (!history) return null;

  const summary: AttendanceSummary = history.summary;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          <CalendarCheck className="h-3 w-3" aria-hidden /> Attendance
        </p>
        <span
          className={`rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium ${toneClasses[standingTone(summary.standing)]}`}
        >
          {standingLabels[summary.standing]}
        </span>
      </div>

      <p className={`text-[12px] font-medium ${toneClasses[standingTone(summary.standing)]}`}>{summary.headline}</p>
      <p className="text-[10px] text-muted-foreground">{summary.detail}</p>

      {/* One block per week, oldest on the left, filled when they were in church. */}
      {summary.strip.length > 0 && (
        <div>
          <div className="flex gap-1" role="img" aria-label={`Weeks attended, oldest first: ${summary.weeksPresent} of ${summary.weeksObserved}`}>
            {summary.strip.map((week) => (
              <span
                key={week.weekStart}
                title={`Week of ${shortDate(week.weekStart)} — ${week.present ? "present" : "not recorded"}`}
                className={`h-4 flex-1 rounded-sm ${
                  week.present ? "bg-primary" : "border border-dashed border-border bg-muted/40"
                }`}
              />
            ))}
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">
            Each block is one week, oldest left. Filled means present that week.
          </p>
        </div>
      )}

      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted-foreground">
        <div className="flex gap-1">
          <dt>Visits recorded</dt>
          <dd className="font-medium text-foreground tabular-nums">{summary.total}</dd>
        </div>
        <div className="flex gap-1">
          <dt>This year</dt>
          <dd className="font-medium text-foreground tabular-nums">{summary.thisYear}</dd>
        </div>
        <div className="flex gap-1">
          <dt>Last present</dt>
          <dd className="font-medium text-foreground">
            {summary.lastPresentAt ? shortDate(summary.lastPresentAt) : "never"}
            {summary.daysSinceLast !== null ? ` (${plainAge(summary.daysSinceLast)})` : ""}
          </dd>
        </div>
      </dl>

      {history.visits.length > 0 && (
        <ul className="divide-y divide-border border-t border-border text-[11px]">
          {history.visits.slice(0, 5).map((visit) => (
            <li key={`${visit.at}-${visit.eventTitle ?? ""}`} className="flex items-center justify-between gap-3 py-1">
              <span className="truncate text-foreground">{visit.eventTitle ?? "Service"}</span>
              <span className="shrink-0 text-muted-foreground">{shortDate(visit.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
