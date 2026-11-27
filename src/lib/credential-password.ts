// The one password generator and the one password rule for the whole platform.
//
// WorkOS no longer sends invitations, so a login is created headlessly with a
// password this platform generates. The same generator has to run in the console
// (the operator presses Generate) and in the worker (provisioning a church with
// nobody at the keyboard), so it lives here as a pure rule with no database and
// no React imports. `crypto.getRandomValues` exists in both runtimes.
//
// The alphabet leaves out the characters people misread when a password is read
// aloud or copied off a printed slip: l, 1, 0, O, I.

const LETTERS = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%^&*";
const ALL = LETTERS + DIGITS + SYMBOLS;

/** Shortest password this platform hands out. */
export const MIN_PASSWORD_LENGTH = 8;

/**
 * A password a pastor can actually type.
 *
 * Always ends with one letter, one digit and a symbol, so a strict policy at the
 * identity provider cannot reject a value this platform generated itself.
 */
export function generatePassword(length = 14): string {
  const bytes = new Uint32Array(length + 2);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let index = 0; index < length; index += 1) {
    out += ALL[bytes[index]! % ALL.length];
  }
  return `${out}${LETTERS[bytes[length]! % LETTERS.length]}${DIGITS[bytes[length + 1]! % DIGITS.length]}!`;
}

/**
 * What is wrong with a typed password, or `null` when it is usable.
 *
 * A sentence, never a boolean: the console shows it as-is and the worker writes
 * it into the provisioning report.
 */
export function passwordProblem(value: string): string | null {
  const trimmed = (value ?? "").trim();
  if (trimmed.length === 0) return "Enter a password.";
  if (trimmed.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;
  }
  return null;
}
