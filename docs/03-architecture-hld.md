# 03 — High-Level Design (HLD) & Architecture

## 1. System Context

Personal Brain OS is a **pure static Single-Page Application (SPA)** with zero custom backend server. All business logic, parsing, reconciliation, charting, and calendar export run in the user's browser.

```mermaid
flowchart LR
    U["User (Desktop / Mobile Browser)"] --> SPA["Static PWA\nindex.html + styles.css + app.js"]
    SPA --> AD{"StorageAdapter\nInterface"}
    AD -->|"Demo Mode"| LS["Browser localStorage\n(LocalDemoAdapter)"]
    AD -->|"Google Mode"| GS["GoogleSheetsAdapter"]
    GS -->|"OAuth2 drive.file"| SH["Google Sheets API v4\n(14-Tab Database)"]
    GS -->|"OAuth2 drive.file"| DR["Google Drive API v3\n(Attachments & Backups)"]
    SPA -.->|"Dynamic ESM import"| PDF["cdnjs: pdf.js 4.2.67\n(Client-side PDF parser)"]
    SPA -.->|"Outbound link"| GC["Google Calendar Web\n(+ local .ics download)"]
    AS["User Apps Script\n(Nightly 2 AM Copy)"] -.-> SH
    AS -.-> DR
```

## 2. Repository Module Layout

| File | Size / Scale | Responsibility |
|---|---|---|
| `index.html` | ~100 lines | App shell, sidebar/mobile nav, drawer, command palette, Google GSI loader, `?v=N` cache-bust |
| `styles.css` | ~10.8 KB | Theme tokens, light/dark modes, responsive grid/drawer/table styles |
| `manifest.json` | 17 lines | PWA web app manifest (standalone display, icon) |
| `sw.js` | ~55 lines | Offline app-shell Service Worker (`pbos-shell-v66`, never caches external APIs) |
| `icon.svg` | 367 B | Maskable SVG icon |
| `app.js` | ~6,650 lines | UI, state store, routing, SVG charts, drawers (`reloadTabs()` for partial refreshes) |
| `domain/notices.js` | ~180 lines | Pure date math, cycle advance, 45-day notices, Google Cal URL & RFC-5545 `.ics` |
| `domain/holdings.js` | ~180 lines | Pure investment holding stats + FIFO tax-lot engine (`STCG`/`LTCG` >365d) |
| `domain/importers.js` | ~260 lines | Pure CSV & PDF bank statement parsing helpers |
| `scripts/bump-version.mjs` | ~35 lines | Atomic `?v=N` version bumper across `index.html`, `app.js`, `sw.js` |
| `adapters/storage.js` | ~548 lines | Shared schema (`TABS`, `HEADERS`), defaults (`DEFAULT_*`), entity/account helpers, duplicate detection, merge engine |
| `adapters/local_demo.js` | ~668 lines | Browser `localStorage` implementation (`pbos_v1_*`) |
| `adapters/google_sheets.js` | ~845 lines | Google Sheets v4 + Drive v3 implementation (`PersonalBrainOS` sheet) |

> **Architectural warning:** `app.js` holds 127 top-level functions in one file (including 1 duplicate shadowed `renderPeople` and 1 duplicate `openEditAccountDrawer`). Splitting into `ui/`, `domain/`, and `importers/` modules is tracked in [10-gap-analysis-and-roadmap.md](10-gap-analysis-and-roadmap.md).

## 3. Runtime State & Data Flow
1. **Bootstrap:** `initAdapter()` selects `LocalDemoAdapter` or `GoogleSheetsAdapter` from `localStorage.pbos_mode`.
2. **Hydration:** `loadAll()` fetches all 14 tabs into an in-memory `state` object (`state.inbox`, `state.tasks`, `state.accounts`, `state.txns`, `state.splits`, `state.people`, `state.groups`, `state.categories`, `state.tagGroups`, `state.checkpoints`, `state.attachments`, `state.meta`, `state.goals`, `state.blueprints`).
3. **Mutation pattern:** User action → `state.adapter.<write>()` → full `loadAll()` re-fetch → full DOM re-render of active route.
   - *Trade-off:* Simple consistency (no stale local caches), **but** every single edit triggers full 14-tab reads over the Sheets API.
4. **Routing:** Client-side hash/state routing across 5 routes (`focus`, `inbox`, `tasks`, `finance`, `people` [labeled *Entities*]).

## 4. Storage Adapter Contract & Parity Matrix

Both adapters implement **58 common methods** across 14 tabs:

