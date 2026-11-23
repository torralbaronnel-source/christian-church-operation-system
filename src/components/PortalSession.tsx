import { useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { AuthContext, authQuery } from "@/lib/auth-query";
import { ShieldCheck, PowerOff } from "lucide-react";
import { applyChurchTheme } from "@/lib/church-theme";
import { isModuleActive, PlatformSessionError } from "@/lib/auth-directory";
import { isDemoMode } from "@/lib/demo-church";
export function PortalSession({ children }: { children: ReactNode }) {
  const { data, isPending, error } = useQuery(authQuery);
  const navigate = useNavigate(); const pathname = useRouterState({ select: s => s.location.pathname });
  const section = useRouterState({ select: s => (s.location.search as { section?: string }).section ?? "overview" });
  const user = data?.authenticated ? data.user : undefined;
  // Demo mode lets a visitor with no account in, and only as far as the bundled demo
  // church: every portal write refuses the demo id, so nothing can reach the database.
  const demo = !data?.authenticated && isDemoMode();
  useEffect(() => applyChurchTheme(user?.church), [user]);
  useEffect(() => { if (error instanceof PlatformSessionError) void navigate({ to: "/dev" }); }, [error, navigate]);
  useEffect(() => { if (data && !data.authenticated && !data.developer && !demo) void navigate({ to: "/login", search: {} }); }, [data, demo, navigate]);
  if (isPending) return <div className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground">Loading your church…</div>;
  if (error) return <div role="alert" className="grid min-h-screen place-items-center bg-background text-sm text-destructive">Could not verify your session. Please refresh.</div>;
  if (!data || (!data.authenticated && !data.developer && !demo)) return null;
  // Older cached or incomplete responses must not reach the church shell.
  if (data.authenticated && (!user?.church || !user.permissions)) return <div role="alert" className="grid min-h-screen place-items-center bg-background text-sm text-destructive">Your church session is incomplete. Please sign in again.</div>;
  const resource = pathname.startsWith("/members") ? "membership" : pathname.startsWith("/ministries") ? "ministries" : pathname === "/" ? "dashboard" : pathname.slice(1).split("/")[0] ?? "dashboard";
  const denied = data.authenticated && !user?.permissions?.[resource === "finance" ? `finance.${section}` : resource]?.["read"];
  // A module the developer console left off is closed to every role, the
  // Platform Owner included, even when the address is typed directly.
  const moduleOff = data.authenticated && resource !== "dashboard" && !isModuleActive(user?.church, resource);
  return <AuthContext.Provider value={data}>{moduleOff ? <div className="grid min-h-screen place-items-center bg-background p-6"><div className="max-w-sm text-center"><PowerOff className="mx-auto mb-3 h-6 w-6 text-muted-foreground" /><h1 className="text-lg font-semibold">Module not activated</h1><p className="mt-2 text-sm text-muted-foreground">This module is not enabled for {user?.church.name}. Contact your platform administrator to activate it.</p><a href="/" className="mt-4 block text-sm text-primary">Back to dashboard</a></div></div> : denied ? <div className="grid min-h-screen place-items-center bg-background p-6"><div className="text-center"><ShieldCheck className="mx-auto mb-3 h-6 w-6 text-muted-foreground" /><h1 className="text-lg font-semibold">Access restricted</h1><p className="mt-2 text-sm text-muted-foreground">Ask your church administrator for access to this page.</p><a href="/login" className="mt-4 block text-sm text-primary">Return to sign in</a></div></div> : children}</AuthContext.Provider>;
}
