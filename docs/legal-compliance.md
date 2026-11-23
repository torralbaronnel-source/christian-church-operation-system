# CCOS Legal & Compliance Framework (Drafts v1.0.0)

**Christian Church Operation System (CCOS)**
*Compliance: Republic Act No. 10173 (Philippine Data Privacy Act of 2012) & Enterprise Multi-Tenant Standards*

This file is the single source of truth for the three legal documents the app shows:
`/terms` (Terms of Use), `/privacy` (Privacy Notice) and the Cookie Preferences dialog
linked from the footers. When a screen, cookie or data table changes, update the matching
section here **and** the page that renders it in the same change.

The live pages live in:

- `src/routes/terms.tsx` — Terms of Use
- `src/routes/privacy.tsx` — Privacy Notice
- `src/lib/cookie-consent.ts` — cookie preferences state (`ccos_cookie_consent`)
- `src/components/legal/CookiePreferences.tsx` — the preferences dialog

---

## 1. Terms of Use (Draft)

**Last Updated:** November 23, 2026

### 1. Acceptance of Terms
By accessing or using the Christian Church Operation System ("CCOS", "we", "us", or "our")
platform, APIs, subdomains, and custom domain church portals, you ("Customer", "Church", or
"User") agree to be bound by these Terms of Use. If you are accepting on behalf of a church,
diocese, or religious organization, you represent that you have the authority to bind that
entity.

### 2. Multi-Tenant Architecture & Data Ownership
- **Customer Ownership:** Each church retains 100% exclusive ownership, title, and intellectual
  property rights to all data entered into their tenant portal — including member profiles,
  family ties, attendance records, pastoral care notes, tithes, financial ledgers, and
  ministry rosters ("Church Data").
- **No Platform Exploitation:** CCOS will never sell, rent, monetize, mine, or use Church Data
  for marketing or commercial advertising.
- **Tenant Isolation:** CCOS provides cryptographically and logically segregated database
  environments ensuring no church can view or access another church's records.

### 3. White-Label & Domain Responsibilities
- **Subdomains & Custom Domains:** CCOS grants the Church a revocable right to use designated
  `<slug>.nextlevelpanel.site` subdomains and to point their own verified custom domains to
  the CCOS edge network.
- **Content Accountability:** The Church is solely responsible for all announcements, emails,
  media, and communications disseminated under its church domain.
- **Prohibited Content:** The platform may not be used for fraudulent solicitations, hate
  speech, unlawful harassment, spam campaigns, or malicious network attacks.

### 4. User Accounts & Security
- **Role-Based Access:** Church Administrators are responsible for assigning appropriate
  roles and granular permissions (Read/Write/Delete) to their staff, volunteers, and
  module heads.
- **Credential Safeguarding:** Users must keep credentials confidential. CCOS enforces
  automated brute-force protection (lockout after repeated failures) and revocable
  session tokens.
- **Audit Trail:** Privileged actions (such as financial modifications, role updates, and
  member archiving) are recorded in an immutable church audit log for organizational
  accountability.

### 5. Service Availability, Backups & Termination
- **Uptime:** CCOS strives for high availability through globally distributed edge
  infrastructure (Cloudflare Workers, Turso libSQL edge replicas).
- **Data Portability & Export:** The Church has the right to export its member directories,
  financial statements, and attendance records at any time.
- **Account Termination:** Upon written request or subscription cancellation, Church Data
  will be retained for thirty (30) days for export, after which it will be permanently
  purged from live production databases in compliance with data privacy standards.

### 6. Limitation of Liability
CCOS shall not be liable for indirect, incidental, or consequential damages resulting from
unauthorized account access caused by compromised local credentials, internet outages, or
third-party DNS provider errors.

---

## 2. Privacy Notice (Draft)

**Last Updated:** November 23, 2026

### 1. Introduction & Regulatory Alignment
Christian Church Operation System ("CCOS") is committed to protecting the privacy and dignity
of church members, visitors, and ministry staff. This Privacy Notice complies with the
**Philippine Data Privacy Act of 2012 (RA 10173)**, its Implementing Rules and Regulations,
and international data protection standards.

### 2. Key Privacy Roles
- **Data Controller:** The subscribing **Church / Religious Organization** is the Data
  Controller. The Church decides why and what information is collected from its congregation.
- **Data Processor:** **CCOS** operates strictly as the Data Processor, maintaining the secure
  cloud infrastructure, databases, and authentication mechanisms under the Church's direction.

### 3. Categories of Information Collected
Depending on the modules activated by the Church, CCOS processes:
1. **Personal Information:** Full name, birth date, gender, marital status, contact details
   (email, phone number, physical address), and emergency contacts.
2. **Church Life & Spiritual Milestones:** Baptism dates, campus affiliation, membership
   status, ministry involvement, and volunteer serving schedules.
3. **Attendance & QR Check-in Data:** Permanent member QR codes, timestamps of Sunday service
   check-ins, event registrations, and venue check-ins.
