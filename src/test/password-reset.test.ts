// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { apiApp } from "@/api/app";
import { runWithRequest } from "../../worker/runtime-shim";
import { validatePassword } from "@/features/access-provisioning/credential-directory";
import { sendPasswordChangedNotice } from "@/features/access-provisioning/provisioning.server";
import { writeAudit } from "@/features/audit-log/audit.server";
import { emailConfigured, sendTransactionalEmail } from "@/lib/email.server";
import {
  createHeadlessWorkosUser,
  findWorkosStaff,
  updateHeadlessWorkosPassword,
} from "@/lib/workos.server";
import {
  buildPasswordResetEmail,
  passwordResetSubject,
  passwordResetText,
} from "@/lib/email-templates";
import {
  RESET_REQUEST_LIMIT,
  RESET_TOKEN_TTL_MINUTES,
  RESET_TOKEN_TTL_SECONDS,
  forgotLinkFor,
  resetFormProblem,
  resetLinkFor,
  resetLinkProblem,
  resetRequestAcknowledgement,
  tokenLooksLikeReset,
} from "@/features/password-reset/password-reset-directory";

// The self-service reset: the rule that mints the link, the sentence the request
// form gives away, and the two public endpoints behind them.
//
// The database is a real in-memory libSQL instance built from the same schema the
// app ships, so the happy path is exercised end to end — a link is requested, the
// token is read back out of the captured email, and it is redeemed into a new
// password exactly as a member would.
vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", () => ({
  findWorkosStaff: vi.fn(),
  createHeadlessWorkosUser: vi.fn(),
  updateHeadlessWorkosPassword: vi.fn(),
  authenticatePassword: vi.fn(),
  workosConfigured: () => true,
}));
vi.mock("@/lib/email.server", () => ({
  emailConfigured: vi.fn(),
  sendTransactionalEmail: vi.fn(),
}));
vi.mock("@/features/access-provisioning/provisioning.server", () => ({
  // The changed-password notice has its own tests; here it only needs to be
  // observable, not to run.
  sendPasswordChangedNotice: vi.fn(),
}));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const ORIGIN = "https://gnccc.coss.life";
const CHURCH = { id: "cch_gnccc_01", slug: "gnccc", name: "Goodnews Christian Community Church" };
const PERSON = {
  id: "ppl_maria",
  churchId: CHURCH.id,
  fullName: "Maria Santos",
  email: "Maria@Church.example",
  workosUserId: "user_maria",
};

let client: Client;

function call(path: string, body: unknown = {}) {
  const request = new Request(`https://ccos-api.example${path}`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return runWithRequest(request, () => apiApp.fetch(request));
}

/** The link that was actually mailed, so the test redeems what a member received. */
function mailedToken(): string {
  const html = vi.mocked(sendTransactionalEmail).mock.calls[0]?.[0]?.html ?? "";
  const token = html.match(/reset=([a-f0-9]{64})/)?.[1];
  if (!token) throw new Error("No reset link was mailed.");
  return token;
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  await client.executeMultiple(`
    CREATE TABLE churches (id TEXT PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL, bir_registered_name TEXT, bir_tin TEXT, bir_rdo_code TEXT, bir_exemption_basis TEXT);
    CREATE TABLE people (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, full_name TEXT NOT NULL, email TEXT NOT NULL, status TEXT NOT NULL, workos_user_id TEXT);
    CREATE TABLE login_identities (id TEXT PRIMARY KEY, email TEXT NOT NULL, workos_user_id TEXT, status TEXT NOT NULL, first_church_id TEXT, last_church_id TEXT, link_count INTEGER NOT NULL DEFAULT 0, created_at TEXT, updated_at TEXT);
    CREATE TABLE password_reset_tokens (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, person_id TEXT NOT NULL, token_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, ip_address TEXT, user_agent TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE church_auth_throttle (id TEXT PRIMARY KEY, church_id TEXT, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE church_auth_sessions (id TEXT PRIMARY KEY, church_id TEXT NOT NULL, person_id TEXT NOT NULL, workos_user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, is_platform INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO churches(id,slug,name,status) VALUES ('${CHURCH.id}','${CHURCH.slug}','${CHURCH.name}','active');
    INSERT INTO people(id,church_id,full_name,email,status,workos_user_id) VALUES ('${PERSON.id}','${PERSON.churchId}','${PERSON.fullName}','${PERSON.email}','active','${PERSON.workosUserId}');
  `);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  vi.mocked(writeAudit).mockResolvedValue(undefined as never);
  vi.mocked(emailConfigured).mockReturnValue(true);
  vi.mocked(sendTransactionalEmail).mockResolvedValue({ ok: true, id: "mail_1" });
  vi.mocked(sendPasswordChangedNotice).mockResolvedValue(true);
  vi.mocked(findWorkosStaff).mockResolvedValue({ ok: true, data: { data: [] } });
  vi.mocked(updateHeadlessWorkosPassword).mockResolvedValue({ ok: true, data: { id: PERSON.workosUserId } });
  vi.mocked(createHeadlessWorkosUser).mockResolvedValue({ ok: true, data: { id: "user_new", email: "new@example.test" } });
});

