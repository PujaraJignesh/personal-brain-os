# Personal Brain OS

A **zero-hosting-cost, local-first / BYO-storage Personal Life & Cognitive OS** (Web + Mobile PWA), deployed on GitHub Pages and backed by your own private Google Sheet & Google Drive (`drive.file` scope).

- **Data ≠ Processing:** Raw captures (`Inbox`, `BankTransactions`) stay immutable; processing (`Tasks`, `ExpenseSplits`) links back to raw records.
- **Custody ≠ Platform ≠ Asset:** Separates **Institutions** (`ICICI`, `SBI`, `CDSL`, `NSDL`, Indian Banks catalog), **Relationships** (`Customer ID / CIF`, `Client ID`), **Platforms** (`Stable Money`, `Zerodha Coin`, `Kite`, `Swiggy`, `Blinkit`), **Ledger Accounts**, and **Entities** (Bonds, FDs, Mutual Funds, Inventory/Warranties, Policies, People, Places).
- **Entity Blueprints & Configurable Properties:** Every Entity & Account type is driven by customizable templates (`EntityBlueprints`), not hardcoded rigid forms.
- **Zero Cloud Cost:** 100% static HTML/CSS/ES-modules (`index.html`, `styles.css`, `app.js`, `adapters/`).

---

## Documentation
Full SDLC documentation, architecture decisions, QA test matrix, migration runbook, security assessment, and prioritized gap analysis live in **[docs/README.md](docs/README.md)** and **[CHANGELOG.md](CHANGELOG.md)**.

---

## Core Modules

### 1. Focus & Today / Inbox / Tasks OS
- **Focus & Today:** Daily command center surfacing **Upcoming Notices, Warranties, Service Due, Birthdays, Card/EMI Due & Renewal Alerts** (next 45 days, with 1-click **Google Calendar** add + **`.ics`** download), urgent/high tasks, unprocessed Inbox count, pending bank transactions, and system reminders.
- **Inbox:** Quick raw capture (`+ Task`, `+ Txn`, or convert later).
- **Tasks OS:** Table (paginated `25/50/100/All`), Kanban, and Domain views, plus computed **System Tasks** (weekly/monthly account check-ins, checkpoint drift alerts, 7-day backup reminder) with snooze/acknowledge support.

### 2. Finance & Wealth OS
- **Dashboard:** `Lifetime` / period views with **Household / Account Owner** filter, **Net Worth Trend** (`Checkpoint-Anchored` vs `Ledger-Calculated`), **Expense Pie** (Category / Need Tier), and **Income vs. Expense** (Saving Rate). Accounts marked `Exclude from Net Worth` are excluded automatically.
- **Bank Ledger (`BankTransactions`):**
  - Paginated (`25/50/100/All`) with **Filtered Running Balance** anchored to each account's earliest checkpoint.
  - Parent/child expand-collapse showing itemized `ExpenseSplits` and exact status badges (`Pending`, `Partial`, `Categorized`, `Transfer`, `Investment`, `CC Payment`, `Settlement`, `Ignored`).
  - Filters, **Sort** (Latest/Oldest, signed Largest/Smallest Amount), and **Group By** (`Description`, `Desc + Amount`, `Date`, `Month`, `Account`, `Status`, `Debit/Credit`) with group-level `Select` and `Categorize (N)`.
  - **Bulk Actions:** `Categorize Selected` (also supports bulk **Convert to Transfer**), `Mark Ignored / Transfer`, `Assign Group`, `Delete Selected`.
  - **Smart Transfer Suggestions:** Detects cross-account matching pairs with full **Review** modal, fingerprint-based **Reject**, **Not Transfer** exclusion, and Sheet `Meta` sync.
  - **Categorize & Itemize:** Unified categorization roles for any debit or credit: `Expense / Income (Self)`, **`Transfer / Investment Purchase`** (1-to-1 or multi-holding splits across SIPs/bonds + custody account + units), **`Transfer / Sale Return`** (auto-derives Cost Basis & Realized Gain/Loss from linked Holding units), **`Investment Fee / Charge`** (tied to a Holding Entity for net return calculation), **TDS Deducted** (logs Gross Interest + credits `TDS / Tax Asset`), `IOU` roles (`Receivable`, `Payable`, `Reimbursement`, `IOU Repayment`, `IOU Received`), inline `+ Add subcategory...` & inline Name+Kind person/entity creation, Need Tiers, Tag Groups (`Platform`, `Channel`, `Meal`, `Asset`, `Context`, `Billing`), Groups, and **"Also apply to similar/selected pending transactions"** batch save.
  - **IOUs:** Supports `Receivable (Paid for Other)`, `Payable (Owed)`, `Reimbursement`, `IOU Repayment (Paying Back)`, and `IOU Received (Paid Back)`.
