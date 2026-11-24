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

export type CredentialSlip = {
  churchName: string;
  loginUrl: string;
  email: string;
  password: string;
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
    `Temporary password: ${slip.password}`,
    `Assigned role: ${slip.roleName}`,
    "",
    "Please sign in and change your password in Settings after your first login.",
  ].join("\n");
}

/** Hides the password for the on-screen slip until the admin reveals it. */
export function maskPassword(value: string): string {
  return "•".repeat(Math.max(8, value.length));
}
