import { useEffect, useState } from "react";
import { Link2, Loader2, MailPlus } from "lucide-react";
import { checkLoginFn } from "@/features/access-provisioning/login-identity.functions";

/**
 * What will happen to the address typed in an admin field.
 *
 * The guardrail the console was missing: before an address is submitted, the
 * platform is asked whether it already signs in somewhere. An address that does
 * is linked to the new church — no second invitation, no second account. The
 * sentence is shown while typing, so nobody has to discover it from a report
 * afterwards.
 *
 * The check is debounced and its result is discarded when the address changes, so
 * a slow answer never labels the wrong address. A failure says so in plain words
 * instead of silently guessing.
 */
export function LoginEmailHint({ email }: { email: string }) {
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "checking" }
    | { kind: "link"; churches: string[]; platformUser: boolean; duplicates: number }
    | { kind: "new" }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  const trimmed = email.trim();
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed);

  useEffect(() => {
    if (!valid) {
      setState({ kind: "idle" });
      return;
    }
    let cancelled = false;
    setState({ kind: "checking" });
    const timer = setTimeout(() => {
      checkLoginFn({ data: { email: trimmed } })
        .then((answer) => {
          if (cancelled) return;
          if (answer.verdict === "link") {
            setState({
              kind: "link",
              churches: answer.churches,
              platformUser: answer.platformUser,
              duplicates: answer.duplicates,
            });
          } else {
            setState({ kind: "new" });
          }
        })
        .catch((failure: unknown) => {
          if (cancelled) return;
          setState({
            kind: "error",
            message: failure instanceof Error ? failure.message : "The check did not answer.",
          });
        });
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, valid]);

  if (state.kind === "idle") return null;

  if (state.kind === "checking") {
    return (
      <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
        Checking this address…
      </p>
    );
  }

  if (state.kind === "error") {
    return (
      <p className="mt-1 text-[11px] text-destructive">
        Could not check this address: {state.message}
      </p>
    );
  }

  if (state.kind === "link") {
    // A duplicate is never hidden behind an encouraging sentence: the operator is
    // told to repair it first, because linking now would keep two account rows.
    if (state.duplicates > 1) {
      return (
        <p className="mt-1 flex items-start gap-1 text-[11px] text-red-700 dark:text-red-300">
          <Link2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
          <span>
            This address already points at {state.duplicates} logins. Repair it in Logins before
            adding another church.
          </span>
        </p>
      );
    }
    const places: string[] = [];
    if (state.platformUser) places.push("the platform console");
    if (state.churches.length > 0) {
      places.push(state.churches.length === 1 ? "1 church" : `${state.churches.length} churches`);
    }
    const where = places.length > 0 ? ` It already opens ${places.join(" and ")}.` : "";
    return (
      <p className="mt-1 flex items-start gap-1 text-[11px] text-emerald-700 dark:text-emerald-300">
        <Link2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
        <span>
          One login, already in use.{where} It will be linked to this church — no second account,
          and the password stays as it is.
        </span>
      </p>
    );
  }

  return (
    <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
      <MailPlus className="h-3 w-3" aria-hidden />
      New address — one login will be created and the credentials mailed.
    </p>
  );
}
