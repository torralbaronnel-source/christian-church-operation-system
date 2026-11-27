import { z } from "zod";
import { memberPageSize, lifecycleTabs, memberStatuses } from "@/features/membership/membership-directory";
import { churchActorInputSchema, churchOnlyInputSchema } from "./common.schema";

// The member record: one person as the church keeps them.
//
// This schema was copied into six endpoint modules under the name `draftSchema`,
// so a change to the member form had to be made six times or it silently
// diverged. It is the same shape the CRM form saves, and the same shape the
// worker accepts - one definition, both sides.

/** The fields of a member record, as the profile form sends them. */
export const memberDraftSchema = z.object({
  title: z.string().optional(),
  firstName: z.string().trim().min(1, "First name is required."),
  lastName: z.string().trim().min(1, "Last name is required."),
  email: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  socialMedia: z.string().trim().optional(),
  homeAddress: z.string().optional(),
  birthday: z.string().optional(),
  civilStatus: z.string().optional(),
  emergencyContact: z.string().optional(),
  emergencyPhone: z.string().optional(),
  householdName: z.string().optional(),
  familyRole: z.string().optional(),
  familyNotes: z.string().optional(),
  status: z.enum(memberStatuses).default("active"),
  firstVisitDate: z.string().optional(),
  salvationDate: z.string().optional(),
  waterBaptismDate: z.string().optional(),
  membershipClassDate: z.string().optional(),
  ministry: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  servingTitle: z.string().optional(),
  pastoralNotes: z.string().optional(),
});

/** A new member, plus the tenant the guard resolves. */
export const memberCreateInputSchema = memberDraftSchema.extend({
  churchId: z.string().optional(),
  role: z.string().default("church-admin"),
});

/** An edit: the member's id and only the fields that changed. */
export const memberUpdateInputSchema = z.object({
  id: z.string().min(1, "Choose a member."),
  role: z.string().default("church-admin"),
  churchId: z.string().optional(),
  changes: memberDraftSchema.partial(),
});

/** Acting on one member - archive, read, transfer. */
export const memberIdInputSchema = z.object({
  id: z.string().min(1, "Choose a member."),
  role: z.string().default("church-admin"),
  churchId: z.string().optional(),
});

/**
 * One page of the directory.
 *
 * The search text and the filters travel with the page, because they are part
 * of the database query: a search finds a member who is not on the open page.
 * The cap matches the shared paging rule, so no screen can ask for a whole roll.
 */
export const memberPageInputSchema = churchActorInputSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(memberPageSize),
  query: z.string().trim().max(80).optional(),
  ministry: z.string().trim().optional(),
  view: z.enum(lifecycleTabs).optional(),
  household: z.string().trim().optional(),
  // One event's missing roster asks for its own church's roll only.
  ownChurchOnly: z.boolean().optional(),
});

export type MemberPagePayload = z.infer<typeof memberPageInputSchema>;

/** Reading this church's records, with nothing else named. */
export const membershipScopeInputSchema = churchOnlyInputSchema;

/**
 * A permanent QR pass: created for a person, and never withdrawn.
 *
 * `memberId` names the person and is the only input, because there is no
 * `tokenId` to pick: the pass is derived from the person's own global
 * identity, so asking again hands back the same card.
 */
export const memberQrIssueInputSchema = memberIdInputSchema;

/**
 * What the scanner read, exactly as it read it.
 *
 * The raw text is passed through untouched: a permanent pass carries an opaque
 * token, an old pass carries a member number, and only the server is entitled
 * to decide which of the two it is holding.
 */
export const memberScanInputSchema = z.object({
  raw: z.string().trim().min(1, "Scan a code or type a member number."),
  churchId: z.string().optional(),
});

export type MemberScanPayload = z.infer<typeof memberScanInputSchema>;

/** The tenant an acting admin manages, with the legacy role field accepted. */
export const membershipActorInputSchema = churchActorInputSchema;

/**
 * Moving a daughter church's roll into its mother church.
 *
 * `churchId` is the mother church whose portal is open; `daughterChurchId` is
 * the roll being moved. The server re-checks the stored mother link, so naming a
 * church here cannot grant ownership of it.
 */
export const membershipMergeInputSchema = churchActorInputSchema.extend({
  daughterChurchId: z.string().trim().min(1, "Choose the daughter church."),
});
export type MembershipMergePayload = z.infer<typeof membershipMergeInputSchema>;

export type MemberDraftPayload = z.infer<typeof memberDraftSchema>;
export type MemberCreatePayload = z.infer<typeof memberCreateInputSchema>;
export type MemberUpdatePayload = z.infer<typeof memberUpdateInputSchema>;
