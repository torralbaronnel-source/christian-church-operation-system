import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Check, Eye, Minus, Pencil, Plus, ShieldCheck, Trash2, UsersRound } from "lucide-react";
import { PageHeader, EmptyModule } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { accessibleModuleCount, emptyPermissions, moduleCatalog, sampleRoles, togglePermission, type PermissionLevel, type RoleRecord } from "@/lib/roles-directory";

export const Route = createFileRoute("/users-roles")({
  head: () => ({
    meta: [
      { title: "Users & Roles — Church OS" },
      { name: "description", content: "Custom roles with read, write and delete access per module." },
      { property: "og:title", content: "Users & Roles — Church OS" },
      { property: "og:description", content: "Custom roles with read, write and delete access per module." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

type Mode = { kind: "add" } | { kind: "edit"; role: RoleRecord } | { kind: "view"; role: RoleRecord } | { kind: "remove"; role: RoleRecord } | null;

function Page() {
  const [roles, setRoles] = useState<RoleRecord[]>(sampleRoles);
  const [mode, setMode] = useState<Mode>(null);

  const save = (role: RoleRecord) => {
    setRoles((prev) => (mode?.kind === "edit" ? prev.map((r) => (r.id === role.id ? role : r)) : [...prev, role]));
    setMode(null);
  };

  return (
    <>
      <PageHeader title="Users & Roles" subtitle="Custom roles with read, write and delete access per module.">
        <Button size="sm" onClick={() => setMode({ kind: "add" })}><Plus className="h-4 w-4" /> Add Role</Button>
      </PageHeader>

      {roles.length === 0 ? (
        <EmptyModule icon={ShieldCheck} title="No roles yet" text="Click Add Role to create the first custom role." />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Role</th>
                <th className="px-3 py-2 font-medium">Description</th>
                <th className="px-3 py-2 font-medium">Users</th>
                <th className="px-3 py-2 font-medium">Module access</th>
                <th className="px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {roles.map((role) => (
                <tr key={role.id} className="border-t">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 place-items-center rounded-md bg-accent text-primary"><ShieldCheck className="h-3.5 w-3.5" /></span>
                      <span className="font-medium">{role.name}</span>
                    </div>
                  </td>
                  <td className="max-w-64 px-3 py-2 text-xs text-muted-foreground"><span className="line-clamp-2">{role.description}</span></td>
                  <td className="px-3 py-2">
                    <Badge variant="outline" className="gap-1 text-[11px]"><UsersRound className="h-3 w-3" />{role.userCount}</Badge>
                  </td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{accessibleModuleCount(role)} of {moduleCatalog.length} modules</td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-0.5">
                      <Button variant="ghost" size="icon" aria-label="View" title="View" className="h-7 w-7 text-muted-foreground hover:text-primary" onClick={() => setMode({ kind: "view", role })}><Eye className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" aria-label="Edit" title="Edit" className="h-7 w-7 text-muted-foreground hover:text-primary" onClick={() => setMode({ kind: "edit", role })}><Pencil className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" aria-label="Remove" title="Remove" className="h-7 w-7 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => setMode({ kind: "remove", role })}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={mode?.kind === "add" || mode?.kind === "edit"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="flex max-h-[88dvh] w-[calc(100%-2rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-lg bg-card p-0">
          {(mode?.kind === "add" || mode?.kind === "edit") && (
            <RoleEditor key={mode.kind === "edit" ? mode.role.id : "new"} initial={mode.kind === "edit" ? mode.role : undefined} onSave={save} onCancel={() => setMode(null)} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={mode?.kind === "view"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto p-0">
          {mode?.kind === "view" && (
            <>
              <DialogHeader className="border-b px-5 py-4 text-left">
                <div className="flex items-center gap-3 pr-7">
                  <span className="grid h-10 w-10 place-items-center rounded-md bg-accent text-primary"><ShieldCheck className="h-5 w-5" /></span>
                  <div>
                    <DialogTitle className="text-base">{mode.role.name}</DialogTitle>
                    <p className="mt-0.5 text-xs text-muted-foreground">{mode.role.description}</p>
                  </div>
                </div>
              </DialogHeader>
              <div className="px-5 py-4">
                <PermissionMatrix role={mode.role} readOnly />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={mode?.kind === "remove"} onOpenChange={(o) => !o && setMode(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this role?</AlertDialogTitle>
            <AlertDialogDescription>
              {mode?.kind === "remove" && `“${mode.role.name}” will be removed. Users assigned to it will lose this role's access.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (mode?.kind === "remove") setRoles((p) => p.filter((r) => r.id !== mode.role.id)); setMode(null); }}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function PermissionMatrix({ role, readOnly = false, onToggle }: { role: RoleRecord; readOnly?: boolean; onToggle?: (moduleId: string, key: keyof PermissionLevel) => void }) {
  const keys: { key: keyof PermissionLevel; label: string }[] = [
    { key: "read", label: "Read" },
    { key: "write", label: "Write" },
    { key: "delete", label: "Delete" },
  ];
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-xs">
        <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Module</th>
            {keys.map((k) => <th key={k.key} className="px-3 py-2 text-center font-medium">{k.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {moduleCatalog.map((mod) => {
            const perm = role.permissions[mod.id] ?? { read: false, write: false, delete: false };
            return (
              <tr key={mod.id} className="border-t">
                <td className="px-3 py-2 font-medium">{mod.name}</td>
                {keys.map((k) => (
                  <td key={k.key} className="px-3 py-2 text-center">
                    {readOnly ? (
                      perm[k.key] ? <Check className="mx-auto h-3.5 w-3.5 text-primary" /> : <Minus className="mx-auto h-3.5 w-3.5 text-muted-foreground/40" />
                    ) : (
                      <input
                        type="checkbox"
                        aria-label={`${mod.name} ${k.label}`}
                        checked={perm[k.key]}
                        onChange={() => onToggle?.(mod.id, k.key)}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RoleEditor({ initial, onSave, onCancel }: { initial?: RoleRecord | undefined; onSave: (role: RoleRecord) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<RoleRecord>(
    initial ?? { id: `role-${Date.now()}`, name: "", description: "", userCount: 0, permissions: emptyPermissions() },
  );
  const [error, setError] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) { setError("Role name is required."); return; }
    onSave({ ...draft, name: draft.name.trim(), description: draft.description.trim() });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <DialogHeader className="border-b px-5 py-4 text-left">
        <DialogTitle className="text-base">{initial ? "Edit Role" : "Add Role"}</DialogTitle>
      </DialogHeader>
      <div className="min-h-0 space-y-5 overflow-y-auto px-5 py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="role-name" className="text-xs">Role name *</Label>
            <Input id="role-name" value={draft.name} onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))} placeholder="e.g. Youth Director" className="h-9 text-sm" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="role-description" className="text-xs">Description</Label>
            <Textarea id="role-description" value={draft.description} onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))} placeholder="What this role is responsible for" className="min-h-16 text-sm" />
          </div>
        </div>
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Module permissions</h3>
          <p className="text-xs text-muted-foreground">Write and Delete automatically include Read. Removing Read clears Write and Delete.</p>
          <PermissionMatrix role={draft} onToggle={(moduleId, key) => setDraft((p) => togglePermission(p, moduleId, key))} />
        </section>
      </div>
      <DialogFooter className="border-t bg-muted/30 px-5 py-3">
        {error && <p role="alert" className="mr-auto text-xs text-destructive">{error}</p>}
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
        <Button type="submit" size="sm">{initial ? "Save changes" : "Add Role"}</Button>
      </DialogFooter>
    </form>
  );
}