| Group | Methods |
|---|---|
| Lifecycle & Maintenance | `init`, `deduplicate`, `seedBlueprintsAndCatalog`, `seedDefaultCategories` |
| Inbox | `listInbox`, `addInbox`, `updateInboxStatus` |
| Tasks | `listTasks`, `addTask`, `updateTask` |
| Accounts | `listAccounts`, `addAccount`, `updateAccount`, `mergeAccount`, `deleteAccount` |
| Bank Transactions | `listBankTransactions`, `addBankTransaction`, `addBankTransactionsBatch`, `updateBankTransaction`, `updateBankTransactionsBatch`, `deleteBankTransaction`, `deleteBankTransactionsBatch`, `addTransfer` |
| Expense Splits | `listExpenseSplits`, `saveTransactionSplits`, `restoreSplitsBatch`, `settlePerson` |
| People / Entities | `listPeople`, `addPerson`, `addPeopleBatch`, `updatePerson`, `deletePerson` |
| Blueprints | `listBlueprints`, `addBlueprint`, `updateBlueprint`, `deleteBlueprint` |
| Reference Data | `listGroups`/`addGroup`/`updateGroup`, `listTagGroups`/`addTagGroup`/`updateTagGroup`, `listCategories`/`addCategory`/`updateCategory` |
| Checkpoints & Goals | `listCheckpoints`/`addCheckpoint`/`updateCheckpoint`/`deleteCheckpoint`, `listGoals`/`addGoal`/`updateGoal`/`deleteGoal` |
| Attachments & Meta | `listAttachments`, `uploadAttachment`, `addAttachmentRecord`, `listMeta`, `setMeta` |

### Known Parity Drift (`LocalDemoAdapter` vs `GoogleSheetsAdapter`)

| Method / Behavior | `LocalDemoAdapter` | `GoogleSheetsAdapter` | Impact |
|---|---|---|---|
| `resetDemo()` | Present | Absent | Expected (guarded in UI) |
| `backupJsonToDrive()`, `signOut()` | Absent | Present | Expected (guarded in UI) |
| `settlePerson(name, accId)` | Unified signature; includes `reimbursement` (`?v=64`) | Unified signature; includes `reimbursement` (`?v=64`) | Aligned |
| Numeric coercion (`NUM_COLS` / `OPTIONAL_NUM_COLS`) | Preserves JS numbers | Coerces required (`amount`, `opening_balance`, `credit_limit`, `recorded_balance`, `target_amount`, `target_pct`) & optional numeric cols (`?v=65`) | Aligned |
| `addTransfer` / `addBankTransactionsBatch` `updated_at` | Populated (`?v=65`) | Populated | Aligned |
| `uploadAttachment` | Throws clear error >~45 KB (`?v=66`) | Uploads full file to Drive | Explicit Demo guard |
| `seedIfEmpty` categories | Uses canonical `DEFAULT_CATEGORIES` (`?v=65`) | Uses `DEFAULT_CATEGORIES` | Aligned |

## 5. External Dependencies & Integrations
- **Google Identity Services (`https://accounts.google.com/gsi/client`)**: Browser OAuth 2.0 implicit token client, scope `https://www.googleapis.com/auth/drive.file`.
- **Google Sheets API v4 & Drive API v3**: Direct client `fetch` with `Bearer` token.
- **Google Fonts**: `Bricolage Grotesque`, `IBM Plex Mono`, `IBM Plex Sans`.
- **pdf.js (`4.2.67`) via `cdnjs.cloudflare.com`**: Dynamically imported only when opening the PDF importer.
- **Google Calendar**: Outbound `https://calendar.google.com/calendar/render?...` URL (no Calendar API scope required).

## 6. Scale & Performance Ceilings
| Bottleneck | Limit / Behavior | Source |
|---|---|---|
| Full-tab `_overwriteTab` | Every update (`updateTask`, `updateAccount`, `saveTransactionSplits`) executes `clear` + `PUT` for the **entire tab** | `google_sheets.js:248–261` |
| Read range `A2:AZ` | Fixed 52-column upper bound (`AZ`); fine today (max 29 cols), needs change if >52 cols | `google_sheets.js:211` |
| Full `loadAll()` after every write | Re-reads all 14 tabs (~14 HTTP calls per action) | `app.js:132` |
| Restore split loop | Calls `saveTransactionSplits` once per txn (O(N) full rewrites of `BankTransactions` + `ExpenseSplits`) | `app.js:6875–6880` |
| Google Sheets practical row ceiling | Browser filtering/sorting slows noticeably around ~10,000–20,000 txns (current live scale ~3k rows is comfortable) | Architectural |
| `localStorage` quota (~5 MB) | Demo mode attachments & large imports can exceed quota | `local_demo.js` |

## 7. Client-Side `localStorage` Keys
- Auth/connection: `pbos_mode`, `pbos_google_client_id`, `pbos_sheet_id`, `pbos_attach_folder_id`. *(OAuth access token is kept strictly in memory as of `?v=65`; legacy `pbos_google_token*` keys are purged.)*
- UI/flags: `pbos_theme`, `pbos_short_term_months`, `pbos_last_backup_at`, `pbos_last_backup_ms`, `pbos_dismissed_xfer`, `pbos_dismissed_xfer_pairs`, `pbos_seeded_blueprints_v1`, `pbos_synced_tg_platform`.
- Demo storage: `pbos_v1_<TabName>` + `pbos_v1_seeded`.
