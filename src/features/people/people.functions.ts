import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { personStatuses } from "./people-directory";
import { createPerson, deletePerson, listPeople, updatePerson, type PeopleResult } from "./people.server";
import type { PersonChange, PersonInput, PersonRecord } from "./people-directory";

// Public (client-callable) server functions for the `/dev` People Desk.
// They only validate input; the database work stays in people.server.ts.

export const listPeopleFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ churchId: z.string().min(1).nullish() }).catch({ churchId: undefined }).parse(data ?? {}),
  )
  .handler(async ({ data }): Promise<PersonRecord[]> => listPeople(data.churchId));

const statusSchema = z.enum(personStatuses);
const roleSchema = z.string().trim().min(1);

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

export const createPersonFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => createInput.parse(data))
  .handler(async ({ data }): Promise<PeopleResult> => createPerson(data));

const updateInput = z.object({
  id: z.string().min(1),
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

export const updatePersonFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => updateInput.parse(data))
  .handler(async ({ data }): Promise<PeopleResult> =>
    updatePerson(data.id, data.changes, data.churchId),
  );

export const deletePersonFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ id: z.string().min(1), churchId: z.string().min(1).nullish() }).parse(data),
  )
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string }> =>
    deletePerson(data.id, data.churchId),
  );
