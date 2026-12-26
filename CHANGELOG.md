# Changelog

Notable milestones derived from repository commit history (`main`).

## `v95` — 2026-12-26 (`?v=95`, Fix: Strip Every Wrapped Year Cell from Descriptions)
- **Fix:** When a two-digit day's year wraps onto the next line in both the Txn Date and Value Date columns, both year cells are now removed from the description (previously one stray year remained in the narration).

## `v94` — 2026-12-26 (`?v=94`, Fix: PDF Parser — Wrapped-Year Dates, Narration Dates, Serial Column, No-Balance Rows & Newest-First Statements)
- **Fix (dates):** A two-digit day whose year wraps onto the next line (`15 Dec` / `2019`) no longer parses as `2015-12-15`; the year is taken from the wrapped cell (or the previous row in line mode).
- **Fix (dates):** In bordered rows, the left-most date cell (Txn Date column) now wins over a date quoted inside a narration that wraps above it (e.g. quarterly `Int.Pd:<start> to <end>` rows).
- **Fix (opening balance):** A leading serial-number column (`1 <date> Opening Balance ...`) is stripped, so the opening-balance line is no longer imported as a credit.
- **Fix (no running balance):** Layouts that print no per-row balance now import dated rows that have a narration and a single amount, taking debit/credit from the Withdrawals/Deposits column. Footer rows with only a date and an amount are still skipped.
- **Fix (newest-first):** Statements listed newest-first now derive direction and `balOk` from the next (older) row's balance.
- **Tests:** Added an anonymized regression test covering all five layouts in `tests/pbos.test.mjs`.

## `v77` — 2026-12-25 (`?v=77`, Fix: Exclude `credit` Transactions from `True Self Spend` & `Expense Pie`)
- **Fix:** Added `txnMap[s.txn_id]?.direction !== "credit"` guard to both `selfTotal` and `pSplits` in `app.js` so credit entries (Interest, Dividends, Refunds, Cashback) can never leak into **Expense Pie** or **True Self Spend** even if `type` is blank or not yet updated.

## `v76` — 2026-12-25 (`?v=76`, Fix: Exclude `Transfer` Splits from `True Self Spend` & `Expense Pie`)
- **Fix:** Both `selfTotal` (`True Self Spend` KPI card) and `pSplits` (`Expense Pie` & `Income vs. Expense` spend) in `app.js` now exclude splits with `category === "Transfer"` (case-insensitive) so bond/demat custody transfers and IPO allotment transfers no longer inflate real spending.

## `v75` — 2026-12-25 (`?v=75`, Fix: CSV Importer Occurrence-Aware Dedup & Direction-Scoped Matching)
- **Fix:** CSV importer in `app.js` now reuses `markPdfDuplicates()` instead of a naive `Set` keyed only on `(date, amount, description)`. Same-day repeat transactions (e.g., 2× transit fares) and debit/credit reversals sharing the same date/amount/description are no longer dropped, and dedup is scoped to the selected `account_id`. Also sets `type: "income" | "expense"` consistently with the PDF importer.

## `v74` — 2026-12-25 (`?v=74`, Fix: Stop PDF Parsing at `TERM DEPOSITS` Summary, Split `B/F`-Merged Box & CSV `direction` Auto-Map)
- **Fix (PDF — `₹71.5 L` Debit inflation):** `parseBankPdfPages()` in `domain/importers.js` now tracks `inEndSection` and stops parsing after statement-end summary rows (`Opening Balance ... Closing Balance`) or post-statement sections (`TERM DEPOSITS DETAILS`, `Current FD Opening`, `Loan Account Details`, etc.) so FD principal rows are never imported as bank debits. Verified `7/7` real Yes Bank statement layouts (2018–2026) match exact `₹0.00`.
- **Fix (PDF — `B/F` merged box):** When a single border box contains both `B/F` and a date-led transaction row (missing horizontal border between them), `parseBankPdfPages()` splits the box by y-line so the first transaction is preserved.
- **Fix (CSV auto-map):** Added `"direction"` and `"dr/cr"` to `findCol()` in `app.js` CSV importer and displayed the detected direction in the 3-row preview so CSVs with a `direction` column no longer default to `"Assume Debit"`.
- **Tests:** Added anonymized regression test covering `B/F` merged box + `TERM DEPOSITS DETAILS` end-section stop in `tests/pbos.test.mjs`.

