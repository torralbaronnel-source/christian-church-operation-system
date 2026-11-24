import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, KeyRound, Plus, ShieldCheck, UsersRound, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  createResourceSchema,
  permissionActionHints,
  permissionActions,
  permissionMatrixHelp,
  resourceOptions,
  resolveAccess,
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
        <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
          <th className="py-1 text-left font-medium">Module / permission</th>
          {permissionActions.map((action) => (
            <th
              key={action}
              className="border-l px-1 py-1 text-left font-medium"
              title={permissionActionHints[action]}
            >
              {action}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {resources.map((resource) => (
          <tr key={resource.id} className="border-b last:border-0">
            <td className={`${cols} py-3 pr-2`}>{resource.name}</td>
            {permissionActions.map((action) => (
              <td key={action} className="border-l px-1 py-2 text-center">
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
        <div className="overflow-x-auto">
          <PermissionMatrix
            cols="min-w-36"
            resources={visible}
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
                    !next.some((grant) => grant.resource === resource && grant.action === "read")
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
        <MatrixHelp />
      </div>
      <SaveFooter busy={busy} error={error} disabled={!name.trim()} />
    </form>
  );
}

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
    roleId: string | null;
    overrides: Override[];
    heads: ModuleHead[];
    reason: string;
  }) => Promise<void>;
}) {
  const [roleId, setRoleId] = useState(person.roleId);
  const [overrides, setOverrides] = useState(person.overrides);
  const [heads, setHeads] = useState(person.heads);
  const [reason, setReason] = useState("");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState("permissions");
  const role = data.roles.find((row) => row.id === roleId);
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
          await onSave({ roleId, overrides, heads, reason });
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
        <label className="block space-y-1 text-xs">
          Base role
          <Select
            value={roleId ?? "none"}
            onValueChange={(value) => setRoleId(value === "none" ? null : value)}
          >
            <SelectTrigger aria-label="Base role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No base role</SelectItem>
              {data.roles.map((row) => (
                <SelectItem key={row.id} value={row.id}>
                  {row.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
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
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    <th className="py-1 text-left font-medium">Module / permission</th>
                    {permissionActions.map((action) => (
                      <th
                        key={action}
                        className="border-l px-1 py-1 text-left font-medium"
                        title={permissionActionHints[action]}
                      >
                        {action}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((resource) => (
                    <tr key={resource.id} className="border-b last:border-0">
                      <td className="min-w-32 py-3 pr-2">{resource.name}</td>
                      {permissionActions.map((action) => {
                        const override = overrides.find(
                          (row) => row.resource === resource.id && row.action === action,
                        );
                        const effective = resolveAccess(
                          role?.grants ?? [],
                          overrides,
                          resource.id,
                          action,
                        );
                        return (
                          <td key={action} className="border-l px-1 py-2">
                            <Select
                              value={override?.effect ?? "inherit"}
                              onValueChange={(value) =>
                                setOverrides((previous) => [
                                  ...previous.filter(
                                    (row) => row.resource !== resource.id || row.action !== action,
                                  ),
                                  ...(value === "inherit"
                                    ? []
                                    : [
                                        {
                                          resource: resource.id,
                                          action,
                                          effect: value as "allow" | "deny",
                                        },
                                      ]),
                                ])
                              }
                            >
                              <SelectTrigger
                                aria-label={`${resource.name} ${action} override`}
                                className="h-9 min-w-24 px-2 text-[11px]"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="inherit">Inherit</SelectItem>
                                <SelectItem value="allow">Allow</SelectItem>
                                <SelectItem value="deny">Deny</SelectItem>
                              </SelectContent>
                            </Select>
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

/** Read-only grid: which role holds which permissions on each module. */
function PermissionDirectory({
  roles,
  resources,
}: {
  roles: AccessRole[];
  resources: AccessResource[];
}) {
  const modules = resourceOptions(resources);
  if (!roles.length)
    return (
      <p className="rounded-md border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        No church roles configured yet.
      </p>
    );
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-md border bg-card">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="min-w-40 px-3 py-2 text-left font-medium">Module</th>
              {roles.map((role) => (
                <th key={role.id} className="border-l px-2 py-2 text-left font-medium">
                  {role.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map((module) => (
              <tr key={module.id} className="border-t">
                <td className="px-3 py-2">{module.name}</td>
                {roles.map((role) => {
                  const marks = permissionActions.filter((action) =>
                    role.grants.some(
                      (grant) =>
                        accessKey(grant.resource, grant.action) === accessKey(module.id, action),
                    ),
                  );
                  return (
                    <td
                      key={role.id}
                      className="border-l px-2 py-2 font-mono text-muted-foreground"
                      title={marks.length ? marks.join(", ") : "No access"}
                    >
                      {marks.length
                        ? marks.map((action) => action.charAt(0).toUpperCase()).join(" ")
                        : "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-foreground">
        R = read · W = write · D = delete. A dash means the role has no access to that module.
      </p>
    </div>
  );
}

export function AccessWorkspace({ churchId, personId }: { churchId: string; personId?: string }) {
  const query = useQuery(accessQuery(churchId));
  const cache = useQueryClient();
  const [tab, setTab] = useState("users");
  const [editingRole, setEditingRole] = useState<AccessRole | null>(null);
  const [editingPerson, setEditingPerson] = useState<AccessPerson | null>(null);
  const [adding, setAdding] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [resetFor, setResetFor] = useState<AccessPerson | null>(null);
  if (query.isPending)
    return <p className="py-6 text-xs text-muted-foreground">Loading access records…</p>;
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
  return (
    <section className="space-y-4">
      {!personId && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="users">
                <UsersRound className="mr-1.5 h-3.5 w-3.5" />
                Users · {data.people.length}
              </TabsTrigger>
              <TabsTrigger value="roles">
                <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                Roles · {data.roles.length}
              </TabsTrigger>
              <TabsTrigger value="permissions">Permissions</TabsTrigger>
            </TabsList>
          </Tabs>
          {tab === "roles" && (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" />
              Add role
            </Button>
          )}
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
                {roleName(selected.roleId)} · {selected.overrides.length} exceptions ·{" "}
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
        <div className="divide-y rounded-md border bg-card">
          {data.roles.length ? (
            data.roles.map((role) => (
              <div key={role.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold">{role.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    {role.grants.length} grants ·{" "}
                    {data.people.filter((person) => person.roleId === role.id).length} users
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setEditingRole(role)}>
                  Edit role
                </Button>
              </div>
            ))
          ) : (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              No church roles configured yet.
            </p>
          )}
        </div>
      ) : tab === "users" ? (
        <div className="divide-y rounded-md border bg-card">
          {data.people.length ? (
            data.people.map((person) => (
              <div key={person.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold">{person.fullName}</h3>
                  <p className="text-xs text-muted-foreground">
                    {roleName(person.roleId)} · {person.overrides.length} exceptions
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditingPerson(person)}>
                    Access
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setResetFor(person)}>
                    <KeyRound className="h-3.5 w-3.5" />
                    Reset password
                  </Button>
                </div>
              </div>
            ))
          ) : (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              Add users from the developer People Desk first.
            </p>
          )}
        </div>
      ) : (
        <PermissionDirectory roles={data.roles} resources={data.resources ?? []} />
      )}
      <ProvisionMemberDialog
        churchId={churchId}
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
