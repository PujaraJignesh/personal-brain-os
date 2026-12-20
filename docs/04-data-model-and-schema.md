# 04 — Data Model & Schema (14-Tab Google Sheet)

Source of truth in code: `HEADERS` in [adapters/storage.js](../adapters/storage.js).

## 1. Entity-Relationship Diagram (Logical)

```mermaid
erDiagram
    ENTITY_BLUEPRINTS ||--o{ PEOPLE : "blueprint_id"
    ENTITY_BLUEPRINTS ||--o{ ACCOUNTS : "blueprint_id"
    PEOPLE ||--o{ ACCOUNTS : "institution_id / relationship_id"
    PEOPLE ||--o{ PEOPLE : "links (JSON graph)"
    ACCOUNTS ||--o{ BANK_TRANSACTIONS : "account_id"
    ACCOUNTS ||--o{ BALANCE_CHECKPOINTS : "account_id"
    ACCOUNTS ||--o{ ACCOUNTS : "payout_account_id"
    BANK_TRANSACTIONS ||--o| BANK_TRANSACTIONS : "transfer_ref"
    BANK_TRANSACTIONS ||--o{ EXPENSE_SPLITS : "txn_id"
    PEOPLE ||--o{ BANK_TRANSACTIONS : "holding_entity_id"
    PEOPLE ||--o{ EXPENSE_SPLITS : "holding_entity_id / person(name)"
    ACCOUNTS ||--o{ EXPENSE_SPLITS : "target_account_id / tds_account_id"
    GROUPS ||--o{ BANK_TRANSACTIONS : "group_id"
    GROUPS ||--o{ EXPENSE_SPLITS : "group_id"
    CATEGORIES ||--o{ CATEGORIES : "parent_id"
    GOALS }o--o{ ACCOUNTS : "linked_account_ids (CSV)"
    GOALS }o--o{ PEOPLE : "linked_entity_ids (CSV)"
    ATTACHMENTS }o--|| PEOPLE : "parent_type/parent_id"
    ATTACHMENTS }o--|| ACCOUNTS : "parent_type/parent_id"
```

## 2. Tab-by-Tab Schema

> Note: Google Sheets stores all cells as strings when written with `valueInputOption=RAW`. `NUM_COLS` in `google_sheets.js` currently coerces only `amount`, `opening_balance`, `credit_limit`, and `recorded_balance` back to JS numbers.

### 1. `Inbox` (6 cols)
| Col | Field | Notes / Allowed Values |
|---|---|---|
| A | `id` (PK) | `inb_*` |
| B | `created_at` | ISO-8601 UTC |
| C | `raw_text` | Immutable capture text |
| D | `source` | `manual`, `quick`, `import`, etc. |
| E | `status` | `unprocessed`, `converted`, `archived` |
| F | `converted_ref` | Target `tsk_*` / `txn_*` ID |

### 2. `Tasks` (10 cols)
`id` (PK `tsk_*`) · `title` · `next_action` · `priority` (`Urgent`/`High`/`Medium`/`Low`) · `domain` (`DOMAINS`) · `project` · `status` (`open`/`done`/etc.) · `due_date` (`YYYY-MM-DD`) · `created_at` · `updated_at`

### 3. `Accounts` (29 cols, `A..AC`)
> Grid warning: Google Sheets defaults new tabs to **26 columns (`A..Z`)**; `Accounts` requires **29 columns**. See Gap P0-1 (`google_sheets.js` fresh-creation bug).

| Cols | Fields | Purpose |
|---|---|---|
| A–F | `account_id` (PK `acc_*`), `name`, `type`, `opening_balance` (num), `currency` (`INR`), `status` (`active`/`closed`) | Core identity & ledger state |
| G–I | `credit_limit` (num), `billing_day` (1–31), `due_day` (1–31) | Credit card cycle fields (legacy + synced) |
| J–L | `checkin_cadence` (`off`/`daily`/`weekly`/`monthly`), `owner_person` (name string), `exclude_net_worth` (`"true"`/`""`) | Check-ins, ownership, net worth toggle |
| M–T | `platform`, `asset_class`, `purpose`, `liquidity`, `maturity_date`, `interest_rate`, `payout_freq`, `payout_account_id` (FK `Accounts`) | Multi-D classification & cash-flow forecast (legacy flat cols) |
| U–Y | `account_ref`, `details`, `provider`, `interest_type`, `duration_months` | Identifier/last-4, free notes, provider, SI/CI |
| Z–AC | `blueprint_id` (FK `EntityBlueprints`), `relationship_id` (FK `People`), `institution_id` (FK `People`), `properties` (JSON object) | New Blueprint & Relationship layer |

