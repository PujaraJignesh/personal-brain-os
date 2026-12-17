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
  CATEGORIES: "Categories",
  TAG_GROUPS: "TagGroups",
  CHECKPOINTS: "BalanceCheckpoints",
  ATTACHMENTS: "Attachments",
  META: "Meta",
  GOALS: "Goals",
};

export const HEADERS = {
  Inbox: ["id", "created_at", "raw_text", "source", "status", "converted_ref"],
  Tasks: ["id", "title", "next_action", "priority", "domain", "project", "status", "due_date", "created_at", "updated_at"],
  Accounts: [
    "account_id", "name", "type", "opening_balance", "currency", "status",
    "credit_limit", "billing_day", "due_day", "checkin_cadence", "owner_person", "exclude_net_worth",
    "platform", "asset_class", "purpose", "liquidity", "maturity_date",
    "interest_rate", "payout_freq", "payout_account_id", "account_ref", "details",
    "provider", "interest_type", "duration_months",
  ],
  BankTransactions: ["txn_id", "date", "account_id", "amount", "direction", "raw_description", "source", "reconcile_status", "type", "merchant", "group_id", "updated_at", "time", "transfer_ref", "holding_entity_id", "units"],
  ExpenseSplits: ["split_id", "txn_id", "date", "category", "subcategory", "title", "amount", "owner", "person", "note", "need_tier", "tags", "group_id", "settled_status", "holding_entity_id", "units", "target_account_id", "tds_amount", "tds_account_id", "transfer_type"],
  People: ["person_id", "name", "note", "status", "kind", "relationship", "phone", "email", "upi_id", "tax_id", "important_date", "address", "website", "links", "properties"],
  Groups: ["group_id", "name", "type", "status"],
  Categories: ["category_id", "name", "parent_id", "kind", "status"],
  TagGroups: ["tag_group_id", "name", "values", "suggested_categories", "status"],
  BalanceCheckpoints: ["checkpoint_id", "account_id", "as_of_date", "recorded_balance", "note", "created_at"],
  Attachments: ["attachment_id", "parent_type", "parent_id", "file_name", "mime_type", "drive_file_id", "drive_url", "uploaded_at"],
  Meta: ["key", "value", "updated_at"],
  Goals: ["goal_id", "name", "goal_type", "target_amount", "target_pct", "horizon_filter", "purpose_filter", "liquidity_filter", "linked_account_ids", "linked_entity_ids", "target_date", "status", "note"],
};

export const DEFAULT_TAG_GROUPS = [
  { tag_group_id: "tg_meal", name: "Meal", values: "breakfast,lunch,dinner,snacks,refreshments", suggested_categories: "Food & Groceries", status: "active" },
  { tag_group_id: "tg_channel", name: "Channel", values: "delivery,dine-in,takeaway,quick-commerce,online", suggested_categories: "Food & Groceries,Personal & Lifestyle", status: "active" },
  { tag_group_id: "tg_asset", name: "Asset", values: "Activa,SP 125,Wagon R,Rented,Friend's Vehicle,Home", suggested_categories: "Transport,Housing & Utilities", status: "active" },
  { tag_group_id: "tg_context", name: "Context", values: "daily,family-visit,tour,work-business,party", suggested_categories: "", status: "active" },
  { tag_group_id: "tg_billing", name: "Billing", values: "subscription,one-time,emi", suggested_categories: "", status: "active" },
  { tag_group_id: "tg_platform", name: "Platform", values: "Swiggy,Zomato,Blinkit,Zepto,BigBasket,Amazon,Flipkart,Direct", suggested_categories: "Food & Groceries,Shopping & Lifestyle", status: "active" },
];

