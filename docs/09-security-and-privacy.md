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
| SEC-01 | High | **OAuth access token stored in `localStorage`** (`pbos_google_token`), surviving tab closes and readable by any XSS payload | `adapters/google_sheets.js:53` | Keep token in memory only (or `sessionStorage` max); rely on silent GSI re-auth on reload |
| SEC-02 | Medium | **No Subresource Integrity (SRI) on `pdf.js` CDN** dynamic import (and `gsi/client` / Fonts lack CSP) | `app.js:138–139`, `index.html:10,12` | Vendor `pdf.js` locally in `vendor/` (also enables offline PDF import) or add SRI + strict `Content-Security-Policy` meta tag |
| SEC-03 | Medium | **`esc()` does not escape single quotes (`'`)** — safe only while HTML attributes use double quotes | `app.js:93–95` | Add `"'": "&#39;"` to `esc()` and audit all `onclick`/`href`/`javascript:` interpolations |
| SEC-04 | Medium | **Personal-specific items in public demo seed & default OAuth Client ID** (`local_demo.js` contains personal-sounding task titles/names; `app.js:11` hardcodes owner's Google OAuth Client ID) | `local_demo.js:58–86`, `app.js:11` | Replace demo seed tasks/names with generic fictional examples; document Client ID as configurable (`localStorage` / Setup prompt) |
| SEC-05 | Low | **Unbounded `drive_url` / `website` hrefs** — user-entered URLs should be validated to `http:` / `https:` / safe data URLs before rendering `<a href>` | `app.js` (entity/attachment rendering) | Add a `safeUrl(u)` helper rejecting `javascript:` / `vbscript:` schemes |
| SEC-06 | Low | **Demo attachments stored as truncated data URLs** in `localStorage` | `local_demo.js:600` | Warn user on >45 KB in Demo Mode or store in IndexedDB |
| SEC-07 | Low | **PDF statement passwords cached in memory during multi-file import** | `app.js` (importer) | Clear password variable explicitly when drawer closes |
| SEC-08 | Info | **No automated secret/PII pre-commit check** | Repo root | Add a lightweight gitleaks / regex check if contributors or frequent AI edits touch the public repo |

## 4. Public Repository Hygiene Rules
Never commit:
- Google Sheet IDs, Drive Folder IDs, or backup JSON exports
- Real bank account numbers, Customer IDs/CIFs, IFSCs tied to accounts, PAN/GSTIN, UPI IDs, phones, emails
- Real employer/family/contact names, balances, salaries, or transaction descriptions
