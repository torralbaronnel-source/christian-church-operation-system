import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { RolePicker } from "@/features/events/events-ui";
import { actingRoles, lifecycleTabs } from "@/features/membership/membership-directory";
import { MembershipWorkspace } from "@/features/membership/MembershipWorkspace";
import { useAuth } from "@/lib/auth-query";

// The household filter lives in the URL so the view can be shared and the back
// button brings the same list back. `none` shows the people still unassigned.
// `view` is the list picked in the sidebar under Church Membership.
const searchSchema = z.object({
  household: z.string().optional().catch(undefined),
  view: z.enum(lifecycleTabs).optional().catch(undefined),
});

export const Route = createFileRoute("/members")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Church Membership — Church OS" },
      {
        name: "description",
        content:
          "The church CRM: every person under the church's care, permanent member numbers, spiritual milestones and printable QR passes.",
      },
      { property: "og:title", content: "Church Membership — Church OS" },
      {
        property: "og:description",
        content:
          "The church CRM: every person under the church's care, permanent member numbers, spiritual milestones and printable QR passes.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const auth = useAuth();
  // No auth session yet: the page asks which role is operating it, so the
  // membership RBAC matrix (pastoral notes, edit, archive) can be exercised.
  const [role, setRole] = useState("church-admin");

  return (
    <>
      <PageHeader
        title="Church Membership"
        subtitle="Every soul under the church's care — each with a permanent number and QR pass."
      >
        {!auth.authenticated && <RolePicker value={role} onChange={setRole} roles={actingRoles} />}
      </PageHeader>
      <MembershipWorkspace role={role} />
    </>
  );
}
