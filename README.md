# Personal Brain OS

A **zero-hosting-cost, local-first / BYO-storage Personal Cognitive OS** (Web + Mobile PWA).

- **Data ≠ Processing:** Raw captures (`Inbox`, `BankTransactions`) stay immutable; processing (`Tasks`, `ExpenseSplits`) links back to raw records.
- **Zero Cloud Cost:** Static PWA hosted free on GitHub Pages / Cloudflare Pages, backed by each user's own private Google Sheet via Google OAuth (`drive.file` scope).

## Quick Start (Local Preview / Demo Mode)

```powershell
cd C:\JData\Personal\personal_brain_os
python -m http.server 8765
```

Open `http://127.0.0.1:8765` in your browser. It boots in **Local Demo Mode** (`localStorage`) with sample Inbox, Tasks, Accounts, and a ₹2,400 Swiggy transaction ready to split.

## Connect Your Private Google Sheet (₹0)

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project.
2. Enable **Google Sheets API** and **Google Drive API**.
3. Configure **OAuth consent screen** (External → add your email as Test User while in testing).
4. Create **Credentials → OAuth client ID → Web application**:
   - Add **Authorized JavaScript origins**: `http://127.0.0.1:8765` (and your GitHub/Cloudflare Pages URL when deployed).
5. In Brain OS, click **Connect Google Sheet**, select **Google Sheets (Private OAuth)**, paste your Client ID, and click **Save & Connect**.
   - On first sign-in, Brain OS automatically creates a private `PersonalBrainOS` spreadsheet in your Google Drive with `Inbox`, `Tasks`, `Accounts`, `BankTransactions`, `ExpenseSplits`, and `Meta` tabs.

## Deploy Globally for Free (Web + Mobile PWA)

1. Push `C:\JData\Personal\personal_brain_os\` to a GitHub repository.
2. Enable **GitHub Pages** (or connect to **Cloudflare Pages**) — ₹0 hosting, HTTPS included.
3. Open the HTTPS URL on your phone → **Add to Home Screen** to install as a standalone app.
