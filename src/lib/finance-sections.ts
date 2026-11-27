import {
  ArrowLeftRight, BarChart3, Gift, HandCoins, Landmark, LayoutGrid, PiggyBank, Receipt, ShieldCheck,
  type LucideIcon,
} from "lucide-react";

/**
 * The seven finance sub-modules, plus the Overview that is their root.
 *
 * There used to be an eighth tab here for assigning the finance team. That is gone:
 * counting, approving and disbursing are granted from User Management roles, so a
 * church has one place that says who may do what.
 */
export type FinanceSectionId =
  | "overview" | "tithes" | "donations" | "expenses" | "transactions"
  | "funds" | "budgets" | "reports";

export interface FinanceSection {
  id: FinanceSectionId;
  label: string;
  icon: LucideIcon;
  description: string;
  columns: string[];
  emptyText: string;
  action?: string;
}

export const financeSections: FinanceSection[] = [
  { id: "overview", label: "Finance Overview", icon: LayoutGrid, description: "Income, expenses and available balances.", columns: ["Date", "Type", "Fund", "Description", "Amount"], emptyText: "Recent financial activity will appear here." },
  { id: "tithes", label: "Tithes & Offerings", icon: HandCoins, description: "Weekly and special service offerings.", columns: ["Service date", "Service", "Tithes", "Offerings", "Counted by", "Status"], emptyText: "No offering batches recorded yet.", action: "Record offering batch" },
  { id: "donations", label: "Donations", icon: Gift, description: "Special gifts and designated donations.", columns: ["Date", "Donor", "Designation", "Method", "Amount"], emptyText: "No donations recorded yet.", action: "Record donation" },
  { id: "expenses", label: "Expenses", icon: Receipt, description: "Church expenditures and reimbursements.", columns: ["Date", "Payee", "Category", "Requested by", "Approval", "Amount"], emptyText: "No expense requests yet.", action: "New expense request" },
  { id: "transactions", label: "Financial Transactions", icon: ArrowLeftRight, description: "Complete transaction history.", columns: ["Date", "Reference", "Type", "Account", "Recorded by", "Amount"], emptyText: "No transactions yet." },
  { id: "funds", label: "Funds & Accounts", icon: Landmark, description: "Cash, bank accounts and designated funds.", columns: ["Name", "Type", "Restriction", "Balance"], emptyText: "No funds or accounts set up yet.", action: "Add fund or account" },
  { id: "budgets", label: "Budgets", icon: PiggyBank, description: "Approved budgets and spending limits.", columns: ["Department", "Period", "Approved", "Spent", "Remaining"], emptyText: "No budgets created yet.", action: "Create budget" },
  { id: "reports", label: "Financial Reports", icon: BarChart3, description: "Monthly, quarterly and annual reports.", columns: ["Report", "Period", "Prepared by", "Status"], emptyText: "Reports will be available once transactions are recorded." },
];

export const financeSectionIds = financeSections.map((s) => s.id) as [FinanceSectionId, ...FinanceSectionId[]];

/**
 * The five doors a treasurer actually walks through.
 *
 * The eight sub-modules above are how the books are organised; they are not how a
 * church treasurer thinks. They think: money came in, money went out, look after
 * the church's money, read the reports, keep up with the BIR. These five groups are
 * that list, and every screen stays one click away inside them.
 *
 * A group is a lens and never a new permission. Every area inside it keeps the
 * grant it already had (`finance.tithes`, `finance.reports`, …), so sitting a
 * screen next to one a person may open does not open it for them.
 */
export type FinanceNavId = "received" | "spent" | "money" | "reports" | "tax";

export interface FinanceNavGroup {
  id: FinanceNavId;
  label: string;
  /** The same door, shortened for a collapsed side bar. */
  shortLabel: string;
  icon: LucideIcon;
  description: string;
  /** The areas this door opens, in the order they are shown inside it. */
  sections: FinanceSectionId[];
  /** The area the door opens on. */
  entry: FinanceSectionId;
  /** A part of the entry area to open straight on, when the door is a lens on it. */
  focus?: "tax";
}

