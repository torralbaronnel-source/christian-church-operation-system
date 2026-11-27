import { z } from "zod";
import {
  loginSchema,
  selectChurchSchema,
  hubSeatsSchema,
  switchChurchSchema,
  redeemHandoffSchema,
  sessionClaimsSchema,
} from "@/lib/auth-directory";

// Identity payloads: who is signing in, and which church they are entering.
//
// These four already lived in one place - `auth-directory.ts`, next to the
// session rules that use them - so they are re-exported here rather than copied.
// Copying would give the catalogue two versions of the login rule, which is the
// exact problem it exists to prevent. The path reset payloads, which were spelled
// inside `auth.server.ts`, moved here for real.

export { loginSchema, selectChurchSchema, hubSeatsSchema, switchChurchSchema, redeemHandoffSchema };
export { sessionClaimsSchema };

/**
 * "I forgot my password."
 *
 * Public by design: the caller cannot sign in, which is the whole problem. Both
 * fields are only checked for presence - the answer is the same sentence whether
 * or not the address exists, so this cannot be used to learn who works where.
 */
export const forgotPasswordInputSchema = z.object({
  churchId: z.string().min(1),
  email: z.string().min(1),
});

/** "Set a new password with this token." The real checks run against the token. */
export const resetPasswordInputSchema = z.object({
  token: z.string().min(1),
  newPassword: z.string().min(1),
});

export type LoginPayload = z.infer<typeof loginSchema>;
export type ForgotPasswordPayload = z.infer<typeof forgotPasswordInputSchema>;
export type ResetPasswordPayload = z.infer<typeof resetPasswordInputSchema>;
