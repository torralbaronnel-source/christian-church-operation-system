import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getActivityDb } from "@/lib/db.server";
import {
  actorLabel,
  ledgerHistorySteps,
  recordedByOf,
  type LedgerHistoryEntry,
} from "@/features/finance/finance-directory";
import { readLedgerHistory } from "@/features/finance/ledger.server";

// Section 7 of the finance brief asks the transaction drawer to show who
// recorded an entry and what happened to it since. Neither is stored on the
// entry: both come from the audit trail, which is append-only.
//
// The rules are pure, so they are checked directly. The read is checked against
// a real database, because what matters is which rows come back - and in
// particular that another church's rows never do.

vi.mock("@/lib/db.server", () => ({ getDb: vi.fn(), getActivityDb: vi.fn() }));

// The session resolver wants a signed-in person; these tests are about the
// trail, so the church is supplied directly and every rule stays real.
vi.mock("@/lib/tenant.server", () => ({
  resolveTenant: async (churchId?: string | null) => ({
    church: churchId ? { id: churchId } : undefined,
    notFound: false,
    ambiguous: false,
  }),
  otherChurchMessage: "That church is not the one you are signed in to.",
  chooseChurchMessage: "Choose a church first.",
  missingChurchMessage: "No church is signed in.",
}));

const CHURCH = "cch_trail_01";
const SISTER = "cch_trail_02";
const REFERENCE = "TRF-0001";

function entry(over: Partial<LedgerHistoryEntry> = {}): LedgerHistoryEntry {
  return {
    id: "aud_1",
    action: "create",
    actor: "Joyful Papilla",
    summary: "Transferred 500 from Cash to Bank",
    at: "2026-11-01 09:00:00",
    ...over,
  };
}

/* ------------------------------------------------------- who recorded it */

describe("naming the person who recorded an entry", () => {
  it("names a signed-in person as they are", () => {
    expect(actorLabel("Joyful Papilla")).toBe("Joyful Papilla");
  });

  it("does not let a job read like a colleague", () => {
    // "system" is not somebody a treasurer can go and ask, so it is spelled out.
    expect(actorLabel("system")).toBe("Recorded automatically by COSS");
    expect(actorLabel("")).toBe("Recorded automatically by COSS");
    expect(actorLabel(null)).toBe("Recorded automatically by COSS");
  });

  it("takes the earliest create row, not the newest", () => {
    const recorded = recordedByOf([
      entry({ id: "aud_2", actor: "Ronnel Torralba", at: "2026-11-02 10:00:00" }),
      entry({ id: "aud_1", actor: "Joyful Papilla", at: "2026-11-01 09:00:00" }),
    ]);
    expect(recorded).toBe("Joyful Papilla");
  });

  it("still names somebody when the trail holds only changes", () => {
    // An entry whose create row was never captured must not read as "nobody".
    const recorded = recordedByOf([
      entry({ action: "update", actor: "Ronnel Torralba", at: "2026-11-03 08:00:00" }),
      entry({ action: "update", actor: "Joyful Papilla", at: "2026-11-02 08:00:00" }),
    ]);
    expect(recorded).toBe("Joyful Papilla");
  });

  it("says nothing at all when the trail is empty", () => {
    // Better an empty answer the screen can explain than an invented name.
    expect(recordedByOf([])).toBeUndefined();
  });
});

/* -------------------------------------------------------------- the steps */

describe("the history the drawer draws", () => {
  it("reads newest first, in everyday words", () => {
    const steps = ledgerHistorySteps([
      entry({ id: "aud_1", action: "create", at: "2026-11-01 09:00:00" }),
      entry({ id: "aud_2", action: "update", at: "2026-11-05 09:00:00" }),
      entry({ id: "aud_3", action: "delete", at: "2026-11-09 09:00:00" }),
    ]);
    expect(steps.map((step) => step.label)).toEqual(["Reversed", "Changed", "Recorded"]);
  });

  it("carries the summary and who did it on each step", () => {
    const [step] = ledgerHistorySteps([
      entry({ summary: "Transferred 500 from Cash to Bank", actor: "Joyful Papilla" }),
    ]);
    expect(step?.note).toBe("Transferred 500 from Cash to Bank - Joyful Papilla");
    expect(step?.at).toBe("2026-11-01 09:00:00");
  });

  it("spells an automatic row out rather than printing system", () => {
    const [step] = ledgerHistorySteps([entry({ actor: "system", summary: "Nightly posting" })]);
    expect(step?.note).toBe("Nightly posting - Recorded automatically by COSS");
  });
});

