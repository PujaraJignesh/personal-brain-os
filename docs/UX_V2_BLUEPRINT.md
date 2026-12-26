# Personal Brain OS — UX v2 Blueprint (Deep Review Edition)

> **Status:** Draft v2 — audited against codebase (`app.js`, `styles.css`, `adapters/`, `domain/`), `docs/01`–`10`, git history (`v64`–`v88`), and real workflows (`S180`–`S181`)  
> **Scope:** UI/UX architecture, workflows, known-bug fixes, performance indexing, and high-density fintech visual system (light + dark).  
> **Hard Invariant:** **Zero breaking changes** to the 14-tab Google Sheet schema (`HEADERS` in `adapters/storage.js`) and existing routes (`#focus`, `#inbox`, `#tasks`, `#finance`, `#people`).

---

## 1. Core Principles

1. **Unified Life OS** — Keep `Focus`, `Inbox`, `Tasks`, `Finance`, and `Entities` as equal top-level peers. Reorganize **`Finance`** around the real questions a household asks instead of database tables.
2. **Plain Household Language** — Keep internal Sheet values untouched (`unsplit`, `iou_repayment`, `payable`, `xfer`, `self`), while surfacing plain human language everywhere in the UI.
3. **Ownership Is Always Visible** — Every account displays its owner inline everywhere (`Axis · Priyanka`, `ICICI · Jignesh`, `IndusInd · Priyanka`, `Cash · Household`), paired with a consistent Owner filter pill across views.
4. **Data ≠ Processing (`ADR-003`)** — Never overwrite `BankTransactions.raw_description`. Friendly display titles live on `ExpenseSplits.title` or `BankTransactions.merchant`.
5. **One Source of Truth for Math** — Build a single per-render index (`buildViewIndexes()`) and canonical calculators (`computePeriodMetrics()`, `buildEntityStatementRows()`) so `Overview`, `Insights`, `Statements`, and `Accounts & Check-ins` never disagree.
6. **High-Density Fintech Workspace (Light + Dark)** — Crisp surfaces, `1px` hairline borders, compact tables, minimal chrome, strict `tabular-nums` + `white-space: nowrap` currency cells, and full dark-theme parity (`:root[data-theme="dark"]`).

---

## 2. Information Architecture — Finance (8 Tabs → 6 Views)

| # | New View | Absorbs / Replaces | Primary Question Answered |
|---|---|---|---|
| **1** | **Overview** | `Dashboard` + compact `Goals` & upcoming cash-flow pulse | *"How are we doing — net worth (with confidence/gaps), cash flow, spending & income mix, goals?"* |
| **2** | **Review Queue** | `Bank Ledger` (reconciliation workflow) | *"What needs sorting right now, and how do I clear 10–50 identical rows, ATMs, or transfer chains fast?"* |
| **3** | **Statements** | `IOUs & Groups` + `Entries` + Account Passbook | *"Show me the complete running-balance passbook for any Account, Person, Company, or Trip."* |
| **4** | **Insights** | `Reports` + **`Multi-D Matrix`** + `Cash-Flow Forecast` | *"Where did money go/come from, how is wealth distributed across any 2 dimensions, and what's maturing next?"* |
| **5** | **Accounts & Check-ins** | `Accounts & Check-ins` (`By Bank / Relationship` \| `All Cards`) | *"Which accounts exist, who owns each, which checkpoints are PDF-verified vs unverified, and which months are missing?"* |
| **6** | **Setup** | Top-right action buttons (`Categories`, `Tag Groups`, `Import`, backups) | *"Import statements/reference CSVs, run category taxonomy cleanup, manage rules/templates, settings & backups."* |

### Sub-Tab Structure

