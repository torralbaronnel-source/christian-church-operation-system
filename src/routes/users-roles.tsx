import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/AppShell";
import { useActiveChurch } from "@/lib/active-church";
import { AccessWorkspace } from "@/features/permissions/AccessWorkspace";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/users-roles")({
  head: () => ({ meta: [
    { title: "User Management — Church OS" },
    { name: "description", content: "Church portal access, custom roles, and granular permissions." },
    { property: "og:title", content: "User Management — Church OS" },
    { property: "og:description", content: "Manage role defaults and micro-level user permissions for your church." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Page,
});
function Page() {
  const { churches, churchId, selectChurch, loading } = useActiveChurch();
  return <>
    <PageHeader title="User Management" subtitle="Church portal access, custom roles, and granular permissions">
      {churches.length > 1 && <Select value={churchId ?? ""} onValueChange={selectChurch}><SelectTrigger aria-label="Select church" className="w-48"><SelectValue /></SelectTrigger><SelectContent>{churches.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>}
    </PageHeader>
    {loading ? <p className="text-xs text-muted-foreground">Loading churches…</p> : churchId ? <AccessWorkspace key={churchId} churchId={churchId} /> : <p className="text-sm text-muted-foreground">Create a church from the developer console first.</p>}
  </>;
}
