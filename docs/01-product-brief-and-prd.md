# 01 — Product Brief & PRD

## 1. Problem Statement
Personal life tracking (tasks, bank statements, investments, credit cards, shared IOUs, warranties, renewals, people, places) normally fragments across 5–10 apps with rigid schemas, recurring subscription fees, and vendor lock-in.

## 2. Vision & Guiding Principles
**Personal Brain OS** is a **₹0-hosting, local-first / BYO-storage Personal Life OS** (static web app + private Google Sheet/Drive) built on four principles:

1. **Data ≠ Processing:** Raw captures (`Inbox`, `BankTransactions`) remain immutable source logs; interpretation (`Tasks`, `ExpenseSplits`) links to raw rows.
2. **Real-Life Hierarchy:** Custody (`Demat` / `Savings` / `Credit Card`) ≠ Institution (`Bank` / `Depository` / `Platform`) ≠ Relationship (`Customer ID / CIF`) ≠ Holding/Asset (`Bond` / `FD` / `MF` / `Appliance`).
3. **Configurable Entities over Rigid Forms:** Types, fields, offered services, and reminder rules live in editable `EntityBlueprints` data rather than hardcoded UI branches.
4. **Swappable Storage:** UI talks only to the storage adapter interface so V1 (Google Sheets / Browser Demo) can swap to SQLite/Postgres in V2 without rewriting UI flows.

## 3. Target User & Operating Context
- Primary user: single individual / household managing multi-bank INR finances, personal tasks, family/interaction contacts, inventory/warranties, renewals, and travel wishlists.
- Devices: desktop browser (primary analysis & statement import) + mobile browser / PWA home-screen launch (quick capture, focus dashboard, check-ins).

## 4. Non-Goals (Current V1 Scope)
- Multi-tenant SaaS, public user accounts, or paid hosted servers.
- Direct bank API / Account Aggregator / live SMS scraping (statement import is PDF/CSV).
- Real-time stock/MF market price feeds (NAV/current value is user-entered).
- Automated Indian tax filing / ITR generation (tracks TDS credits and cost basis only).
- Full offline bidirectional sync with conflict resolution.

## 5. Functional Requirements & Status

Legend: **Built** (working end-to-end) · **Partial** (exists with known gaps) · **Planned** (not implemented)

| ID | Area | Requirement | Status | Notes / Gaps |
|---|---|---|---|---|
| FR-01 | Focus | Daily command center: urgent tasks, pending inbox/txns, system reminders | Built | `renderFocus` |
| FR-02 | Focus | 45-day upcoming notices (birthdays, warranties, service due, policy renewals, card/EMI due) + Google Cal / `.ics` | Built | No in-app push notifications; manual calendar add |
| FR-03 | Inbox | Quick capture + convert to Task or Transaction | Built | Backup restore duplicates Inbox rows (see Gap P0-2) |
| FR-04 | Tasks | Table / Kanban / Domain views, pagination, snoozed system tasks | Built | No task deletion UI, subtasks, recurring tasks, or task-to-entity links |
| FR-05 | Finance | Dashboard: period & owner filter, Net Worth trend (checkpoint-anchored vs ledger), Expense pie, Saving Rate | Built | Single currency (INR); no multi-currency FX |
| FR-06 | Finance | Multi-file PDF & CSV statement import with password reuse, border detection, dedup, review table | Built | Depends on external `pdf.js` CDN (breaks offline); bank-format specific heuristics |
| FR-07 | Finance | Bank Ledger: running balance, filters, sort, Group By, bulk actions, split expand/collapse | Built | Full-tab sheet rewrites hurt latency at 3,000+ rows |
| FR-08 | Finance | Categorize / Split: self expense/income, multi-holding transfer/purchase, sale P&L, holding fee, TDS credit, IOUs | Partial | Fast-path transfer mislabels `source`; average-cost only (no FIFO lot selector) |
| FR-09 | Finance | Smart Transfer match suggestions, review, approve, reject | Built | Cross-file import dedup relies on description heuristics |
| FR-10 | Finance | IOUs (`receivable`, `payable`, `reimbursement`, `iou_repayment`, `iou_received`) & Settle Up | Partial | `settlePerson()` omits `reimbursement` in both adapters (Gap P0-4) |
| FR-11 | Finance | Accounts grouped by Bank / Customer ID Relationship + Blueprint-driven dynamic form + duplicate guard + safe merge | Partial | `applyAccountMerge` misses `payout_account_id` & `Attachments` (Gap P0-5) |
| FR-12 | Finance | Reports multi-axis breakdown + drill-down + CSV export | Built | Uncategorized PDF rows skew aggregates until categorized |
| FR-13 | Finance | Cash-Flow Forecast (6/12/24 mo, Compound/Simple interest, maturities) | Built | Manual rates/dates; no variable-rate/floating loan support |
| FR-14 | Finance | Goals & Allocation Rules (`buffer`, `income_pct`, `milestone`) | Built | Goals not auto-relinked on Entity delete |
| FR-15 | Entities | Unified Registry (`People`, `Institutions`, `Relationships`, `Holdings`, `Inventory`, `Notices`, `Places`) + Blueprint editor | Partial | Still stored inside `People` tab; dead shadowed `renderPeople` exists in `app.js` |
| FR-16 | Entities | 5-generation Relationship Tree & custom link types | Built | No visual pan/zoom graph; no cycle warning UI |
| FR-17 | Entities | Attachments stored in Google Drive (`drive.file`) | Partial | Demo truncates >60 KB; backup import ignores `attachments` |
| FR-18 | Data | Full 14-tab JSON backup & restore + 1-click Drive backup + nightly Apps Script | Partial | Restore regenerates IDs & drops `attachments` (Gap P0-2) |
| FR-19 | PWA | Installable, offline-capable mobile & desktop web app | Partial | `manifest.json` exists, but **no Service Worker (`sw.js`)** |
| FR-20 | Finance | Recurring transactions / SIP templates / bill auto-matching | Planned | Mentioned by users; not built |
| FR-21 | Ops | Multi-device conflict detection, undo/trash, audit log | Planned | Hard deletes & blind full-tab overwrites today |

## 6. Success Metrics (Personal / Product Quality)
- **Data accuracy:** Month-end checkpoint gap = ₹0.00 across reconciled bank accounts.
- **Zero duplicate accounts:** `findDuplicateAccount` blocks unintended duplicates; merge preserves 100% of linked records.
- **Capture friction:** Quick-log a task, expense split, warranty, or notice in < 30 seconds on mobile.
- **Recoverability:** Exporting JSON backup and restoring into a blank sheet produces an **identical** 14-tab database with all foreign keys intact (currently **failing** — see Gap P0-2).
