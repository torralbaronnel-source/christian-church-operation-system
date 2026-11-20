import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/AppShell";
import { useActiveChurch } from "@/lib/active-church";
import { AccessWorkspace } from "@/features/permissions/AccessWorkspace";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/users-roles")({
  head: () => ({ meta: [
    { title: "Users & Permissions — Church OS" },
    { name: "description", content: "Church roles, individual access exceptions and module appointments." },
    { property: "og:title", content: "Users & Permissions — Church OS" },
    { property: "og:description", content: "Manage role defaults and micro-level user permissions for your church." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Page,
});
function Page() {
  const { churches, churchId, selectChurch, loading } = useActiveChurch();
  return <>
    <PageHeader title="Users & Permissions" subtitle="Church roles and individual access">
      {churches.length > 1 && <Select value={churchId ?? ""} onValueChange={selectChurch}><SelectTrigger aria-label="Select church" className="w-48"><SelectValue /></SelectTrigger><SelectContent>{churches.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>}
    </PageHeader>
    {loading ? <p className="text-xs text-muted-foreground">Loading churches…</p> : churchId ? <AccessWorkspace key={churchId} churchId={churchId} /> : <p className="text-sm text-muted-foreground">Create a church from the developer console first.</p>}
  </>;
}
