import { Hono } from "hono";
import { z } from "zod";
import { personStatuses } from "@/features/people/people-directory";
import {
  createPerson,
  deletePerson,
  listPeople,
  updatePerson,
} from "@/features/people/people.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The `/dev` People Desk endpoints, served by the `ccos-api` worker.
//
// Transport only. `people.server.ts` already calls `requireDevAccess()` on every
// function, so a platform staff session is still required and still decided
// server-side — the browser never says who it is.
const statusSchema = z.enum(personStatuses);
const roleSchema = z.string().trim().min(1, "Choose a role.");

export const peopleApi = new Hono();

peopleApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

peopleApi.post("/list", async (c) => {
  const data = z
    .object({ churchId: z.string().min(1).nullish() })
    .catch({ churchId: undefined })
    .parse((await readBody(c)) ?? {});
  return c.json(await listPeople(data.churchId));
});

const createInput = z.object({
  churchId: z.string().min(1, "Choose a church."),
  fullName: z.string().trim().min(1, "Full name is required."),
  email: z.string().trim().email("Enter a valid email."),
  title: z.string().optional(),
  roleSlug: roleSchema,
  status: statusSchema.default("active"),
  phone: z.string().optional(),
  notes: z.string().optional(),
});

peopleApi.post("/create", async (c) => {
  const data = createInput.parse(await readBody(c));
  return c.json(await createPerson(data));
});

const updateInput = z.object({
  id: z.string().min(1, "Choose a person."),
  churchId: z.string().min(1).nullish(),
  changes: z.object({
    fullName: z.string().trim().min(1).optional(),
    email: z.string().trim().email().optional(),
    title: z.string().optional(),
    roleSlug: roleSchema.optional(),
    status: statusSchema.optional(),
    phone: z.string().optional(),
    notes: z.string().optional(),
  }),
});

peopleApi.post("/update", async (c) => {
  const data = updateInput.parse(await readBody(c));
  return c.json(await updatePerson(data.id, data.changes, data.churchId));
});

peopleApi.post("/delete", async (c) => {
  const data = z
    .object({ id: z.string().min(1, "Choose a person."), churchId: z.string().min(1).nullish() })
    .parse(await readBody(c));
  return c.json(await deletePerson(data.id, data.churchId));
});

peopleApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
