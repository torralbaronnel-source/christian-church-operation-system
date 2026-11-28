// Server-only work for taking portal access away.
//
// Two different things, deliberately kept apart:
//
//   disable — shuts this church's door and keeps the person's seat, so a
//             treasurer on study leave comes back without being re-invited.
//   remove  — takes the seat away entirely: the `people` row, their role,
//             their exceptions and their appointments.
//
// Neither one touches a WorkOS identity. One login opens many churches, so
// deleting the account here would lock somebody out of a sister church that did
// nothing wrong. Neither one touches the member roll either: a person whose
// portal access is gone is still a member of this church, with their attendance,
// giving and member number intact.
//
// The gate that makes this real is already in place: `verifyChurchSession`
// re-reads the `people` row on every request and requires `status = "active"`,
// and `membershipsFor` never offers a seat that is not active. Writing the status
// is what turns a label into a refusal.

import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import {
  churchAdmins,
  churchAuthSessions,
  churches,
  moduleHeads,
  people,
  personRoleAssignments,
  userPermissionOverrides,
} from "@/lib/schema";
import { accessWorkspace } from "@/features/permissions/permissions.server";
import {
  portalChangeRefusal,
  portalStatusFor,
  type PortalAction,
} from "@/features/permissions/permissions-directory";
import { writeAudit } from "@/features/audit-log/audit.server";

export type PortalAccessInput = {
  action: PortalAction;
  /** Why it changed, so the record says more than "removed". */
  reason?: string | null | undefined;
};

export type PortalAccessResult =
  | { ok: true; message: string; action: PortalAction }
  | { ok: false; error: string };

const REFUSAL_PREFIX = /no longer|last person|your own access|already sign in/i;

/** What the console's seat board should say once this door is shut. */
function adminStatusFor(action: PortalAction): string {
  if (action === "disable") return "locked";
  if (action === "enable") return "active";
  return "revoked";
}

function messageFor(action: PortalAction, fullName: string): string {
  if (action === "disable") {
    return `${fullName} can no longer sign in here. Their password and every other church they run are untouched.`;
  }
  if (action === "enable") return `${fullName} can sign in here again.`;
  return `${fullName}'s portal access is gone. They are still on the member roll.`;
}

/**
 * Disable, enable or remove one person's portal access at one church.
 *
 * `viewerId` is the signed-in person making the change, used only to stop
 * somebody shutting their own door. The church id always comes from the caller's
 * session, never from the body.
 */
export async function changePortalAccess(
  churchId: string,
  personId: string,
  input: PortalAccessInput,
  actor: string,
  viewerId?: string | null,
): Promise<PortalAccessResult> {
  const db = await getDb();
  const [church] = await db.select().from(churches).where(eq(churches.id, churchId)).limit(1);
  if (!church) return { ok: false, error: "That church no longer exists." };

  const [person] = await db
    .select()
    .from(people)
    .where(and(eq(people.id, personId), eq(people.churchId, churchId)))
    .limit(1);
  if (!person) return { ok: false, error: "That person is no longer on this church." };

  const workspace = await accessWorkspace(churchId, { withSharedRoles: true });
  let enabledModules: string[] = [];
  try {
    const parsed: unknown = JSON.parse(church.enabledModules);
    if (Array.isArray(parsed)) enabledModules = parsed.filter((v): v is string => typeof v === "string");
  } catch {
    // A malformed module list must not silently grant a user-manager check.
    enabledModules = [];
  }

  const refusal = portalChangeRefusal({
    workspace,
    personId,
    action: input.action,
    viewerId: viewerId ?? null,
    enabledModules,
  });
  if (refusal) return { ok: false, error: refusal };

  const email = person.email.trim().toLowerCase();
  const before = { status: person.status, email: person.email, roleSlug: person.roleSlug };
  const reason = (input.reason ?? "").trim();

  try {
    await db.transaction(async (tx) => {
      const status = portalStatusFor(input.action);
      if (status) {
        await tx.update(people).set({ status }).where(eq(people.id, personId));
      } else {
        // A removed seat loses everything that hung on it. The member roll row is
        // deliberately left alone: membership history is not access.
        await tx
          .delete(personRoleAssignments)
          .where(
            and(
              eq(personRoleAssignments.churchId, churchId),
              eq(personRoleAssignments.personId, personId),
            ),
          );
        await tx
          .delete(userPermissionOverrides)
          .where(
            and(
              eq(userPermissionOverrides.churchId, churchId),
              eq(userPermissionOverrides.personId, personId),
            ),
          );
        await tx
          .delete(moduleHeads)
          .where(and(eq(moduleHeads.churchId, churchId), eq(moduleHeads.personId, personId)));
        await tx.delete(people).where(eq(people.id, personId));
      }

      // A live session is a door held open. The gate re-reads the row on the next
      // request, but signing them out now is what makes "no longer" true the
      // moment the admin presses the button — and only for THIS church, so their
      // other churches are untouched.
      if (input.action !== "enable") {
        await tx
          .delete(churchAuthSessions)
          .where(
            and(
              eq(churchAuthSessions.churchId, churchId),
              eq(churchAuthSessions.personId, personId),
            ),
          );
      }

      // The console's seat board reads its own table. Leaving it saying "active"
      // over a shut door is exactly the drift this change exists to avoid.
      if (email) {
        await tx
          .update(churchAdmins)
          .set({ status: adminStatusFor(input.action) })
          .where(
            and(
              eq(churchAdmins.churchId, churchId),
              sql`lower(trim(${churchAdmins.email})) = ${email}`,
            ),
          );
      }
    });
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error && REFUSAL_PREFIX.test(error.message)
        ? error.message
        : "Could not change that access. Nothing was changed.",
    };
  }

  await writeAudit({
    action: input.action === "remove" ? "delete" : "update",
    entity: "people",
    entityId: personId,
    churchId,
    actor,
    summary:
      input.action === "disable"
        ? `Disabled portal access for ${person.fullName}${reason ? `: ${reason}` : ""}`
        : input.action === "enable"
          ? `Restored portal access for ${person.fullName}${reason ? `: ${reason}` : ""}`
          : `Removed portal access for ${person.fullName}${reason ? `: ${reason}` : ""}`,
    before,
    after: { status: portalStatusFor(input.action) ?? "removed" },
  }).catch(() => undefined);

  return { ok: true, message: messageFor(input.action, person.fullName), action: input.action };
}
