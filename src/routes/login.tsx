import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Church, ArrowRight, Check, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CookiePreferences, CookiePreferencesLink, useCookiePreferencesDialog } from "@/components/legal/CookiePreferences";
import { authRequest, churchBrandQuery, clearSessionToken, setSessionToken } from "@/lib/auth-query";
import { applyChurchTheme } from "@/lib/church-theme";
import type { ChurchBrand, Membership } from "@/lib/auth-directory";
import { passwordStrength, validatePassword } from "@/features/access-provisioning/credential-directory";
import {
  resetFormProblem,
  resetRequestAcknowledgement,
} from "@/features/password-reset/password-reset-directory";

export const Route = createFileRoute("/login")({
  // Three things can be asked of this page: sign in, ask for a reset link
  // (`?forgot=1`), or set a new password from an emailed link (`?reset=<token>`).
  // Keeping all three here means one page to trust and no extra route to publish.
  validateSearch: z.object({
    church: z.string().max(120).optional(),
    reset: z.string().max(200).optional(),
    forgot: z.string().max(4).optional(),
  }),
  head: () => ({ meta: [{ title: "Sign in — CCOS Church Portal" }, { name: "description", content: "Sign in to your church's secure CCOS portal." }, { property: "og:title", content: "Sign in — CCOS Church Portal" }, { property: "og:description", content: "Secure church-specific access for your ministry team." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Login,
});

/** What `/api/auth/login` answers: a session, or the churches this identity may enter. */
type LoginAnswer =
  | { ok: true; token?: string }
  | { status: "requires_selection"; ticket: string; churches: Membership[] };

function Login() {
  const cookies = useCookiePreferencesDialog();
  const { church: slug, reset: resetToken, forgot } = Route.useSearch();
  const navigate = useNavigate();

  const { data: church, isPending, error: brandError } = useQuery({ ...churchBrandQuery(slug ?? ""), enabled: Boolean(slug) });
  // The lookup fails for two very different reasons, and pointing someone at
  // their church address while the network is down sends them hunting for a
  // problem they do not have. Only a real "no such church" says so.
  const lookupProblem = brandError ? churchLookupProblem(brandError) : "";
  const { data: domainChurch } = useQuery({ queryKey: ["domain-church"], queryFn: () => authRequest<ChurchBrand | null>("domain"), enabled: !slug, retry: false });
  // A church resolved from the visitor's own domain stays locked to it: the URL
  // is not rewritten with the slug and there is no way to switch church.
  const locked = !slug && Boolean(domainChurch);
  const activeChurch = slug ? church : (domainChurch ?? null);
  useEffect(() => applyChurchTheme(activeChurch ?? undefined), [activeChurch]);

  const mode = resetToken ? "reset" : forgot ? "forgot" : "signin";
  // A person arriving from their other church carries a short-lived pass in the
  // address fragment. It is traded here, on the target church's own address, for a
  // first-party session — the only host that can hand one out for this portal.
  const [claim, setClaim] = useState<"none" | "working" | "failed">("none");
  useEffect(() => {
    const hash = window.location.hash;
    const code = /^#switch=(.+)$/.exec(hash)?.[1];
    if (!code) return;
    setClaim("working");
    // Strip the pass before the call, so it does not linger in the history or on a
    // screen someone else may look at.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    authRequest<{ ok: boolean; token?: string }>("switch-redeem", { method: "POST", body: JSON.stringify({ code: decodeURIComponent(code) }) })
      .then(result => {
        if (result.token) setSessionToken(result.token);
        window.location.assign("/");
      })
      .catch(() => setClaim("failed"));
  }, []);

  return <main className="flex min-h-dvh flex-col bg-background">
    <header className="flex h-16 items-center justify-between border-b border-border px-6"><span className="flex items-center gap-2 text-sm font-semibold"><img src="/brand/ccos-mark.png" alt="" className="h-6 w-auto object-contain" />CCOS</span><span className="text-xs text-muted-foreground">Church portal</span></header>
    <div className="flex flex-1 items-center justify-center px-6 py-12"><div className="w-full max-w-sm">
      {activeChurch?.logoUrl ? <img src={activeChurch.logoUrl} alt={activeChurch.name} className="mb-6 h-14 w-14 object-contain" /> : <div className="mb-6 grid h-12 w-12 place-items-center rounded-lg border border-border bg-card text-primary"><Church className="h-6 w-6" /></div>}
      {claim === "working" && <p className="text-sm text-muted-foreground">Opening your church…</p>}
      {claim !== "working" && <>
        {claim === "failed" && <p role="alert" className="mb-4 text-xs text-destructive">That church switch expired. Sign in below.</p>}
        {mode === "signin" && <SignIn activeChurch={activeChurch} slug={slug} locked={locked} isPending={isPending} lookupProblem={lookupProblem} />}
        {mode === "forgot" && <ForgotLink church={activeChurch} slug={slug} isPending={isPending} />}
        {mode === "reset" && <NewPassword token={resetToken ?? ""} slug={slug} churchName={activeChurch?.name} />}
      </>}
    </div></div>
    <footer className="flex flex-wrap items-center justify-center gap-2 px-6 py-5 text-center text-[11px] text-muted-foreground">
      <span>Powered by CCOS · Christian Church Operation System</span>
      <span aria-hidden>·</span>
      <Link to="/terms" className="hover:text-foreground">Terms</Link>
      <span aria-hidden>·</span>
      <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
      <span aria-hidden>·</span>
      <CookiePreferencesLink onOpen={cookies.openDialog} />
    </footer>
    <CookiePreferences {...cookies.props} />
  </main>;
}

function SignIn({ activeChurch, slug, locked, isPending, lookupProblem }: {
  activeChurch: ChurchBrand | null | undefined;
  slug: string | undefined;
  locked: boolean;
  isPending: boolean;
  lookupProblem: string;
}) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [churchInput, setChurchInput] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [visible, setVisible] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  // Set when one login belongs to several churches: the password is already proved,
  // so the picker only chooses, it never asks for a credential again.
  const [selection, setSelection] = useState<{ ticket: string; churches: Membership[] } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    // A typed church address is still the shortest path: it opens that church's
    // branded sign-in before any password is sent.
    if (!activeChurch && churchInput.trim()) { void navigate({ to: "/login", search: { church: churchInput.trim().toLowerCase() } }); return; }
    setBusy(true);
    try {
      const result = await authRequest<LoginAnswer>("login", { method: "POST", body: JSON.stringify({ churchId: activeChurch?.id, email, password }) });
      if ("status" in result && result.status === "requires_selection") { setSelection({ ticket: result.ticket, churches: result.churches }); return; }
      if ("token" in result && result.token) setSessionToken(result.token); else clearSessionToken();
      cache.clear(); window.location.assign("/");
    }
    catch (err) { setError(err instanceof Error ? err.message : "Could not sign in."); setPassword(""); }
    finally { setBusy(false); }
  }

  async function choose(churchId: string) {
    if (!selection) return;
    setError(""); setBusy(true);
    try {
      const result = await authRequest<{ status: string; redirectUrl: string }>("select-church", { method: "POST", body: JSON.stringify({ ticket: selection.ticket, churchId }) });
      // The chosen church hands out its own session on its own address, so the
      // browser follows the pass there instead of being signed in on this host.
      window.location.assign(result.redirectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open that church.");
      setBusy(false);
    }
  }

  if (selection) return <>
    <p className="mb-2 text-xs font-medium text-muted-foreground">Choose a church</p>
    <h1 className="text-2xl font-semibold text-foreground">Which church today?</h1>
    <p className="mt-2 text-xs text-muted-foreground">Your login belongs to {selection.churches.length} churches. Pick the one to open — you can switch later without signing in again.</p>
    <ul className="mt-6 space-y-2">
      {selection.churches.map(row => <li key={row.churchId}>
        <button type="button" onClick={() => void choose(row.churchId)} disabled={busy} className="flex w-full items-center gap-3 rounded-md border border-border bg-card p-3 text-left transition hover:border-primary disabled:opacity-60">
          {row.logoUrl
            ? <img src={row.logoUrl} alt="" className="h-9 w-9 shrink-0 object-contain" />
            : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-muted text-[11px] font-semibold">{row.name.slice(0, 2).toUpperCase()}</span>}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">{row.name}</span>
            <span className="block truncate text-[11px] text-muted-foreground">{row.roleTitle}</span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      </li>)}
    </ul>
    {error && <p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
    <Button variant="link" onClick={() => { setSelection(null); setError(""); }} className="mt-4 px-0 text-xs text-muted-foreground">Use a different account</Button>
  </>;

  return <>
    <p className="mb-2 text-xs font-medium text-muted-foreground">{activeChurch ? "Welcome back" : "Your church community"}</p><h1 className="text-2xl font-semibold text-foreground">{activeChurch?.name ?? "Sign in to your church"}</h1>
    <form onSubmit={submit} className="mt-8 space-y-5">
      {!activeChurch && <div><label htmlFor="church-slug" className="text-xs font-medium">Church address <span className="font-normal text-muted-foreground">(optional)</span></label><Input id="church-slug" value={churchInput} onChange={e => setChurchInput(e.target.value)} placeholder="your-church" autoComplete="organization" className="mt-2 h-11" /><p className="mt-1 text-[11px] text-muted-foreground">Leave it empty and we will find the churches your login belongs to.</p></div>}
      {slug && isPending && <p className="text-xs text-muted-foreground">Finding your church…</p>}
      {lookupProblem && <p role="alert" className="text-xs text-destructive">{lookupProblem}</p>}
      <div><label htmlFor="login-email" className="text-xs font-medium">Email address</label><Input id="login-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" required className="mt-2 h-11" /></div><div><label htmlFor="login-password" className="text-xs font-medium">Password</label><div className="relative mt-2"><Input id="login-password" type={visible ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required className="h-11 pr-11" /><Button type="button" variant="ghost" size="icon" onClick={() => setVisible(v => !v)} aria-label={visible ? "Hide password" : "Show password"} title={visible ? "Hide password" : "Show password"} className="absolute right-1 top-1 h-9 w-9">{visible ? <EyeOff /> : <Eye />}</Button></div></div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <Button type="submit" disabled={busy || Boolean(slug && isPending)} className="h-11 w-full">{busy ? <LoaderCircle className="animate-spin" /> : null}{activeChurch ? "Sign in" : "Continue"}<ArrowRight className="ml-auto h-4 w-4" /></Button>
    </form>
    {/* Only a known church can send a reset link, because a link belongs to one
        church's account. Asking from the address form would have nothing to send to. */}
    {activeChurch && <Link to="/login" search={{ church: slug, forgot: "1" }} className="mt-3 block text-center text-xs text-muted-foreground hover:text-foreground">Forgot your password?</Link>}
    {activeChurch && !locked && <Button variant="link" onClick={() => { setChurchInput(""); setError(""); void navigate({ to: "/login", search: {} }); }} className="mt-4 px-0 text-xs text-muted-foreground">Not your church?</Button>}
  </>;
}

function ForgotLink({ church, slug, isPending }: { church: ChurchBrand | null | undefined; slug: string | undefined; isPending: boolean }) {
  const [email, setEmail] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!church) return;
    setBusy(true);
    try {
      const result = await authRequest<{ ok: boolean; message?: string }>("forgot-password", { method: "POST", body: JSON.stringify({ churchId: church.id, email }) });
      setNotice(result.message ?? resetRequestAcknowledgement());
    } catch (err) { setError(err instanceof Error ? err.message : "Could not send the link. Try again."); }
    finally { setBusy(false); }
  }

  return <>
    <p className="mb-2 text-xs font-medium text-muted-foreground">Password help</p>
    <h1 className="text-2xl font-semibold text-foreground">{church?.name ?? "Reset your password"}</h1>
    <p className="mt-2 text-xs text-muted-foreground">Enter your email and we will send a link that lets you choose a new password. The link works once and lasts 15 minutes.</p>
    {slug && isPending && <p className="mt-4 text-xs text-muted-foreground">Finding your church…</p>}
    {!church && !isPending && <p className="mt-4 text-xs text-destructive">Open your church's own address first, then choose “Forgot your password?”.</p>}
    {notice
      ? <div className="mt-6 flex gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300"><Check className="mt-0.5 h-4 w-4 shrink-0" /><span role="status">{notice}</span></div>
      : <form onSubmit={submit} className="mt-6 space-y-5">
          <div><label htmlFor="forgot-email" className="text-xs font-medium">Email address</label><Input id="forgot-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" required disabled={!church} className="mt-2 h-11" /></div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <Button type="submit" disabled={busy || !church} className="h-11 w-full">{busy ? <LoaderCircle className="animate-spin" /> : null}Send the link</Button>
        </form>}
    <Link to="/login" search={{ church: slug }} className="mt-4 block text-center text-xs text-muted-foreground hover:text-foreground">Back to sign in</Link>
  </>;
}

function NewPassword({ token, slug, churchName }: { token: string; slug: string | undefined; churchName: string | undefined }) {
  const [password, setPassword] = useState(""); const [confirm, setConfirm] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [done, setDone] = useState("");
  const strength = passwordStrength(password);
  const matches = password.length > 0 && password === confirm;

  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    const problem = resetFormProblem({ password, confirm, ruleProblem: validatePassword(password) });
    if (problem) { setError(problem); return; }
    setBusy(true);
    try {
      const result = await authRequest<{ ok: boolean; message?: string }>("reset-password", { method: "POST", body: JSON.stringify({ token, newPassword: password }) });
      setDone(result.message ?? "Password updated. You can sign in now.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not set the new password. Try again."); }
    finally { setBusy(false); }
  }

  return <>
    <p className="mb-2 text-xs font-medium text-muted-foreground">{churchName ?? "Your church"}</p>
    <h1 className="text-2xl font-semibold text-foreground">Choose a new password</h1>
    {done
      ? <>
          <div className="mt-6 flex gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300"><Check className="mt-0.5 h-4 w-4 shrink-0" /><span role="status">{done}</span></div>
          <Link to="/login" search={{ church: slug }} className="mt-6 flex h-11 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground">Go to sign in</Link>
        </>
      : <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="reset-password" className="text-xs font-medium">New password</label>
            <div className="relative mt-2">
              <Input id="reset-password" type={visible ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" required className="h-11 pr-11" />
              <Button type="button" variant="ghost" size="icon" onClick={() => setVisible(v => !v)} aria-label={visible ? "Hide password" : "Show password"} title={visible ? "Hide password" : "Show password"} className="absolute right-1 top-1 h-9 w-9">{visible ? <EyeOff /> : <Eye />}</Button>
            </div>
          </div>
          {/* The same four rules the settings screen uses, so a password that is
              accepted here is accepted there too. */}
          <div className="space-y-2">
            <div className="flex gap-1" aria-hidden>
              {[0, 1, 2, 3].map(index => <span key={index} className={`h-1 flex-1 rounded-full ${index < meterFilled(strength.tier) ? meterColour(strength.tier) : "bg-muted"}`} />)}
            </div>
            <p className="text-[11px] text-muted-foreground" aria-live="polite">{password ? `${strength.label} · ${strength.score}/100` : "At least 8 characters, with upper and lower case, a number and a symbol."}</p>
            <ul className="grid gap-1">
              {strength.checks.map(check => <li key={check.key} className={`flex items-center gap-1.5 text-[11px] ${check.met ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>{check.met ? <Check className="h-3 w-3" /> : <span className="h-3 w-3" aria-hidden />}{check.label}</li>)}
            </ul>
          </div>
          <div>
            <label htmlFor="reset-confirm" className="text-xs font-medium">Confirm new password</label>
            <Input id="reset-confirm" type={visible ? "text" : "password"} value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" required className="mt-2 h-11" />
            {matches && <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400"><Check className="h-3 w-3" />The two passwords match.</p>}
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <Button type="submit" disabled={busy} className="h-11 w-full">{busy ? <LoaderCircle className="animate-spin" /> : null}Save the new password</Button>
        </form>}
  </>;
}

/** How many of the four bars are lit for a tier. */
function meterFilled(tier: ReturnType<typeof passwordStrength>["tier"]): number {
  return tier === "strong" ? 4 : tier === "good" ? 3 : tier === "fair" ? 2 : tier === "weak" ? 1 : 0;
}

function meterColour(tier: ReturnType<typeof passwordStrength>["tier"]): string {
  return tier === "strong" ? "bg-emerald-500" : tier === "good" ? "bg-sky-500" : tier === "fair" ? "bg-amber-500" : "bg-destructive";
}

/** The sentence to show when a church's details cannot be loaded. */
function churchLookupProblem(error: Error): string {
  return /church not found/i.test(error.message)
    ? "Church not found. Check your church address."
    : error.message;
}
