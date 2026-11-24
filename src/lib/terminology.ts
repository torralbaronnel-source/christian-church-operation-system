// The church's own words for the things the portal names.
//
// Why this exists: a Baptist church says "Senior Pastor" and "Tithes & Offering"
// while an Anglican parish says "Vicar" and "Stewardship". The labels are stored
// per church as JSON and read through one hook, so no screen hard-codes a
// denomination's vocabulary. The parser lives in auth-directory next to the
// session schema that carries it to the browser.
import { useAuth } from "./auth-query";
import { defaultTerminology, parseTerminology, type ChurchTerminology } from "./auth-directory";

export type Terminology = ChurchTerminology;
export { defaultTerminology, parseTerminology };

export const terminologyFields: { key: keyof Terminology; label: string; options: string[] }[] = [
  { key: "communityTerm", label: "The church itself", options: ["Church", "Parish", "Fellowship", "Chapel", "Campus"] },
  { key: "leaderTerm", label: "The lead leader", options: ["Senior Pastor", "Lead Minister", "Lead Elder", "Vicar", "Priest"] },
  { key: "financeTerm", label: "Giving", options: ["Tithes & Offering", "Stewardship", "Kingdom Giving", "Love Gifts"] },
  { key: "ministryTerm", label: "Groups", options: ["Ministries", "Departments", "Life Groups", "Connect Groups"] },
  { key: "memberTerm", label: "The people", options: ["Members", "Congregants", "Brethren", "Partners"] },
  { key: "attendanceTerm", label: "The main gathering", options: ["Sunday Service", "Weekend Gathering", "Mass", "Celebration"] },
];

/** The wording for the signed-in church, or the neutral defaults when signed out. */
export function useChurchTerminology(): Terminology {
  const auth = useAuth();
  return auth.authenticated ? auth.user.terminology : defaultTerminology;
}