**Allowed legacy `type` values:** `bank`, `current`, `credit_card`, `loan`, `demat`, `platform`, `cash`, `tax_asset`, `fd`, `rd`, `investment`. Mapped via `accountBlueprintFromType()` / `accountTypeFromBlueprint()`.

### 4. `BankTransactions` (16 cols, `A..P`)
| Col | Field | Notes |
|---|---|---|
| A | `txn_id` (PK) | `txn_*` |
| B | `date` | `YYYY-MM-DD` |
| C | `account_id` (FK) | `Accounts.account_id` (⚠️ batch insert defaults blank to hardcoded `"acc_icici"`) |
| D | `amount` (num) | Always positive; sign comes from `direction` |
| E | `direction` | `debit` / `credit` |
| F | `raw_description` | Raw bank narration (treated as immutable source) |
| G | `source` | `manual`, `csv`, `pdf`, `settlement`, `split_xfer`, `split_tds` |
| H | `reconcile_status` | `unsplit`, `partial`, `split`, `ignored` |
| I | `type` | `TXN_TYPES`: `expense`, `income`, `transfer`, `investment_purchase`, `cc_payment`, `iou_paid_by_other`, `settlement` *(plus undocumented `"tds_credit"` written by UI!)* |
| J | `merchant` | Optional merchant tag |
| K | `group_id` (FK) | `Groups.group_id` |
| L | `updated_at` | ISO-8601 UTC *(inconsistently maintained — see Gap P1-6)* |
| M | `time` | `HH:MM` (synthetic sequence preserved on PDF import) |
| N | `transfer_ref` (FK) | Peer `BankTransactions.txn_id` |
| O | `holding_entity_id` (FK) | `People.person_id` (custody leg holding link) |
| P | `units` | Numeric string (units entering/leaving custody) |

### 5. `ExpenseSplits` (20 cols, `A..T`)
| Cols | Fields | Notes |
|---|---|---|
| A–C | `split_id` (PK `spl_*`), `txn_id` (FK `BankTransactions`), `date` | Parent link & mirror date |
| D–G | `category` (name string), `subcategory` (name string), `title`, `amount` (num) | Classification & amount (`sum(splits) == parent.amount` when `split`) |
| H–J | `owner` (`SPLIT_OWNERS`), `person` (name string), `note` | Role & counterparty name *(joins by name, not ID)* |
| K–N | `need_tier` (`Essential`/`Lifestyle`/`Occasion`), `tags` (CSV `Group:value`), `group_id` (FK), `settled_status` (`open`/`settled`) | Analytics & IOU state |
| O–T | `holding_entity_id` (FK), `units`, `target_account_id` (FK `Accounts`), `tds_amount`, `tds_account_id` (FK `Accounts`), `transfer_type` | Investment, transfer, fee & TDS linkage |

**`SPLIT_OWNERS`:** `self`, `xfer`, `holding_fee`, `receivable`, `payable`, `reimbursement`, `iou_repayment`, `iou_received`.

### 6. `People` (16 cols, `A..P`) — Unified Entities Table
Stores People, Institutions (India Banks, Depositories, Platforms), Relationships (Customer IDs), Holdings, Inventory/Warranties, Policies/Notices, and Places.

| Cols | Fields | Notes |
|---|---|---|
| A–F | `person_id` (PK `per_*` / `ent_*`), `name`, `note`, `status` (`active`/`archived`), `kind` (`person`/`company`/`entity`), `relationship` | Core identity & legacy classification |
| G–M | `phone`, `email`, `upi_id`, `tax_id`, `important_date`, `address`, `website` | Contact / tax / portal fields |
| N | `links` | JSON array `[{ type, targetId, ...metadata }]` (legacy colon format `works_at:<id>` also parsed) |
| O | `properties` | JSON object matching Blueprint field keys + custom key-values + holding fields (`is_holding`, `current_nav`, `current_value`, `purchase_value`, `maturity_date`, `asset_class`, etc.) |
| P | `blueprint_id` (FK) | `EntityBlueprints.blueprint_id` |

**Link Types (`LINK_TYPES`):** `spouse_of`, `child_of`, `parent_of`, `sibling_of`, `customer_of`, `belongs_to_rel`, `broker_dp`, `custodian_at`, `facilitated_by`, `issued_by`, `purchased_from`, `located_at`, `owned_by`, `met_through`, `works_at`, `related_to`.