export const financeNav: FinanceNavGroup[] = [
  { id: "received", label: "Record Money Received", shortLabel: "Money received", icon: HandCoins, description: "Tithes, offerings, donations, contributions and other income.", sections: ["tithes", "donations"], entry: "tithes" },
  { id: "spent", label: "Record Money Spent", shortLabel: "Money spent", icon: Receipt, description: "Utilities, salaries, transportation, supplies and ministry expenses.", sections: ["expenses"], entry: "expenses" },
  { id: "money", label: "Manage Church Money", shortLabel: "Church money", icon: Landmark, description: "Cash, bank accounts, funds, transfers and balances.", sections: ["funds", "transactions"], entry: "funds" },
  { id: "reports", label: "View Financial Reports", shortLabel: "Reports", icon: BarChart3, description: "Income, expenses, balances, budgets and financial statements.", sections: ["reports", "budgets"], entry: "reports" },
  { id: "tax", label: "Tax & Compliance", shortLabel: "Tax", icon: ShieldCheck, description: "BIR forms, tax calculations, filing preparation and deadlines.", sections: ["reports"], entry: "reports", focus: "tax" },
];

/** The door an area is shown under. Reports are reachable from two doors, so the first wins. */
export function financeNavGroupFor(section: FinanceSectionId): FinanceNavGroup | undefined {
  return financeNav.find((group) => group.sections.includes(section));
}

/**
 * The doors one person may open. A door shows when at least one area inside it is
 * readable, and the areas inside it are then filtered by their own grants.
 */
export function readableFinanceNav(permissions: PermissionMap | null): FinanceNavGroup[] {
  if (!permissions) return [...financeNav];
  return financeNav.filter((group) =>
    group.sections.some((id) => Boolean(permissions[financeResource(id)]?.["read"])),
  );
}

/** The areas of one door this person may open, in the order the door lists them. */
export function readableSectionsIn(
  group: FinanceNavGroup,
  permissions: PermissionMap | null,
): FinanceSection[] {
  return group.sections
    .filter((id) => canReadFinanceSection(id, permissions))
    .map((id) => financeSections.find((section) => section.id === id))
    .filter((section): section is FinanceSection => Boolean(section));
}

/** The address that opens a door, for the side bar and the launchpad. */
export function financeNavSearch(group: FinanceNavGroup): { section: FinanceSectionId; focus?: "tax" } {
  return group.focus ? { section: group.entry, focus: group.focus } : { section: group.entry };
}

/** Grants are held per sub-module, e.g. `finance.budgets`. */
export function financeResource(id: FinanceSectionId): string {
  return `finance.${id}`;
}

export type PermissionMap = Record<string, Record<string, boolean>>;

/**
 * The finance sub-modules one person may open.
 *
 * Each sub-module asks for its own read grant, so a role trusted with Tithes does
 * not reach Budgets or Reports by typing the address. Pass `null` for a visitor
 * with no account (the demo), who sees the whole module.
 */
export function readableFinanceSections(permissions: PermissionMap | null): FinanceSection[] {
  if (!permissions) return [...financeSections];
  return financeSections.filter((section) => Boolean(permissions[financeResource(section.id)]?.["read"]));
}

/** Does this person hold read on one sub-module? */
export function canReadFinanceSection(id: FinanceSectionId, permissions: PermissionMap | null): boolean {
  if (!permissions) return true;
  return Boolean(permissions[financeResource(id)]?.["read"]);
}

/** "Finance › Tithes & Offerings" — the trail shown above the page title. */
export function financeBreadcrumb(id: FinanceSectionId): string[] {
  if (id === "overview") return ["Finance"];
  const section = financeSections.find((s) => s.id === id);
  return ["Finance", section?.label ?? "Overview"];
}
