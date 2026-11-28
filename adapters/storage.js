/**
 * StorageAdapter factory & shared schema constants.
 * All UI modules talk strictly to this interface so V1 (Google Sheets / Demo)
 * can swap to SQLite/Postgres or another backend in V2 without UI rewrites.
 */

export const TABS = {
  INBOX: "Inbox",
  TASKS: "Tasks",
  ACCOUNTS: "Accounts",
  BANK_TXNS: "BankTransactions",
  SPLITS: "ExpenseSplits",
  META: "Meta",
};

export const HEADERS = {
  Inbox: ["id", "created_at", "raw_text", "source", "status", "converted_ref"],
  Tasks: ["id", "title", "next_action", "priority", "domain", "project", "status", "due_date", "created_at", "updated_at"],
  Accounts: ["account_id", "name", "type", "opening_balance", "currency", "status"],
  BankTransactions: ["txn_id", "date", "account_id", "amount", "direction", "raw_description", "source", "reconcile_status"],
  ExpenseSplits: ["split_id", "txn_id", "date", "category", "subcategory", "title", "amount", "owner", "person", "note"],
  Meta: ["key", "value", "updated_at"],
};

export const PRIORITIES = ["Urgent", "High", "Medium", "Low"];
export const DOMAINS = ["Health", "Finance", "Admin", "Home", "Travel", "Learning", "Career", "Ideas", "Work"];
export const EXPENSE_CATEGORIES = ["Food", "Groceries", "Transport", "Bills & Utilities", "Health", "Shopping", "Subscriptions", "Travel", "Entertainment", "Other"];
export const SPLIT_OWNERS = ["self", "shared", "receivable"];

export function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

export function nowISO() {
  return new Date().toISOString();
}
