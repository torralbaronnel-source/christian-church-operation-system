import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Camera, Check, ScanLine, Search, UserCheck, Users, UserX, Usb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { findMember, memberOptions, type MemberRecord } from "@/lib/member-directory";
import { demoDirectory, isDemoChurch } from "@/lib/demo-church";
import {
  attendanceDeniedMessage,
  attendanceMethodLabels,
  attendanceStatusLabels,
  canMarkAttendance,
  checkinClosedMessage,
  checkinOpen,
  eventStatusOf,
  formatCheckinTime,
  formatEventDate,
  fillPercent,
  headcountByMinistry,
  formatTimeRange,
  localDateIso,
  missingFromRoll,
  parseMemberScan,
  roleLabel,
  type CheckinRecord,
  type EventRecord,
  type RosterEntry,
} from "./events-directory";
import { loadAttendanceFn, loadEventsFn, markPresentFn } from "./events.functions";
import { QrCamera } from "./QrCamera";
import { HardwareScanner } from "./HardwareScanner";
import { listMembersPageFn, lookupMemberFn, scanMemberPassFn, searchMembersFn } from "@/features/membership/membership.functions";
import { listHouseholdsFn } from "@/features/households/households.functions";
import {
  dependentsByPermanentNo,
  householdRoleLabels,
  type HouseholdRecord,
} from "@/features/households/households-directory";
import { useActiveChurch } from "@/lib/active-church";
import { churchTagFor, type SharedScope } from "@/features/organization/shared-scope";
import { useAuth } from "@/lib/auth-query";
import { Empty, Field, Modal, Notice, Panel, Pill } from "./events-ui";
import { AttendanceHub } from "./AttendanceHub";
import { AttendanceSkeleton } from "./AttendanceSkeleton";