### 7. `Groups` (4 cols)
`group_id` (PK `grp_*`) · `name` · `type` (`household`/`trip`/`other`) · `status`

### 8. `Categories` (5 cols)
`category_id` (PK `cat_*`) · `name` · `parent_id` (self-FK; `""` = root) · `kind` (`expense`/`income`) · `status`

### 9. `TagGroups` (5 cols)
`tag_group_id` (PK `tg_*`) · `name` · `values` (CSV) · `suggested_categories` (CSV names) · `status`

### 10. `BalanceCheckpoints` (6 cols)
`checkpoint_id` (PK `chk_*`) · `account_id` (FK `Accounts`) · `as_of_date` · `recorded_balance` (num) · `note` · `created_at`

### 11. `Attachments` (8 cols)
`attachment_id` (PK `att_*`) · `parent_type` · `parent_id` · `file_name` · `mime_type` · `drive_file_id` · `drive_url` · `uploaded_at`

### 12. `Meta` (3 cols)
`key` (PK) · `value` · `updated_at` *(stores `schema_version`, system-task snoozes, dismissed transfer match signatures, etc.)*

### 13. `Goals` (13 cols)
`goal_id` (PK `goal_*`) · `name` · `goal_type` (`buffer`/`income_pct`/`milestone`) · `target_amount` · `target_pct` · `horizon_filter` · `purpose_filter` · `liquidity_filter` · `linked_account_ids` (CSV FKs) · `linked_entity_ids` (CSV FKs) · `target_date` · `status` · `note`

### 14. `EntityBlueprints` (8 cols)
| Col | Field | Schema / Notes |
|---|---|---|
| A | `blueprint_id` (PK `bp_*`) | 19 seeded defaults |
| B | `name` | Display label |
| C | `category` | `People`, `Institutions`, `Relationships`, `Accounts`, `Assets & Holdings`, `Inventory`, `Notices`, `Places`, `Other` |
| D | `icon` | Emoji string |
| E | `services` | JSON array of Blueprint IDs offered by this institution/relationship (e.g., `["bp_savings","bp_credit_card"]`) |
| F | `fields` | JSON array: `[{ key, label, type, options?, ref_blueprints?, placeholder?, remind_days?, annual? }]` |
| G | `capabilities` | Comma-separated role tags |
| H | `status` | `active` / `archived` |

**Seeded Defaults (`DEFAULT_BLUEPRINTS` = 19):** `bp_person`, `bp_bank`, `bp_depository`, `bp_platform`, `bp_company`, `bp_bank_rel`, `bp_broker_rel`, `bp_savings`, `bp_current`, `bp_credit_card`, `bp_loan`, `bp_demat`, `bp_wallet`, `bp_govt_tax`, `bp_cash`, `bp_holding`, `bp_inventory`, `bp_notice`, `bp_place`.

**Seeded Catalog (`DEFAULT_INSTITUTIONS` = 32):** 21 Indian banks + `CDSL` + `NSDL` + 9 platforms/brokers/apps.

## 3. Data Integrity Rules & Gaps
| Invariant | Enforced in Code? | Gap |
|---|---|---|
| Active Account uniqueness (`name` or `(blueprint, scope, account_ref)`) | Yes (`findDuplicateAccount`) | `deduplicate()` ignores `status === "closed"` |
| Account merge rewrites all references | Partial (`applyAccountMerge`) | Misses `Accounts.payout_account_id` and `Attachments.parent_id` |
| Account delete safety | Partial (`deleteAccount`) | Checks `BankTransactions` only; ignores `ExpenseSplits`, `Goals`, `payout_account_id`, `People.properties` |
| Entity (`People`) delete safety | **No** | Hard-deletes without checking `Accounts`, `links`, `txns`, `splits`, `Goals`, or `Attachments` |
| Blueprint delete safety | **No** | Hard-deletes without checking `Accounts`/`People` using `blueprint_id` |
| Reciprocal `transfer_ref` symmetry | UI creates pairs cleanly | Deleting one leg in `deleteBankTransaction` orphans the peer's `transfer_ref` |
| `Categories` / `ExpenseSplits` linkage | Name strings (`category`, `subcategory`, `person`, `owner_person`) | Renaming a category or person silently detaches historical references |
| `sum(splits.amount) == txn.amount` | Enforced via `reconcile_status` (`split` vs `partial`) | No server/sheet validation constraint |
| JSON-in-cell validity (`properties`, `links`, `fields`, `services`) | `try/catch` on read | Malformed manual edit in Sheets silently falls back to empty object/array |
