import {
  ArrowLeftRight, BarChart3, Gift, HandCoins, Landmark, LayoutGrid, PiggyBank, Receipt, ShieldCheck,
  type LucideIcon,
} from "lucide-react";

export type FinanceSectionId =
  | "overview" | "tithes" | "donations" | "expenses" | "transactions"
  | "funds" | "budgets" | "reports" | "users";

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
  { id: "users", label: "Finance User Management", icon: ShieldCheck, description: "Deacons, treasurers and finance officers.", columns: ["Name", "Finance role", "Record", "Approve", "Reconcile"], emptyText: "No finance team members assigned yet.", action: "Assign finance role" },
];

export const financeSectionIds = financeSections.map((s) => s.id) as [FinanceSectionId, ...FinanceSectionId[]];