export function AttendanceDesk({ eventId, role }: { eventId?: string | undefined; role: string }) {
  const auth = useAuth();
  const canCheckIn = auth.authenticated ? Boolean(auth.user.permissions["attendance"]?.["write"]) : canMarkAttendance(role);
  const { churchId } = useActiveChurch();
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [event, setEvent] = useState<EventRecord | undefined>(undefined);
  const [checkins, setCheckins] = useState<CheckinRecord[]>([]);
  // The families of this church. They are what turns a guardian's scan into the
  // children waiting in Kids Church, so they load with the event.
  const [households, setHouseholds] = useState<HouseholdRecord[]>([]);
  // Who the roll says should be at this event. It is what turns the page from a
  // list of arrivals into a register: the people who did not come are the ones
  // a pastor follows up, and the desk only ever showed the arrivals.
  const [roll, setRoll] = useState<RosterEntry[]>([]);
  // Which churches the roll actually covers, so the register can say so instead
  // of quietly counting a sister church's members as its own.
  const [rollScope, setRollScope] = useState<SharedScope | null>(null);
  const [companions, setCompanions] = useState<{ memberNo: string; fullName: string; role: string }[]>([]);
  const [companionPicks, setCompanionPicks] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<{
    member: MemberRecord | string;
    method: "qr-scan" | "manual";
    /** A guest's card, which is what the check-in resolves instead of a number. */
    raw?: string | undefined;
  } | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  // Which reader the usher is holding. The camera is never taken away: picking
  // the reader adds its panel above it, so a desk with no reader loses nothing.
  const [source, setSource] = useState<"camera" | "reader">("camera");
  const [flash, setFlash] = useState(false);
  const audioRef = useRef<AudioContext | null>(null);
  const today = localDateIso();

  // A short chime plus a green flash confirms a check-in landed, so an usher
  // watching the queue does not have to read the banner for every member.
  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(false), 900);
    return () => window.clearTimeout(id);
  }, [flash]);

  function chime() {
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      audioRef.current ??= new Ctor();
      const ctx = audioRef.current;
      void ctx.resume().catch(() => undefined);
      const tone = (freq: number, at: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        osc.type = "sine";
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
        gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.18);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + at);
        osc.stop(ctx.currentTime + at + 0.22);
      };
      tone(880, 0);
      tone(1320, 0.1);
    } catch {
      // A blocked audio context is not worth surfacing: the flash still shows.
    }
  }

  useEffect(() => {
    if (!churchId) return;
    let alive = true;
    setLoading(true);
    loadEventsFn({ data: { churchId } })
      .then((snapshot) => {
        if (!alive) return;
        setEvents(snapshot.events);
      })
      .catch(() => alive && setError("Could not load events. Reload the page to try again."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [churchId]);

  useEffect(() => {
    if (!eventId || !churchId) {
      setEvent(undefined);
      setCheckins([]);
      return;
    }
    let alive = true;
    loadAttendanceFn({ data: { eventId, churchId } })
      .then((snapshot) => {
        if (!alive) return;
        setEvent(snapshot.event);
        setCheckins(snapshot.checkins);
      })
      .catch(() => alive && setError("Could not load the attendance list."));
    return () => {
      alive = false;
    };
  }, [eventId, churchId]);

  // The roll behind the desk, and how many members the church has in total.
  // One page of the active roll is enough to name the follow-up list; the count
  // beside it is what keeps the numbers honest when the roll is huge.
  const [rollTotal, setRollTotal] = useState(0);
  useEffect(() => {
    // The roll is loaded on the board as well as inside an event: the board's
    // "on the roll" tile and every row's "4 / 312" both need it, and a church
    // with no event chosen still wants to know how big its roll is.
    if (!churchId) {
      setRoll([]);
      setRollTotal(0);
      setRollScope(null);
      return;
    }
    // The demo church keeps its roll on this device and has none saved, so it
    // never asks the server for one.
    if (isDemoChurch(churchId)) {
      const demo = demoDirectory();
      const people: RosterEntry[] = demo.map((member) => ({
        memberNo: member.memberNo,
        name: [member.title, member.firstName, member.lastName].filter(Boolean).join(" "),
        ...(member.ministry ? { ministry: member.ministry } : {}),
      }));
      setRoll(people);
      setRollTotal(people.length);
      return;
    }
    let alive = true;
    // The roll follows the same organization rule as the member list and the
    // schedule, so a centralized network is one register here too. It reads
    // names, so it follows the member registry's rule rather than attendance's:
    // a church may not chase people whose names it is not allowed to read.
    listMembersPageFn({ data: { churchId, page: 1, pageSize: 500, view: "active" } })
      .then((result) => {
        if (!alive || !result.ok) return;
        const scope = result.data.scope;
        setRollScope(scope ?? null);
        setRoll(
          result.data.members.map((row) => {
            // Null unless the roll really spans churches, so a single church
            // never repeats its own name on every row.
            const church = scope ? (churchTagFor(scope, row.churchId) ?? undefined) : undefined;
            return {
              memberNo: row.permanentMemberNo,
              name: [row.title, row.firstName, row.lastName].filter(Boolean).join(" "),
              ...(row.ministry ? { ministry: row.ministry } : {}),
              ...(row.churchId ? { churchId: row.churchId } : {}),
              ...(church ? { church } : {}),
            };
          }),
        );
        setRollTotal(result.data.total);
      })
      .catch(() => alive && setRoll([]));
    return () => {
      alive = false;
    };
  }, [churchId]);

  const open = event ? checkinOpen(event, today) : false;
  // Suggestions come from this church's own records. While the search is in
  // flight the last answer stays on screen, so the list does not flicker.
  const [suggestions, setSuggestions] = useState<MemberRecord[]>([]);
  useEffect(() => {
    const needle = query.trim();
    if (!needle || !churchId) {
      setSuggestions([]);
      return;
    }
    let alive = true;
    // The bundled demo church searches its own local roll. A real church searches
    // only what it has saved: an empty directory stays empty, so no church ever
    // borrows another church's names.
    if (isDemoChurch(churchId)) {
      setSuggestions(memberOptions(needle, demoDirectory()).slice(0, 6));
      return;
    }
    const id = window.setTimeout(() => {
      searchMembersFn({ data: { query: needle, churchId } })
        .then((result) => {
          if (!alive) return;
          setSuggestions(
            result.members.map((row) => ({
              memberNo: row.permanentMemberNo,
              firstName: row.firstName,
              lastName: row.lastName,
              ministry: row.ministry,
              phone: row.phone ?? "",
              email: row.email ?? "",
              status: "Active" as const,
              ...(row.title ? { title: row.title } : {}),
              ...(row.servingTitle ? { servingTitle: row.servingTitle } : {}),
            })),
          );
        })
        .catch(() => alive && setSuggestions([]));
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [query, churchId]);
  const presentNos = useMemo(() => new Set(checkins.map((entry) => entry.memberNo)), [checkins]);

  // The numbers a pastor actually acts on: who is still missing, how full the
  // room is, and where the crowd comes from. All three are derived, so the desk
  // never asks the server a second question.
  const missing = useMemo(() => missingFromRoll(roll, checkins), [roll, checkins]);
  const fill = fillPercent(checkins.length, event?.capacity);
  const split = useMemo(() => headcountByMinistry(checkins), [checkins]);
  const [board, setBoard] = useState<"present" | "missing">("present");
  /**
   * Present means present, in this church.
   *
   * A member number is unique on one church's own roll, so one number here is
   * one person. The old check compared names loosely, which let a second row
   * through when a saved record and the sample roll spelled a name differently;
   * the database then refused it with "Could not record the check-in", a
   * sentence that told the usher nothing.
   */
  function isPresent(member: MemberRecord): boolean {
    return presentNos.has(member.memberNo);
  }

  async function refresh(eventIdToLoad: string) {
    const snapshot = await loadAttendanceFn({ data: { eventId: eventIdToLoad, churchId } });
    setEvent(snapshot.event);
    setCheckins(snapshot.checkins);
    const list = await loadEventsFn({ data: { churchId } });
    setEvents(list.events);
    // The demo church keeps its roll on this device and has no families saved,
    // so it never asks the server for them.
    if (isDemoChurch(churchId)) {
      setHouseholds([]);
      return;
    }
    const families = await listHouseholdsFn({ data: { churchId } }).catch(() => [] as HouseholdRecord[]);
    setHouseholds(families);
  }

  /**
   * Open the confirmation popup. If the person belongs to a family, the children
   * and relatives of that family ride along: the usher confirms once and the
   * whole household is marked present.
   */
  function openPending(member: MemberRecord | string, method: "qr-scan" | "manual", raw?: string) {
    const memberNo = typeof member === "string" ? member : member.memberNo;
    const family = dependentsByPermanentNo(memberNo, households).filter(
      (child) => !presentNos.has(child.memberNo),
    );
    setCompanions(family);
    setCompanionPicks(family.map((child) => child.memberNo));
    setPending({ member, method, raw });
  }

  function closePending() {
    setPending(undefined);
    setCompanions([]);
    setCompanionPicks([]);
  }

  async function checkIn(member: MemberRecord | string, method: "qr-scan" | "manual", raw?: string) {
    if (!event) {
      setPending(undefined);
      return;
    }
    // Every refusal below also closes the confirmation popup, otherwise it stays
    // open over the error and the usher cannot tell why nothing happened.
    if (!canCheckIn) {
      setPending(undefined);
      setError(attendanceDeniedMessage);
      return;
    }
    if (!checkinOpen(event, today)) {
      setPending(undefined);
      setError(checkinClosedMessage);
      return;
    }
    setBusy(true);
    setError(undefined);
    const isMember = typeof member !== "string";
    const eventIdToRefresh = event.id;
    let landing: { ok: true; note: string } | { ok: false; error: string };
    try {
      const result = await markPresentFn({
        data: {
          eventId: eventIdToRefresh,
          memberRef: raw ?? (isMember ? member.memberNo : member),
          memberName: isMember
            ? [member.title, member.firstName, member.lastName].filter(Boolean).join(" ")
            : undefined,
          ministry: isMember ? member.ministry ?? undefined : undefined,
          method,
          actorRole: role,
          churchId,
        },
      });
      landing = result.ok
        ? {
            ok: true,
            note:
              result.warning ??
              `${result.data.memberName} is present${result.data.attendanceStatus === "visitor" ? " as a Visitor" : ""} — ${attendanceMethodLabels[result.data.method]} at ${formatCheckinTime(result.data.checkedInAt)}.`,
          }
        : { ok: false, error: result.error };
    } catch (thrown) {
      // The call's own sentence, not a guess. `apiRequest` already says exactly
      // what went wrong - "Sign in required.", "Permission denied.", "That
      // endpoint no longer exists on the API.", the API being down - and the
      // old `catch {}` threw all of it away, so every failure read "Check the
      // connection" whether or not the connection was ever the problem.
      landing = {
        ok: false,
        error:
          thrown instanceof Error && thrown.message.trim()
            ? thrown.message
            : "Could not record the check-in. Check the connection and try again.",
      };
    } finally {
      // The popup must never stay stuck on "Marking…": the busy flag is always
      // released, whether the call succeeded, was refused, or threw.
      setBusy(false);
    }

    // Either way the confirmation closes, so the usher can move on at once.
    setPending(undefined);

    if (!landing.ok) {
      setError(landing.error);
      return;
    }
    setQuery("");
    setNotice(landing.note);
    setFlash(true);
    chime();

    // The chosen children of the same family are marked present too: Kids Church
    // needs each child's own record, not just the guardian's.
    const children = companions.filter((child) => companionPicks.includes(child.memberNo));
    const childrenFailed: string[] = [];
    for (const child of children) {
      try {
        const result = await markPresentFn({
          data: {
            eventId: eventIdToRefresh,
            memberRef: child.memberNo,
            memberName: child.fullName,
            method,
            actorRole: role,
            churchId,
          },
        });
        if (!result.ok) childrenFailed.push(child.fullName);
      } catch {
        childrenFailed.push(child.fullName);
      }
    }
    closePending();
    if (children.length > 0) {
      setNotice(
        childrenFailed.length === 0
          ? `${landing.note} ${children.length === 1 ? "Their child was" : `Their ${children.length} children were`} marked present too.`
          : `${landing.note} Could not mark: ${childrenFailed.join(", ")}.`,
      );
    }

    try {
      await refresh(eventIdToRefresh);
    } catch {
      setError("The check-in was saved but the list could not reload. Refresh the page to see it.");
    }
  }

  /**
   * Turn whatever the scanner read into a person.
   *
   * The server is asked first, because only it can tell a permanent pass (an
   * opaque token) from an older one (a member number), and only it knows which
   * of this church's records the pass belongs to. The demo roll answers locally
   * because it has no API behind it.
   */
  async function resolveScan(payload: string) {
    setError(undefined);
    setResolving(true);
    try {
      const scanned = isDemoChurch(churchId)
        ? undefined
        : await scanMemberPassFn({ data: { raw: payload, churchId } });

      // Only a token-carrying pass can be refused in these two ways. An old-style
      // number keeps the path below, so an unprinted member can still be marked.
      if (scanned && scanned.kind !== "matched" && scanned.kind !== "visitor") {
        if (scanned.kind !== "unknown") {
          setError(scanned.message);
          return;
        }
        // "Unknown" also covers a code this church never issued, so fall through
        // to the number path only when the payload really holds a number.
        if (!parseMemberScan(payload)) {
          setError(scanned.message);
          return;
        }
      }

      // A guest from another church. The server has already named them from the
      // card in their hand, so no member is looked up here: they are not on this
      // church's roll, and must never be filed as if they were. Their card, not
      // their number, travels with the check-in, because two churches may print
      // the same number.
      if (scanned?.kind === "visitor" && scanned.match) {
        const fullName = scanned.match.name.trim();
        const [first, ...rest] = fullName.split(" ");
        const guest: MemberRecord = {
          memberNo: scanned.match.memberNo,
          firstName: first ?? fullName,
          lastName: rest.join(" "),
          ministry: scanned.match.ministry ?? "",
          phone: "",
          email: "",
          status: "Visitor",
        };
        openPending(guest, "qr-scan", payload);
        return;
      }

      const memberNo = scanned?.match?.memberNo ?? parseMemberScan(payload);
      if (!memberNo) {
        setError(
          "That QR code is not a COSS member pass. Ask the member for their card or type the number.",
        );
        return;
      }
      // The demo church reads its own local roll; a real church asks the server
      // for its saved member and falls back to the bare number only. Neither one
      // ever borrows the bundled sample directory.
      const saved = isDemoChurch(churchId) ? undefined : await lookupMemberFn({ data: { memberNo, churchId } });
      const demo = isDemoChurch(churchId) ? findMember(memberNo, demoDirectory()) : undefined;
      let ref: MemberRecord | undefined = demo;
      if (saved) {
        ref = {
          memberNo: saved.permanentMemberNo,
          firstName: saved.firstName,
          lastName: saved.lastName,
          ministry: saved.ministry,
          phone: saved.phone ?? "",
          email: saved.email ?? "",
          status: "Active",
          ...(saved.title ? { title: saved.title } : {}),
          ...(saved.servingTitle ? { servingTitle: saved.servingTitle } : {}),
          ...(saved.churchId ? { churchId: saved.churchId } : {}),
          ...(saved.attendanceCount !== undefined
            ? { attendanceCount: saved.attendanceCount }
            : {}),
          ...(saved.lastPresentAt ? { lastPresentAt: saved.lastPresentAt } : {}),
        };
      }
      if (ref && isPresent(ref)) {
        setError(`${[ref.title, ref.firstName, ref.lastName].filter(Boolean).join(" ")} is already marked present for this event.`);
        return;
      }
      if (!ref && presentNos.has(memberNo)) {
        setError(`${memberNo} is already marked present for this event.`);
        return;
      }
      openPending(ref ?? memberNo, "qr-scan");
    } catch (thrown) {
      // Same rule as the check-in: the lookup's own sentence travels through.
      // "Sign in required." is a real answer an usher can act on; "check the
      // connection" is not.
      setError(
        thrown instanceof Error && thrown.message.trim()
          ? thrown.message
          : "Could not look that member up. Check the connection and scan again.",
      );
    } finally {
      setResolving(false);
    }
  }

  if (loading) {
    return <AttendanceSkeleton />;
  }

  if (!eventId) {
    return (
      <div className="space-y-4">
        {!canCheckIn && <Notice>{attendanceDeniedMessage}</Notice>}
        <AttendanceHub events={events} rollTotal={rollTotal} />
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
      {flash && (
        <>
          <div className="pointer-events-none fixed inset-0 z-40 bg-emerald-400/20" aria-hidden />
          <div className="pointer-events-none fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-full bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-md">
            <Check className="mr-1 inline h-3 w-3" /> Checked in
          </div>
        </>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <Button asChild size="sm" variant="ghost" className="mt-0.5 h-7 shrink-0 px-2 text-[11px]">
            <Link to="/attendance">
              <ArrowLeft className="mr-1 h-3 w-3" /> Events
            </Link>
          </Button>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold leading-tight">{event.title}</h2>
            <p className="mt-1 truncate text-[11px] text-muted-foreground">
              {formatEventDate(event.eventDate)} · {formatTimeRange(event.startsAt, event.endsAt)} · {event.location}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[10px] font-medium">
            <span className={`h-1.5 w-1.5 rounded-full ${open ? "bg-emerald-500" : "bg-rose-500"}`} aria-hidden />
            {open ? "Check-in open" : "Check-in closed"}
          </span>
        </div>
      </div>

      {/* The three numbers the desk exists to produce: arrived, still expected,
          and how full the room is against the event's own capacity. Two tiles
          across a phone and three from a tablet up: three 105px tiles on a
          360px screen break "Still expected" over three lines. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5">
        <div className="rounded-xl border border-border bg-card px-3.5 py-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Present</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-2xl font-semibold leading-none">{checkins.length}</span>
            <span className="text-[10px] text-muted-foreground">checked in</span>
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card px-3.5 py-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Still expected</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-2xl font-semibold leading-none">{missing.total}</span>
            <span className="text-[10px] text-muted-foreground">on the roll</span>
          </p>
        </div>
        <div className="col-span-2 rounded-xl border border-border bg-card px-3.5 py-3 sm:col-span-1">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Room</p>
          {fill === null ? (
            <p className="mt-1 text-[11px] leading-tight text-muted-foreground">No capacity set on this event</p>
          ) : (
            <p className="mt-1 flex items-baseline gap-1.5">
              <span className="tabular-nums text-2xl font-semibold leading-none">{fill}%</span>
              <span className="text-[10px] text-muted-foreground">of {event.capacity}</span>
            </p>
          )}
          {fill !== null && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full ${fill >= 90 ? "bg-emerald-500" : "bg-primary"}`}
                style={{ width: `${fill}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Where the crowd comes from. It is the split a pastor reads after the
          service, and it costs nothing because the check-ins are already here. */}
      {split.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2.5">
          <span className="mr-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            By ministry
          </span>
          {split.map((row) => (
            <span
              key={row.ministry}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[10px] font-medium"
            >
              <span className="truncate">{row.ministry}</span>
              <span className="tabular-nums text-muted-foreground">{row.present}</span>
            </span>
          ))}
        </div>
      )}

      {!open && (
        <Notice>
          {eventStatusOf(event, today) === "completed" ? checkinClosedMessage : "This event has been closed by a Church Admin."}
        </Notice>
      )}
      {!canCheckIn && <Notice>{attendanceDeniedMessage}</Notice>}
      {error && <Notice onDismiss={() => setError(undefined)}>{error}</Notice>}
      {notice && (
        <Notice tone="blue" onDismiss={() => setNotice(undefined)}>
          {notice}
        </Notice>
      )}

      {pending && (
        <Modal
          open
          onClose={closePending}
          title="Mark member present?"
          description="Confirm only if this is the right member and the right event."
          footer={
            <Button
              type="button"
              size="sm"
              className="h-8 text-[11px]"
              disabled={busy}
              onClick={() => void checkIn(pending.member, pending.method, pending.raw)}
            >
              <Check className="mr-1 h-3 w-3" /> {busy ? "Marking…" : "Yes, mark present"}
            </Button>
          }
        >
          <MemberSummary
            member={pending.member}
            method={pending.method}
            event={event}
            rollChurch={
              rollScope && typeof pending.member !== "string" && pending.member.churchId
                ? (churchTagFor(rollScope, pending.member.churchId) ?? undefined)
                : undefined
            }
          />
          {companions.length > 0 && (
            <div className="mt-3 rounded-md border border-border bg-muted/30 p-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Same family — mark present too
              </p>
              <ul className="mt-1.5 space-y-1">
                {companions.map((child) => (
                  <li key={child.memberNo}>
                    <label className="flex items-center gap-2 text-[11px]">
                      <input
                        type="checkbox"
                        checked={companionPicks.includes(child.memberNo)}
                        onChange={(change) =>
                          setCompanionPicks((picks) =>
                            change.target.checked
                              ? [...picks, child.memberNo]
                              : picks.filter((pick) => pick !== child.memberNo),
                          )
                        }
                      />
                      <span className="truncate">
                        {child.fullName}{" "}
                        <span className="text-[10px] text-muted-foreground">
                          ({householdRoleLabels[child.role as keyof typeof householdRoleLabels] ?? child.role} · {child.memberNo})
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Modal>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.05fr_1fr]">
        <div className="space-y-3">
          <Panel title="Scan or search a member" description="Scan a card, or type a name or member number.">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/30 p-1">
                <button
                  type="button"
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors duration-150 ${
                    source === "camera"
                      ? "bg-background text-foreground ring-1 ring-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => setSource("camera")}
                >
                  <Camera className="h-3.5 w-3.5" /> Phone or webcam
                </button>
                <button
                  type="button"
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors duration-150 ${
                    source === "reader"
                      ? "bg-background text-foreground ring-1 ring-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => setSource("reader")}
                >
                  <Usb className="h-3.5 w-3.5" /> USB / Bluetooth reader
                </button>
              </div>

              {source === "reader" && (
                <HardwareScanner
                  disabled={!open || !canCheckIn}
                  scanning={busy || resolving || pending !== undefined}
                  onError={(message) => setError(message)}
                  onScan={(payload) => void resolveScan(payload)}
                />
              )}

              <Field label="Member search" id="member-search"
                hint={
                  source === "reader"
                    ? "Type the number here if the reader is not to hand — the camera below still reads a pass too."
                    : "Permanent number or name — e.g. CCOS-2026-0001"
                }
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="member-search"
                    value={query}
                    onChange={(change) => setQuery(change.target.value)}
                    placeholder="Search by member name or member number"
                    className="h-10 pl-9 text-sm"
                    disabled={!open}
                    autoComplete="off"
                  />
                </div>
              </Field>

              {suggestions.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-border">
                  <ul className="divide-y divide-border">
                    {suggestions.map((member) => (
                      <li key={member.memberNo}>
                        <button
                          type="button"
                          className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 hover:bg-accent active:scale-[0.99]"
                          onClick={() => openPending(member, "manual")}
                        >
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                            {member.firstName.charAt(0)}
                            {member.lastName.charAt(0)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium">
                              {[member.title, member.firstName, member.lastName].filter(Boolean).join(" ")}
                            </span>
                            <span className="block truncate text-[10px] text-muted-foreground">
                              {member.memberNo}
                              {member.ministry ? ` · ${member.ministry}` : ""}
                            </span>
                          </span>
                          <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                            {isPresent(member) ? "Present" : "Mark present"}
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

              {/* The camera is always here. A reader adds its own panel above
                  it, so a desk with no hardware scans exactly as before. */}
              <QrCamera
                disabled={!open || !canCheckIn}
                scanning={busy || resolving || pending !== undefined}
                onError={(message) => setError(message)}
                onScan={(payload) => void resolveScan(payload)}
              />
            </div>
          </Panel>
        </div>

        <Panel
          title="Event register"
          description={
          (board === "missing"
            ? `${missing.total} of the roll not yet here.`
            : `${checkins.length} checked in — newest first.`) +
          (rollScope?.shared ? ` The roll covers ${rollScope.churchNames.join(", ")}.` : "")
        }
          padded={false}
          actions={
            <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/30 p-1">
              <button
                type="button"
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors duration-150 ${
                  board === "present"
                    ? "bg-background text-foreground ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => setBoard("present")}
              >
                <UserCheck className="h-3.5 w-3.5" /> Present ({checkins.length})
              </button>
              <button
                type="button"
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors duration-150 ${
                  board === "missing"
                    ? "bg-background text-foreground ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => setBoard("missing")}
              >
                <UserX className="h-3.5 w-3.5" /> Missing ({missing.total})
              </button>
            </div>
          }
        >
          {board === "missing" ? (
            <MissingList missing={missing.missing} total={missing.total} onPick={openPending} />
          ) : checkins.length === 0 ? (
            <Empty
              icon={UserCheck}
              title="Nobody checked in yet"
              text="Scanned or searched members appear here the moment they are marked present."
            />
          ) : (
            <ul className="max-h-[28rem] divide-y divide-border overflow-y-auto">
              {checkins.map((entry, index) => (
                <li
                  key={entry.id}
                  className={`flex items-center gap-3 px-4 py-2.5 ${index === 0 ? "scan-landed" : ""}`}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700">
                    <Check className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{entry.memberName}</p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {entry.memberNo}
                      {entry.ministry ? ` · ${entry.ministry}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="tabular-nums text-[10px] text-muted-foreground">
                      {formatCheckinTime(entry.checkedInAt)}
                    </span>
                    {entry.attendanceStatus === "visitor" ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-medium text-amber-700 ring-1 ring-amber-200">
                        {attendanceStatusLabels.visitor}
                      </span>
                    ) : null}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[9px] font-medium ${
                        entry.method === "qr-scan"
                          ? "bg-sky-50 text-sky-700 ring-1 ring-sky-200"
                          : "bg-muted text-muted-foreground ring-1 ring-border"
                      }`}
                    >
                      {attendanceMethodLabels[entry.method]}
                    </span>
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

function MissingList({
  missing,
  total,
  onPick,
}: {
  missing: RosterEntry[];
  total: number;
  onPick: (memberNo: string, method: "qr-scan" | "manual") => void;
}) {
  if (total === 0) {
    return (
      <Empty
        icon={UserCheck}
        title="The whole roll is here"
        text="Every active member of this church has been marked present at this event."
      />
    );
  }
  return (
    <div>
      <ul className="max-h-[28rem] divide-y divide-border overflow-y-auto">
        {missing.map((person) => (
          <li key={person.memberNo} className="flex items-center gap-3 px-4 py-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-amber-50 text-amber-700">
              <UserX className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">{person.name}</p>
              <p className="truncate text-[10px] text-muted-foreground">
                {person.memberNo}
                {person.church ? ` · ${person.church}` : ""}
                {person.ministry ? ` · ${person.ministry}` : ""}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-[11px]"
              onClick={() => onPick(person.memberNo, "manual")}
            >
              <Check className="mr-1 h-3 w-3" /> Mark present
            </Button>
          </li>
        ))}
      </ul>
      {total > missing.length && (
        <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
          Showing {missing.length} of {total} — the rest are found with the search above.
        </p>
      )}
    </div>
  );
}

function MemberSummary({
  member,
  method,
  event,
  rollChurch,
}: {
  member: MemberRecord | string;
  method: "qr-scan" | "manual";
  event: EventRecord;
  /** The church whose roll the person was found on, when the register is shared. */
  rollChurch?: string | undefined;
}) {
  const isRecord = typeof member !== "string";
  const name = isRecord ? [member.title, member.firstName, member.lastName].filter(Boolean).join(" ") : member;
  const memberNo = isRecord ? member.memberNo : member;
  const initials = isRecord
    ? `${member.firstName.charAt(0)}${member.lastName.charAt(0)}`.toUpperCase()
    : memberNo.slice(-2).toUpperCase();
  // How active this person is, from the lookup that found them. A first-timer
  // reads differently from a regular, and the usher can tell at a glance.
  const history = isRecord && member.attendanceCount !== undefined ? member.attendanceCount : undefined;
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3 rounded-md border border-border bg-muted/30 p-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
          {initials}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold">{name}</p>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
            {memberNo}
            {isRecord && member.servingTitle ? ` • ${member.servingTitle}` : ""}
            {isRecord && member.ministry ? ` • ${member.ministry}` : ""}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Pill tone="blue">{attendanceMethodLabels[method]}</Pill>
            {rollChurch && <Pill tone="blue">On {rollChurch}&apos;s roll</Pill>}
            {history !== undefined && (
              <Pill tone={history === 0 ? "amber" : "green"}>
                {history === 0
                  ? "First service"
                  : `Present ${history} ${history === 1 ? "time" : "times"} before`}
              </Pill>
            )}
          </div>
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Mark this member as <span className="font-semibold text-foreground">present</span> for {event.title}?
      </p>
    </div>
  );
}

export { roleLabel, canMarkAttendance };

/** Compare names on letters alone, so titles, punctuation and spacing do not matter. */
function normaliseName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
