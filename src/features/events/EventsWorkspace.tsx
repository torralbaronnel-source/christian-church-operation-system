import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  CalendarDays,
  CheckCircle2,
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
import { archiveNotice, actingRoles, canCreateEvent, eventCounts, eventFilterLabels, eventFilters, eventStatusOf, filterEvents, formatEventDate, formatTimeRange, localDateIso, roleLabel, scheduleDeniedMessage, type EventFilter, type EventRecord } from "./events-directory";
import { completeEventFn, createEventFn, loadEventsFn, updateEventFn, uploadEventCoverFn } from "./events.functions";
import { useActiveChurch } from "@/lib/active-church";
import { useAuth } from "@/lib/auth-query";
import { Empty, Field, Notice, Panel, Pill, SubmitButton, Modal } from "./events-ui";
type Dialog =
  | { kind: "none" }
  | { kind: "create" }
  | { kind: "edit"; event: EventRecord };

const statusTone = { today: "green", upcoming: "blue", completed: "gray" } as const;
const statusLabel = { today: "Live today", upcoming: "Upcoming", completed: "Completed" } as const;

export function EventsWorkspace({ role }: { role: string }) {
  const auth = useAuth();
  const canSchedule = auth.authenticated ? Boolean(auth.user.permissions["events"]?.["write"]) : canCreateEvent(role);
  const [events, setEvents] = useState<EventRecord[]>([]);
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
  }

  function openCreate() {
    if (!canSchedule) {
      setDenied(scheduleDeniedMessage);
      return;
    }
    setDenied(undefined);
    setDialog({ kind: "create" });
  }

  async function complete(event: EventRecord) {
    setBusy(true);
    const result = await completeEventFn({ data: { id: event.id, actorRole: role, churchId } });
    setBusy(false);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setNotice(result.warning ?? `Closed ${result.data.title}. Check-in is now locked.`);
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
          {visible.map((event) => {
            const status = eventStatusOf(event, today);
            return (
              <article key={event.id} className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
                {event.coverImageUrl && (
                  <img
                    src={event.coverImageUrl}
                    alt=""
                    className="aspect-[16/9] w-full object-cover"
                  />
                )}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-3 py-2.5">
                  <div className="min-w-0">
                    <h3 className="truncate text-xs font-semibold">{event.title}</h3>
                    <p className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                      <CalendarClock className="h-3 w-3 shrink-0" />
                      {formatEventDate(event.eventDate)} • {formatTimeRange(event.startsAt, event.endsAt)}
                    </p>
                  </div>
                  <Pill tone={statusTone[status]}>{statusLabel[status]}</Pill>
                </div>
                <div className="flex-1 space-y-2 px-3 py-2.5">
                  <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                    <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
                    <span className="min-w-0">{event.location}</span>
                  </p>
                  {event.description && <p className="line-clamp-2 text-[11px] text-muted-foreground">{event.description}</p>}
                  {event.body && <p className="line-clamp-3 text-[11px] text-muted-foreground">{event.body}</p>}
                  {event.ministry && <p className="text-[10px] text-muted-foreground">{event.ministry}</p>}
                  <p className="flex items-center gap-1.5 text-[11px] font-medium">
                    <Users className="h-3 w-3 text-muted-foreground" />
                    <span className="tabular-nums">{event.checkinCount}</span>
                    <span className="font-normal text-muted-foreground">attended</span>
                    {event.capacity ? (
                      <span className="font-normal text-muted-foreground">of {event.capacity}</span>
                    ) : null}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-3 py-2">
                  <Button asChild size="sm" variant="outline" className="h-7 text-[11px]">
                    <Link to="/attendance" search={{ eventId: event.id }}>
                      <ScanLine className="mr-1 h-3 w-3" /> Scan attendance
                    </Link>
                  </Button>
                  <Button asChild size="sm" variant="ghost" className="h-7 text-[11px]">
                    <Link to="/attendance" search={{ eventId: event.id }}>
                      View attendees
                    </Link>
                  </Button>
                  {canSchedule && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 text-[11px]"
                        onClick={() => setDialog({ kind: "edit", event })}
                      >
                        <Pencil className="mr-1 h-3 w-3" /> Edit
                      </Button>
                      {status !== "completed" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-[11px]"
                          disabled={busy}
                          onClick={() => void complete(event)}
                        >
                          <CheckCircle2 className="mr-1 h-3 w-3" /> Close
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </article>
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
        className="space-y-3"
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
            className="h-8 text-xs"
            required
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Event date" id="event-date">
            <Input
              id="event-date"
              type="date"
              value={eventDate}
              onChange={(change) => setEventDate(change.target.value)}
              className="h-8 text-xs"
              required
            />
          </Field>
          <Field label="Location / venue" id="event-location">
            <Input
              id="event-location"
              value={location}
              onChange={(change) => setLocation(change.target.value)}
              placeholder="Main Sanctuary"
              className="h-8 text-xs"
              required
            />
          </Field>
          <Field label="Start time" id="event-start">
            <Input
              id="event-start"
              type="time"
              value={startsAt}
              onChange={(change) => setStartsAt(change.target.value)}
              className="h-8 text-xs"
            />
          </Field>
          <Field label="End time" id="event-end">
            <Input
              id="event-end"
              type="time"
              value={endsAt}
              onChange={(change) => setEndsAt(change.target.value)}
              className="h-8 text-xs"
            />
          </Field>
          <Field label="Ministry / department (optional)" id="event-ministry">
            <Input
              id="event-ministry"
              value={ministry}
              onChange={(change) => setMinistry(change.target.value)}
              placeholder="Worship Team"
              className="h-8 text-xs"
            />
          </Field>
          <Field label="Target capacity (optional)" id="event-capacity" hint="Leave blank for no limit.">
            <Input
              id="event-capacity"
              type="number"
              min={0}
              value={capacity}
              onChange={(change) => setCapacity(change.target.value)}
              className="h-8 text-xs"
            />
          </Field>
        </div>
        <Field label="Cover photo (optional)" id="event-cover">
          <div className="space-y-2">
            {coverImageUrl ? (
              <div className="relative overflow-hidden rounded-lg border border-border">
                <img
                  src={coverImageUrl}
                  alt="Event cover"
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
            ) : (
              <label
                htmlFor="event-cover"
                className="flex aspect-[16/9] w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-muted/30 text-center transition-colors hover:border-primary/40 hover:bg-muted/50"
              >
                <ImagePlus className="h-5 w-5 text-muted-foreground" aria-hidden />
                <span className="text-xs font-medium">
                  {uploading ? "Uploading…" : "Choose a photo"}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  PNG, JPEG or WebP, up to 2 MB. A wide landscape shot fills the card best.
                </span>
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-[11px]"
                disabled={uploading}
                onClick={() => document.getElementById("event-cover-file")?.click()}
              >
                <ImagePlus className="mr-1 h-3 w-3" />
                {coverImageUrl ? "Replace photo" : "Upload photo"}
              </Button>
              {coverImageUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-[11px]"
                  onClick={() => setCoverImageUrl("")}
                >
                  <Trash2 className="mr-1 h-3 w-3" /> Remove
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
        <Field label="Description (optional)" id="event-description">
          <Textarea
            id="event-description"
            value={description}
            onChange={(change) => setDescription(change.target.value)}
            rows={2}
            className="text-xs"
            placeholder="The one line that shows on the card."
          />
        </Field>
        <Field
          label="Story (optional)"
          id="event-body"
          hint="The longer write-up for the landing page. Blank lines start a new paragraph."
        >
          <Textarea
            id="event-body"
            value={body}
            onChange={(change) => setBody(change.target.value)}
            rows={6}
            maxLength={4000}
            className="text-xs"
            placeholder="Tell people what to expect: the theme, the speaker, who it is for, what to bring."
          />
        </Field>
      </form>
    </Modal>
  );
}

