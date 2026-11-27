import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountSelect, FundSelect } from "@/features/finance/finance-ui";

// Every form that moves money has to say which fund and which cash-or-bank door.
// Three forms had hand-written the same fund list and two had hand-written the
// account list, so a change to either one used to land on one screen and miss the
// rest. Both are now single components; these hold them to the two things a form
// needs from a picker: the list it shows, and the value it reports back.

afterEach(cleanup);

const funds = [
  { id: "fund_general", name: "General Fund" },
  { id: "fund_building", name: "Building Fund" },
];

const accounts = [
  { id: "acc_bank", name: "Main bank", balanceMinor: 1_250_000 },
  { id: "acc_cash", name: "Cash box", balanceMinor: 45_000 },
];

describe("the fund picker", () => {
  it("offers every fund in the order the church keeps them", () => {
    render(<FundSelect id="f" value="fund_general" onChange={() => {}} funds={funds} />);

    const names = screen.getAllByRole("option").map((option) => option.textContent);
    expect(names).toEqual(["General Fund", "Building Fund"]);
  });

  it("shows the fund that is actually chosen", () => {
    render(<FundSelect id="f" value="fund_building" onChange={() => {}} funds={funds} />);
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("fund_building");
  });

  it("reports the id a treasurer picked, not its label", () => {
    const onChange = vi.fn();
    render(<FundSelect id="f" value="fund_general" onChange={onChange} funds={funds} />);

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "fund_building" } });

    expect(onChange).toHaveBeenCalledWith("fund_building");
  });
});

describe("the account picker", () => {
  it("keeps the receiving list plain", () => {
    render(<AccountSelect id="a" value="acc_bank" onChange={() => {}} accounts={accounts} />);

    const names = screen.getAllByRole("option").map((option) => option.textContent);
    expect(names).toEqual(["Main bank", "Cash box"]);
  });

  it("shows what each door holds when asked, so a transfer is not a guess", () => {
    render(
      <AccountSelect id="a" value="acc_bank" onChange={() => {}} accounts={accounts} showBalance />,
    );

    const names = screen.getAllByRole("option").map((option) => option.textContent);
    expect(names[0]).toContain("Main bank");
    expect(names[0]).toContain("12,500.00");
    expect(names[1]).toContain("450.00");
  });

  it("reports the account a treasurer picked", () => {
    const onChange = vi.fn();
    render(<AccountSelect id="a" value="acc_bank" onChange={onChange} accounts={accounts} />);

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "acc_cash" } });

    expect(onChange).toHaveBeenCalledWith("acc_cash");
  });
});
