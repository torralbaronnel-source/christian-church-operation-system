// Drizzle schema for the CCOS Turso (libSQL) database.
//
// Pure definitions only — no database connection, so this file is safe to
// import anywhere (frontend types, server functions, drizzle-kit).
// Every tenant-owned table carries an orgId so multi-tenant scoping stays
// possible (Organization → Church → Ministry → Member).
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at")
    .notNull()
    .default(sql`(current_timestamp)`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(current_timestamp)`),
};

/**
 * Churches / organizations — the tenant root.
 *
 * The `organizations` table itself is declared further down, beside the
 * regional grouping: an organization owns churches and carries its governance
 * model, so it belongs with the hierarchy rather than here.
 */

/**
 * Churches provisioned from the platform `/dev` portal.
 * One row per tenant: identity, own domain, white-label branding and the
 * list of modules included in their subscription (JSON array of module ids).
 */
export const churches = sqliteTable(
  "churches",
  {
    id: text("id").primaryKey(), // cch_<slug>_<nn>
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    legalName: text("legal_name"),
    country: text("country"),
    // Organizational grouping (Region → District → Church). Grouping is not
    // tenancy: a church belongs to no other church's data, and clearing this
    // link — a district dissolves, a network splits — leaves the church standing
    // on its own rather than taking it down with the district.
    districtId: text("district_id").references((): AnySQLiteColumn => districts.id, {
      onDelete: "set null",
    }),
    // Which organization owns this church's records. Nullable on purpose: a
    // church may stand alone, and dissolving an organization detaches its
    // churches instead of deleting them.
    organizationId: text("organization_id").references(
      (): AnySQLiteColumn => organizations.id,
      { onDelete: "set null" },
    ),
    customDomain: text("custom_domain"),
    faviconUrl: text("favicon_url"),
    logoUrl: text("logo_url"), // horizontal logo, light background
    logoDarkUrl: text("logo_dark_url"), // horizontal logo, dark background
    logoIconUrl: text("logo_icon_url"), // 1:1 square mark for the collapsed sidebar
    appleTouchIconUrl: text("apple_touch_icon_url"), // 180px home-screen icon
    primaryColor: text("primary_color").notNull().default("#172B4D"),
    accentColor: text("accent_color").notNull().default("#315EAB"),
    // Portal surface. The foreground and active-item colours are computed from
    // these two colours at render time, never stored, so contrast can never drift.
    sidebarStyle: text("sidebar_style").notNull().default("light"), // light | brand | dark
    borderRadius: text("border_radius").notNull().default("standard"), // compact | standard | rounded | smooth
    tagline: text("tagline"),
    // BIR identity. A church is not automatically tax exempt, so the basis its
    // exemption rests on is stored as a sentence a reviewer can read, never
    // assumed from the fact that it is a church.
    birRegisteredName: text("bir_registered_name"),
    birTin: text("bir_tin"),
    birRdoCode: text("bir_rdo_code"),
    birExemptionBasis: text("bir_exemption_basis"),
    terminologyConfig: text("terminology_config"), // JSON: the church's own wording
    memberCardConfig: text("member_card_config"), // JSON: digital pass extras
    // Platform governance. The console may lock a church's branding, so the
    // church's own admins cannot repaint a template the platform set.
    brandingLocked: integer("branding_locked").notNull().default(0),
    appliedPresetId: text("applied_preset_id").default("custom"),
    contrastAuditScore: real("contrast_audit_score").default(100),
    lastBrandingAuditAt: text("last_branding_audit_at"),
    enabledModules: text("enabled_modules").notNull(),
    status: text("status").notNull().default("active"),
    // Automatic domain state. `hostnameId` is the provider's own id for the
    // church's custom hostname; DNS and SSL are reported by the provider and
    // by live lookups, never typed in by hand.
    domainProvider: text("domain_provider"), // cloudflare-saas | manual
    hostnameId: text("hostname_id"),
    // The WorkOS organization that groups this church's admins. Stored after the
    // first invitation so inviting a second admin joins the same organization
    // instead of creating a duplicate one.
    workosOrgId: text("workos_org_id"),
    dnsStatus: text("dns_status").notNull().default("unconfigured"),
    sslStatus: text("ssl_status").notNull().default("none"),
    domainVerifiedAt: text("domain_verified_at"),
    // Public welcome page. These five columns are shown to anyone who opens the
    // church's own address while signed out, so nothing private belongs in them.
    welcomeMessage: text("welcome_message"),
    serviceTimes: text("service_times"), // JSON: [{ label, time }]
    campusAddress: text("campus_address"),
    contactPhone: text("contact_phone"),
    givingUrl: text("giving_url"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("churches_slug_idx").on(table.slug),
    uniqueIndex("churches_custom_domain_idx").on(table.customDomain),
    // Edge hostname resolution looks a church up by its status and domain on
    // every request, so that pair is indexed.
    index("churches_status_lookup_idx").on(table.status, table.customDomain),
    // Branding is read on every signed-in request to paint the shell.
    index("churches_branding_lookup_idx").on(table.id, table.status, table.primaryColor, table.sidebarStyle),
    // The governance list filters by lock state and preset, so that trio is indexed.
    index("churches_branding_governance_idx").on(table.brandingLocked, table.appliedPresetId, table.status),
    // The console groups churches by district, and a district's page lists its
    // own churches, so that column is indexed.
    index("churches_district_idx").on(table.districtId),
  ],
);

/**
 * The platform's own identity — one row, keyed `platform_master`.
 *
 * Unlike `churches`, this is not a tenant: it is the SaaS product itself. The
 * console owns the name, the logos, the "Powered by" watermark policy and the
 * console's own theme, and every church inherits that decision.
 */
export const platformSettings = sqliteTable("platform_settings", {
  id: text("id").primaryKey().default("platform_master"),
  platformName: text("platform_name").notNull().default("CCOS"),
  tagline: text("tagline"),
  companyName: text("company_name"),
  supportEmail: text("support_email"),
  publicUrl: text("public_url"),
  logoLightUrl: text("logo_light_url"),
  logoDarkUrl: text("logo_dark_url"),
  logoIconUrl: text("logo_icon_url"),
  faviconUrl: text("favicon_url"),
  ogImageUrl: text("og_image_url"),
  // 'forced_visible' | 'tenant_toggleable' | 'forced_hidden'
  watermarkPolicy: text("watermark_policy").notNull().default("tenant_toggleable"),
  watermarkCustomText: text("watermark_custom_text"),
  watermarkLinkUrl: text("watermark_link_url"),
  // 'slate' | 'cyber' | 'nord' | 'high_contrast'
  adminConsoleTheme: text("admin_console_theme").notNull().default("slate"),
  adminDensity: text("admin_density").notNull().default("standard"),
  ...timestamps,
});

export type PlatformSettingsRow = typeof platformSettings.$inferSelect;

/**
 * People records managed from the platform `/dev` People Desk.
 *
 * One row per person tied to a church tenant — admins, pastors, staff and
 * volunteers. Credentials and sessions stay in WorkOS: this row only points at
 * the WorkOS user by id, so CCOS never stores a password.
 */
export const people = sqliteTable(
  "people",
  {
    id: text("id").primaryKey(), // ppl_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    workosUserId: text("workos_user_id"),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    title: text("title"),
    // Public address of the person's profile photo in R2. Null means the
    // screens fall back to their initials.
    avatarUrl: text("avatar_url"),
    roleSlug: text("role_slug").notNull().default("member"),
    status: text("status").notNull().default("active"), // active | invited | suspended
    phone: text("phone"),
    notes: text("notes"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("people_church_email_idx").on(table.churchId, table.email),
    index("people_church_status_idx").on(table.churchId, table.status),
    index("people_church_role_idx").on(table.churchId, table.roleSlug),
  ],
);

/**
 * Audit trail for the platform console.
 *
 * One row per change made to a record: which actor did what, to which record of
 * which entity, and the before/after snapshots as JSON text. Read-only history —
 * nothing in the app updates or deletes a log row.
 */
export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    actor: text("actor").notNull().default("dev-console"),
    action: text("action").notNull(), // create | update | delete
    entity: text("entity").notNull(), // people
    entityId: text("entity_id").notNull(),
    churchId: text("church_id"),
    summary: text("summary").notNull(),
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("audit_logs_entity_idx").on(table.entity, table.entityId),
    index("audit_logs_created_at_idx").on(table.createdAt),
  ],
);

/**
 * Scheduled events for one church tenant (services, conferences, outreach).
 *
 * Keyed by churchId rather than orgId so an event can be created and listed
 * without an Organization row existing first — the churches table is the tenancy
 * root the rest of the app already uses.
 */
export const churchEvents = sqliteTable(
  "church_events",
  {
    id: text("id").primaryKey(), // evt_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    location: text("location").notNull(),
    // Calendar date of the event (YYYY-MM-DD). The date passing is what closes
    // check-in: an usher can mark people present up to and including that day.
    eventDate: text("event_date").notNull(),
    startsAt: text("starts_at"), // HH:MM
    endsAt: text("ends_at"), // HH:MM
    ministry: text("ministry"),
    capacity: integer("capacity"),
    createdByRole: text("created_by_role").notNull().default("church-admin"),
    /** open (check-in allowed until the date passes) | completed */
    status: text("status").notNull().default("open"),
    /**
     * The picture printed on the public calendar, stored in R2 under the
     * church's own folder. Null means the page draws a plain card instead, so
     * an event scheduled before photos existed still renders.
     */
    coverImageUrl: text("cover_image_url"),
    /** The long story told on the landing page. `description` is the one-liner. */
    body: text("body"),
    /**
     * When the schedule stopped showing this event. Never deleted: the check-ins
     * recorded against it are evidence, and a church looking back a year should
     * still find its own history.
     */
    archivedAt: text("archived_at"),
    ...timestamps,
  },
  (table) => [
    index("church_events_church_date_idx").on(table.churchId, table.eventDate),
    index("church_events_church_status_idx").on(table.churchId, table.status),
    index("church_events_church_archived_idx").on(table.churchId, table.archivedAt),
  ],
);

/**
 * One check-in of one member at one event.
 *
 * The member details are snapshotted at check-in time so the present list stays
 * readable even if the member record is later edited. Unique per event + member
 * so a double scan cannot count somebody twice.
 */
export const eventCheckins = sqliteTable(
  "event_checkins",
  {
    id: text("id").primaryKey(), // chk_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    eventId: text("event_id")
      .notNull()
      .references(() => churchEvents.id, { onDelete: "cascade" }),
    memberNo: text("member_no").notNull(),
    memberName: text("member_name").notNull(),
    /**
     * The roll the person was found on, which is not always the church that ran
     * the event: a daughter-church member attending the mother church's service
     * keeps her own roll and her own number. Always written by `recordCheckin`.
     */
    memberChurchId: text("member_church_id"),
    ministry: text("ministry"),
    /** qr-scan | manual — how the usher marked the member present */
    method: text("method").notNull().default("manual"),
    /**
     * `member` when the person stands on a roll this church may read, `visitor`
     * when they turned up holding a permanent pass from another church. A guest
     * is present for the service and never one of this church's own members.
     */
    attendanceStatus: text("attendance_status").notNull().default("member"),
    checkedInAt: text("checked_in_at").notNull(),
    markedByRole: text("marked_by_role").notNull().default("usher"),
    ...timestamps,
  },
  (table) => [
    // One person may be present once per event, but a person is their number
    // *plus* the roll it belongs to: two churches may each print
    // "CCOS-2026-00001" and both be at the same shared service. The live index
    // uses COALESCE(member_church_id, '') so a row written without a roll is
    // still constrained - see db/changes/20261239-checkin-member-church.sql.
    uniqueIndex("event_checkins_event_member_church_idx").on(
      table.eventId,
      table.memberNo,
      table.memberChurchId,
    ),
    index("event_checkins_member_church_idx").on(table.memberChurchId, table.memberNo),
    index("event_checkins_event_time_idx").on(table.eventId, table.checkedInAt),
  ],
);

/**
 * Church admins provisioned from the platform `/dev` portal.
 *
 * Identity and credentials live in WorkOS — this row only points at the WorkOS
 * user / invitation, so CCOS never stores a password. `title` is the seat the
 * person was given (Senior Pastor, Church Administrator, Tenant Owner).
 */
export const churchAdmins = sqliteTable(
  "church_admins",
  {
    id: text("id").primaryKey(), // adm_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    workosUserId: text("workos_user_id"),
    workosInvitationId: text("workos_invitation_id"),
    email: text("email").notNull(),
    fullName: text("full_name"),
    title: text("title"),
    // The platform console edits these too. They mirror people/church_members so
    // the admin card is complete without a second lookup.
    phone: text("phone"),
    avatarUrl: text("avatar_url"),
    roleSlug: text("role_slug").notNull().default("church-admin"),
    status: text("status").notNull().default("invited"), // invited | active | revoked
    ...timestamps,
  },
  (table) => [
    uniqueIndex("church_admins_church_email_idx").on(table.churchId, table.email),
    index("church_admins_church_status_idx").on(table.churchId, table.status),
  ],
);

/**
 * Finance — chart of funds and cash/bank accounts.
 *
 * Every amount in the finance tables is stored as an integer in centavos
 * (minor units), so money maths never touches floating point. A restricted
 * fund (building, missions) cannot be spent from the general fund.
 */
export const funds = sqliteTable(
  "funds",
  {
    id: text("id").primaryKey(), // fnd_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // general | building | missions | benevolence
    kind: text("kind").notNull().default("general"),
    // unrestricted | temporarily-restricted | designated | discretionary
    restriction: text("restriction").notNull().default("unrestricted"),
    ...timestamps,
  },
  (table) => [uniqueIndex("funds_church_name_idx").on(table.churchId, table.name)],
);

/** Cash, bank and e-wallet accounts that hold money for one fund. */
export const financeAccounts = sqliteTable(
  "finance_accounts",
  {
    id: text("id").primaryKey(), // acc_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    fundId: text("fund_id").references(() => funds.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    // bank | petty-cash | e-wallet
    kind: text("kind").notNull().default("bank"),
    openingBalance: integer("opening_balance").notNull().default(0),
    ...timestamps,
  },
  (table) => [uniqueIndex("finance_accounts_church_name_idx").on(table.churchId, table.name)],
);

/**
 * One offering counting batch. Two named counters are required before a batch
 * can be locked — the dual-custody rule. A locked batch is never edited again.
 */
export const offeringBatches = sqliteTable(
  "offering_batches",
  {
    id: text("id").primaryKey(), // ofb_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    serviceDate: text("service_date").notNull(),
    serviceCategory: text("service_category").notNull(),
    counter1: text("counter1").notNull(),
    counter2: text("counter2").notNull(),
    cashMinor: integer("cash_minor").notNull().default(0),
    onlineMinor: integer("online_minor").notNull().default(0),
    checksMinor: integer("checks_minor").notNull().default(0),
    totalMinor: integer("total_minor").notNull().default(0),
    denominationsJson: text("denominations_json"),
    notes: text("notes"),
    // The sealed-bag chain that starts at the offering bucket: who collected
    // it, the bag number, the two-person handover and the bank deposit.
    bagNo: text("bag_no"),
    headUsher: text("head_usher"),
    handoverAt: text("handover_at"),
    depositRef: text("deposit_ref"),
    depositAt: text("deposit_at"),
    depositMinor: integer("deposit_minor").notNull().default(0),
    // The account that holds the money: first the cash box or safe the bag was
    // handed to, then the bank account the treasurer actually banked it into.
    // Locking a batch posts into `targetAccountId`, so account balances move.
    targetAccountId: text("target_account_id").references(() => financeAccounts.id, {
      onDelete: "set null",
    }),
    depositAccountId: text("deposit_account_id").references(() => financeAccounts.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("draft"), // draft | locked
    lockedAt: text("locked_at"),
    ...timestamps,
  },
  (table) => [
    index("offering_batches_church_date_idx").on(table.churchId, table.serviceDate),
    index("offering_batches_church_status_idx").on(table.churchId, table.status),
    index("offering_batches_church_deposit_account_idx").on(table.churchId, table.depositAccountId),
  ],
);

/** Donations and designated gifts, always routed into one fund. */
export const donations = sqliteTable(
  "donations",
  {
    id: text("id").primaryKey(), // don_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    fundId: text("fund_id").references(() => funds.id, { onDelete: "set null" }),
    campaign: text("campaign").notNull(),
    donorName: text("donor_name"),
    memberNo: text("member_no"),
    anonymous: integer("anonymous", { mode: "boolean" }).notNull().default(false),
    method: text("method").notNull(), // cash | bank | check | gcash | maya | in-kind
    reference: text("reference"),
    amountMinor: integer("amount_minor").notNull(),
    receivedAt: text("received_at").notNull(),
    notes: text("notes"),
    ...timestamps,
  },
  (table) => [
    index("donations_church_date_idx").on(table.churchId, table.receivedAt),
    index("donations_church_campaign_idx").on(table.churchId, table.campaign),
  ],
);

/**
 * One giver's envelope or tithe, tied to the person or member who gave it.
 *
 * This is the row that makes an annual giving statement possible: the money is
 * already in the ledger as an offering batch total, and this explains who it
 * came from. A row may sit inside a batch or stand alone as a special gift.
 * `isConfidential` marks a pastoral gift the treasurer may record but the
 * giving report hides from ordinary viewing.
 */
export const memberGivingRecords = sqliteTable(
  "member_giving_records",
  {
    id: text("id").primaryKey(), // mgr_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    batchId: text("batch_id").references(() => offeringBatches.id, { onDelete: "cascade" }),
    memberId: text("member_id").references(() => churchMembers.id, { onDelete: "set null" }),
    personId: text("person_id").references(() => people.id, { onDelete: "set null" }),
    envelopeNo: text("envelope_no"),
    // tithe | offering | building | missions | thanksgiving | special
    givingType: text("giving_type").notNull().default("tithe"),
    amountMinor: integer("amount_minor").notNull().default(0),
    // cash | check | gcash | maya | bank-transfer
    method: text("method").notNull().default("cash"),
    referenceNo: text("reference_no"),
    receivedAt: text("received_at").notNull(),
    isConfidential: integer("is_confidential", { mode: "boolean" }).notNull().default(false),
    notes: text("notes"),
    ...timestamps,
  },
  (table) => [
    index("member_giving_church_member_idx").on(table.churchId, table.memberId),
    index("member_giving_church_date_idx").on(table.churchId, table.receivedAt),
    index("member_giving_batch_idx").on(table.batchId),
  ],
);

/**
 * Expense requests moving through request → approve → disburse.
 * The requester can never be the approver (segregation of duties), and a
 * rejected or paid request is never deleted — only voided with a reason.
 */
export const expenses = sqliteTable(
  "expenses",
  {
    id: text("id").primaryKey(), // exp_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    fundId: text("fund_id").references(() => funds.id, { onDelete: "set null" }),
    payee: text("payee").notNull(),
    purpose: text("purpose").notNull(),
    category: text("category").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    requestedBy: text("requested_by").notNull(),
    approvedBy: text("approved_by"),
    rejectedReason: text("rejected_reason"),
    status: text("status").notNull().default("requested"),
    // requested | approved | rejected | paid | void
    method: text("method"), // check | petty-cash | bank-transfer
    checkNo: text("check_no"),
    paidAt: text("paid_at"),
    attachmentUrl: text("attachment_url"),
    secondApprover: text("second_approver"),
    // Which ministry and budget this belongs to, who raised it, and which
    // account the money left. The typed names above are kept for older rows; on
    // a new row the person ids are what the ministry budget check reads.
    ministryId: text("ministry_id").references(() => ministries.id, { onDelete: "set null" }),
    budgetId: text("budget_id").references(() => budgets.id, { onDelete: "set null" }),
    requesterPersonId: text("requester_person_id").references(() => people.id, { onDelete: "set null" }),
    approverPersonId: text("approver_person_id").references(() => people.id, { onDelete: "set null" }),
    secondApproverPersonId: text("second_approver_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    disbursedFromAccountId: text("disbursed_from_account_id").references(() => financeAccounts.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (table) => [
    index("expenses_church_status_idx").on(table.churchId, table.status),
    index("expenses_church_fund_idx").on(table.churchId, table.fundId),
    index("expenses_church_ministry_idx").on(table.churchId, table.ministryId),
    index("expenses_church_budget_idx").on(table.churchId, table.budgetId),
  ],
);

/**
 * The master ledger — one row per posted money movement.
 * A voided row keeps the original and points at the reversal through
 * `reversalOf`, so the book always balances and history is never erased.
 */
export const financeTransactions = sqliteTable(
  "finance_transactions",
  {
    id: text("id").primaryKey(), // txn_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    accountId: text("account_id").references(() => financeAccounts.id, { onDelete: "set null" }),
    fundId: text("fund_id").references(() => funds.id, { onDelete: "set null" }),
    kind: text("kind").notNull(), // inflow | outflow | transfer
    reference: text("reference").notNull(),
    memo: text("memo"),
    amountMinor: integer("amount_minor").notNull(),
    occurredAt: text("occurred_at").notNull(),
    status: text("status").notNull().default("posted"), // posted | void
    sourceType: text("source_type"), // offering | donation | expense | transfer | adjustment
    sourceId: text("source_id"),
    voidReason: text("void_reason"),
    reversalOf: text("reversal_of"),
    ...timestamps,
  },
  (table) => [
    index("finance_transactions_church_date_idx").on(table.churchId, table.occurredAt),
    index("finance_transactions_church_status_idx").on(table.churchId, table.status),
  ],
);

/** Department budgets with the approved amount and what has been spent. */
export const budgets = sqliteTable(
  "budgets",
  {
    id: text("id").primaryKey(), // bgt_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    // A budget may point at a real ministry and a restricted fund. `department`
    // stays as the display name, so an older free-text budget still shows.
    ministryId: text("ministry_id").references(() => ministries.id, { onDelete: "set null" }),
    department: text("department").notNull(),
    period: text("period").notNull(), // 2026 | 2026-Q1 | 2026-01
    fiscalYear: integer("fiscal_year").notNull().default(2026),
    approvedMinor: integer("approved_minor").notNull().default(0),
    spentMinor: integer("spent_minor").notNull().default(0),
    allocatedFundId: text("allocated_fund_id").references(() => funds.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("budgets_church_dept_period_idx").on(table.churchId, table.department, table.period),
    index("budgets_church_ministry_idx").on(table.churchId, table.ministryId),
  ],
);

/**
 * The chart of accounts — one row per line the books can post to.
 *
 * `qbType` holds the QuickBooks Online `AccountType` verbatim (Bank, Equity,
 * Income, Expense...), so an export carries the value QuickBooks expects with
 * no translation table of its own. Money is centavos, as everywhere in finance.
 */
export const ledgerAccounts = sqliteTable(
  "ledger_accounts",
  {
    id: text("id").primaryKey(), // lac_<slug>_<code>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    accountClass: text("account_class").notNull().default("expense"), // asset | liability | equity | income | expense
    qbType: text("qb_type").notNull().default("Expense"),
    normalSide: text("normal_side").notNull().default("debit"), // debit | credit
    fundId: text("fund_id").references(() => funds.id, { onDelete: "set null" }),
    qbAccountId: text("qb_account_id"),
    qbAccountName: text("qb_account_name"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (table) => [uniqueIndex("ledger_accounts_church_code_idx").on(table.churchId, table.code)],
);

/**
 * One balanced accounting document. The money sits on the lines below, so
 * nothing here can claim a balance it does not have.
 */
export const journalEntries = sqliteTable(
  "journal_entries",
  {
    id: text("id").primaryKey(), // je_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    entryNo: text("entry_no").notNull().default(""), // JE-2026-0001
    entryDate: text("entry_date").notNull(),
    memo: text("memo"),
    sourceType: text("source_type"), // offering | donation | expense | transfer | adjustment | opening
    sourceId: text("source_id"),
    status: text("status").notNull().default("posted"), // posted | void
    reversalOf: text("reversal_of"),
    voidReason: text("void_reason"),
    // The BIR treatment this entry carries. A rate is only ever read from the
    // dated tax_codes row that was current on `entryDate`.
    taxCodeId: text("tax_code_id"),
    documentKind: text("document_kind"),
    documentNo: text("document_no"),
    vatableMinor: integer("vatable_minor").notNull().default(0),
    vatAmountMinor: integer("vat_amount_minor").notNull().default(0),
    vatExemptMinor: integer("vat_exempt_minor").notNull().default(0),
    zeroRatedMinor: integer("zero_rated_minor").notNull().default(0),
    qbExportId: text("qb_export_id"),
    ...timestamps,
  },
  (table) => [
    index("journal_entries_church_date_idx").on(table.churchId, table.entryDate),
    index("journal_entries_church_source_idx").on(table.churchId, table.sourceType, table.sourceId),
    index("journal_entries_church_export_idx").on(table.churchId, table.qbExportId),
  ],
);

/** One side of an entry. A line is a debit or a credit, never both. */
export const journalLines = sqliteTable(
  "journal_lines",
  {
    id: text("id").primaryKey(), // jl_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    entryId: text("entry_id")
      .notNull()
      .references(() => journalEntries.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => ledgerAccounts.id),
    fundId: text("fund_id").references(() => funds.id, { onDelete: "set null" }),
    debitMinor: integer("debit_minor").notNull().default(0),
    creditMinor: integer("credit_minor").notNull().default(0),
    memo: text("memo"),
    ...timestamps,
  },
  (table) => [
    index("journal_lines_entry_idx").on(table.entryId),
    index("journal_lines_church_account_idx").on(table.churchId, table.accountId),
  ],
);

/**
 * A tax rate that applied from a stated date, with where it came from.
 *
 * A rate is never computed from memory: an entry posted in March keeps the row
 * that was current in March, even after the rate changes.
 */
export const taxCodes = sqliteTable(
  "tax_codes",
  {
    id: text("id").primaryKey(), // tax_<slug>_<code>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // vatable | vat-exempt | zero-rated | income-tax-exempt
    rateBp: integer("rate_bp").notNull().default(0), // basis points: 1200 = 12.00%
    birForm: text("bir_form"),
    effectiveFrom: text("effective_from").notNull(),
    effectiveTo: text("effective_to"),
    source: text("source"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (table) => [uniqueIndex("tax_codes_church_code_from_idx").on(table.churchId, table.code, table.effectiveFrom)],
);

/**
 * A registered receipt or invoice series. Without an Authority to Print there
 * is no official document, however official the paper looks.
 */
export const birDocumentSeries = sqliteTable(
  "bir_document_series",
  {
    id: text("id").primaryKey(), // bds_<slug>_<kind>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    documentKind: text("document_kind").notNull(),
    atpNo: text("atp_no"),
    prefix: text("prefix").notNull().default(""),
    nextNumber: integer("next_number").notNull().default(1),
    padding: integer("padding").notNull().default(6),
    effectiveFrom: text("effective_from"),
    effectiveTo: text("effective_to"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (table) => [uniqueIndex("bir_document_series_church_kind_idx").on(table.churchId, table.documentKind)],
);

/** One BIR return for one period, with the due date it was judged by. */
export const birFilings = sqliteTable(
  "bir_filings",
  {
    id: text("id").primaryKey(), // bif_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    formCode: text("form_code").notNull(), // 2550Q | 1601C | 1701 ...
    periodLabel: text("period_label").notNull(), // 2026-01 | 2026-Q1 | 2026
    periodStart: text("period_start").notNull(),
    periodEnd: text("period_end").notNull(),
    dueDate: text("due_date").notNull(),
    status: text("status").notNull().default("open"), // open | filed | paid | not-required
    amountMinor: integer("amount_minor").notNull().default(0),
    reference: text("reference"),
    filedAt: text("filed_at"),
    notes: text("notes"),
    // Evidence. A generated form is not a filed return: these are what a real
    // submission carries, and `filingEvidenceError` refuses to mark a return
    // filed without them.
    confirmationNo: text("confirmation_no"),
    paymentReference: text("payment_reference"),
    reviewedBy: text("reviewed_by"),
    approvedBy: text("approved_by"),
    reviewedAt: text("reviewed_at"),
    approvedAt: text("approved_at"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("bir_filings_church_form_period_idx").on(table.churchId, table.formCode, table.periodLabel),
    index("bir_filings_church_due_idx").on(table.churchId, table.dueDate),
  ],
);

/**
 * One export per church per period. The unique index is what makes the export
 * idempotent: asking for the same month twice returns the batch that exists
 * instead of posting the church's money into QuickBooks a second time.
 */
export const qbExportBatches = sqliteTable(
  "qb_export_batches",
  {
    id: text("id").primaryKey(), // qbx_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    periodKey: text("period_key").notNull(), // 2026-01
    status: text("status").notNull().default("draft"), // draft | exported | pushed
    entryCount: integer("entry_count").notNull().default(0),
    totalDebitMinor: integer("total_debit_minor").notNull().default(0),
    totalCreditMinor: integer("total_credit_minor").notNull().default(0),
    payloadJson: text("payload_json"),
    reference: text("reference"),
    exportedAt: text("exported_at"),
    pushedAt: text("pushed_at"),
    ...timestamps,
  },
  (table) => [uniqueIndex("qb_export_batches_church_period_idx").on(table.churchId, table.periodKey)],
);

/**
 * Who holds a finance responsibility in a church, and which of the five
 * duties they may perform (count, record, approve, disburse, reconcile).
 */
export const financeAssignments = sqliteTable(
  "finance_assignments",
  {
    id: text("id").primaryKey(), // fas_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    email: text("email"),
    roleSlug: text("role_slug").notNull(),
    permissionsJson: text("permissions_json").notNull(),
    status: text("status").notNull().default("active"), // active | revoked
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_assignments_church_name_idx").on(table.churchId, table.fullName),
    index("finance_assignments_church_role_idx").on(table.churchId, table.roleSlug),
  ],
);

/** Ministries belong to one organization (Worship, Kids, Ushering, ...). */
export const ministries = sqliteTable(
  "ministries",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    ...timestamps,
  },
  (table) => [uniqueIndex("ministries_org_slug_idx").on(table.orgId, table.slug)],
);

/**
 * Church Membership CRM record — one row per person under the church's care,
 * whether or not they hold a CCOS login (infants, visitors and members alike).
 *
 * `permanentMemberNo` is permanent and never reused: it stays bound to the
 * person after an archive and is also the payload of their QR pass. Dates are
 * YYYY-MM-DD text, matching the rest of the app. A member with no ministry is
 * a true NULL, rendered as a blank dash rather than "Unassigned".
 */
export const churchMembers = sqliteTable(
  "church_members",
  {
    id: text("id").primaryKey(), // mem_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    permanentMemberNo: text("permanent_member_no").notNull(), // CCOS-2026-00001

    // The platform-wide person this roll row belongs to. Two churches may each
    // keep "CCOS-2026-00001" for the same person: the number is the church's
    // own convention, while this identity is the one unique person. NULL only
    // for a legacy row that predates the registry; new rows always carry it.
    globalPersonId: text("global_person_id").references(() => memberIdentities.id, {
      onDelete: "set null",
    }),

    // Name and identity
    title: text("title"), // Ptr., Elder, Deacon, Bro., Sis.
    // Mirrors the account card's photo so the directory and check-in show it.
    avatarUrl: text("avatar_url"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email"),
    phone: text("phone"),
    socialMedia: text("social_media"),

    // Demographics and emergency contact
    homeAddress: text("home_address"),
    birthday: text("birthday"),
    civilStatus: text("civil_status"),
    emergencyContact: text("emergency_contact"),
    emergencyPhone: text("emergency_phone"),

    // Household and family ties. The free-text fields are the legacy record
    // and stay readable; `householdId` is the link to the household unit.
    householdName: text("household_name"),
    familyRole: text("family_role"),
    familyNotes: text("family_notes"),
    // Resolved lazily: `households` points back at this table, so a direct
    // reference here would be circular.
    householdId: text("household_id").references((): AnySQLiteColumn => households.id, {
      onDelete: "set null",
    }),
    householdRole: text("household_role"), // head | spouse | child | relative

    // Spiritual journey (the milestones the timeline renders)
    // active | new_convert | visitor | inactive | under_care
    status: text("status").notNull().default("active"),
    firstVisitDate: text("first_visit_date"),
    salvationDate: text("salvation_date"),
    waterBaptismDate: text("water_baptism_date"),
    membershipClassDate: text("membership_class_date"),

    // Serving — NULL ministry stays NULL all the way to the screen
    ministry: text("ministry"),
    servingTitle: text("serving_title"),

    // Confidential pastoral log — only roles allowed to read it may see it
    pastoralNotes: text("pastoral_notes"),
    ...timestamps,
  },
  (table) => [
    // A number is unique inside its own church roll. Two churches each keep
    // their own CCOS-YYYY-NNNNN series, so the index carries the tenant column.
    uniqueIndex("church_members_church_no_idx").on(table.churchId, table.permanentMemberNo),
    index("church_members_church_idx").on(table.churchId),
    // The scanner reaches a roll row from a global identity, so the link is
    // indexed for that lookup rather than scanned row by row.
    index("church_members_identity_idx").on(table.globalPersonId, table.churchId),
    index("church_members_church_status_idx").on(table.churchId, table.status),
    // The member list filters by household, so the pair is indexed like the
    // other tenant-owned columns.
    index("church_members_church_household_idx").on(table.churchId, table.householdId),
  ],
);

/**
 * One family under one church: a head, a spouse, children and relatives.
 *
 * The head is a `church_members` row of the SAME church — the server helper
 * checks the two church ids match, because a foreign key alone would happily
 * point at another tenant's member. Deleting a household clears the members'
 * `household_id` (ON DELETE SET NULL) and never removes a person.
 */
export const households = sqliteTable(
  "households",
  {
    id: text("id").primaryKey(), // hhd_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    familyName: text("family_name").notNull(),
    headMemberId: text("head_member_id").references(() => churchMembers.id, {
      onDelete: "set null",
    }),
    address: text("address"),
    notes: text("notes"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("households_church_name_idx").on(table.churchId, table.familyName),
    index("households_church_head_idx").on(table.churchId, table.headMemberId),
  ],
);

/**
 * One step of a person's spiritual journey, with who officiated and where.
 *
 * A milestone that has been printed carries a certificate number and an issue
 * date. The number is unique inside its church, so the same person can hold a
 * baptism and a wedding certificate without either overwriting the other.
 */
export const memberMilestones = sqliteTable(
  "member_milestones",
  {
    id: text("id").primaryKey(), // mst_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => churchMembers.id, { onDelete: "cascade" }),
    // decision | baptism | dedication | membership-class | wedding
    kind: text("kind").notNull(),
    occurredOn: text("occurred_on").notNull(), // YYYY-MM-DD
    officiant: text("officiant"),
    location: text("location"),
    witness: text("witness"),
    notes: text("notes"),
    certificateNo: text("certificate_no"),
    issuedAt: text("issued_at"),
    ...timestamps,
  },
  (table) => [
    index("member_milestones_member_idx").on(table.churchId, table.memberId, table.occurredOn),
    uniqueIndex("member_milestones_certificate_idx").on(table.churchId, table.certificateNo),
  ],
);

/**
 * A member moving from one church to another.
 *
 * `churchId` is the sending church — the tenant that owns the row — and
 * `toChurchId` is the receiving one. Only the receiving church may accept, and
 * accepting copies the person (and their milestones) into that church while the
 * sending row stays, marked inactive, so neither church loses the history.
 */
export const memberTransfers = sqliteTable(
  "member_transfers",
  {
    id: text("id").primaryKey(), // trf_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    toChurchId: text("to_church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => churchMembers.id, { onDelete: "cascade" }),
    reason: text("reason"),
    // requested | cleared | accepted | declined | cancelled
    status: text("status").notNull().default("requested"),
    requestedBy: text("requested_by"),
    effectiveOn: text("effective_on"),
    clearedBy: text("cleared_by"),
    clearedAt: text("cleared_at"),
    decidedBy: text("decided_by"),
    decidedAt: text("decided_at"),
    decisionNote: text("decision_note"),
    ...timestamps,
  },
  (table) => [
    index("member_transfers_from_idx").on(table.churchId, table.status),
    index("member_transfers_to_idx").on(table.toChurchId, table.status),
  ],
);

/**
 * The member-number counter for one church.
 *
 * Numbers are issued from here, never from the highest row on the roll: a
 * deleted (archived) member takes their number with them, so counting rows
 * would hand their number to the next person. The counter only grows, which
 * keeps every issued number permanent and never reused.
 */
export const memberNumberCounters = sqliteTable("member_number_counters", {
  churchId: text("church_id")
    .primaryKey()
    .references(() => churches.id, { onDelete: "cascade" }),
  lastIssued: integer("last_issued").notNull().default(0),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(current_timestamp)`),
});

