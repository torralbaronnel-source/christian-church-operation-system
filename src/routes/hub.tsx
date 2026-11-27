import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Church, LoaderCircle } from "lucide-react";
import { authRequest, clearHubTicket, getHubTicket, hubSeatsQuery, type HubSeat } from "@/lib/auth-query";
import { continueSeatId, openedLine } from "@/lib/auth-directory";

export const Route = createFileRoute("/hub")({
  head: () => ({
    meta: [
      { title: "Choose a church — CCOS" },
      { name: "description", content: "Choose which church to open with your login." },
      // A page that only means something during a five-minute sign-in is no use
      // in a search result, and it lists a person's churches.
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Hub,
});

/**
 * The Church Hub: the lobby between a password and a church portal.
 *
 * It holds no session. It spends the sign-in ticket on a seat list, and hands the
 * chosen church over as a short-lived pass so that church's own address can claim
 * its own cookie. That is why picking a church here never leaves this host signed
 * in to two churches at once.
 */
function Hub() {
  // Read once: the ticket lives five minutes on the server, so re-reading it in a
  // render loop could only ever return the same one.
  const [ticket] = useState(() => getHubTicket() ?? "");
  const [opening, setOpening] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const { data, error, isPending } = useQuery({ ...hubSeatsQuery(ticket), enabled: Boolean(ticket) });
  const seats = data?.churches ?? [];
  // The church this login was in most recently, marked "Continue" on its card.
  // Nothing is open on this host, so no seat is excluded.
  const continueId = continueSeatId(seats);
  // One seat has nothing to choose, so it goes straight through. The guard keeps
  // a re-render from spending the ticket twice.
  const wentAlready = useRef(false);

  async function open(churchId: string, name: string) {
    if (busy) return;
    setProblem(""); setOpening(name); setBusy(true);
    try {
      const result = await authRequest<{ status: string; redirectUrl: string }>("select-church", {
        method: "POST",
        body: JSON.stringify({ ticket, churchId }),
      });
      // The chosen church hands out its own session on its own address, so the
      // browser follows the pass there instead of being signed in on this host.
      clearHubTicket();
      window.location.assign(result.redirectUrl);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not open that church.");
      setOpening(""); setBusy(false);
    }
  }

  useEffect(() => {
    if (wentAlready.current || seats.length !== 1) return;
    wentAlready.current = true;
    void open(seats[0]!.churchId, seats[0]!.name);
    // `open` closes over the ticket and the busy flag, both stable for this visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seats]);

  const failure = problem || (error instanceof Error ? error.message : error ? "Could not load your churches." : "");

  return <main className="flex min-h-dvh flex-col bg-background">
    <header className="flex h-16 items-center justify-between border-b border-border px-6">
      <span className="flex items-center gap-2 text-sm font-semibold"><img src="/brand/coss-mark.png" alt="" className="h-6 w-auto object-contain" />COSS</span>
      <span className="text-xs text-muted-foreground">Church Hub</span>
    </header>

    <div className="flex flex-1 items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 grid h-12 w-12 place-items-center rounded-lg border border-border bg-card text-primary"><Church className="h-6 w-6" /></div>
        <h1 className="text-2xl font-semibold text-foreground">Choose a church</h1>
        <p className="mt-2 text-xs text-muted-foreground">{subtitle({ ticket, isPending, count: seats.length, opening })}</p>

        {failure && <p role="alert" className="mt-6 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">{failure}</p>}

        {!ticket
          ? <Link to="/login" className="mt-6 flex h-11 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground">Sign in again</Link>
          : isPending
            ? <ul className="mt-6 space-y-2" aria-hidden>{[0, 1].map(row => <li key={row} className="portal-bone h-[74px] rounded-xl border border-border bg-card" />)}</ul>
            : opening
              ? <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Opening {opening}…</p>
              : <>
                  {seats.length > 0 && <ul className="mt-6 space-y-2">
                    {seats.map((seat, index) => <li key={seat.churchId} style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}>
                      <button
                        type="button"
                        onClick={() => void open(seat.churchId, seat.name)}
                        disabled={busy}
                        className="hub-card group flex w-full items-center gap-3 rounded-xl border border-border bg-card p-4 text-left hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-80"
                      >
                        {seat.logoUrl
                          ? <img src={seat.logoUrl} alt="" className="h-11 w-11 shrink-0 rounded-lg object-contain" />
                          : <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-muted text-xs font-semibold text-foreground">{monogram(seat.name)}</span>}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-foreground">{seat.name}</span>
                            {seat.isMother && <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">Mother church</span>}
                            {seat.churchId === continueId && <span className="shrink-0 rounded-full border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">Continue</span>}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{seat.roleTitle}</span>
                          <span className="mt-1 block truncate text-[11px] text-muted-foreground">{addressLine(seat)}</span>
                        </span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </button>
                    </li>)}
                  </ul>}
                  {error && <Link to="/login" className="mt-6 flex h-11 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground">Sign in again</Link>}
                  {!error && seats.length === 0 && <Link to="/login" className="mt-6 flex h-11 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground">Sign in again</Link>}
                </>}
      </div>
    </div>

    <footer className="flex flex-wrap items-center justify-center gap-2 px-6 py-5 text-center text-[11px] text-muted-foreground">
      <span>Powered by CCOS · Christian Church Operation System</span>
      <span aria-hidden>·</span>
      <Link to="/terms" className="hover:text-foreground">Terms</Link>
      <span aria-hidden>·</span>
      <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
    </footer>
  </main>;
}

/** The one sentence under the heading, chosen so it never states a guess. */
function subtitle({ ticket, isPending, count, opening }: { ticket: string; isPending: boolean; count: number; opening: string }) {
  if (!ticket) return "That sign-in expired. Enter your email and password again.";
  if (opening) return "Taking you there now.";
  if (isPending) return "Reading the churches your login opens.";
  if (count === 1) return "Your login opens one church. Taking you there.";
  return `Your login opens ${count} churches. Pick the one to open — you can switch later without signing in again.`;
}

/** Two letters for a church with no logo: the first letter of its first two words. */
function monogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0]![0] ?? ""}${words[1]![0] ?? ""}` : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase() || "CH";
}

/** "Opened yesterday · yesteam.coss.life" — the address is always worth knowing. */
function addressLine(seat: HubSeat): string {
  // `domain` is nullable on a church that has neither a slug address nor a custom
  // one, so the line degrades to whichever of the two facts exists.
  const opened = openedLine(seat.lastOpenedAt);
  const domain = seat.domain ?? "";
  return opened && domain ? `${opened} · ${domain}` : opened || domain;
}
