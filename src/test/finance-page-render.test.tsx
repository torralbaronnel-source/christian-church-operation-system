import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FinanceWorkspace } from "@/features/finance/FinanceWorkspace";

// The finance page used to call a hook *after* its "no data yet" early return.
// React allows that on the first paint and then aborts the real render with
// "Rendered more hooks than during the previous render", which is a blank page
// for every treasurer. Nothing caught it, because no test ever mounted the page.
// These tests mount it, let the data arrive, and fail on any React complaint.

const SNAPSHOT = {
  churchId: "cch_yesteam_03",
  churchName: "YES TEAM",
  funds: [
    {
      id: "fund_1",
      churchId: "cch_yesteam_03",
      name: "General Fund",
      kind: "general",
      restriction: "unrestricted",
      restricted: false,
      targetMinor: null,
      createdAt: "2026-01-01",
    },
  ],
  accounts: [
    {
      id: "acct_1",
      churchId: "cch_yesteam_03",
      fundId: "fund_1",
      name: "Cash box",
      kind: "cash",
      bankName: null,
      accountNumber: null,
      balanceMinor: 0,
      createdAt: "2026-01-01",
    },
  ],
  batches: [],
  donations: [],
  expenses: [],
  transactions: [],
  budgets: [],
  giving: [],
};

vi.mock("@/features/finance/finance.functions", () => ({
  loadFinanceFn: async () => SNAPSHOT,
  loadLedgerHistoryFn: async () => ({ entries: [] }),
  createBatchFn: async () => ({ ok: true }),
  lockBatchFn: async () => ({ ok: true }),
  createDonationFn: async () => ({ ok: true }),
  createExpenseFn: async () => ({ ok: true }),
  approveExpenseFn: async () => ({ ok: true }),
  secondApprovalFn: async () => ({ ok: true }),
  rejectExpenseFn: async () => ({ ok: true }),
  disburseExpenseFn: async () => ({ ok: true }),
  voidExpenseFn: async () => ({ ok: true }),
  createAccountFn: async () => ({ ok: true }),
  createBudgetFn: async () => ({ ok: true }),
  createGivingFn: async () => ({ ok: true }),
  searchGivingMembersFn: async () => [],
  givingStatementFn: async () => ({ html: "" }),
  transferAccountsFn: async () => ({ ok: true }),
  uploadFinanceReceiptFn: async () => ({ ok: true, url: "", key: "" }),
  // The accounting panel asks for its books when it mounts. A plain refusal is
  // handled by the panel itself, so the page still has to paint cleanly — which
  // is what these tests are about.
  loadLedgerFn: async () => ({ ok: false, error: "The books are not part of this test." }),
  postLedgerFn: async () => ({ ok: true }),
  exportQuickBooksFn: async () => ({ ok: true }),
  saveBirIdentityFn: async () => ({ ok: true }),
  saveDocumentSeriesFn: async () => ({ ok: true }),
  saveFilingFn: async () => ({ ok: true }),
}));

vi.mock("@tanstack/react-router", async (original) => {
  const actual = await original<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ children }: { children?: unknown }) => <a>{children as never}</a>,
    useNavigate: () => () => undefined,
  };
});

let complaints: string[] = [];
const originalError = console.error;

beforeEach(() => {
  complaints = [];
  console.error = (...args: unknown[]) => {
    complaints.push(args.map((value) => String(value)).join(" "));
  };
});

afterEach(() => {
  console.error = originalError;
});

function mount(section: string, focus?: "tax") {
  return render(
    <FinanceWorkspace
      section={section}
      churchId="cch_yesteam_03"
      focus={focus}
      onSection={() => undefined}
    />,
  );
}

/** The second paint — the one that used to throw — has to settle cleanly. */
async function settles() {
  await waitFor(() => expect(screen.queryAllByText(/Loading finance data/i)).toEqual([]));
  expect(screen.queryAllByText(/Could not load finance data/i)).toEqual([]);
  expect(complaints.filter((line) => /hooks/i.test(line))).toEqual([]);
}

describe("the finance page renders for a treasurer", () => {
  it("settles from loading into the overview", async () => {
    mount("overview");
    await settles();
  }, 60000);

  it("opens the tax door on its own tab", async () => {
    mount("reports", "tax");
    await settles();
  }, 60000);

  it("opens every section without throwing", async () => {
    for (const section of ["tithes", "donations", "expenses", "transactions", "funds", "budgets", "reports"]) {
      const view = mount(section);
      await settles();
      view.unmount();
    }
  }, 120000);
});