- **`Statements` (3 sub-tabs):**
  1. **`Accounts`** — Every ledger account (`ICICI · Jignesh`, `Axis · Priyanka`, `Yes Bank · Jignesh`, `IndusInd · Priyanka`, `SBI · Jignesh`, `Cash · Household`, etc.) → click for checkpoint-anchored running-balance passbook + inline **`PDF-verified` / `Unverified`** checkpoint marker rows + `Export CSV`. For `Cash · Household`, explicitly display whether the balance comes from a **Cash checkpoint** vs **ATM inflow − recorded outflows**.
  2. **`People & Companies`** — Every person/company with live net balance (`Tech Extensor PVT LTD`, `Dad`, `Mom`, `Priyanka`, etc.) → click for chronological running-balance statement + date-range filter + **`+ Log Cash Repayment / Receipt`** + `Settle Up` + `Export CSV`.
  3. **`Trips & Events`** — Every Group (`Sikkim Trip`, `Kerala Tour`, etc.) → click for itemized history, total cost, and **per-person share breakdown** (`Household` share vs `Lent`/`Borrowed` per person).

- **`Insights` (3 sub-tabs):**
  1. **`Spending & Income`** — Full category, subcategory, need-tier, tag (`Channel`, `Platform`, `Asset`, `Context`), account, owner, and group reports with `Unknown: Shown / Hidden` toggle, sort by `₹` or visit count (`Nx · avg`), searchable drill-down (including `note`), and CSV export.
  2. **`Portfolio Matrix` (`Multi-D Matrix`)** — Promoted out of `Accounts & Check-ins`! Pivots **`Accounts + Holdings` / `Accounts Only` / `Holdings Only`** across `Platform`, `Provider`, `Asset Class`, `Purpose`, `Liquidity`, `Horizon`, and **`Owner`** (new filter!). Fixes the multi-item cell click bug (see §4) and adds **`₹` | `%` toggle** + **`Export CSV`**.
  3. **`Cash-Flow Forecast`** — 6 / 12 / 24-month / all-future projections for Interest/Coupons, Maturing Principals (Compound & Simple), and `P2-11` scheduled predictions (auto-matched against actual transactions).

- **`Setup` (grouped cards):**
  - `Import CSV / PDF` (parallel OCR worker pool `P2-12` + `manual ↔ PDF/CSV` fuzzy matcher `P2-10`)
  - `Reference Match Overlay` (read-only `Cashew` / `AndroMoney` CSV hint layer — see §3)
  - `Categories & Subcategories` (usage count + total `₹` + **Merge / Move All Splits** powered by `propagateCategoryRename()`)
  - `Tag Groups` (quick tags for vehicles, wash/service/consumable, meals, platforms, context)
  - `Sheet Settings, Drive Backup & JSON Restore` (full 14-tab backup + Apps Script nightly backup)

- **`Entities` (`#people`, top-level peer unchanged):**
  - Keeps `People`, `Institutions`, `Relationships (CIF)`, `Assets & Holdings` (with `P1-7` FIFO tax lots / STCG / LTCG), `Inventory & Warranties`, `Notices`, `Places`, 5-generation Relationship Tree, and `⚙ Blueprints` editor.
  - Gains a clean **`Statement →`** link to jump straight into `Finance → Statements → People & Companies`.

---

## 3. Plain Household Language Dictionary

Internal Google Sheet values stay **100% unchanged**; only rendered UI labels change via a single `UI_LABELS` helper:

| Internal Value | New UI Label | Plain Meaning |
|---|---|---|
| `unsplit` | **Needs sorting** | Not categorized yet |
| `split` | **Sorted** | Fully categorized / reconciled |
| `partial` | **Partially sorted** | Remainder left to assign |
| `ignored` / `transfer` / `xfer` | **Moved between accounts** | Internal transfer (excluded from spend/income) |
| `receivable` | **Lent / Paid for them** | They owe you (`+`) |
| `payable` | **Borrowed** | You owe them (`−`) |
| `reimbursement` | **Owed back to me** | Paid on behalf of employer/person (`−` / offset) |
| `iou_repayment` | **Paid back** | You repaid what you owed (`+`) |
| `iou_received` | **Got back** | They repaid what they owed (`−`) |
| `IOUs Only` / `All Splits` | **Balance items** / **All history** | Statement drawer filter |
| `self` | **Household** | Joint household spend/income |

---

## 4. Known Bugs Found During Code Review (Fixed in UX v2)

