import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, KeyRound, MoreHorizontal, Plus, RotateCcw, ShieldCheck, Save, Trash2, UserRound, UsersRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccessSkeleton } from "@/components/portal-skeletons";
import { useLoadingGate } from "@/lib/use-loading-gate";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { accessQuery, accessRequest } from "@/lib/access-query";
import { ProvisionMemberDialog } from "@/features/access-provisioning/ProvisionMemberDialog";
import {
  accessKey,
  accessSummary,
  createResourceSchema,
  groupResourcesByModule,
  matrixColumns,
  permissionActionGroups,
  permissionActionHints,
  permissionActions,
  permissionActionLabels,
  permissionMatrixHelp,
  resourceGroupLabel,
  resourceOptions,
  resolveAccess,
  roleCoverage,
  roleIsOwnedBy,
  liveAssignments,
  mergedRoleGrants,
  roleNamesLabel,
  type AccessPerson,
  type AccessResource,
  type AccessRole,
  type AccessWorkspace as Workspace,
  type Grant,
  type ModuleHead,
  type Override,
  type PermissionAction,
} from "./permissions-directory";

import { ResetPasswordDialog } from "@/features/access-provisioning/ResetPasswordDialog";
import {
  PortalAccessDialog,
  type PortalAccessAction,
} from "@/features/access-provisioning/PortalAccessDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * How a portal status reads to a treasurer, and its tone.
 *
 * `suspended` is the row the sign-in gate actually refuses, so it says
 * "Disabled" rather than showing a database word. Same emerald/amber pairs the
 * login repair screen already uses, so the portal speaks one colour language.
 */
function portalStatusLabel(status: string): string {
  const key = status.trim().toLowerCase();
  if (key === "active") return "Active";
  if (key === "suspended" || key === "inactive") return "Disabled";
  if (key === "invited") return "Invited";
  return status;
}

function portalStatusTone(status: string): string {
  const key = status.trim().toLowerCase();
  if (key === "active") return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (key === "suspended" || key === "inactive")
    return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-border bg-muted/50 text-muted-foreground";
}

