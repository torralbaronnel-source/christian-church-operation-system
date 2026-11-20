import { useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { AuthContext, authQuery } from "@/lib/auth-query";
import { ShieldCheck } from "lucide-react";
import { applyChurchTheme } from "@/lib/church-theme";
export function PortalSession({ children }: { children: ReactNode }) {
  const { data, isPending, error } = useQuery(authQuery);
  const navigate = useNavigate(); const pathname = useRouterState({ select: s => s.location.pathname });
  const section = useRouterState({ select: s => (s.location.search as { section?: string }).section ?? "overview" });
  useEffect(() => applyChurchTheme(data?.authenticated ? data.user.church : undefined), [data]);
  useEffect(() => { if (data && !data.authenticated && !data.developer) void navigate({ to: "/login", search: {} }); }, [data, navigate]);
  if (isPending) return <div className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground">Loading your church…</div>;
  if (error) return <div role="alert" className="grid min-h-screen place-items-center bg-background text-sm text-destructive">Could not verify your session. Please refresh.</div>;
  if (!data || (!data.authenticated && !data.developer)) return null;
  const resource = pathname.startsWith("/members") ? "membership" : pathname.startsWith("/ministries") ? "ministries" : pathname === "/" ? "dashboard" : pathname.slice(1).split("/")[0] ?? "dashboard";
  const denied = data.authenticated && !data.user.permissions[resource === "finance" ? `finance.${section}` : resource]?.["read"];
  return <AuthContext.Provider value={data}>{denied ? <div className="grid min-h-screen place-items-center bg-background p-6"><div className="text-center"><ShieldCheck className="mx-auto mb-3 h-6 w-6 text-muted-foreground" /><h1 className="text-lg font-semibold">Access restricted</h1><p className="mt-2 text-sm text-muted-foreground">Ask your church administrator for access to this page.</p><a href="/login" className="mt-4 block text-sm text-primary">Return to sign in</a></div></div> : children}</AuthContext.Provider>;
}