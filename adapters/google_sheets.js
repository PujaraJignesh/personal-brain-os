import { HEADERS, uid, todayISO, nowISO } from "./storage.js";

const SHEETS_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE_BASE = "https://www.googleapis.com/drive/v3/files";
const SPREADSHEET_NAME = "PersonalBrainOS";
const SCOPE = "https://www.googleapis.com/auth/drive.file";

function rowToObj(headers, row) {
  const obj = {};
  headers.forEach((h, i) => {
    const val = row[i] ?? "";
    if (h === "amount" || h === "opening_balance") {
      obj[h] = val === "" ? 0 : Number(val);
    } else {
      obj[h] = val;
    }
  });
  return obj;
}

function objToRow(headers, obj) {
  return headers.map((h) => (obj[h] === undefined || obj[h] === null ? "" : String(obj[h])));
}

export class GoogleSheetsAdapter {
  constructor(clientId) {
    this.mode = "google";
    this.clientId = clientId;
    this.token = null;
    this.spreadsheetId = localStorage.getItem("pbos_sheet_id") || null;
  }

  async _auth() {
    if (this.token) return this.token;
    if (!window.google?.accounts?.oauth2) {
      throw new Error("Google Identity Services script not loaded.");
    }
    return new Promise((resolve, reject) => {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: SCOPE,
        callback: (resp) => {
          if (resp.error) reject(new Error(resp.error));
          else {
            this.token = resp.access_token;
            resolve(this.token);
          }
        },
      });
      client.requestAccessToken({ prompt: "" });
    });
  }

  async _fetch(url, options = {}) {
    const token = await this._auth();
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    if (res.status === 401) {
      this.token = null;
      return this._fetch(url, options);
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
        await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}?fields=spreadsheetId`);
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
      return this.spreadsheetId;
    }

    // Create fresh PersonalBrainOS spreadsheet with all tabs
    const created = await this._fetch(SHEETS_BASE, {
      method: "POST",
      body: JSON.stringify({
        properties: { title: SPREADSHEET_NAME },
        sheets: Object.keys(HEADERS).map((title) => ({ properties: { title } })),
      }),
    });
    this.spreadsheetId = created.spreadsheetId;
    localStorage.setItem("pbos_sheet_id", this.spreadsheetId);

    // Write headers + default Accounts
    const data = Object.entries(HEADERS).map(([tab, cols]) => ({
      range: `${tab}!A1`,
      values: [cols],
    }));
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "RAW", data }),
    });

    const defaultAccounts = [
      ["acc_icici", "ICICI Bank", "bank", "0", "INR", "active"],
      ["acc_axis", "Axis Bank", "bank", "0", "INR", "active"],
      ["acc_yes", "Yes Bank", "bank", "0", "INR", "active"],
      ["acc_cash", "Cash", "cash", "0", "INR", "active"],
    ];
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/Accounts!A2:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: defaultAccounts }),
    });

    return this.spreadsheetId;
  }

  async init() {
    await this._auth();
    const id = await this._ensureSpreadsheet();
    return { ok: true, mode: "google", label: `Google Sheet (${id.slice(0, 6)}…)`, spreadsheetId: id };
  }

  async _readTab(tab) {
    const res = await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A2:Z`);
    const rows = res.values || [];
    const cols = HEADERS[tab];
    return rows.map((r, i) => ({ ...rowToObj(cols, r), _rowNum: i + 2 }));
  }

  async _appendRow(tab, obj) {
    const cols = HEADERS[tab];
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A:Z:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: [objToRow(cols, obj)] }),
    });
    return obj;
  }

  async _overwriteTab(tab, objects) {
    const cols = HEADERS[tab];
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A2:Z:clear`, { method: "POST", body: "{}" });
    if (objects.length > 0) {
      await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/${tab}!A2?valueInputOption=RAW`, {
        method: "PUT",
        body: JSON.stringify({ values: objects.map((o) => objToRow(cols, o)) }),
      });
    }
  }

  async listInbox() {
    const rows = await this._readTab("Inbox");
    return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async addInbox(rawText, source = "manual") {
    return this._appendRow("Inbox", { id: uid("inb"), created_at: nowISO(), raw_text: rawText.trim(), source, status: "unprocessed", converted_ref: "" });
  }

  async updateInboxStatus(id, status, convertedRef = "") {
    const rows = await this._readTab("Inbox");
    const idx = rows.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], status, converted_ref: convertedRef };
    await this._overwriteTab("Inbox", rows);
    return rows[idx];
  }

  async listTasks() {
    return this._readTab("Tasks");
  }

  async addTask(task) {
    const now = nowISO();
    return this._appendRow("Tasks", {
      id: uid("tsk"),
      title: task.title.trim(),
      next_action: (task.next_action || "").trim(),
      priority: task.priority || "Medium",
      domain: task.domain || "Personal",
      project: task.project || "Personal",
      status: "open",
      due_date: task.due_date || "",
      created_at: now,
      updated_at: now,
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

  async listAccounts() {
    return this._readTab("Accounts");
  }

  async addAccount(acc) {
    return this._appendRow("Accounts", {
      account_id: uid("acc"),
      name: acc.name.trim(),
      type: acc.type || "bank",
      opening_balance: Number(acc.opening_balance || 0),
      currency: acc.currency || "INR",
      status: "active",
    });
  }

  async updateAccount(accountId, patch) {
    const rows = await this._readTab("Accounts");
    const idx = rows.findIndex((a) => a.account_id === accountId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    await this._overwriteTab("Accounts", rows);
    return rows[idx];
  }

  async addTransfer({ date, from_account_id, to_account_id, amount, note }) {
    const d = date || todayISO();
    const amt = Number(amount);
    return this.addBankTransactionsBatch([
      { date: d, account_id: from_account_id, amount: amt, direction: "debit", raw_description: `Transfer out${note ? ": " + note : ""}`, source: "transfer", reconcile_status: "ignored" },
      { date: d, account_id: to_account_id, amount: amt, direction: "credit", raw_description: `Transfer in${note ? ": " + note : ""}`, source: "transfer", reconcile_status: "ignored" },
    ]);
  }

  async addBankTransactionsBatch(items) {
    if (!items.length) return [];
    const cols = HEADERS.BankTransactions;
    const created = items.map((t) => ({
      txn_id: uid("txn"),
      date: t.date || todayISO(),
      account_id: t.account_id || "acc_icici",
      amount: Number(t.amount),
      direction: t.direction || "debit",
      raw_description: (t.raw_description || "").trim(),
      source: t.source || "csv",
      reconcile_status: t.reconcile_status || "unsplit",
    }));
    await this._fetch(`${SHEETS_BASE}/${this.spreadsheetId}/values/BankTransactions!A:Z:append?valueInputOption=RAW`, {
      method: "POST",
      body: JSON.stringify({ values: created.map((o) => objToRow(cols, o)) }),
    });
    return created;
  }

  async settlePerson(personName, accountId) {
    const splits = await this._readTab("ExpenseSplits");
    let settledAmt = 0;
    const key = personName.trim().toLowerCase();
    splits.forEach((s) => {
      if (s.owner === "receivable" && (s.person || "").trim().toLowerCase() === key) {
        settledAmt += Number(s.amount || 0);
        s.owner = "settled";
      }
    });
    await this._overwriteTab("ExpenseSplits", splits);
    if (settledAmt > 0 && accountId) {
      await this.addBankTransaction({
        date: todayISO(),
        account_id: accountId,
        amount: settledAmt,
        direction: "credit",
        raw_description: `Settlement from ${personName}`,
        source: "settlement",
        reconcile_status: "ignored",
      });
    }
    return settledAmt;
  }

  async listBankTransactions() {
    const rows = await this._readTab("BankTransactions");
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }

  async addBankTransaction(txn) {
    return this._appendRow("BankTransactions", {
      txn_id: uid("txn"),
      date: txn.date || todayISO(),
      account_id: txn.account_id || "acc_icici",
      amount: Number(txn.amount),
      direction: txn.direction || "debit",
      raw_description: (txn.raw_description || "").trim(),
      source: txn.source || "manual",
      reconcile_status: txn.reconcile_status || "unsplit",
    });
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
      split_id: s.split_id || uid("spl"),
      txn_id: txnId,
      date: s.date || txn.date,
      category: s.category || "Other",
      subcategory: s.subcategory || "",
      title: (s.title || txn.raw_description).trim(),
      amount: Number(s.amount),
      owner: s.owner || "self",
      person: (s.person || "").trim(),
      note: (s.note || "").trim(),
    }));

    const totalSplit = cleaned.reduce((sum, s) => sum + s.amount, 0);
    txn.reconcile_status = cleaned.length === 0 ? "unsplit" : (Math.abs(totalSplit - Number(txn.amount)) < 0.01 ? "split" : "partial");

    await this._overwriteTab("BankTransactions", txns);
    await this._overwriteTab("ExpenseSplits", [...cleaned, ...allSplits]);
    return { txn, splits: cleaned };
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
    const accs = await this._readTab("Accounts");
    const seenA = new Set();
    const cleanA = accs.filter((a) => {
      const k = (a.name || "").trim().toLowerCase();
      if (!k || seenA.has(k)) return false;
      seenA.add(k);
      return true;
    });
    if (cleanT.length !== tasks.length) await this._overwriteTab("Tasks", cleanT);
    if (cleanA.length !== accs.length) await this._overwriteTab("Accounts", cleanA);
    return (tasks.length - cleanT.length) + (accs.length - cleanA.length);
  }
}