## `v73` — 2026-12-25 (`?v=73`, Feat: On-Demand In-Browser OCR Fallback & Running-Balance Check Badges)
- **Feature:** `parseSelectedPdf()` in `app.js` now automatically falls back to client-side `Tesseract.js` v5 OCR **only** when a PDF has zero extracted text items (e.g., flattened `Microsoft: Print To PDF` or scanned statements). Normal text-based PDFs stay instant with zero OCR overhead; a single worker is reused across multi-file batches and terminated cleanly afterward.
- **Modular Helper:** Added pure `ocrWordsToPdfItems(words, pageHeight, scale)` in `domain/importers.js` converting top-down word bounding boxes to bottom-up `pdf.js` items with gentle cleanup for OCR split commas/dates and `.oo` decimals.
- **Verification UX:** `parseBankPdfPages()` now attaches `balOk` (`true` / `false` / `null`) to each row; the PDF preview highlights any running-balance mismatch with a **`CHECK`** badge and displays an OCR summary banner.
- **Security:** Updated CSP in `index.html` minimally for on-demand `Tesseract.js` (`'wasm-unsafe-eval'`, `https://cdn.jsdelivr.net`, `https://tessdata.projectnaptha.com`).
- **Tests:** Added unit test for `ocrWordsToPdfItems()` + `parseBankPdfPages()` `balOk` verification in `tests/pbos.test.mjs`.

## `v72` — 2026-12-25 (`?v=72`, Fix: Negative Withdrawal Reversals, No-Balance Footer Skip & No-Text-Layer Warning)
- **Fix:** `parseBankPdfPages()` in `domain/importers.js` now captures optional leading `-` signs on amounts and flips direction when a withdrawal/deposit is negative (e.g., `-10,000.00` ATM reversals or `-26.64` merchant reversals parsed as `credit` instead of `debit`).
- **Fix:** Single-number rows that lack a running-balance column value (e.g., trailing non-transaction reward/summary tables) are now skipped cleanly when the balance column is rightmost.
- **UX:** `parseSelectedPdf()` in `app.js` now detects PDFs with zero extracted text items (e.g., flattened `Microsoft: Print To PDF` or scanned PDFs) and shows a clear warning listing skipped files instead of a generic unsupported-layout message.
- **Tests:** Added regression tests in `tests/pbos.test.mjs` covering negative withdrawal reversals, `Deposits`-before-`Withdrawals` (`DD-Mon-YYYY`), trailing no-balance row skip, and Axis-style (`Particulars | Debit | Credit | Balance`) layout.

## `v71` — 2026-12-25 (`?v=71`, Fix: PDF Border-Box Fallback When Frame Misses Row Lines)
- **Fix:** `parseBankPdfPages()` in `domain/importers.js` now falls back cleanly to the line-based parser when border-box extraction yields `0` rows (e.g., PDFs where only outer frame lines were detected), restoring `colX`/`sawHeader`/`prevBal` first; removed overly broad `statement of transactions` from `metaRe`.
- **Tests:** Added outer-frame-only fallback regression test covering multi-date `B/F`, debit, and credit rows in `tests/pbos.test.mjs`.

## `v70` — 2026-12-25 (`?v=70`, Fix: Bank PDF `B/F` & Running Balance Column Guard)
- **Fix:** `parseBankPdfPages()` in `domain/importers.js` now strips **all** dates (not just the first) before checking `B/F`/`C/F`/opening-balance rows, guards single-number rows sitting in the rightmost `Running Balance` column, selects the rightmost token as balance when `balance` column is rightmost, and skips common bank statement footer/disclaimer text (e.g., `Mandatory disclaimer`, `Transaction codes in your account statement`).
- **Tests:** Added synthetic multi-date `B/F` + `0.00` withdrawal + deposit + `Running Balance` regression test in `tests/pbos.test.mjs`.