| # | Bug Location | Actual Problem Today | UX v2 Fix |
|---|---|---|---|
| **B1** | `app.js:2708` (`Multi-D Matrix`) | Clicking a matrix cell with **multiple items** (`"5 items"`) only opens `cell.accs[0]` and hides the other 4 | Open a **Cell Detail drawer** listing every account/holding in that cell (each clickable to edit/open its Statement) |
| **B2** | `app.js:2655–2687` (`Multi-D Matrix`) | Has `Purpose`, `Liquidity`, `Horizon` filters, **no `Owner` filter**, no `%` share toggle, no CSV export | Add global **`Owner` filter pill**, **`₹` / `%` toggle**, and **`Export CSV`** |
| **B3** | `app.js:3069` (`Entries` search) | Searches `title`, `category`, `subcategory`, `person`, `tags` — **omits `note`**, so `"MSBD"`, `"birthday"`, `"Udaipur"`, `"SANAND"` return nothing | Include `s.note` and parent `raw_description` in search; add **Date range**, **Account**, and **Group** filters |
| **B4** | `app.js:4200–4208` (`openPersonDetailDrawer`) | Renders **`Linked Accounts`** and **`Finance Summary`** **twice** in the same drawer | Remove duplicate block; replace with single clean summary + `Statement →` button |
| **B5** | `styles.css:129` (`.stat-card b`) | Negative figures like **`-₹11,73,110.25`** wrap the `-` sign onto its own line in the Statement drawer | Apply `white-space: nowrap; font-variant-numeric: tabular-nums; font-size: clamp(16px, 1.8vw, 22px);` across all KPI & currency cells |
| **B6** | `app.js:2575` (`Accounts` & `Ledger`) | Account owner is hidden in Ledger, Statements, Transfer suggestions, and Categorize drawer (caused missing `Axis · Priyanka`) | Route every account display string through **`formatAccountWithOwner(acc)`** |
| **B7** | `BalanceCheckpoints` UI | No visual distinction between **`[PDF-verified]`** vs **`[Cashew note — unverified]`** checkpoints, and **missing statement month gaps** aren't surfaced | Add `parseCheckpointProvenance(note)` badges + `computeMissingStatementMonths(txns)` inside `Accounts & Check-ins` & `Statements → Accounts` |
| **B8** | `app.js:2960` (`Transfer Suggestions`) | Strictly detects **2-leg pairs (`A → B`)**, misses 3-leg chains (`Yes → IndusInd → Axis`) and OCR-truncated ATM rows (`BRA NCH SANAND`) | Add `detectTransferChains()` grouping same-day/same-amount 2+ leg chains + `"ATM → Cash"` pattern rule |

---

## 5. Real-Action Audit (`S180–S181`) — Closing Every Practical Gap

