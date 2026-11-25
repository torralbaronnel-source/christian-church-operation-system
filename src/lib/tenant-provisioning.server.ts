import { and, eq } from "drizzle-orm";
import { getDb } from "./db.server";
import { financeAccounts, funds } from "./schema";
import { emailConfigured, sendTransactionalEmail } from "./email.server";
import { buildChurchWelcomeEmail } from "./email-templates";

// Server-only: the two parts of provisioning that are not the church row itself.
//
// A new church that opens with no money accounts cannot record its first
// offering (locking a batch needs an account to land in), so the finance seed is
// part of provisioning rather than something an admin is expected to notice.
// Nothing here throws: each caller turns a failure into a warning on the report.

type ChurchRef = { id: string; slug: string };

/**
 * The four funds every Philippine church reports against, in the order they
 * appear on a treasurer's statement.
 */
const DEFAULT_FUNDS = [
  { key: "general", name: "General Fund", restriction: "unrestricted" },
  { key: "building", name: "Building Fund", restriction: "temporarily-restricted" },
  { key: "missions", name: "Missions Fund", restriction: "designated" },
  { key: "benevolence", name: "Benevolence Fund", restriction: "discretionary" },
] as const;

/**
 * The two accounts Sunday money touches first: the cash box the counters hand
 * over, and the bank the treasurer deposits into.
 */
const DEFAULT_ACCOUNTS = [
  { prefix: "cash", name: "Cash on hand", kind: "petty-cash" },
  { prefix: "bank", name: "Bank account", kind: "bank" },
] as const;

export type FinanceSeedResult = {
  fundsCreated: number;
  accountsCreated: number;
  /** The cash box a locked offering batch lands in by default. */
  cashAccountId: string | null;
};

/**
 * Seed the default funds and accounts for one church.
 *
 * Idempotent by name: a fund or account the church already has is left exactly
 * as it is (it may hold money and a renamed label), so provisioning a church
 * twice never duplicates the ledger.
 */
export async function seedTenantFinance(church: ChurchRef): Promise<FinanceSeedResult> {
  const db = await getDb();
  const existingFunds = await db
    .select({ id: funds.id, kind: funds.kind })
    .from(funds)
    .where(eq(funds.churchId, church.id));
  const existingAccounts = await db
    .select({ id: financeAccounts.id, name: financeAccounts.name, kind: financeAccounts.kind })
    .from(financeAccounts)
    .where(eq(financeAccounts.churchId, church.id));

  let fundsCreated = 0;
  for (const fund of DEFAULT_FUNDS) {
    if (existingFunds.some((row) => row.kind === fund.key)) continue;
    const taken = await db
      .select({ id: funds.id })
      .from(funds)
      .where(and(eq(funds.churchId, church.id), eq(funds.name, fund.name)));
    if (taken.length > 0) continue;
    await db.insert(funds).values({
      id: `fnd_${church.slug}_${fund.key}`,
      churchId: church.id,
      name: fund.name,
      kind: fund.key,
      restriction: fund.restriction,
    });
    fundsCreated += 1;
  }

  const [general] = await db
    .select({ id: funds.id })
    .from(funds)
    .where(and(eq(funds.churchId, church.id), eq(funds.kind, "general")))
    .limit(1);

  let accountsCreated = 0;
  for (const account of DEFAULT_ACCOUNTS) {
    // Matched by kind, not by name: a church that renamed its cash box or bank
    // ("BDO Current", "Petty cash float") already has that account, and adding
    // a second one would leave the treasurer choosing between two banks.
    if (existingAccounts.some((row) => row.kind === account.kind)) continue;
    await db.insert(financeAccounts).values({
      id: `acc_${church.slug}_${account.prefix}`,
      churchId: church.id,
      fundId: general?.id ?? null,
      name: account.name,
      kind: account.kind,
      openingBalance: 0,
    });
    accountsCreated += 1;
  }

  const [cashBox] = await db
    .select({ id: financeAccounts.id })
    .from(financeAccounts)
    .where(and(eq(financeAccounts.churchId, church.id), eq(financeAccounts.kind, "petty-cash")))
    .limit(1);

  return { fundsCreated, accountsCreated, cashAccountId: cashBox?.id ?? null };
}

export type WelcomeEmailResult = { ok: true; id: string } | { ok: false; error: string };

/**
 * The "your workspace is ready" email. Failure is reported, never thrown — the
 * church already exists by this point, and losing the mail must not undo it.
 */
export async function sendChurchWelcomeEmail(params: {
  churchName: string;
  adminName: string;
  adminEmail: string;
  portalUrl: string;
  invitationSent: boolean;
  rolesCreated: number;
  modulesEnabled: number;
}): Promise<WelcomeEmailResult> {
  if (!emailConfigured()) {
    return { ok: false, error: "Email is not configured, so no welcome email was sent." };
  }
  const html = buildChurchWelcomeEmail({
    churchName: params.churchName,
    adminName: params.adminName,
    adminEmail: params.adminEmail,
    portalUrl: params.portalUrl,
    invitationSent: params.invitationSent,
    rolesCreated: params.rolesCreated,
    modulesEnabled: params.modulesEnabled,
    supportUrl: "support@coss.life",
  });
  return sendTransactionalEmail({
    to: params.adminEmail,
    subject: `${params.churchName} is ready on CCOS`,
    html,
    churchName: params.churchName,
  });
}
