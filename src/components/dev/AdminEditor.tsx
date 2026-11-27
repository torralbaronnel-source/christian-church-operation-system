import { useEffect, useState } from "react";
import { AlertTriangle, Camera, KeyRound, RefreshCw, UserRound } from "lucide-react";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, MetaPill } from "@/components/dev/dev-ui";
import { LoginEmailHint } from "@/components/dev/LoginEmailHint";
import { generatePassword } from "@/lib/credential-password";
import type { ChurchAdminRecord, ChurchRecord } from "@/lib/church-directory";

// Two dialogs the platform owner uses on one admin: the profile editor and the
// headless password override. They live apart from DevSections because that file
// already holds the whole church pane, and these two are the only actions that
// reach into WorkOS.
//
// Nothing here holds a password: the field is cleared as soon as the call
// returns, and the password is never put on the admin record.

/** The seats a Philippine church actually uses, plus free text for the rest. */
const seatSuggestions = ["Tenant Owner", "Senior Pastor", "Church Admin", "Ministry Leader"];

const adminStatusOptions = [
  { value: "active", label: "Active — signs in with their password" },
  { value: "pending", label: "Pending — no login was created yet" },
  { value: "revoked", label: "Revoked — access withdrawn" },
] as const;

export type AdminSaveInput = {
  fullName: string;
  email: string;
  phone: string | null;
  title: string;
  status: "invited" | "pending" | "active" | "revoked";
  avatarUrl?: string | null | undefined;
};

async function readPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("That photo could not be read. Choose another file."));
    reader.readAsDataURL(file);
  });
}

/**
 * Edit one admin: name, email, number, seat, status and photo.
 *
 * The dialog says plainly that saving also updates the person's Member Directory
 * row and their WorkOS profile, because those are consequences the operator
 * cannot see from here.
 */