| Real Action Performed in S180–S181 | How UX v2 Makes It Faster & Safer |
|---|---|
| Bulk merchant batches (`Milk` 43, `Electricity` 16, `Water` 16, `Fuel` 50, `Cigarette` 403, `Eating Out` 156, `Delivery` 56) | **`Review Queue` defaults to Grouped Batch Cards** (building on existing `ledgerGroupBy` + `Categorize Selected`!) with one-click `Categorize All (N)`, `Mark Moved`, and quick tag pills |
| Checking **`Tech Extensor PVT LTD`** running balance across bank + cash | **`Statements → People & Companies`** with live net, chronological running bal, date filter, `+ Log Cash Repayment`, and `Export CSV` |
| Distinguishing **`Axis · Priyanka`** & **`IndusInd · Priyanka`** from **`ICICI · Jignesh`** / **`Yes · Jignesh`** / **`SBI · Jignesh`** | **`formatAccountWithOwner()`** everywhere + one-click **Owner filter pill** (`All` · `Jignesh` · `Priyanka` · `Household`) |
| Auditing checkpoints & missing months (`Axis` 35m, `IndusInd` `2024-09`, `SBI` 9m, `Cash` 13 checkpoints) | Provenance badges + missing-month gap list in `Accounts & Check-ins` + inline markers in `Statements → Accounts` |
| Multi-person trip accounting (`Sikkim Trip` 52 ICICI rows, `Kerala Tour` 1/4 self + 3/4 Mom/Dad/Niece) | **`Statements → Trips & Events`** per-person breakdown + **1-click Split Presets** (*Equal N-way*, *1/4 Self + 3/4 Borrowed/Lent*) |
| Splitting salary (`Base`, `Bonus`, `Arrears`, `Performance Incentive`, `Leave Encashment`, `Reimbursement`) | **1-click *Salary Breakdown* preset** inside Categorize Drawer |
| Matching bank rows against **`Cashew` / `AndroMoney`** exports (±2d, exact amount) | **Read-only Reference Match Overlay** in `Setup` / `Review Queue` (keeps hints in browser memory / IDB; never writes duplicate bank rows) |
| ATM withdrawals + cash repayments (incl. OCR `BRA NCH SANAND`) | Quick **`"ATM → Cash"` batch rule** in `Review Queue` + **`+ Log Cash Repayment / Receipt`** inside `Statements → People & Companies` |
| 3-leg transfer chains (`Yes Bank → IndusInd → Axis`) | **`detectTransferChains()`** groups same-date/same-amount chains together for one-shot review |
| Vehicle & sub-type tagging (`Activa`, `SP 125`, `Wagon R`, `car-wash`, `service`, `consumable`) | Clickable **Quick Tag Pills** on batch cards and Categorize Drawer |
| Fixing/re-tagging sorted rows (`Power Bank → Sikkim Trip`, `MSBD Foods` note) | **`note` + amount search** and click-to-edit inside `Statements` & `Insights` drill-downs |
| Household **Category & Subcategory taxonomy review** | Usage counts + total `₹` + **Merge / Move All Splits** in `Setup → Categories` |
| Broker / Demat bulk items (`Zerodha` 158 JEs, 8 IPOs, 4 Bonds) | Quick chips separating **`Bank Charges`**, **`Late Fees & Penalties`**, and **`Investment & Brokerage Fees`** |

---

## 6. Performance, Rate-Limit & Safety Guardrails

At **`8,655+` `BankTransactions`** and **`1,661+` `ExpenseSplits`**, UX v2 must stay snappy and Sheets-safe:

1. **Per-Render Index (`buildViewIndexes()`):** Compute `accById`, `txnById`, `splitsByTxnId`, `splitsByPerson`, `splitsByGroup`, `personById`, and `activeAccs` **once per render** instead of repeated `.filter()` / `Object.fromEntries()` inside card loops.
2. **Sheets API 429 Safety:** Batch multi-row edits (`updateBankTransactionsBatch` / `restoreSplitsBatch` style) and use `reloadTabs()` partial refreshes — never issue N sequential `PUT` calls in a loop.
3. **Pure, Unit-Tested Domain Helpers** (added to `domain/` or exported for `tests/pbos.test.mjs`):
   - `formatAccountWithOwner(acc)`
   - `uiOwnerLabel(code)` / `uiStatusLabel(code)`
   - `computeMissingStatementMonths(txnsForAcc, asOfDate)`
   - `parseCheckpointProvenance(note)` → `"verified" | "unverified" | "manual"`
   - `detectTransferChains(pendingTxns, dismissedData)`
   - `computePeriodMetrics(splits, txns, bounds, owner, includeUnknown)` *(shared by `Overview` & `Insights`)*
   - `buildEntityStatementRows(...)` *(extracted from `app.js`)*
4. **Preserve All Existing Safety Guards:** 8s Undo toast (`P2-3`), `findDuplicateAccount`, `applyAccountMerge`, `findPersonReferences`, `propagatePersonRename`, `propagateCategoryRename`, memory-only OAuth token, CSP meta tag, `safeUrl()`, and `esc()`.

---

## 7. High-Density Fintech Visual System (Light + Dark Tokens)

| Token | Light Mode (Fintech Crisp) | Dark Mode (Matched High-Density) |
|---|---|---|
| `--bg` | `#F6F7F8` (neutral canvas) | `#0F1211` |
| `--surface` | `#FFFFFF` (flat crisp cards) | `#171B19` |
| `--surface-2` | `#EEF0F2` | `#1F2522` |
| `--rule` | `#E3E6EA` (`1px` hairline) | `#2A312D` |
| `--accent` | `#234F43` (forest-green brand) | `#7CB39F` |
| `--shadow` | `0 1px 2px rgba(15, 23, 20, 0.04)` (minimal) | `0 1px 3px rgba(0, 0, 0, 0.35)` |