4. **Financial Stewardship:** Tithes, offerings, donations, fund designations (e.g., Building
   Fund, Missions), and payment methods. *(Note: full payment card details are never processed
   or stored directly on CCOS servers.)*
5. **Pastoral Care Records:** Confidential notes regarding visitation, prayer requests,
   counselling schedules, and hospital visits (accessible only to authorized pastoral staff).

### 4. Purpose of Data Processing
Personal and spiritual data is processed exclusively for:
- Managing church membership rosters and ministry volunteering.
- Facilitating seamless Sunday check-in via digital or printed QR passes.
- Accounting for tithes, sending official contribution statements, and stewardship reporting.
- Delivering pastoral care and church pastoral notifications.
- Ensuring tenant security and validating authorized access levels.

### 5. Security Safeguards & Multi-Tenant Isolation
- **Access Control:** Enforced deny-by-default granular Role-Based Access Control (RBAC). A
  volunteer usher cannot see financial ledgers; a member cannot see pastoral notes.
- **Encryption:** Data in transit is encrypted using modern TLS (HTTPS) protocols. Data at
  rest is hosted on enterprise-grade managed cloud databases with automated encrypted backups.
- **Session Security:** Headless identity verification via WorkOS, signed HttpOnly cookies,
  and strict Cross-Site Scripting (XSS) / Cross-Site Request Forgery (CSRF) defences.

### 6. Congregation Rights (Data Subject Rights)
Under RA 10173, members and attendees have the right to:
- **Be Informed:** Know how their information is collected and processed.
- **Access & Rectify:** Request a copy of their personal profile or update inaccuracies
  through their Church Admin.
- **Erasure or Blocking:** Request the archiving or deletion of their records when no longer
  necessary for legitimate church operations.

---

## 3. Cookie Policy & Preferences

### 1. Our Cookie Philosophy
CCOS operates on a **zero third-party advertising cookie policy**. We do not embed ad-tracking
networks, social media tracking pixels, or cross-site commercial behavioural monitors. All
cookies and client-side storage serve functional, security, and authentication purposes.

### 2. Cookies and storage actually used

| Category | What CCOS stores | Where | Can be disabled? |
|---|---|---|---|
| Strictly necessary | `ccos_session` (church sign-in session), `ccos_dev_session` (platform staff session) | HttpOnly cookie set by the server | No — required to sign in and keep tenant data secure |
| Functional & preferences | `sidebar_state` (sidebar collapsed or open), `ccos.activeChurch` (last church viewed on an unauthenticated page), `ccos_cookie_consent` (your choices here) | Cookie / localStorage | Yes — if disabled, the portal returns to its default view on every reload |
| Anonymous performance diagnostics | Error reports and load-time telemetry sent to the platform error monitor | In-memory, sent over HTTPS | Yes — used solely to fix slow loads and UI errors, carries no church identity |

The preferences value is stored in `localStorage` under `ccos_cookie_consent`:

```json
{ "necessary": true, "functional": true, "analytics": true }
```

`necessary` is always `true` and cannot be switched off in the dialog.

### 3. Interactive Cookie Preferences Modal

The dialog opens from the **Cookies** link in the footer of `/platform` and `/login`, and is
implemented in `src/components/legal/CookiePreferences.tsx`:

```text
┌────────────────────────────────────────────────────────────────────────┐
│                        Cookie Preferences                              │
│  Manage how cookies and local storage are used in your CCOS session.  │
├────────────────────────────────────────────────────────────────────────┤
│  [✓] Strictly Necessary Cookies                       [ Always Active ]│
│  [✓] Functional Preferences                               [ Toggle ON ]│
│  [✓] Anonymous Performance Diagnostics                    [ Toggle ON ]│
├────────────────────────────────────────────────────────────────────────┤
│  [ Reject Non-Essential ]                     [ Save My Preferences ]  │
└────────────────────────────────────────────────────────────────────────┘
```

Turning **Functional** off stops CCOS writing `sidebar_state` and `ccos.activeChurch`, and
clears the ones already stored. Turning **Anonymous Performance Diagnostics** off stops error
reports being forwarded to the platform monitor.

---

## 4. Integration Map

| Piece | Location |
|---|---|
| Terms page | `src/routes/terms.tsx` — public, no sign-in needed |
| Privacy page | `src/routes/privacy.tsx` — public, no sign-in needed |
| Public route exemption | `src/routes/__root.tsx` — `/terms` and `/privacy` are platform-level, so they render without the church app shell |
| Footer links | `src/routes/platform.tsx`, `src/routes/login.tsx` — `Terms · Privacy · Cookies` |
| Consent state | `src/lib/cookie-consent.ts` |
| Consent dialog | `src/components/legal/CookiePreferences.tsx` |

Before public launch, replace the placeholder contact line on the Privacy page with the
platform's real Data Protection Officer name and email.