/** Application user accounts. Identity comes from WorkOS; rows here hold roles. */
export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    workosUserId: text("workos_user_id").notNull(),
    orgId: text("org_id").references(() => organizations.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    fullName: text("full_name"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (table) => [uniqueIndex("users_workos_user_id_idx").on(table.workosUserId)],
);

/** Roles a user can hold (admin, pastor, ministry leader, member, ...). */
export const roles = sqliteTable("roles", {
  id: text("id").primaryKey(),
  churchId: text("church_id").references(() => churches.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  ...timestamps,
});

/** Which role each user holds, and optionally within which ministry. */
export const userRoles = sqliteTable(
  "user_roles",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    ministryId: text("ministry_id").references(() => ministries.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [uniqueIndex("user_roles_user_role_ministry_idx").on(table.userId, table.roleId, table.ministryId)],
);

/** Account display details and preferences — identity itself stays in WorkOS. */
export const accountProfiles = sqliteTable("account_profiles", {
  id: text("id").primaryKey(),
  workosUserId: text("workos_user_id"),
  fullName: text("full_name").notNull().default(""),
  jobTitle: text("job_title"),
  email: text("email"),
  phone: text("phone"),
  churchName: text("church_name"),
  avatarUrl: text("avatar_url"),
  density: text("density").notNull().default("comfortable"),
  landingPath: text("landing_path").notNull().default("/"),
  sidebarCollapsed: integer("sidebar_collapsed", { mode: "boolean" }).notNull().default(false),
  clock24h: integer("clock_24h", { mode: "boolean" }).notNull().default(false),

  // Console behaviour this person chose for themselves: the theme they read
  // best in (a dark booth, a bright office), and the small confirmations they
  // want (an usher scanning passes, a leader watching the Sunday lineup).
  themeMode: text("theme_mode").notNull().default("light"), // light | dark | system
  scannerBeep: integer("scanner_beep", { mode: "boolean" }).notNull().default(true),
  lineupAlerts: integer("lineup_alerts", { mode: "boolean" }).notNull().default(true),
  eventReminders: integer("event_reminders", { mode: "boolean" }).notNull().default(true),
  givingReceipts: integer("giving_receipts", { mode: "boolean" }).notNull().default(true),

  // Presence shown on the account card: on duty, serving, praying or away.
  dutyStatus: text("duty_status").notNull().default("active"), // active | in_service | in_prayer | off_duty

  // Who to call if something happens to this volunteer at an event or camp.
  emergencyContactName: text("emergency_contact_name"),
  emergencyContactPhone: text("emergency_contact_phone"),
  ...timestamps,
});

/**
 * Platform-tier operators (owner, admin, moderator). They sit above every
 * church tenant, so they are never written into a church's people roll.
 */
export const platformUsers = sqliteTable(
  "platform_users",
  {
    id: text("id").primaryKey(),
    workosUserId: text("workos_user_id").notNull(),
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    platformRole: text("platform_role").notNull().default("moderator"),
    status: text("status").notNull().default("active"),
    createdAt: text("created_at").notNull().default(sql`(current_timestamp)`),
    updatedAt: text("updated_at").notNull().default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("platform_users_workos_idx").on(table.workosUserId),
    uniqueIndex("platform_users_email_idx").on(table.email),
  ],
);

export const platformAuthSessions = sqliteTable("platform_auth_sessions", {
  id: text("id").primaryKey(),
  staffId: text("staff_id").notNull().references(() => platformUsers.id, { onDelete: "cascade" }),
  workosUserId: text("workos_user_id").notNull(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: text("created_at").notNull().default(sql`(current_timestamp)`),
}, t => [index("platform_auth_sessions_staff_idx").on(t.staffId)]);

export const churchAuthSessions = sqliteTable("church_auth_sessions", {
  id: text("id").primaryKey(),
  churchId: text("church_id").notNull().references(() => churches.id, { onDelete: "cascade" }),
  // A tenant person id (ppl_...) or a platform operator id (plt_...).
  // Deliberately not a foreign key to people: a platform operator has no
  // tenant row, and must never be written into one.
  personId: text("person_id").notNull(),
  workosUserId: text("workos_user_id").notNull(),
  expiresAt: integer("expires_at").notNull(),
  isPlatform: integer("is_platform", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull().default(sql`(current_timestamp)`),
});
// Single-use, short-lived tokens for a member who forgot their password.
//
// Only the SHA-256 hash is stored: a leaked database copy cannot be replayed at
// the reset link. The row is claimed once (`usedAt`) and expires after 15
// minutes, so a link sitting in an inbox stops working on its own.
export const passwordResetTokens = sqliteTable(
  "password_reset_tokens",
  {
    id: text("id").primaryKey(),
    churchId: text("church_id").notNull().references(() => churches.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at").notNull(),
    usedAt: integer("used_at"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("password_reset_token_hash_idx").on(t.tokenHash),
    index("password_reset_person_idx").on(t.personId, t.expiresAt),
  ],
);

export const churchAuthThrottle = sqliteTable("church_auth_throttle", {
  // A digest of `<churchId>|<email>`, or `ip|<address>` for the platform-wide
  // counter. The digest alone cannot be read back, so the owner is stored too.
  id: text("id").primaryKey(),
  /** The church this counter belongs to. Null for the platform-wide IP counter. */
  churchId: text("church_id"),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: integer("expires_at").notNull(),
});

// Granular permissions an administrator invented for their own church, e.g.
// a "Weekly offering slip" sign-off. The id is `custom.<slug>` and grants on
// it behave exactly like the built-in resources.
export const customPermissions = sqliteTable("custom_permissions", {
  id: text("id").primaryKey(),
  churchId: text("church_id").notNull().references(() => churches.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull().default(sql`(current_timestamp)`),
}, t => [uniqueIndex("custom_permissions_scope_idx").on(t.churchId, t.name)]);

export const rolePermissions = sqliteTable("role_permissions", {
  id: text("id").primaryKey(),
  churchId: text("church_id").notNull().references(() => churches.id, { onDelete: "cascade" }),
  roleId: text("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  resource: text("resource").notNull(),
  action: text("action").notNull(),
}, t => [uniqueIndex("role_permissions_scope_idx").on(t.churchId, t.roleId, t.resource, t.action)]);

/**
 * One appointment of one role to one person.
 *
 * A person holds several of these at once - a Treasurer who is also a Youth
 * Leader - and the permissions of every live row are merged. Uniqueness is per
 * person *and* role, so the same role is never filed twice, and the row keeps the
 * appointment's own history: when it began, when it lapses, who made it, and
 * whether it was revoked. A revoked row stays behind so the audit reads.
 */
export const personRoleAssignments = sqliteTable("person_role_assignments", {
  id: text("id").primaryKey(),
  churchId: text("church_id").notNull().references(() => churches.id, { onDelete: "cascade" }),
  personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
  roleId: text("role_id").notNull().references(() => roles.id, { onDelete: "restrict" }),
  status: text("status").notNull().default("active"),
  assignedAt: text("assigned_at").notNull().default(""),
  expiresAt: text("expires_at"),
  assignedBy: text("assigned_by").notNull().default(""),
  scope: text("scope").notNull().default("church"),
}, t => [
  uniqueIndex("person_role_unique_idx").on(t.churchId, t.personId, t.roleId),
  index("person_role_person_idx").on(t.churchId, t.personId, t.status),
]);

export const userPermissionOverrides = sqliteTable("user_permission_overrides", {
  id: text("id").primaryKey(),
  churchId: text("church_id").notNull().references(() => churches.id, { onDelete: "cascade" }),
  personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
  resource: text("resource").notNull(),
  action: text("action").notNull(),
  effect: text("effect").notNull(),
  reason: text("reason").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`(current_timestamp)`),
}, t => [uniqueIndex("user_override_scope_idx").on(t.churchId, t.personId, t.resource, t.action)]);

export const moduleHeads = sqliteTable("module_heads", {
  id: text("id").primaryKey(),
  churchId: text("church_id").notNull().references(() => churches.id, { onDelete: "cascade" }),
  personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
  resource: text("resource").notNull(),
  customTitle: text("custom_title").notNull(),
  canDelegate: integer("can_delegate", { mode: "boolean" }).notNull().default(false),
}, t => [uniqueIndex("module_head_scope_idx").on(t.churchId, t.personId, t.resource)]);

/**
 * One IT / support ticket raised from a church portal.
 *
 * The row always carries `churchId`, so a church reads only its own tickets.
 * The reporter's name and email are snapshotted: the ticket stays readable even
 * if that person later leaves the roll.
 */
export const supportTickets = sqliteTable(
  "support_tickets",
  {
    id: text("id").primaryKey(),
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    // Platform-wide number (TCK-1001 style), quoted on the phone.
    ticketNumber: integer("ticket_number").notNull(),
    createdByPersonId: text("created_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    createdByName: text("created_by_name").notNull(),
    createdByEmail: text("created_by_email").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    // bug | feature_request | question | access_issue
    type: text("type").notNull().default("bug"),
    // membership | attendance | events | finance | ministries | domains | general
    module: text("module").notNull().default("general"),
    // low | normal | high | urgent
    priority: text("priority").notNull().default("normal"),
    // open | in_review | in_progress | resolved
    status: text("status").notNull().default("open"),
    assignedStaffId: text("assigned_staff_id").references(() => platformUsers.id, {
      onDelete: "set null",
    }),
    // JSON snapshot: the screen, browser and role the reporter was on.
    systemContext: text("system_context"),
    resolvedAt: text("resolved_at"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("support_tickets_number_idx").on(table.ticketNumber),
    index("support_tickets_church_idx").on(table.churchId, table.status),
    index("support_tickets_status_idx").on(table.status, table.createdAt),
  ],
);

/**
 * One message under one ticket: a public reply the church can read, or an
 * internal staff note (`is_internal = 1`) that never leaves the console.
 */
export const supportTicketMessages = sqliteTable(
  "support_ticket_messages",
  {
    id: text("id").primaryKey(),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    // Repeated here so the thread is tenant-filterable without a join.
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    // church_user | platform_staff
    senderType: text("sender_type").notNull(),
    senderId: text("sender_id").notNull(),
    senderName: text("sender_name").notNull(),
    message: text("message").notNull(),
    isInternal: integer("is_internal", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().default(sql`(current_timestamp)`),
  },
  (table) => [index("support_ticket_messages_ticket_idx").on(table.ticketId, table.createdAt)],
);

/**
 * The church's public landing page: the website a visitor sees when they open
 * the church's own address while signed out.
 *
 * One row per church. `servicesJson`, `announcementsJson` and
 * `givingChannelsJson` hold lists, so an admin can add service times, bulletins
 * and giving channels without a migration each time.
 */
export const churchLandingPages = sqliteTable(
  "church_landing_pages",
  {
    id: text("id").primaryKey(), // clp_<slug>_<nn>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    isPublished: integer("is_published").notNull().default(1),

    // Hero
    heroBadge: text("hero_badge"),
    heroTitle: text("hero_title"),
    heroSubtitle: text("hero_subtitle"),
    heroImageUrl: text("hero_image_url"),
    heroPrimaryCtaText: text("hero_primary_cta_text"),
    heroPrimaryCtaLink: text("hero_primary_cta_link"),
    heroSecondaryCtaText: text("hero_secondary_cta_text"),
    heroSecondaryCtaLink: text("hero_secondary_cta_link"),

    // Lists, kept as JSON: services, announcements, giving channels.
    servicesJson: text("services_json").notNull().default("[]"),
    announcementsJson: text("announcements_json").notNull().default("[]"),
    givingChannelsJson: text("giving_channels_json").notNull().default("[]"),

    // Pastoral welcome
    pastorName: text("pastor_name"),
    pastorTitle: text("pastor_title"),
    pastorImageUrl: text("pastor_image_url"),
    pastorGreeting: text("pastor_greeting"),
    pastorMessage: text("pastor_message"),
    pastorQuote: text("pastor_quote"),

    // Giving
    givingTitle: text("giving_title"),
    givingVerse: text("giving_verse"),
    givingInstructions: text("giving_instructions"),

    // Campus & contact
    campusAddress: text("campus_address"),
    googleMapsUrl: text("google_maps_url"),
    contactPhone: text("contact_phone"),
    contactEmail: text("contact_email"),
    facebookUrl: text("facebook_url"),
    youtubeUrl: text("youtube_url"),
    instagramUrl: text("instagram_url"),

    updatedBy: text("updated_by"),
    ...timestamps,
  },
  (table) => [uniqueIndex("church_landing_pages_church_idx").on(table.churchId)],
);

/**
 * A church applying for its own portal from the public website.
 *
 * Nothing is created until a platform developer approves the row: the tenant,
 * its finance accounts, its WorkOS identity and its member roll are all made at
 * that moment (see `approvePortalRequest`). The application is kept in the words
 * that were submitted, because it is the record of what a pastor asked for — not
 * a copy of the tenant it becomes.
 */
export const churchPortalRequests = sqliteTable(
  "church_portal_requests",
  {
    id: text("id").primaryKey(), // req_<random>
    churchName: text("church_name").notNull(),
    // The address they want: "cornerstone-qc" → cornerstone-qc.<platform domain>
    desiredSlug: text("desired_slug").notNull(),
    denominationOrNetwork: text("denomination_or_network"),
    city: text("city").notNull(),
    province: text("province").notNull(),
    country: text("country").notNull().default("Philippines"),

    // Who is asking, and in what seat — this person becomes the first admin.
    requesterFullName: text("requester_full_name").notNull(),
    requesterRole: text("requester_role").notNull(),
    requesterEmail: text("requester_email").notNull(),
    requesterPhone: text("requester_phone").notNull(),

    approxCongregationSize: text("approx_congregation_size").notNull(),
    currentSystemUsed: text("current_system_used"),
    requestReason: text("request_reason").notNull(),
    targetLaunchDate: text("target_launch_date"),
    // JSON list of module ids the church wants first.
    priorityModules: text("priority_modules"),

    // pending | under_review | approved | provisioned | rejected
    status: text("status").notNull().default("pending"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: text("reviewed_at"),
    reviewerNotes: text("reviewer_notes"),
    rejectionReason: text("rejection_reason"),

    provisionedChurchId: text("provisioned_church_id").references(() => churches.id),
    provisionedAt: text("provisioned_at"),

    // Kept for the abuse trail: three submissions per address per ten minutes.
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps,
  },
  (table) => [
    index("church_portal_requests_status_idx").on(table.status, table.createdAt),
    index("church_portal_requests_slug_idx").on(table.desiredSlug),
    index("church_portal_requests_church_idx").on(table.provisionedChurchId),
  ],
);

/**
 * Prayer requests — the public wall, the intercessory team and the pastors-only
 * vault all read this one table.
 *
 * `confidentiality` is the wall a request lives on, and it is never a public
 * request with a flag on it: a pastors-only need is not in the public rows at
 * all, so a screen that forgets to check cannot leak it. `personId` is empty for
 * a guest who typed their name into the church website.
 */
export const prayerRequests = sqliteTable(
  "prayer_requests",
  {
    id: text("id").primaryKey(), // prq_...
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    // The member who asked, when they were signed in. Null for a guest.
    personId: text("person_id").references(() => people.id, { onDelete: "set null" }),

    // Who asked. Kept as typed: a submitted request is a record of what was sent.
    requesterName: text("requester_name").notNull(),
    requesterEmail: text("requester_email"),
    requesterPhone: text("requester_phone"),
    isAnonymous: integer("is_anonymous", { mode: "boolean" }).notNull().default(false),
    // landing_page | portal — where the request came from.
    submissionSource: text("submission_source").notNull().default("portal"),

    // What was asked.
    title: text("title").notNull(),
    description: text("description").notNull(),
    category: text("category").notNull().default("general"),
    // public | intercessory | pastoral
    confidentiality: text("confidentiality").notNull().default("public"),
    // normal | urgent | critical
    urgency: text("urgency").notNull().default("normal"),

    // Lifecycle. A screened public request keeps `is_approved` at 0 until a staff
    // member reads it, so the wall never has to guess who moderated what.
    // active | answered | archived
    status: text("status").notNull().default("active"),
    isApproved: integer("is_approved", { mode: "boolean" }).notNull().default(true),
    prayerCount: integer("prayer_count").notNull().default(0),

    praiseReport: text("praise_report"),
    answeredAt: text("answered_at"),

    // Pastoral follow-up: who is carrying it, and what they wrote down.
    assignedPastorId: text("assigned_pastor_id").references(() => people.id, { onDelete: "set null" }),
    pastoralNotes: text("pastoral_notes"),

    // The abuse trail for public submissions: three per address per hour.
    ipAddress: text("ip_address"),
    ...timestamps,
  },
  (table) => [
    // Each tab reads one church, one wall, its live requests.
    index("prayer_requests_church_idx").on(table.churchId, table.confidentiality, table.status),
    // The public wall asks for one church's approved requests, newest first.
    index("prayer_requests_wall_idx").on(table.churchId, table.isApproved, table.createdAt),
    // The hourly limit counts one address's recent submissions.
    index("prayer_requests_ip_idx").on(table.churchId, table.ipAddress, table.createdAt),
  ],
);

/**
 * One row per person who prayed, so a refresh cannot inflate a count.
 *
 * A guest has no `personId`, so they are told apart by a hash of their address
 * and browser instead — enough to stop a double tap, and nothing a person could
 * be identified by later.
 */
export const prayerInteractions = sqliteTable(
  "prayer_interactions",
  {
    id: text("id").primaryKey(), // pin_...
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    prayerRequestId: text("prayer_request_id")
      .notNull()
      .references(() => prayerRequests.id, { onDelete: "cascade" }),
    personId: text("person_id").references(() => people.id, { onDelete: "set null" }),
    visitorHash: text("visitor_hash"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    // A member counts once per request, however many times they tap.
    uniqueIndex("prayer_interactions_person_idx").on(table.prayerRequestId, table.personId),
    // And a guest counts once per browser.
    uniqueIndex("prayer_interactions_visitor_idx").on(table.prayerRequestId, table.visitorHash),
  ],
);

export type Organization = typeof organizations.$inferSelect;
export type PrayerRequestRow = typeof prayerRequests.$inferSelect;
export type PrayerInteractionRow = typeof prayerInteractions.$inferSelect;
export type ChurchPortalRequestRow = typeof churchPortalRequests.$inferSelect;
export type ChurchRow = typeof churches.$inferSelect;
export type ChurchAdminRow = typeof churchAdmins.$inferSelect;
export type PersonRow = typeof people.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;
export type FundRow = typeof funds.$inferSelect;
export type FinanceAccountRow = typeof financeAccounts.$inferSelect;
export type OfferingBatchRow = typeof offeringBatches.$inferSelect;
export type DonationRow = typeof donations.$inferSelect;
export type ExpenseRow = typeof expenses.$inferSelect;
export type FinanceTransactionRow = typeof financeTransactions.$inferSelect;
export type BudgetRow = typeof budgets.$inferSelect;
export type FinanceAssignmentRow = typeof financeAssignments.$inferSelect;
export type MinistryRow = typeof ministries.$inferSelect;
export type ChurchMemberRow = typeof churchMembers.$inferSelect;
export type MemberMilestoneRow = typeof memberMilestones.$inferSelect;
export type SupportTicketRow = typeof supportTickets.$inferSelect;
export type ChurchLandingPageRow = typeof churchLandingPages.$inferSelect;
export type SupportTicketMessageRow = typeof supportTicketMessages.$inferSelect;
export type MemberTransferRow = typeof memberTransfers.$inferSelect;
export type HouseholdRow = typeof households.$inferSelect;
export type MemberNumberCounterRow = typeof memberNumberCounters.$inferSelect;
export type ChurchEventRow = typeof churchEvents.$inferSelect;
export type EventCheckinRow = typeof eventCheckins.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type RoleRow = typeof roles.$inferSelect;
export type AccountProfileRow = typeof accountProfiles.$inferSelect;

// ---------------------------------------------------------------------------
// Data privacy (RA 10173)
//
// A church is the personal information controller and CCOS is only its
// processor, so the platform has to keep three proofs: what a person agreed to,
// who looked at their sensitive records, and what they asked us to correct or
// erase. None of it is derived — every row here is written when the event
// happens, because a consent nobody recorded is a consent that cannot be shown.
// ---------------------------------------------------------------------------

/**
 * One agreement, as it was made.
 *
 * A row is never edited into a different agreement: revoking sets `revokedAt`
 * and the next consent is a new row, so the history stays as it happened. The
 * three toggles are the choices a member makes separately, because agreeing to
 * be in the directory is not the same as agreeing to appear in a video.
 */
export const memberConsentRecords = sqliteTable(
  "member_consent_records",
  {
    id: text("id").primaryKey(), // cst_<church>_<uuid>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    // The roll row and the portal row are both optional: a visitor may consent
    // to a QR check-in before any member record exists for them.
    memberId: text("member_id").references(() => churchMembers.id, { onDelete: "cascade" }),
    personId: text("person_id").references(() => people.id, { onDelete: "set null" }),
    // membership_onboarding | qr_checkin | media_release | prayer_wall | directory_listing
    consentType: text("consent_type").notNull(),
    version: text("version").notNull().default("2026.1"),
    granted: integer("granted", { mode: "boolean" }).notNull().default(true),
    allowDirectoryListing: integer("allow_directory_listing", { mode: "boolean" })
      .notNull()
      .default(false),
    allowMediaRelease: integer("allow_media_release", { mode: "boolean" })
      .notNull()
      .default(false),
    allowBroadcastSms: integer("allow_broadcast_sms", { mode: "boolean" })
      .notNull()
      .default(true),
    // web_portal | kiosk | paper_signed | admin_entry
    capturedVia: text("captured_via").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    witnessedByAdminId: text("witnessed_by_admin_id"),
    grantedAt: text("granted_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    revokedAt: text("revoked_at"),
  },
  (table) => [
    index("consent_church_member_idx").on(table.churchId, table.memberId),
    index("consent_type_idx").on(table.churchId, table.consentType),
  ],
);

/**
 * A visitor's cookie choice, kept where it can be produced later.
 *
 * Deliberately platform-level and not church-scoped: the person answering a
 * cookie banner on a public page has no church and no account, and attaching
 * them to a tenant would invent a relationship that does not exist.
 *
 * Nothing identifying is stored. `subjectKey` is a random value the visitor's
 * own browser makes up, so two rows from one browser can be told apart from two
 * rows from two browsers without learning who either person is. No IP address
 * and no user agent, because the proof does not need them. `createdAt` is our
 * clock and is the one that stands up as evidence; `decidedAt` is the browser's
 * and is kept only so the screen can say when the person believes they chose.
 */
export const cookieConsentRecords = sqliteTable(
  "cookie_consent_records",
  {
    id: text("id").primaryKey(),
    subjectKey: text("subject_key").notNull(),
    bannerVersion: text("banner_version").notNull(),
    // accept_all | decline_all | custom — how the decision was made, which
    // answers a different question from which categories ended up on.
    decision: text("decision").notNull(),
    functional: integer("functional", { mode: "boolean" }).notNull().default(false),
    analytics: integer("analytics", { mode: "boolean" }).notNull().default(false),
    marketing: integer("marketing", { mode: "boolean" }).notNull().default(false),
    siteHost: text("site_host"),
    decidedAt: text("decided_at").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("cookie_consent_subject_idx").on(table.subjectKey, table.bannerVersion, table.decidedAt),
    index("cookie_consent_created_idx").on(table.createdAt),
  ],
);

/**
 * A read of sensitive records, kept for the same reason a ledger is kept.
 *
 * `audit_logs` already records changes; this table records looking, because the
 * law gives a person the right to ask who saw their file. `justification` is
 * what the reader typed when the record is confidential — asking for a reason is
 * what stops a curious browse.
 */
export const dataAccessLogs = sqliteTable(
  "data_access_logs",
  {
    id: text("id").primaryKey(), // acc_<church>_<uuid>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    actorEmail: text("actor_email").notNull(),
    actorRole: text("actor_role").notNull(),
    // read_pastoral | export_directory | export_member | view_finance | generate_qr | erase_member
    action: text("action").notNull(),
    // church_members | pastoral_notes | offering_batches | member_export
    resource: text("resource").notNull(),
    targetEntityId: text("target_entity_id"),
    targetMemberNo: text("target_member_no"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    justification: text("justification"),
    timestamp: text("timestamp")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("access_logs_church_idx").on(table.churchId, table.timestamp),
    index("access_logs_actor_idx").on(table.actorEmail, table.action),
  ],
);

/**
 * A person asking the church to correct or erase what it holds about them.
 *
 * The request is a row, not an email, so nothing is lost in an inbox and the
 * decision carries a name and a date. Erasure is worked through this queue and
 * never by deleting the roll row: the permanent member number has to survive so
 * the numbering series stays honest.
 */
export const memberDataRequests = sqliteTable(
  "member_data_requests",
  {
    id: text("id").primaryKey(), // dpr_<church>_<uuid>
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    memberId: text("member_id").references(() => churchMembers.id, { onDelete: "set null" }),
    memberNo: text("member_no"),
    // correction | erasure
    requestType: text("request_type").notNull(),
    requestedByEmail: text("requested_by_email").notNull(),
    // The change the person asked for, as field/value pairs.
    details: text("details"),
    reason: text("reason"),
    // pending | approved | rejected | completed
    status: text("status").notNull().default("pending"),
    decidedBy: text("decided_by"),
    decidedAt: text("decided_at"),
    decisionNote: text("decision_note"),
    completedAt: text("completed_at"),
    ...timestamps,
  },
  (table) => [
    index("data_requests_church_idx").on(table.churchId, table.status),
    index("data_requests_member_idx").on(table.churchId, table.memberId),
  ],
);

export type MemberConsentRow = typeof memberConsentRecords.$inferSelect;
export type DataAccessLogRow = typeof dataAccessLogs.$inferSelect;
export type MemberDataRequestRow = typeof memberDataRequests.$inferSelect;

/**
 * The church's Data Protection Officer, and what the church has published.
 *
 * One row per church: the NPC expects a named person to be reachable when
 * something goes wrong, and an unnamed officer is the same as none. The row also
 * holds the incident log, because a breach record has to outlive the email that
 * announced it.
 */
export const churchPrivacySettings = sqliteTable("church_privacy_settings", {
  churchId: text("church_id")
    .primaryKey()
    .references(() => churches.id, { onDelete: "cascade" }),
  dpoName: text("dpo_name"),
  dpoEmail: text("dpo_email"),
  dpoPhone: text("dpo_phone"),
  // Where the church keeps its privacy manual, if it has written one.
  privacyManualUrl: text("privacy_manual_url"),
  // A running note of incidents, as JSON: what happened and what was decided.
  incidentLog: text("incident_log"),
  ...timestamps,
});

export type ChurchPrivacySettingsRow = typeof churchPrivacySettings.$inferSelect;

/**
 * Organizational grouping, top level: a region holds districts.
 *
 * A region is an administrative grouping, never a data tenant. It answers "which
 * churches does this leader oversee?", not "whose records are these?".
 */
/**
 * An organization is the ownership boundary a mother church governs.
 *
 * Regions, districts and churches say how churches are grouped for
 * administration; an organization says whose records those churches are and
 * which governance model their parent may apply. `headquartersChurchId` is the
 * mother church / headquarters, when the organization has one.
 *
 * `governance` is configurable rather than fixed, because another denomination
 * may run a federation or fully independent churches on the same engine.
 *
 * The unique name/slug and `onDelete: "set null"` from churches are both
 * deliberate: an organization is never dissolved by cascade.
 */
export const organizations = sqliteTable(
  "organizations",
  {
    id: text("id").primaryKey(), // org_<uuid>
    name: text("name").notNull(),
    slug: text("slug").notNull(), // permanent address, like a church slug
    governance: text("governance").notNull().default("centralized"), // centralized | federated | independent | hybrid
    headquartersChurchId: text("headquarters_church_id").references(
      (): AnySQLiteColumn => churches.id,
      { onDelete: "set null" },
    ),
    description: text("description"),
    // A mother organization may itself be the taxpayer, with the local churches
    // holding no registration of their own. Nullable: an organization that is
    // not the taxpayer leaves these empty and each church keeps its own.
    birRegisteredName: text("bir_registered_name"),
    birTin: text("bir_tin"),
    birRdoCode: text("bir_rdo_code"),
    birExemptionBasis: text("bir_exemption_basis"),
    countryCode: text("country_code"),
    status: text("status").notNull().default("active"), // active | archived
    ...timestamps,
  },
  (table) => [
    uniqueIndex("organizations_name_idx").on(table.name),
    uniqueIndex("organizations_slug_idx").on(table.slug),
    index("organizations_governance_idx").on(table.governance),
    index("organizations_status_idx").on(table.status),
  ],
);

export const regions = sqliteTable(
  "regions",
  {
    id: text("id").primaryKey(), // rgn_<uuid>
    name: text("name").notNull(),
    description: text("description"),
    countryCode: text("country_code"), // ISO 3166-1 alpha-2, e.g. PH
    status: text("status").notNull().default("active"), // active | archived
    ...timestamps,
  },
  (table) => [
    uniqueIndex("regions_name_idx").on(table.name),
    index("regions_status_idx").on(table.status),
  ],
);

/**
 * A district belongs to exactly one region and holds churches.
 *
 * `onDelete: "restrict"` on the region is deliberate: deleting a region must not
 * silently orphan or delete the districts (and their churches) underneath it.
 */
export const districts = sqliteTable(
  "districts",
  {
    id: text("id").primaryKey(), // dst_<uuid>
    regionId: text("region_id")
      .notNull()
      .references(() => regions.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull().default("active"), // active | archived
    ...timestamps,
  },
  (table) => [
    // A district name only has to be unique inside its own region, because two
    // regions may each have a "Central" district.
    uniqueIndex("districts_region_name_idx").on(table.regionId, table.name),
    index("districts_region_status_idx").on(table.regionId, table.status),
  ],
);

/**
 * A recorded link between two churches: mother/daughter, church plant, partner
 * or affiliated.
 *
 * Both ends stay independent tenants. The link is stored here — separately from
 * the region/district grouping — on purpose: a mother church may plant a
 * daughter in another district or region, and a relationship must survive an
 * organizational re-shuffle without moving anyone's records.
 *
 * Removing a link sets `status` to `ended` and stamps `endedAt`: history stays,
 * and neither church is touched. The row's rules (no self-link, no circle, no
 * duplicate) live in `features/organization/organization-directory.ts`.
 */
export const churchRelationships = sqliteTable(
  "church_relationships",
  {
    id: text("id").primaryKey(), // rel_<uuid>
    parentChurchId: text("parent_church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    childChurchId: text("child_church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    relationshipType: text("relationship_type").notNull(), // mother-daughter | church-plant | partner | affiliated
    status: text("status").notNull().default("active"), // active | ended
    notes: text("notes"),
    createdBy: text("created_by"), // platform staff email that recorded it
    endedAt: text("ended_at"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("church_relationships_pair_idx").on(
      table.parentChurchId,
      table.childChurchId,
      table.relationshipType,
    ),
    index("church_relationships_parent_idx").on(table.parentChurchId, table.status),
    index("church_relationships_child_idx").on(table.childChurchId, table.status),
  ],
);

/**
 * How far one platform staff member's authority reaches.
 *
 * The platform tiers in `platform_users.platform_role` say what a person may do
 * (read, write, manage staff). This table says where: everywhere, one region, one
 * district, or one church. A row with `level = 'platform'` keeps today's global
 * reach.
 *
 * Exactly one scope column is set, matching `level`, and the check below names
 * that pairing. Records themselves stay guarded by church-level permissions: a
 * regional leader sees which churches exist, not what is inside their pastoral
 * notes.
 */
export const organizationalMemberships = sqliteTable(
  "organizational_memberships",
  {
    id: text("id").primaryKey(), // orm_<uuid>
    staffId: text("staff_id")
      .notNull()
      .references(() => platformUsers.id, { onDelete: "cascade" }),
    level: text("level").notNull(), // platform | region | district | church
    regionId: text("region_id").references(() => regions.id, { onDelete: "cascade" }),
    districtId: text("district_id").references(() => districts.id, { onDelete: "cascade" }),
    churchId: text("church_id").references(() => churches.id, { onDelete: "cascade" }),
    title: text("title"), // the seat as the person describes it, e.g. "Regional Overseer"
    status: text("status").notNull().default("active"), // active | revoked
    ...timestamps,
  },
  (table) => [
    // One live seat per place per person, so a leader cannot be granted the same
    // region twice and end up with two rows to keep in step.
    uniqueIndex("organizational_memberships_scope_idx").on(
      table.staffId,
      table.level,
      table.regionId,
      table.districtId,
      table.churchId,
    ),
    index("organizational_memberships_staff_idx").on(table.staffId, table.status),
  ],
);

export type RegionRow = typeof regions.$inferSelect;
export type DistrictRow = typeof districts.$inferSelect;
export type ChurchRelationshipRow = typeof churchRelationships.$inferSelect;
export type OrganizationalMembershipRow = typeof organizationalMemberships.$inferSelect;

/**
 * One message waiting to leave the platform.
 *
 * The row is the message: a queue holds only the job id, so a retry re-reads the
 * same words instead of trusting a copy that may have drifted, and a delivery
 * that never happened stays visible in the table rather than vanishing with a
 * lost queue message. `dedupe_key` is what stops a retried request from sending
 * a pastor two copies of the same welcome.
 */
export const notificationJobs = sqliteTable(
  "notification_jobs",
  {
    id: text("id").primaryKey(), // ntj_<uuid>
    churchId: text("church_id").references(() => churches.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // welcome | portal_received | portal_decision | password_reset | crisis_alert …
    channel: text("channel").notNull().default("email"), // email | in_app
    toAddress: text("to_address").notNull(),
    subject: text("subject").notNull(),
    html: text("html").notNull(),
    textBody: text("text_body"),
    churchName: text("church_name"),
    replyTo: text("reply_to"),
    dedupeKey: text("dedupe_key"),
    status: text("status").notNull().default("queued"), // queued | sending | sent | failed | skipped
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    providerId: text("provider_id"), // Resend's id, when it accepted the message
    scheduledFor: text("scheduled_for"), // null = as soon as possible
    sentAt: text("sent_at"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("notification_jobs_dedupe_idx").on(table.dedupeKey),
    index("notification_jobs_status_idx").on(table.status, table.scheduledFor),
    index("notification_jobs_church_idx").on(table.churchId, table.createdAt),
  ],
);

/**
 * A short message a person reads inside the app.
 *
 * Routine updates belong here rather than in an inbox: an email for every roster
 * reminder trains people to ignore the mail that matters.
 */
export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(), // ntf_<uuid>
    churchId: text("church_id").references(() => churches.id, { onDelete: "cascade" }),
    personId: text("person_id").references((): AnySQLiteColumn => people.id, {
      onDelete: "cascade",
    }), // null = everyone in the church
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    actionUrl: text("action_url"),
    readAt: text("read_at"),
    ...timestamps,
  },
  (table) => [
    index("notifications_person_idx").on(table.churchId, table.personId, table.readAt),
    index("notifications_church_idx").on(table.churchId, table.createdAt),
  ],
);

/**
 * A record of every scheduled or background run.
 *
 * A cron that silently stops is the hardest failure to notice, so each run
 * writes its outcome and the health dashboard reads the latest per job. A run
 * that never started simply has no row — the absence is the alarm.
 */
export const jobRuns = sqliteTable(
  "job_runs",
  {
    id: text("id").primaryKey(), // job_<uuid>
    job: text("job").notNull(), // retention | reminders | birthdays | cleanup | health | delivery_retry
    status: text("status").notNull(), // ok | failed | skipped
    detail: text("detail"),
    durationMs: integer("duration_ms"),
    startedAt: text("started_at").notNull(),
    finishedAt: text("finished_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [index("job_runs_job_idx").on(table.job, table.startedAt)],
);

/**
 * A member's second tie to a church.
 *
 * The member stays one row in `church_members`; this table says the same person
 * also belongs to another church in the same organization, and what their role
 * there is. Ending a tie keeps the row, so the history survives.
 */
export const memberAffiliations = sqliteTable(
  "member_affiliations",
  {
    id: text("id").primaryKey(), // aff_<uuid>
    memberId: text("member_id")
      .notNull()
      .references(() => churchMembers.id, { onDelete: "cascade" }),
    churchId: text("church_id")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    // 'primary' | 'participating'
    role: text("role").notNull().default("participating"),
    status: text("status").notNull().default("active"), // active | ended
    startedOn: text("started_on"),
    endedOn: text("ended_on"),
    notes: text("notes"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("member_affiliations_unique_idx").on(table.memberId, table.churchId, table.role),
    index("member_affiliations_church_idx").on(table.churchId, table.status),
    index("member_affiliations_member_idx").on(table.memberId, table.status),
  ],
);

export type MemberAffiliationRow = typeof memberAffiliations.$inferSelect;

// Global member identity registry (multi-church identity architecture, phase 1).
//
// One row per person for the whole platform, and deliberately almost empty: the
// church's own record stays in `church_members`, so a name, an address or a
// ministry is never copied here and never needs keeping in step. `mergedIntoId`
// is set when two identities turn out to be one person; nothing is ever deleted.
export const memberIdentities = sqliteTable(
  "member_identities",
  {
    id: text("id").primaryKey(), // per_<church member id> or per_<random>
    status: text("status").notNull().default("active"), // active | merged | erased
    mergedIntoId: text("merged_into_id").references((): AnySQLiteColumn => memberIdentities.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (table) => [index("member_identities_status_idx").on(table.status)],
);

export type MemberIdentityRow = typeof memberIdentities.$inferSelect;

// Permanent QR credentials (multi-church identity architecture, phase 2).
//
// Only the SHA-256 hash of the token is stored, exactly like the password reset
// tokens: a leaked database copy contains no usable credential. One token
// resolves to one identity, and a token is never derived from a member number,
// so two churches sharing "CCOS-2026-00001" cannot collide.
export const memberQrTokens = sqliteTable(
  "member_qr_tokens",
  {
    id: text("id").primaryKey(), // qr_<random>
    tokenHash: text("token_hash").notNull(), // SHA-256 hex of the token
    identityId: text("identity_id")
      .notNull()
      .references(() => memberIdentities.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("active"), // active | revoked
    revokedAt: text("revoked_at"),
    revokedReason: text("revoked_reason"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("member_qr_tokens_hash_idx").on(table.tokenHash),
    index("member_qr_tokens_identity_idx").on(table.identityId, table.status),
  ],
);

export type MemberQrTokenRow = typeof memberQrTokens.$inferSelect;

// Every scan of a permanent pass (identity architecture, phase 4).
//
// A scan asks the platform who a person is, so the trail records the outcome
// and its reason — never the token, and never the person's details. A scan of
// an invented code names no credential, which is why `credentialId` is nullable.
export const qrScanLogs = sqliteTable(
  "qr_scan_logs",
  {
    id: text("id").primaryKey(), // qsl_<random>
    credentialId: text("credential_id").references(() => memberQrTokens.id, {
      onDelete: "set null",
    }),
    churchId: text("church_id").references(() => churches.id, { onDelete: "cascade" }),
    operation: text("operation").notNull().default("resolve"),
    outcome: text("outcome").notNull(), // matched | unknown | revoked | not_a_member
    reasonCode: text("reason_code"),
    scannedAt: text("scanned_at").notNull(),
    ...timestamps,
  },
  (table) => [
    index("qr_scan_logs_church_idx").on(table.churchId, table.scannedAt),
    index("qr_scan_logs_outcome_idx").on(table.outcome, table.scannedAt),
  ],
);

export type QrScanLogRow = typeof qrScanLogs.$inferSelect;

// Verified identity links (identity architecture, phase 5).
//
// Two churches can each register the same human being, and neither may see the
// other's roll. When the office is satisfied they are one person, the losing
// identity keeps its row and points at the survivor - so an old card, a scan log
// and a past export all still resolve instead of becoming dangling text.
// Acceptance is recorded here, with who decided it.
export const identityLinkRequests = sqliteTable(
  "identity_link_requests",
  {
    id: text("id").primaryKey(), // lnk_<random>
    sourceIdentityId: text("source_identity_id")
      .notNull()
      .references(() => memberIdentities.id, { onDelete: "cascade" }),
    targetIdentityId: text("target_identity_id")
      .notNull()
      .references(() => memberIdentities.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("approved"), // approved | undone
    reason: text("reason"),
    linkedBy: text("linked_by"),
    decidedAt: text("decided_at"),
    ...timestamps,
  },
  (table) => [
    index("identity_link_requests_pair_idx").on(table.sourceIdentityId, table.targetIdentityId),
  ],
);

export type IdentityLinkRequestRow = typeof identityLinkRequests.$inferSelect;

// Governance policies (governance architecture, phase 6).
//
// `churchId` empty means the row is the organization's own rule for every unit
// beneath it; a row with `churchId` set is that unit's own choice. The answer a
// unit actually lives under is resolved at read time by `resolvePolicy`, never
// stored, so a change to the governance model cannot leave a stale answer.
export const organizationalPolicies = sqliteTable(
  "organizational_policies",
  {
    id: text("id").primaryKey(), // pol_<uuid>
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    churchId: text("church_id").references(() => churches.id, { onDelete: "cascade" }),
    policyKey: text("policy_key").notNull(),
    state: text("state").notNull().default("inherited"), // inherited | customized | restricted
    decidedBy: text("decided_by"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("organizational_policies_org_idx").on(table.organizationId, table.policyKey),
    uniqueIndex("organizational_policies_church_idx").on(table.churchId, table.policyKey),
    index("organizational_policies_key_idx").on(table.organizationId, table.policyKey, table.state),
  ],
);

/** Every change to a policy, so none of them is silent. */
export const policyVersions = sqliteTable(
  "policy_versions",
  {
    id: text("id").primaryKey(), // pvr_<uuid>
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    churchId: text("church_id").references(() => churches.id, { onDelete: "cascade" }),
    policyKey: text("policy_key").notNull(),
    fromState: text("from_state"), // null = there was no rule before this
    toState: text("to_state").notNull(),
    actor: text("actor"),
    note: text("note"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("policy_versions_org_idx").on(table.organizationId, table.createdAt),
    index("policy_versions_church_idx").on(table.churchId, table.createdAt),
  ],
);

// One email address = one login, platform-wide.
//
// The problem this fixes: WorkOS keys a person by email, but every row that
// points at a login (`people`, `church_admins`, `church_members`) belongs to a
// church. Nothing recorded that the same address in five churches is the same
// login, so a creation flow that skipped the WorkOS lookup could mint a second
// account for one person — and because the address is what WorkOS keys on, that
// second account broke the sign-in of the church they already had.
//
// This table is the one answer to "does this address already sign in?". The
// email column is canonical (trimmed, lower-cased) and carries the unique index.
// Per-church duplicate emails stay legal: one person may serve two churches and
// each church keeps its own role, roll row and member number. What the index
// forbids is two different logins for one address.
export const loginIdentities = sqliteTable(
  "login_identities",
  {
    id: text("id").primaryKey(), // the canonical email itself
    email: text("email").notNull(),
    workosUserId: text("workos_user_id"),
    status: text("status").notNull().default("active"), // active | merged
    // Where the login was first seen and where it was last linked, so the console
    // can say "this address also opens X" without reading every church table.
    firstChurchId: text("first_church_id"),
    lastChurchId: text("last_church_id"),
    linkCount: integer("link_count").notNull().default(0),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("login_identities_email_idx").on(table.email),
    index("login_identities_workos_idx").on(table.workosUserId),
  ],
);

export type LoginIdentityRow = typeof loginIdentities.$inferSelect;

export type OrganizationalPolicyRow = typeof organizationalPolicies.$inferSelect;
export type PolicyVersionRow = typeof policyVersions.$inferSelect;
export type NotificationJobRow = typeof notificationJobs.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type JobRunRow = typeof jobRuns.$inferSelect;
