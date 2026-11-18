import { createFileRoute } from "@tanstack/react-router";
import { SettingsWorkspace } from "@/features/account/SettingsWorkspace";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Church OS" },
      { name: "description", content: "Your profile details, preferences and how the console behaves for you." },
      { property: "og:title", content: "Settings — Church OS" },
      { property: "og:description", content: "Your profile details, preferences and how the console behaves for you." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  return <SettingsWorkspace />;
}