- **Typography:** `IBM Plex Sans` (`13px` dense tables, tighter `line-height: 1.35`, `10px 12px` → `7px 10px` cell padding); `IBM Plex Mono` (`font-variant-numeric: tabular-nums; white-space: nowrap;`) on **every currency figure, delta, balance, and KPI card**.
- **KPI cards:** `font-size: clamp(16px, 1.8vw, 22px); white-space: nowrap;` so `-₹11,73,110.25` never breaks across lines.
- **Responsive:** Keep `2×2` mobile KPI grid, scrollable wide tables with sticky first column on small viewports, and clean 5-slot mobile bottom bar.

---

## 8. Explicitly Deferred (Not Bundled Into UX v2)

Keep the branch shippable and crisp — these stay optional post-v2 items:
- **`P2-3` Entity Soft-Delete / Trash view** (8s Undo on txn delete already works).
- **`P2-4` Recurring / SIP Template manager UI** (`domain/extras.js` helper ready).
- **`P2-5` Multi-currency FX picker UI** (`domain/extras.js` helper ready).
- **`P2-7` Step-by-step legacy account mapping wizard** (banner stays in `Overview` / `Accounts`).
- **`P3-3` Vendored offline `pdf.js`** (separate asset bundling task).
- **ID-based FK migration (`V2` Sheet schema)** — out of scope; Sheet stays 100% backward-compatible.

### Splitwise Import Model (Ready for When Export Arrives — Actual Budget / YNAB Pattern)
- **Never** mix raw Splitwise CSV rows directly into bank checking accounts (breaks exact `₹0.00` bank checkpoint reconciliation).
- Model **`Splitwise`** as a dedicated **virtual tracking account** (`type: "wallet"` / `"platform"`, excluded from bank checkpoint drift alerts).
- Stage incoming Splitwise rows as **`Needs sorting`** showing **Total Bill vs Household Share** side by side.
- Treat `"Settle Up"` payments as a **Transfer** (`Splitwise` ↔ Bank / Cash) and log penny/rounding differences via an auditable adjustment row instead of editing past bank rows.

---

## 9. Delivery Branch & Acceptance Criteria

1. **Branch:** Create **`ux-v2`** off `main` (`a4002db`); keep `main` untouched and `GEMINI.md` untracked.
2. **Build Order on `ux-v2`:**
   - **Step 1:** Shared pure helpers + `buildViewIndexes()` + `UI_LABELS` + `formatAccountWithOwner()` + unit tests.
   - **Step 2:** 6-view Finance nav + global Owner pill + `Overview` (preserving all `v78`–`v87` cards + compact Goals/Predictions).
   - **Step 3:** `Statements` (`Accounts` | `People & Companies` | `Trips & Events`) + `+ Log Cash Repayment` + B3/B4/B5/B7 fixes.
   - **Step 4:** `Insights` (`Spending & Income` | `Portfolio Matrix` w/ B1/B2 fixes | `Cash-Flow Forecast`).
   - **Step 5:** `Review Queue` (grouped batch default, `detectTransferChains`, `"ATM → Cash"` rule, Reference Match Overlay, Split Presets, quick tag/fee chips).
   - **Step 6:** `Accounts & Check-ins` (provenance badges + missing-month gaps) + `Setup` (Category merge/move tool).
   - **Step 7:** High-density fintech CSS polish (`styles.css`, light + dark + mobile) + `scripts/bump-version.mjs`.
3. **Verification Gate Before Merging to `main`:**
   - `node --check` passes on all JS files.
   - `node --test tests/pbos.test.mjs` passes (expanded with tests for all new pure helpers).
   - Live browser walkthrough in **Demo Mode** across all 6 Finance views, `Entities`, Light & Dark themes, and mobile width (`390px`) — zero wrapped minus signs, zero console errors, zero duplicate drawer blocks.
   - Read-only check against live Sheet counts confirms exact parity (`Net Worth`, `Unknown`, `Tech Extensor PVT LTD` running balance, `Multi-D Matrix` grand total).
