import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/AppShell";
import { SupportDesk } from "@/features/support/SupportDesk";
import { useActiveChurch } from "@/lib/active-church";

export const Route = createFileRoute("/support")({
  head: () => ({
    meta: [
      { title: "Support — Your Church" },
      { name: "description", content: "Report a bug, ask for help or suggest a feature to the CCOS support team." },
      { property: "og:title", content: "Support — Your Church" },
      { property: "og:description", content: "Report a bug, ask for help or suggest a feature to the CCOS support team." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SupportPage,
});

function SupportPage() {
  const { churchId } = useActiveChurch();
  return (
    <>
      <PageHeader
        title="Support"
        subtitle="Report something broken, ask a question, or suggest a feature. The team replies here."
      />
      {/* Remount when the church changes, so no other tenant's tickets linger. */}
      <SupportDesk key={churchId ?? "none"} canWrite />
    </>
  );
}