afterEach(() => {
  client.close();
});

describe("reset link shape", () => {
  it("lives for fifteen minutes, inside the range a mail can be found in", () => {
    expect(RESET_TOKEN_TTL_SECONDS).toBe(900);
    expect(RESET_TOKEN_TTL_MINUTES).toBe(15);
    // The screen prints this number, so it must be a whole minute.
    expect(Number.isInteger(RESET_TOKEN_TTL_MINUTES)).toBe(true);
  });

  it("only accepts 64 hex characters as a token", () => {
    expect(tokenLooksLikeReset("a".repeat(64))).toBe(true);
    expect(tokenLooksLikeReset("A".repeat(64))).toBe(true);
    // A made-up link, a truncated one and the empty string are refused before
    // the database is asked anything.
    expect(tokenLooksLikeReset("")).toBe(false);
    expect(tokenLooksLikeReset("abc")).toBe(false);
    expect(tokenLooksLikeReset("z".repeat(64))).toBe(false);
    expect(tokenLooksLikeReset(`${"a".repeat(64)}00`)).toBe(false);
  });

  it("builds a link that lands on the right church's sign-in page", () => {
    expect(resetLinkFor("https://coss.life/", "GNCCC", "a".repeat(64))).toBe(
      `https://coss.life/login?church=gnccc&reset=${"a".repeat(64)}`,
    );
    // A slug with characters that need encoding must not break the query.
    expect(resetLinkFor("https://coss.life", "grace chapel", "a".repeat(64))).toContain(
      "church=grace%20chapel",
    );
    expect(forgotLinkFor("https://coss.life", "gnccc")).toBe(
      "https://coss.life/login?church=gnccc&forgot=1",
    );
  });
});

describe("what the request form gives away", () => {
  it("says the same thing whether or not the account exists", () => {
    const message = resetRequestAcknowledgement();
    expect(message).toMatch(/^If that address belongs to a portal account/);
    expect(message).toContain("15 minutes");
    // No branch in the wording, so the form cannot be used to find out who works
    // at a church.
    expect(message.toLowerCase()).not.toContain("no account");
    expect(message.toLowerCase()).not.toContain("not found");
  });

  it("keeps the request count small, because every one sends mail", () => {
    expect(RESET_REQUEST_LIMIT).toBeLessThanOrEqual(5);
    expect(RESET_REQUEST_LIMIT).toBeGreaterThan(0);
  });

  it("describes a dead link without naming which rule it broke", () => {
    const message = resetLinkProblem();
    expect(message).toContain("no longer valid");
    // Expired, already used and invented all read the same.
    expect(message).not.toMatch(/expired|already used/i);
  });
});

describe("the new-password form", () => {
  it("asks for a password before anything else", () => {
    expect(resetFormProblem({ password: "", confirm: "", ruleProblem: null })).toBe(
      "Enter your new password.",
    );
  });

  it("passes on the shared password rule", () => {
    const ruleProblem = validatePassword("abc");
    expect(ruleProblem).toBeTruthy();
    expect(resetFormProblem({ password: "abc", confirm: "abc", ruleProblem })).toBe(ruleProblem);
  });

  it("refuses two passwords that do not match", () => {
    expect(
      resetFormProblem({
        password: "Faith-8392-Praise!",
        confirm: "Faith-8392-Praise",
        ruleProblem: null,
      }),
    ).toBe("The two passwords do not match.");
  });

  it("accepts a full password typed twice", () => {
    expect(
      resetFormProblem({
        password: "Faith-8392-Praise!",
        confirm: "Faith-8392-Praise!",
        ruleProblem: validatePassword("Faith-8392-Praise!"),
      }),
    ).toBeNull();
  });
});