## `v69` — 2026-12-24 (`?v=69`, Fix: Include FIFO Realized Gain in Holding Net Return)
- **Fix:** `computeHoldingStatsFromData()` in `domain/holdings.js` now computes `netReturn = realizedReturn + fifoRealizedGain + unrealizedPnl - fees` so matured/sold holdings accurately reflect capital gain/loss alongside coupon/dividend income and fees.
- **Tests:** Asserted `netReturn` includes `fifoRealizedGain` in `tests/pbos.test.mjs`.

## `v68` — 2026-12-24 (`?v=68`, Fix: PDF Importer Repeated Same-Day Row Dedup)
- **Fix:** Extracted pure `markPdfDuplicates()` into `domain/importers.js` using occurrence-aware count matching scoped by `(date, account_id, direction, amount, description)` instead of a mutating `Set`. Repeated legitimate withdrawals inside the same PDF (e.g., 4× ₹10,000 ATM pulls) stay checked on import, while re-importing an already-imported PDF still flags exact duplicates.
- **Tests:** Added 3-scenario regression test for `markPdfDuplicates()` in `tests/pbos.test.mjs`.

## `v67` — 2026-12-20 (`?v=67`, Hotfix: Duplicate `reloadTabs` & OAuth Reload Guard)
- **Fix:** Removed duplicate `reloadTabs()` declaration at `app.js:252` that threw `SyntaxError: Identifier 'reloadTabs' has already been declared` when loaded as a browser ES module in `?v=66`.
- **Fix:** Added GSI script-load wait (up to 4 s), `error_callback`, and 12 s timeout in `GoogleSheetsAdapter._auth()` so hard reloads fail gracefully instead of hanging silently; added unversioned `./adapters/storage.js` to `sw.js` precache for offline imports.
- **Tests:** Expanded `tests/pbos.test.mjs` to assert zero duplicate top-level `function` declarations across all of `app.js`.

## `v66` — 2026-12-20 (`?v=66`, Sprint 4 Modularization, FIFO Lots, Offline PWA & Polish)
- **Modularization (P1-11):** Extracted pure, zero-DOM `domain/notices.js`, `domain/holdings.js`, and `domain/importers.js` from `app.js` (~370 net lines removed); added `reloadTabs()` for fast partial-tab refreshes (used by Focus quick capture & Notice renew).
- **FIFO Tax Lots & Precision (P1-7):** Upgraded `computeHoldingStatsFromData()` to keep unrounded internal unit/price precision and compute FIFO realized sales (`fifoSTCG` / `fifoLTCG` at >365 days), open FIFO lots, and FIFO cost basis; displayed in Holding detail drawer.
- **Safer Writes (P1-3):** `saveTxnSplitsAndCounterparts()` now creates/saves new splits & counterparts **before** removing old synthetic peers.
- **Canonical Sync & Rename Propagation (P1-9, P1-10):** Added `syncAccountFlatAndProps()` (called in `normalizeAccountRecord` & `updateAccount`), `propagatePersonRename()`, and `propagateCategoryRename()` in `storage.js` + both adapters.
- **Offline PWA Shell (P2-1):** Added `sw.js` Service Worker (network-first HTML navigation, cache-first local shell, never intercepts external Google APIs/CDNs) and registered it on `http:`/`https:` origins.
- **Notice Quick Actions (P2-2):** Added **✓ Renew** (advances `next_due_date` / `next_service_due` by 1 cycle) and **+ Log** (opens pre-filled transaction drawer) on Focus 45-day Upcoming Notices.
- **Duplicate UX (P2-9):** Added inline duplicate warning banner with **Open Existing Account** button inside `openAccountFormDrawer()`.
- **Release Tooling & Demo Guard (P3-6, P3-7):** Added `scripts/bump-version.mjs` to bump `?v=N` across `index.html`, `app.js`, and `sw.js` atomically; Demo Mode `uploadAttachment()` now rejects files >~45 KB with a clear error instead of silently truncating.
- **Tests & CI:** Expanded `tests/pbos.test.mjs` to **7/7** suites (covering FIFO lots, notices/ICS, importers, sync, rename propagation, Demo attachment guard, and 9 synchronized version stamps); updated `.github/workflows/ci.yml` to syntax-check all 9 JS files.

