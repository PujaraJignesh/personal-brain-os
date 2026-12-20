# 07 — Testing & QA Strategy

## 1. Current State (Honest Baseline)
- **Automated tests inside repository:** **`tests/pbos.test.mjs`** (`node --test`, zero npm dependencies, `7/7` suites passing) run automatically on push/PR via **`.github/workflows/ci.yml`** alongside `node --check` (all 9 JS files) and markdown link checks.
- **Ad-hoc external verification run during development:**
  - `node --check` syntax validation on `adapters/storage.js`, `adapters/local_demo.js`, `adapters/google_sheets.js`, `app.js`.
  - Temporary scratch smoke script (`verify_pbos.mjs`, outside repo) testing `formatAccountDisplayName`, `DEFAULT_BLUEPRINTS`, `DEFAULT_INSTITUTIONS`, `LocalDemoAdapter` duplicate blocking, multi-account under one Customer ID, `mergeAccount`, and idempotent seed deltas.
- **Untested areas:** All of `GoogleSheetsAdapter` (especially `_ensureSpreadsheet` fresh creation, `_syncHeaders`, `_overwriteTab`, `settlePerson`, `deduplicate`), all DOM rendering in `app.js`, PDF/CSV parsers, Backup/Restore round-trip, `computeHoldingStats`, `computeUpcomingNotices`, and `.ics` generation.

## 2. Recommended Test Pyramid (Zero-Build Node Friendly)
1. **Unit tests (`tests/unit/` via Node built-in `node:test` + `assert`):**
   - `storage.js`: `formatAccountDisplayName`, `findDuplicateAccount`, `applyAccountMerge` (must cover `payout_account_id` & `Attachments` once fixed), `getMissingBlueprints`, `getMissingInstitutions`, `iouSignedAmount`.
   - Pure domain functions extracted from `app.js`: `computeHoldingStats`, `computeAnchoredNetWorth`, `computeUpcomingNotices`, `nextAnnualDateISO`, `nextMonthlyDayISO`, `parseCSVText`, `parseBankPdfPages`, `esc()`.
2. **Adapter contract tests (`tests/adapters/`):**
   - Run the **exact same suite** against `LocalDemoAdapter` and a mocked `GoogleSheetsAdapter` (`globalThis.fetch` stub) to guarantee parity (`NUM_COLS`, `settlePerson` incl. `reimbursement`, `updated_at`, `mergeAccount`, `deleteAccount`, `deletePerson`).
3. **Round-trip backup/restore test:**
   - Seed rich 14-tab fixture (including duplicate same-day ATM txns, transfers, splits, attachments, closed accounts, groups, goals, done tasks, custom categories, custom blueprints) → `buildFullBackupPayload()` → restore into blank adapter → assert deep equality of rows & foreign keys.
4. **Minimal E2E smoke test (Playwright or manual checklist on release):**
   - Boot Demo Mode → add Bank Relationship → add Savings + Credit Card → add PDF/CSV txn → split & transfer → add Warranty & verify Focus 45-day notice + `.ics` → export/import backup.

## 3. Critical Regression Test Matrix

| ID | Scenario | Expected Result | Current Status |
|---|---|---|---|
| QA-01 | Connect fresh Google account (no sheet exists) | Creates 14 tabs incl. 29-col `Accounts` without grid-limit error | Fixed (`?v=64`, mocked test passing) |
| QA-02 | Connect existing sheet with cached `pbos_sheet_id` and older headers | Expands cols + updates Row 1 headers across all tabs | Fixed in `095405a` (needs automated test) |
| QA-03 | Add duplicate account (same name or same ref in same relationship) | Rejected with clear error; UI Save button unlocks cleanly | Passing (Demo smoke) |
| QA-04 | Add 2 distinct Savings + 1 Credit Card under 1 Customer ID | All 3 succeed and group under same Relationship | Passing (Demo smoke) |
| QA-05 | Merge Account A → B when A is `payout_account_id` or has `Attachments` | All references rewritten to B; A deleted | Fixed (`?v=64`, passing) |
| QA-06 | `settlePerson()` on company with open `reimbursement` splits | Marks reimbursements settled + creates accurate settlement txn | Fixed (`?v=64`, both adapters passing) |
| QA-07 | Export 14-tab backup JSON → restore into blank sheet | Preserves IDs, `group_id`, task status, `attachments`, identical ATM pulls | Fixed (`?v=64`, adapter unit checks passing; full UI round-trip pending) |
| QA-08 | Edit PDF-imported txn → fast-path transfer → re-edit to expense | Old synthetic counterpart removed cleanly; no orphan transfer leg | Fixed (`?v=64`, static check passing) |
| QA-09 | Import two legitimate same-day identical ATM withdrawals | Both preserved in ledger AND survive backup/restore | Fixed (`?v=64`) |
| QA-10 | Balance checkpoint gap detection on ICICI/Axis-like data | Flags exact ₹ delta between checkpoint dates | Manually verified on live sheet |
| QA-11 | Delete `People` row referenced by `Accounts` or `ExpenseSplits` | Blocked or prompted to reassign (no silent orphans) | Fixed (`?v=64`, passing) |
| QA-12 | Delete `EntityBlueprints` row used by active records | Blocked or reassigned | Fixed (`?v=64`, passing) |
| QA-13 | `esc()` with single-quoted HTML attributes or `<script>` in narration | Escaped safely (incl. `'`) | Fixed (`?v=65`, tested in `tests/pbos.test.mjs`) |
| QA-14 | Double-click Save on slow Sheets network | Only 1 row created | Fixed via button lock (`aa31272`) |
| QA-15 | 401 Unauthorized loop during token expiry | Refreshes token once, then surfaces error cleanly | Fixed (`?v=64`, mocked test passing) |
