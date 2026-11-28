import { Hono } from "hono";
import { z } from "zod";
import { requireDevAccess } from "@/lib/dev-access.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The platform owner's record eraser, served by `ccos-api`.
//
// Both routes ask the console session for its strongest *destructive* permission,
// which only the Platform Owner holds: an Admin provisions churches and a
// Moderator reads, but neither may delete a person's records. A church
// administrator can never arrive here at all — their cookie is not a console
// cookie — and the delete itself is pinned to one person by the directory rules.

const targetInput = z.object({
  recordId: z.string().trim().min(1, "Choose what to delete."),
  personRef: z.string().trim().min(1, "Enter the person's reference."),
});

const eraseInput = targetInput.extend({
  confirm: z.string().trim().min(1, "Type the confirmation phrase."),
  reason: z.string().trim().min(3, "Say why this data is being deleted.").max(300),
});

export const platformRecordsApi = new Hono();

platformRecordsApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

/** Count what would go. Writes nothing, so the owner can look before typing. */
platformRecordsApi.post("/:churchId/preview", async (c) => {
  await requireDevAccess("delete");
  const data = targetInput.parse(await readBody(c));
  const { previewRecordErasure } = await import("@/features/platform-records/record-eraser.server");
  const result = await previewRecordErasure({
    churchId: c.req.param("churchId"),
    recordId: data.recordId,
    personRef: data.personRef,
  });
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result.data);
});

/** Delete one person's records of one kind. Refuses unless the phrase is typed. */
platformRecordsApi.post("/:churchId/erase", async (c) => {
  const staff = await requireDevAccess("delete");
  const data = eraseInput.parse(await readBody(c));
  const { erasePersonRecords } = await import("@/features/platform-records/record-eraser.server");
  const result = await erasePersonRecords({
    actor: `${staff.fullName ?? staff.email} (${staff.id})`,
    platformRole: staff.platformRole,
    churchId: c.req.param("churchId"),
    recordId: data.recordId,
    personRef: data.personRef,
    confirm: data.confirm,
    reason: data.reason,
  });
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json(result.data);
});

platformRecordsApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
