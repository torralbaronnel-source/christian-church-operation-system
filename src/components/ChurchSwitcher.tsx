import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Check, ChevronDown, LoaderCircle } from "lucide-react";
import { authRequest, myChurchesQuery } from "@/lib/auth-query";
import { continueSeatId, openedLine } from "@/lib/auth-directory";
import { Button } from "@/components/ui/button";

/**
 * The church switcher, for a person who belongs to more than one church.
 *
 * It is rendered only when the answer from the API holds two or more churches: one
 * church needs no menu at all, and a platform operator holds no tenant seat, so
 * neither ever sees a control that would do nothing.
 *
 * Switching never asks for the password again. The server re-reads the seat in the
 * other church and answers with a short-lived pass for that church's own address,
 * because a session cookie belongs to one host — the browser follows the pass and
 * the target church hands out its own first-party session there.
 */
export function ChurchSwitcher({ activeChurchId }: { activeChurchId: string }) {
  const { data } = useQuery(myChurchesQuery);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const memberships = data?.memberships ?? [];
  if (memberships.length < 2) return null;
  // "Continue where you were" points at the church this login opened most
  // recently — never at the one already open, which would go nowhere. The rule
  // lives in `auth-directory` so the Hub's card and this menu cannot disagree.
  const continueId = continueSeatId(memberships, activeChurchId);

  async function switchTo(churchId: string) {
    setError("");
    setBusy(churchId);
    try {
      const result = await authRequest<{ ok: boolean; targetUrl: string | null }>("switch-church", {
        method: "POST",
        body: JSON.stringify({ targetChurchId: churchId }),
      });
      // Already here: there is nowhere to go and nothing to claim.
      if (!result.targetUrl) {
        setOpen(false);
        setBusy("");
        return;
      }
      window.location.assign(result.targetUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not switch church.");
      setBusy("");
    }
  }

  return (
    <div className="relative px-2 pb-1">
      <Button
        variant="ghost"
        onClick={() => setOpen(value => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="h-8 w-full justify-between px-1.5 text-[11px] font-medium text-muted-foreground"
      >
        <span className="flex items-center gap-1.5"><ArrowLeftRight className="h-3.5 w-3.5" />Switch church</span>
        <ChevronDown className="h-3.5 w-3.5" />
      </Button>
      {open && (
        <div role="menu" className="absolute left-2 right-2 z-40 mt-1 rounded-md border border-border bg-card p-1 shadow-lg">
          <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Churches you belong to</p>
          {memberships.map(row => (
            <button
              key={row.churchId}
              role="menuitem"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void switchTo(row.churchId)}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-60"
            >
              <span className="grid h-5 w-5 shrink-0 place-items-center overflow-hidden rounded bg-muted">
                {row.logoUrl
                  ? <img src={row.logoUrl} alt="" className="h-5 w-5 object-contain" />
                  : <span className="text-[9px] font-semibold">{row.name.slice(0, 1).toUpperCase()}</span>}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1">
                  <span className="truncate font-medium text-foreground">{row.name}</span>
                  {row.isMother && <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-1 py-px text-[9px] font-medium text-primary">Mother</span>}
                  {row.churchId === continueId && <span className="shrink-0 rounded-full border border-border bg-muted px-1 py-px text-[9px] font-medium text-muted-foreground">Continue</span>}
                </span>
                <span className="block truncate text-[10px] text-muted-foreground">{row.roleTitle}</span>
                {row.lastOpenedAt && <span className="block truncate text-[10px] text-muted-foreground/80">{openedLine(row.lastOpenedAt)}</span>}
              </span>
              {busy === row.churchId
                ? <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" />
                : row.churchId === activeChurchId
                  ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  : null}
            </button>
          ))}
          {error && <p role="alert" className="px-2 py-1 text-[10px] text-destructive">{error}</p>}
          <p className="mt-0.5 border-t border-border px-2 pb-0.5 pt-1 text-[10px] leading-snug text-muted-foreground">Switching never asks for your password again.</p>
        </div>
      )}
    </div>
  );
}
