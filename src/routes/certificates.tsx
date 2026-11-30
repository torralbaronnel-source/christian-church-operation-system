import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader } from "@/components/AppShell";
import { MobileSectionNav, mobileSectionNavItemClass } from "@/components/MobileSectionNav";
import { CertificatesPanel } from "@/features/certificates/CertificatesPanel";
import { certificateSectionIds, certificateSections } from "@/lib/section-nav";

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
      <MobileSectionNav label="Certificate sections" activeId={kind}>
        {certificateSections.map((entry) => (
          <Link
            key={entry.id}
            to="/certificates"
            search={(previous) => ({ ...previous, kind: entry.id === "baptism" ? undefined : entry.id })}
            resetScroll={false}
            activeOptions={{ exact: true, includeSearch: true }}
            aria-current={kind === entry.id ? "page" : "false"}
            className={mobileSectionNavItemClass(kind === entry.id)}
          >
            <entry.icon className="h-4 w-4 shrink-0" />
            {entry.label}
          </Link>
        ))}
      </MobileSectionNav>
      <CertificatesPanel kind={kind} />
    </>
  );
}
