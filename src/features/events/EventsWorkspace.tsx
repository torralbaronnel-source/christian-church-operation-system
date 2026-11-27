import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  CalendarDays,
  ImagePlus,
  MapPin,
  Pencil,
  Plus,
  ScanLine,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { archiveNotice, actingRoles, canCreateEvent, capacityFill, checkinToggle, dateChip, eventCounts, eventFilterLabels, eventFilters, eventStatusOf, filterEvents, formatEventDate, formatTimeRange, localDateIso, roleLabel, scheduleDeniedMessage, type EventFilter, type EventRecord } from "./events-directory";
import { setCheckinOpenFn, createEventFn, loadEventsFn, updateEventFn, uploadEventCoverFn } from "./events.functions";
import type { SharedScope } from "@/features/organization/shared-scope";
import { useActiveChurch } from "@/lib/active-church";
import { useAuth } from "@/lib/auth-query";
import { Empty, Field, FormSection, Notice, Panel, Pill, SubmitButton, Modal } from "./events-ui";
import { Switch } from "@/components/ui/switch";
type Dialog =
  | { kind: "none" }
  | { kind: "create" }
  | { kind: "edit"; event: EventRecord };

const statusTone = { today: "green", upcoming: "blue", completed: "gray" } as const;
const statusLabel = { today: "Live today", upcoming: "Upcoming", completed: "Completed" } as const;

/**
 * One event as a poster: a wide photo with the date tab and status on it, the
 * title beneath, a thin fill meter when the church set a target, and one clear
 * primary action. Cards arrive with a short stagger so a board of them settles
 * in order rather than all at once.
 */