## `v65` — 2026-12-20 (`?v=65`, Sprint 2 Tests, CI & Security Baseline)
- **Tests & CI (P3-1):** Added zero-dependency `tests/pbos.test.mjs` (`node --test`, 6 suites covering schema/catalog, adapter parity, demo hygiene, duplicate/merge/guards, lossless restore helpers, mocked `GoogleSheetsAdapter` safety/typing/auth, and static security/CSP/`?v=N` checks) plus `.github/workflows/ci.yml` running syntax checks, tests, and markdown link validation.
- **Security (P3-2 / SEC-01):** `GoogleSheetsAdapter` now keeps OAuth bearer tokens strictly **in memory** and purges any legacy `pbos_google_token*` keys from `localStorage`.
- **Security (P3-3 / SEC-02):** Added strict `Content-Security-Policy` `<meta>` tag to `index.html` (`script-src 'self' https://accounts.google.com https://cdnjs.cloudflare.com`, `object-src 'none'`, `base-uri 'self'`).
- **Security (P3-4 / SEC-03 & SEC-05):** `esc()` now escapes single quotes (`'`); added `safeUrl()` (blocks `javascript:`, `vbscript:`, `data:text/html`, and `data:image/svg+xml`) on entity portal & attachment links.
- **Hygiene (P3-5 & P2-8):** Replaced personal-ish sample data in `local_demo.js` with generic fictional entries and aligned demo split categories to `DEFAULT_CATEGORIES`; documented `DEFAULT_GOOGLE_CLIENT_ID` as a public SPA origin ID.
- **Parity & Schema (P1-4, P1-5, P1-6):** Expanded `NUM_COLS` + added `OPTIONAL_NUM_COLS` coercion in `google_sheets.js`; added `updated_at` in `local_demo.js` `addTransfer` & `addBankTransactionsBatch`; rejected blank `account_id` instead of defaulting to `"acc_icici"`; added `"tds_credit"` to `TXN_TYPES`.
- **Chore:** Bumped cache-bust query strings `?v=64` → `?v=65`.

## `v64` — 2026-12-20 (`?v=64`, Sprint 1 Safety & Docs)
- **Docs:** Added full SDLC documentation suite under [`docs/`](docs/README.md) (`01`–`10`) including consolidated P0–P3 gap analysis and migration runbook; updated `README.md` to index `docs/` and include `Attachments` in backup description.
- **Fix (P0-1):** Fresh Google Sheet creation and `_ensureMissingTabs()` now create tabs with `columnCount: Math.max(26, HEADERS[title].length)` so `Accounts` starts with 29 columns.
- **Fix (P0-2):** Lossless JSON backup restore — preserves original IDs/statuses/timestamps across `Inbox`, `Tasks`, `Groups`, `Goals`, `Categories`, and `Attachments`; adds occurrence-aware transaction dedup (`txn_id` + `(date, account_id, direction, amount, desc)`); adds `restoreSplitsBatch()` to replace O(N) per-txn rewrites with O(1) batch writes.
- **Fix (P0-3):** `GoogleSheetsAdapter._overwriteTab()` now writes `A2` rows **before** clearing trailing excess rows (`A{endRow+1}:AZ`) and auto-expands grid dimensions on `exceeds grid limits`, eliminating the empty-tab wipe window.
- **Fix (P0-4):** `settlePerson()` in both adapters now uses shared `isIOUOwner()` and `iouSignedAmount()`, fixing silently skipped `reimbursement` splits and aligning signatures.
- **Fix (P0-5):** `applyAccountMerge()`, `mergeAccount()`, and `deduplicate()` now also rewrite `Accounts.payout_account_id` and `Attachments.parent_id` (and skip `closed` accounts during dedup).
- **Fix (P0-6):** Added shared reference-check guards (`findAccountReferences`, `findPersonReferences`, `findBlueprintReferences`) before deletes and `unlinkDeletedTxns()` to clear dangling `transfer_ref` on surviving peers; wrapped entity delete in UI `try/catch`.
- **Fix (P1-1):** Fast-path 1-to-1 transfer in `saveTxnSplitsAndCounterparts()` now tags synthetic counterpart leg with `source: "split_xfer"`.
- **Fix (P1-2):** Removed dead shadowed `renderPeople()` and duplicate `openEditAccountDrawer()` from `app.js`.
- **Fix (P1-8):** Capped `GoogleSheetsAdapter._fetch()` 401 token refresh retry at 1 attempt.
- **Chore:** Bumped cache-bust query strings `?v=63` → `?v=64`; bumped `saveTransactionSplits` to update `txn.updated_at`.