- **Entries (`ExpenseSplits` + Linked Transfers):** Paginated unified ledger across expenses, income, IOUs, and single-row paired transfers.
- **Reports:** Multi-axis breakdown with **Category**, **Subcategory**, **Tag** (`Channel`, `Platform`, etc.), **Need Tier**, **Account**, **Owner**, and **Group** filters, **Sort by Total ₹ or Order/Visit Count** (with `Nx · avg`), paginated drill-down, and CSV export.
- **Accounts & Check-ins (`By Bank / Relationship | All Cards | Multi-D Matrix`):**
  - **Real-Life Bank Relationship Hierarchy:** Create a **Bank Relationship (Customer ID / CIF)** under an Indian Bank once (or inline while adding a Savings/Current/Credit Card/Loan account) and group all accounts/cards under their shared Customer ID.
  - **Blueprint-Driven Setup & Optional Label:** Fields adapt dynamically per Account Type (Credit Cards ask Limit/Billing/Due Day; Demat asks Depository CDSL/NSDL + DP/BO ID; Savings asks A/C No/IFSC/UPI); Account Label is optional and auto-titles cleanly (`ICICI Bank · Savings (••7487)`).
  - **Duplicate Guard & Safe Merge:** Locks Save during async writes, blocks accidental duplicate account creation, and lets you **Merge Duplicate Accounts** (moving all transactions, splits, checkpoints, goals & holdings safely before deleting the duplicate).
  - **Custody Container & Multi-D Horizon:** Separates ledger containers (`Savings`, `Current`, `Demat`, `Credit Card`, `Loan`, `Platform Wallet`, `Govt/Tax`, `Cash`) from instrument holdings; computes dynamic Short-Term vs. Long-Term horizon and pivots across `Platform`, `Provider`, `Asset Class`, `Purpose`, `Liquidity`, `Horizon`, and `Owner`.
- **Cash-Flow Forecast:** Projects 6 / 12 / 24-month or all-future **Interest / Coupon** payouts and **Maturing Principals** (supporting both Compound and Simple interest) across Accounts and Holding Entities.
- **Goals & Allocation Rules (`Goals`):** Supports **Target Balance / Buffer** goals, **% of Monthly Income** rules, and **Entity-linked Milestone** goals.
- **IOUs & Groups:** Bidirectional IOU balances (`Settle Up`), Companies/Entities summary, and Group/Event totals.

### 3. Entities & Relationships OS (`#people`)
- **Unified Life OS Registry:** Filter across `People`, `Institutions` (pre-seeded Banks Operating in India, Depositories `CDSL`/`NSDL`, Platforms), `Relationships` (`Customer IDs`, `Client IDs`), `Assets & Holdings`, `Inventory` (Appliances/Vehicles with **Warranty Expiry & Service intervals**), `Notices` (Insurance, Subscriptions, Licenses), and `Places` (Visited/Wishlist).
- **Configurable Entity Blueprints (`⚙ Blueprints`):** Create new Entity Types, customize institution services, add typed fields (`text`, `number`, `date`, `select`, `entity_ref`), and configure advance reminder days / annual recurrence without touching code.
- **Entity Properties & Attachments:** Financial holdings (`Purchase`, `NAV`, `Maturity`, `Yield`), Inventory (`Brand`, `Serial No`, `Warranty Expiry`, `Next Service Due`), Warranty/Policy document uploads, and Custom Key → Value properties.
- **Unit & Lot Tracking & Unified Timeline:** Automatically computes **Total Units Held**, **Average Purchase Price**, **Net Return**, relationships, linked accounts, matching open tasks, goals, and recent transactions in one drawer.
- **5-Generation Relationship Tree & Network:** Supports multi-hop links across family, banks, relationships, brokers, vendors, places, and meetings (`spouse_of`, `child_of`, `parent_of`, `sibling_of`, `customer_of`, `belongs_to_rel`, `broker_dp`, `custodian_at`, `facilitated_by`, `issued_by`, `purchased_from`, `located_at`, `owned_by`, `met_through`, `works_at`, `related_to`).

