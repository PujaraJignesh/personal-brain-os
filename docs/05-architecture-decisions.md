# 05 — Architecture Decision Records (ADRs)

Short, immutable logs explaining *why* structural decisions were made, what alternatives were rejected, and what trade-offs remain.

---

### ADR-001: Static Web PWA + Google Sheets (₹0 Hosting, BYO Storage)
- **Date:** 2026-11-28 · **Status:** Accepted
- **Context:** Wanted 24/7 desktop + mobile access with zero hosting fees and full personal data ownership.
- **Decision:** Host static HTML/CSS/ES modules on GitHub Pages; store structured data in the user's private Google Sheet (`drive.file` scope) and binaries in Drive.
- **Alternatives rejected:** Paid backend/Postgres (ongoing cost + maintenance); local-only SQLite/Markdown (no easy global mobile access).
- **Consequences:** ₹0 cost and full user ownership, **but** no transactional writes, slower full-tab updates, ~10k–20k row browser ceiling, and no server-side PDF/AI worker.

### ADR-002: Storage Adapter Abstraction
- **Date:** 2026-11-28 · **Status:** Accepted
- **Context:** Avoid locking UI code to Google Sheets API so a V2 backend (SQLite/Postgres/API) remains feasible.
- **Decision:** All UI routes call `state.adapter.*`; `LocalDemoAdapter` and `GoogleSheetsAdapter` implement the shared contract using constants from `adapters/storage.js`.
- **Consequences:** Clean demo testing & future swap path — **requires** parity tests (drift already spotted in `NUM_COLS`, `settlePerson`, `updated_at`, `uploadAttachment`).

### ADR-003: Raw Capture ≠ Processed Interpretation
- **Date:** 2026-11-28 · **Status:** Accepted
- **Context:** Editing bank statements directly loses auditability and breaks monthly balance reconciliation.
- **Decision:** Keep `Inbox` and `BankTransactions` as immutable raw sources; store processing in `Tasks` and `ExpenseSplits`.
- **Consequences:** Clean 1:N splitting (salary + arrears + reimbursement, or multi-holding investments) and exact checkpoint reconciliation.

### ADR-004: Paired Transfers & Split-Linked Counterparts
- **Date:** 2026-12-16 · **Status:** Accepted
- **Context:** Inter-account transfers, credit card payments, and investment purchases must not inflate expenses/income, while partial transfers inside a single bank txn (e.g., mixed salary or split SIP) still need custody tracking.
- **Decision:** Represent transfers as two reciprocal `BankTransactions` linked by `transfer_ref` (`reconcile_status = ignored`); use `ExpenseSplits` (`owner = xfer`, `tds_amount`, `holding_fee`) to spawn counterpart legs (`source = split_xfer` / `split_tds`).
- **Alternatives rejected:** Single-row transfer (breaks per-account running balances and checkpoints).
- **Consequences:** Accurate per-account balances — **but** multi-step non-atomic counterpart writes and delete orphan risk exist (see Gaps P0-6, P1-3).

### ADR-005: Split-Based Holdings, Fees, Sale P&L & TDS Credit
- **Date:** 2026-12-17 · **Status:** Accepted
- **Context:** Needed brokerage/stamp fees attached to specific investments, realization of profit linked back to purchases, and gross-vs-net interest with TDS credit.
- **Decision:** Attach `holding_entity_id` and `units` on splits and custody legs; record fees as `owner = holding_fee`, TDS as `tds_amount` + `tds_account_id`, and compute net return in `computeHoldingStats()`.
- **Consequences:** Works cleanly for average-cost tracking, **but** lacks explicit lot-level FIFO/specific-ID matching for Indian STCG/LTCG tax calculations.

### ADR-006: Unified Entities + Configurable `EntityBlueprints`
- **Date:** 2026-12-18 · **Status:** Accepted *(supersedes rigid `Accounts` form)*
- **Context:** Hardcoded Account types forced irrelevant fields (e.g., credit card limits shown for Investment accounts) and could not generalize to Life OS domains (family/interaction trees, places, inventory, warranties, policies/notices).
- **Decision:** Add a 14th `EntityBlueprints` tab holding editable schemas (icon, category, offered `services`, typed `fields`, reminder/annual flags, `capabilities`) and store general entities in `People` (with `blueprint_id` + `properties` JSON).
- **Alternatives rejected:** Separate Google Sheet tab per Life OS domain (would explode tab count to 15–30+ and prevent a unified link graph).
- **Consequences:** Highly flexible across Finance and Life OS — **but** requires strict role filtering (`isPersonEntity`, `isFinanceCounterpartyEntity`) so catalog rows don't clutter dropdowns, and `People` is now a misleading legacy tab name.

### ADR-007: Real-Life Bank Relationship (`Customer ID / CIF`) Hierarchy
- **Date:** 2026-12-18 · **Status:** Accepted
- **Context:** One person holds multiple products (Savings, Credit Card, Loan) under the same Bank Customer ID; required free-text "Account Name" created friction and inconsistency.
- **Decision:** Pre-seed Indian banks, depositories (`CDSL`/`NSDL`), and platforms; introduce `bp_bank_rel` / `bp_broker_rel` entities linked from `Accounts.relationship_id` and `Accounts.institution_id`; make Account Label optional with auto-generated titles (`formatAccountDisplayName`).
- **Consequences:** Matches real life cleanly; requires migrating legacy flat `Accounts` rows (pending user confirmation on Item 5).

### ADR-008: Safe Account Merge over Hard Delete
- **Date:** 2026-12-18 · **Status:** Accepted
- **Context:** Old `deduplicate()` only checked exact lowercase name and dropped duplicate rows without reassigning linked records.
- **Decision:** Enforce `findDuplicateAccount()` on creation + UI save lock; implement `applyAccountMerge()` to rewrite references before removing the source account.
- **Consequences:** Eliminates silent data loss — **still needs** coverage for `Accounts.payout_account_id` and `Attachments.parent_id` (Gap P0-5).

### ADR-009: Keep Legacy Columns During Transitional Migration
- **Date:** 2026-12-18 · **Status:** Accepted *(temporary)*
- **Context:** Existing sheets have data in flat `Accounts` columns (`platform`, `provider`, `credit_limit`, `billing_day`, `due_day`, etc.) and `People.kind`.
- **Decision:** Append new columns (`blueprint_id`, `relationship_id`, `institution_id`, `properties`) instead of removing/reordering old columns so migrations are 100% additive and backwards compatible.
- **Consequences:** Dual source of truth (`flat cols` vs `properties` JSON) until a cleanup migration consolidates reads/writes.
