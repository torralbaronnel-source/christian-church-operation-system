import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// Client-callable server functions for Pastoral Care. They validate input only;
// the `view-confidential` and `create` guards live in pastoral.server.ts.

const churchRef = z.string().min(1).nullish();

export const listPastoralNotesFn = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ churchId: churchRef }).parse(data ?? {}))
  .handler(async ({ data }) => {
    const { listPastoralNotes } = await import("./pastoral.server");
    return listPastoralNotes(data.churchId);
  });

export const savePastoralNoteFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        memberId: z.string().min(1, "Choose a member."),
        notes: z.string().trim().min(3, "Write at least a short note.").max(2000),
        author: z.string().trim().optional(),
        churchId: churchRef,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { savePastoralNote } = await import("./pastoral.server");
    return savePastoralNote(data);
  });
