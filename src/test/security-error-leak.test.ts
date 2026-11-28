import { afterEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import {
  DATABASE_ERROR_MESSAGE,
  looksLikeDatabaseError,
  messageFor,
  refusalStatus,
} from "@/api/route-helpers";
import { tenantDeleteWhere, tenantTables } from "@/features/tenant-lifecycle/tenant-lifecycle-directory";

// What this file guards
// ---------------------
// Two ways the platform could tell a stranger more than it should:
//
//   1. A driver error reaching the browser. Drizzle's message is the SQL and the
//      column list, so a provoked failure would publish the schema.
//   2. A table name interpolated into SQL being trusted. It cannot be bound, so
//      it has to be checked against the codebase's own list.
//
// Both are tested in both directions: the leak is refused, and the honest
// refusal a person needs to read still travels word for word.

const SQL_LEAK = 'Failed query: select "id", "legal_name", "bir_tin", "bir_rdo_code" from "churches" where "churches"."id" = ?\nparams: cch_yes';

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a database fault never reaches the browser", () => {
  it("replaces a Drizzle query error with one plain sentence", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const shown = messageFor(new Error(SQL_LEAK));
    expect(shown).toBe(DATABASE_ERROR_MESSAGE);
    expect(shown).not.toContain("select");
    expect(shown).not.toContain("bir_tin");
  });

  it("still logs the real error, so the fault is fixable", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    messageFor(new Error(SQL_LEAK));
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0]?.[1])).toContain("Failed query:");
  });

  it("recognises every driver shape this stack raises", () => {
    const shapes = [
      SQL_LEAK,
      "DrizzleQueryError: something",
      "SqliteError: disk I/O error",
      "LibsqlError: connection closed",
      "SQLITE_CONSTRAINT_UNIQUE: UNIQUE constraint failed: people.email",
      "no such table: church_members",
      "no such column: churches.favicon_url",
      "FOREIGN KEY constraint failed",
      "syntax error at or near \"FROM\"",
    ];
    for (const text of shapes) expect(looksLikeDatabaseError(text), text).toBe(true);
  });

  it("leaves a sentence for a person alone", () => {
    const sentences = [
      "Cross-church access denied.",
      "Sign in required.",
      "Sign in to the developer console first.",
      "Permission denied.",
      "Request blocked.",
      "That record belongs to another church.",
      "The demo church is stored on this device only.",
      "Too many attempts. Try again in a few minutes.",
    ];
    for (const text of sentences) expect(looksLikeDatabaseError(text), text).toBe(false);
  });

  it("keeps every guard refusal word for word", () => {
    for (const text of ["Cross-church access denied.", "Sign in required.", "Permission denied."]) {
      expect(messageFor(new Error(text))).toBe(text);
    }
  });

  it("still turns a schema refusal into plain words", () => {
    const refusal = new ZodError([
      { code: "too_small", minimum: 1, type: "string", inclusive: true, path: ["firstName"], message: "required" },
    ]);
    expect(messageFor(refusal)).toBe("First name is required.");
  });

  it("answers a database fault with a server status, not a client one", () => {
    expect(refusalStatus(DATABASE_ERROR_MESSAGE)).toBe(500);
    // The reasons a person can act on keep their own status.
    expect(refusalStatus("Cross-church access denied.")).toBe(403);
    expect(refusalStatus("Sign in required.")).toBe(401);
  });

  it("falls back for a thrown value that is not an error at all", () => {
    expect(messageFor("plain string")).toBe("Internal server error.");
  });
});

describe("a table name is never taken on trust", () => {
  it("builds a clause for every table the purge may name", () => {
    for (const entry of tenantTables) {
      const built = tenantDeleteWhere(entry.table, entry.key);
      expect(built.clause).toContain(`"${entry.table}"`);
      expect(built.placeholders).toBeGreaterThan(0);
    }
  });

  it("binds the church id rather than pasting it", () => {
    const entry = tenantTables[0];
    expect(entry).toBeDefined();
    if (!entry) return;
    const built = tenantDeleteWhere(entry.table, entry.key);
    expect(built.clause).toContain("?");
    expect(built.clause).not.toContain("cch_");
  });

  it("refuses a hostile table name instead of pasting it into SQL", () => {
    const hostile = 'churches" WHERE 1=1; DROP TABLE "churches';
    expect(() => tenantDeleteWhere(hostile, "churchId")).toThrow(/Unknown tenant table/);
  });

  it("refuses a plausible table that is not on the list", () => {
    expect(() => tenantDeleteWhere("sqlite_master", "churchId")).toThrow(/Unknown tenant table/);
    expect(() => tenantDeleteWhere("", "churchId")).toThrow(/Unknown tenant table/);
  });
});
