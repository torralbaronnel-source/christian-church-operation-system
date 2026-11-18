import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Camera,
  CameraOff,
  Check,
  Clock,
  ScanLine,
  Search,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { findMember, memberOptions, type MemberRecord } from "@/lib/member-directory";
import {
  attendanceDeniedMessage,
  attendanceMethodLabels,
  canMarkAttendance,
  checkinClosedMessage,
  checkinOpen,
  eventStatusOf,
  formatCheckinTime,
  formatEventDate,
  formatTimeRange,
  localDateIso,
  parseMemberScan,
  roleLabel,
  type CheckinRecord,
  type EventRecord,
} from "./events-directory";
import { loadAttendanceFn, loadEventsFn, markPresentFn, undoCheckinFn } from "./events.functions";
import { Empty, Field, Notice, Panel, Pill } from "./events-ui";

type CameraState = "off" | "starting" | "on" | "unavailable";

export function AttendanceDesk({ eventId, role }: { eventId?: string | undefined; role: string }) {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [event, setEvent] = useState<EventRecord | undefined>(undefined);
  const [checkins, setCheckins] = useState<CheckinRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<{ member: MemberRecord | string; method: "qr-scan" | "manual" } | undefined>(
    undefined,
  );
  const [busy, setBusy] = useState(false);
  const today = localDateIso();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    loadEventsFn({ data: {} })
      .then((snapshot) => {
        if (!alive) return;
        setEvents(snapshot.events);
      })
      .catch(() => alive && setError("Could not load events. Reload the page to try again."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!eventId) {
      setEvent(undefined);
      setCheckins([]);
      return;
    }
    let alive = true;
    loadAttendanceFn({ data: { eventId } })
      .then((snapshot) => {
        if (!alive) return;
        setEvent(snapshot.event);
        setCheckins(snapshot.checkins);
      })
      .catch(() => alive && setError("Could not load the attendance list."));
    return () => {
      alive = false;
    };
  }, [eventId]);

  const open = event ? checkinOpen(event, today) : false;
  const suggestions = useMemo(() => (query.trim() ? memberOptions(query).slice(0, 6) : []), [query]);
  const presentNos = useMemo(() => new Set(checkins.map((entry) => entry.memberNo)), [checkins]);

  async function refresh(eventIdToLoad: string) {
    const snapshot = await loadAttendanceFn({ data: { eventId: eventIdToLoad } });
    setEvent(snapshot.event);
    setCheckins(snapshot.checkins);
    const list = await loadEventsFn({ data: {} });
    setEvents(list.events);
  }

  async function checkIn(member: MemberRecord | string, method: "qr-scan" | "manual") {
    if (!event) return;
    if (!canMarkAttendance(role)) {
      setError(attendanceDeniedMessage);
      return;
    }
    if (!checkinOpen(event, today)) {
      setError(checkinClosedMessage);
      return;
    }
    setBusy(true);
    setError(undefined);
    const isMember = typeof member !== "string";
    const result = await markPresentFn({
      data: {
        eventId: event.id,
        memberRef: isMember ? member.memberNo : member,
        memberName: isMember ? [member.title, member.firstName, member.lastName].filter(Boolean).join(" ") : undefined,
        ministry: isMember ? member.ministry ?? undefined : undefined,
        method,
        actorRole: role,
      },
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPending(undefined);
    setQuery("");
    setNotice(
      result.warning ??
        `${result.data.memberName} is present — ${attendanceMethodLabels[result.data.method]} at ${formatCheckinTime(result.data.checkedInAt)}.`,
    );
    await refresh(event.id);
  }

  async function undo(entry: CheckinRecord) {
    setBusy(true);
    const result = await undoCheckinFn({ data: { id: entry.id } });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(result.warning ?? `Removed the check-in for ${entry.memberName}.`);
    if (event) await refresh(event.id);
  }

  if (loading) {
    return <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-xs text-muted-foreground">Loading…</p>;
  }

  if (!eventId) {
    return (
      <div className="space-y-4">
        {!canMarkAttendance(role) && <Notice>{attendanceDeniedMessage}</Notice>}
        <Panel title="Choose an event" description="Pick the service or gathering you are taking attendance for." padded={false}>
          {events.length === 0 ? (
            <Empty
              icon={UserCheck}
              title="No events to check in"
              text="A Church Admin has to schedule an event before ushers can mark attendance."
              action={
                <Button asChild size="sm" className="text-xs">
                  <Link to="/events">Go to events</Link>
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-border">
              {events.map((entry) => {
                const status = eventStatusOf(entry, today);
                return (
                  <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{entry.title}</p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {formatEventDate(entry.eventDate)} • {formatTimeRange(entry.startsAt, entry.endsAt)} • {entry.location}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Pill tone={status === "completed" ? "gray" : status === "today" ? "green" : "blue"}>
                        {status === "completed" ? "Completed" : status === "today" ? "Live today" : "Upcoming"}
                      </Pill>
                      <span className="tabular-nums text-[11px] text-muted-foreground">{entry.checkinCount} present</span>
                      <Button asChild size="sm" variant="outline" className="h-7 text-[11px]">
                        <Link to="/attendance" search={{ eventId: entry.id }}>
                          <ScanLine className="mr-1 h-3 w-3" /> Check in
                        </Link>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    );
  }

  if (!event) {
    return (
      <Panel title="Event not found" padded={false}>
        <Empty
          icon={ScanLine}
          title="That event is not in this church"
          text="It may have been removed. Pick another event to take attendance for."
          action={
            <Button asChild size="sm" className="text-xs">
              <Link to="/attendance">Choose an event</Link>
            </Button>
          }
        />
      </Panel>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild size="sm" variant="ghost" className="h-7 text-[11px]">
            <Link to="/attendance">
              <ArrowLeft className="mr-1 h-3 w-3" /> All events
            </Link>
          </Button>
          <div className="min-w-0">
            <h2 className="truncate text-xs font-semibold">{event.title}</h2>
            <p className="text-[10px] text-muted-foreground">
              {formatEventDate(event.eventDate)} • {formatTimeRange(event.startsAt, event.endsAt)} • {event.location}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Pill tone={open ? "green" : "red"}>{open ? "Check-in open" : "Check-in closed"}</Pill>
          <span className="tabular-nums text-[11px] text-muted-foreground">{checkins.length} present</span>
        </div>
      </div>

      {!open && (
        <Notice>
          {eventStatusOf(event, today) === "completed" ? checkinClosedMessage : "This event has been closed by a Church Admin."}
        </Notice>
      )}
      {!canMarkAttendance(role) && <Notice>{attendanceDeniedMessage}</Notice>}
      {error && <Notice onDismiss={() => setError(undefined)}>{error}</Notice>}
      {notice && (
        <Notice tone="blue" onDismiss={() => setNotice(undefined)}>
          {notice}
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.05fr_1fr]">
        <div className="space-y-3">
          <Panel title="Scan or search a member" description="QR scan first, or type a name or member number.">
            <div className="space-y-3">
              <QrScanner
                disabled={!open || !canMarkAttendance(role)}
                onScan={(payload) => {
                  const memberNo = parseMemberScan(payload);
                  if (!memberNo) {
                    setError("That QR code is not a CCOS member code.");
                    return;
                  }
                  const member = findMember(memberNo);
                  setPending({ member: member ?? memberNo, method: "qr-scan" });
                }}
              />

              <Field label="Member search" id="member-search" hint="Permanent number or name — e.g. CCOS-2026-0001">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="member-search"
                    value={query}
                    onChange={(change) => setQuery(change.target.value)}
                    placeholder="Search by member name or member number"
                    className="h-8 pl-8 text-xs"
                    disabled={!open}
                    autoComplete="off"
                  />
                </div>
              </Field>

              {suggestions.length > 0 && (
                <div className="overflow-hidden rounded-md border border-border">
                  <ul className="divide-y divide-border">
                    {suggestions.map((member) => (
                      <li key={member.memberNo}>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-[11px] hover:bg-accent"
                          onClick={() => setPending({ member, method: "manual" })}
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-medium">
                              {[member.title, member.firstName, member.lastName].filter(Boolean).join(" ")}
                            </span>
                            <span className="block truncate text-[10px] text-muted-foreground">
                              {member.memberNo} • {member.ministry ?? "Unassigned"}
                            </span>
                          </span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {presentNos.has(member.memberNo) ? "Already present" : "Mark present"}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {query.trim() && suggestions.length === 0 && (
                <p className="text-[11px] text-muted-foreground">No member matches “{query.trim()}”.</p>
              )}

              {pending && (
                <ConfirmationCard
                  member={pending.member}
                  method={pending.method}
                  event={event}
                  busy={busy}
                  onCancel={() => setPending(undefined)}
                  onConfirm={() => void checkIn(pending.member, pending.method)}
                />
              )}
            </div>
          </Panel>
        </div>

        <Panel
          title="Present members"
          description={`${checkins.length} checked in — newest first.`}
          padded={false}
          actions={
            <Button asChild size="sm" variant="outline" className="h-7 text-[11px]">
              <Link to="/events">
                <Users className="mr-1 h-3 w-3" /> Events
              </Link>
            </Button>
          }
        >
          {checkins.length === 0 ? (
            <Empty
              icon={UserCheck}
              title="Nobody checked in yet"
              text="Scanned or searched members appear here the moment they are marked present."
            />
          ) : (
            <ul className="divide-y divide-border">
              {checkins.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{entry.memberName}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {entry.memberNo}
                      {entry.ministry ? ` • ${entry.ministry}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                      <Clock className="h-3 w-3" /> {formatCheckinTime(entry.checkedInAt)}
                    </span>
                    <Pill tone={entry.method === "qr-scan" ? "blue" : "gray"}>
                      {attendanceMethodLabels[entry.method]}
                    </Pill>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-[10px] text-destructive"
                      disabled={busy}
                      onClick={() => void undo(entry)}
                      aria-label={`Undo check-in for ${entry.memberName}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function ConfirmationCard({
  member,
  method,
  event,
  busy,
  onCancel,
  onConfirm,
}: {
  member: MemberRecord | string;
  method: "qr-scan" | "manual";
  event: EventRecord;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const isRecord = typeof member !== "string";
  const name = isRecord ? [member.title, member.firstName, member.lastName].filter(Boolean).join(" ") : member;
  const memberNo = isRecord ? member.memberNo : member;
  return (
    <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-3">
      <p className="text-[11px] font-semibold text-emerald-900">{name}</p>
      <p className="mt-0.5 text-[10px] text-emerald-800">
        {memberNo}
        {isRecord && member.servingTitle ? ` • ${member.servingTitle}` : ""}
        {isRecord && member.ministry ? ` • ${member.ministry}` : ""}
      </p>
      <p className="mt-2 text-[11px] text-emerald-900">
        Mark this member as <span className="font-semibold">present</span> for {event.title}?
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={busy} onClick={onConfirm}>
          <Check className="mr-1 h-3 w-3" /> {busy ? "Marking…" : "Yes, mark present"}
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={busy} onClick={onCancel}>
          No / cancel
        </Button>
        <Pill tone="gray">{attendanceMethodLabels[method]}</Pill>
      </div>
    </div>
  );
}

/**
 * Camera QR reader. Uses the browser's own BarcodeDetector where it exists
 * (Chrome/Edge on Android, ChromeOS, macOS) and otherwise says so plainly
 * instead of pretending to scan. Typing a member number always works.
 */
function QrScanner({ disabled, onScan }: { disabled: boolean; onScan: (payload: string) => void }) {
  const [state, setState] = useState<CameraState>("off");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  function stop() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setState("off");
  }

  useEffect(() => stop, []);

  async function start() {
    setState("starting");
    const detectorClass = (
      window as unknown as {
        BarcodeDetector?: new (options?: { formats?: string[] }) => {
          detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
        };
      }
    ).BarcodeDetector;
    if (!detectorClass) {
      setState("unavailable");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const detector = new detectorClass({ formats: ["qr_code"] });
      setState("on");
      timerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        detector
          .detect(video)
          .then((codes) => {
            const raw = codes[0]?.rawValue;
            if (raw) {
              stop();
              onScanRef.current(raw);
            }
          })
          .catch(() => undefined);
      }, 700);
    } catch {
      setState("unavailable");
    }
  }

  return (
    <div className="rounded-md border border-border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-medium">
          <Camera className="h-3.5 w-3.5" /> Camera QR scanner
        </p>
        {state === "on" ? (
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={stop}>
            <CameraOff className="mr-1 h-3 w-3" /> Stop camera
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-[11px]"
            disabled={disabled || state === "starting"}
            onClick={() => void start()}
          >
            <Camera className="mr-1 h-3 w-3" /> {state === "starting" ? "Starting…" : "Start camera"}
          </Button>
        )}
      </div>
      {state === "on" && (
        <video
          ref={videoRef}
          muted
          playsInline
          className="mt-2 aspect-video w-full rounded-md border border-border bg-black object-cover"
        />
      )}
      {state === "off" && (
        <p className="mt-1.5 text-[10px] text-muted-foreground">
          Point the rear camera at the member's permanent QR code.
        </p>
      )}
      {state === "unavailable" && (
        <p className="mt-1.5 text-[10px] text-amber-700">
          This browser has no camera QR reader. Use the member search below or scan from the church kiosk.
        </p>
      )}
    </div>
  );
}

export { roleLabel, canMarkAttendance };
