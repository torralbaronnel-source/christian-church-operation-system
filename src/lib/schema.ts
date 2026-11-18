// Drizzle schema for the CCOS Turso (libSQL) database.
//
// Pure definitions only — no database connection, so this file is safe to
// import anywhere (frontend types, server functions, drizzle-kit).
// Every tenant-owned table carries an orgId so multi-tenant scoping stays
// possible (Organization → Church → Ministry → Member).
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at")
    .notNull()
    .default(sql`(current_timestamp)`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(current_timestamp)`),
};

/** Churches / organizations — the tenant root. */
export const organizations = sqliteTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  ...timestamps,
});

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
    customDomain: text("custom_domain"),
    faviconUrl: text("favicon_url"),
    logoUrl: text("logo_url"),
    primaryColor: text("primary_color").notNull().default("#172B4D"),
    accentColor: text("accent_color").notNull().default("#315EAB"),
    enabledModules: text("enabled_modules").notNull(),
    status: text("status").notNull().default("active"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("churches_slug_idx").on(table.slug),
    uniqueIndex("churches_custom_domain_idx").on(table.customDomain),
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
    roleSlug: text("role_slug").notNull().default("church-admin"),
    status: text("status").notNull().default("invited"), // invited | active | revoked
    ...timestamps,
  },
  (table) => [
    uniqueIndex("church_admins_church_email_idx").on(table.churchId, table.email),
    index("church_admins_church_status_idx").on(table.churchId, table.status),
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

/** Member profiles — memberNo is permanent and never reused. */
export const members = sqliteTable(
  "members",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    memberNo: text("member_no").notNull(),
    title: text("title"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    servingTitle: text("serving_title"),
    phone: text("phone"),
    email: text("email"),
    ministryId: text("ministry_id").references(() => ministries.id, { onDelete: "set null" }),
    status: text("status", { enum: ["Active", "New Convert", "Visitor", "Inactive"] })
      .notNull()
      .default("Active"),
    homeAddress: text("home_address"),
    socialMedia: text("social_media"),
    birthday: text("birthday"),
    civilStatus: text("civil_status"),
    emergencyContact: text("emergency_contact"),
    emergencyPhone: text("emergency_phone"),
    household: text("household"),
    familyNotes: text("family_notes"),
    firstVisit: text("first_visit"),
    salvation: text("salvation"),
    waterBaptism: text("water_baptism"),
    membershipClass: text("membership_class"),
    pastoralNotes: text("pastoral_notes"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("members_org_member_no_idx").on(table.orgId, table.memberNo),
    index("members_org_status_idx").on(table.orgId, table.status),
  ],
);

/** Events (services, conferences, outreach). */
export const events = sqliteTable(
  "events",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    location: text("location"),
    startsAt: text("starts_at").notNull(),
    endsAt: text("ends_at"),
    ...timestamps,
  },
  (table) => [index("events_org_starts_at_idx").on(table.orgId, table.startsAt)],
);

/** Event registrations — one row per person signed up for an event. */
export const registrations = sqliteTable(
  "registrations",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    memberId: text("member_id").references(() => members.id, { onDelete: "set null" }),
    guestName: text("guest_name"),
    guestPhone: text("guest_phone"),
    status: text("status", { enum: ["registered", "attended", "cancelled"] })
      .notNull()
      .default("registered"),
    ...timestamps,
  },
  (table) => [uniqueIndex("registrations_event_member_idx").on(table.eventId, table.memberId)],
);

/** Attendance — one row per member per event (present, late, absent). */
export const attendance = sqliteTable(
  "attendance",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["present", "late", "absent", "excused"] })
      .notNull()
      .default("present"),
    checkedInAt: text("checked_in_at"),
    ...timestamps,
  },
  (table) => [uniqueIndex("attendance_event_member_idx").on(table.eventId, table.memberId)],
);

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

export type Organization = typeof organizations.$inferSelect;
export type ChurchRow = typeof churches.$inferSelect;
export type ChurchAdminRow = typeof churchAdmins.$inferSelect;
export type MinistryRow = typeof ministries.$inferSelect;
export type MemberRow = typeof members.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type RegistrationRow = typeof registrations.$inferSelect;
export type AttendanceRow = typeof attendance.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type RoleRow = typeof roles.$inferSelect;
