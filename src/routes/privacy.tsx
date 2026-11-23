import { createFileRoute, Link } from "@tanstack/react-router";
import { LegalPage, LegalPoint, LegalSection } from "@/components/legal/LegalPage";

const title = "Privacy Notice — CCOS";
const desc = "How CCOS processes church member, attendance, pastoral and financial data as a Data Processor under the Philippine Data Privacy Act (RA 10173).";
const updated = "November 23, 2026";

export const Route = createFileRoute("/privacy")({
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
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage title="Privacy Notice" subtitle="CCOS legal" updated={updated}>
      <LegalSection heading="1. Introduction & regulatory alignment">
        <p>
          CCOS is committed to protecting the privacy and dignity of church members, visitors and ministry
          staff. This notice follows the <strong className="text-foreground">Philippine Data Privacy Act of 2012 (RA 10173)</strong>,
          its Implementing Rules and Regulations, and international data protection standards.
        </p>
      </LegalSection>

      <LegalSection heading="2. Key privacy roles">
        <LegalPoint label="Data controller">
          The subscribing church or religious organization decides why and what information is collected from
          its congregation.
        </LegalPoint>
        <LegalPoint label="Data processor">
          CCOS runs the secure cloud infrastructure, databases and authentication under the Church's direction.
          CCOS does not decide what member data a church collects.
        </LegalPoint>
      </LegalSection>

      <LegalSection heading="3. Information we process">
        <p>Depending on the modules a Church activates, CCOS processes:</p>
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            <span className="font-medium text-foreground">Personal information</span> — full name, birth date,
            gender, marital status, contact details and emergency contacts.
          </li>
          <li>
            <span className="font-medium text-foreground">Church life and milestones</span> — baptism dates,
            campus affiliation, membership status, ministry involvement and volunteer serving schedules.
          </li>
          <li>
            <span className="font-medium text-foreground">Attendance and QR check-in data</span> — the permanent
            member QR code, check-in timestamps, event registrations and venue check-ins.
          </li>
          <li>
            <span className="font-medium text-foreground">Financial stewardship</span> — tithes, offerings,
            donations and fund designations. Full payment card details are never processed or stored on CCOS
            servers.
          </li>
          <li>
            <span className="font-medium text-foreground">Pastoral care records</span> — confidential notes on
            visitation, prayer requests, counselling and hospital visits, visible only to authorized pastoral
            staff.
          </li>
        </ol>
      </LegalSection>

      <LegalSection heading="4. Why we process it">
        <p>Personal and spiritual data is processed only to:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Manage church membership rosters and ministry volunteering.</li>
          <li>Facilitate Sunday and event check-in through digital or printed QR passes.</li>
          <li>Account for tithes, send contribution statements and report on stewardship.</li>
          <li>Deliver pastoral care and church notifications.</li>
          <li>Keep each tenant secure and validate authorized access levels.</li>
        </ul>
      </LegalSection>

      <LegalSection heading="5. Security safeguards & tenant isolation">
        <LegalPoint label="Access control">
          Deny-by-default role-based permissions. A volunteer usher cannot see financial ledgers; a member
          cannot see pastoral notes.
        </LegalPoint>
        <LegalPoint label="Encryption">
          Data in transit is encrypted with modern TLS (HTTPS). Data at rest lives in managed cloud databases
          with encrypted automated backups.
        </LegalPoint>
        <LegalPoint label="Session security">
          Headless identity verification, signed HttpOnly cookies, and strict cross-site scripting and
          request-forgery defences.
        </LegalPoint>
      </LegalSection>

      <LegalSection heading="6. Your rights as a data subject">
        <p>Under RA 10173, members and attendees may:</p>
        <LegalPoint label="Be informed">
          Know how their information is collected and processed.
        </LegalPoint>
        <LegalPoint label="Access and rectify">
          Request a copy of their personal profile, or correct inaccuracies, through their Church administrator.
        </LegalPoint>
        <LegalPoint label="Erasure or blocking">
          Request archiving or deletion of their records once they are no longer needed for legitimate church
          operations.
        </LegalPoint>
        <p>
          Requests go to the Church as Data Controller; CCOS supports the Church in carrying them out. To change
          which optional cookies and local storage this site keeps, open{" "}
          <Link to="/platform" className="text-foreground underline underline-offset-2">Cookie Preferences</Link>{" "}
          from any footer.
        </p>
      </LegalSection>

      <LegalSection heading="7. Contact">
        <p>
          Privacy questions about the platform can be sent to the CCOS Data Protection Officer through the
          Church's platform contact. Church-specific requests should go to the Church's own Data Protection
          Officer.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