/* ------------------------------------------------- against a real database */

describe("reading one entry's trail", () => {
  let client: ReturnType<typeof createClient>;

  beforeEach(async () => {
    client = createClient({ url: ":memory:" });
    await client.execute(
      `CREATE TABLE audit_logs (id TEXT PRIMARY KEY, actor TEXT NOT NULL DEFAULT 'dev-console', action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL, church_id TEXT, summary TEXT NOT NULL, before_json TEXT, after_json TEXT, created_at TEXT NOT NULL DEFAULT (current_timestamp))`,
    );
    vi.mocked(getActivityDb).mockResolvedValue(drizzle(client) as never);
  });

  afterEach(() => {
    client.close();
  });

  async function insert(row: {
    id: string;
    churchId: string | null;
    reference: string;
    actor: string;
    action?: string;
    entity?: string;
    at: string;
  }) {
    await client.execute({
      sql: `INSERT INTO audit_logs (id, actor, action, entity, entity_id, church_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        row.id,
        row.actor,
        row.action ?? "create",
        row.entity ?? "finance_transactions",
        row.reference,
        row.churchId,
        `Summary for ${row.id}`,
        row.at,
      ],
    });
  }

  it("returns the entry's own rows, newest first", async () => {
    await insert({ id: "aud_a", churchId: CHURCH, reference: REFERENCE, actor: "Joyful Papilla", at: "2026-11-01 09:00:00" });
    await insert({ id: "aud_b", churchId: CHURCH, reference: REFERENCE, actor: "Ronnel Torralba", action: "update", at: "2026-11-05 09:00:00" });

    const rows = await readLedgerHistory(REFERENCE, CHURCH);
    expect(rows.map((row) => row.id)).toEqual(["aud_b", "aud_a"]);
    expect(rows.map((row) => row.action)).toEqual(["update", "create"]);
  });

  it("never returns another church's rows, even for the same reference", async () => {
    // Both churches can hold an entry with the same reference; naming the wrong
    // door must not hand over the other church's trail.
    await insert({ id: "aud_mine", churchId: CHURCH, reference: REFERENCE, actor: "Joyful Papilla", at: "2026-11-01 09:00:00" });
    await insert({ id: "aud_theirs", churchId: SISTER, reference: REFERENCE, actor: "Someone Else", at: "2026-11-02 09:00:00" });

    const rows = await readLedgerHistory(REFERENCE, CHURCH);
    expect(rows.map((row) => row.id)).toEqual(["aud_mine"]);
  });

  it("ignores another entity's trail on the same id", async () => {
    await insert({ id: "aud_batch", churchId: CHURCH, reference: REFERENCE, actor: "Joyful Papilla", entity: "offering_batches", at: "2026-11-01 09:00:00" });
    const rows = await readLedgerHistory(REFERENCE, CHURCH);
    expect(rows).toEqual([]);
  });

  it("returns nothing for an entry nobody logged, and asks nothing for a blank one", async () => {
    await insert({ id: "aud_a", churchId: CHURCH, reference: REFERENCE, actor: "Joyful Papilla", at: "2026-11-01 09:00:00" });
    expect(await readLedgerHistory("TRF-9999", CHURCH)).toEqual([]);
    // An unknown reference is still looked up - it may simply have no trail yet.
    const asked = vi.mocked(getActivityDb).mock.calls.length;
    expect(await readLedgerHistory("   ", CHURCH)).toEqual([]);
    // A blank one is not worth a query at all.
    expect(vi.mocked(getActivityDb).mock.calls.length).toBe(asked);
  });
});
