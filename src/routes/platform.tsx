import { createFileRoute } from "@tanstack/react-router";
import { PlatformLanding } from "@/features/platform-landing/PlatformLanding";
import { pageDescription, pageTitle, siteUrl, socialImage, socialImageAlt } from "@/lib/seo";

/*
 * The product page at its own address, for a direct link.
 *
 * It is the same component the platform root shows a signed-out visitor, so the
 * marketing page has exactly one implementation and one place to edit. Both
 * addresses point their canonical at the root, because they are one page.
 */
export const Route = createFileRoute("/platform")({
  head: () => ({
    meta: [
      { title: pageTitle },
      { name: "description", content: pageDescription },
      { property: "og:title", content: pageTitle },
      { property: "og:description", content: pageDescription },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${siteUrl}/` },
      { property: "og:image", content: socialImage },
      { property: "og:image:alt", content: socialImageAlt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: pageTitle },
      { name: "twitter:description", content: pageDescription },
      { name: "twitter:image", content: socialImage },
    ],
    links: [{ rel: "canonical", href: `${siteUrl}/` }],
  }),
  component: PlatformLanding,
});
