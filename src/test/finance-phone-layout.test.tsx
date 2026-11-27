import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Wallet } from "lucide-react";
import { FinanceTable, type FinanceColumn } from "@/features/finance/finance-table";
import { phoneCardParts } from "@/features/finance/finance-directory";

// A six-column money table on a phone hides the amount behind a sideways scroll,
// so below `md` each row is drawn as a card instead. Two things are worth
// proving and cannot be seen by reading the component: that the card is the thing
// a thumb presses to open a record, and that the row's own buttons still work
// (a button nested inside a button is invalid markup and eats the second press).
//
// The tests read the component by role, like every other component test here.

afterEach(cleanup);

type Row = { id: string; description: string; fund: string; amount: number };

const rows: Row[] = [
  { id: "t1", description: "March offerings", fund: "General Fund", amount: 250_000 },
  { id: "t2", description: "Electric bill", fund: "General Fund", amount: 120_000 },
];

const columns: FinanceColumn<Row>[] = [
  { id: "description", header: "Description", cell: (row) => row.description, value: (row) => row.description },
  {
    id: "fund",
    header: "Fund",
    cell: (row) => row.fund,
    value: (row) => row.fund,
    defaultHidden: true,
  },
  {
    id: "amount",
    header: "Amount",
    cell: (row) => row.amount,
    value: (row) => row.amount,
    numeric: true,
  },
];

function renderTable(
  overrides: {
    rows?: Row[];
    onRowClick?: (row: Row) => void;
    rowActions?: (row: Row) => ReactNode;
  } = {},
) {
  return render(
    <FinanceTable<Row>
      rows={rows}
      columns={columns}
      rowKey={(row) => row.id}
      empty={{ icon: Wallet, title: "No movements yet", text: "Record one to see it here." }}
      {...overrides}
    />,
  );
}

describe("the layout each finance row takes on a phone", () => {
  it("leads with the first readable column and puts the amount beside it", () => {
    const parts = phoneCardParts([
      { id: "date" },
      { id: "description" },
      { id: "amount", numeric: true },
      { id: "balance", numeric: true },
    ]);

    expect(parts.lead?.id).toBe("date");
    // The first amount is the one a treasurer came for; the running balance stays
    // in the label/value list rather than competing for the same line.
    expect(parts.amount?.id).toBe("amount");
    expect(parts.rest.map((column) => column.id)).toEqual(["description", "balance"]);
  });

  it("does not print an amount twice when amounts are all there is", () => {
    const parts = phoneCardParts([{ id: "amount", numeric: true }, { id: "count", numeric: true }]);

    expect(parts.lead?.id).toBe("amount");
    expect(parts.amount).toBeUndefined();
    expect(parts.rest.map((column) => column.id)).toEqual(["count"]);
  });

  it("copes with a list that has no columns at all", () => {
    const parts = phoneCardParts([]);
    expect(parts.lead).toBeUndefined();
    expect(parts.amount).toBeUndefined();
    expect(parts.rest).toEqual([]);
  });
});

describe("one finance list on a narrow screen", () => {
  it("draws a card per row that opens the record", () => {
    const onRowClick = vi.fn();
    renderTable({ onRowClick });

    fireEvent.click(screen.getByRole("button", { name: /March offerings/ }));

    expect(onRowClick).toHaveBeenCalledWith(rows[0]);
  });

  it("keeps the row's own buttons working instead of nesting them in the card", () => {
    const onRowClick = vi.fn();
    const onEdit = vi.fn();
    renderTable({
      onRowClick,
      rowActions: (row) => (
        <button type="button" onClick={() => onEdit(row)}>
          Edit
        </button>
      ),
    });

    // The table renders first in the document, its card twin after it.
    const edits = screen.getAllByRole("button", { name: "Edit" });
    expect(edits).toHaveLength(rows.length * 2);

    fireEvent.click(edits[edits.length - 1] as HTMLElement);

    expect(onEdit).toHaveBeenCalledWith(rows[1]);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("leaves a hidden column out of the card as well as the table", () => {
    renderTable();
    // Fund is hidden by default, so it must not seep into the phone layout.
    expect(screen.queryByText("General Fund")).toBeNull();
  });

  it("says why a phone list is empty, and says it once", () => {
    renderTable({ rows: [] });
    expect(screen.getAllByText(/No movements yet/i)).toHaveLength(1);
  });
});