/** The shared matrix: same columns, same order, same help on both screens. */
function PermissionMatrix({
  resources,
  grants,
  onToggle,
  cols,
}: {
  resources: AccessResource[];
  grants: Grant[];
  onToggle: (resource: string, action: PermissionAction, checked: boolean) => void;
  cols: string;
}) {
  return (
    <table className="w-full text-xs">
      <thead>
        {/* A band of column groups first, so twelve capabilities read as three
         * families of powers instead of one long wall of abbreviations. */}
        <tr className="text-[9px] uppercase tracking-wider text-muted-foreground/70">
          <th className="py-1 text-left font-medium" />
          {permissionActionGroups.map((group) => (
            <th
              key={group.id}
              colSpan={group.actions.length}
              title={group.hint}
              className="border-l border-border px-1 py-1 text-center font-medium"
            >
              {group.label}
            </th>
          ))}
        </tr>
        <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
          <th className="py-1 text-left font-medium">Module / permission</th>
          {matrixColumns.map((action) => (
            <th
              key={action}
              className="border-l px-1 py-1 text-left font-medium"
              title={permissionActionHints[action]}
            >
              {permissionActionLabels[action]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {resources.map((resource) => (
          <tr key={resource.id} className="border-b last:border-0">
            <td className={`${cols} py-2.5 pr-2`}>{resource.name}</td>
            {matrixColumns.map((action) => (
              <td key={action} className="border-l px-1 py-2 text-center align-middle">
                <Checkbox
                  aria-label={`${resource.name} ${action}`}
                  aria-describedby={`hint-${resource.id}-${action}`}
                  checked={grants.some(
                    (grant) =>
                      accessKey(grant.resource, grant.action) === accessKey(resource.id, action),
                  )}
                  onCheckedChange={(checked) => onToggle(resource.id, action, Boolean(checked))}
                />
                <span id={`hint-${resource.id}-${action}`} className="sr-only">
                  {permissionActionHints[action]}
                </span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One plain line under both matrices; per-action help sits on each column header. */
function MatrixHelp() {
  return <p className="text-[11px] text-muted-foreground">{permissionMatrixHelp}</p>;
}

function EditorHeader({ title, description }: { title: string; description: string }) {
  return (
    <DialogHeader className="border-b px-4 py-4 pr-12 text-left">
      <DialogTitle className="text-base">{title}</DialogTitle>
      <DialogDescription id="access-description" className="text-xs">
        {description}
      </DialogDescription>
    </DialogHeader>
  );
}

/** Lets an admin who may change permissions invent their own granular action. */
function CustomPermissionButton({
  churchId,
  onCreated,
}: {
  churchId: string;
  onCreated: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true);
          setError("");
        }}
      >
        <Plus className="h-4 w-4" />
        New permission
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader className="text-left">
            <DialogTitle className="text-base">Create a granular permission</DialogTitle>
            <DialogDescription className="text-xs">
              A named action for your own church workflow, like “Weekly offering slip sign-off”. It
              appears in both matrices and starts with no grants.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              setError("");
              try {
                const parsed = createResourceSchema.safeParse({ name });
                if (!parsed.success)
                  throw new Error(parsed.error.issues[0]?.message ?? "Invalid name");
                await accessRequest(`${churchId}/access/resources`, {
                  method: "POST",
                  body: JSON.stringify({ name }),
                });
                await onCreated();
                setName("");
                setOpen(false);
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not create the permission");
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="block space-y-1 text-xs">
              Permission name
              <Input
                aria-label="Permission name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Weekly offering slip sign-off"
                required
                minLength={2}
                maxLength={60}
              />
            </label>
            <p role={error ? "alert" : undefined} className="text-xs text-destructive">
              {error}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy || name.trim().length < 2}>
                <Save className="h-4 w-4" />
                {busy ? "Creating…" : "Create permission"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SaveFooter({
  busy,
  error,
  disabled,
}: {
  busy: boolean;
  error: string;
  disabled: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-t bg-muted/30 px-4 py-3">
      <p role={error ? "alert" : undefined} className="text-xs text-destructive">
        {error}
      </p>
      <Button type="submit" size="sm" disabled={busy || disabled}>
        <Save className="h-4 w-4" />
        {busy ? "Saving…" : "Save access"}
      </Button>
    </div>
  );
}

function RoleEditor({
  role,
  churchId,
  resources,
  onRefresh,
  onSave,
}: {
  role: AccessRole | null;
  churchId: string;
  resources: AccessResource[];
  onRefresh: () => Promise<void>;
  onSave: (values: {
    id?: string;
    name: string;
    description: string;
    grants: Grant[];
  }) => Promise<void>;
}) {
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [grants, setGrants] = useState<Grant[]>(role?.grants ?? []);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const visible = resourceOptions(resources).filter((resource) =>
    resource.name.toLowerCase().includes(filter.toLowerCase()),
  );
  // One matrix per module family: a church with 60 resources scrolls by topic
  // instead of hunting down a flat list of unrelated rows.
  const groups = groupResourcesByModule(visible);
  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
          await onSave({ ...(role ? { id: role.id } : {}), name, description, grants });
        } catch (err) {
          setError(err instanceof Error ? err.message : "Save failed");
        } finally {
          setBusy(false);
        }
      }}
    >
      <EditorHeader
        title={role ? `Edit ${role.name}` : "Create church role"}
        description="Default access for users assigned to this role."
      />
      <div className="min-h-0 space-y-4 overflow-y-auto p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            Role name
            <Input
              aria-label="Role name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={80}
            />
          </label>
          <label className="space-y-1 text-xs">
            Description
            <Input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="min-w-48 flex-1"
            placeholder="Filter modules or permissions…"
            aria-label="Filter permission resources"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          <CustomPermissionButton churchId={churchId} onCreated={onRefresh} />
        </div>
        <div className="space-y-4">
          {groups.map((group) => (
            <div key={group.id} className="space-y-1.5">
              <h3 className="evt-section">{group.label}</h3>
              <div className="overflow-x-auto rounded-md border border-border">
                <PermissionMatrix
                  cols="min-w-40"
                  resources={group.resources}
                  grants={grants}
                  onToggle={(resource, action, checked) =>
                    setGrants((previous) => {
                      let next = previous.filter(
                        (grant) => grant.resource !== resource || grant.action !== action,
                      );
                      if (checked) {
                        next.push({ resource, action });
                        if (
                          action !== "read" &&
                          !next.some(
                            (grant) => grant.resource === resource && grant.action === "read",
                          )
                        ) {
                          next.push({ resource, action: "read" });
                        }
                      } else if (action === "read") {
                        next = next.filter((grant) => grant.resource !== resource);
                      }
                      return next;
                    })
                  }
                />
              </div>
            </div>
          ))}
          {groups.length === 0 && (
            <p className="rounded-md border border-border px-4 py-8 text-center text-xs text-muted-foreground">
              Nothing matches that filter.
            </p>
          )}
        </div>
        <MatrixHelp />
      </div>
      <SaveFooter busy={busy} error={error} disabled={!name.trim()} />
    </form>
  );
}

/**
 * The three-way exception control for one module + action: drop down to Inherit,
 * or pin an Allow / Deny that beats the role default. A segmented control instead
 * of a dropdown, because twelve of these sit side by side and the current value
 * must be readable without opening anything.
 */
function OverrideToggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: "inherit" | "allow" | "deny";
  onChange: (value: "inherit" | "allow" | "deny") => void;
}) {
  const states = [
    { id: "inherit", text: "Inherit", hint: "Use whatever the base role grants" },
    { id: "allow", text: "Allow", hint: "Grant it even if the role does not" },
    { id: "deny", text: "Deny", hint: "Block it even if the role grants it" },
  ] as const;
  return (
    <div
      role="group"
      aria-label={label}
      className="mx-auto inline-flex overflow-hidden rounded-md border border-border"
    >
      {states.map((state) => {
        const active = state.id === value;
        return (
          <button
            key={state.id}
            type="button"
            title={state.hint}
            aria-pressed={active}
            onClick={() => onChange(state.id)}
            className={`h-7 px-1.5 text-[9px] font-medium transition-colors ${
              active
                ? state.id === "deny"
                  ? "bg-destructive/15 text-destructive"
                  : state.id === "allow"
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground"
                : "text-muted-foreground hover:bg-muted/60"
            }`}
          >
            {state.text}
          </button>
        );
      })}
    </div>
  );
}

/** One role being edited on a person, with the day its term ends (or nothing). */
type DraftRole = { roleId: string; expiresAt: string | null };

function PersonEditor({
  person,
  data,
  onRefresh,
  onSave,
}: {
  person: AccessPerson;
  data: Workspace;
  onRefresh: () => Promise<void>;
  onSave: (values: {
    roles: DraftRole[];
    overrides: Override[];
    heads: ModuleHead[];
    reason: string;
  }) => Promise<void>;
}) {
  // Every live appointment becomes one editable row, so a person who is really a
  // treasurer and a youth leader is shown as both instead of being squeezed into
  // one "base role" with the rest hand-ticked as exceptions.
  const [roles, setRoles] = useState<DraftRole[]>(() =>
    liveAssignments(person).map((row) => ({ roleId: row.roleId, expiresAt: row.expiresAt })),
  );
  const [addingRole, setAddingRole] = useState("");
  const [overrides, setOverrides] = useState(person.overrides);
  const [heads, setHeads] = useState(person.heads);
  const [reason, setReason] = useState("");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState("permissions");
  // What the chosen roles allow together, before any individual exception. This is
  // the merged view the whole feature is about: the sum of every role held.
  const chosenGrants: Grant[] = mergedRoleGrants(
    {
      assignments: roles.map((row, index) => ({
        id: `draft-${index}`,
        roleId: row.roleId,
        status: "active",
        assignedAt: "",
        expiresAt: row.expiresAt,
        assignedBy: "",
        scope: "church",
      })),
    },
    data.roles,
  ).grants;
  const visible = resourceOptions(data.resources ?? []).filter((resource) =>
    resource.name.toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
          await onSave({ roles, overrides, heads, reason });
        } catch (err) {
          setError(err instanceof Error ? err.message : "Save failed");
        } finally {
          setBusy(false);
        }
      }}
    >
      <EditorHeader
        title={`${person.fullName} · Access`}
        description="Role defaults, individual exceptions and ministry appointments."
      />
      <div className="min-h-0 space-y-4 overflow-y-auto p-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-semibold">Roles</span>
            <span className="text-[10px] text-muted-foreground">
              {roles.length
                ? roleNamesLabel(
                    roles.map(
                      (row) =>
                        data.roles.find((role) => role.id === row.roleId)?.name ??
                        "a role from another church",
                    ),
                  )
                : "No role yet"}
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground">
            Give every office the person actually holds. What they may do is the sum of
            all of them; taking one away removes only what that one gave.
          </p>
          {roles.map((row, index) => {
            const label =
              data.roles.find((role) => role.id === row.roleId)?.name ??
              "A role from another church";
            return (
              <div
                key={row.roleId}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-xs">{label}</span>
                <Input
                  type="date"
                  aria-label={`${label} ends on`}
                  title="Leave empty for an office held until it is taken away"
                  className="h-7 w-36 text-xs"
                  value={row.expiresAt ?? ""}
                  onChange={(event) =>
                    setRoles((previous) =>
                      previous.map((item, position) =>
                        position === index
                          ? { ...item, expiresAt: event.target.value || null }
                          : item,
                      ),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${label}`}
                  onClick={() => setRoles((previous) => previous.filter((_, position) => position !== index))}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
          <Select
            value={addingRole}
            onValueChange={(value) => {
              if (!value) return;
              setRoles((previous) =>
                previous.some((row) => row.roleId === value)
                  ? previous
                  : [...previous, { roleId: value, expiresAt: null }],
              );
              setAddingRole("");
            }}
          >
            <SelectTrigger aria-label="Add a role">
              <SelectValue placeholder="Add a role…" />
            </SelectTrigger>
            <SelectContent>
              {data.roles
                .filter((row) => !roles.some((chosen) => chosen.roleId === row.id))
                .map((row) => (
                  <SelectItem key={row.id} value={row.id}>
                    {row.name}
                    {roleIsOwnedBy(row, data.churchId) ? "" : ` · ${row.churchName ?? "a sister church"}`}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          {roles.some((row) => row.expiresAt && row.expiresAt.slice(0, 10) < new Date().toISOString().slice(0, 10)) && (
            <p className="text-[10px] text-destructive">
              A role whose end date has passed grants nothing until the date is moved or
              the end date cleared.
            </p>
          )}
        </div>
        <Tabs value={view} onValueChange={setView}>
          <TabsList>
            <TabsTrigger value="permissions">Micro permissions</TabsTrigger>
            <TabsTrigger value="heads">Module appointments</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="min-w-48 flex-1"
            aria-label="Filter permission resources"
            placeholder="Filter modules or permissions…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {view === "permissions" && (
            <CustomPermissionButton churchId={data.churchId} onCreated={onRefresh} />
          )}
        </div>
        {view === "permissions" ? (
          <div className="space-y-3">
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full min-w-[720px] text-xs">
                <thead className="sticky top-0 z-10 bg-muted/60 backdrop-blur">
                  <tr className="text-[9px] uppercase tracking-wider text-muted-foreground/70">
                    <th className="py-1 text-left font-medium" />
                    {permissionActionGroups.map((group) => (
                      <th
                        key={group.id}
                        colSpan={group.actions.length}
                        title={group.hint}
                        className="border-l border-border px-1 py-1 text-center font-medium"
                      >
                        {group.label}
                      </th>
                    ))}
                  </tr>
                  <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    <th className="py-1 pl-2 text-left font-medium">Module / permission</th>
                    {matrixColumns.map((action) => (
                      <th
                        key={action}
                        className="border-l border-border px-1 py-1 text-center font-medium"
                        title={permissionActionHints[action]}
                      >
                        {permissionActionLabels[action]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((resource) => (
                    <tr key={resource.id} className="border-b last:border-0">
                      <td className="min-w-32 py-2.5 pl-2 pr-2">{resource.name}</td>
                      {matrixColumns.map((action) => {
                        const override = overrides.find(
                          (row) => row.resource === resource.id && row.action === action,
                        );
                        const effective = resolveAccess(
                          chosenGrants,
                          overrides,
                          resource.id,
                          action,
                        );
                        return (
                          <td key={action} className="border-l px-1 py-2 align-top">
                            <OverrideToggle
                              label={`${resource.name} ${action} override`}
                              value={override?.effect ?? "inherit"}
                              onChange={(value) =>
                                setOverrides((previous) => [
                                  ...previous.filter(
                                    (row) => row.resource !== resource.id || row.action !== action,
                                  ),
                                  ...(value === "inherit"
                                    ? []
                                    : [{ resource: resource.id, action, effect: value }]),
                                ])
                              }
                            />
                            <span
                              title={`${permissionActionHints[action]} — ${effective.source}`}
                              className={`mt-1 flex items-center gap-1 text-[10px] ${effective.allowed ? "text-primary" : "text-muted-foreground"}`}
                            >
                              {effective.allowed && <Check className="h-3 w-3" />}
                              {effective.allowed ? "Allowed" : "Blocked"}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <MatrixHelp />
          </div>
        ) : (
          <div className="space-y-3">
            {visible.map((resource) => {
              const head = heads.find((row) => row.resource === resource.id);
              return (
                <div key={resource.id} className="border-b pb-3">
                  <label className="flex items-center gap-2 text-xs">
                    <Checkbox
                      checked={Boolean(head)}
                      onCheckedChange={(checked) =>
                        setHeads((previous) =>
                          checked
                            ? [
                                ...previous,
                                { resource: resource.id, title: "Director", canDelegate: false },
                              ]
                            : previous.filter((row) => row.resource !== resource.id),
                        )
                      }
                    />
                    {resource.name}
                  </label>
                  {head && (
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <Input
                        aria-label={`${resource.name} appointment title`}
                        value={head.title}
                        onChange={(event) =>
                          setHeads((previous) =>
                            previous.map((row) =>
                              row.resource === resource.id
                                ? { ...row, title: event.target.value }
                                : row,
                            ),
                          )
                        }
                      />
                      <label className="flex items-center gap-2 text-xs">
                        <Checkbox
                          checked={head.canDelegate}
                          onCheckedChange={(checked) =>
                            setHeads((previous) =>
                              previous.map((row) =>
                                row.resource === resource.id
                                  ? { ...row, canDelegate: Boolean(checked) }
                                  : row,
                              ),
                            )
                          }
                        />
                        Delegation authority
                      </label>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <label className="block space-y-1 text-xs">
          Reason for change
          <Input
            aria-label="Reason for permission change"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Appointment, duty change or approved exception"
            required
            minLength={3}
            maxLength={500}
          />
        </label>
      </div>
      <SaveFooter busy={busy} error={error} disabled={reason.trim().length < 3} />
    </form>
  );
}

/**
 * The three numbers an access admin actually needs: how many people hold access,
 * how many roles those people are spread across, and how many of them carry an
 * individual exception. Deliberately no tiles for things the tab already shows.
 */
function AccessSummary({ data, tab }: { data: Workspace; tab: string }) {
  const summary = accessSummary(data);
  const tiles = [
    { label: "People with access", value: summary.people, icon: UsersRound },
    { label: "Roles", value: summary.roles, icon: ShieldCheck },
    { label: "Exceptions", value: summary.exceptions, icon: KeyRound },
  ];
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {tiles.map((tile) => (
        <div
          key={tile.label}
          className={`flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 ${tab === "permissions" ? "opacity-80" : ""}`}
        >
          <span className="grid h-8 w-8 place-items-center rounded-md bg-muted text-muted-foreground">
            <tile.icon className="h-3.5 w-3.5" />
          </span>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {tile.label}
            </p>
            <p className="text-base font-semibold leading-tight">{tile.value}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Read-only grid: how much each role may reach, grouped by module family. */
function PermissionDirectory({
  roles,
  resources,
}: {
  roles: AccessRole[];
  resources: AccessResource[];
}) {
  const modules = resourceOptions(resources);
  const groups = groupResourcesByModule(modules);
  if (!roles.length)
    return (
      <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        No church roles configured yet.
      </p>
    );
  // Resolution goes through resolveAccess, not a raw grant list, so a role that
  // holds a family-wide grant is never shown as blind to its own members.
  const marksFor = (role: AccessRole, resourceId: string) =>
    permissionActions.filter((action) => resolveAccess(role.grants, [], resourceId, action).allowed);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h2 className="text-xs font-semibold">Permission directory</h2>
        <p className="text-[11px] text-muted-foreground">
          {groups.length} module families · {modules.length} resources · {roles.length} roles
        </p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[640px] text-xs">
          <thead className="sticky top-0 z-10 bg-muted/60 backdrop-blur">
            <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="min-w-40 border-b border-border px-3 py-2 text-left font-medium">
                Module
              </th>
              {roles.map((role) => (
                <th
                  key={role.id}
                  className="border-b border-l border-border px-2 py-2 text-left font-medium"
                >
                  {role.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              [
                <tr key={`group-${group.id}`} className="bg-muted/20">
                  <td
                    colSpan={roles.length + 1}
                    className="border-b border-border px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    {resourceGroupLabel(group.id)}
                  </td>
                </tr>,
                ...group.resources.map((resource) => {
                  const flat = resource.id === group.id;
                  return (
                    <tr
                      key={resource.id}
                      className={`border-b border-border last:border-0 ${flat ? "font-medium" : ""}`}
                    >
                      <td className="px-3 py-2">{resource.name}</td>
                      {roles.map((role) => {
                        const marks = marksFor(role, resource.id);
                        return (
                          <td
                            key={role.id}
                            className="border-l border-border px-2 py-2"
                            title={marks.length ? marks.join(", ") : "No access"}
                          >
                            {marks.length ? (
                              <span className="inline-flex flex-wrap gap-1">
                                {marks.map((action) => (
                                  <span
                                    key={action}
                                    className="rounded border border-border bg-primary/10 px-1 py-0.5 font-mono text-[10px] text-primary"
                                  >
                                    {action.charAt(0).toUpperCase()}
                                  </span>
                                ))}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                }),
              ]
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-foreground">
        R read · C create · E edit · D delete · A approve · V verify · X export · P publish · S
        roster · G delegate · F confidential. A dash means the role holds nothing on that row.
      </p>
    </div>
  );
}

export function AccessWorkspace({
  churchId,
  personId,
  activeTab = "users",
}: {
  churchId: string;
  personId?: string;
  activeTab?: "users" | "roles" | "permissions";
}) {
  const query = useQuery(accessQuery(churchId));
  const cache = useQueryClient();
  const tab = activeTab;
  const [editingRole, setEditingRole] = useState<AccessRole | null>(null);
  const [editingPerson, setEditingPerson] = useState<AccessPerson | null>(null);
  const [adding, setAdding] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [resetFor, setResetFor] = useState<AccessPerson | null>(null);
  const [portalChange, setPortalChange] = useState<{
    person: AccessPerson;
    action: PortalAccessAction;
  } | null>(null);
  const [portalNotice, setPortalNotice] = useState("");
  const [peopleFilter, setPeopleFilter] = useState("");
  // The access records are the screen's own wait, so they are held under the same
  // gate as every other portal screen instead of printing a bare sentence.
  const released = useLoadingGate(query.isPending, Boolean(query.data));
  if (query.isPending)
    return released ? <AccessSkeleton /> : null;
  if (query.isError) {
    return (
      <div role="alert" className="space-y-3 py-5">
        <p className="text-sm text-destructive">{query.error.message}</p>
        <p className="text-xs text-muted-foreground">
          Unlock the developer console to manage church permissions.
        </p>
        <Button variant="outline" size="sm" onClick={() => window.location.assign("/dev")}>
          Open developer console
        </Button>
      </div>
    );
  }
  const data = query.data;
  const refresh = async () => {
    await cache.invalidateQueries({ queryKey: ["access", churchId] });
  };
  const selected = personId ? data.people.find((row) => row.id === personId) : undefined;
  const roleName = (id: string | null) =>
    data.roles.find((row) => row.id === id)?.name ?? "No base role";
  /**
   * The roles a person holds right now, in plain words.
   *
   * A person may hold several at once, so this reads the live appointments rather
   * than one column: a treasurer who is also a youth leader reads as both.
   */
  const personRoles = (person: AccessPerson) => {
    const names = liveAssignments(person).map(
      (row) => data.roles.find((role) => role.id === row.roleId)?.name ?? "a role from another church",
    );
    return names.length ? roleNamesLabel(names) : "No role";
  };
  // Search runs in the browser: the workspace already holds the whole church's
  // people with access, which is a handful, not a member roll of thousands.
  const peopleNeedle = peopleFilter.trim().toLowerCase();
  const filteredPeople = peopleNeedle
    ? data.people.filter((person) =>
        `${person.fullName} ${personRoles(person)} ${person.status}`
          .toLowerCase()
          .includes(peopleNeedle),
      )
    : data.people;
  return (
    <section className="space-y-4">
      {!personId && <AccessSummary data={data} tab={tab} />}
      {!personId && tab === "roles" && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-muted-foreground">
            Roles carry the shared defaults. Anyone who needs more gets an exception, not a
            second role.
          </p>
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" />
            Add role
          </Button>
        </div>
      )}
      {!personId && tab === "users" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold">Portal access for a church member</p>
            <p className="text-[10px] text-muted-foreground">
              Pick a member from the church CRM, set their login and role, and hand over the
              credentials.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setProvisioning(true)}>
            <KeyRound className="h-4 w-4" />
            Grant portal access
          </Button>
        </div>
      )}
      {personId ? (
        selected ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Individual access</h3>
              <p className="text-xs text-muted-foreground">
                {personRoles(selected)} · {selected.overrides.length} exceptions ·{" "}
                {selected.heads.length} appointments
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setEditingPerson(selected)}>
              <ShieldCheck className="h-4 w-4" />
              Manage permissions
            </Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No access record found.</p>
        )
      ) : tab === "roles" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
            <h2 className="text-xs font-semibold">Roles</h2>
            <p className="text-[11px] text-muted-foreground">
              A role is the shared default. A person's exceptions are layered on top of it.
            </p>
          </div>
          {data.roles.length ? (
            data.roles.map((role) => {
              const holders = data.people.filter((person) =>
                liveAssignments(person).some((row) => row.roleId === role.id),
              ).length;
              const coverage = roleCoverage(role, resourceOptions(data.resources ?? []));
              const owned = roleIsOwnedBy(role, data.churchId);
              return (
                <div
                  key={role.id}
                  className="access-card rounded-lg border border-border bg-card px-4 py-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold">{role.name}</h3>
                        <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[10px] text-muted-foreground">
                          {holders} {holders === 1 ? "person" : "people"}
                        </span>
                        {owned ? null : (
                          <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[10px] text-muted-foreground">
                            From {role.churchName ?? "a sister church"}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                        {role.description || "No description yet."}
                      </p>
                    </div>
                    {owned ? (
                      <Button size="sm" variant="outline" onClick={() => setEditingRole(role)}>
                        Edit role
                      </Button>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">
                        Edited at {role.churchName ?? "its own church"}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary/70"
                        style={{ width: `${coverage.percent}%` }}
                      />
                    </div>
                    <p className="shrink-0 text-[10px] text-muted-foreground">
                      {role.grants.length} grants · {coverage.percent}% of the matrix
                    </p>
                  </div>
                </div>
              );
            })
          ) : (
            <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
              No church roles configured yet.
            </p>
          )}
        </div>
      ) : tab === "users" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Search people with access"
              className="min-w-48 flex-1"
              placeholder="Search by name or role…"
              value={peopleFilter}
              onChange={(event) => setPeopleFilter(event.target.value)}
            />
            {peopleFilter && (
              <Button variant="ghost" size="sm" onClick={() => setPeopleFilter("")}>
                Clear
              </Button>
            )}
          </div>
          {portalNotice && (
            <p
              role="status"
              className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800"
            >
              <Check className="mt-px h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">{portalNotice}</span>
              <button
                type="button"
                className="shrink-0 text-[10px] underline underline-offset-2"
                onClick={() => setPortalNotice("")}
              >
                Dismiss
              </button>
            </p>
          )}
          {filteredPeople.length ? (
            filteredPeople.map((person) => (
              <div
                key={person.id}
                className="access-card flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold uppercase text-muted-foreground"
                  >
                    {person.fullName.trim().slice(0, 2)}
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold">{person.fullName}</h3>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span>{personRoles(person)}</span>
                      {person.overrides.length > 0 && (
                        <span className="rounded-full border border-border bg-muted/50 px-1.5 py-0.5 text-[10px]">
                          {person.overrides.length} exceptions
                        </span>
                      )}
                      {person.heads.length > 0 && (
                        <span className="rounded-full border border-border bg-muted/50 px-1.5 py-0.5 text-[10px]">
                          {person.heads.length} appointments
                        </span>
                      )}
                      <span
                        className={`rounded-full border px-1.5 py-0.5 text-[10px] ${portalStatusTone(person.status)}`}
                      >
                        {portalStatusLabel(person.status)}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditingPerson(person)}>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Access
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setResetFor(person)}>
                    <KeyRound className="h-3.5 w-3.5" />
                    Reset password
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`More access actions for ${person.fullName}`}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        Sign-in access
                      </DropdownMenuLabel>
                      {person.status.trim().toLowerCase() === "suspended" ? (
                        <DropdownMenuItem
                          onSelect={() => setPortalChange({ person, action: "enable" })}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restore access
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          onSelect={() => setPortalChange({ person, action: "disable" })}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Disable access
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onSelect={() => setPortalChange({ person, action: "remove" })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove access
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))
          ) : (
            <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
              {data.people.length
                ? "Nobody matches that search."
                : "Add users from the developer People Desk first."}
            </p>
          )}
        </div>
      ) : (
        <PermissionDirectory roles={data.roles} resources={data.resources ?? []} />
      )}
      <ProvisionMemberDialog
        churchId={churchId}
        roles={data.roles}
        open={provisioning}
        onOpenChange={setProvisioning}
      />
      <ResetPasswordDialog
        churchId={churchId}
        person={resetFor ? { id: resetFor.id, fullName: resetFor.fullName } : null}
        open={Boolean(resetFor)}
        onOpenChange={(open) => {
          if (!open) setResetFor(null);
        }}
      />
      <PortalAccessDialog
        churchId={churchId}
        person={
          portalChange
            ? {
                id: portalChange.person.id,
                fullName: portalChange.person.fullName,
                status: portalChange.person.status,
              }
            : null
        }
        action={portalChange?.action ?? "disable"}
        open={Boolean(portalChange)}
        onOpenChange={(open) => {
          if (!open) setPortalChange(null);
        }}
        onDone={(message) => {
          setPortalNotice(message);
          void refresh();
        }}
      />
      <Dialog
        open={adding || Boolean(editingRole) || Boolean(editingPerson)}
        onOpenChange={(open) => {
          if (!open) {
            setAdding(false);
            setEditingRole(null);
            setEditingPerson(null);
          }
        }}
      >
        <DialogContent
          className="flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-5xl flex-col gap-0 overflow-hidden rounded-lg p-0"
          aria-describedby="access-description"
        >
          {(adding || editingRole) && (
            <RoleEditor
              key={editingRole?.id ?? "new"}
              role={editingRole}
              churchId={churchId}
              resources={data.resources ?? []}
              onRefresh={refresh}
              onSave={async (values) => {
                await accessRequest(`${churchId}/access/roles`, {
                  method: "POST",
                  body: JSON.stringify(values),
                });
                await refresh();
                setAdding(false);
                setEditingRole(null);
              }}
            />
          )}
          {editingPerson && (
            <PersonEditor
              key={editingPerson.id}
              person={editingPerson}
              data={data}
              onRefresh={refresh}
              onSave={async (values) => {
                await accessRequest(`${churchId}/access/people/${editingPerson.id}`, {
                  method: "PUT",
                  body: JSON.stringify(values),
                });
                await refresh();
                setEditingPerson(null);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
