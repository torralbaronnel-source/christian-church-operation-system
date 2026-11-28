import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Loader2, Search, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { UnlinkedMember } from "./provisioning.server";
import {
  credentialSlipText,
  generateTempPassword,
  passwordToProvision,
  validatePassword,
  type CredentialSlip,
} from "./credential-directory";
import { grantableRoleOptions, initialRoleSlug } from "./role-options";
import { listUnlinkedMembersFn, provisionMemberAccessFn } from "./provisioning.functions";

const fieldClass =
  "h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring";

/**
 * Grants a CRM member a portal account and shows the credential slip.
 *
 * The dialog never touches WorkOS: it posts to the worker, which owns the
 * identity vault. The generated password on screen is a preview only — the
 * worker makes the one it hands over, so nothing weak typed here can reach
 * WorkOS by accident.
 */
export function ProvisionMemberDialog({
  churchId,
  roles,
  open,
  onOpenChange,
}: {
  churchId: string;
  /** This church's own roles, including the ones it created itself. */
  roles: readonly { slug: string; name: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [members, setMembers] = useState<UnlinkedMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<UnlinkedMember | null>(null);
  const [email, setEmail] = useState("");
  // The roles this church really has — its own included — never a fixed list.
  const roleOptions = useMemo(() => grantableRoleOptions(roles), [roles]);
  const [roleSlug, setRoleSlug] = useState(() => initialRoleSlug(grantableRoleOptions(roles)));
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"auto" | "custom">("auto");
  const [password, setPassword] = useState(() => generateTempPassword());
  // Off until the operator asks for it. A person who already signs in somewhere
  // keeps the password their own church gave them; replacing it is a decision,
  // never a side effect of seating them here.
  const [resetExisting, setResetExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slip, setSlip] = useState<CredentialSlip | null>(null);
  const [copied, setCopied] = useState(false);

  // Roles can arrive after the dialog mounts, and a chosen role can vanish if the
  // church edits its roles meanwhile. Either way the picker must land on a role
  // that exists, so the form never posts a slug this church cannot hand out.
  useEffect(() => {
    if (roleOptions.length === 0) return;
    if (roleOptions.some((role) => role.slug === roleSlug)) return;
    setRoleSlug(initialRoleSlug(roleOptions));
  }, [roleOptions, roleSlug]);

  // Debounced search: a four-letter name should not fire a request per key.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    const timer = setTimeout(() => {
      listUnlinkedMembersFn({ churchId, query })
        .then((rows) => {
          if (alive) setMembers(rows);
        })
        .catch((err: unknown) => {
          if (alive)
            setError(err instanceof Error ? err.message : "Could not load the church CRM.");
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [churchId, open, query]);

  function reset() {
    setSelected(null);
    setEmail("");
    setRoleSlug("member");
    setTitle("");
    setMode("auto");
    setPassword(generateTempPassword());
    setResetExisting(false);
    setError("");
    setSlip(null);
    setCopied(false);
    setQuery("");
  }

  // One address is one login everywhere. So a member who already signs in keeps
  // that password unless the operator turns the reset on deliberately — offering
  // a password that would never be used is what made this screen look like it
  // was about to change a login it left alone.
  const replacesPassword = !selected?.hasLogin || resetExisting;
  const passwordProblem =
    replacesPassword && mode === "custom" ? validatePassword(password) : null;
  const loginEmail = (email || selected?.email || "").trim();
  const canSubmit = Boolean(selected) && Boolean(loginEmail) && !busy && !passwordProblem;

  async function submit() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      const result = await provisionMemberAccessFn({
        churchId,
        memberId: selected.id,
        email: loginEmail,
        // What gets posted is decided by one rule, so the screen and the worker
        // cannot disagree about whether a password is being set.
        password: passwordToProvision({
          hasLogin: selected.hasLogin,
          resetExisting,
          mode,
          typed: password,
        }),
        roleSlug,
        title: title.trim() || null,
      });
      setSlip(result.credentials);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not give this member access.");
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
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-lg p-0">
        <DialogHeader className="border-b px-4 py-4 pr-12 text-left">
          <DialogTitle className="text-base">
            {slip ? "Portal access credential slip" : "Give a member portal access"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {slip
              ? "Hand these login details over to the member. Nothing was emailed to them."
              : "Pick an active member from your church CRM, set their login and role, and the account is ready at once."}
          </DialogDescription>
        </DialogHeader>

        {slip ? (
          <div className="space-y-4 overflow-y-auto p-4">
            <div className="rounded-md border bg-muted/30 p-3 text-xs">
              <p className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {slip.churchName}
              </p>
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
                  Password
                </dt>
                {/* A person already signing in to another church keeps the password
                    they know; showing an empty box would look like a broken slip. */}
                {slip.passwordSet
                  ? <dd className="break-all font-mono text-[11px]">{slip.password}</dd>
                  : <dd className="text-[11px]">Unchanged — they keep the password they already use.</dd>}
                <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">Role</dt>
                <dd className="text-[11px]">{slip.roleName}</dd>
              </dl>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Tip: press copy, then paste it straight into SMS, Viber or Messenger. Ask the member
              to change the password in Settings after their first sign-in.
            </p>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={reset}>
                Provision another
              </Button>
              <Button type="button" size="sm" onClick={() => void copySlip()}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? "Copied" : "Copy all to clipboard"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 overflow-y-auto p-4">
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                Church member
              </span>
              <span className="relative block">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Search church members"
                  className={`${fieldClass} pl-7`}
                  placeholder="Search name or member number…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </span>
            </label>

            <div className="max-h-44 divide-y overflow-y-auto rounded-md border bg-card">
              {loading && (
                <p className="flex items-center gap-1.5 px-3 py-3 text-[11px] text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching the church roll…
                </p>
              )}
              {!loading && !members.length && (
                <p className="px-3 py-3 text-[11px] text-muted-foreground">
                  No member without a portal account matches that search.
                </p>
              )}
              {!loading &&
                members.map((member) => {
                  const active = selected?.id === member.id;
                  return (
                    <button
                      key={member.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelected(member);
                        setEmail(member.email ?? "");
                        setTitle("");
                        setResetExisting(false);
                      }}
                      className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-muted ${active ? "bg-muted" : ""}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{member.fullName}</span>
                        <span className="block truncate text-[10px] text-muted-foreground">
                          {member.permanentMemberNo} · {member.email ?? "no email on file"}
                          {member.fromDaughter && member.churchName
                            ? ` · ${member.churchName}`
                            : ""}
                        </span>
                      </span>
                      {active && <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-primary" />}
                    </button>
                  );
                })}
            </div>

            {selected && (
              <>
                {selected.fromDaughter && (
                  <p className="rounded-md border border-dashed bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                    {selected.fullName} stays a member of {selected.churchName ?? "another church"} —
                    this roll is shared, and nothing about that membership changes. What you grant
                    here is a seat inside this church, with the role you pick.
                  </p>
                )}

                {/* A login that already exists is not a password to hand out. The
                    password box used to sit here offering a fresh one that the
                    worker then ignored, which read as though the screen was about
                    to change a login it never touched. The reset is now a decision
                    the operator makes in the open, with the cost named. */}
                {selected.hasLogin && (
                  <div className="space-y-1.5 rounded-md border bg-muted/40 px-3 py-2 text-[11px]">
                    <p>
                      <span className="font-medium">{selected.fullName}</span> already signs in
                      {selected.signsInAt ? ` at ${selected.signsInAt}` : ""} with this address.
                      That password keeps working and opens this church too — nothing here changes
                      it.
                    </p>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={resetExisting}
                        onChange={(event) => setResetExisting(event.target.checked)}
                      />
                      Reset their password instead
                    </label>
                    {resetExisting && (
                      <p role="alert" className="text-destructive">
                        This replaces the password they use
                        {selected.signsInAt ? ` at ${selected.signsInAt}` : ""} as well. One password
                        opens every church they hold, so tell them before you do it.
                      </p>
                    )}
                  </div>
                )}
                <label className="block space-y-1 text-xs">
                  <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    Member email (their login)
                  </span>
                  <Input
                    aria-label="Member email"
                    className={fieldClass}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="brother.john@example.com"
                  />
                  <span className="block text-[10px] text-muted-foreground">
                    This also saves the address on the CRM record.
                  </span>
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1 text-xs">
                    <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      Church role
                    </span>
                    <select
                      aria-label="Assigned church role"
                      className={`${fieldClass} w-full`}
                      value={roleSlug}
                      onChange={(event) => setRoleSlug(event.target.value)}
                    >
                      {roleOptions.map((role) => (
                        <option key={role.slug} value={role.slug}>
                          {role.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      Official title
                    </span>
                    <Input
                      aria-label="Official title"
                      className={fieldClass}
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      placeholder="Bro., Sis., Elder"
                    />
                  </label>
                </div>

                {replacesPassword && (
                  <fieldset className="space-y-2 rounded-md border p-2">
                    <legend className="px-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      Password
                    </legend>
                    <div className="flex flex-wrap gap-3 text-[11px]">
                      <label className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name="password-mode"
                          checked={mode === "auto"}
                          onChange={() => setMode("auto")}
                        />
                        Generate a secure password
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name="password-mode"
                          checked={mode === "custom"}
                          onChange={() => setMode("custom")}
                        />
                        Set a custom password
                      </label>
                    </div>
                    {mode === "auto" ? (
                      <p className="rounded-md border bg-muted/40 px-2 py-1.5 font-mono text-[11px]">
                        {password}
                      </p>
                    ) : (
                      <>
                        <Input
                          aria-label="Custom password"
                          className={fieldClass}
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          placeholder="At least 8 characters"
                        />
                        <p
                          role={passwordProblem ? "alert" : undefined}
                          className="text-[10px] text-destructive"
                        >
                          {passwordProblem ?? ""}
                        </p>
                      </>
                    )}
                  </fieldset>
                )}
              </>
            )}

            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
          </div>
        )}

        {!slip && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/30 px-4 py-3">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={!canSubmit} onClick={() => void submit()}>
              {busy ? "Activating…" : "Activate portal access"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
