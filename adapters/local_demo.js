import { HEADERS, uid, todayISO, nowISO } from "./storage.js";

const PREFIX = "pbos_v1_";

function readTab(name) {
  try {
    const raw = localStorage.getItem(PREFIX + name);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeTab(name, rows) {
  localStorage.setItem(PREFIX + name, JSON.stringify(rows));
}

function seedIfEmpty() {
  if (localStorage.getItem(PREFIX + "seeded")) return;

  const today = todayISO();
  const now = nowISO();

  writeTab("Accounts", [
    { account_id: "acc_icici", name: "ICICI Bank", type: "bank", opening_balance: 0, currency: "INR", status: "active" },
    { account_id: "acc_axis", name: "Axis Bank", type: "bank", opening_balance: 0, currency: "INR", status: "active" },
    { account_id: "acc_yes", name: "Yes Bank", type: "bank", opening_balance: 0, currency: "INR", status: "active" },
    { account_id: "acc_sbi", name: "SBI (Emergency)", type: "bank", opening_balance: 0, currency: "INR", status: "active" },
    { account_id: "acc_cash", name: "Cash", type: "cash", opening_balance: 0, currency: "INR", status: "active" },
  ]);

  writeTab("Inbox", [
    { id: "inb_1", created_at: now, raw_text: "5-min review of v4 meal plan rota with wife this weekend", source: "quick", status: "unprocessed", converted_ref: "" },
    { id: "inb_2", created_at: now, raw_text: "Paid 1850 at D-Mart — 1200 groceries + 650 household items", source: "quick", status: "unprocessed", converted_ref: "" },
    { id: "inb_3", created_at: now, raw_text: "List books borrowed by friends before forgetting", source: "quick", status: "unprocessed", converted_ref: "" },
  ]);

  writeTab("Tasks", [
    { id: "tsk_1", title: "Review v4 household meal plan rota with wife", next_action: "5-min check: strike dishes we don't make and pick Day 1", priority: "High", domain: "Health", project: "Personal", status: "open", due_date: today, created_at: now, updated_at: now },
    { id: "tsk_2", title: "Close Yes Bank account", next_action: "Transfer remaining balance, unlink UPI/autopay, submit closure", priority: "Medium", domain: "Finance", project: "Personal", status: "open", due_date: "", created_at: now, updated_at: now },
    { id: "tsk_3", title: "Passport reissue (lost-passport track)", next_action: "File lost-passport FIR → notarise Annexure F → book POPSK", priority: "High", domain: "Admin", project: "Personal", status: "open", due_date: "", created_at: now, updated_at: now },
    { id: "tsk_4", title: "List of books borrowed by friends", next_action: "Record book name, borrower, and date lent", priority: "Low", domain: "Learning", project: "Personal", status: "open", due_date: "", created_at: now, updated_at: now },
    { id: "tsk_5", title: "Local-language Daily Dose + Positive News ideas", next_action: "Pick language & test 3 sample scripts", priority: "Low", domain: "Ideas", project: "Personal", status: "open", due_date: "", created_at: now, updated_at: now },
    { id: "tsk_6", title: "Order washing machine tub cleaner & laundry basket", next_action: "Order online together", priority: "Medium", domain: "Home", project: "Personal", status: "open", due_date: "", created_at: now, updated_at: now },
  ]);

  writeTab("BankTransactions", [
    { txn_id: "txn_demo1", date: today, account_id: "acc_icici", amount: 2400, direction: "debit", raw_description: "UPI/Swiggy Dinner + Friend Share", source: "manual", reconcile_status: "unsplit" },
    { txn_id: "txn_demo2", date: today, account_id: "acc_axis", amount: 1450, direction: "debit", raw_description: "UPI/Reliance Fresh Groceries", source: "manual", reconcile_status: "split" },
  ]);

  writeTab("ExpenseSplits", [
    { split_id: "spl_demo1", txn_id: "txn_demo2", date: today, category: "Groceries", subcategory: "Vegetables & Dairy", title: "Weekly groceries", amount: 1450, owner: "self", person: "", note: "" },
  ]);

  writeTab("Meta", [
    { key: "schema_version", value: "1", updated_at: now },
  ]);

  localStorage.setItem(PREFIX + "seeded", "1");
}

export class LocalDemoAdapter {
  constructor() {
    this.mode = "demo";
  }

  async init() {
    seedIfEmpty();
    return { ok: true, mode: "demo", label: "Local Demo (Browser)" };
  }

  async resetDemo() {
    Object.keys(HEADERS).forEach((t) => localStorage.removeItem(PREFIX + t));
    localStorage.removeItem(PREFIX + "seeded");
    seedIfEmpty();
  }

  async deduplicate() {
    const tasks = readTab("Tasks");
    const seenT = new Set();
    const cleanT = tasks.filter((t) => {
      const k = (t.title || "").trim().toLowerCase();
      if (!k || seenT.has(k)) return false;
      seenT.add(k);
      return true;
    });
    const accs = readTab("Accounts");
    const seenA = new Set();
    const cleanA = accs.filter((a) => {
      const k = (a.name || "").trim().toLowerCase();
      if (!k || seenA.has(k)) return false;
      seenA.add(k);
      return true;
    });
    writeTab("Tasks", cleanT);
    writeTab("Accounts", cleanA);
    return (tasks.length - cleanT.length) + (accs.length - cleanA.length);
  }

  async listInbox() {
    return readTab("Inbox").sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async addInbox(rawText, source = "manual") {
    const rows = readTab("Inbox");
    const row = { id: uid("inb"), created_at: nowISO(), raw_text: rawText.trim(), source, status: "unprocessed", converted_ref: "" };
    rows.unshift(row);
    writeTab("Inbox", rows);
    return row;
  }

  async updateInboxStatus(id, status, convertedRef = "") {
    const rows = readTab("Inbox");
    const idx = rows.findIndex((r) => r.id === id);
    if (idx >= 0) {
      rows[idx] = { ...rows[idx], status, converted_ref: convertedRef };
      writeTab("Inbox", rows);
      return rows[idx];
    }
    return null;
  }

  async listTasks() {
    return readTab("Tasks");
  }

  async addTask(task) {
    const rows = readTab("Tasks");
    const now = nowISO();
    const row = {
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
    };
    rows.unshift(row);
    writeTab("Tasks", rows);
    return row;
  }

  async updateTask(id, patch) {
    const rows = readTab("Tasks");
    const idx = rows.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch, updated_at: nowISO() };
    writeTab("Tasks", rows);
    return rows[idx];
  }

  async listAccounts() {
    return readTab("Accounts");
  }

  async addAccount(acc) {
    const rows = readTab("Accounts");
    const row = {
      account_id: uid("acc"),
      name: acc.name.trim(),
      type: acc.type || "bank",
      opening_balance: Number(acc.opening_balance || 0),
      currency: acc.currency || "INR",
      status: "active",
    };
    rows.push(row);
    writeTab("Accounts", rows);
    return row;
  }

  async updateAccount(accountId, patch) {
    const rows = readTab("Accounts");
    const idx = rows.findIndex((a) => a.account_id === accountId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    writeTab("Accounts", rows);
    return rows[idx];
  }

  async addTransfer({ date, from_account_id, to_account_id, amount, note }) {
    const txns = readTab("BankTransactions");
    const d = date || todayISO();
    const amt = Number(amount);
    const outTxn = { txn_id: uid("txn"), date: d, account_id: from_account_id, amount: amt, direction: "debit", raw_description: `Transfer out${note ? ": " + note : ""}`, source: "transfer", reconcile_status: "ignored" };
    const inTxn = { txn_id: uid("txn"), date: d, account_id: to_account_id, amount: amt, direction: "credit", raw_description: `Transfer in${note ? ": " + note : ""}`, source: "transfer", reconcile_status: "ignored" };
    txns.unshift(inTxn, outTxn);
    writeTab("BankTransactions", txns);
    return [outTxn, inTxn];
  }

  async addBankTransactionsBatch(items) {
    const rows = readTab("BankTransactions");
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
    writeTab("BankTransactions", [...created, ...rows]);
    return created;
  }

  async settlePerson(personName, accountId) {
    const splits = readTab("ExpenseSplits");
    let settledAmt = 0;
    const key = personName.trim().toLowerCase();
    splits.forEach((s) => {
      if (s.owner === "receivable" && (s.person || "").trim().toLowerCase() === key) {
        settledAmt += Number(s.amount || 0);
        s.owner = "settled";
      }
    });
    writeTab("ExpenseSplits", splits);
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
    return readTab("BankTransactions").sort((a, b) => b.date.localeCompare(a.date));
  }

  async addBankTransaction(txn) {
    const rows = readTab("BankTransactions");
    const row = {
      txn_id: uid("txn"),
      date: txn.date || todayISO(),
      account_id: txn.account_id || "acc_icici",
      amount: Number(txn.amount),
      direction: txn.direction || "debit",
      raw_description: (txn.raw_description || "").trim(),
      source: txn.source || "manual",
      reconcile_status: txn.reconcile_status || "unsplit",
    };
    rows.unshift(row);
    writeTab("BankTransactions", rows);
    return row;
  }

  async listExpenseSplits(txnId = null) {
    const rows = readTab("ExpenseSplits");
    return txnId ? rows.filter((r) => r.txn_id === txnId) : rows;
  }

  async saveTransactionSplits(txnId, newSplits) {
    const txns = readTab("BankTransactions");
    const txn = txns.find((t) => t.txn_id === txnId);
    if (!txn) throw new Error("Transaction not found");

    const allSplits = readTab("ExpenseSplits").filter((s) => s.txn_id !== txnId);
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
    let status = "unsplit";
    if (cleaned.length > 0) {
      status = Math.abs(totalSplit - Number(txn.amount)) < 0.01 ? "split" : "partial";
    }

    txn.reconcile_status = status;
    writeTab("BankTransactions", txns);
    writeTab("ExpenseSplits", [...cleaned, ...allSplits]);
    return { txn, splits: cleaned };
  }
}
