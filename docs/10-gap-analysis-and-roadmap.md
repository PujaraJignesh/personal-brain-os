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
| **P2-3** | **No `Entity` delete/archive impact preview & no Undo / Trash** | Entities / Ledger | Add soft-delete (`status = deleted`) or 1-click Undo toast for destructive deletes |
| **P2-4** | **No recurring transaction / SIP template generator** | Finance | Auto-draft expected monthly SIPs, EMIs, rent, society maintenance for fast 1-click confirm |
| **P2-5** | **No multi-currency support** | Finance | Locked to INR (fine for domestic use; add FX field if international travel/cards grow) |
| **P2-6** | **`People` tab name / `#people` route mismatch** | Naming | Tab & route still say `People` while holding Banks, Holdings, Inventory, Notices, Places |
| **P2-7** | **Legacy account migration UX (no guided mapping wizard)** | Onboarding | Legacy flat accounts require manual Blueprint/Relationship mapping (user's live Item 5) |
| **P2-8** | ~~Demo seed uses legacy category strings (`"Groceries"`, `"Food"`)~~ **Fixed (`?v=65`)** | `local_demo.js` | Aligned to `DEFAULT_CATEGORIES` (`"Food & Groceries"`) | Done |
| **P2-9** | ~~No inline "Use existing account?" prompt on duplicate block~~ **Fixed (`?v=66`)** | `app.js` | Renders inline duplicate banner with **Open Existing Account** button | Done |
| **P2-10** | **No `manual ↔ PDF/CSV` reconciliation matcher (statement-first limitation)** | `domain/importers.js`, `app.js` | Allow logging split transactions before bank statements arrive (`manual` / pending verification). On import, match incoming bank rows against unverified `manual` entries by `(account_id, direction, amount ±1, date ±3d)` instead of exact `raw_description`: offer 1-click **Link & Verify** (attaches bank `date`, `raw_description`, `time`, preserves all splits & holding links, avoids duplicates) and flag unmatched `manual` rows as **Pending / Missing from bank** | **To-Do** |
| **P2-11** | **No scheduled cash-flow prediction markers from holdings & notices** | `domain/holdings.js`, `domain/notices.js`, `app.js` | Project known upcoming inflows (bond coupons, FD/RD maturities) and outflows (recurring bills, EMIs, `Notices`) as separate **prediction markers** overlaid on cash-flow views without altering actual ledger balances, and auto-clear/link each marker once the actual transaction is recorded or reconciled | **To-Do** |
| **P2-12** | **Sequential single-worker PDF OCR is slow on large multi-file batches** | `app.js` | Replace the single `Tesseract.js` worker with a parallel `createScheduler()` Web Worker pool (e.g., 3–4 workers capped by `navigator.hardwareConcurrency`) and skip obvious non-table promo/disclaimer pages before full OCR to speed up flattened PDF batches ~3–5× | **To-Do** |
| **P2-13** | **Finance Dashboard V2 — UI + UX redesign** | `app.js`, `styles.css` | Replace the flat 3-card + 2-donut layout with: (1) hero **Net Worth** KPI strip (`Net Worth`, `Net Cash Flow` + saving rate, `IOUs (Net)`, `Liquid Cash`, `Uncategorized` count & volume); (2) per-account **Reconciliation Progress Strip** (`% reconciled`, `unsplit` count, click → Ledger); (3) **Monthly Cash-Flow Bar Chart** (grouped Income vs Expense + Net line + hover tooltips + click-to-month) alongside tightened **Net Worth Trend**; (4) **Spending Breakdown** (Donut + ranked horizontal bars, fixing blank `need_tier` → `"Untiered"`, click → Reports) + **Asset Allocation** (stacked bar + `% share`); (5) **Indian FY** period presets (`FY`, `Last FY`), honest `"Partial · N unsplit excluded"` badge, `getFilteredReportSplits()` parity fix (`direction !== "credit"`, `category !== "transfer"`), and clean `2×2` mobile KPI grid | **To-Do** |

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
