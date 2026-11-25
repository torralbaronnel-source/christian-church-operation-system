// Who is asking, and how far their reach goes, worked out once per request.
//
// The architecture is explicit that identity and scope are different questions:
// WorkOS says who the person is, and the seats in Turso say which places they
// administer. Nothing in between may be decided by a value the browser sent, so
// this reads the session, then the live seats behind it.
//
// Church seats and platform seats are answered differently on purpose:
//   * a church session reaches exactly one church - its own;
//   * platform staff reach what their seats cover, and a staff member with no
//     seat keeps the platform tier's full reach, because that is how the console
//     worked before seats existed and narrowing it silently would lock people out
//     of their own console.

import { requestIdentity } from "@/lib/auth-session.server";
import { staffReach } from "./organization.server";
import type { OrgScope } from "./organization-directory";

export type RequestOrgContext =
  | {
      kind: "platform";
      staffId: string;
      seats: OrgScope[];
      /** Null means every church: a staff member with no seat is not narrowed. */
      visibleChurchIds: string[] | null;
    }
  | { kind: "church"; churchId: string }
  | { kind: "none" };

/** Resolve the caller's reach from the session, never from the request body. */
export async function requestOrgContext(): Promise<RequestOrgContext> {
  const identity = await requestIdentity();

  if (identity.session) {
    return { kind: "church", churchId: identity.session.church.id };
  }

  if (identity.developer && identity.platformStaff) {
    const staffId = String((identity.platformStaff as { id?: string }).id ?? "");
    if (!staffId) return { kind: "platform", staffId: "", seats: [], visibleChurchIds: null };
    const reach = await staffReach(staffId);
    // A staff member holding no seat is not narrowed; one holding seats is.
    const narrowed = reach.seats.length > 0;
    return {
      kind: "platform",
      staffId,
      seats: reach.seats,
      visibleChurchIds: narrowed ? reach.visibleChurchIds : null,
    };
  }

  return { kind: "none" };
}

/** Whether the caller may act on this church at all. */
export async function requestReachesChurch(churchId: string): Promise<boolean> {
  const context = await requestOrgContext();
  if (context.kind === "church") return context.churchId === churchId;
  if (context.kind === "platform") {
    if (context.visibleChurchIds === null) return true;
    return context.visibleChurchIds.includes(churchId);
  }
  return false;
}

/** A one-line description of the reach, for a screen or a log. */
export function describeOrgContext(context: RequestOrgContext): string {
  if (context.kind === "church") return "This church only";
  if (context.kind === "platform") {
    if (context.visibleChurchIds === null) return "Every church";
    return `${context.visibleChurchIds.length} church(es) through ${context.seats.length} seat(s)`;
  }
  return "No seat";
}