export const DEFAULT_CATEGORIES = [
  { category_id: "cat_food", name: "Food & Groceries", parent_id: "", kind: "expense", status: "active" },
  { category_id: "cat_food_groc", name: "Groceries & Staples", parent_id: "cat_food", kind: "expense", status: "active" },
  { category_id: "cat_food_milk", name: "Milk & Dairy", parent_id: "cat_food", kind: "expense", status: "active" },
  { category_id: "cat_food_meal", name: "Prepared Meals", parent_id: "cat_food", kind: "expense", status: "active" },
  { category_id: "cat_food_snk", name: "Snacks & Beverages", parent_id: "cat_food", kind: "expense", status: "active" },
  { category_id: "cat_home", name: "Housing & Utilities", parent_id: "", kind: "expense", status: "active" },
  { category_id: "cat_home_rent", name: "Rent", parent_id: "cat_home", kind: "expense", status: "active" },
  { category_id: "cat_home_soc", name: "Society Maintenance", parent_id: "cat_home", kind: "expense", status: "active" },
  { category_id: "cat_home_elec", name: "Electricity", parent_id: "cat_home", kind: "expense", status: "active" },
  { category_id: "cat_home_gas", name: "Gas", parent_id: "cat_home", kind: "expense", status: "active" },
  { category_id: "cat_home_wat", name: "Water", parent_id: "cat_home", kind: "expense", status: "active" },
  { category_id: "cat_home_net", name: "Internet & Mobile", parent_id: "cat_home", kind: "expense", status: "active" },
  { category_id: "cat_home_cln", name: "Household & Cleaning", parent_id: "cat_home", kind: "expense", status: "active" },
  { category_id: "cat_home_rep", name: "Appliances & Repairs", parent_id: "cat_home", kind: "expense", status: "active" },
  { category_id: "cat_home_upg", name: "Home Upgrade", parent_id: "cat_home", kind: "expense", status: "active" },
  { category_id: "cat_trn", name: "Transport", parent_id: "", kind: "expense", status: "active" },
  { category_id: "cat_trn_fuel", name: "Fuel", parent_id: "cat_trn", kind: "expense", status: "active" },
  { category_id: "cat_trn_svc", name: "Vehicle Service & Repairs", parent_id: "cat_trn", kind: "expense", status: "active" },
  { category_id: "cat_trn_cab", name: "Cab / Transit", parent_id: "cat_trn", kind: "expense", status: "active" },
  { category_id: "cat_trn_toll", name: "Tolls & Parking", parent_id: "cat_trn", kind: "expense", status: "active" },
  { category_id: "cat_hlth", name: "Health & Medical", parent_id: "", kind: "expense", status: "active" },
  { category_id: "cat_hlth_doc", name: "Consultation", parent_id: "cat_hlth", kind: "expense", status: "active" },
  { category_id: "cat_hlth_med", name: "Medicines", parent_id: "cat_hlth", kind: "expense", status: "active" },
  { category_id: "cat_hlth_lab", name: "Diagnostics & Labs", parent_id: "cat_hlth", kind: "expense", status: "active" },
  { category_id: "cat_hlth_trt", name: "Treatments", parent_id: "cat_hlth", kind: "expense", status: "active" },
  { category_id: "cat_pers", name: "Personal & Lifestyle", parent_id: "", kind: "expense", status: "active" },
  { category_id: "cat_pers_app", name: "Apparel & Laundry", parent_id: "cat_pers", kind: "expense", status: "active" },
  { category_id: "cat_pers_grm", name: "Grooming & Care", parent_id: "cat_pers", kind: "expense", status: "active" },
  { category_id: "cat_pers_bk", name: "Books & Learning", parent_id: "cat_pers", kind: "expense", status: "active" },
  { category_id: "cat_pers_ent", name: "Entertainment", parent_id: "cat_pers", kind: "expense", status: "active" },
  { category_id: "cat_pers_sw", name: "Software & Digital", parent_id: "cat_pers", kind: "expense", status: "active" },
  { category_id: "cat_pers_hab", name: "Personal Habits", parent_id: "cat_pers", kind: "expense", status: "active" },
  { category_id: "cat_trvl", name: "Travel", parent_id: "", kind: "expense", status: "active" },
  { category_id: "cat_trvl_hot", name: "Lodging / Hotels", parent_id: "cat_trvl", kind: "expense", status: "active" },
  { category_id: "cat_trvl_tkt", name: "Flights & Trains", parent_id: "cat_trvl", kind: "expense", status: "active" },
  { category_id: "cat_trvl_prm", name: "Tour Permits & Entry", parent_id: "cat_trvl", kind: "expense", status: "active" },
  { category_id: "cat_soc", name: "Social & Occasions", parent_id: "", kind: "expense", status: "active" },
  { category_id: "cat_soc_gift", name: "Gifts", parent_id: "cat_soc", kind: "expense", status: "active" },
  { category_id: "cat_soc_host", name: "Hosting & Parties", parent_id: "cat_soc", kind: "expense", status: "active" },
  { category_id: "cat_soc_don", name: "Donations & Charity", parent_id: "cat_soc", kind: "expense", status: "active" },
  { category_id: "cat_fin", name: "Financial & Admin", parent_id: "", kind: "expense", status: "active" },
  { category_id: "cat_fin_ins", name: "Insurance", parent_id: "cat_fin", kind: "expense", status: "active" },
  { category_id: "cat_fin_fee", name: "Bank & Late Fees", parent_id: "cat_fin", kind: "expense", status: "active" },
  { category_id: "cat_fin_tax", name: "Taxes & Govt Fees", parent_id: "cat_fin", kind: "expense", status: "active" },
  { category_id: "cat_fin_leg", name: "Legal & Documentation", parent_id: "cat_fin", kind: "expense", status: "active" },
  { category_id: "cat_oth", name: "Other", parent_id: "", kind: "expense", status: "active" },
  { category_id: "cat_inc_sal", name: "Salary", parent_id: "", kind: "income", status: "active" },
  { category_id: "cat_inc_sal_base", name: "Base Salary", parent_id: "cat_inc_sal", kind: "income", status: "active" },
  { category_id: "cat_inc_sal_arr", name: "Arrears", parent_id: "cat_inc_sal", kind: "income", status: "active" },
  { category_id: "cat_inc_sal_bon", name: "Bonus", parent_id: "cat_inc_sal", kind: "income", status: "active" },
  { category_id: "cat_inc_int", name: "Interest & Dividends", parent_id: "", kind: "income", status: "active" },
  { category_id: "cat_inc_cb", name: "Cashback & Refunds", parent_id: "", kind: "income", status: "active" },
  { category_id: "cat_inc_oth", name: "Other Income", parent_id: "", kind: "income", status: "active" },
];

