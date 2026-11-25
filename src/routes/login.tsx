import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Church, ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CookiePreferences, CookiePreferencesLink, useCookiePreferencesDialog } from "@/components/legal/CookiePreferences";
import { authRequest, churchBrandQuery, clearSessionToken, setSessionToken } from "@/lib/auth-query";
import { applyChurchTheme } from "@/lib/church-theme";
import type { ChurchBrand } from "@/lib/auth-directory";

export const Route = createFileRoute("/login")({
  validateSearch: z.object({ church: z.string().max(120).optional() }),
  head: () => ({ meta: [{ title: "Sign in — CCOS Church Portal" }, { name: "description", content: "Sign in to your church's secure CCOS portal." }, { property: "og:title", content: "Sign in — CCOS Church Portal" }, { property: "og:description", content: "Secure church-specific access for your ministry team." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Login,
});
function Login() {
  const cookies = useCookiePreferencesDialog();
  const { church: slug } = Route.useSearch(); const navigate = useNavigate(); const cache = useQueryClient();
  const [churchInput, setChurchInput] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [visible, setVisible] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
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
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!activeChurch) { if (churchInput.trim()) void navigate({ to: "/login", search: { church: churchInput.trim().toLowerCase() } }); return; }
    setBusy(true);
    try { const result = await authRequest<{ ok: boolean; token?: string }>("login", { method: "POST", body: JSON.stringify({ churchId: activeChurch.id, email, password }) }); if (result.token) setSessionToken(result.token); else clearSessionToken(); cache.clear(); window.location.assign("/"); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not sign in."); setPassword(""); }
    finally { setBusy(false); }
  }
  return <main className="flex min-h-dvh flex-col bg-background">
    <header className="flex h-16 items-center justify-between border-b border-border px-6"><span className="flex items-center gap-2 text-sm font-semibold"><img src="/brand/ccos-mark.png" alt="" className="h-6 w-auto object-contain" />CCOS</span><span className="text-xs text-muted-foreground">Church portal</span></header>
    <div className="flex flex-1 items-center justify-center px-6 py-12"><div className="w-full max-w-sm">
      {activeChurch?.logoUrl ? <img src={activeChurch.logoUrl} alt={activeChurch.name} className="mb-6 h-14 w-14 object-contain" /> : <div className="mb-6 grid h-12 w-12 place-items-center rounded-lg border border-border bg-card text-primary"><Church className="h-6 w-6" /></div>}
      <p className="mb-2 text-xs font-medium text-muted-foreground">{activeChurch ? "Welcome back" : "Your church community"}</p><h1 className="text-2xl font-semibold text-foreground">{activeChurch?.name ?? "Sign in to your church"}</h1>
      <form onSubmit={submit} className="mt-8 space-y-5">
        {!activeChurch && <div><label htmlFor="church-slug" className="text-xs font-medium">Church address</label><Input id="church-slug" value={churchInput} onChange={e => setChurchInput(e.target.value)} placeholder="your-church" autoComplete="organization" required className="mt-2 h-11" /></div>}
        {slug && isPending && <p className="text-xs text-muted-foreground">Finding your church…</p>}
        {lookupProblem && <p role="alert" className="text-xs text-destructive">{lookupProblem}</p>}
        {activeChurch && <><div><label htmlFor="login-email" className="text-xs font-medium">Email address</label><Input id="login-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" required className="mt-2 h-11" /></div><div><label htmlFor="login-password" className="text-xs font-medium">Password</label><div className="relative mt-2"><Input id="login-password" type={visible ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required className="h-11 pr-11" /><Button type="button" variant="ghost" size="icon" onClick={() => setVisible(v => !v)} aria-label={visible ? "Hide password" : "Show password"} title={visible ? "Hide password" : "Show password"} className="absolute right-1 top-1 h-9 w-9">{visible ? <EyeOff /> : <Eye />}</Button></div></div></>}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <Button type="submit" disabled={busy || Boolean(slug && isPending)} className="h-11 w-full">{busy ? <LoaderCircle className="animate-spin" /> : null}{activeChurch ? "Sign in" : "Continue"}<ArrowRight className="ml-auto h-4 w-4" /></Button>
      </form>
      {activeChurch && !locked && <Button variant="link" onClick={() => { setChurchInput(""); setError(""); void navigate({ to: "/login", search: {} }); }} className="mt-4 px-0 text-xs text-muted-foreground">Not your church?</Button>}
    </div></div><footer className="flex flex-wrap items-center justify-center gap-2 px-6 py-5 text-center text-[11px] text-muted-foreground">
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

/** The sentence to show when a church's details cannot be loaded. */
function churchLookupProblem(error: Error): string {
  return /church not found/i.test(error.message)
    ? "Church not found. Check your church address."
    : error.message;
}