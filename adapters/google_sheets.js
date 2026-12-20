import {
  HEADERS, DEFAULT_TAG_GROUPS, DEFAULT_CATEGORIES, DEFAULT_BLUEPRINTS,
  isIOUOwner, iouSignedAmount,
  getMissingBlueprints, getMissingInstitutions, normalizeAccountRecord, findDuplicateAccount, applyAccountMerge,
  findAccountReferences, findPersonReferences, findBlueprintReferences, unlinkDeletedTxns,
  propagatePersonRename, propagateCategoryRename,
  uid, todayISO, nowISO,
} from "./storage.js";

const SHEETS_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE_BASE = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const SPREADSHEET_NAME = "PersonalBrainOS";
const ATTACH_FOLDER_NAME = "PersonalBrainOS_Attachments";
const BACKUP_FOLDER_NAME = "PersonalBrainOS_Backups";
const SCOPE = "https://www.googleapis.com/auth/drive.file";

const NUM_COLS = new Set(["amount", "opening_balance", "credit_limit", "recorded_balance", "target_amount", "target_pct"]);
const OPTIONAL_NUM_COLS = new Set(["tds_amount", "units", "interest_rate", "duration_months", "billing_day", "due_day"]);

function rowToObj(headers, row) {
  const obj = {};
  headers.forEach((h, i) => {
    const val = row[i] ?? "";
    if (NUM_COLS.has(h)) {
      obj[h] = val === "" ? 0 : Number(val);
    } else if (OPTIONAL_NUM_COLS.has(h)) {
      obj[h] = val === "" ? "" : (Number.isFinite(Number(val)) ? Number(val) : val);
    } else {
      obj[h] = val;
    }
  });
  return obj;
}

function objToRow(headers, obj) {
  return headers.map((h) => (obj[h] === undefined || obj[h] === null ? "" : String(obj[h])));
}

function colToA1(count) {
  let n = count;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || "A";
}

export class GoogleSheetsAdapter {
  constructor(clientId) {
    this.mode = "google";
    this.clientId = clientId;
    // Keep OAuth bearer token in memory only (avoid persisting tokens in localStorage)
    localStorage.removeItem("pbos_google_token");
    localStorage.removeItem("pbos_google_token_exp");
    this.token = null;
    this.tokenExp = 0;
    this.spreadsheetId = localStorage.getItem("pbos_sheet_id") || null;
    this.attachFolderId = localStorage.getItem("pbos_attach_folder_id") || null;
  }

