import { useState } from "react";
import {
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AccessWorkspace } from "@/features/permissions/AccessWorkspace";
import { EmptyState, MetaPill, PageHeader, Panel, RowAction, Stat } from "@/components/dev/dev-ui";
import type { ChurchRecord } from "@/lib/church-directory";
import type { DevSearch } from "@/lib/dev-search";
import {
  filterPeople,
  peopleCounts,
  peopleRoles,
  roleLabel,
  type PersonChange,
  type PersonFilter,
  type PersonInput,
  type PersonRecord,
  type RoleFilter,
} from "./people-directory";

/** What every write reports back to the desk. */
export type PeopleActionResult = { ok: boolean; error?: string };

// The `/dev` People Desk: dense list, filters in the URL, detail on the right.
// All database work happens through the callbacks the route passes in.

export function PeopleDesk({
  people,
  churches,
  search,
  onSearch,
  onCreate,
  onUpdate,
  onDelete,
  readOnly = false,
  canDelete = true,
}: {
  people: PersonRecord[];
  churches: ChurchRecord[];
  search: DevSearch;
  onSearch: (patch: Partial<DevSearch>) => void;
  onCreate: (input: PersonInput) => Promise<PeopleActionResult>;
  onUpdate: (id: string, changes: PersonChange) => Promise<PeopleActionResult>;
  onDelete: (id: string) => Promise<PeopleActionResult>;
  readOnly?: boolean;
  canDelete?: boolean;
}) {
  const [editing, setEditing] = useState<PersonRecord | null>(null);
  const [creating, setCreating] = useState(false);

  const visible = filterPeople(
    people,
    search.q,
    search.pplStatus,
    search.pplRole as RoleFilter,
    search.pplChurch,
  );
  const counts = peopleCounts(people);
  const selected = people.find((person) => person.id === search.person) ?? null;
  const churchName = (churchId: string) =>
    churches.find((church) => church.id === churchId)?.name ?? churchId;

  return (
    <div className="space-y-5">
      <PageHeader
        title="People Desk"
        description="Admins, pastors, staff and volunteers across every church. Credentials stay in WorkOS — this list holds roles and status only."
        actions={
          <Button size="sm" className="h-8 text-[11px]" onClick={() => setCreating(true)} disabled={readOnly}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Add person
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="People" value={counts.all} icon={UsersRound} hint="Across all churches" />
        <Stat label="Active" value={counts.active} icon={UserRound} hint="Can sign in" />
        <Stat label="Invited" value={counts.invited} icon={UserRound} hint="Waiting to accept" />
        <Stat label="Suspended" value={counts.suspended} icon={UserRound} hint="Access paused" />
      </div>

      <Panel
        title="People"
        description={`${visible.length} of ${people.length} shown`}
        padded={false}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search.q}
                onChange={(event) => onSearch({ q: event.target.value })}
                placeholder="Search name, email, ID…"
                aria-label="Search people"
                className="h-8 w-48 pl-7 text-xs"
              />
            </div>
            <select
              value={search.pplRole}
              onChange={(event) => onSearch({ pplRole: event.target.value })}
              aria-label="Filter by role"
              className="h-8 rounded-md border border-border bg-background px-2 text-[11px]"
            >
              <option value="all">All roles</option>
              {peopleRoles.map((role) => (
                <option key={role.slug} value={role.slug}>
                  {role.label}
                </option>
              ))}
            </select>
            <select
              value={search.pplChurch}
              onChange={(event) => onSearch({ pplChurch: event.target.value })}
              aria-label="Filter by church"
              className="h-8 max-w-40 rounded-md border border-border bg-background px-2 text-[11px]"
            >
              <option value="">All churches</option>
              {churches.map((church) => (
                <option key={church.id} value={church.id}>
                  {church.name}
                </option>
              ))}
            </select>
          </div>
        }
      >
        <div className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2">
          {(["all", "active", "invited", "suspended"] as PersonFilter[]).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => onSearch({ pplStatus: status })}
              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize transition-colors ${
                search.pplStatus === status
                  ? "border-foreground/20 bg-foreground text-background"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {status} · {counts[status]}
            </button>
          ))}
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={UsersRound}
            title={people.length === 0 ? "No people yet" : "Nothing matches those filters"}
            text={
              people.length === 0
                ? "Add the first person — a church admin, a pastor or a staff member."
                : "Clear the search or pick another role or church."
            }
            action={
              people.length === 0 ? (
                <Button size="sm" className="h-8 text-[11px]" onClick={() => setCreating(true)} disabled={readOnly}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Add person
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="phone-cards w-full text-left text-[11px]">
              <thead className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Person</th>
                  <th className="px-4 py-2 font-medium">Role</th>
                  <th className="px-4 py-2 font-medium">Church</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((person) => (
                  <tr
                    key={person.id}
                    className={`border-b border-border/60 last:border-0 hover:bg-muted/40 ${
                      selected?.id === person.id ? "bg-muted/60" : ""
                    }`}
                  >
                    <td data-lead className="px-4 py-2">
                      <button
                        type="button"
                        onClick={() => onSearch({ person: person.id })}
                        className="text-left"
                      >
                        <span className="block font-medium">{person.fullName}</span>
                        <span className="block text-[10px] text-muted-foreground">
                          {person.email} · <span className="font-mono">{person.id}</span>
                        </span>
                      </button>
                    </td>
                    <td data-label="Role" className="px-4 py-2 text-muted-foreground">{roleLabel(person.roleSlug)}</td>
                    <td data-label="Church" className="px-4 py-2 text-muted-foreground">{churchName(person.churchId)}</td>
                    <td data-label="Status" className="px-4 py-2">
                      <PersonStatusPill status={person.status} />
                    </td>
                    <td data-label="Actions" className="px-4 py-2">
                      <div className="flex items-center justify-end gap-1">
                        <RowAction disabled={readOnly} onClick={() => setEditing(person)}>
                          <Pencil className="mr-1 h-3 w-3" />
                          Edit
                        </RowAction>
                        <RowAction disabled={!canDelete} onClick={() => void onDelete(person.id)}>
                          <Trash2 className="mr-1 h-3 w-3" />
                          Delete
                        </RowAction>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {selected && (
        <Panel
          title={selected.fullName}
          description={`${roleLabel(selected.roleSlug)} · ${churchName(selected.churchId)}`}
          actions={
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-[10px]"
                disabled={readOnly}
                onClick={() => setEditing(selected)}
              >
                <Pencil className="mr-1 h-3 w-3" />
                Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-1.5 text-[10px]"
                onClick={() => onSearch({ person: "" })}
                aria-label="Close detail"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          }
        >
          <dl className="grid gap-3 sm:grid-cols-2">
            <Detail label="Person ID" value={selected.id} mono />
            <Detail label="Email" value={selected.email} />
            <Detail label="Title" value={selected.title ?? "—"} />
            <Detail label="Role" value={roleLabel(selected.roleSlug)} />
            <Detail label="Status" value={selected.status} />
            <Detail label="Phone" value={selected.phone ?? "—"} />
            <Detail label="WorkOS user" value={selected.workosUserId ?? "Not linked yet"} mono />
            <Detail label="Notes" value={selected.notes ?? "—"} />
          </dl>
          <div className="mt-4 border-t pt-4"><fieldset disabled={readOnly}><AccessWorkspace key={selected.id} churchId={selected.churchId} personId={selected.id} /></fieldset></div>
        </Panel>
      )}

      {(creating || editing) && (
        <PersonDialog
          churches={churches}
          person={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSubmit={async (values) => {
            const result = editing
              ? await onUpdate(editing.id, values as PersonChange)
              : await onCreate(values as PersonInput);
            if (result.ok) {
              setCreating(false);
              setEditing(null);
            }
            return result;
          }}
        />
      )}
    </div>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 truncate text-[11px] ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

export function PersonStatusPill({ status }: { status: string }) {
  const tone =
    status === "active"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : status === "invited"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : "border-rose-200 bg-rose-50 text-rose-700";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${tone}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {status}
    </span>
  );
}

/** Add / edit form. The church can only be chosen when creating a person. */
function PersonDialog({
  churches,
  person,
  onClose,
  onSubmit,
}: {
  churches: ChurchRecord[];
  person: PersonRecord | null;
  onClose: () => void;
  onSubmit: (values: PersonInput | PersonChange) => Promise<PeopleActionResult>;
}) {
  const [churchId, setChurchId] = useState(person?.churchId ?? churches[0]?.id ?? "");
  const [fullName, setFullName] = useState(person?.fullName ?? "");
  const [email, setEmail] = useState(person?.email ?? "");
  const [title, setTitle] = useState(person?.title ?? "");
  const [roleSlug, setRoleSlug] = useState(person?.roleSlug ?? "church-admin");
  const [status, setStatus] = useState(person?.status ?? "active");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [notes, setNotes] = useState(person?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const values: PersonChange = {
      fullName,
      email,
      title,
      roleSlug,
      status,
      phone,
      notes,
    };
    const result = await onSubmit(
      person ? values : ({ ...values, churchId } as PersonInput),
    );
    if (!result.ok) setError(result.error ?? "Could not save the person.");
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/25 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={submit}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-xl border border-border bg-card p-5 sm:rounded-lg"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">{person ? "Edit person" : "Add person"}</h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {person
                ? "Changing these fields is logged in the audit trail."
                : "No password here — WorkOS sends the invitation email."}
            </p>
          </div>
          <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="mt-4 space-y-3">
          {!person && (
            <label className="block">
              <span className="text-[11px] font-medium">Church</span>
              <select
                value={churchId}
                onChange={(event) => setChurchId(event.target.value)}
                className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
              >
                {churches.map((church) => (
                  <option key={church.id} value={church.id}>
                    {church.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block">
            <span className="text-[11px] font-medium">Full name</span>
            <Input
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              className="mt-1 h-8 text-xs"
              required
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-medium">Email</span>
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 h-8 text-xs"
              required
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[11px] font-medium">Title</span>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Senior Pastor"
                className="mt-1 h-8 text-xs"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium">Phone</span>
              <Input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className="mt-1 h-8 text-xs"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium">Role</span>
              <select
                value={roleSlug}
                onChange={(event) => setRoleSlug(event.target.value)}
                className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
              >
                {peopleRoles.map((role) => (
                  <option key={role.slug} value={role.slug}>
                    {role.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] font-medium">Status</span>
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as PersonRecord["status"])}
                className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs capitalize"
              >
                <option value="active">active</option>
                <option value="invited">invited</option>
                <option value="suspended">suspended</option>
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-[11px] font-medium">Notes</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={2}
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
            />
          </label>
        </div>

        {error && (
          <p className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] text-rose-700">
            {error}
          </p>
        )}

        <div className="mt-4 flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" className="h-8 text-[11px]" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" className="h-8 text-[11px]" disabled={busy || !fullName || !email}>
            {busy ? "Saving…" : person ? "Save changes" : "Add person"}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function PersonMetaPill({ children }: { children: React.ReactNode }) {
  return <MetaPill>{children}</MetaPill>;
}
