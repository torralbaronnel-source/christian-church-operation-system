import {
  ArrowLeftRight, BarChart3, Gift, HandCoins, Landmark, LayoutGrid, PiggyBank, Receipt,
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
