import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { churchMembers } from "@/lib/schema";
import {
  chooseChurchMessage,
  missingChurchMessage,
  otherChurchMessage,
  resolveTenant,
  type TenantChurch,
} from "@/lib/tenant.server";
import { authorizeRequest } from "@/api/guards.server";
import { writeAudit } from "@/features/audit-log/audit.server";

// Server-only work for Pastoral Care. Every read of the confidential log passes
// the `view-confidential` guard, and writing a note passes `create`, so a church
// admin without those grants sees nothing here. Notes are never deleted: they
// are an immutable record of care.
// Never import this from a route or component file.

export type PastoralNote = {
  memberId: string;
  memberNo: string;
  fullName: string;
  notes: string;
  updatedAt: string;
};

export type PastoralResult<T> = { ok: true; data: T } | { ok: false; error: string };

const confidentialResource = "pastoral.notes";

/** The one church this request works on, or the reason it cannot. */
async function tenantOf(churchId?: string | null): Promise<{ church: TenantChurch } | { error: string }> {
  const resolved = await resolveTenant(churchId);
  if (resolved.notFound) return { error: otherChurchMessage };
  if (resolved.ambiguous) return { error: chooseChurchMessage };
  if (!resolved.church) return { error: missingChurchMessage };
  return { church: resolved.church };
}

/** The care log for one church, only for roles granted confidential access. */
export async function listPastoralNotes(churchId?: string | null): Promise<PastoralResult<PastoralNote[]>> {
  try {
    const tenant = await tenantOf(churchId);
    if ("error" in tenant) return { ok: false, error: tenant.error };
    const guard = await authorizeRequest({
      churchId: tenant.church.id,
      resource: confidentialResource,
      action: "view-confidential",
    });
    if (!guard.allowed) return { ok: false, error: `${guard.error} (${guard.reason})` };

    const db = await getDb();
    const rows = await db
      .select()
      .from(churchMembers)
      .where(eq(churchMembers.churchId, tenant.church.id))
      .orderBy(desc(churchMembers.updatedAt));
    const notes = rows
      .filter((row) => (row.pastoralNotes ?? "").trim().length > 0)
      .map((row) => ({
        memberId: row.id,
        memberNo: row.permanentMemberNo,
        fullName: [row.title, row.firstName, row.lastName].filter(Boolean).join(" "),
        notes: row.pastoralNotes ?? "",
        updatedAt: String(row.updatedAt),
      }));
    return { ok: true, data: notes };
  } catch {
    return { ok: false, error: "Could not load the pastoral care log." };
  }
}

/** Append a care note. Needs `create`; the timestamp and author are recorded. */
export async function savePastoralNote(input: {
  memberId: string;
  notes: string;
  churchId?: string | null | undefined;
  author?: string | undefined;
}): Promise<PastoralResult<PastoralNote>> {
  try {
    const tenant = await tenantOf(input.churchId);
    if ("error" in tenant) return { ok: false, error: tenant.error };
    const guard = await authorizeRequest({
      churchId: tenant.church.id,
      resource: confidentialResource,
      action: "create",
    });
    if (!guard.allowed) return { ok: false, error: `${guard.error} (${guard.reason})` };
    const notes = input.notes.trim();
    if (notes.length < 3) return { ok: false, error: "Write at least a short note." };

    const db = await getDb();
    const [row] = await db
      .select()
      .from(churchMembers)
      .where(and(eq(churchMembers.churchId, tenant.church.id), eq(churchMembers.id, input.memberId)))
      .limit(1);
    if (!row) return { ok: false, error: "That member is not on this church's roll." };

    const stamp = new Date().toISOString().slice(0, 10);
    const stamped = `${row.pastoralNotes ? `${row.pastoralNotes}\n\n` : ""}${stamp}${input.author ? ` · ${input.author}` : ""} — ${notes}`;
    await db
      .update(churchMembers)
      .set({ pastoralNotes: stamped })
      .where(and(eq(churchMembers.churchId, tenant.church.id), eq(churchMembers.id, input.memberId)));

    await writeAudit({
      action: "update",
      entity: "pastoral_notes",
      entityId: input.memberId,
      churchId: tenant.church.id,
      summary: `Pastoral care note recorded for ${row.permanentMemberNo}`,
      ...(input.author ? { actor: input.author } : {}),
      after: { memberNo: row.permanentMemberNo, length: String(notes.length) },
    }).catch(() => undefined);

    return {
      ok: true,
      data: {
        memberId: row.id,
        memberNo: row.permanentMemberNo,
        fullName: [row.title, row.firstName, row.lastName].filter(Boolean).join(" "),
        notes: stamped,
        updatedAt: "now",
      },
    };
  } catch {
    return { ok: false, error: "Could not save the pastoral care note." };
  }
}
