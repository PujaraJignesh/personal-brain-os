# 08 — Operations, Deployment & Migrations Runbook

## 1. Local Development & Preview
```powershell
cd C:\JData\Personal\personal_brain_os
python -m http.server 8765
```
Open `http://127.0.0.1:8765`. Boots in **Local Demo Mode** (`localStorage` prefix `pbos_v1_`).

## 2. Deployment (GitHub Pages)
- Static files served directly from the `main` branch (`no build step`).
- **Pre-push checklist:**
  1. Bump `?v=N` cache-bust string across **all 5 locations**:
     - `index.html`: `./styles.css?v=N` and `./app.js?v=N`
     - `app.js`: imports for `storage.js`, `local_demo.js`, and `google_sheets.js`
  2. Run syntax checks: `node --check` on `adapters/storage.js`, `adapters/local_demo.js`, `adapters/google_sheets.js`, `app.js`.
  3. Confirm no secrets, personal IDs, or real financial figures in `git diff`.
  4. Push to `origin/main` using the repository owner's GitHub account.
  5. Hard-refresh the deployed browser tab (`Ctrl+Shift+R`) and verify `Storage` status + version query string in DevTools Network tab.

> **Ops gap:** No GitHub Actions CI, no automated `?v=` bump script, no automated tests before push.

## 3. Backup & Disaster Recovery
| Layer | Mechanism | Cadence / Retention | Known Gaps |
|---|---|---|---|
| Local JSON Export | **Setup → Download Full JSON** (14 tabs) | Manual (+ 7-day System Task reminder) | Restore drops `attachments`, regenerates IDs, dedups txns without `account_id` (Gap P0-2) |
| 1-Click Drive JSON | Saves to `PersonalBrainOS_Backups` folder | Manual | Same restore caveat above |
| Nightly Apps Script | Copies live Google Sheet daily at ~2 AM | Auto (keeps last 30 copies) | User must paste/authorize script once via `Extensions → Apps Script` |

**Recovery procedure (if a tab is accidentally cleared/corrupted):**
1. Stop writing from any open browser tab.
2. Open Google Drive → `PersonalBrainOS_Backups` → most recent `PersonalBrainOS_AutoBackup_YYYY-MM-DD`.
3. Copy the intact tab back into `PersonalBrainOS` (or restore from Google Sheets **File → Version history** first — faster and preserves sheet IDs!).
4. Hard-refresh the app and verify row counts + checkpoint balances.

## 4. Safe Live-Sheet Migration Runbook
Use this sequence whenever `HEADERS` or seed catalogs change:
1. **Verify backup exists:** Confirm a same-day `PersonalBrainOS_AutoBackup_*` spreadsheet or export a fresh snapshot.
2. **Read-only pre-audit:** Capture all tabs; verify row counts, column count (`gridProperties.columnCount`), existing header prefix match, duplicate IDs/names, and orphan FKs.
3. **Additive schema first:**
   - Add missing tabs (`EntityBlueprints`, etc.).
   - Expand `columnCount` (`appendDimension`) whenever `HEADERS[tab].length > gridProperties.columnCount` (e.g., `Accounts` 26 → 29).
   - Write new Row 1 headers (never reorder/delete existing columns in place).
4. **Seed idempotently:** Add only missing blueprints/institutions/tag groups (match by ID and lowercase name).
5. **Re-parent before delete:** Always rewrite child foreign keys (`Categories.parent_id`, `applyAccountMerge`) and verify before deleting any duplicate row.
6. **Post-audit:** Re-read all tabs and assert exact header equality, 0 duplicates, 0 orphan FKs, and unchanged transaction/checkpoint totals.

## 5. Known Operational Issues
- **Non-atomic `_overwriteTab`:** If the browser loses connectivity between `:clear` and `PUT`, the tab is left empty (mitigated by Google Sheets Version History + daily backups; fix tracked in Gap P0-3).
- **Manual OAuth Client ID default:** `app.js` ships a default `DEFAULT_GOOGLE_CLIENT_ID` configured for the owner's GitHub Pages origin; other forks must supply their own Google Cloud OAuth Client ID.
- **No error telemetry / offline queue:** Failed API writes show a transient toast and are not retried automatically.
- **No Service Worker (`sw.js`):** App cannot load assets or run offline despite having `manifest.json`.
