// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getTableColumns } from "drizzle-orm";
import * as schema from "@/lib/schema";
import { getDb } from "@/lib/db.server";
import { setTenantAdminLock } from "@/lib/churches.server";
import {
  lockSeatRefusal,
  seatIsLocked,
  seatIsOpen,
  type AdminSourceRow,
} from "@/lib/admin-directory";

// One login, many seats — and each seat opens or shuts on its own.
//
// The person is a single platform-wide login. Shutting their seat in one church
// must close that door and nothing else: the same password still opens every other
// church they run. That is the whole multi-church model, so both halves are pinned
// here — the shut door and the untouched one.
//
// The lock is real because it is written to the same `people` row the portal reads:
// the sign-in list stops offering the church, and a live session dies on its next
// request, which is exactly the check `verifyChurchSession` already makes.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/workos.server", () => ({
  findWorkosStaff: vi.fn(),
  createHeadlessWorkosUser: vi.fn(),
  updateHeadlessWorkosPassword: vi.fn(),
  updateWorkosUserProfile: vi.fn(),
  createWorkosOrganization: vi.fn(),
  authenticatePassword: vi.fn(),
  workosConfigured: () => true,
}));
vi.mock("@/lib/credential-email.server", () => ({ sendPortalWelcomeEmail: vi.fn() }));
vi.mock("@/features/audit-log/audit.server", () => ({ writeAudit: vi.fn() }));

const EMAIL = "pastor.joyful@example.test";
const WORKOS_ID = "user_joyful_one_login";

const CHURCH_A = { id: "cch_yesteam_03", slug: "yesteam", name: "Yes Team" };
const CHURCH_B = { id: "cch_aclc_04", slug: "aclc", name: "ACLC" };

const TABLES: Array<[string, unknown]> = [
  ["churches", schema.churches],
  ["church_admins", schema.churchAdmins],
  ["people", schema.people],
  ["church_members", schema.churchMembers],
  ["audit_logs", schema.auditLogs],
];

let client: Client;

async function createTable(name: string, table: unknown) {
  const columns = Object.values(getTableColumns(table as never)) as Array<{
    name: string;
    dataType: string;
  }>;
  const definitions = columns.map((column) => {
    const type = column.dataType === "number" || column.dataType === "boolean" ? "INTEGER" : "TEXT";
    return column.name === "id" ? `"id" ${type} PRIMARY KEY` : `"${column.name}" ${type}`;
  });
  await client.execute(`CREATE TABLE "${name}" (${definitions.join(", ")})`);
}

async function rows(sql: string): Promise<Array<Record<string, unknown>>> {
  const result = await client.execute(sql);
  return result.rows as unknown as Array<Record<string, unknown>>;
}

async function addChurch(church: { id: string; slug: string; name: string }) {
  await client.execute({
    sql: "INSERT INTO churches (id, slug, name, status) VALUES (?, ?, ?, ?)",
    args: [church.id, church.slug, church.name, "active"],
  });
}

/** One admin seat, plus the portal row the sign-in list actually reads. */
async function addSeat(params: {
  adminId: string;
  church: { id: string; slug: string };
  status?: string;
  email?: string;
}) {
  const email = params.email ?? EMAIL;
  await client.execute({
    sql: "INSERT INTO church_admins (id, church_id, email, full_name, title, role_slug, status, workos_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    args: [
      params.adminId,
      params.church.id,
      email,
      "Joyful Papilla",
      "Church Administrator",
      "church-admin",
      params.status ?? "active",
      WORKOS_ID,
    ],
  });
  await client.execute({
    sql: "INSERT INTO people (id, church_id, workos_user_id, full_name, email, role_slug, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
    args: [
      `ppl_${params.adminId}`,
      params.church.id,
      WORKOS_ID,
      "Joyful Papilla",
      email,
      "church-admin",
      params.status ?? "active",
    ],
  });
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createClient({ url: ":memory:" });
  for (const [name, table] of TABLES) await createTable(name, table);
  vi.mocked(getDb).mockResolvedValue(drizzle(client, { schema }) as never);
  await addChurch(CHURCH_A);
  await addChurch(CHURCH_B);
});

afterEach(async () => {
  vi.clearAllMocks();
  client.close();
});

