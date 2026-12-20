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
  ENTITY_BLUEPRINTS: "EntityBlueprints",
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
    "blueprint_id", "relationship_id", "institution_id", "properties",
  ],
  BankTransactions: ["txn_id", "date", "account_id", "amount", "direction", "raw_description", "source", "reconcile_status", "type", "merchant", "group_id", "updated_at", "time", "transfer_ref", "holding_entity_id", "units"],
  ExpenseSplits: ["split_id", "txn_id", "date", "category", "subcategory", "title", "amount", "owner", "person", "note", "need_tier", "tags", "group_id", "settled_status", "holding_entity_id", "units", "target_account_id", "tds_amount", "tds_account_id", "transfer_type"],
  People: ["person_id", "name", "note", "status", "kind", "relationship", "phone", "email", "upi_id", "tax_id", "important_date", "address", "website", "links", "properties", "blueprint_id"],
  Groups: ["group_id", "name", "type", "status"],
  Categories: ["category_id", "name", "parent_id", "kind", "status"],
  TagGroups: ["tag_group_id", "name", "values", "suggested_categories", "status"],
  BalanceCheckpoints: ["checkpoint_id", "account_id", "as_of_date", "recorded_balance", "note", "created_at"],
  Attachments: ["attachment_id", "parent_type", "parent_id", "file_name", "mime_type", "drive_file_id", "drive_url", "uploaded_at"],
  Meta: ["key", "value", "updated_at"],
  Goals: ["goal_id", "name", "goal_type", "target_amount", "target_pct", "horizon_filter", "purpose_filter", "liquidity_filter", "linked_account_ids", "linked_entity_ids", "target_date", "status", "note"],
  EntityBlueprints: ["blueprint_id", "name", "category", "icon", "services", "fields", "capabilities", "status"],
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
export const RELATIONSHIP_PRESETS = ["Self", "Spouse", "Parent", "Child", "Sibling", "Friend", "Colleague", "Landlord", "CA / Advisor", "Current Employer", "Past Employer", "Client", "Vendor", "Broker / Bank", "Bank Relationship", "Household", "Govt / Tax"];
export const LINK_TYPES = [
  { id: "spouse_of", label: "Spouse of" },
  { id: "child_of", label: "Child of (Parent is)" },
  { id: "parent_of", label: "Parent of (Child is)" },
  { id: "sibling_of", label: "Sibling of" },
  { id: "customer_of", label: "Customer / Relationship with" },
  { id: "belongs_to_rel", label: "Under Relationship" },
  { id: "broker_dp", label: "Broker / DP Platform" },
  { id: "custodian_at", label: "Custodian / Depository" },
  { id: "facilitated_by", label: "Facilitated on (Platform)" },
  { id: "issued_by", label: "Issued / Provided by" },
  { id: "purchased_from", label: "Purchased from (Vendor)" },
  { id: "located_at", label: "Located at (Place / Home)" },
  { id: "owned_by", label: "Owned / Managed by" },
  { id: "met_through", label: "Met at / Introduced by" },
  { id: "works_at", label: "Works at" },
  { id: "related_to", label: "Related / Linked to" },
];

function bpRow(blueprint_id, name, category, icon, services, fields, capabilities = "") {
  return {
    blueprint_id,
    name,
    category,
    icon,
    services: JSON.stringify(services || []),
    fields: JSON.stringify(fields || []),
    capabilities,
    status: "active",
  };
}

