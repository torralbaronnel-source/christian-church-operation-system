import { z } from "zod";
import { createFileRoute, Link } from "@tanstack/react-router";
import { KeyRound, ShieldCheck, Users } from "lucide-react";
import { PageHeader } from "@/components/AppShell";
import { MobileSectionNav, mobileSectionNavItemClass } from "@/components/MobileSectionNav";
import { useActiveChurch } from "@/lib/active-church";
import { AccessWorkspace } from "@/features/permissions/AccessWorkspace";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// The view picked in the sidebar under User Management lives in the URL, so a
// shared link or the back button brings the same view back. An unknown value
// falls back to the default `users` view instead of an empty screen.
const searchSchema = z.object({
  tab: z.enum(["users", "roles", "permissions"]).optional().catch(undefined),
});

const headings = {
  users: {
    title: "User Management · Users",
    subtitle: "Church portal access, active logins, and credential handover slips.",
  },
  roles: {
    title: "User Management · Roles",
    subtitle: "Church roles, ministry titles, and departmental permission baselines.",
  },
  permissions: {
    title: "User Management · Permissions Directory",
    subtitle: "Granular capability breakdown and system module access matrix.",
  },
} as const;

const mobileSections = [
  { id: "users", label: "Users", icon: Users },
  { id: "roles", label: "Roles", icon: ShieldCheck },
  { id: "permissions", label: "Permissions", icon: KeyRound },
] as const;

export const Route = createFileRoute("/users-roles")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "User Management — Church OS" },
      { name: "description", content: "Church portal access, custom roles, and granular permissions." },
      { property: "og:title", content: "User Management — Church OS" },
      { property: "og:description", content: "Manage role defaults and micro-level user permissions for your church." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const { tab: raw } = Route.useSearch();
  const tab = raw ?? "users";
  const heading = headings[tab];
  const { churches, churchId, selectChurch, loading } = useActiveChurch();
  return (
    <>
      <PageHeader title={heading.title} subtitle={heading.subtitle}>
        {churches.length > 1 && (
          <Select value={churchId ?? ""} onValueChange={selectChurch}>
            <SelectTrigger aria-label="Select church" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {churches.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </PageHeader>
      <MobileSectionNav label="User management sections" activeId={tab}>
        {mobileSections.map((entry) => (
          <Link
            key={entry.id}
            to="/users-roles"
            search={(previous) => ({ ...previous, tab: entry.id === "users" ? undefined : entry.id })}
            resetScroll={false}
            activeOptions={{ exact: true, includeSearch: true }}
            aria-current={tab === entry.id ? "page" : "false"}
            className={mobileSectionNavItemClass(tab === entry.id)}
          >
            <entry.icon className="h-4 w-4 shrink-0" />
            {entry.label}
          </Link>
        ))}
      </MobileSectionNav>
      {loading ? (
        <p className="text-xs text-muted-foreground">Loading churches…</p>
      ) : churchId ? (
        // Keyed by view as well as church, so switching view remounts the
        // workspace and no role editor from the other view stays open.
        <AccessWorkspace key={`${churchId}-${tab}`} churchId={churchId} activeTab={tab} />
      ) : (
        <p className="text-sm text-muted-foreground">Create a church from the developer console first.</p>
      )}
    </>
  );
}
