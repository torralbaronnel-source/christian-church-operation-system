// Everyday words for a church treasurer.
//
// The people recording money here are deacons and volunteers, not accountants.
// These are the words the screens use instead of bookkeeping jargon, and the
// list of terms that must stay behind an "advanced accounting" section so a
// clerk is never asked to understand debit and credit to record an offering.
//
// Nothing is translated dishonestly: debit and credit are NOT "money in" and
// "money out" — a debit can raise an expense — so those two are not relabelled,
// they are put out of the way instead.

export type PlainTerm = {
  /** The bookkeeping word. */
  technical: string;
  /** What the screen says instead. */
  plain: string;
  /** True when ordinary users must not meet the word at all. */
  advancedOnly: boolean;
};

export const plainTerms: PlainTerm[] = [
  { technical: "Journal Entry", plain: "Advanced accounting entry", advancedOnly: true },
  { technical: "General journal", plain: "Advanced accounting entry", advancedOnly: true },
  { technical: "Chart of Accounts", plain: "Financial accounts", advancedOnly: false },
  { technical: "Chart of accounts", plain: "Financial accounts", advancedOnly: false },
  { technical: "Trial Balance", plain: "Balance check", advancedOnly: false },
  { technical: "General Ledger", plain: "All money movements", advancedOnly: false },
  { technical: "Accounts Receivable", plain: "Money expected to be received", advancedOnly: false },
  { technical: "Statement of Financial Position", plain: "What the church owns and owes", advancedOnly: false },
  { technical: "Statement of Activities", plain: "What came in and went out", advancedOnly: false },
  { technical: "Debit", plain: "Advanced accounting details", advancedOnly: true },
  { technical: "Credit", plain: "Advanced accounting details", advancedOnly: true },
  { technical: "Debits", plain: "Advanced accounting details", advancedOnly: true },
  { technical: "Credits", plain: "Advanced accounting details", advancedOnly: true },
];

const byTechnical = new Map(plainTerms.map((term) => [term.technical, term]));

/**
 * The everyday word for a bookkeeping term. A term nobody has decided about is
 * returned unchanged — better the real word than a made-up one.
 */
export function plainTerm(technical: string): string {
  return byTechnical.get(technical)?.plain ?? technical;
}

/** True when the word belongs only behind the advanced section. */
export function isAdvancedTerm(technical: string): boolean {
  return byTechnical.get(technical)?.advancedOnly === true;
}

/**
 * The one-line answer a non-accountant needs from the balance check: the books
 * balance, or they do not and someone must look. Never "debits equal credits".
 */
export function balanceSummary(totalDebitMinor: number, totalCreditMinor: number): string {
  if (totalDebitMinor === 0 && totalCreditMinor === 0) {
    return "Nothing posted yet, so there is nothing to check.";
  }
  if (totalDebitMinor === totalCreditMinor) {
    return "Every peso is accounted for — the two sides match.";
  }
  const gap = Math.abs(totalDebitMinor - totalCreditMinor);
  return `The two sides do not match by ${(gap / 100).toLocaleString("en-PH", {
    style: "currency",
    currency: "PHP",
  })} — do not file anything until this is fixed.`;
}
