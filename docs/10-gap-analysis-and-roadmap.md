# 10 — Gap Analysis & Roadmap

Consolidated findings from documenting the entire codebase (`storage.js`, `local_demo.js`, `google_sheets.js`, `app.js`, `index.html`, `manifest.json`) against standard software engineering practices.

**Why this matters:** Fixing the **P0** items before adding new Life OS features prevents silent data loss, broken restores, and fresh-setup crashes.

---

## P0 — Critical / Data Integrity & Correctness

| ID | Gap | Exact Location | Impact | Fix |
|---|---|---|---|---|
| **P0-1** | ~~Fresh Google Sheet creation crashes on `Accounts` (26 vs 29 cols)~~ **Fixed (`?v=64`)** | `adapters/google_sheets.js` | Passed `gridProperties: { columnCount: Math.max(26, HEADERS[title].length) }` in `addSheet` for both fresh creation & missing tabs | Done |
| **P0-2** | ~~JSON Backup Restore breaks IDs, skips `attachments`, drops valid ATM dupes, & hits O(N) rewrites~~ **Fixed (`?v=64`)** | `app.js`, both adapters | Preserves IDs/statuses/timestamps across `Inbox`/`Tasks`/`Groups`/`Goals`/`Categories`/`Attachments`; adds `addAttachmentRecord()` & `restoreSplitsBatch()`; occurrence-aware txn dedup | Done |
| **P0-3** | ~~Non-atomic `_overwriteTab` (`:clear` before `PUT`)~~ **Fixed (`?v=64`)** | `adapters/google_sheets.js` | Writes `A2` rows first, expands grid dimensions if needed, clears only trailing rows `A{endRow+1}:AZ` afterward | Done |
| **P0-4** | ~~`settlePerson()` omits `reimbursement` in both adapters~~ **Fixed (`?v=64`)** | Both adapters | Uses shared `isIOUOwner()` + `iouSignedAmount()`; removed unused `direction` param in demo | Done |
| **P0-5** | ~~`applyAccountMerge()` misses `Accounts.payout_account_id` & `Attachments.parent_id`~~ **Fixed (`?v=64`)** | `adapters/storage.js`, both adapters | Rewrites both fields in `applyAccountMerge()`; `mergeAccount()` & `deduplicate()` pass `attachments` and skip `closed` accounts | Done |
| **P0-6** | ~~Deleting 1 leg of a transfer or a referenced `People` / `Blueprint` creates orphans~~ **Fixed (`?v=64`)** | `adapters/storage.js`, both adapters, `app.js` | Added `findAccountReferences`, `findPersonReferences`, `findBlueprintReferences`, and `unlinkDeletedTxns()`; UI catches delete guard errors | Done |

---

## P1 — Architecture, Domain Logic & Reliability

| ID | Gap | Exact Location | Impact | Fix |
|---|---|---|---|---|
| **P1-1** | ~~Fast-path 1-to-1 transfer inherits `targetTxn.source` instead of `"split_xfer"`~~ **Fixed (`?v=64`)** | `app.js` | Tags synthetic counterpart leg with `source: "split_xfer"` | Done |
| **P1-2** | ~~Duplicate shadowed `renderPeople` & duplicate `openEditAccountDrawer`~~ **Fixed (`?v=64`)** | `app.js` | Deleted shadowed `renderPeople` and duplicate `openEditAccountDrawer` | Done |
| **P1-3** | ~~Multi-step non-atomic counterpart save~~ **Mitigated (`?v=66`)** | `app.js` | Writes new splits & counterparts **before** deleting old synthetic peers (true multi-tab ACID transactions unavailable on Sheets API) | Done |
| **P1-4** | ~~`NUM_COLS` parity drift & `updated_at` omission~~ **Fixed (`?v=65`)** | Both adapters | Added required + optional numeric coercion in `google_sheets.js`; set `updated_at` in `local_demo.js` `addTransfer` / `addBankTransactionsBatch` | Done |
| **P1-5** | ~~Hardcoded `"acc_icici"` fallback in `addBankTransactionsBatch`~~ **Fixed (`?v=65`)** | Both adapters | Throws explicit error on blank `account_id` | Done |
| **P1-6** | ~~Undocumented `tds_credit` type missing from `TXN_TYPES`~~ **Fixed (`?v=65`)** | `storage.js` | Added `"tds_credit"` to `TXN_TYPES` | Done |
| **P1-7** | ~~No FIFO / Specific-Lot matching for investment sales (average-cost only)~~ **Fixed (`?v=66`)** | `domain/holdings.js`, `app.js` | Added FIFO queue (`fifoSTCG`/`fifoLTCG`, `fifoOpenLots`, `fifoRealizedSales`) + unrounded internal precision; shown in Holding detail drawer *(manual specific-ID lot picker remains optional)* | Done |
| **P1-8** | ~~Unbounded 401 retry recursion in `GoogleSheetsAdapter._fetch`~~ **Fixed (`?v=64`)** | `google_sheets.js` | Added `retried = false` guard (max 1 token refresh retry) | Done |
| **P1-9** | ~~Dual source of truth: legacy flat `Accounts` cols vs `properties` JSON~~ **Fixed (`?v=66`)** | `adapters/storage.js`, both adapters | Added canonical `syncAccountFlatAndProps()` called by `normalizeAccountRecord()` and `updateAccount()` | Done |
| **P1-10** | ~~Name-based joins detach on rename~~ **Mitigated (`?v=66`)** | `adapters/storage.js`, both adapters | Added `propagatePersonRename()` & `propagateCategoryRename()` on rename *(ID-based FK migration reserved for V2 schema)* | Done |
| **P1-11** | ~~Full 14-tab `loadAll()` on every mutation + monolith `app.js`~~ **Improved (`?v=66`)** | `domain/`, `app.js` | Extracted `domain/notices.js`, `domain/holdings.js`, `domain/importers.js` (~370 lines removed from `app.js`) + added `reloadTabs()` for partial refreshes *(further view splitting optional)* | Done |

