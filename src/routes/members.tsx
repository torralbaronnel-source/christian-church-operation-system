import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { lifecycleTabs } from "@/features/membership/membership-directory";
import { MembershipWorkspace } from "@/features/membership/MembershipWorkspace";

// The household filter lives in the URL so the view can be shared and the back
// button brings the same list back. `none` shows the people still unassigned.
// `view` is the list picked in the sidebar under Church Membership.
const searchSchema = z.object({
  household: z.string().optional().catch(undefined),
  view: z.enum(lifecycleTabs).optional().catch(undefined),
  // The page, the search text and the ministry filter live in the URL too, so
  // a shared link opens the same page with the same search applied.
  page: z.coerce.number().int().positive().optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  ministry: z.string().optional().catch(undefined),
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
  // The role a record is read or written under always comes from the signed-in
  // session on the server. The page no longer lets a visitor name a role: a
  // picker there told bots which roles to claim, and the server ignored it.
  const role = "church-admin";

  return (
    <>
      <PageHeader
        title="Church Membership"
        subtitle="Every soul under the church's care — each with a permanent number and QR pass."
      />
      <MembershipWorkspace role={role} />
    </>
  );
}
