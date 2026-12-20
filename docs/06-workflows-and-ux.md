# 06 — Workflows & UX Flows

## 1. Navigation & Routes
Desktop sidebar and mobile bottom bar expose 5 top-level routes plus Settings & Command Palette (`Ctrl+K`):
- **Focus** (`focus`): Upcoming 45-day notices, urgent tasks, pending counts, system tasks.
- **Inbox** (`inbox`): Unprocessed quick captures → convert to Task or Transaction.
- **Tasks** (`tasks`): `Table` (paginated) · `Kanban` · `Domain` · snoozed system tasks.
- **Finance** (`finance`): `Dashboard` · `Bank Ledger` · `Entries` · `Reports` · `Accounts` (`By Bank / Relationship` | `All Cards` | `Multi-D Matrix`) · `IOUs & Groups` · `Forecast` · `Goals`.
- **Entities** (`people` route kept compatible): Cards filtered by Blueprint category · 5-generation Relationship Tree · `⚙ Blueprints` editor.

## 2. First-Run & Existing Sheet Connect Flow

```mermaid
flowchart TD
    A["App Open (index.html?v=N)"] --> B{"pbos_mode"}
    B -->|"demo"| C["LocalDemoAdapter\nseedIfEmpty()"]
    B -->|"google"| D["GoogleSheetsAdapter\nOAuth2 drive.file"]
    D --> E{"pbos_sheet_id cached?"}
    E -->|"Yes"| F["Read sheet meta\n(title, sheetId, gridProperties)"]
    E -->|"No"| G["Drive search 'PersonalBrainOS'"]
    G -->|"Found"| F
    G -->|"Not found"| H["Create 14-tab sheet\nWARNING: Accounts 26-col bug (Gap P0-1)"]
    F --> I["_ensureMissingTabs()\n_syncHeaders() (expands cols if < needed)"]
    I --> J["loadAll() -> 14 tabs into state"]
    C --> J
```

## 3. Bank Relationship & Account Onboarding Flow
1. User opens **Finance → Accounts → + Add Account** (or opens a Bank Relationship entity and clicks **+ Add Account Under This Relationship**).
2. Selects **Account Type / Blueprint** (`Savings`, `Current`, `Credit Card`, `Loan`, `Demat`, `Platform Wallet`, `Govt / Tax`, `Cash`).
3. Selects **Bank / Institution** (from India catalog) and optionally picks an existing **Customer ID / Relationship** or clicks **`+ New Bank / Customer ID Relationship`** inline.
4. Form renders **only** fields defined on that Blueprint (`Credit Limit / Billing / Due Day` for cards; `Depository / DP ID / BO ID` for Demat; `A/C No / IFSC / UPI` for Savings).
5. **Account Label** is optional — live preview shows auto-generated title (e.g., `ICICI Bank · Savings (••1234)`).
6. Save button locks during async write; `findDuplicateAccount()` rejects matching names or matching account refs within the same relationship/institution.

> **UX gap:** If a user wants to record a *custom* account number format or rename an existing legacy account without keeping its old label, the duplicate check runs against `name` and `account_ref` — no inline "Did you mean existing account?" merge shortcut during Add.

## 4. Statement Import → Categorize → Reconcile Flow

```mermaid
sequenceDiagram
    participant U as User
    participant I as PDF/CSV Importer
    participant A as StorageAdapter
    participant C as BalanceCheckpoints

    U->>I: Upload 1..N bank PDFs/CSVs (+ optional password)
    I->>I: Parse boxes (border lines -> Y-gap fallback), skip B/F rows
    I->>I: Assign synthetic sequential times + flag dupes vs existing ledger
    U->>I: Review, toggle rows, confirm Account
    I->>A: addBankTransactionsBatch()
    U->>A: Enter month-end statement balance checkpoint
    A-->>U: Shows Checkpoint-Anchored vs Ledger gap (highlights missing rows)
    U->>A: Categorize / Split / Convert to Transfer / Reject Match
```

## 5. Bond / Mutual Fund / FD Lifecycle Flow
1. Create or choose **Custody Account** (`Demat` or `Platform` / `FD` container) and **Holding Entity** (`bp_holding` with `asset_class`, `interest_rate`, `maturity_date`, `payout_freq`, `current_nav`).
2. On the bank debit transaction → **Categorize** → role `Transfer / Investment Purchase` → select Custody Account + Holding Entity + Units (+ split out Brokerage/Stamp Duty as `holding_fee` row).
3. On coupon/interest credit → role `Expense / Income (Self)` + optional `TDS Deducted` (`tds_amount` + `tds_account_id` to credit tax asset).
4. On sale/maturity credit → role `Transfer / Sale Return` → links back to Holding Entity & units leaving custody.

> **UX gaps:**
> - Average-cost calculation only; no explicit UI to select *which* purchase lot was sold (FIFO / Specific ID).
> - Fast-path 1-to-1 transfer in `saveTxnSplitsAndCounterparts` inherits `targetTxn.source` instead of `"split_xfer"`, so re-editing a PDF-imported transfer leg cannot auto-clean the old synthetic peer (Gap P1-1).
> - Four sequential non-atomic writes during counterpart save (Gap P1-3).

## 6. Inventory, Warranties, Policies & Birthdays → Calendar Flow
1. Create an Entity under `Inventory & Warranty Item` (`bp_inventory`), `Policy / Subscription / Notice` (`bp_notice`), or `Person / Contact` (`bp_person` with Birthday).
2. `computeUpcomingNotices(45)` scans Blueprint date/day fields marked with `remind_days` / `annual` plus Credit Card `due_day` and Loan `emi_day`.
3. **Focus** renders **Upcoming Notices (Next 45 Days)** with:
   - **📅 Google Cal** → opens pre-filled Google Calendar event tab (no API permission required).
   - **⬇ `.ics`** → downloads RFC-5545 event with `VALARM` and annual `RRULE` where applicable.

> **UX gap:** Notices are read-only reminders on Focus — no "Mark Renewed / Advance Due Date by 1 Year" or "Log Service Done & Create Expense" quick action yet.

## 7. Duplicate Account Merge Flow
1. **Finance → Accounts → Edit / Merge** on the duplicate account.
2. Pick target account to keep → click **Merge & Remove This** (calls `applyAccountMerge()`).
3. Moves `BankTransactions`, `ExpenseSplits` (`target_account_id`, `tds_account_id`), `BalanceCheckpoints`, `Goals`, and `People.properties` references, then removes source row.
4. *(Gap P0-5)* Currently misses `Accounts.payout_account_id` and `Attachments.parent_id`.
