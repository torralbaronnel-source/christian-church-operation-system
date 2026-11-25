import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { CertificatesPanel } from "@/features/certificates/CertificatesPanel";
import { certificateSectionIds } from "@/lib/section-nav";

// Each kind of certificate is picked from the side bar, so the register can be
// linked to straight at the kind it is about.
const searchSchema = z.object({
  kind: z.enum(certificateSectionIds).optional().catch(undefined),
});

export const Route = createFileRoute("/certificates")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Certificates — Your Church" },
      { name: "description", content: "Baptism, dedication, membership and wedding certificates for this church." },
      { property: "og:title", content: "Certificates — Your Church" },
      { property: "og:description", content: "Baptism, dedication, membership and wedding certificates for this church." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CertificatesPage,
});

function CertificatesPage() {
  const { kind = "baptism" } = Route.useSearch();

  return (
    <>
      <PageHeader
        title="Certificates"
        subtitle="Every milestone recorded for this church, with the certificate number issued for it."
      />
      <CertificatesPanel kind={kind} />
    </>
  );
}
