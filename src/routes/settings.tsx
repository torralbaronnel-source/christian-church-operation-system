import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SettingsWorkspace } from "@/features/account/SettingsWorkspace";
import { settingsSectionIds } from "@/lib/section-nav";

// Settings is divided into parts, and the address says which one is open:
// /settings?section=security. An unknown value falls back to the profile rather
// than showing a blank card, so a stale bookmark still opens something real.
const settingsSearchSchema = z.object({
  section: z.enum(settingsSectionIds).catch("profile"),
});

export const Route = createFileRoute("/settings")({
  validateSearch: settingsSearchSchema,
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
