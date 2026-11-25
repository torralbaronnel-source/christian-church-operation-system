import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { z } from "zod";

import {
  churchOnlyInputSchema,
  churchRefSchema,
  churchSlugSchema,
  emailSchema,
  idSchema,
  paginationQuerySchema,
  philippinePhoneSchema,
  positiveAmountSchema,
} from "@/schemas/common.schema";
import { portalRequestSubmitSchema } from "@/schemas/portal-requests.schema";
import { memberDraftSchema } from "@/schemas/membership.schema";
import { publicPrayerSubmitSchema } from "@/schemas/prayer.schema";
import { bodyOf, queryOf, validateJson, validateQuery } from "@/api/middleware/validate";
import { messageFor } from "@/api/route-helpers";

// The shared request catalogue, and the middleware that applies it.
//
// These are the rules every endpoint now agrees on. Testing them here means a
// screen and the worker cannot quietly disagree about what a valid email or a
// Philippine mobile number looks like.

/** A throwaway app carrying the two middleware under test. */
function harness() {
  const api = new Hono();

  const personSchema = z.object({
    name: z.string().trim().min(1, "Enter a name."),
    age: z.number().int(),
  });

  api.post("/person", validateJson(personSchema), (c) => c.json({ got: bodyOf(c) }));

  const listSchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    sortOrder: z.enum(["asc", "desc"]).default("asc"),
  });

  api.get("/list", validateQuery(listSchema), (c) => c.json({ q: queryOf(c) }));

  return api;
}

describe("shared primitives", () => {
  it("reads a church address the way it will be shown in a URL", () => {
    expect(churchSlugSchema.parse("  Grace-Manila ")).toBe("grace-manila");
    // Two hyphens in a row and a trailing hyphen are refused: they read badly in
    // a link and are hard to say out loud.
    expect(churchSlugSchema.safeParse("grace--manila").success).toBe(false);
    expect(churchSlugSchema.safeParse("grace-").success).toBe(false);
    expect(churchSlugSchema.safeParse("ab").success).toBe(false);
  });

  it("stores an email trimmed and lowercased so lookups match", () => {
    expect(emailSchema.parse("  Pastor@Church.ORG ")).toBe("pastor@church.org");
    expect(emailSchema.safeParse("not-an-email").success).toBe(false);
  });

  it("normalizes the three ways a Filipino writes a mobile number", () => {
    expect(philippinePhoneSchema.parse("0917 123 4567")).toBe("+639171234567");
    expect(philippinePhoneSchema.parse("+63 917 123 4567")).toBe("+639171234567");
    expect(philippinePhoneSchema.parse("9171234567")).toBe("+639171234567");
    expect(philippinePhoneSchema.safeParse("12345").success).toBe(false);
  });

  it("keeps money a whole, positive figure", () => {
    expect(positiveAmountSchema.parse(250)).toBe(250);
    expect(positiveAmountSchema.safeParse(0).success).toBe(false);
    expect(positiveAmountSchema.safeParse(-5).success).toBe(false);
    expect(positiveAmountSchema.safeParse(12.5).success).toBe(false);
  });

  it("bounds an identifier so a stray string is refused early", () => {
    expect(idSchema.parse(" cch_demo_03 ")).toBe("cch_demo_03");
    expect(idSchema.safeParse("ab").success).toBe(false);
    expect(idSchema.safeParse("x".repeat(65)).success).toBe(false);
  });

  it("fills the list query with defaults and coerces the page number", () => {
    expect(paginationQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 25,
      sortOrder: "asc",
    });
    expect(paginationQuerySchema.parse({ page: "3", limit: "50" })).toMatchObject({
      page: 3,
      limit: 50,
    });
    // A screen asking for more than a hundred rows at once is refused.
    expect(paginationQuerySchema.safeParse({ limit: "500" }).success).toBe(false);
  });

  it("accepts an empty body where the church comes from the session", () => {
    expect(churchOnlyInputSchema.parse({})).toEqual({});
    expect(churchOnlyInputSchema.parse({ churchId: "cch_1" })).toEqual({ churchId: "cch_1" });
    // All three spellings of "no church named" mean the same thing.
    expect(churchRefSchema.parse(undefined)).toBeUndefined();
    expect(churchRefSchema.parse(null)).toBeNull();
    expect(churchRefSchema.parse("cch_1")).toBe("cch_1");
  });
});