---

## P2 — UX, Workflows & Missing Features

| ID | Gap | Area | Opportunity |
|---|---|---|---|
| **P2-1** | ~~No Service Worker (`sw.js`)~~ **Fixed (`?v=66`)** | `sw.js`, `app.js` | Added offline app-shell Service Worker (`pbos-shell-v66`, never caches external APIs) | Done |
| **P2-2** | ~~No quick actions on Focus Notices~~ **Fixed (`?v=66`)** | `domain/notices.js`, `app.js` | Added **✓ Renew (+1 cycle)** and **+ Log** pre-filled transaction actions on Focus Notices | Done |
| **P2-3** | **No `Entity` delete/archive impact preview & no Undo / Trash** *(Partial `?v=79`)* | Entities / Ledger | `toast()` Undo button (8s) + split-count impact confirmation & full txn+splits restore wired on transaction delete (`etxDelete`). Entity soft-delete / Trash view remains optional |
| **P2-4** | **No recurring transaction / SIP template generator** *(Foundation `?v=79`)* | `domain/extras.js` | Pure `buildDraftFromTemplate()` helper added & unit-tested; UI template manager drawer remains optional |
| **P2-5** | **No multi-currency support** *(Foundation `?v=79`)* | `domain/extras.js` | Pure `SUPPORTED_CURRENCIES`, `convertToINR()`, `formatCurrencyNote()` added & unit-tested (zero Sheet column breakage); UI currency picker remains optional |
| **P2-6** | ~~`People` tab name / `#people` route mismatch~~ **Verified (`index.html`)** | Naming | Nav label already reads **`Entities`** in `index.html` while keeping `#people` route alias working |
| **P2-7** | **Legacy account migration UX (no guided mapping wizard)** *(Partial `?v=79`)* | `domain/extras.js`, `app.js` | Added `findLegacyUnmappedAccounts()` + Dashboard banner showing unmapped legacy accounts with 1-click jump to **Accounts**. Step-by-step wizard drawer remains optional |
| **P2-8** | ~~Demo seed uses legacy category strings (`"Groceries"`, `"Food"`)~~ **Fixed (`?v=65`)** | `local_demo.js` | Aligned to `DEFAULT_CATEGORIES` (`"Food & Groceries"`) | Done |
| **P2-9** | ~~No inline "Use existing account?" prompt on duplicate block~~ **Fixed (`?v=66`)** | `app.js` | Renders inline duplicate banner with **Open Existing Account** button | Done |
| **P2-10** | ~~No `manual ↔ PDF/CSV` reconciliation matcher~~ **Fixed (`?v=78`–`?v=79`)** | `domain/importers.js`, `app.js` | Fuzzy-matches incoming rows against unverified `manual` entries on `(account_id, direction, amount ±1, date ±3d)` with 1-click **Link & Verify** button updating bank `date`/`raw_description`/`source` while preserving splits & holding links | Done |
| **P2-11** | ~~No scheduled cash-flow prediction markers~~ **Fixed (`?v=78`)** | `domain/predictions.js`, `app.js` | Pure `projectScheduledCashFlows()` projects upcoming FD/RD maturities, recurring `Notices`, and Bond/NCD coupons on a read-only Dashboard strip with auto-match against actual txns | Done |
| **P2-12** | ~~Sequential single-worker PDF OCR is slow~~ **Fixed (`?v=78`)** | `app.js` | Uses parallel `Tesseract.createScheduler()` Web Worker pool (2–4 workers capped by `navigator.hardwareConcurrency`) for flattened/scanned PDFs | Done |
| **P2-13** | ~~Finance Dashboard V2 — UI + UX redesign~~ **Fixed (`?v=78`)** | `app.js`, `styles.css` | Hero **Net Worth** KPI strip, per-account **Reconciliation Progress Strip**, **Monthly Cash-Flow Bar Chart**, tightened **Net Worth Trend**, **Spending Breakdown** (Donut + clickable bars, blank `need_tier` → `"Untiered"`), **Asset Allocation**, **Indian FY** presets, `"Partial · N unsplit excluded"` pill, `getFilteredReportSplits()` parity fix, and `2×2` mobile KPI grid | Done |

