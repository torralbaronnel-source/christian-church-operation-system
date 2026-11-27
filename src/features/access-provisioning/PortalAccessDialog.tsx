import { useState } from "react";
import { Ban, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { changePortalAccessFn } from "./provisioning.functions";

export type PortalAccessAction = "disable" | "enable" | "remove";

const copy: Record<
  PortalAccessAction,
  { title: (name: string) => string; body: string; confirm: string; keeps: string }
> = {
  disable: {
    title: (name) => `Disable access for ${name}?`,
    body: "They will not be able to sign in to this church from now on. This can be turned back on at any time.",
    confirm: "Disable access",
    keeps:
      "Their password stays as it is, every other church they run keeps working, and their seat, role and member record are kept for when they come back.",
  },
  enable: {
    title: (name) => `Restore access for ${name}?`,
    body: "They will be able to sign in to this church again, with the password they already have.",
    confirm: "Restore access",
    keeps: "Nobody is emailed and no password is changed — they use the same sign-in as before.",
  },
  remove: {
    title: (name) => `Remove ${name}'s portal access?`,
    body: "Their seat here is taken away, not just paused.",
    confirm: "Remove access",
    keeps:
      "Their role, their exceptions and their appointments are deleted. Their member record, member number, attendance and giving stay exactly as they are, and their password still opens any other church they run.",
  },
};

/**
 * The one confirmation for every portal-access change.
 *
 * Deliberately not a one-click button: removing or disabling access is the kind
 * of change that is only noticed weeks later, so the dialog names the person,
 * says in plain words what changes and what is kept, and asks why. The reason is
 * optional — requiring one makes people type "n/a".
 */
export function PortalAccessDialog({
  churchId,
  person,
  action,
  open,
  onOpenChange,
  onDone,
}: {
  churchId: string;
  person: { id: string; fullName: string; status: string } | null;
  action: PortalAccessAction;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (message: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const text = copy[action];
  const name = person?.fullName ?? "this person";
  const destructive = action === "remove";

  function close(next: boolean) {
    if (!next) {
      setReason("");
      setError("");
      setBusy(false);
    }
    onOpenChange(next);
  }

  async function submit() {
    if (!person) return;
    setBusy(true);
    setError("");
    try {
      const result = await changePortalAccessFn({
        churchId,
        personId: person.id,
        action,
        reason: reason.trim() || null,
      });
      onDone(result.message);
      close(false);
    } catch (err) {
      // The server's own sentence, never a generic one: "last person who can
      // manage users" is something the admin can act on.
      setError(err instanceof Error ? err.message : "Could not change that access.");
    } finally {
      setBusy(false);
    }
  }

  const Icon = action === "remove" ? Trash2 : action === "disable" ? Ban : RotateCcw;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${
                destructive ? "bg-destructive/10 text-destructive" : "bg-muted text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
            {text.title(name)}
          </DialogTitle>
          <DialogDescription className="text-xs">{text.body}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <p className="rounded-md border bg-muted/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
            {text.keeps}
          </p>

          <label className="block space-y-1">
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Why (optional)
            </span>
            <Textarea
              aria-label="Why the access is changing"
              className="min-h-16 text-xs"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. left the treasury team in March"
              maxLength={300}
            />
          </label>

          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant={destructive ? "destructive" : "default"}
              disabled={busy}
              onClick={() => void submit()}
            >
              <Icon className="h-4 w-4" />
              {busy ? "Saving…" : text.confirm}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
