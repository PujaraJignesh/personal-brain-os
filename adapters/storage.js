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
  PEOPLE: "People",
  GROUPS: "Groups",
  TAG_GROUPS: "TagGroups",
  CHECKPOINTS: "BalanceCheckpoints",
  ATTACHMENTS: "Attachments",
  META: "Meta",
};

export const HEADERS = {
  Inbox: ["id", "created_at", "raw_text", "source", "status", "converted_ref"],
  Tasks: ["id", "title", "next_action", "priority", "domain", "project", "status", "due_date", "created_at", "updated_at"],
  Accounts: ["account_id", "name", "type", "opening_balance", "currency", "status", "credit_limit", "billing_day", "due_day", "checkin_cadence"],
  BankTransactions: ["txn_id", "date", "account_id", "amount", "direction", "raw_description", "source", "reconcile_status", "type", "merchant", "group_id", "updated_at"],
  ExpenseSplits: ["split_id", "txn_id", "date", "category", "subcategory", "title", "amount", "owner", "person", "note", "need_tier", "tags", "group_id", "settled_status"],
  People: ["person_id", "name", "note", "status"],
  Groups: ["group_id", "name", "type", "status"],
  TagGroups: ["tag_group_id", "name", "values", "suggested_categories"],
  BalanceCheckpoints: ["checkpoint_id", "account_id", "as_of_date", "recorded_balance", "note", "created_at"],
  Attachments: ["attachment_id", "parent_type", "parent_id", "file_name", "mime_type", "drive_file_id", "drive_url", "uploaded_at"],
  Meta: ["key", "value", "updated_at"],
};

export const DEFAULT_TAG_GROUPS = [
  { tag_group_id: "tg_meal", name: "Meal", values: "breakfast,lunch,dinner,snacks", suggested_categories: "Food" },
  { tag_group_id: "tg_channel", name: "Channel", values: "delivery,dine-in,takeaway,quick-commerce,online", suggested_categories: "Food,Groceries,Shopping" },
  { tag_group_id: "tg_asset", name: "Asset", values: "Activa,SP 125,Car,Rented,Home", suggested_categories: "Fuel,Transport,Maintenance,Shopping" },
  { tag_group_id: "tg_context", name: "Context", values: "daily,family-visit,tour,work-business,party", suggested_categories: "" },
];

export const PRIORITIES = ["Urgent", "High", "Medium", "Low"];
export const DOMAINS = ["Health", "Finance", "Admin", "Home", "Travel", "Learning", "Career", "Ideas", "Work"];
export const EXPENSE_CATEGORIES = ["Food", "Groceries", "Fuel", "Transport", "Bills & Utilities", "Health", "Maintenance", "Shopping", "Subscriptions", "Travel", "Entertainment", "Other"];
export const NEED_TIERS = ["Essential", "Lifestyle", "Occasion"];
export const SPLIT_OWNERS = ["self", "receivable", "payable"];
export const TXN_TYPES = ["expense", "income", "transfer", "cc_payment", "iou_paid_by_other", "settlement"];
export const CHECKIN_CADENCES = ["off", "daily", "weekly", "monthly"];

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
