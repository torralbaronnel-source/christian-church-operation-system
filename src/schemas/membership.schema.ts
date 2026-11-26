import { z } from "zod";
import { memberStatuses } from "@/features/membership/membership-directory";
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

/** Reading this church's records, with nothing else named. */
export const membershipScopeInputSchema = churchOnlyInputSchema;

/**
 * A permanent QR credential: issue one for a member, or void one.
 *
 * `memberId` names the person; `tokenId` names the credential, never the person.
 * Neither is a member number, because a number is a church's own count and can
 * be handed to two different people by two different churches.
 */
export const memberQrIssueInputSchema = memberIdInputSchema;

export const memberQrRevokeInputSchema = z.object({
  tokenId: z.string().trim().min(1, "Choose a QR code."),
  reason: z.string().trim().max(120).optional(),
  role: z.string().default("church-admin"),
  churchId: z.string().optional(),
  memberId: z.string().trim().optional(),
});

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

export type MemberQrRevokePayload = z.infer<typeof memberQrRevokeInputSchema>;
export type MemberScanPayload = z.infer<typeof memberScanInputSchema>;

/** The tenant an acting admin manages, with the legacy role field accepted. */
export const membershipActorInputSchema = churchActorInputSchema;

export type MemberDraftPayload = z.infer<typeof memberDraftSchema>;
export type MemberCreatePayload = z.infer<typeof memberCreateInputSchema>;
export type MemberUpdatePayload = z.infer<typeof memberUpdateInputSchema>;
