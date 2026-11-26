import { Hono } from "hono";
import { z } from "zod";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// What a permanent pass opens, for the person holding the card.
//
// They have no account and no login, so this route asks for no session. It
// answers with the name on the card and the number printed below it, and it
// never returns contact details, and never says which other churches hold the
// person. A card is an identifier: a copy of the link reveals no more than a
// copy of the card already does.

const passInputSchema = z.object({
  raw: z.string().trim().min(1, "Scan a code."),
});

export const publicPassApi = new Hono();

publicPassApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

publicPassApi.post("/", async (c) => {
  const { raw } = passInputSchema.parse(await readBody(c));
  const { resolvePublicPass } = await import("@/features/membership/member-identity.server");
  const pass = await resolvePublicPass(raw);
  // A revoked card and an invented one are answered exactly the same way to a
  // stranger; a card's status is not a stranger's business to probe.
  if (pass.status !== "valid") return c.json({ status: "unknown" });
  return c.json(pass);
});

publicPassApi.onError((error, c) => {
  const message = messageFor(error);
  return c.json({ error: message }, refusalStatus(message));
});