describe("the seat-lock rules", () => {
  const source = (seats: Array<{ id: string; status: string }>): AdminSourceRow[] =>
    seats.map((seat) => ({
      churchId: CHURCH_A.id,
      churchName: CHURCH_A.name,
      admin: { id: seat.id, email: EMAIL, status: seat.status },
    }));

  it("recognises a locked seat and an open one", () => {
    expect(seatIsLocked("locked")).toBe(true);
    expect(seatIsLocked("active")).toBe(false);
    expect(seatIsOpen("locked")).toBe(false);
    expect(seatIsOpen("revoked")).toBe(false);
    expect(seatIsOpen("active")).toBe(true);
  });

  it("refuses to lock the church's last open admin", () => {
    const refusal = lockSeatRefusal(source([{ id: "adm_a_01", status: "active" }]), "adm_a_01");
    expect(refusal).toContain("last open admin");
  });

  it("allows locking when a second open admin holds a seat", () => {
    const refusal = lockSeatRefusal(
      source([
        { id: "adm_a_01", status: "active" },
        { id: "adm_a_02", status: "active" },
      ]),
      "adm_a_01",
    );
    expect(refusal).toBeNull();
  });

  it("counts a locked or revoked seat as already shut, so it is never the last one open", () => {
    const refusal = lockSeatRefusal(
      source([
        { id: "adm_a_01", status: "active" },
        { id: "adm_a_02", status: "locked" },
        { id: "adm_a_03", status: "revoked" },
      ]),
      "adm_a_01",
    );
    expect(refusal).toContain("last open admin");
  });

  it("never refuses unlocking a seat that is already shut", () => {
    const refusal = lockSeatRefusal(source([{ id: "adm_a_01", status: "locked" }]), "adm_a_01");
    expect(refusal).toBeNull();
  });
});

describe("locking one seat of a shared login", () => {
  it("writes the lock to the row the portal reads", async () => {
    await addSeat({ adminId: "adm_yesteam_01", church: CHURCH_A });
    await addSeat({ adminId: "adm_yesteam_02", church: CHURCH_A, email: "other.admin@example.test" });
    await addSeat({ adminId: "adm_aclc_01", church: CHURCH_B });

    const result = await setTenantAdminLock(CHURCH_A.id, "adm_yesteam_01", true);
    if (!result.ok) throw new Error(result.error);

    const admins = await rows(
      "SELECT id, status FROM church_admins WHERE id = 'adm_yesteam_01'",
    );
    expect(admins[0]?.["status"]).toBe("locked");

    // The portal row is what makes it a refusal rather than a label: both
    // membershipsFor and verifyChurchSession require status = "active" here.
    const portal = await rows(
      `SELECT status FROM people WHERE church_id = '${CHURCH_A.id}' AND email = '${EMAIL}'`,
    );
    expect(portal[0]?.["status"]).toBe("locked");
  });

  it("leaves every other church that login runs completely open", async () => {
    await addSeat({ adminId: "adm_yesteam_01", church: CHURCH_A });
    await addSeat({ adminId: "adm_yesteam_02", church: CHURCH_A, email: "other.admin@example.test" });
    await addSeat({ adminId: "adm_aclc_01", church: CHURCH_B });

    await setTenantAdminLock(CHURCH_A.id, "adm_yesteam_01", true);

    const otherChurch = await rows(
      `SELECT status FROM people WHERE church_id = '${CHURCH_B.id}'`,
    );
    expect(otherChurch[0]?.["status"]).toBe("active");
    const otherSeat = await rows("SELECT status FROM church_admins WHERE id = 'adm_aclc_01'");
    expect(otherSeat[0]?.["status"]).toBe("active");
  });

  it("unlocks the same seat again, restoring both rows", async () => {
    await addSeat({ adminId: "adm_yesteam_01", church: CHURCH_A });
    await addSeat({ adminId: "adm_yesteam_02", church: CHURCH_A, email: "other.admin@example.test" });

    await setTenantAdminLock(CHURCH_A.id, "adm_yesteam_01", true);
    const result = await setTenantAdminLock(CHURCH_A.id, "adm_yesteam_01", false);
    if (!result.ok) throw new Error(result.error);

    const admins = await rows("SELECT status FROM church_admins WHERE id = 'adm_yesteam_01'");
    expect(admins[0]?.["status"]).toBe("active");
    const portal = await rows(
      `SELECT status FROM people WHERE church_id = '${CHURCH_A.id}' AND email = '${EMAIL}'`,
    );
    expect(portal[0]?.["status"]).toBe("active");
  });

  it("refuses to shut a church out of its own last admin", async () => {
    await addSeat({ adminId: "adm_yesteam_01", church: CHURCH_A });

    const result = await setTenantAdminLock(CHURCH_A.id, "adm_yesteam_01", true);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("last open admin");
    // Nothing was written: a refused lock must not half-close the door.
    const admins = await rows("SELECT status FROM church_admins WHERE id = 'adm_yesteam_01'");
    expect(admins[0]?.["status"]).toBe("active");
  });

  it("says which church was closed and that the login is untouched", async () => {
    await addSeat({ adminId: "adm_yesteam_01", church: CHURCH_A });
    await addSeat({ adminId: "adm_yesteam_02", church: CHURCH_A, email: "other.admin@example.test" });

    const result = await setTenantAdminLock(CHURCH_A.id, "adm_yesteam_01", true);
    if (!result.ok) throw new Error(result.error);

    expect(result.steps?.[0]?.detail).toContain(CHURCH_A.name);
    expect(result.steps?.[0]?.detail).toContain("every other church");
  });

  it("refuses an admin who is not on that church", async () => {
    await addSeat({ adminId: "adm_yesteam_01", church: CHURCH_A });
    await addSeat({ adminId: "adm_aclc_01", church: CHURCH_B });

    const result = await setTenantAdminLock(CHURCH_B.id, "adm_yesteam_01", true);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("no longer on this church");
  });
});