## `095405a` — 2026-12-20 (`?v=63`)
- **Fix:** `GoogleSheetsAdapter._ensureSpreadsheet()` now fetches `sheetId` and `gridProperties`, calls `_syncHeaders()` even when `pbos_sheet_id` is cached in `localStorage`, and auto-expands columns (`appendDimension`) when a tab has fewer columns than `HEADERS`.
- **Chore:** Bumped cache-bust query strings from `?v=62` → `?v=63`.

## `aa31272` — 2026-12-18 (`?v=62`)
- **Schema:** Added 14th tab `EntityBlueprints`; extended `Accounts` (29 cols: `blueprint_id`, `relationship_id`, `institution_id`, `properties`) and `People` (16 cols: `properties`, `blueprint_id`).
- **Catalog:** Seeded 19 `DEFAULT_BLUEPRINTS` and 32 `DEFAULT_INSTITUTIONS` (21 Indian banks, `CDSL`/`NSDL`, 9 platforms/brokers).
- **Accounts:** Added Bank Relationship (`Customer ID / CIF`) hierarchy, Blueprint-driven dynamic forms, optional Account Label auto-formatting, duplicate guard + Save lock, `By Bank / Relationship` grouping, and `applyAccountMerge()` / `mergeAccount()`.
- **Entities & Life OS:** Renamed `People` nav label to `Entities`; added Inventory & Warranty, Policy/Subscription/Notice, and Place blueprints; added 45-day Upcoming Notices card on Focus with Google Calendar link & `.ics` download (RFC-5545 `RRULE` + `VALARM`); added UI Blueprint editor.
- **Fix:** Stopped seeding unsolicited dummy bank accounts on fresh Google Sheets (seeds `Cash` only); filtered catalog entities out of Owner/Payee dropdowns and Relationship Tree.

## `742da13` — 2026-12-17
- Unified Categorize roles: Transfers, Multi-Holdings, Fees, Lot-Linked Sale P&L, TDS Tax Credit.
- Extended sheet header sync (`A:AZ`) and 13-tab backup/restore.

## `6c1054e` — 2026-12-17
- Kept Account form focused on Custody/Container; moved Purpose/Liquidity/Horizon/Interest focus onto Holding Entities.

## `14adda2` — 2026-12-17
- Milestones A–D: Provider / Compound-Simple Interest / Duration, zero double-counting, unit/lot tracking, multi-filter Reports, smart transfer rejection, unified Entity timeline & documents.

## `b1dae73` – `865ed32` — 2026-12-17
- Bulk **Convert to Transfer** from Categorize drawer; explicit `iou_repayment` & `iou_received` roles; inline `kind` selector when adding counterparty from Categorize.

## `3153b43` – `7b078fc` — 2026-12-16
- Phase 3: Financial Goals & Allocation Rules (`buffer`, `income_pct`, `milestone`).
- Phase 2: Entity properties, Multi-D Matrix entity support, Cash-Flow Forecast.
- Phase 1: Multi-dimensional accounts, dynamic short/long-term horizon, Pivot Matrix.

## `526e3e7` – `18dc9c3` — 2026-12-16
- Bulk categorization (`Categorize Selected`, bunching by Description / Description+Amount), Transfer Type split (`transfer`/`investment_purchase`/`cc_payment`), pagination (`25/50/100/All`), transfer Review drawer & `Show All`, search focus/amount matching, optional Category (`None`).

## `77893f9` – `42c5d3d` — 2026-12-15
- Category dedup seeding, inline `+Sub`, full JSON backup/restore, 1-click Drive backup, sign-out, 7-day reminder, nightly Apps Script backup.

## `715ed49` – `4486db0` — 2026-12-13 to 2026-12-14
- Mixed credit splits (Salary + Arrears + Reimbursement), running balance, `Categorize` rename, Group By & Ledger filters, Net Worth chart span, multi-file PDF/CSV importer (`pdf.js`, border line grouping, B/F skip, synthetic timestamps), and 5-generation Relationship Tree engine.