export function AdminEditorDialog({
  church,
  admin,
  onClose,
  onSave,
}: {
  church: ChurchRecord;
  admin: ChurchAdminRecord | null;
  onClose: () => void;
  onSave: (adminId: string, input: AdminSaveInput) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    title: "Church Administrator",
    status: "active" as AdminSaveInput["status"],
    avatarUrl: null as string | null,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset to this admin's stored values every time the dialog opens, so a
  // cancelled edit never leaks into the next person's form.
  useEffect(() => {
    if (!admin) return;
    setError(null);
    setForm({
      fullName: admin.fullName ?? "",
      email: admin.email,
      phone: admin.phone ?? "",
      title: admin.title?.trim() || "Church Administrator",
      status: (["invited", "pending", "active", "revoked"] as const).includes(
        admin.status as "active",
      )
        ? (admin.status as AdminSaveInput["status"])
        : "active",
      avatarUrl: admin.avatarUrl ?? null,
    });
  }, [admin]);

  async function choosePhoto(file: File) {
    setError(null);
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      return setError("Choose a PNG, JPG or WebP photo.");
    }
    if (file.size > 2 * 1024 * 1024) return setError("Keep the photo under 2 MB.");
    try {
      const raw = await readPhoto(file);
      setForm((previous) => ({ ...previous, avatarUrl: raw }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That photo could not be read.");
    }
  }

  async function save() {
    if (!admin) return;
    if (form.fullName.trim().length < 2) return setError("Enter the admin's full name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) {
      return setError("That email address does not look right.");
    }
    setBusy(true);
    setError(null);
    const result = await onSave(admin.id, {
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      phone: form.phone.trim() || null,
      title: form.title.trim() || "Church Administrator",
      status: form.status,
      avatarUrl: form.avatarUrl,
    });
    setBusy(false);
    if (!result.ok) return setError(result.error ?? "That change could not be saved.");
    onClose();
  }

  const photo = form.avatarUrl;

  return (
    <Dialog
      open={admin !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm">Edit admin account</DialogTitle>
          <DialogDescription className="text-[11px]">
            {church.name} — saving updates this church's portal access, the Member Directory row and
            the shared login. Their password keeps opening every church they hold.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="flex items-center gap-2.5 rounded-md border border-border px-2.5 py-2">
            <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
              {photo ? (
                <img src={photo} alt="" className="h-9 w-9 object-cover" />
              ) : (
                <UserRound className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-medium">Profile photo</p>
              <p className="truncate text-[10px] text-muted-foreground">
                PNG, JPG or WebP under 2 MB.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] font-medium hover:bg-muted">
              <Camera className="h-3 w-3" />
              Choose
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                aria-label="Choose an admin photo"
                onChange={(event) => {
                  const chosen = event.target.files?.[0];
                  if (chosen) void choosePhoto(chosen);
                  event.target.value = "";
                }}
              />
            </label>
            {photo && (
              <button
                type="button"
                className="text-[10px] text-muted-foreground underline"
                onClick={() => setForm((previous) => ({ ...previous, avatarUrl: null }))}
              >
                Remove
              </button>
            )}
          </div>

          <Field label="Full name" id="admin-name">
            <Input
              id="admin-name"
              className="h-8 text-xs"
              value={form.fullName}
              onChange={(event) =>
                setForm((previous) => ({ ...previous, fullName: event.target.value }))
              }
            />
          </Field>

          <Field label="Email address" id="admin-email">
            <Input
              id="admin-email"
              className="h-8 font-mono text-xs"
              value={form.email}
              onChange={(event) =>
                setForm((previous) => ({ ...previous, email: event.target.value }))
              }
            />
            {/* The same pre-flight the creation forms use: this address may
                already sign in to other churches, and one login serves them all. */}
            <LoginEmailHint email={form.email} />
          </Field>

          <Field
            label="Phone number"
            id="admin-phone"
            hint="Optional — used for the credential slip."
          >
            <Input
              id="admin-phone"
              className="h-8 text-xs"
              value={form.phone}
              placeholder="+63 917 123 4567"
              onChange={(event) =>
                setForm((previous) => ({ ...previous, phone: event.target.value }))
              }
            />
          </Field>

          <Field label="Seat / title" id="admin-title">
            <Input
              id="admin-title"
              className="h-8 text-xs"
              value={form.title}
              onChange={(event) =>
                setForm((previous) => ({ ...previous, title: event.target.value }))
              }
            />
          </Field>
          <div className="flex flex-wrap gap-1">
            {seatSuggestions.map((seat) => (
              <button
                key={seat}
                type="button"
                onClick={() => setForm((previous) => ({ ...previous, title: seat }))}
                className={`rounded-full border px-2 py-0.5 text-[10px] ${
                  form.title === seat
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                {seat}
              </button>
            ))}
          </div>

          <Field label="Status" id="admin-status">
            <Select
              value={form.status}
              onValueChange={(value) =>
                setForm((previous) => ({ ...previous, status: value as AdminSaveInput["status"] }))
              }
            >
              <SelectTrigger id="admin-status" className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {adminStatusOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value} className="text-xs">
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <p className="rounded-md bg-muted/50 px-2 py-1.5 text-[10px] text-muted-foreground">
            {admin?.memberNo
              ? `On the member roll as ${admin.memberNo}.`
              : "Not on the member roll yet — saving enrolls them with a permanent member number."}
          </p>

          {error && (
            <p role="alert" className="flex items-start gap-1 text-[11px] text-destructive">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" className="text-xs" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" className="text-xs" onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Set an admin's password directly.
 *
 * No invitation email is sent: the operator reads the password out and hands it
 * over in person or by message, which is the whole point of a headless override.
 * The generated value is shown once and never stored in this browser.
 */
export function AdminPasswordDialog({
  church,
  admin,
  onClose,
  onSet,
}: {
  church: ChurchRecord;
  admin: ChurchAdminRecord | null;
  onClose: () => void;
  onSet: (adminId: string, password: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!admin) return;
    setPassword("");
    setError(null);
  }, [admin]);

  async function apply() {
    if (!admin) return;
    if (password.trim().length < 8) return setError("Use at least 8 characters.");
    setBusy(true);
    setError(null);
    const result = await onSet(admin.id, password.trim());
    setBusy(false);
    if (!result.ok) return setError(result.error ?? "The password could not be set.");
    setPassword("");
    onClose();
  }

  return (
    <Dialog
      open={admin !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5 text-sm">
            <KeyRound className="h-3.5 w-3.5" />
            Set admin password
          </DialogTitle>
          <DialogDescription className="text-[11px]">
            {admin?.fullName ?? admin?.email} · {church.name}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-700 dark:text-amber-300">
            This replaces the password for every church this admin holds, not just {church.name}.
          </p>
          <Field label="New password" id="admin-password">
            <div className="flex gap-1.5">
              <Input
                id="admin-password"
                type="text"
                className="h-8 font-mono text-xs"
                value={password}
                placeholder="At least 8 characters"
                onChange={(event) => setPassword(event.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 text-[10px]"
                onClick={() => setPassword(generatePassword())}
              >
                <RefreshCw className="mr-1 h-3 w-3" />
                Generate
              </Button>
            </div>
          </Field>

          <div className="flex items-center gap-1.5">
            <MetaPill>{admin?.workosUserId ? "Identity linked" : "No identity yet"}</MetaPill>
            <span className="text-[10px] text-muted-foreground">
              {admin?.workosUserId
                ? "WorkOS replaces this password immediately."
                : "An identity will be created with this password — no invitation email."}
            </span>
          </div>

          <p className="rounded-md bg-muted/50 px-2 py-1.5 text-[10px] text-muted-foreground">
            The person can sign in as soon as you save. Copy the password before closing this dialog
            — it is never shown again and never stored here.
          </p>

          {error && (
            <p role="alert" className="flex items-start gap-1 text-[11px] text-destructive">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" className="text-xs" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" className="text-xs" onClick={apply} disabled={busy}>
            {busy ? "Setting…" : "Set password now"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
