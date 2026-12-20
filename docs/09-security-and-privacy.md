# 09 — Security & Privacy Assessment

## 1. Threat Model & Trust Boundaries
- **Public surface:** GitHub repository + GitHub Pages static bundle (readable by anyone).
- **Private surface:** User's Google Account, `PersonalBrainOS` Sheet, `PersonalBrainOS_Attachments` and `PersonalBrainOS_Backups` Drive folders (`drive.file` scope — app can **only** access files it created/opened, not arbitrary Drive files).
- **Browser storage:** `localStorage` holds app state (Demo Mode), preferences, and Google OAuth access token.

## 2. Controls Already Working Well
- **Least-privilege OAuth scope:** Uses `https://www.googleapis.com/auth/drive.file` rather than full `drive` or `spreadsheets` scope.
- **Spreadsheet formula injection protection:** All Google Sheets writes use `valueInputOption=RAW`, storing leading `=`, `+`, `-`, `@` literally instead of evaluating formulas.
- **Extensive HTML escaping:** `esc()` is called **548 times** across `app.js` (`21` `.innerHTML` assignments).
- **Client-side PDF parsing:** Bank statement PDFs and passwords are parsed in memory inside the browser — never uploaded to a third-party server.
- **Sign Out & Revoke:** `GoogleSheetsAdapter.signOut()` revokes the OAuth token via GSI and clears cached Drive/Sheet IDs.
- **No secrets in repo:** No API keys, OAuth client secrets, or `.env` files are committed.

## 3. Security & Privacy Gaps

| ID | Severity | Finding | Location | Recommended Fix |
|---|---|---|---|---|
| SEC-01 | ~~High~~ **Fixed (`?v=65`)** | **OAuth access token kept in memory only** (`localStorage` keys purged on init & sign-out) | `adapters/google_sheets.js` | Done |
| SEC-02 | Medium *(CSP done)* | **`Content-Security-Policy` meta tag added**; `pdf.js` still loaded from `cdnjs` without SRI/offline vendor | `index.html`, `app.js` | Vendor `pdf.js` locally in `vendor/` alongside Service Worker (P2-1) |
| SEC-03 | ~~Medium~~ **Fixed (`?v=65`)** | **`esc()` escapes single quotes (`'`)** | `app.js` | Done |
| SEC-04 | ~~Medium~~ **Fixed (`?v=65`)** | **Generic fictional demo seed**; `DEFAULT_GOOGLE_CLIENT_ID` documented as public SPA origin ID | `local_demo.js`, `app.js` | Done |
| SEC-05 | ~~Low~~ **Fixed (`?v=65`)** | **`safeUrl()` blocks unsafe schemes** (`javascript:`, `vbscript:`, `data:text/html`, `data:image/svg+xml`) on portal & attachment links | `app.js` | Done |
| SEC-06 | Low | **Demo attachments stored as truncated data URLs** in `localStorage` | `local_demo.js:600` | Warn user on >45 KB in Demo Mode or store in IndexedDB |
| SEC-07 | Low | **PDF statement passwords cached in memory during multi-file import** | `app.js` (importer) | Clear password variable explicitly when drawer closes |
| SEC-08 | Info | **No automated secret/PII pre-commit check** | Repo root | Add a lightweight gitleaks / regex check if contributors or frequent AI edits touch the public repo |

## 4. Public Repository Hygiene Rules
Never commit:
- Google Sheet IDs, Drive Folder IDs, or backup JSON exports
- Real bank account numbers, Customer IDs/CIFs, IFSCs tied to accounts, PAN/GSTIN, UPI IDs, phones, emails
- Real employer/family/contact names, balances, salaries, or transaction descriptions