export const PRIORITIES = ["Urgent", "High", "Medium", "Low"];
export const DOMAINS = ["Health", "Finance", "Admin", "Home", "Travel", "Learning", "Career", "Ideas", "Work"];
export const EXPENSE_CATEGORIES = ["Food", "Groceries", "Fuel", "Transport", "Bills & Utilities", "Health", "Maintenance", "Shopping", "Subscriptions", "Travel", "Entertainment", "Other"];
export const NEED_TIERS = ["Essential", "Lifestyle", "Occasion"];
export const SPLIT_OWNERS = ["self", "xfer", "holding_fee", "receivable", "payable", "reimbursement", "iou_repayment", "iou_received"];
export function isIOUOwner(owner) {
  return owner === "receivable" || owner === "payable" || owner === "reimbursement" || owner === "iou_repayment" || owner === "iou_received";
}
export function iouSignedAmount(s) {
  const amt = Number(s?.amount || 0);
  if (s?.owner === "receivable" || s?.owner === "iou_repayment") return amt;
  if (s?.owner === "payable" || s?.owner === "reimbursement" || s?.owner === "iou_received") return -amt;
  return 0;
}
export const ENTITY_KINDS = ["person", "company", "entity"];
export const RELATIONSHIP_PRESETS = ["Self", "Spouse", "Parent", "Child", "Sibling", "Friend", "Colleague", "Landlord", "CA / Advisor", "Current Employer", "Past Employer", "Client", "Vendor", "Broker / Bank", "Household", "Govt / Tax"];
export const LINK_TYPES = [
  { id: "spouse_of", label: "Spouse of" },
  { id: "child_of", label: "Child of (Parent is)" },
  { id: "parent_of", label: "Parent of (Child is)" },
  { id: "sibling_of", label: "Sibling of" },
  { id: "works_at", label: "Works at" },
  { id: "related_to", label: "Related / Linked to" },
];
export const TXN_TYPES = ["expense", "income", "transfer", "investment_purchase", "cc_payment", "iou_paid_by_other", "settlement"];
export const CHECKIN_CADENCES = ["off", "daily", "weekly", "monthly"];
export const ACCOUNT_ASSET_CLASSES = [
  "Savings / Bank", "Cash / Wallet", "Credit Card",
  "Fixed Deposit (FD)", "Recurring Deposit (RD)", "Corporate Bonds",
  "Mutual Funds / SIP", "Stocks & IPO", "PPF / Tax Asset", "Loan", "Other",
];
export const ACCOUNT_PURPOSES = [
  ["operating", "Operating / Spending"],
  ["saving", "Saving"],
  ["investment", "Investment"],
  ["debt", "Debt / Credit"],
];
export const ACCOUNT_LIQUIDITIES = [
  ["liquid", "Liquid"],
  ["locked", "Locked / Illiquid"],
];
export const PAYOUT_FREQS = [
  ["", "None / N.A."],
  ["cumulative", "Cumulative (at Maturity)"],
  ["monthly", "Monthly"],
  ["quarterly", "Quarterly"],
  ["half_yearly", "Half-Yearly"],
  ["annual", "Annual"],
];
export const GOAL_TYPES = [
  ["buffer", "Target Balance / Buffer (e.g. Short-Term Saving)"],
  ["income_pct", "% of Monthly Income Rule (e.g. 25% → Savings)"],
  ["milestone", "Milestone / Purchase Goal (e.g. Car + Linked Entities)"],
];

export function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

export function nowTimeLocal() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function nowISO() {
  return new Date().toISOString();
}
