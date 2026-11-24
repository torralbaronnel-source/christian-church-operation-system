import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { credentialSlipText, validatePassword, type CredentialSlip } from "./credential-directory";
import { resetPersonPasswordFn } from "./provisioning.functions";

const fieldClass =
  "h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring";

/**
 * An admin sets a new password for an existing portal user.
 *
 * Leaving the field empty has the worker generate one, exactly as provisioning
 * does, so an admin who does not want to invent a password still gets a
 * readable credential slip to hand over.
 */
export function ResetPasswordDialog({
  churchId,
  person,
  open,
  onOpenChange,
}: {
  churchId: string;
  person: { id: string; fullName: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slip, setSlip] = useState<CredentialSlip | null>(null);
  const [copied, setCopied] = useState(false);

  const problem = custom.trim() ? validatePassword(custom) : null;

  async function submit() {
    if (!person) return;
    setBusy(true);
    setError("");
    try {
      const result = await resetPersonPasswordFn({
        churchId,
        personId: person.id,
        customPassword: custom.trim() || null,
      });
      setSlip(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not set the password.");
    } finally {
      setBusy(false);
    }
  }

  async function copySlip() {
    if (!slip) return;
    try {
      await navigator.clipboard.writeText(credentialSlipText(slip));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Could not copy. Select the slip text and copy it by hand.");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setCustom("");
          setError("");
          setSlip(null);
          setCopied(false);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle className="text-base">
            {slip ? "New password ready" : `Set a password for ${person?.fullName ?? "this user"}`}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {slip
              ? "WorkOS sent no email. Hand the new password to the member yourself."
              : "Leave the box empty and the platform will generate a readable one."}
          </DialogDescription>
        </DialogHeader>

        {slip ? (
          <div className="space-y-3">
            <div className="rounded-md border bg-muted/30 p-3 text-xs">
              <dl className="grid gap-1.5">
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Portal link
                </dt>
                <dd className="break-all font-mono text-[11px]">{slip.loginUrl}</dd>
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Email / login
                </dt>
                <dd className="break-all font-mono text-[11px]">{slip.email}</dd>
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  New password
                </dt>
                <dd className="break-all font-mono text-[11px]">{slip.password}</dd>
              </dl>
            </div>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Done
              </Button>
              <Button type="button" size="sm" onClick={() => void copySlip()}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? "Copied" : "Copy credentials"}
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                New password (optional)
              </span>
              <Input
                aria-label="New password"
                className={fieldClass}
                value={custom}
                onChange={(event) => setCustom(event.target.value)}
                placeholder="Leave empty to generate one"
              />
            </label>
            <p role={problem ? "alert" : undefined} className="text-[10px] text-destructive">
              {problem ?? ""}
            </p>
            <p role={error && !problem ? "alert" : undefined} className="text-xs text-destructive">
              {problem ? "" : error}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy || Boolean(problem)}>
                <KeyRound className="h-4 w-4" />
                {busy ? "Setting…" : "Set password"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