export const DEFAULT_BLUEPRINTS = [
  bpRow("bp_person", "Person / Contact", "People", "👤", [], [
    { key: "birthday", label: "Birthday / Anniversary", type: "date", remind_days: 7, annual: true },
    { key: "met_where", label: "Met Where / Context", type: "text", placeholder: "e.g., Bangalore Meetup, College" },
    { key: "city", label: "City", type: "text" },
  ], "person"),
  bpRow("bp_bank", "Bank Operating in India", "Institutions", "🏦", ["bp_savings", "bp_current", "bp_credit_card", "bp_loan", "bp_govt_tax", "bp_holding"], [
    { key: "rbi_category", label: "Bank Type", type: "select", options: ["Private Sector", "Public Sector", "Small Finance", "Payments Bank", "Foreign Bank", "Co-operative"] },
    { key: "ifsc_prefix", label: "IFSC Prefix", type: "text", placeholder: "e.g., ICIC, HDFC, SBIN" },
    { key: "helpline", label: "Customer Care", type: "text" },
  ], "institution,bank"),
  bpRow("bp_depository", "Depository (CDSL / NSDL)", "Institutions", "🏛", ["bp_demat"], [
    { key: "depository_code", label: "Depository Code", type: "text", placeholder: "CDSL / NSDL" },
  ], "institution,depository"),
  bpRow("bp_platform", "Platform / Broker / App", "Institutions", "📱", ["bp_wallet", "bp_demat", "bp_broker_rel", "bp_holding"], [
    { key: "platform_kind", label: "Platform Role", type: "select", options: ["Broker / Investing", "Fixed Income / FD / Bonds", "Payments / Wallet", "Food & Grocery", "Shopping / Commerce", "General Service"] },
  ], "institution,platform"),
  bpRow("bp_company", "Company / Employer / Vendor", "Institutions", "🏢", [], [
    { key: "industry", label: "Industry / Role", type: "text", placeholder: "e.g., Employer, Merchant, Restaurant" },
    { key: "gstin", label: "GSTIN / Reg ID", type: "text" },
  ], "institution,company"),
  bpRow("bp_bank_rel", "Bank Relationship (Customer ID)", "Relationships", "🤝", ["bp_savings", "bp_current", "bp_credit_card", "bp_loan", "bp_govt_tax", "bp_holding"], [
    { key: "bank_entity_id", label: "Bank", type: "entity_ref", ref_blueprints: ["bp_bank"] },
    { key: "customer_id", label: "Customer ID / CIF", type: "text", placeholder: "e.g., 582910432" },
    { key: "branch", label: "Home Branch", type: "text" },
    { key: "rm_contact", label: "RM Name / Phone", type: "text" },
    { key: "tier", label: "Banking Tier", type: "text", placeholder: "e.g., Wealth, Imperia, Select" },
    { key: "netbanking_id", label: "NetBanking Login ID", type: "text" },
  ], "relationship_parent,bank_rel"),
  bpRow("bp_broker_rel", "Platform / Broker Relationship", "Relationships", "🤝", ["bp_wallet", "bp_demat", "bp_holding"], [
    { key: "platform_entity_id", label: "Platform / Broker", type: "entity_ref", ref_blueprints: ["bp_platform"] },
    { key: "client_id", label: "Client / Login ID", type: "text", placeholder: "e.g., AB1234" },
  ], "relationship_parent,broker_rel"),
  bpRow("bp_savings", "Savings Account", "Accounts", "💳", [], [
    { key: "account_no", label: "Account Number / Last 4", type: "text", placeholder: "e.g., 7487 or full A/C No" },
    { key: "ifsc", label: "IFSC Code", type: "text", placeholder: "e.g., ICIC0000123" },
    { key: "upi_id", label: "UPI ID", type: "text", placeholder: "e.g., name@okicici" },
    { key: "nominee", label: "Nominee", type: "text" },
  ], "ledger,bank_service"),
  bpRow("bp_current", "Current Account", "Accounts", "💼", [], [
    { key: "account_no", label: "Account Number / Last 4", type: "text" },
    { key: "ifsc", label: "IFSC Code", type: "text" },
    { key: "business_name", label: "Registered Business / GST", type: "text" },
  ], "ledger,bank_service"),
  bpRow("bp_credit_card", "Credit Card", "Accounts", "💳", [], [
    { key: "card_variant", label: "Card Variant", type: "text", placeholder: "e.g., Amazon Pay, Regalia Gold" },
    { key: "last4", label: "Card Last 4 Digits", type: "text", placeholder: "e.g., 4321" },
    { key: "network", label: "Card Network", type: "select", options: ["Visa", "Mastercard", "RuPay", "Amex", "Diners"] },
    { key: "credit_limit", label: "Credit Limit (INR)", type: "number" },
    { key: "billing_day", label: "Billing Day (1-31)", type: "number" },
    { key: "due_day", label: "Payment Due Day (1-31)", type: "number", remind_days: 5 },
    { key: "renewal_date", label: "Annual Fee / Expiry Date", type: "date", remind_days: 15 },
  ], "ledger,bank_service,credit_card"),
  bpRow("bp_loan", "Loan Account", "Accounts", "🏠", [], [
    { key: "loan_type", label: "Loan Type", type: "select", options: ["Home Loan", "Vehicle Loan", "Personal Loan", "Education Loan", "Overdraft", "Gold Loan"] },
    { key: "loan_no", label: "Loan Account No.", type: "text" },
    { key: "interest_rate", label: "Interest Rate (% p.a.)", type: "number" },
    { key: "emi_amount", label: "Monthly EMI (INR)", type: "number" },
    { key: "emi_day", label: "EMI Day (1-31)", type: "number", remind_days: 5 },
    { key: "end_date", label: "Loan End Date", type: "date", remind_days: 30 },
  ], "ledger,bank_service,loan"),
  bpRow("bp_demat", "Demat Account", "Accounts", "📊", [], [
    { key: "depository", label: "Depository", type: "select", options: ["CDSL", "NSDL"] },
    { key: "broker_dp", label: "Broker / DP", type: "text", placeholder: "e.g., Zerodha, Groww, HDFC Sec" },
    { key: "dp_id", label: "DP ID", type: "text", placeholder: "e.g., 12081600" },
    { key: "bo_id", label: "BO / Client ID", type: "text" },
  ], "ledger,demat"),
  bpRow("bp_wallet", "Platform / Cash Wallet", "Accounts", "👛", [], [
    { key: "wallet_id", label: "Wallet / Login / Mobile ID", type: "text" },
  ], "ledger,platform_service"),
  bpRow("bp_govt_tax", "Govt / Retirement / Tax", "Accounts", "🏛", [], [
    { key: "scheme", label: "Scheme", type: "select", options: ["PPF", "EPF", "NPS", "TDS / 26AS", "SGB", "NSC / KVP"] },
    { key: "scheme_id", label: "UAN / PRAN / PPF A/C / PAN", type: "text" },
    { key: "maturity_date", label: "Maturity / Lock-in End", type: "date", remind_days: 30 },
  ], "ledger,bank_service,tax_asset"),
  bpRow("bp_cash", "Cash Wallet", "Accounts", "💵", [], [
    { key: "location", label: "Where Held", type: "text", placeholder: "e.g., Wallet, Home Safe" },
  ], "ledger"),
  bpRow("bp_holding", "Investment / Deposit Holding", "Assets & Holdings", "📈", [], [
    { key: "isin", label: "ISIN / Folio / FD Receipt No.", type: "text" },
    { key: "maturity_date", label: "Maturity Date", type: "date", remind_days: 30 },
  ], "holding"),
  bpRow("bp_inventory", "Inventory & Warranty Item", "Inventory", "📦", [], [
    { key: "item_category", label: "Category", type: "select", options: ["Electronics", "Home Appliance", "Vehicle", "Furniture", "Document / ID", "Tool", "Other"] },
    { key: "brand", label: "Brand", type: "text" },
    { key: "model", label: "Model / Variant", type: "text" },
    { key: "serial_no", label: "Serial / Reg No.", type: "text" },
    { key: "location", label: "Location / Room", type: "text" },
    { key: "vendor", label: "Purchased From", type: "text" },
    { key: "purchase_date", label: "Purchase Date", type: "date" },
    { key: "purchase_cost", label: "Purchase Cost (INR)", type: "number" },
    { key: "warranty_months", label: "Warranty (months)", type: "number" },
    { key: "warranty_end", label: "Warranty Expiry Date", type: "date", remind_days: 30 },
    { key: "service_interval_months", label: "Service Every (months)", type: "number" },
    { key: "next_service_due", label: "Next Service Due", type: "date", remind_days: 14 },
  ], "inventory"),
  bpRow("bp_notice", "Policy / Subscription / Notice", "Notices", "🔔", [], [
    { key: "notice_kind", label: "Notice Type", type: "select", options: ["Health Insurance", "Term Life Insurance", "Vehicle Insurance", "AMC / Service Plan", "Subscription", "License / Passport", "Tax Advance / Filing", "Rent / Maintenance"] },
    { key: "provider", label: "Provider / Issuer", type: "text" },
    { key: "policy_ref", label: "Policy / Sub Ref", type: "text" },
    { key: "expected_amount", label: "Expected Cost (INR)", type: "number" },
    { key: "frequency", label: "Frequency", type: "select", options: ["Annual", "Monthly", "Quarterly", "Half-Yearly", "One-Time"] },
    { key: "next_due_date", label: "Next Due / Expiry Date", type: "date", remind_days: 30 },
    { key: "auto_renew", label: "Renewal Mode", type: "select", options: ["Manual Notice", "Auto-Debit / Autopay"] },
  ], "notice"),
  bpRow("bp_place", "Place / Destination", "Places", "📍", [], [
    { key: "visit_status", label: "Status", type: "select", options: ["Wishlist", "Visited", "Want to Revisit"] },
    { key: "country_state", label: "Country / State", type: "text" },
    { key: "city_region", label: "City / Region", type: "text" },
    { key: "best_season", label: "Best Time to Visit", type: "text", placeholder: "e.g., Oct - Feb" },
    { key: "visited_date", label: "Last Visited Date", type: "date" },
    { key: "budget_est", label: "Budget / Actual Spend (INR)", type: "number" },
    { key: "rating", label: "Rating (1-5)", type: "number" },
  ], "place"),
];