describe("domain payloads", () => {
  it("refuses a member with no first name, in words a form can show", () => {
    // A missing key and an empty box are different failures inside the schema
    // ("Required" vs the field's own sentence). Both must reach the person as
    // the same readable line, which is what `messageFor` is for.
    const missing = memberDraftSchema.safeParse({ lastName: "Cruz" });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(messageFor(missing.error)).toBe("First name is required.");
      expect(missing.error.issues[0]?.path).toEqual(["firstName"]);
    }

    const blank = memberDraftSchema.safeParse({ firstName: "   ", lastName: "Cruz" });
    expect(blank.success).toBe(false);
    if (!blank.success) expect(messageFor(blank.error)).toBe("First name is required.");
  });

  it("accepts a member once the two names are there", () => {
    const result = memberDraftSchema.safeParse({ firstName: "Ana", lastName: "Cruz" });
    expect(result.success).toBe(true);
    // Unset ministry becomes an explicit null rather than a missing key, so an
    // update can clear it.
    expect(result.data?.ministry).toBeNull();
    expect(result.data?.status).toBe("active");
  });

  it("refuses an application whose reason is one word short", () => {
    const base = {
      churchName: "Grace Church",
      desiredSlug: "grace-manila",
      city: "Manila",
      province: "Metro Manila",
      requesterFullName: "Ana Cruz",
      requesterRole: "Administrator",
      requesterEmail: "ana@church.org",
      requesterPhone: "09171234567",
      approxCongregationSize: "50-100",
      requestReason: "x".repeat(19),
    };
    const short = portalRequestSubmitSchema.safeParse(base);
    expect(short.success).toBe(false);
    // The refusal names the box, so a form can put the sentence beside it.
    expect(short.error?.issues[0]?.path).toEqual(["requestReason"]);

    const exact = portalRequestSubmitSchema.safeParse({ ...base, requestReason: "x".repeat(20) });
    expect(exact.success).toBe(true);
  });

  it("asks a website visitor for their name unless they stay anonymous", () => {
    const need = {
      slug: "grace-manila",
      title: "Healing for mother",
      description: "She is in hospital this week and needs prayer.",
    };
    const named = publicPrayerSubmitSchema.safeParse({ ...need, requesterName: "A" });
    expect(named.success).toBe(false);
    expect(named.error?.issues[0]?.message).toContain("Your name is required");

    expect(publicPrayerSubmitSchema.safeParse({ ...need, requesterName: "Ana" }).success).toBe(true);
  });
});

describe("validation middleware", () => {
  it("passes a good body to the handler, already parsed", async () => {
    const response = await harness().request("http://localhost/person", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "  Ana  ", age: 30 }),
    });
    expect(response.status).toBe(200);
    // `trim()` proves the handler received the parsed value, not the raw body.
    expect(await response.json()).toEqual({ got: { name: "Ana", age: 30 } });
  });

  it("refuses a bad body with the sentence and the field, before the handler runs", async () => {
    const response = await harness().request("http://localhost/person", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "", age: 30 }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Enter a name.", field: "name" });
  });

  it("names a missing box the way a screen labels it", async () => {
    const response = await harness().request("http://localhost/person", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ age: 30 }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Name is required.", field: "name" });
  });

  it("treats a body that is not JSON at all as an empty one", async () => {
    const response = await harness().request("http://localhost/person", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not json",
    });
    expect(response.status).toBe(400);
    expect((await response.json()) as { error: string }).toHaveProperty("error");
  });

  it("coerces the query string, so paging reads numbers not text", async () => {
    const ok = await harness().request("http://localhost/list?page=4");
    expect(await ok.json()).toEqual({ q: { page: 4, sortOrder: "asc" } });

    const bad = await harness().request("http://localhost/list?sortOrder=sideways");
    expect(bad.status).toBe(400);
  });
});