function EventCard({
  event,
  status,
  fill,
  index,
  canSchedule,
  busy,
  onEdit,
  onToggle,
}: {
  event: EventRecord;
  status: keyof typeof statusLabel;
  fill: ReturnType<typeof capacityFill>;
  index: number;
  canSchedule: boolean;
  busy: boolean;
  onEdit: () => void;
  onToggle: (open: boolean) => void;
}) {
  const chip = dateChip(event.eventDate);
  const gate = checkinToggle(event, localDateIso());
  const [loaded, setLoaded] = useState(false);

  return (
    <article
      className="evt-card group flex flex-col overflow-hidden rounded-xl border border-border bg-card"
      style={{ animationDelay: `${Math.min(index, 8) * 60}ms` }}
    >
      <div className="evt-cover relative aspect-[16/9] w-full overflow-hidden">
        {event.coverImageUrl ? (
          <img
            src={event.coverImageUrl}
            alt=""
            loading="lazy"
            onLoad={() => setLoaded(true)}
            className={`h-full w-full object-cover transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
          />
        ) : (
          <div className="grid h-full w-full place-items-center bg-gradient-to-br from-primary/12 via-muted to-muted/40">
            <CalendarDays className="h-8 w-8 text-primary/35" aria-hidden />
          </div>
        )}
        {/* A soft fade under the chrome, so the tab and pill stay readable on
         * whatever picture the church uploaded. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent" />
        <div className="absolute left-3 top-3 flex flex-col items-center rounded-lg bg-white/95 px-2 py-1.5 text-primary shadow-sm backdrop-blur">
          <span className="text-[9px] font-semibold leading-none tracking-[0.08em]">{chip.month}</span>
          <span className="text-lg font-bold leading-tight tabular-nums">{chip.day}</span>
          <span className="text-[9px] leading-none tracking-[0.06em] text-muted-foreground">{chip.weekday}</span>
        </div>
        <span className="absolute right-3 top-3">
          <Pill tone={statusTone[status]}>{statusLabel[status]}</Pill>
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-2 px-3.5 pb-3.5 pt-3">
        <h3 className="line-clamp-2 text-sm font-semibold leading-snug">{event.title}</h3>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground">
          <CalendarClock className="h-3 w-3 shrink-0" aria-hidden />
          <span>{formatEventDate(event.eventDate)}</span>
          <span className="opacity-50">·</span>
          <span>{formatTimeRange(event.startsAt, event.endsAt)}</span>
        </p>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5">
            <MapPin className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">{event.location}</span>
          </span>
          {event.ministry && (
            <span className="rounded-full border border-border bg-muted/50 px-1.5 py-0.5 text-[10px]">
              {event.ministry}
            </span>
          )}
        </div>

        {event.description && (
          <p className="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{event.description}</p>
        )}
        {!event.description && event.body && (
          <p className="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{event.body}</p>
        )}

        <div className="mt-auto space-y-1.5 pt-1">
          <p className="flex items-center justify-between gap-2 text-[11px]">
            <span className="flex items-center gap-1.5 font-medium">
              <Users className="h-3 w-3 text-muted-foreground" aria-hidden />
              <span className="tabular-nums">{event.checkinCount}</span>
              <span className="font-normal text-muted-foreground">
                {event.capacity ? `of ${event.capacity}` : "attended"}
              </span>
            </span>
            {fill && (
              <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                {fill.percent}%
              </span>
            )}
          </p>
          {/* The meter appears only when the church set a target: a bar with
           * no ceiling would claim more than was promised. */}
          {fill && (
            <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ease-out ${fill.full ? "bg-amber-500" : "bg-emerald-500"}`}
                style={{ width: `${fill.percent}%` }}
              />
            </div>
          )}
        </div>

        {/* The check-in switch is spelled out, not guessed at. The old icon-only
         * button was mistaken for closing the event itself, so the state is in
         * words and the switch says what throwing it does. */}
        {canSchedule && (
          <div className="rounded-lg border border-border bg-muted/30 px-2.5 py-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold leading-tight">
                  {gate.switchLabel}
                </p>
                <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                  {gate.hint}
                </p>
              </div>
              <Switch
                checked={gate.open}
                disabled={!gate.canToggle || busy}
                aria-label={gate.switchLabel}
                onCheckedChange={(next) => onToggle(next)}
                className="mt-0.5 shrink-0"
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 border-t border-border px-2.5 py-2">
        <Button
          asChild
          size="sm"
          className="evt-press h-8 flex-1 justify-center text-[11px]"
        >
          <Link to="/attendance" search={{ eventId: event.id }}>
            <ScanLine className="mr-1 h-3.5 w-3.5" /> Scan attendance
          </Link>
        </Button>
        {canSchedule && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="evt-press h-8 w-8 px-0 text-[11px]"
            aria-label={`Edit ${event.title}`}
            title="Edit"
            onClick={onEdit}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </article>
  );
}

export function EventsWorkspace({ role }: { role: string }) {
  const auth = useAuth();
  const canSchedule = auth.authenticated ? Boolean(auth.user.permissions["events"]?.["write"]) : canCreateEvent(role);
  const [events, setEvents] = useState<EventRecord[]>([]);
  // Which churches this schedule spans; one church unless its organization shares.
  const [sharedScope, setSharedScope] = useState<SharedScope | undefined>(undefined);
  const { churchId } = useActiveChurch();
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<EventFilter>("all");
  const [dialog, setDialog] = useState<Dialog>({ kind: "none" });
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [denied, setDenied] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const today = localDateIso();

  useEffect(() => {
    if (!churchId) return;
    let alive = true;
    setLoading(true);
    loadEventsFn({ data: { churchId } })
      .then((snapshot) => {
        if (!alive) return;
        setEvents(snapshot.events);
        setSharedScope(snapshot.scope);
      })
      .catch(() => alive && setNotice("Could not load events. Reload the page to try again."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [churchId]);

  const counts = eventCounts(events, today);
  const visible = useMemo(() => filterEvents(events, query, filter, today), [events, query, filter, today]);

  async function refresh() {
    const snapshot = await loadEventsFn({ data: { churchId } });
    setEvents(snapshot.events);
    setSharedScope(snapshot.scope);
  }

  function openCreate() {
    if (!canSchedule) {
      setDenied(scheduleDeniedMessage);
      return;
    }
    setDenied(undefined);
    setDialog({ kind: "create" });
  }

  async function toggleCheckin(event: EventRecord, open: boolean) {
    setBusy(true);
    const result = await setCheckinOpenFn({ data: { id: event.id, open, actorRole: role, churchId } });
    setBusy(false);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setNotice(
      result.warning ??
        (open
          ? `Check-in is open again for ${result.data.title}.`
          : `Check-in is closed for ${result.data.title}. Nobody can be checked in until you switch it back on.`),
    );
    await refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search events by title, location or ministry"
            className="h-8 pl-8 text-xs"
            aria-label="Search events"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {eventFilters.map((option) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={filter === option ? "default" : "outline"}
              className="h-7 text-[11px]"
              onClick={() => setFilter(option)}
            >
              {eventFilterLabels[option]}
              <span className="ml-1 tabular-nums opacity-70">{counts[option]}</span>
            </Button>
          ))}
        </div>
        <Button type="button" size="sm" className="h-8 text-xs" onClick={openCreate}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Schedule event
        </Button>
      </div>

      {denied && <Notice onDismiss={() => setDenied(undefined)}>{denied}</Notice>}
      {notice && (
        <Notice tone="blue" onDismiss={() => setNotice(undefined)}>
          {notice}
        </Notice>
      )}
      <p className="text-[10px] text-muted-foreground">{archiveNotice}</p>
      {sharedScope?.shared && (
        <Notice tone="blue">
          <strong>{sharedScope.label}.</strong> This schedule shows the events of{" "}
          {sharedScope.churchNames.join(", ")} together, because their organization shares its
          calendar. A new event is still filed in this church’s own record.
        </Notice>
      )}

      {loading ? (
        <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-xs text-muted-foreground">
          Loading events…
        </p>
      ) : visible.length === 0 ? (
        <Panel title="Events" padded={false}>
          <Empty
            icon={CalendarDays}
            title={events.length ? "No events match this search" : "No events scheduled yet"}
            text={
              events.length
                ? "Clear the search or pick another filter."
                : "A Church Admin can schedule the first service or gathering from here."
            }
            action={
              canSchedule ? (
                <Button type="button" size="sm" className="text-xs" onClick={openCreate}>
                  <Plus className="mr-1 h-3.5 w-3.5" /> Schedule event
                </Button>
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((event, index) => {
            const status = eventStatusOf(event, today);
            const fill = capacityFill(event.checkinCount, event.capacity);
            return (
              <EventCard
                key={event.id}
                event={event}
                status={status}
                fill={fill}
                index={index}
                canSchedule={canSchedule}
                busy={busy}
                onEdit={() => setDialog({ kind: "edit", event })}
                onToggle={(open) => void toggleCheckin(event, open)}
              />
            );
          })}
        </div>
      )}

      {dialog.kind !== "none" && (
        <EventDialog
          mode={dialog.kind}
          role={role}
          churchId={churchId}
          event={dialog.kind === "edit" ? dialog.event : undefined}
          onClose={() => setDialog({ kind: "none" })}
          onSaved={async (message) => {
            setDialog({ kind: "none" });
            setNotice(message);
            await refresh();
          }}
        />
      )}
    </div>
  );
}

/** Read a picked file as base64, which is what the upload call carries. */
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file. Try another image."));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

function EventDialog({
  mode,
  role,
  churchId,
  event,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit";
  role: string;
  churchId?: string | undefined;
  event?: EventRecord | undefined;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}) {
  const [title, setTitle] = useState(event?.title ?? "");
  const [location, setLocation] = useState(event?.location ?? "");
  const [eventDate, setEventDate] = useState(event?.eventDate ?? localDateIso());
  const [startsAt, setStartsAt] = useState(event?.startsAt ?? "09:00");
  const [endsAt, setEndsAt] = useState(event?.endsAt ?? "11:00");
  const [ministry, setMinistry] = useState(event?.ministry ?? "");
  const [capacity, setCapacity] = useState(event?.capacity ? String(event.capacity) : "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [body, setBody] = useState(event?.body ?? "");
  const [coverImageUrl, setCoverImageUrl] = useState(event?.coverImageUrl ?? "");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  /** Put the chosen picture in the church's storage and keep its address. */
  async function chooseCover(file: File) {
    setUploading(true);
    setError(undefined);
    try {
      const dataBase64 = await readAsBase64(file);
      const result = await uploadEventCoverFn({
        data: {
          churchId,
          fileName: file.name,
          contentType: file.type || "image/jpeg",
          dataBase64,
        },
      });
      setCoverImageUrl(result.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That picture could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  async function save(close: () => void) {
    setBusy(true);
    setError(undefined);
    const capacityValue = capacity.trim() ? Number(capacity) : null;
    const result =
      mode === "create"
        ? await createEventFn({
            data: {
              churchId,
              title,
              description,
              body,
              coverImageUrl,
              location,
              eventDate,
              startsAt,
              endsAt,
              ministry,
              capacity: capacityValue,
              createdByRole: role,
            },
          })
        : await updateEventFn({
            data: {
              id: event!.id,
              actorRole: role,
              churchId,
              changes: {
                title,
                description,
                body,
                coverImageUrl,
                location,
                eventDate,
                startsAt,
                endsAt,
                ministry,
                capacity: capacityValue,
              },
            },
          });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await onSaved(
      result.warning ??
        (mode === "create" ? `Scheduled ${result.data.title}.` : `Updated ${result.data.title}.`),
    );
    close();
  }

  const formId = "event-form";

  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      title={mode === "create" ? "Schedule event" : "Edit event"}
      description={`Only ${roleLabel("church-admin")} or ${roleLabel("senior-pastor")} can create and edit events.`}
      footer={
        <>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose} className="text-xs">
            Cancel
          </Button>
          <SubmitButton busy={busy} form={formId} label={mode === "create" ? "Schedule event" : "Save event"} />
        </>
      }
    >
      {error && <Notice>{error}</Notice>}
      <form
        id={formId}
        className="space-y-5"
        onSubmit={(submitEvent) => {
          submitEvent.preventDefault();
          void save(onClose);
        }}
      >
        <Field label="Event title" id="event-title">
          <Input
            id="event-title"
            value={title}
            onChange={(change) => setTitle(change.target.value)}
            placeholder="Sunday Worship Celebration — 1st Service"
            className="evt-input"
            required
          />
        </Field>

        <FormSection>When and where</FormSection>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Event date" id="event-date">
            <Input
              id="event-date"
              type="date"
              value={eventDate}
              onChange={(change) => setEventDate(change.target.value)}
              className="evt-input"
              required
            />
          </Field>
          <Field label="Location / venue" id="event-location">
            <Input
              id="event-location"
              value={location}
              onChange={(change) => setLocation(change.target.value)}
              placeholder="Main Sanctuary"
              className="evt-input"
              required
            />
          </Field>
          <Field label="Start time" id="event-start">
            <Input
              id="event-start"
              type="time"
              value={startsAt}
              onChange={(change) => setStartsAt(change.target.value)}
              className="evt-input"
            />
          </Field>
          <Field label="End time" id="event-end">
            <Input
              id="event-end"
              type="time"
              value={endsAt}
              onChange={(change) => setEndsAt(change.target.value)}
              className="evt-input"
            />
          </Field>
        </div>

        <FormSection>Details</FormSection>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ministry / department" id="event-ministry" optional>
            <Input
              id="event-ministry"
              value={ministry}
              onChange={(change) => setMinistry(change.target.value)}
              placeholder="Worship Team"
              className="evt-input"
            />
          </Field>
          <Field
            label="Target capacity"
            id="event-capacity"
            optional
            hint="Leave blank for no limit."
          >
            <Input
              id="event-capacity"
              type="number"
              min={0}
              value={capacity}
              onChange={(change) => setCapacity(change.target.value)}
              placeholder="e.g. 120"
              className="evt-input"
            />
          </Field>
        </div>

        <FormSection>Cover photo</FormSection>
        <Field label="Photo" id="event-cover" optional hint="PNG, JPEG or WebP, up to 2 MB. A wide landscape shot fills the card best.">
          <div className="space-y-2">
            {coverImageUrl ? (
              <div className="group relative overflow-hidden rounded-xl border border-border">
                <img src={coverImageUrl} alt="Event cover" className="aspect-[16/9] w-full object-cover" />
                <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition-all duration-150 group-hover:bg-black/35 group-hover:opacity-100">
                  <span className="text-[11px] font-medium text-white">
                    {uploading ? "Uploading…" : "Use Replace or Remove below"}
                  </span>
                </div>
              </div>
            ) : (
              <label
                htmlFor="event-cover-file"
                className="evt-press flex aspect-[16/9] w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-muted/20 text-center hover:border-primary/40 hover:bg-muted/40"
              >
                <span className="grid h-9 w-9 place-items-center rounded-full border border-border bg-background text-muted-foreground">
                  <ImagePlus className="h-4 w-4" aria-hidden />
                </span>
                <span className="text-xs font-semibold">
                  {uploading ? "Uploading…" : "Choose a photo"}
                </span>
                <span className="max-w-[16rem] text-[10px] leading-relaxed text-muted-foreground">
                  A wide shot makes the best poster. You can replace it any time.
                </span>
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="evt-press h-8 text-[11px]"
                disabled={uploading}
                onClick={() => document.getElementById("event-cover-file")?.click()}
              >
                <ImagePlus className="mr-1 h-3.5 w-3.5" />
                {coverImageUrl ? "Replace photo" : "Upload photo"}
              </Button>
              {coverImageUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="evt-press h-8 text-[11px]"
                  onClick={() => setCoverImageUrl("")}
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
                </Button>
              )}
            </div>
            <input
              id="event-cover-file"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(change) => {
                const file = change.target.files?.[0];
                if (file) void chooseCover(file);
              }}
            />
          </div>
        </Field>

        <FormSection>What people will read</FormSection>
        <Field label="Short line" id="event-description" optional hint="One sentence on the card. Keep it under about 90 characters.">
          <Textarea
            id="event-description"
            value={description}
            onChange={(change) => setDescription(change.target.value)}
            rows={2}
            maxLength={160}
            className="evt-textarea"
            placeholder="An evening of worship, testimonies and prayer for the whole family."
          />
        </Field>
        <Field
          label="Story"
          id="event-body"
          optional
          hint="The longer write-up for the landing page. Blank lines start a new paragraph."
        >
          <Textarea
            id="event-body"
            value={body}
            onChange={(change) => setBody(change.target.value)}
            rows={8}
            maxLength={4000}
            className="evt-textarea"
            placeholder="Tell people what to expect: the theme, the speaker, who it is for, what to bring."
          />
        </Field>
      </form>
    </Modal>
  );
}