describe("the reset email", () => {
  const body = {
    memberName: "Maria Santos",
    churchName: CHURCH.name,
    resetUrl: resetLinkFor("https://coss.life", "gnccc", "a".repeat(64)),
    expiresMinutes: RESET_TOKEN_TTL_MINUTES,
    ipAddress: "203.0.113.7",
    timestamp: "2026-12-13 09:15 PHT",
  };

  it("names the church and carries the link", () => {
    const html = buildPasswordResetEmail(body);
    expect(html).toContain(CHURCH.name);
    expect(html).toContain("a".repeat(64));
    expect(passwordResetText(body)).toContain("a".repeat(64));
    expect(passwordResetSubject(body.churchName)).toContain(CHURCH.name);
  });

  it("promises the link works once, so nobody hoards it", () => {
    expect(passwordResetText(body)).toContain("works once");
    expect(passwordResetText(body)).toContain("your password has not changed");
  });

  it("escapes a name that would otherwise break the layout", () => {
    const html = buildPasswordResetEmail({ ...body, memberName: "Santos & <Sons>" });
    expect(html).toContain("Santos &amp; &lt;Sons&gt;");
    expect(html).not.toContain("<Sons>");
  });
});

describe("POST /api/auth/forgot-password", () => {
  it("refuses a caller that is not one of our pages", async () => {
    const request = new Request("https://ccos-api.example/api/auth/forgot-password", {
      method: "POST",
      headers: { origin: "https://attacker.example", "content-type": "application/json" },
      body: JSON.stringify({ churchId: CHURCH.id, email: PERSON.email }),
    });
    const response = await runWithRequest(request, () => apiApp.fetch(request));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Request blocked." });
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });

  it("asks for an address when the form is empty", async () => {
    const response = await call("/api/auth/forgot-password", {});
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Enter your email address.");
  });

  it("answers an unknown church with the same sentence as a real one", async () => {
    const response = await call("/api/auth/forgot-password", {
      churchId: "cch_does_not_exist",
      email: PERSON.email,
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.message).toBe(resetRequestAcknowledgement());
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });

  it("answers an address that is not on the roll without mailing anything", async () => {
    const response = await call("/api/auth/forgot-password", {
      churchId: CHURCH.id,
      email: "stranger@example.test",
    });
    expect(response.status).toBe(200);
    expect((await response.json()).message).toBe(resetRequestAcknowledgement());
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
    const rows = await client.execute("SELECT count(*) AS n FROM password_reset_tokens");
    expect(Number(rows.rows[0]?.["n"])).toBe(0);
  });

  it("mails a link and stores only its hash, never the token itself", async () => {
    const response = await call("/api/auth/forgot-password", {
      churchId: CHURCH.id,
      // Saved with mixed case in the CRM; the request arrives in lower case.
      email: PERSON.email.toLowerCase(),
    });
    expect(response.status).toBe(200);

    const token = mailedToken();
    expect(sendTransactionalEmail).toHaveBeenCalledTimes(1);
    const rows = await client.execute("SELECT token_hash FROM password_reset_tokens");
    expect(rows.rows).toHaveLength(1);
    // The stored value is a hash: a stolen database copy cannot be replayed.
    expect(rows.rows[0]?.["token_hash"]).not.toBe(token);
    expect(String(rows.rows[0]?.["token_hash"])).toMatch(/^[a-f0-9]{64}$/);

    // One live link per person, so asking twice never leaves two working links.
    await call("/api/auth/forgot-password", { churchId: CHURCH.id, email: PERSON.email });
    const after = await client.execute("SELECT count(*) AS n FROM password_reset_tokens");
    expect(Number(after.rows[0]?.["n"])).toBe(1);
  });

  it("refuses a suspended church instead of pretending a link was sent", async () => {
    await client.execute("UPDATE churches SET status='suspended'");
    const response = await call("/api/auth/forgot-password", {
      churchId: CHURCH.id,
      email: PERSON.email,
    });
    expect(response.status).toBe(403);
    expect(String((await response.json()).error)).toContain("suspended");
    expect(sendTransactionalEmail).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/reset-password", () => {
  async function requestLink(): Promise<string> {
    const response = await call("/api/auth/forgot-password", {
      churchId: CHURCH.id,
      email: PERSON.email,
    });
    expect(response.status).toBe(200);
    return mailedToken();
  }

  it("asks for a password when the form is empty", async () => {
    const response = await call("/api/auth/reset-password", {});
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Enter your new password.");
  });

  it("refuses a link that cannot be one, without touching the database", async () => {
    const response = await call("/api/auth/reset-password", {
      token: "not-a-real-token",
      newPassword: "Faith-8392-Praise!",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe(resetLinkProblem());
  });

  it("applies the password rule before spending the token", async () => {
    const token = await requestLink();
    const response = await call("/api/auth/reset-password", { token, newPassword: "abc" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe(validatePassword("abc"));
    expect(updateHeadlessWorkosPassword).not.toHaveBeenCalled();
    const row = await client.execute("SELECT used_at FROM password_reset_tokens");
    expect(row.rows[0]?.["used_at"]).toBeNull();
  });

  it("refuses a well-formed token that was never issued", async () => {
    const response = await call("/api/auth/reset-password", {
      token: "b".repeat(64),
      newPassword: "Faith-8392-Praise!",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe(resetLinkProblem());
    expect(updateHeadlessWorkosPassword).not.toHaveBeenCalled();
  });

  it("refuses a link that has already expired", async () => {
    const token = await requestLink();
    await client.execute("UPDATE password_reset_tokens SET expires_at = 1");
    const response = await call("/api/auth/reset-password", {
      token,
      newPassword: "Faith-8392-Praise!",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe(resetLinkProblem());
    expect(updateHeadlessWorkosPassword).not.toHaveBeenCalled();
  });

  it("sets the new password, burns the link and signs every device out", async () => {
    const token = await requestLink();
    // Two browsers signed in as Maria, and one session belonging to somebody else.
    await client.executeMultiple(`
      INSERT INTO church_auth_sessions(id,church_id,person_id,workos_user_id,expires_at) VALUES ('s1','${CHURCH.id}','${PERSON.id}','${PERSON.workosUserId}',9999999999);
      INSERT INTO church_auth_sessions(id,church_id,person_id,workos_user_id,expires_at) VALUES ('s2','${CHURCH.id}','${PERSON.id}','${PERSON.workosUserId}',9999999999);
      INSERT INTO church_auth_sessions(id,church_id,person_id,workos_user_id,expires_at) VALUES ('s3','${CHURCH.id}','ppl_other','user_other',9999999999);
    `);

    const response = await call("/api/auth/reset-password", {
      token,
      newPassword: "Faith-8392-Praise!",
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.revokedSessionsCount).toBe(2);

    // The password really went to the identity provider, for the right person.
    expect(updateHeadlessWorkosPassword).toHaveBeenCalledWith(
      PERSON.workosUserId,
      "Faith-8392-Praise!",
    );
    // Only Maria's sessions are gone.
    const left = await client.execute("SELECT id FROM church_auth_sessions ORDER BY id");
    expect(left.rows.map((row) => row["id"])).toEqual(["s3"]);
    // The link is spent, and the member is told what happened.
    const used = await client.execute("SELECT used_at FROM password_reset_tokens");
    expect(used.rows[0]?.["used_at"]).not.toBeNull();
    expect(sendPasswordChangedNotice).toHaveBeenCalledWith(
      expect.objectContaining({ to: PERSON.email, revokedSessions: 2 }),
    );
  });

  it("cannot be replayed a second time", async () => {
    const token = await requestLink();
    const first = await call("/api/auth/reset-password", {
      token,
      newPassword: "Faith-8392-Praise!",
    });
    expect(first.status).toBe(200);

    const second = await call("/api/auth/reset-password", {
      token,
      newPassword: "Mercy-5512-Amen!",
    });
    expect(second.status).toBe(400);
    expect((await second.json()).error).toBe(resetLinkProblem());
    // Only the first password was ever written.
    expect(updateHeadlessWorkosPassword).toHaveBeenCalledTimes(1);
  });

  it("creates the missing identity only once the emailed link proves the address", async () => {
    // A person row that lost its WorkOS link, and no existing identity to adopt.
    await client.execute(`UPDATE people SET workos_user_id = NULL WHERE id = '${PERSON.id}'`);
    const token = await requestLink();

    const response = await call("/api/auth/reset-password", {
      token,
      newPassword: "Faith-8392-Praise!",
    });
    expect(response.status).toBe(200);
    expect(createHeadlessWorkosUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: PERSON.email.toLowerCase(), password: "Faith-8392-Praise!" }),
    );
    // The new identity is remembered on the person row, so the next sign-in works.
    const row = await client.execute("SELECT workos_user_id FROM people");
    expect(row.rows[0]?.["workos_user_id"]).toBe("user_new");
  });
});
