# Personal Brain OS

A **zero-hosting-cost, local-first / BYO-storage Personal Cognitive OS** (Web + Mobile PWA), deployed on GitHub Pages and backed by your own private Google Sheet & Google Drive (`drive.file` scope).

- **Data ≠ Processing:** Raw captures (`Inbox`, `BankTransactions`) stay immutable; processing (`Tasks`, `ExpenseSplits`) links back to raw records.
- **Zero Cloud Cost:** 100% static HTML/CSS/ES-modules (`index.html`, `styles.css`, `app.js`, `adapters/`).

---

## Core Modules

### 1. Focus & Today / Inbox / Tasks OS
- **Focus & Today:** Daily command center surfacing urgent/high tasks, unprocessed Inbox count, pending bank transactions, and system reminders.
- **Inbox:** Quick raw capture (`+ Task`, `+ Txn`, or convert later).
- **Tasks OS:** Table, Kanban, and Domain views, plus computed **System Tasks** (weekly/monthly account check-ins, checkpoint drift alerts, 7-day backup reminder) with snooze/acknowledge support.

### 2. Finance OS
- **Dashboard:** Default `Lifetime` view (plus `This/Last Month`, `Quarter`, `Year`) with **Household / Account Owner** filter, **Net Worth Trend** (`Checkpoint-Anchored` vs `Ledger-Calculated`), **Expense Pie** (Category / Need Tier), and **Income vs. Expense** (Saving Rate). Accounts marked `Exclude from Net Worth` are excluded automatically.
- **Bank Ledger (`BankTransactions`):**
  - Parent/child expand-collapse showing itemized `ExpenseSplits` under each bank transaction.
  - **Filtered Running Balance** anchored to each account's earliest checkpoint.
  - Filters (**Pending / Partial / Categorized / Transfers** + **Account**, **Debit/Credit**, **Date Range**, **Search**), **Sort** (Latest/Oldest, signed Largest/Smallest Amount), and **Group By** (Date, Month, Account, Status, Debit/Credit).
  - **Bulk Actions:** Select/Deselect All, Bulk Delete, Mark Ignored/Transfer, Assign Group.
  - **Categorize & Itemize:** Split any debit or credit across multiple categories, subcategories (with inline `+ Add subcategory...`), Need Tiers, Tag Groups, People/Entities, and Groups — including mixed credit splits (`Salary` + `Arrears` + `Reimbursement`).
  - **Edit / Delete Transaction** & **Convert to Transfer / Investment** (links an imported debit to an Investment or Credit Card account without duplicating the bank entry).
- **Entries (`ExpenseSplits`):** Flat searchable/filterable view across all categorized expenses, income, and IOUs.
- **Reports:** Multi-axis breakdown (Category, Subcategory, Need Tier, Merchant, Person/Entity, Account, Account Owner, Group, Tag Group) with drill-down and CSV export.
- **Accounts & Check-ins:** Account ownership (`owner_person`), `Exclude from Net Worth`, configurable check-in cadence, and interval-based **Balance Checkpoints** (with Edit/Move/Delete).
- **IOUs & Groups:** Bidirectional receivables/payables (`Settle Up`), automatic offset for `Reimbursement` splits, and Group/Event totals.

### 3. People & Entities OS (`#people`)
- OS-wide directory of **People**, **Companies**, and **Entities** with rich profiles (`relationship`, `phone`, `email`, `upi_id`, `tax_id`, `important_date`, `address`, `website`, `note`).
- **5-Generation Relationship Tree & Network:** Supports multi-hop links (`spouse_of`, `child_of`, `parent_of`, `sibling_of`, `works_at`, `related_to`) with relationship-specific metadata (Marriage Date, Role/Designation, Joining Date, Current/Separation Date) and automatic inference from `Self`-relative relationships.

### 4. Multi-File PDF & CSV Statement Importer
- **Client-Side PDF Parser (`pdf.js`):** Supports multiple PDFs at once, password-protected statements (with password reuse across files), horizontal table border detection (`getOperatorList`), Y-gap fallback, `B/F` / account-summary filtering, sequential statement timestamps, duplicate detection, and a wide editable review table.
- **CSV / Cashew Importer:** Multi-file CSV import with column mapping and duplicate skipping.

---

## Google Sheet Schema (12 Tabs)
1. `Inbox` (`id`, `created_at`, `raw_text`, `source`, `status`, `converted_ref`)
2. `Tasks` (`id`, `title`, `next_action`, `priority`, `domain`, `project`, `status`, `due_date`, `created_at`, `updated_at`)
3. `Accounts` (`account_id`, `name`, `type`, `opening_balance`, `currency`, `status`, `credit_limit`, `billing_day`, `due_day`, `checkin_cadence`, `owner_person`, `exclude_net_worth`)
4. `BankTransactions` (`txn_id`, `date`, `account_id`, `amount`, `direction`, `raw_description`, `source`, `reconcile_status`, `type`, `merchant`, `group_id`, `updated_at`, `time`)
5. `ExpenseSplits` (`split_id`, `txn_id`, `date`, `category`, `subcategory`, `title`, `amount`, `owner`, `person`, `note`, `need_tier`, `tags`, `group_id`, `settled_status`)
6. `People` (`person_id`, `name`, `note`, `status`, `kind`, `relationship`, `phone`, `email`, `upi_id`, `tax_id`, `important_date`, `address`, `website`, `links`)
7. `Groups` (`group_id`, `name`, `type`, `status`)
8. `Categories` (`category_id`, `name`, `parent_id`, `kind`, `status`)
9. `TagGroups` (`tag_group_id`, `name`, `values`, `suggested_categories`, `status`)
10. `BalanceCheckpoints` (`checkpoint_id`, `account_id`, `as_of_date`, `recorded_balance`, `note`, `created_at`)
11. `Attachments` (`attachment_id`, `parent_type`, `parent_id`, `file_name`, `mime_type`, `drive_file_id`, `drive_url`, `uploaded_at`)
12. `Meta` (`key`, `value`, `updated_at`)

---

## Security & Backups
- **Sign Out & Clear Cache:** Revokes the browser OAuth token and clears cached local IDs.
- **Full 12-Tab JSON Backup & Restore:** **Sheet Settings → Download Full JSON / Import Backup File** exports and restores all 12 tabs without duplicates.
- **1-Click Drive Backup:** Saves a dated JSON snapshot into `PersonalBrainOS_Backups` in Google Drive (with a 7-day System Task reminder).
- **Nightly Cloud Auto-Backup:** **Sheet Settings → Copy Nightly Backup Script** provides a Google Apps Script for `Extensions → Apps Script` with a 2 AM daily trigger (retains last 30 spreadsheet copies in `PersonalBrainOS_Backups`).

---

## Local Preview & Deployment

```powershell
cd C:\JData\Personal\personal_brain_os
python -m http.server 8765
```

Open `http://127.0.0.1:8765` (boots in **Local Demo Mode**). To deploy, push to `PujaraJignesh/personal-brain-os` (`main`) for GitHub Pages HTTPS hosting, and bump `?v=N` in `index.html` and `app.js` imports on every release.