  async _auth() {
    if (this.token && this.tokenExp > Date.now()) return this.token;
    if (!window.google?.accounts?.oauth2) {
      const deadline = Date.now() + 4000;
      while (!window.google?.accounts?.oauth2 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    if (!window.google?.accounts?.oauth2) throw new Error("Google Identity Services script not loaded.");
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; reject(new Error("Google sign-in timed out — click Connect Google Sheet to retry.")); }
      }, 12000);
      const finish = (fn, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(val);
      };
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: SCOPE,
        callback: (resp) => {
          if (resp.error) finish(reject, new Error(resp.error));
          else {
            this.token = resp.access_token;
            const ttlMs = (Number(resp.expires_in || 3600) - 60) * 1000;
            this.tokenExp = Date.now() + ttlMs;
            finish(resolve, this.token);
          }
        },
        error_callback: (err) => {
          finish(reject, new Error(err?.type || err?.message || "Google sign-in blocked or cancelled."));
        },
      });
      client.requestAccessToken({ prompt: "" });
    });
  }

  async _fetch(url, options = {}, retried = false) {
    const token = await this._auth();
    const isForm = options.body instanceof FormData;
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(isForm ? {} : { "Content-Type": "application/json" }),
        ...(options.headers || {}),
      },
    });
    if (res.status === 401 && !retried) {
      this.token = null;
      this.tokenExp = 0;
      localStorage.removeItem("pbos_google_token");
      localStorage.removeItem("pbos_google_token_exp");
      return this._fetch(url, options, true);
    }
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Google API ${res.status}: ${errText}`);
    }
    return res.json();
  }

  async _ensureSpreadsheet() {
    if (this.spreadsheetId) {
      try {
        const meta = await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}?fields=spreadsheetId,sheets.properties(title,sheetId,gridProperties)`);
        const titles = meta.sheets.map((s) => s.properties.title);
        await this._ensureMissingTabs(titles);
        await this._syncHeaders(meta.sheets);
        return this.spreadsheetId;
      } catch {
        this.spreadsheetId = null;
        localStorage.removeItem("pbos_sheet_id");
      }
    }

    const q = encodeURIComponent(`name='${SPREADSHEET_NAME}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
    const found = await this._fetch(`${DRIVE_BASE}?q=${q}&fields=files(id,name)`);
    if (found.files && found.files.length > 0) {
      this.spreadsheetId = found.files[0].id;
      localStorage.setItem("pbos_sheet_id", this.spreadsheetId);
      const meta = await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}?fields=sheets.properties(title,sheetId,gridProperties)`);
      const titles = meta.sheets.map((s) => s.properties.title);
      await this._ensureMissingTabs(titles);
      await this._syncHeaders(meta.sheets);
      return this.spreadsheetId;
    }

    const created = await this._fetch(SHEETS_BASE, {
      method: "POST",
      body: JSON.stringify({
        properties: { title: SPREADSHEET_NAME },
        sheets: Object.keys(HEADERS).map((title) => ({
          properties: {
            title,
            gridProperties: { columnCount: Math.max(26, HEADERS[title].length) },
          },
        })),
      }),
    });
    this.spreadsheetId = created.spreadsheetId;
    localStorage.setItem("pbos_sheet_id", this.spreadsheetId);

    const data = Object.entries(HEADERS).map(([tab, cols]) => ({ range: `${tab}!A1`, values: [cols] }));
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "RAW", data }),
    });

    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/Accounts!A2:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({
        values: [
          objToRow(HEADERS.Accounts, normalizeAccountRecord({ account_id: "acc_cash", name: "Cash", type: "cash", blueprint_id: "bp_cash", owner_person: "Self" }, "acc_cash")),
        ],
      }),
    });
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/TagGroups!A2:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: DEFAULT_TAG_GROUPS.map((g) => objToRow(HEADERS.TagGroups, g)) }),
    });
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/Categories!A2:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: DEFAULT_CATEGORIES.map((c) => objToRow(HEADERS.Categories, c)) }),
    });
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/EntityBlueprints!A2:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: DEFAULT_BLUEPRINTS.map((b) => objToRow(HEADERS.EntityBlueprints, b)) }),
    });
    const insts = getMissingInstitutions([]);
    if (insts.length) {
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/People!A2:append?valueInputOption=RAW`, {
        method: "POST",
        body: JSON.stringify({ values: insts.map((p) => objToRow(HEADERS.People, p)) }),
      });
    }

    return this.spreadsheetId;
  }

  async _ensureMissingTabs(existingTitles) {
    const existing = new Set(existingTitles);
    const missing = Object.keys(HEADERS).filter((t) => !existing.has(t));
    if (missing.length === 0) return;

    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        requests: missing.map((title) => ({
          addSheet: {
            properties: {
              title,
              gridProperties: { columnCount: Math.max(26, HEADERS[title].length) },
            },
          },
        })),
      }),
    });
    const data = missing.map((tab) => ({ range: `${tab}!A1`, values: [HEADERS[tab]] }));
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "RAW", data }),
    });
    if (missing.includes("TagGroups")) {
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/TagGroups!A2:append?valueInputOption=RAW`, {
        method: "POST",
        body: JSON.stringify({ values: DEFAULT_TAG_GROUPS.map((g) => objToRow(HEADERS.TagGroups, g)) }),
      });
    }
    if (missing.includes("Categories")) {
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/Categories!A2:append?valueInputOption=RAW`, {
        method: "POST",
        body: JSON.stringify({ values: DEFAULT_CATEGORIES.map((c) => objToRow(HEADERS.Categories, c)) }),
      });
    }
    if (missing.includes("EntityBlueprints")) {
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/EntityBlueprints!A2:append?valueInputOption=RAW`, {
        method: "POST",
        body: JSON.stringify({ values: DEFAULT_BLUEPRINTS.map((b) => objToRow(HEADERS.EntityBlueprints, b)) }),
      });
    }
  }

  async _syncHeaders(sheetMetas) {
    const dimRequests = [];
    const existing = new Set();
    for (const entry of sheetMetas || []) {
      const props = typeof entry === "string" ? { title: entry } : (entry.properties || {});
      const title = props.title;
      if (!title) continue;
      existing.add(title);
      const neededCols = HEADERS[title]?.length || 0;
      const curCols = props.gridProperties?.columnCount || 0;
      if (neededCols > 0 && curCols > 0 && curCols < neededCols && props.sheetId !== undefined) {
        dimRequests.push({
          appendDimension: { sheetId: props.sheetId, dimension: "COLUMNS", length: neededCols - curCols },
        });
      }
    }
    if (dimRequests.length) {
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}:batchUpdate`, {
        method: "POST",
        body: JSON.stringify({ requests: dimRequests }),
      });
    }
    const updates = Object.entries(HEADERS)
      .filter(([tab]) => existing.has(tab))
      .map(([tab, cols]) => ({ range: `${tab}!A1`, values: [cols] }));
    if (!updates.length) return;
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "RAW", data: updates }),
    });
  }

  async init() {
    await this._auth();
    const id = await this._ensureSpreadsheet();
    return { ok: true, mode: "google", label: `Google Sheet (${id.slice(0, 6)}…)`, spreadsheetId: id };
  }

  async _readTab(tab) {
    const res = await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A2:AZ`);
    const rows = res.values || [];
    const cols = HEADERS[tab];
    return rows.map((r, i) => ({ ...rowToObj(cols, r), _rowNum: i + 2 }));
  }

  async _appendRow(tab, obj) {
    const cols = HEADERS[tab];
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A:AZ:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: [objToRow(cols, obj)] }),
    });
    return obj;
  }

  async _ensureGridCapacity(tab, minRows, minCols) {
    const meta = await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}?fields=sheets.properties(title,sheetId,gridProperties)`);
    const sheet = (meta.sheets || []).find((s) => s.properties?.title === tab);
    if (!sheet) return;
    const reqs = [];
    const curRows = sheet.properties.gridProperties?.rowCount || 0;
    const curCols = sheet.properties.gridProperties?.columnCount || 0;
    if (minRows > curRows) {
      reqs.push({ appendDimension: { sheetId: sheet.properties.sheetId, dimension: "ROWS", length: minRows - curRows } });
    }
    if (minCols > curCols) {
      reqs.push({ appendDimension: { sheetId: sheet.properties.sheetId, dimension: "COLUMNS", length: minCols - curCols } });
    }
    if (reqs.length) {
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}:batchUpdate`, {
        method: "POST",
        body: JSON.stringify({ requests: reqs }),
      });
    }
  }

  async _overwriteTab(tab, objects) {
    const cols = HEADERS[tab];
    const endCol = colToA1(cols.length);
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A1:${endCol}1?valueInputOption=RAW`, {
      method: "PUT",
      body: JSON.stringify({ values: [cols] }),
    });
    if (objects.length > 0) {
      const endRow = objects.length + 1;
      const values = objects.map((o) => objToRow(cols, o));
      const putUrl = `${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A2:${endCol}${endRow}?valueInputOption=RAW`;
      try {
        await this._fetch(putUrl, { method: "PUT", body: JSON.stringify({ values }) });
      } catch (err) {
        if (/exceeds grid limits/i.test(String(err?.message || ""))) {
          await this._ensureGridCapacity(tab, endRow, cols.length);
          await this._fetch(putUrl, { method: "PUT", body: JSON.stringify({ values }) });
        } else {
          throw err;
        }
      }
      // Clear only trailing leftover rows AFTER the new data is safely written
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A${endRow + 1}:AZ:clear`, { method: "POST", body: "{}" });
    } else {
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A2:AZ:clear`, { method: "POST", body: "{}" });
    }
  }

  async listInbox() {
    const rows = await this._readTab("Inbox");
    return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async addInbox(rawText, source = "manual", extra = {}) {
    return this._appendRow("Inbox", {
      id: extra.id || uid("inb"),
      created_at: extra.created_at || nowISO(),
      raw_text: String(rawText || "").trim(),
      source: source || "manual",
      status: extra.status || "unprocessed",
      converted_ref: extra.converted_ref || "",
    });
  }
  async updateInboxStatus(id, status, convertedRef = "") {
    const rows = await this._readTab("Inbox");
    const idx = rows.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], status, converted_ref: convertedRef };
    await this._overwriteTab("Inbox", rows);
    return rows[idx];
  }

  async listTasks() { return this._readTab("Tasks"); }
  async addTask(task) {
    const now = nowISO();
    return this._appendRow("Tasks", {
      id: task.id || uid("tsk"), title: task.title.trim(), next_action: (task.next_action || "").trim(),
      priority: task.priority || "Medium", domain: task.domain || "Personal", project: task.project || "Personal",
      status: task.status || "open", due_date: task.due_date || "",
      created_at: task.created_at || now, updated_at: task.updated_at || now,
    });
  }
  async updateTask(id, patch) {
    const rows = await this._readTab("Tasks");
    const idx = rows.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch, updated_at: nowISO() };
    await this._overwriteTab("Tasks", rows);
    return rows[idx];
  }

  async listAccounts() { return this._readTab("Accounts"); }
  async addAccount(acc) {
    const rows = await this._readTab("Accounts");
    const row = normalizeAccountRecord(acc);
    if (!acc._allowDuplicate) {
      const dup = findDuplicateAccount(rows, row);
      if (dup) throw new Error(`Account already exists: ${dup.name}`);
    }
    return this._appendRow("Accounts", row);
  }
  async updateAccount(accountId, patch) {
    const rows = await this._readTab("Accounts");
    const idx = rows.findIndex((a) => a.account_id === accountId);
    if (idx < 0) return null;
    rows[idx] = normalizeAccountRecord({ ...rows[idx], ...patch }, accountId);
    await this._overwriteTab("Accounts", rows);
    return rows[idx];
  }
  async mergeAccount(sourceAccountId, targetAccountId) {
    const [accounts, txns, splits, checkpoints, goals, people, attachments] = await Promise.all([
      this._readTab("Accounts"),
      this._readTab("BankTransactions"),
      this._readTab("ExpenseSplits"),
      this._readTab("BalanceCheckpoints"),
      this._readTab("Goals").catch(() => []),
      this._readTab("People"),
      this._readTab("Attachments").catch(() => []),
    ]);
    const res = applyAccountMerge({ accounts, txns, splits, checkpoints, goals, people, attachments }, sourceAccountId, targetAccountId);
    await this._overwriteTab("Accounts", res.accounts);
    if (res.txnsChanged) await this._overwriteTab("BankTransactions", res.txns);
    if (res.splitsChanged) await this._overwriteTab("ExpenseSplits", res.splits);
    if (res.checkpointsChanged) await this._overwriteTab("BalanceCheckpoints", res.checkpoints);
    if (res.goalsChanged) await this._overwriteTab("Goals", res.goals);
    if (res.peopleChanged) await this._overwriteTab("People", res.people);
    if (res.attachmentsChanged) await this._overwriteTab("Attachments", res.attachments);
    return res.accounts;
  }
  async deleteAccount(accountId) {
    const [accounts, txns, splits, goals, people, attachments] = await Promise.all([
      this._readTab("Accounts"),
      this._readTab("BankTransactions"),
      this._readTab("ExpenseSplits"),
      this._readTab("Goals").catch(() => []),
      this._readTab("People"),
      this._readTab("Attachments").catch(() => []),
    ]);
    const refs = findAccountReferences({ accounts, txns, splits, goals, people, attachments }, accountId);
    if (refs.length) {
      throw new Error(`Cannot delete account — still referenced by ${refs.join(", ")}. Use Merge into Another Account instead.`);
    }
    await this._overwriteTab("Accounts", accounts.filter((a) => a.account_id !== accountId));
    const cps = await this._readTab("BalanceCheckpoints");
    const cleanCps = cps.filter((c) => c.account_id !== accountId);
    if (cleanCps.length !== cps.length) await this._overwriteTab("BalanceCheckpoints", cleanCps);
  }

  async addTransfer({ date, time, from_account_id, to_account_id, amount, note, type = "transfer" }) {
    const d = date || todayISO();
    const tm = time || "";
    const amt = Number(amount);
    const label = type === "cc_payment" ? "CC Bill Payment" : "Transfer";
    const idOut = uid("txn"), idIn = uid("txn");
    return this.addBankTransactionsBatch([
      { txn_id: idOut, date: d, time: tm, account_id: from_account_id, amount: amt, direction: "debit", raw_description: `${label} out${note ? ": " + note : ""}`, source: "manual", reconcile_status: "ignored", type, transfer_ref: idIn },
      { txn_id: idIn, date: d, time: tm, account_id: to_account_id, amount: amt, direction: "credit", raw_description: `${label} in${note ? ": " + note : ""}`, source: "manual", reconcile_status: "ignored", type, transfer_ref: idOut },
    ]);
  }

  async listBankTransactions() {
    const rows = await this._readTab("BankTransactions");
    return rows.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.time || "").localeCompare(a.time || ""));
  }
  async addBankTransaction(txn) {
    return this._appendRow("BankTransactions", {
      txn_id: txn.txn_id || uid("txn"), date: txn.date || todayISO(), time: txn.time || "", account_id: txn.account_id || "",
      amount: Number(txn.amount), direction: txn.direction || "debit",
      raw_description: (txn.raw_description || "").trim(), source: txn.source || "manual",
      reconcile_status: txn.reconcile_status || "unsplit", type: txn.type || "expense",
      merchant: (txn.merchant || "").trim(), group_id: txn.group_id || "", updated_at: nowISO(), transfer_ref: txn.transfer_ref || "",
      holding_entity_id: txn.holding_entity_id || "", units: txn.units || "",
    });
  }
  async updateBankTransaction(txnId, patch) {
    const rows = await this._readTab("BankTransactions");
    const t = rows.find((x) => x.txn_id === txnId);
    if (!t) throw new Error("Transaction not found");
    Object.assign(t, patch, { updated_at: nowISO() });
    if (patch.amount !== undefined) t.amount = Number(patch.amount);
    const splits = await this._readTab("ExpenseSplits");
    const txnSplits = splits.filter((s) => s.txn_id === txnId);
    if (txnSplits.length > 0 && t.reconcile_status !== "ignored") {
      const totalSplit = txnSplits.reduce((sum, s) => sum + Number(s.amount || 0), 0);
      t.reconcile_status = Math.abs(totalSplit - Number(t.amount)) < 0.01 ? "split" : "partial";
    }
    await this._overwriteTab("BankTransactions", rows);
    if (patch.date && txnSplits.length > 0) {
      splits.forEach((s) => { if (s.txn_id === txnId) s.date = t.date; });
      await this._overwriteTab("ExpenseSplits", splits);
    }
    return t;
  }
  async deleteBankTransaction(txnId) {
    const idSet = new Set([txnId]);
    const rows = await this._readTab("BankTransactions");
    const res = unlinkDeletedTxns(rows, idSet);
    await this._overwriteTab("BankTransactions", res.txns);
    const splits = await this._readTab("ExpenseSplits");
    const cleanSplits = splits.filter((s) => s.txn_id !== txnId);
    if (cleanSplits.length !== splits.length) await this._overwriteTab("ExpenseSplits", cleanSplits);
  }
  async deleteBankTransactionsBatch(txnIds) {
    const idSet = new Set(txnIds);
    const rows = await this._readTab("BankTransactions");
    const res = unlinkDeletedTxns(rows, idSet);
    await this._overwriteTab("BankTransactions", res.txns);
    const splits = await this._readTab("ExpenseSplits");
    const cleanSplits = splits.filter((s) => !idSet.has(s.txn_id));
    if (cleanSplits.length !== splits.length) await this._overwriteTab("ExpenseSplits", cleanSplits);
  }
  async updateBankTransactionsBatch(txnIds, patch) {
    const idSet = new Set(txnIds);
    const now = nowISO();
    const rows = (await this._readTab("BankTransactions")).map((t) => idSet.has(t.txn_id) ? { ...t, ...patch, updated_at: now } : t);
    await this._overwriteTab("BankTransactions", rows);
  }
  async addBankTransactionsBatch(items) {
    if (!items.length) return [];
    const cols = HEADERS.BankTransactions;
    const now = nowISO();
    const created = items.map((t) => {
      const accId = String(t.account_id || "").trim();
      if (!accId) throw new Error("Transaction missing account_id.");
      return {
        txn_id: t.txn_id || uid("txn"), date: t.date || todayISO(), time: t.time || "", account_id: accId,
        amount: Number(t.amount), direction: t.direction || "debit", raw_description: (t.raw_description || "").trim(),
        source: t.source || "csv", reconcile_status: t.reconcile_status || "unsplit",
        type: t.type || "expense", merchant: (t.merchant || "").trim(), group_id: t.group_id || "", updated_at: now, transfer_ref: t.transfer_ref || "",
        holding_entity_id: t.holding_entity_id || "", units: t.units || "",
      };
    });
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/BankTransactions!A:AZ:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: created.map((o) => objToRow(cols, o)) }),
    });
    return created;
  }

  async listExpenseSplits(txnId = null) {
    const rows = await this._readTab("ExpenseSplits");
    return txnId ? rows.filter((r) => r.txn_id === txnId) : rows;
  }
  async saveTransactionSplits(txnId, newSplits) {
    const txns = await this._readTab("BankTransactions");
    const txn = txns.find((t) => t.txn_id === txnId);
    if (!txn) throw new Error("Transaction not found");

    const allSplits = (await this._readTab("ExpenseSplits")).filter((s) => s.txn_id !== txnId);
    const cleaned = newSplits.map((s) => ({
      split_id: s.split_id || uid("spl"), txn_id: txnId, date: s.date || txn.date,
      category: s.category ?? ((s.owner || "self") === "self" ? "Other" : ""), subcategory: s.subcategory || "",
      title: (s.title || txn.raw_description).trim(), amount: Number(s.amount),
      owner: s.owner || "self", person: (s.person || "").trim(), note: (s.note || "").trim(),
      need_tier: s.need_tier || "Essential", tags: (s.tags || "").trim(),
      group_id: s.group_id ?? txn.group_id ?? "", settled_status: s.settled_status || "open",
      holding_entity_id: s.holding_entity_id || "", units: s.units || "",
      target_account_id: s.target_account_id || "", tds_amount: s.tds_amount || "",
      tds_account_id: s.tds_account_id || "", transfer_type: s.transfer_type || "",
    }));

    const totalSplit = cleaned.reduce((sum, s) => sum + s.amount, 0);
    txn.reconcile_status = cleaned.length === 0 ? "unsplit" : (Math.abs(totalSplit - Number(txn.amount)) < 0.01 ? "split" : "partial");
    txn.updated_at = nowISO();
    await this._overwriteTab("BankTransactions", txns);
    await this._overwriteTab("ExpenseSplits", [...cleaned, ...allSplits]);
    return { txn, splits: cleaned };
  }
  async restoreSplitsBatch(incomingSplits = []) {
    if (!incomingSplits.length) return 0;
    const [txns, existingSplits] = await Promise.all([
      this._readTab("BankTransactions"),
      this._readTab("ExpenseSplits"),
    ]);
    const txnMap = new Map(txns.map((t) => [t.txn_id, t]));
    const splitIds = new Set(existingSplits.map((s) => s.split_id));
    const existingByTxn = new Set(existingSplits.map((s) => s.txn_id));
    const toAdd = [];
    const grouped = new Map();
    for (const s of incomingSplits) {
      if (!s.txn_id || !txnMap.has(s.txn_id)) continue;
      if (s.split_id && splitIds.has(s.split_id)) continue;
      if (existingByTxn.has(s.txn_id)) continue;
      const txn = txnMap.get(s.txn_id);
      const cleaned = {
        split_id: s.split_id || uid("spl"), txn_id: s.txn_id, date: s.date || txn.date,
        category: s.category ?? ((s.owner || "self") === "self" ? "Other" : ""), subcategory: s.subcategory || "",
        title: String(s.title || txn.raw_description).trim(), amount: Number(s.amount || 0),
        owner: s.owner || "self", person: String(s.person || "").trim(), note: String(s.note || "").trim(),
        need_tier: s.need_tier || "Essential", tags: String(s.tags || "").trim(),
        group_id: s.group_id ?? txn.group_id ?? "", settled_status: s.settled_status || "open",
        holding_entity_id: s.holding_entity_id || "", units: s.units || "",
        target_account_id: s.target_account_id || "", tds_amount: s.tds_amount || "",
        tds_account_id: s.tds_account_id || "", transfer_type: s.transfer_type || "",
      };
      toAdd.push(cleaned);
      if (cleaned.split_id) splitIds.add(cleaned.split_id);
      if (!grouped.has(s.txn_id)) grouped.set(s.txn_id, []);
      grouped.get(s.txn_id).push(cleaned);
    }
    if (!toAdd.length) return 0;
    const stamp = nowISO();
    let txnsChanged = false;
    for (const [tid, list] of grouped.entries()) {
      const txn = txnMap.get(tid);
      if (!txn || txn.reconcile_status === "ignored") continue;
      const sum = list.reduce((acc, x) => acc + x.amount, 0);
      const nextStatus = Math.abs(sum - Number(txn.amount)) < 0.01 ? "split" : "partial";
      if (txn.reconcile_status !== nextStatus) {
        txn.reconcile_status = nextStatus;
        txn.updated_at = stamp;
        txnsChanged = true;
      }
    }
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/ExpenseSplits!A:AZ:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: toAdd.map((o) => objToRow(HEADERS.ExpenseSplits, o)) }),
    });
    if (txnsChanged) await this._overwriteTab("BankTransactions", txns);
    return toAdd.length;
  }

  async listPeople() { return this._readTab("People"); }
  async addPerson(name, note = "", kind = "person", extra = {}) {
    const rows = await this._readTab("People");
    const existing = rows.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
    if (existing) return existing;
    const propsStr = typeof extra.properties === "object" && extra.properties !== null
      ? JSON.stringify(extra.properties) : (extra.properties || "");
    return this._appendRow("People", {
      person_id: extra.person_id || uid("per"), name: name.trim(), note, status: "active", kind: kind || "person",
      relationship: extra.relationship || "", phone: extra.phone || "", email: extra.email || "",
      upi_id: extra.upi_id || "", tax_id: extra.tax_id || "", important_date: extra.important_date || "",
      address: extra.address || "", website: extra.website || "", links: extra.links || "",
      properties: propsStr, blueprint_id: extra.blueprint_id || "",
    });
  }
  async addPeopleBatch(items = []) {
    if (!items.length) return [];
    const rows = await this._readTab("People");
    const seen = new Set(rows.map((p) => String(p.name || "").trim().toLowerCase()));
    const created = items
      .filter((it) => {
        const k = String(it.name || "").trim().toLowerCase();
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map((it) => ({
        person_id: it.person_id || uid("per"), name: it.name.trim(), note: it.note || "",
        status: it.status || "active", kind: it.kind || "entity", relationship: it.relationship || "",
        phone: it.phone || "", email: it.email || "", upi_id: it.upi_id || "", tax_id: it.tax_id || "",
        important_date: it.important_date || "", address: it.address || "", website: it.website || "",
        links: it.links || "",
        properties: typeof it.properties === "object" && it.properties !== null ? JSON.stringify(it.properties) : (it.properties || ""),
        blueprint_id: it.blueprint_id || "",
      }));
    if (!created.length) return [];
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/People!A:AZ:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: created.map((p) => objToRow(HEADERS.People, p)) }),
    });
    return created;
  }
  async updatePerson(personId, patch) {
    const rows = await this._readTab("People");
    const idx = rows.findIndex((p) => p.person_id === personId);
    if (idx < 0) return null;
    const oldName = rows[idx].name;
    const nextPatch = { ...patch };
    if (typeof nextPatch.properties === "object" && nextPatch.properties !== null) {
      nextPatch.properties = JSON.stringify(nextPatch.properties);
    }
    rows[idx] = { ...rows[idx], ...nextPatch };
    await this._overwriteTab("People", rows);
    if (nextPatch.name !== undefined && String(nextPatch.name).trim().toLowerCase() !== String(oldName || "").trim().toLowerCase()) {
      const [splits, accounts] = await Promise.all([this._readTab("ExpenseSplits"), this._readTab("Accounts")]);
      const prop = propagatePersonRename({ splits, accounts }, oldName, nextPatch.name);
      if (prop.splitsChanged) await this._overwriteTab("ExpenseSplits", prop.splits);
      if (prop.accountsChanged) await this._overwriteTab("Accounts", prop.accounts);
    }
    return rows[idx];
  }
  async deletePerson(personId) {
    const [people, accounts, txns, splits, goals, attachments] = await Promise.all([
      this._readTab("People"),
      this._readTab("Accounts"),
      this._readTab("BankTransactions"),
      this._readTab("ExpenseSplits"),
      this._readTab("Goals").catch(() => []),
      this._readTab("Attachments").catch(() => []),
    ]);
    const refs = findPersonReferences({ people, accounts, txns, splits, goals, attachments }, personId);
    if (refs.length) {
      throw new Error(`Cannot delete entity — still referenced by ${refs.join(", ")}. Archive it instead.`);
    }
    await this._overwriteTab("People", people.filter((p) => p.person_id !== personId));
  }

  async listBlueprints() { return this._readTab("EntityBlueprints").catch(() => []); }
  async addBlueprint(bp) {
    return this._appendRow("EntityBlueprints", {
      blueprint_id: bp.blueprint_id || uid("bp"),
      name: String(bp.name || "").trim(),
      category: bp.category || "Other",
      icon: bp.icon || "🧩",
      services: typeof bp.services === "object" ? JSON.stringify(bp.services) : (bp.services || "[]"),
      fields: typeof bp.fields === "object" ? JSON.stringify(bp.fields) : (bp.fields || "[]"),
      capabilities: bp.capabilities || "",
      status: bp.status || "active",
    });
  }
  async updateBlueprint(blueprintId, patch) {
    const rows = await this._readTab("EntityBlueprints");
    const idx = rows.findIndex((b) => b.blueprint_id === blueprintId);
    if (idx < 0) return null;
    const next = { ...patch };
    if (typeof next.services === "object" && next.services !== null) next.services = JSON.stringify(next.services);
    if (typeof next.fields === "object" && next.fields !== null) next.fields = JSON.stringify(next.fields);
    rows[idx] = { ...rows[idx], ...next };
    await this._overwriteTab("EntityBlueprints", rows);
    return rows[idx];
  }
  async deleteBlueprint(blueprintId) {
    const [blueprints, accounts, people] = await Promise.all([
      this._readTab("EntityBlueprints"),
      this._readTab("Accounts"),
      this._readTab("People"),
    ]);
    const refs = findBlueprintReferences({ blueprints, accounts, people }, blueprintId);
    if (refs.length) {
      throw new Error(`Cannot delete blueprint — still referenced by ${refs.join(", ")}.`);
    }
    await this._overwriteTab("EntityBlueprints", blueprints.filter((b) => b.blueprint_id !== blueprintId));
  }
  async seedBlueprintsAndCatalog() {
    const bps = await this.listBlueprints();
    const missingBps = getMissingBlueprints(bps);
    if (missingBps.length) {
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/EntityBlueprints!A:AZ:append?valueInputOption=RAW`, {
        method: "POST",
        body: JSON.stringify({ values: missingBps.map((b) => objToRow(HEADERS.EntityBlueprints, b)) }),
      });
    }
    const ppl = await this._readTab("People");
    const missingInsts = getMissingInstitutions(ppl);
    if (missingInsts.length) await this.addPeopleBatch(missingInsts);
    return { blueprintsAdded: missingBps.length, institutionsAdded: missingInsts.length };
  }

  async listGroups() { return this._readTab("Groups"); }
  async addGroup(name, type = "trip", extra = {}) {
    return this._appendRow("Groups", {
      group_id: extra.group_id || uid("grp"),
      name: String(name || "").trim(),
      type: type || "trip",
      status: extra.status || "active",
    });
  }
  async updateGroup(groupId, patch) {
    const rows = await this._readTab("Groups");
    const idx = rows.findIndex((g) => g.group_id === groupId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    await this._overwriteTab("Groups", rows);
    return rows[idx];
  }

  async listTagGroups() { return this._readTab("TagGroups"); }
  async addTagGroup({ name, values, suggested_categories = "" }) {
    return this._appendRow("TagGroups", { tag_group_id: uid("tg"), name: name.trim(), values: values.trim(), suggested_categories: suggested_categories.trim(), status: "active" });
  }
  async updateTagGroup(tagGroupId, patch) {
    const rows = await this._readTab("TagGroups");
    const idx = rows.findIndex((g) => g.tag_group_id === tagGroupId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    await this._overwriteTab("TagGroups", rows);
    return rows[idx];
  }

  async listCategories() { return this._readTab("Categories"); }
  async seedDefaultCategories() {
    const existing = await this._readTab("Categories");
    const rows = existing.map((r) => ({ ...r }));
    const parentByKey = {};
    const remap = {};
    // Merge any duplicate top-level categories by name+kind
    const cleaned = [];
    for (const r of rows) {
      if (!r.parent_id) {
        const k = `${r.kind || "expense"}|${(r.name || "").trim().toLowerCase()}`;
        if (parentByKey[k]) {
          remap[r.category_id] = parentByKey[k].category_id;
          continue;
        }
        parentByKey[k] = r;
      }
      cleaned.push(r);
    }
    cleaned.forEach((r) => { if (r.parent_id && remap[r.parent_id]) r.parent_id = remap[r.parent_id]; });

    let added = 0;
    const defIdToActual = {};
    for (const d of DEFAULT_CATEGORIES.filter((c) => !c.parent_id)) {
      const k = `${d.kind || "expense"}|${d.name.trim().toLowerCase()}`;
      if (parentByKey[k]) {
        defIdToActual[d.category_id] = parentByKey[k].category_id;
      } else {
        cleaned.push({ ...d });
        parentByKey[k] = d;
        defIdToActual[d.category_id] = d.category_id;
        added++;
      }
    }
    const subKeys = new Set(cleaned.filter((r) => r.parent_id).map((r) => `${r.parent_id}|${(r.name || "").trim().toLowerCase()}`));
    for (const d of DEFAULT_CATEGORIES.filter((c) => c.parent_id)) {
      const pid = defIdToActual[d.parent_id] || d.parent_id;
      const sk = `${pid}|${d.name.trim().toLowerCase()}`;
      if (!subKeys.has(sk)) {
        cleaned.push({ ...d, parent_id: pid });
        subKeys.add(sk);
        added++;
      }
    }
    if (added > 0 || Object.keys(remap).length > 0) await this._overwriteTab("Categories", cleaned);
    return added;
  }
  async addCategory({ category_id, name, parent_id = "", kind = "expense", status = "active" }) {
    return this._appendRow("Categories", { category_id: category_id || uid("cat"), name: String(name || "").trim(), parent_id, kind, status: status || "active" });
  }
  async updateCategory(categoryId, patch) {
    const rows = await this._readTab("Categories");
    const idx = rows.findIndex((c) => c.category_id === categoryId);
    if (idx < 0) return null;
    const prev = rows[idx];
    rows[idx] = { ...prev, ...patch };
    await this._overwriteTab("Categories", rows);
    if (patch.name !== undefined && String(patch.name).trim().toLowerCase() !== String(prev.name || "").trim().toLowerCase()) {
      const splits = await this._readTab("ExpenseSplits");
      const parentName = prev.parent_id ? (rows.find((r) => r.category_id === prev.parent_id)?.name || "") : "";
      const prop = propagateCategoryRename(splits, { oldName: prev.name, newName: patch.name, isSubcategory: Boolean(prev.parent_id), parentName });
      if (prop.changed) await this._overwriteTab("ExpenseSplits", prop.splits);
    }
    return rows[idx];
  }

  async listCheckpoints() {
    const rows = await this._readTab("BalanceCheckpoints");
    return rows.sort((a, b) => b.as_of_date.localeCompare(a.as_of_date));
  }
  async addCheckpoint({ account_id, as_of_date, recorded_balance, note = "" }) {
    return this._appendRow("BalanceCheckpoints", {
      checkpoint_id: uid("chk"), account_id, as_of_date, recorded_balance: Number(recorded_balance),
      note: note.trim(), created_at: nowISO(),
    });
  }
  async updateCheckpoint(checkpointId, patch) {
    const rows = await this._readTab("BalanceCheckpoints");
    const idx = rows.findIndex((c) => c.checkpoint_id === checkpointId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    await this._overwriteTab("BalanceCheckpoints", rows);
    return rows[idx];
  }
  async deleteCheckpoint(checkpointId) {
    const rows = (await this._readTab("BalanceCheckpoints")).filter((c) => c.checkpoint_id !== checkpointId);
    await this._overwriteTab("BalanceCheckpoints", rows);
  }

  async listAttachments(parentId = null) {
    const rows = await this._readTab("Attachments");
    return parentId ? rows.filter((a) => a.parent_id === parentId) : rows;
  }
  async _ensureAttachFolder() {
    if (this.attachFolderId) return this.attachFolderId;
    const q = encodeURIComponent(`name='${ATTACH_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const found = await this._fetch(`${DRIVE_BASE}?q=${q}&fields=files(id)`);
    if (found.files && found.files.length > 0) {
      this.attachFolderId = found.files[0].id;
    } else {
      const created = await this._fetch(DRIVE_BASE, {
        method: "POST",
        body: JSON.stringify({ name: ATTACH_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
      });
      this.attachFolderId = created.id;
    }
    localStorage.setItem("pbos_attach_folder_id", this.attachFolderId);
    return this.attachFolderId;
  }
  async uploadAttachment(parentType, parentId, file) {
    const folderId = await this._ensureAttachFolder();
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify({ name: file.name, parents: [folderId] })], { type: "application/json" }));
    form.append("file", file);
    const uploaded = await this._fetch(`${DRIVE_UPLOAD}?uploadType=multipart&fields=id,webViewLink`, { method: "POST", body: form });
    return this._appendRow("Attachments", {
      attachment_id: uid("att"), parent_type: parentType, parent_id: parentId,
      file_name: file.name, mime_type: file.type || "application/octet-stream",
      drive_file_id: uploaded.id, drive_url: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
      uploaded_at: nowISO(),
    });
  }
  async addAttachmentRecord(att) {
    return this._appendRow("Attachments", {
      attachment_id: att.attachment_id || uid("att"),
      parent_type: att.parent_type || "",
      parent_id: att.parent_id || "",
      file_name: att.file_name || "",
      mime_type: att.mime_type || "application/octet-stream",
      drive_file_id: att.drive_file_id || "",
      drive_url: att.drive_url || "",
      uploaded_at: att.uploaded_at || nowISO(),
    });
  }

  async listMeta() { return this._readTab("Meta"); }
  async backupJsonToDrive(payload, fileName) {
    const q = encodeURIComponent(`name='${BACKUP_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const found = await this._fetch(`${DRIVE_BASE}?q=${q}&fields=files(id)`);
    let folderId = found.files?.[0]?.id;
    if (!folderId) {
      const created = await this._fetch(DRIVE_BASE, {
        method: "POST",
        body: JSON.stringify({ name: BACKUP_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
      });
      folderId = created.id;
    }
    const meta = { name: fileName, parents: [folderId], mimeType: "application/json" };
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
    form.append("file", new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    return this._fetch(`${DRIVE_UPLOAD}?uploadType=multipart&fields=id,name,webViewLink`, {
      method: "POST",
      body: form,
    });
  }
  signOut() {
    if (this.token && window.google?.accounts?.oauth2?.revoke) {
      try { window.google.accounts.oauth2.revoke(this.token); } catch {}
    }
    this.token = null;
    this.tokenExp = 0;
    ["pbos_google_token", "pbos_google_token_exp", "pbos_sheet_id", "pbos_attach_folder_id"].forEach((k) => localStorage.removeItem(k));
  }
  async setMeta(key, value) {
    const rows = await this._readTab("Meta");
    const idx = rows.findIndex((r) => r.key === key);
    const entry = { key, value: String(value), updated_at: nowISO() };
    if (idx >= 0) rows[idx] = entry;
    else rows.push(entry);
    await this._overwriteTab("Meta", rows);
    return entry;
  }

  async settlePerson(personName, accountId) {
    const splits = await this._readTab("ExpenseSplits");
    let net = 0;
    const key = personName.trim().toLowerCase();
    splits.forEach((s) => {
      const isOpen = (s.settled_status || "open") !== "settled";
      if ((s.person || "").trim().toLowerCase() === key && isOpen && isIOUOwner(s.owner)) {
        net += iouSignedAmount(s);
        s.settled_status = "settled";
      }
    });
    await this._overwriteTab("ExpenseSplits", splits);
    const absAmt = Math.abs(net);
    if (absAmt > 0 && accountId) {
      await this.addBankTransaction({
        date: todayISO(), account_id: accountId, amount: absAmt,
        direction: net >= 0 ? "credit" : "debit",
        raw_description: `Settlement ${net >= 0 ? "from" : "to"} ${personName}`,
        source: "settlement", reconcile_status: "ignored", type: "settlement",
      });
    }
    return net;
  }

  async deduplicate() {
    const tasks = await this._readTab("Tasks");
    const seenT = new Set();
    const cleanT = tasks.filter((t) => {
      const k = (t.title || "").trim().toLowerCase();
      if (!k || seenT.has(k)) return false;
      seenT.add(k);
      return true;
    });
    const [accounts, txns, splits, checkpoints, goals, people, attachments] = await Promise.all([
      this._readTab("Accounts"),
      this._readTab("BankTransactions"),
      this._readTab("ExpenseSplits"),
      this._readTab("BalanceCheckpoints"),
      this._readTab("Goals").catch(() => []),
      this._readTab("People"),
      this._readTab("Attachments").catch(() => []),
    ]);
    let stateBundle = { accounts, txns, splits, checkpoints, goals, people, attachments };
    const seenByName = new Map();
    const seenByRef = new Map();
    const dupPairs = [];
    for (const a of accounts) {
      if ((a.status || "active") === "closed") continue;
      const nk = (a.name || "").trim().toLowerCase();
      const refK = String(a.account_ref || "").replace(/[\s•\-]+/g, "").toLowerCase();
      const scope = a.relationship_id || a.institution_id || String(a.provider || "").trim().toLowerCase();
      const rk = refK.length >= 3 ? `${a.blueprint_id || a.type}|${scope}|${refK}` : "";
      const keepId = (nk && seenByName.get(nk)) || (rk && seenByRef.get(rk));
      if (keepId && keepId !== a.account_id) {
        dupPairs.push([a.account_id, keepId]);
      } else {
        if (nk) seenByName.set(nk, a.account_id);
        if (rk) seenByRef.set(rk, a.account_id);
      }
    }
    let txnsChg = false, splitsChg = false, cpsChg = false, goalsChg = false, pplChg = false, attChg = false;
    for (const [srcId, dstId] of dupPairs) {
      const res = applyAccountMerge(stateBundle, srcId, dstId);
      txnsChg ||= res.txnsChanged;
      splitsChg ||= res.splitsChanged;
      cpsChg ||= res.checkpointsChanged;
      goalsChg ||= res.goalsChanged;
      pplChg ||= res.peopleChanged;
      attChg ||= res.attachmentsChanged;
      stateBundle = res;
    }
    if (cleanT.length !== tasks.length) await this._overwriteTab("Tasks", cleanT);
    if (dupPairs.length > 0) {
      await this._overwriteTab("Accounts", stateBundle.accounts);
      if (txnsChg) await this._overwriteTab("BankTransactions", stateBundle.txns);
      if (splitsChg) await this._overwriteTab("ExpenseSplits", stateBundle.splits);
      if (cpsChg) await this._overwriteTab("BalanceCheckpoints", stateBundle.checkpoints);
      if (goalsChg) await this._overwriteTab("Goals", stateBundle.goals);
      if (pplChg) await this._overwriteTab("People", stateBundle.people);
      if (attChg) await this._overwriteTab("Attachments", stateBundle.attachments);
    }
    return (tasks.length - cleanT.length) + dupPairs.length;
  }

  async listGoals() { return this._readTab("Goals").catch(() => []); }
  async addGoal(g) {
    return this._appendRow("Goals", {
      goal_id: g.goal_id || uid("goal"), name: (g.name || "").trim(), goal_type: g.goal_type || "buffer",
      target_amount: Number(g.target_amount || 0), target_pct: Number(g.target_pct || 0),
      horizon_filter: g.horizon_filter || "", purpose_filter: g.purpose_filter || "",
      liquidity_filter: g.liquidity_filter || "",
      linked_account_ids: g.linked_account_ids || "", linked_entity_ids: g.linked_entity_ids || "",
      target_date: g.target_date || "", status: g.status || "active", note: g.note || "",
    });
  }
  async updateGoal(goalId, patch) {
    const rows = await this._readTab("Goals");
    const idx = rows.findIndex((g) => g.goal_id === goalId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    await this._overwriteTab("Goals", rows);
    return rows[idx];
  }
  async deleteGoal(goalId) {
    const rows = await this._readTab("Goals");
    await this._overwriteTab("Goals", rows.filter((g) => g.goal_id !== goalId));
  }
}
