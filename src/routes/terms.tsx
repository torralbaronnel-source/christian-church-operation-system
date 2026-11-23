import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, LegalPoint, LegalSection } from "@/components/legal/LegalPage";

const title = "Terms of Use — CCOS";
const desc = "The terms that govern use of the Christian Church Operation System platform, church subdomains and custom domain portals.";
const updated = "November 23, 2026";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: desc },
      { property: "og:title", content: title },
      { property: "og:description", content: desc },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage title="Terms of Use" subtitle="CCOS legal" updated={updated}>
      <LegalSection heading="1. Acceptance of terms">
        <p>
          By accessing or using the Christian Church Operation System ("CCOS", "we", "us", or "our") platform,
          APIs, subdomains and custom domain church portals, you ("Customer", "Church", or "User") agree to be
          bound by these Terms of Use. If you are accepting on behalf of a church, diocese or religious
          organization, you represent that you have the authority to bind that entity.
        </p>
      </LegalSection>

      <LegalSection heading="2. Multi-tenant architecture & data ownership">
        <LegalPoint label="Customer ownership">
          Each church retains 100% exclusive ownership, title and intellectual property rights to all data
          entered into their tenant portal — member profiles, family ties, attendance records, pastoral care
          notes, tithes, financial ledgers and ministry rosters ("Church Data").
        </LegalPoint>
        <LegalPoint label="No platform exploitation">
          CCOS will never sell, rent, monetize, mine or use Church Data for marketing or commercial advertising.
        </LegalPoint>
        <LegalPoint label="Tenant isolation">
          CCOS provides cryptographically and logically segregated database environments, so no church can view
          or access another church's records.
        </LegalPoint>
      </LegalSection>

      <LegalSection heading="3. White-label & domain responsibilities">
        <LegalPoint label="Subdomains and custom domains">
          CCOS grants the Church a revocable right to use designated <code>&lt;slug&gt;.nextlevelpanel.site</code>{" "}
          subdomains, and to point its own verified custom domains at the CCOS edge network.
        </LegalPoint>
        <LegalPoint label="Content accountability">
          The Church is solely responsible for all announcements, emails, media and communications sent under
          its church domain.
        </LegalPoint>
        <LegalPoint label="Prohibited content">
          The platform may not be used for fraudulent solicitations, hate speech, unlawful harassment, spam
          campaigns or malicious network attacks.
        </LegalPoint>
      </LegalSection>

      <LegalSection heading="4. User accounts & security">
        <LegalPoint label="Role-based access">
          Church administrators are responsible for assigning appropriate roles and granular permissions
          (read, write, delete) to their staff, volunteers and module heads.
        </LegalPoint>
        <LegalPoint label="Credential safeguarding">
          Users must keep credentials confidential. CCOS enforces automated brute-force protection with lockout
          after repeated failures, and revocable session tokens.
        </LegalPoint>
        <LegalPoint label="Audit trail">
          Privileged actions — financial changes, role updates, member archiving — are recorded in the church
          audit log for organizational accountability.
        </LegalPoint>
      </LegalSection>

      <LegalSection heading="5. Service availability, backups & termination">
        <LegalPoint label="Uptime">
          CCOS aims for high availability through globally distributed edge infrastructure (Cloudflare Workers
          and Turso libSQL edge replicas).
        </LegalPoint>
        <LegalPoint label="Data portability">
          The Church may export its member directories, financial statements and attendance records at any time.
        </LegalPoint>
        <LegalPoint label="Account termination">
          On written request or subscription cancellation, Church Data is retained for thirty (30) days for
          export, after which it is permanently purged from live production databases in line with data privacy
          standards.
        </LegalPoint>
      </LegalSection>

      <LegalSection heading="6. Limitation of liability">
        <p>
          CCOS is not liable for indirect, incidental or consequential damages resulting from unauthorized
          account access caused by compromised local credentials, internet outages, or third-party DNS provider
          errors.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
