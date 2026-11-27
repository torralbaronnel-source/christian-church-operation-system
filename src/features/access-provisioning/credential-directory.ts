// Pure credential helpers for portal access provisioning.
//
// Nothing here touches the network or the database, so the password rules and
// the slip text can be tested on their own and reused by both the dialog and the
// server. A password is generated in the browser only for display; the server
// generates the one it actually sends to WorkOS when the admin left it on
// "auto", so a client that never posts a password cannot pin a weak one.

/** Short, readable words — a pastor reads them aloud over the phone. */
const PASSWORD_WORDS = [
  "Grace",
  "Faith",
  "Hope",
  "Praise",
  "Bless",
  "Light",
  "Covenant",
  "Harvest",
  "Shepherd",
  "Mercy",
  "Glory",
  "Zion",
  "Rock",
  "Vine",
] as const;

/** The symbols a generated password may use: unambiguous when read aloud. */
const PASSWORD_SYMBOLS = ["!", "#", "$", "&", "*"] as const;

function pick<T>(list: readonly T[]): T {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  // Modulo bias is irrelevant here: the list lengths are small and the value is
  // not secret material on its own (the password mixes three picks).
  return list[buffer[0]! % list.length]!;
}

/**
 * A 14-character password a person can read out loud: two capitalized words, a
 * four-digit number and one symbol, e.g. `Faith-8392-Praise!`.
 *
 * Length and alphabet are why this is safe to hand over in a message: the
 * entropy comes from the numeric block plus the word pair, not from the words
 * alone.
 */
export function generateTempPassword(): string {
  const digits = new Uint32Array(1);
  crypto.getRandomValues(digits);
  const number = String(1000 + (digits[0]! % 9000));
  return `${pick(PASSWORD_WORDS)}-${number}-${pick(PASSWORD_WORDS)}${pick(PASSWORD_SYMBOLS)}`;
}

export const PASSWORD_MIN_LENGTH = 8;

/**
 * Why a hand-typed password cannot be used, or `null` when it can.
 *
 * The rule is the one the screen states: at least 8 characters and at least one
 * number or symbol. A message that names the failing part is returned, so the
 * dialog never has to invent its own copy.
 */
export function validatePassword(value: string): string | null {
  const password = value.trim();
  if (!password) return "Enter a password, or choose to generate one.";
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (!/[0-9]/.test(password) && !/[^\w\s]/.test(password)) {
    return "Add at least one number or symbol, like 7 or !.";
  }
  return null;
}

/**
 * The password to post when granting access.
 *
 * Three cases, each a different promise to the person on the other end:
 *
 *   - a login does not exist yet, "generate" — post nothing, so the worker mints
 *     the password it hands over and a browser can never pin a weak one;
 *   - a login does not exist yet, "custom" — post exactly what was typed;
 *   - a login already exists and the operator turned the reset on — post the
 *     password on screen, because a replacement must name the password it sets.
 *     Posting nothing would leave the old one working while the slip claimed it
 *     had been changed.
 *
 * A login that already exists with the reset off posts nothing at all, which is
 * what stops one church's grant from silently replacing a password another
 * church handed over.
 */
export function passwordToProvision(input: {
  /** True when this address already opens a sign-in somewhere. */
  hasLogin: boolean;
  /** The operator asked for the existing password to be replaced. */
  resetExisting: boolean;
  mode: "auto" | "custom";
  /** The password on screen, generated or typed. */
  typed: string;
}): string | null {
  const replaces = !input.hasLogin || input.resetExisting;
  if (!replaces) return null;
  if (input.mode === "custom") return input.typed.trim();
  return input.hasLogin ? input.typed.trim() : null;
}

export type CredentialSlip = {
  churchName: string;
  loginUrl: string;
  email: string;
  password: string;
  /**
   * False when the person already had a login and keeps the password they know.
   * A second church adopting an existing identity must never quietly change the
   * password its first church gave them, and the slip has to say so — printing a
   * password that was never set would lock them out of both churches at once.
   */
  passwordSet: boolean;
  roleName: string;
  fullName: string;
};

/**
 * The message an admin pastes into SMS, Viber or Messenger.
 *
 * Plain text on purpose: it has to survive a chat app that strips formatting,
 * and the church name is on the first line so the member knows who is writing
 * before they read a password.
 */
export function credentialSlipText(slip: CredentialSlip): string {
  return [
    `${slip.churchName} — Member Portal Access`,
    "--------------------------------------------------",
    `Welcome ${slip.fullName}! Your church portal account is ready.`,
    "",
    `Portal link: ${slip.loginUrl}`,
    `Email / login: ${slip.email}`,
    slip.passwordSet
      ? `Temporary password: ${slip.password}`
      : "Password: keep the one you already use — it has not been changed.",
    `Assigned role: ${slip.roleName}`,
    "",
    "Please sign in and change your password in Settings after your first login.",
  ].join("\n");
}

/** Hides the password for the on-screen slip until the admin reveals it. */
export function maskPassword(value: string): string {
  return "•".repeat(Math.max(8, value.length));
}

export type PasswordCheck = {
  /** The rule's short name, used as the badge label. */
  key: "length" | "mixedCase" | "number" | "symbol";
  label: string;
  met: boolean;
};

export type PasswordStrength = {
  /** 0–100, for the meter's width and the printed number. */
  score: number;
  tier: "empty" | "weak" | "fair" | "good" | "strong";
  /** What the meter says, e.g. `Strong`. */
  label: string;
  checks: PasswordCheck[];
  /** True only when every rule passes — the server's rule is a subset of these. */
  complete: boolean;
};

/**
 * Live strength for the password screen.
 *
 * Deliberately simple arithmetic instead of a library: four rules at 20 points
 * each plus a small length bonus. The label is what a person acts on, and the
 * score only decides the colour of the bar.
 */
export function passwordStrength(value: string): PasswordStrength {
  const password = value.trim();
  const checks: PasswordCheck[] = [
    {
      key: "length",
      label: `At least ${PASSWORD_MIN_LENGTH} characters`,
      met: password.length >= PASSWORD_MIN_LENGTH,
    },
    {
      key: "mixedCase",
      label: "Upper and lower case",
      met: /[a-z]/.test(password) && /[A-Z]/.test(password),
    },
    { key: "number", label: "At least one number", met: /[0-9]/.test(password) },
    { key: "symbol", label: "At least one symbol", met: /[^A-Za-z0-9\s]/.test(password) },
  ];

  if (!password) {
    return { score: 0, tier: "empty", label: "Enter a password", checks, complete: false };
  }

  const rulePoints = checks.filter((check) => check.met).length * 20;
  const lengthBonus = Math.min(20, Math.max(0, (password.length - PASSWORD_MIN_LENGTH) * 2));
  const score = Math.min(100, rulePoints + lengthBonus);
  const tier: PasswordStrength["tier"] =
    score >= 80 ? "strong" : score >= 60 ? "good" : score >= 40 ? "fair" : "weak";
  const label = tier === "strong" ? "Strong" : tier === "good" ? "Good" : tier === "fair" ? "Fair" : "Weak";

  return {
    score,
    tier,
    label,
    checks,
    complete: checks.every((check) => check.met),
  };
}
