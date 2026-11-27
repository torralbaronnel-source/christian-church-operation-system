// Pure rules for the "what actually got set up" report.
//
// Provisioning a church is five systems in a row: Turso (the row, the roles, the
// finance accounts), WorkOS (the organization and the invitation), Resend (the
// welcome email). One of them can fail while the others succeed, so the result
// is a list of steps rather than a single pass/fail. This module holds the shape
// and the wording; the console renders exactly what the API returns.

export type ProvisionStepId =
  | "database"
  | "roles"
  | "finance"
  | "workos-organization"
  | "workos-invitation"
  | "admin-record"
  | "portal-access"
  // "No admin without a member": the roll row, reported separately from the
  // portal row because they can fail independently.
  | "admin-member"
  | "workos-identity"
  | "login-identity"
  | "workos-password"
  // One row per admin when a whole church is reconciled at once.
  | `admin-member-${string}`
  // Removing a seat and re-pointing one seat at a kept login: both are admin
  // lifecycle actions the console reports beside the edit that caused them.
  | "admin-remove"
  // Locking a seat is a lifecycle action too: it shuts one church's door while
  // leaving the login able to open every other church it holds.
  | "admin-lock"
  | "admin-identity"
  | "credential-mail"
  | "welcome-email";

export type ProvisionStepStatus = "ok" | "warning" | "failed" | "skipped";

export type ProvisionStep = {
  id: ProvisionStepId;
  /** Short title, in the console's own words. */
  label: string;
  status: ProvisionStepStatus;
  /** One line saying what happened — counts where there are counts. */
  detail: string;
};

/** Steps that did not fully succeed, in the order they ran. */
export function stepsNeedingAttention(steps: ProvisionStep[]): ProvisionStep[] {
  return steps.filter((step) => step.status === "warning" || step.status === "failed");
}

/**
 * One plain sentence naming every step that fell short, for the warning banner.
 * `undefined` when everything succeeded, so the console shows no banner at all.
 */
export function stepsWarning(steps: ProvisionStep[]): string | undefined {
  const attention = stepsNeedingAttention(steps);
  if (attention.length === 0) return undefined;
  return attention.map((step) => `${step.label}: ${step.detail}`).join(" ");
}

/** "5 of 6 steps done" — the count the success screen shows above the list. */
export function stepsSummary(steps: ProvisionStep[]): { ok: number; total: number } {
  return { ok: steps.filter((step) => step.status === "ok").length, total: steps.length };
}

/**
 * A step left out on purpose still appears in the list. A silently missing row
 * reads like a bug; "skipped, because no admin was given" reads like a decision.
 */
export function skippedStep(id: ProvisionStepId, label: string, detail: string): ProvisionStep {
  return { id, label, status: "skipped", detail };
}

/** Short symbol per status — the console pairs it with a colour, not instead of it. */
export const provisionStepMarks: Record<ProvisionStepStatus, string> = {
  ok: "✓",
  warning: "!",
  failed: "✕",
  skipped: "–",
};
