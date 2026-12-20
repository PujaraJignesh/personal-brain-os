# 02 — Domain Glossary (Ubiquitous Language)

Use these exact terms across code, Google Sheet schemas, UI labels, and discussions. Using one word for two concepts (e.g., calling both a *bank* and a *savings account* an "account") caused past redesign loops.

## Core Concepts

| Term | Canonical Meaning | Storage Home | Example |
|---|---|---|---|
| **Entity** | Any real-world thing tracked in the Life OS graph: a person, bank, depository, platform, customer relationship, investment holding, appliance, policy/notice, or place. | `People` tab *(legacy tab name)* | `ICICI Bank`, `Friend A`, `Home AC`, `2027 Bond XYZ`, `Kyoto` |
| **Entity Blueprint** | Data-driven template defining an Entity or Account type: `category`, `icon`, `services` it can offer, typed custom `fields` (with optional `remind_days` / `annual`), and `capabilities`. | `EntityBlueprints` tab | `bp_bank`, `bp_bank_rel`, `bp_savings`, `bp_inventory`, `bp_notice`, `bp_place` |
| **Capability** | Comma-separated role flags on a Blueprint controlling where records appear in the UI (e.g., `person`, `institution,bank`, `relationship_parent,bank_rel`, `ledger,credit_card`, `holding`, `inventory`, `notice`, `place`). | `EntityBlueprints.capabilities` | `ledger,bank_service,credit_card` |
| **Institution** | An external organization that provides services or holds custody. Pre-seeded catalog for India. | `People` tab (`bp_bank`, `bp_depository`, `bp_platform`, `bp_company`) | `SBI`, `HDFC Bank`, `CDSL`, `NSDL`, `Zerodha`, `Stable Money` |
| **Relationship** *(Customer ID / CIF / Client ID)* | A person's login/customer agreement with an Institution under which multiple product accounts sit. | `People` tab (`bp_bank_rel`, `bp_broker_rel`) | `ICICI Bank — CIF 12345 (Self)` |
| **Account** *(Ledger Container)* | A financial container that holds a running cash/liability/unit balance and can receive `BankTransactions` or `BalanceCheckpoints`. | `Accounts` tab | `Savings (••1234)`, `Credit Card (••4321)`, `Demat`, `Cash` |
| **Holding** *(Asset / Instrument)* | A specific financial instrument bought/held inside a custody account or via a platform (tracks units, average cost, fees, realized income, maturity). | `People` tab (`is_holding` / `bp_holding`) | `9.5% Corp Bond 2028`, `NIFTY 50 Index Fund`, `Bank FD #101` |
| **Bank Transaction** | A single raw line item on an Account's ledger (usually from a bank PDF/CSV or manual entry). Immutable source record. | `BankTransactions` tab | `2026-11-30 | debit | 5000 | UPI/...` |
| **Split / Entry** | One interpreted line derived from a Bank Transaction (a transaction can split into 1 or many entries whose amounts sum to the parent transaction). | `ExpenseSplits` tab | `₹1,000 Groceries (self)` + `₹450 Snacks (self)` |
| **Owner Role** (`SPLIT_OWNERS`) | Accounting role of an `ExpenseSplits` row: `self`, `xfer`, `holding_fee`, `receivable`, `payable`, `reimbursement`, `iou_repayment`, `iou_received`. | `ExpenseSplits.owner` | `holding_fee` attaches brokerage/stamp duty to a Holding |
| **Transfer** | Movement of funds between two owned Accounts (not income or expense). Represented as two reciprocal `BankTransactions` (`transfer_ref` pointing to each other, `reconcile_status = ignored`). | `BankTransactions` tab | `Savings debit ₹10,000` ↔ `Demat credit ₹10,000` |
| **Transfer Type** | Sub-classification of a transfer: `transfer` (self), `investment_purchase`, `cc_payment`. | `BankTransactions.type` / `ExpenseSplits.transfer_type` | `cc_payment` |
| **IOU** | Money owed to/by another person or company. Open roles: `receivable` (+), `payable` (−), `reimbursement` (−), offset by `iou_repayment` (+) and `iou_received` (−). | `ExpenseSplits` tab | Work expense paid personally → `reimbursement` |
| **Balance Checkpoint** | Statement-verified balance of an Account on a specific `as_of_date`. Used to anchor Net Worth and detect missing transactions. | `BalanceCheckpoints` tab | `2026-11-30: ₹1,00,000.00` |
| **Notice / Reminder** | Any upcoming time-bound event computed dynamically across Blueprint date/day fields (next 45 days on Focus): birthdays, warranties, next service, policy renewals, card/EMI due days, maturity dates. | Computed from `People` + `Accounts` | `Warranty expires in 18 days` |
| **Group** | Cross-cutting event/project bucket aggregating transactions, splits, or tasks across accounts/categories. | `Groups` tab | `Household`, `Annual Trip`, `Side Project` |
| **Category / Subcategory** | 2-level classification tree (`parent_id` links child to root) split by `kind` (`expense` vs `income`). | `Categories` tab | `Food & Groceries` → `Groceries & Staples` |
| **Tag Group** | Controlled facet of `Key:value` tags attached to splits (suggested automatically by category). | `TagGroups` tab | `Channel:quick-commerce`, `Platform:Swiggy` |
| **Goal** | Savings target, `% of monthly income` rule, or entity-linked milestone. | `Goals` tab | `Emergency Fund Buffer` |
| **Attachment** | Uploaded document/receipt/warranty/policy stored in Google Drive (or truncated data URL in Demo Mode) linked via `(parent_type, parent_id)`. | `Attachments` tab | Warranty PDF attached to an Inventory item |
| **System Task** | Virtual task computed at runtime (not persisted in `Tasks`): check-ins due, checkpoint drift, backup reminders. Snooze state stored in `Meta`. | Computed + `Meta` tab | `Backup reminder (>7 days)` |

## Known Naming & Boundary Overlaps (To Resolve Later)
1. **`People` tab name vs Reality:** The tab is still named `People` (and route is `#people`), even though it now stores **People, Banks, Depositories, Platforms, Companies, Bank Relationships, Holdings, Inventory, Notices, and Places**.
2. **`Accounts` legacy columns vs `properties` JSON:** Old flat columns (`platform`, `provider`, `asset_class`, `purpose`, `liquidity`, `maturity_date`, `interest_rate`, `payout_freq`, `credit_limit`, `billing_day`, `due_day`) coexist alongside `blueprint_id` + `properties` JSON without a single authoritative read source.
3. **`owner_person` vs `owner`:** On `Accounts`, `owner_person` means the household member who owns the bank account (e.g., `Self`). On `ExpenseSplits`, `owner` means accounting role (`self`, `xfer`, `receivable`, ...). Easy to confuse when reading code or exports.
4. **`tds_credit` missing from `TXN_TYPES`:** `saveTxnSplitsAndCounterparts` creates `BankTransactions.type = "tds_credit"`, which is not enumerated in `TXN_TYPES` (`storage.js`).
5. **`Holding` identity:** Holdings live in `People` with `is_holding` detected heuristically from `properties` (`is_holding`, `purchase_value`, `maturity_date`, or `asset_class`) rather than strictly via `bp_holding` capability.