---

## P3 — Testing, Ops & Security Hardening

| ID | Gap | Ref | Fix |
|---|---|---|---|
| **P3-1** | ~~Zero automated tests or CI in repo~~ **Fixed (`?v=65`)** | `tests/pbos.test.mjs`, `.github/workflows/ci.yml` | 6 `node --test` suites + GitHub Actions CI (syntax, tests, markdown link check) | Done |
| **P3-2** | ~~OAuth token stored in `localStorage`~~ **Fixed (`?v=65`)** | SEC-01 | Memory-only bearer token; purges legacy `localStorage` token keys | Done |
| **P3-3** | **`pdf.js` loaded from CDN without SRI / offline copy** *(CSP added in `?v=65`)* | SEC-02 | `Content-Security-Policy` meta tag added; vendoring `pdf.js` locally remains for offline PWA (P2-1) | Partial |
| **P3-4** | ~~`esc()` omits single quote (`'`) & no `safeUrl()` helper~~ **Fixed (`?v=65`)** | SEC-03, SEC-05 | `esc()` escapes `'`; `safeUrl()` blocks unsafe URI schemes + `data:image/svg+xml` | Done |
| **P3-5** | ~~Personal-ish items in public `local_demo.js`~~ *(default Client ID documented)* | SEC-04 | Generic fictional demo seed; `DEFAULT_GOOGLE_CLIENT_ID` documented as public SPA origin ID | Done |
| **P3-6** | ~~Manual `?v=N` bump across 5 places~~ **Fixed (`?v=66`)** | `scripts/bump-version.mjs` | Single script bumps `index.html`, `app.js`, and `sw.js` atomically (verified in tests) | Done |
| **P3-7** | ~~Demo `uploadAttachment` silently truncates >60 KB~~ **Fixed (`?v=66`)** | `local_demo.js` | Throws explicit error guiding user to Google Drive for >~45 KB files | Done |
| **P3-8** | ~~README backup line lists 13 of 14 tab names (omits `Attachments`)~~ **Fixed (`7190a98`)** | `README.md` | Lists all 14 tab names | Done |

---

## Recommended Execution Order
1. ~~**Sprint 1 — Safety & Correctness (P0-1 through P0-6 + P1-1, P1-2, P1-8):**~~ **Completed in `?v=64`** — verified with automated smoke + Sprint 1 mocked-Sheets checks.
2. ~~**Sprint 2 — Test Suite & Security Baseline (P3-1 through P3-5 + P1-4, P1-5, P1-6):**~~ **Completed in `?v=65`** — `tests/pbos.test.mjs` (`6/6` passing) + `.github/workflows/ci.yml` + CSP + memory-only tokens + `safeUrl()`. *(Local `pdf.js` vendoring deferred alongside P2-1 `sw.js`.)*
3. **Sprint 3 — Real-Life Data Migration (Item 5 — awaiting user input):** Map remaining legacy accounts onto Blueprints, Indian Bank Relationships, and Holdings; reconcile open monthly checkpoint gaps.
4. ~~**Sprint 4 — Modularize & Polish (P1-3, P1-7, P1-9, P1-10, P1-11, P2-1, P2-2, P2-9, P3-6, P3-7, P3-8):**~~ **Completed in `?v=66`** — `domain/` extraction, FIFO tax-lot engine, `sw.js` offline shell, Focus Notice actions, duplicate jump, `bump-version.mjs`, and `7/7` automated tests. *(Remaining optional items requiring product choice: P2-3 soft-delete/Undo, P2-4 recurring templates, P2-5 multi-currency FX, P2-6 `People` tab rename, P2-7 mapping wizard, P3-3 vendored `pdf.js`.)*
5. **Sprint 5 — Reconciliation-First Logging, Dashboard V2 & Cash-Flow Predictions (`P2-10`, `P2-11`, `P2-12`, `P2-13` — planned):** Decouple real-life transaction entry from bank-statement import (`manual ↔ PDF/CSV` fuzzy reconciliation matcher), project expected holding coupons/maturities + `Notices` as reconcilable cash-flow prediction markers, speed up flattened PDF OCR with a parallel worker pool, and ship **Finance Dashboard V2** (UI + UX redesign + `Untiered` / Reports parity fixes).