export const DEFAULT_INSTITUTIONS = [
  { person_id: "ent_bank_icici", name: "ICICI Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", website: "https://www.icicibank.com", properties: { rbi_category: "Private Sector", ifsc_prefix: "ICIC" } },
  { person_id: "ent_bank_hdfc", name: "HDFC Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", website: "https://www.hdfcbank.com", properties: { rbi_category: "Private Sector", ifsc_prefix: "HDFC" } },
  { person_id: "ent_bank_sbi", name: "State Bank of India (SBI)", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Public sector bank", website: "https://www.onlinesbi.sbi", properties: { rbi_category: "Public Sector", ifsc_prefix: "SBIN" } },
  { person_id: "ent_bank_axis", name: "Axis Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", website: "https://www.axisbank.com", properties: { rbi_category: "Private Sector", ifsc_prefix: "UTIB" } },
  { person_id: "ent_bank_kotak", name: "Kotak Mahindra Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", website: "https://www.kotak.com", properties: { rbi_category: "Private Sector", ifsc_prefix: "KKBK" } },
  { person_id: "ent_bank_yes", name: "Yes Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", website: "https://www.yesbank.in", properties: { rbi_category: "Private Sector", ifsc_prefix: "YESB" } },
  { person_id: "ent_bank_idfc", name: "IDFC First Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", website: "https://www.idfcfirstbank.com", properties: { rbi_category: "Private Sector", ifsc_prefix: "IDFB" } },
  { person_id: "ent_bank_indus", name: "IndusInd Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", website: "https://www.indusind.com", properties: { rbi_category: "Private Sector", ifsc_prefix: "INDB" } },
  { person_id: "ent_bank_fed", name: "Federal Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", website: "https://www.federalbank.co.in", properties: { rbi_category: "Private Sector", ifsc_prefix: "FDRL" } },
  { person_id: "ent_bank_bob", name: "Bank of Baroda", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Public sector bank", website: "https://www.bankofbaroda.in", properties: { rbi_category: "Public Sector", ifsc_prefix: "BARB" } },
  { person_id: "ent_bank_pnb", name: "Punjab National Bank (PNB)", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Public sector bank", website: "https://www.pnbindia.in", properties: { rbi_category: "Public Sector", ifsc_prefix: "PUNB" } },
  { person_id: "ent_bank_can", name: "Canara Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Public sector bank", website: "https://canarabank.com", properties: { rbi_category: "Public Sector", ifsc_prefix: "CNRB" } },
  { person_id: "ent_bank_ubi", name: "Union Bank of India", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Public sector bank", website: "https://www.unionbankofindia.co.in", properties: { rbi_category: "Public Sector", ifsc_prefix: "UBIN" } },
  { person_id: "ent_bank_inb", name: "Indian Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Public sector bank", properties: { rbi_category: "Public Sector", ifsc_prefix: "IDIB" } },
  { person_id: "ent_bank_rbl", name: "RBL Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", properties: { rbi_category: "Private Sector", ifsc_prefix: "RATN" } },
  { person_id: "ent_bank_bandhan", name: "Bandhan Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Private sector bank", properties: { rbi_category: "Private Sector", ifsc_prefix: "BDBL" } },
  { person_id: "ent_bank_au", name: "AU Small Finance Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Small finance bank", properties: { rbi_category: "Small Finance", ifsc_prefix: "AUBL" } },
  { person_id: "ent_bank_unity", name: "Unity Small Finance Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Small finance bank", properties: { rbi_category: "Small Finance", ifsc_prefix: "UNBA" } },
  { person_id: "ent_bank_suryoday", name: "Suryoday Small Finance Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Small finance bank", properties: { rbi_category: "Small Finance", ifsc_prefix: "SURY" } },
  { person_id: "ent_bank_equitas", name: "Equitas Small Finance Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Small finance bank", properties: { rbi_category: "Small Finance", ifsc_prefix: "ESFB" } },
  { person_id: "ent_bank_ippb", name: "India Post Payments Bank", kind: "company", blueprint_id: "bp_bank", relationship: "Broker / Bank", note: "Payments bank", properties: { rbi_category: "Payments Bank", ifsc_prefix: "IPOS" } },
  { person_id: "ent_dep_cdsl", name: "CDSL", kind: "company", blueprint_id: "bp_depository", relationship: "Broker / Bank", note: "Central Depository Services Limited", website: "https://www.cdslindia.com", properties: { depository_code: "CDSL" } },
  { person_id: "ent_dep_nsdl", name: "NSDL", kind: "company", blueprint_id: "bp_depository", relationship: "Broker / Bank", note: "National Securities Depository Limited", website: "https://nsdl.co.in", properties: { depository_code: "NSDL" } },
  { person_id: "ent_plat_zerodha", name: "Zerodha", kind: "company", blueprint_id: "bp_platform", relationship: "Broker / Bank", note: "Broker (Kite, Coin) & CDSL DP", website: "https://zerodha.com", properties: { platform_kind: "Broker / Investing" } },
  { person_id: "ent_plat_stable", name: "Stable Money", kind: "company", blueprint_id: "bp_platform", relationship: "Broker / Bank", note: "FD, RD & Bond aggregator", website: "https://www.stablemoney.in", properties: { platform_kind: "Fixed Income / FD / Bonds" } },
  { person_id: "ent_plat_groww", name: "Groww", kind: "company", blueprint_id: "bp_platform", relationship: "Broker / Bank", note: "Stocks & Mutual Funds", website: "https://groww.in", properties: { platform_kind: "Broker / Investing" } },
  { person_id: "ent_plat_amazon", name: "Amazon Pay", kind: "company", blueprint_id: "bp_platform", relationship: "Vendor", note: "Shopping & Wallet", properties: { platform_kind: "Payments / Wallet" } },
  { person_id: "ent_plat_paytm", name: "Paytm", kind: "company", blueprint_id: "bp_platform", relationship: "Vendor", note: "UPI & Wallet", properties: { platform_kind: "Payments / Wallet" } },
  { person_id: "ent_plat_swiggy", name: "Swiggy", kind: "company", blueprint_id: "bp_platform", relationship: "Vendor", note: "Food & Quick Commerce", properties: { platform_kind: "Food & Grocery" } },
  { person_id: "ent_plat_zomato", name: "Zomato", kind: "company", blueprint_id: "bp_platform", relationship: "Vendor", note: "Food Delivery & Dining", properties: { platform_kind: "Food & Grocery" } },
  { person_id: "ent_plat_blinkit", name: "Blinkit", kind: "company", blueprint_id: "bp_platform", relationship: "Vendor", note: "Quick Commerce", properties: { platform_kind: "Food & Grocery" } },
  { person_id: "ent_plat_zepto", name: "Zepto", kind: "company", blueprint_id: "bp_platform", relationship: "Vendor", note: "Quick Commerce", properties: { platform_kind: "Food & Grocery" } },
];

export function accountBlueprintFromType(type) {
  const m = {
    bank: "bp_savings",
    current: "bp_current",
    credit_card: "bp_credit_card",
    loan: "bp_loan",
    demat: "bp_demat",
    platform: "bp_wallet",
    cash: "bp_cash",
    tax_asset: "bp_govt_tax",
    fd: "bp_savings",
    rd: "bp_savings",
    investment: "bp_demat",
  };
  return m[type] || "bp_savings";
}

export function accountTypeFromBlueprint(bpId) {
  const m = {
    bp_savings: "bank",
    bp_current: "current",
    bp_credit_card: "credit_card",
    bp_loan: "loan",
    bp_demat: "demat",
    bp_wallet: "platform",
    bp_cash: "cash",
    bp_govt_tax: "tax_asset",
  };
  return m[bpId] || "bank";
}

export function formatAccountDisplayName({ label = "", institutionName = "", blueprintName = "", accountRef = "", ownerPerson = "" } = {}) {
  const lbl = String(label || "").trim();
  const instRaw = String(institutionName || "").trim();
  const inst = instRaw.replace(/\s*\([^)]+\)\s*$/, "").trim();
  const svc = String(blueprintName || "Account").replace(/\s+Account$/i, "").replace(/\s*\([^)]+\)\s*$/, "").trim();
  const rawRef = String(accountRef || "").replace(/\s+/g, "").trim();
  const refTag = rawRef ? (rawRef.length >= 4 ? `••${rawRef.slice(-4)}` : rawRef) : "";
  if (lbl) {
    const instCore = inst.replace(/\s+bank$/i, "").trim().toLowerCase();
    const mentionsInst = inst && (lbl.toLowerCase().includes(inst.toLowerCase()) || (instCore.length >= 3 && lbl.toLowerCase().includes(instCore)));
    const hasRef = rawRef.length >= 4 && lbl.includes(rawRef.slice(-4));
    const suffix = refTag && !hasRef ? ` (${refTag})` : "";
    return mentionsInst ? `${lbl}${suffix}` : (inst ? `${inst} · ${lbl}${suffix}` : `${lbl}${suffix}`);
  }
  const base = inst ? `${inst} · ${svc}` : svc;
  if (refTag) return `${base} (${refTag})`;
  if (ownerPerson && ownerPerson !== "Self" && !inst) return `${base} (${ownerPerson})`;
  return base;
}
export const TXN_TYPES = ["expense", "income", "transfer", "investment_purchase", "cc_payment", "iou_paid_by_other", "settlement", "tds_credit"];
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

export function syncAccountFlatAndProps(acc = {}) {
  let props = {};
  if (typeof acc.properties === "object" && acc.properties !== null) {
    props = { ...acc.properties };
  } else if (acc.properties) {
    try {
      const parsed = JSON.parse(acc.properties);
      if (parsed && typeof parsed === "object") props = parsed;
    } catch {}
  }
  const creditLimit = acc.credit_limit !== undefined && acc.credit_limit !== "" ? Number(acc.credit_limit) : (props.credit_limit !== undefined && props.credit_limit !== "" ? Number(props.credit_limit) : 0);
  const billingDay = acc.billing_day !== undefined && acc.billing_day !== "" ? acc.billing_day : (props.billing_day ?? "");
  const dueDay = acc.due_day !== undefined && acc.due_day !== "" ? acc.due_day : (props.due_day ?? "");
  const accountRef = acc.account_ref !== undefined && acc.account_ref !== "" ? String(acc.account_ref) : String(props.last4 || props.account_no || props.loan_no || props.bo_id || props.scheme_id || props.wallet_id || "");
  if (creditLimit > 0) props.credit_limit = creditLimit;
  if (billingDay !== "") props.billing_day = billingDay;
  if (dueDay !== "") props.due_day = dueDay;
  return { creditLimit, billingDay, dueDay, accountRef, props };
}

export function normalizeAccountRecord(acc = {}, fallbackId = "") {
  const blueprint_id = acc.blueprint_id || accountBlueprintFromType(acc.type || "bank");
  const type = acc.type || accountTypeFromBlueprint(blueprint_id);
  const synced = syncAccountFlatAndProps(acc);
  const propsStr = Object.keys(synced.props).length ? JSON.stringify(synced.props) : "";
  return {
    account_id: acc.account_id || fallbackId || uid("acc"),
    name: String(acc.name || "").trim(),
    type,
    opening_balance: Number(acc.opening_balance || 0),
    currency: acc.currency || "INR",
    status: acc.status || "active",
    credit_limit: synced.creditLimit,
    billing_day: synced.billingDay,
    due_day: synced.dueDay,
    checkin_cadence: acc.checkin_cadence || "off",
    owner_person: acc.owner_person || "Self",
    exclude_net_worth: acc.exclude_net_worth ? "true" : "",
    platform: acc.platform || "",
    asset_class: acc.asset_class || "",
    purpose: acc.purpose || "",
    liquidity: acc.liquidity || "liquid",
    maturity_date: acc.maturity_date || "",
    interest_rate: acc.interest_rate ?? "",
    payout_freq: acc.payout_freq || "",
    payout_account_id: acc.payout_account_id || "",
    account_ref: synced.accountRef,
    details: acc.details || "",
    provider: acc.provider || "",
    interest_type: acc.interest_type || "",
    duration_months: acc.duration_months ?? "",
    blueprint_id,
    relationship_id: acc.relationship_id || "",
    institution_id: acc.institution_id || "",
    properties: propsStr,
  };
}

export function findDuplicateAccount(existing = [], candidate = {}) {
  const candName = String(candidate.name || "").trim().toLowerCase();
  const candRef = String(candidate.account_ref || "").replace(/[\s•\-]+/g, "").toLowerCase();
  const candBp = candidate.blueprint_id || accountBlueprintFromType(candidate.type || "bank");
  const candScope = candidate.relationship_id || candidate.institution_id || String(candidate.provider || "").trim().toLowerCase();
  return existing.find((a) => {
    if ((a.status || "active") === "closed") return false;
    if (candidate.account_id && a.account_id === candidate.account_id) return false;
    const curName = String(a.name || "").trim().toLowerCase();
    if (candName && curName === candName) return true;
    const curRef = String(a.account_ref || "").replace(/[\s•\-]+/g, "").toLowerCase();
    const curBp = a.blueprint_id || accountBlueprintFromType(a.type || "bank");
    const curScope = a.relationship_id || a.institution_id || String(a.provider || "").trim().toLowerCase();
    return Boolean(candRef && candRef.length >= 3 && curRef === candRef && curBp === candBp && curScope === candScope);
  }) || null;
}

export function applyAccountMerge(data, sourceId, targetId) {
  if (!sourceId || !targetId || sourceId === targetId) {
    throw new Error("Source and target accounts must be different.");
  }
  const hasSource = (data.accounts || []).some((a) => a.account_id === sourceId);
  const hasTarget = (data.accounts || []).some((a) => a.account_id === targetId);
  if (!hasSource || !hasTarget) throw new Error("Account not found for merge.");

  let txnsChanged = false;
  const txns = (data.txns || []).map((t) => {
    if (t.account_id !== sourceId) return t;
    txnsChanged = true;
    return { ...t, account_id: targetId };
  });

  let splitsChanged = false;
  const splits = (data.splits || []).map((s) => {
    if (s.target_account_id !== sourceId && s.tds_account_id !== sourceId) return s;
    splitsChanged = true;
    return {
      ...s,
      target_account_id: s.target_account_id === sourceId ? targetId : s.target_account_id,
      tds_account_id: s.tds_account_id === sourceId ? targetId : s.tds_account_id,
    };
  });

  let checkpointsChanged = false;
  const checkpoints = (data.checkpoints || []).map((c) => {
    if (c.account_id !== sourceId) return c;
    checkpointsChanged = true;
    return { ...c, account_id: targetId };
  });

  let goalsChanged = false;
  const goals = (data.goals || []).map((g) => {
    const parts = String(g.linked_account_ids || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (!parts.includes(sourceId)) return g;
    goalsChanged = true;
    const next = [...new Set(parts.map((id) => (id === sourceId ? targetId : id)))];
    return { ...g, linked_account_ids: next.join(",") };
  });

  let peopleChanged = false;
  const people = (data.people || []).map((p) => {
    if (!p.properties) return p;
    let obj;
    try { obj = typeof p.properties === "object" ? { ...p.properties } : JSON.parse(p.properties); } catch { return p; }
    if (!obj || (obj.linked_account_id !== sourceId && obj.payout_account_id !== sourceId)) return p;
    peopleChanged = true;
    if (obj.linked_account_id === sourceId) obj.linked_account_id = targetId;
    if (obj.payout_account_id === sourceId) obj.payout_account_id = targetId;
    return { ...p, properties: JSON.stringify(obj) };
  });

  let attachmentsChanged = false;
  const attachments = (data.attachments || []).map((att) => {
    if (att.parent_type === "account" && att.parent_id === sourceId) {
      attachmentsChanged = true;
      return { ...att, parent_id: targetId };
    }
    return att;
  });

  let accountsChanged = false;
  const accounts = (data.accounts || [])
    .filter((a) => a.account_id !== sourceId)
    .map((a) => {
      if (a.payout_account_id === sourceId) {
        accountsChanged = true;
        return { ...a, payout_account_id: targetId };
      }
      return a;
    });

  return {
    accounts, txns, splits, checkpoints, goals, people, attachments,
    accountsChanged, txnsChanged, splitsChanged, checkpointsChanged, goalsChanged, peopleChanged, attachmentsChanged,
  };
}

export function unlinkDeletedTxns(txns = [], deletedIdSet) {
  let changed = false;
  const stamp = nowISO();
  const next = txns
    .filter((t) => !deletedIdSet.has(t.txn_id))
    .map((t) => {
      if (t.transfer_ref && deletedIdSet.has(t.transfer_ref)) {
        changed = true;
        return { ...t, transfer_ref: "", updated_at: stamp };
      }
      return t;
    });
  return { txns: next, changed };
}

export function findAccountReferences(data = {}, accountId) {
  const refs = [];
  const txns = (data.txns || []).filter((t) => t.account_id === accountId).length;
  if (txns) refs.push(`${txns} transaction(s)`);
  const splits = (data.splits || []).filter((s) => s.target_account_id === accountId || s.tds_account_id === accountId).length;
  if (splits) refs.push(`${splits} split reference(s)`);
  const payouts = (data.accounts || []).filter((a) => a.account_id !== accountId && a.payout_account_id === accountId).length;
  if (payouts) refs.push(`${payouts} payout account link(s)`);
  const goals = (data.goals || []).filter((g) => String(g.linked_account_ids || "").split(",").map((x) => x.trim()).includes(accountId)).length;
  if (goals) refs.push(`${goals} goal(s)`);
  const entities = (data.people || []).filter((p) => {
    if (!p.properties) return false;
    try {
      const obj = typeof p.properties === "object" ? p.properties : JSON.parse(p.properties);
      return obj && (obj.linked_account_id === accountId || obj.payout_account_id === accountId);
    } catch { return false; }
  }).length;
  if (entities) refs.push(`${entities} entity link(s)`);
  const atts = (data.attachments || []).filter((a) => a.parent_type === "account" && a.parent_id === accountId).length;
  if (atts) refs.push(`${atts} attachment(s)`);
  return refs;
}

export function findPersonReferences(data = {}, personId) {
  const target = (data.people || []).find((p) => p.person_id === personId);
  const nameKey = String(target?.name || "").trim().toLowerCase();
  const refs = [];
  const accs = (data.accounts || []).filter((a) => a.institution_id === personId || a.relationship_id === personId).length;
  if (accs) refs.push(`${accs} account(s)`);
  const linkedPeople = (data.people || []).filter((p) => {
    if (p.person_id === personId || !p.links) return false;
    try {
      const parsed = typeof p.links === "string" ? (p.links.trim().startsWith("[") ? JSON.parse(p.links) : []) : p.links;
      if (Array.isArray(parsed) && parsed.some((l) => l && (l.targetId === personId || l.target_id === personId))) return true;
    } catch {}
    return String(p.links).includes(`:${personId}`);
  }).length;
  if (linkedPeople) refs.push(`${linkedPeople} linked entit(ies)`);
  const txns = (data.txns || []).filter((t) => t.holding_entity_id === personId).length;
  if (txns) refs.push(`${txns} transaction holding link(s)`);
  const splits = (data.splits || []).filter((s) =>
    s.holding_entity_id === personId || (nameKey && String(s.person || "").trim().toLowerCase() === nameKey)
  ).length;
  if (splits) refs.push(`${splits} split/IOU record(s)`);
  const goals = (data.goals || []).filter((g) => String(g.linked_entity_ids || "").split(",").map((x) => x.trim()).includes(personId)).length;
  if (goals) refs.push(`${goals} goal(s)`);
  const atts = (data.attachments || []).filter((a) => (a.parent_type === "person" || a.parent_type === "entity") && a.parent_id === personId).length;
  if (atts) refs.push(`${atts} attachment(s)`);
  return refs;
}

export function findBlueprintReferences(data = {}, blueprintId) {
  const refs = [];
  const accs = (data.accounts || []).filter((a) => a.blueprint_id === blueprintId).length;
  if (accs) refs.push(`${accs} account(s)`);
  const ppl = (data.people || []).filter((p) => p.blueprint_id === blueprintId).length;
  if (ppl) refs.push(`${ppl} entit(ies)`);
  const svcBps = (data.blueprints || []).filter((b) => {
    if (b.blueprint_id === blueprintId || !b.services) return false;
    try {
      const list = Array.isArray(b.services) ? b.services : JSON.parse(b.services);
      return Array.isArray(list) && list.includes(blueprintId);
    } catch { return false; }
  }).length;
  if (svcBps) refs.push(`${svcBps} parent blueprint service list(s)`);
  return refs;
}

export function propagatePersonRename(data = {}, oldName, newName) {
  const oldKey = String(oldName || "").trim().toLowerCase();
  const next = String(newName || "").trim();
  if (!oldKey || !next || oldKey === next.toLowerCase()) {
    return { splits: data.splits || [], accounts: data.accounts || [], splitsChanged: false, accountsChanged: false };
  }
  let splitsChanged = false;
  const splits = (data.splits || []).map((s) => {
    if (String(s.person || "").trim().toLowerCase() === oldKey) {
      splitsChanged = true;
      return { ...s, person: next };
    }
    return s;
  });
  let accountsChanged = false;
  const accounts = (data.accounts || []).map((a) => {
    if (String(a.owner_person || "").trim().toLowerCase() === oldKey) {
      accountsChanged = true;
      return { ...a, owner_person: next };
    }
    return a;
  });
  return { splits, accounts, splitsChanged, accountsChanged };
}

export function propagateCategoryRename(splits = [], { oldName, newName, isSubcategory = false, parentName = "" } = {}) {
  const oldKey = String(oldName || "").trim().toLowerCase();
  const next = String(newName || "").trim();
  const pKey = String(parentName || "").trim().toLowerCase();
  if (!oldKey || !next || oldKey === next.toLowerCase()) {
    return { splits, changed: false };
  }
  let changed = false;
  const updated = splits.map((s) => {
    if (isSubcategory) {
      if ((!pKey || String(s.category || "").trim().toLowerCase() === pKey) && String(s.subcategory || "").trim().toLowerCase() === oldKey) {
        changed = true;
        return { ...s, subcategory: next };
      }
    } else if (String(s.category || "").trim().toLowerCase() === oldKey) {
      changed = true;
      return { ...s, category: next };
    }
    return s;
  });
  return { splits: updated, changed };
}

export function getMissingBlueprints(existingRows = []) {
  const byId = new Set(existingRows.map((b) => String(b.blueprint_id || "").trim()));
  const byName = new Set(existingRows.map((b) => String(b.name || "").trim().toLowerCase()));
  return DEFAULT_BLUEPRINTS.filter((d) => !byId.has(d.blueprint_id) && !byName.has(d.name.trim().toLowerCase()));
}

export function getMissingInstitutions(existingPeople = []) {
  const byName = new Set(existingPeople.map((p) => String(p.name || "").trim().toLowerCase()));
  return DEFAULT_INSTITUTIONS
    .filter((inst) => !byName.has(inst.name.trim().toLowerCase()))
    .map((inst) => ({
      person_id: inst.person_id,
      name: inst.name,
      note: inst.note || "",
      status: "active",
      kind: inst.kind || "company",
      relationship: inst.relationship || "Broker / Bank",
      phone: "", email: "", upi_id: "", tax_id: "", important_date: "",
      address: "", website: inst.website || "", links: "",
      properties: typeof inst.properties === "object" ? JSON.stringify(inst.properties) : (inst.properties || ""),
      blueprint_id: inst.blueprint_id || "bp_bank",
    }));
}
