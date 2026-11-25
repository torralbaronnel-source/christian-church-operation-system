import { createFileRoute } from "@tanstack/react-router";
import { PlatformLanding } from "@/features/platform-landing/PlatformLanding";

const title = "CCOS — Christian Church Operation System";
const desc = "A shared, white-label system for church membership, ministry schedules, permanent QR attendance, and church operations.";

/**
 * The product page at its own address, for a direct link.
 *
 * It is the same component the platform root shows a signed-out visitor, so the
 * marketing page has exactly one implementation and one place to edit.
 */
export const Route = createFileRoute("/platform")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: desc },
      { property: "og:title", content: title },
      { property: "og:description", content: desc },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PlatformLanding,
});