### 4. Multi-File PDF & CSV Statement Importer
- **Client-Side PDF Parser (`pdf.js`):** Multi-file import, password reuse, horizontal border detection (`getOperatorList`), Y-gap fallback, `B/F` / account-summary filtering, sequential timestamps, duplicate detection, and editable review table.
- **CSV / Cashew Importer:** Multi-file CSV import with column mapping and duplicate skipping.

---

## Google Sheet Schema (14 Tabs)
1. `Inbox` (`id`, `created_at`, `raw_text`, `source`, `status`, `converted_ref`)
2. `Tasks` (`id`, `title`, `next_action`, `priority`, `domain`, `project`, `status`, `due_date`, `created_at`, `updated_at`)
3. `Accounts` (`account_id`, `name`, `type`, `opening_balance`, `currency`, `status`, `credit_limit`, `billing_day`, `due_day`, `checkin_cadence`, `owner_person`, `exclude_net_worth`, `platform`, `asset_class`, `purpose`, `liquidity`, `maturity_date`, `interest_rate`, `payout_freq`, `payout_account_id`, `account_ref`, `details`, `provider`, `interest_type`, `duration_months`, `blueprint_id`, `relationship_id`, `institution_id`, `properties`)
4. `BankTransactions` (`txn_id`, `date`, `account_id`, `amount`, `direction`, `raw_description`, `source`, `reconcile_status`, `type`, `merchant`, `group_id`, `updated_at`, `time`, `transfer_ref`, `holding_entity_id`, `units`)
5. `ExpenseSplits` (`split_id`, `txn_id`, `date`, `category`, `subcategory`, `title`, `amount`, `owner`, `person`, `note`, `need_tier`, `tags`, `group_id`, `settled_status`, `holding_entity_id`, `units`, `target_account_id`, `tds_amount`, `tds_account_id`, `transfer_type`)
6. `People` (`person_id`, `name`, `note`, `status`, `kind`, `relationship`, `phone`, `email`, `upi_id`, `tax_id`, `important_date`, `address`, `website`, `links`, `properties`, `blueprint_id`)
7. `Groups` (`group_id`, `name`, `type`, `status`)
8. `Categories` (`category_id`, `name`, `parent_id`, `kind`, `status`)
9. `TagGroups` (`tag_group_id`, `name`, `values`, `suggested_categories`, `status`)
10. `BalanceCheckpoints` (`checkpoint_id`, `account_id`, `as_of_date`, `recorded_balance`, `note`, `created_at`)
11. `Attachments` (`attachment_id`, `parent_type`, `parent_id`, `file_name`, `mime_type`, `drive_file_id`, `drive_url`, `uploaded_at`)
12. `Meta` (`key`, `value`, `updated_at`)
13. `Goals` (`goal_id`, `name`, `goal_type`, `target_amount`, `target_pct`, `horizon_filter`, `purpose_filter`, `liquidity_filter`, `linked_account_ids`, `linked_entity_ids`, `target_date`, `status`, `note`)
14. `EntityBlueprints` (`blueprint_id`, `name`, `category`, `icon`, `services`, `fields`, `capabilities`, `status`)

---

## Security & Backups
- **Sign Out & Clear Cache:** Revokes the browser OAuth token and clears cached local IDs.
- **Full 14-Tab JSON Backup & Restore:** **Sheet Settings → Download Full JSON / Import Backup File** exports and restores all 14 tabs (`Inbox`, `Tasks`, `Accounts`, `BankTransactions`, `ExpenseSplits`, `People`, `Groups`, `Categories`, `TagGroups`, `BalanceCheckpoints`, `Attachments`, `Meta`, `Goals`, `EntityBlueprints`) preserving original IDs, statuses, timestamps, occurrence-aware transactions, attachment metadata, and batched split writes. *(Drive binary files stay in Drive.)*
- **1-Click Drive Backup:** Saves a dated JSON snapshot into `PersonalBrainOS_Backups` in Google Drive (with a 7-day System Task reminder).
- **Nightly Cloud Auto-Backup:** **Sheet Settings → Copy Nightly Backup Script** provides a Google Apps Script for `Extensions → Apps Script` with a 2 AM daily trigger (retains last 30 spreadsheet copies in `PersonalBrainOS_Backups`).

---

## Local Preview & Deployment

```powershell
cd C:\JData\Personal\personal_brain_os
python -m http.server 8765
```

Open `http://127.0.0.1:8765` (boots in **Local Demo Mode**). To deploy, push to `PujaraJignesh/personal-brain-os` (`main`) for GitHub Pages HTTPS hosting, and bump `?v=N` in `index.html` and `app.js` imports on every release.
