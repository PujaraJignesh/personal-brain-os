import {
  HEADERS, DEFAULT_TAG_GROUPS, DEFAULT_CATEGORIES, DEFAULT_BLUEPRINTS,
  isIOUOwner, iouSignedAmount,
  getMissingBlueprints, getMissingInstitutions, normalizeAccountRecord, findDuplicateAccount, applyAccountMerge,
  findAccountReferences, findPersonReferences, findBlueprintReferences, unlinkDeletedTxns,
  propagatePersonRename, propagateCategoryRename,
  uid, todayISO, nowISO,
} from "./storage.js";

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
  if (!localStorage.getItem(PREFIX + "TagGroups")) {
    writeTab("TagGroups", DEFAULT_TAG_GROUPS);
  }
  if (!localStorage.getItem(PREFIX + "Categories")) {
    writeTab("Categories", DEFAULT_CATEGORIES);
  }
  if (!localStorage.getItem(PREFIX + "EntityBlueprints")) {
    writeTab("EntityBlueprints", DEFAULT_BLUEPRINTS);
  }
  if (localStorage.getItem(PREFIX + "seeded")) return;

  const today = todayISO();
  const now = nowISO();

  writeTab("EntityBlueprints", DEFAULT_BLUEPRINTS);

  writeTab("Accounts", [
    normalizeAccountRecord({
      account_id: "acc_icici", name: "ICICI Bank · Savings (••1234)", type: "bank",
      blueprint_id: "bp_savings", institution_id: "ent_bank_icici", relationship_id: "ent_rel_icici",
      provider: "ICICI Bank", account_ref: "1234", owner_person: "Self",
      properties: { account_no: "1234", ifsc: "ICIC0000001" },
    }),
    normalizeAccountRecord({
      account_id: "acc_axis", name: "Axis Bank · Savings", type: "bank",
      blueprint_id: "bp_savings", institution_id: "ent_bank_axis",
      provider: "Axis Bank", owner_person: "Self",
    }),
    normalizeAccountRecord({
      account_id: "acc_cash", name: "Cash", type: "cash",
      blueprint_id: "bp_cash", owner_person: "Self",
    }),
  ]);

  const seededInsts = getMissingInstitutions([]);
  writeTab("People", [
    ...seededInsts,
    { person_id: "per_alex", name: "Alex", note: "Sample contact", status: "active", kind: "person", blueprint_id: "bp_person", relationship: "Friend" },
    {
      person_id: "ent_rel_icici", name: "ICICI Bank — CIF 10000001 (Self)", note: "Sample Bank Relationship",
      status: "active", kind: "entity", blueprint_id: "bp_bank_rel", relationship: "Bank Relationship",
      links: JSON.stringify([{ type: "customer_of", targetId: "ent_bank_icici" }]),
      properties: JSON.stringify({ bank_entity_id: "ent_bank_icici", customer_id: "10000001", owner_person: "Self" }),
    },
  ]);

  writeTab("Groups", [
    { group_id: "grp_home", name: "Household", type: "household", status: "active" },
  ]);

  writeTab("TagGroups", DEFAULT_TAG_GROUPS);
  writeTab("BalanceCheckpoints", []);
  writeTab("Attachments", []);

  writeTab("Inbox", [
    { id: "inb_1", created_at: now, raw_text: "Review monthly household budget", source: "quick", status: "unprocessed", converted_ref: "" },
    { id: "inb_2", created_at: now, raw_text: "Paid 1450 at Blinkit — 1000 groceries + 450 snacks", source: "quick", status: "unprocessed", converted_ref: "" },
  ]);

  writeTab("Tasks", [
    { id: "tsk_1", title: "Review monthly household budget", next_action: "Check savings target and upcoming renewals", priority: "High", domain: "Finance", project: "Personal", status: "open", due_date: today, created_at: now, updated_at: now },
    { id: "tsk_2", title: "Service bicycle", next_action: "Schedule tune-up and brake check", priority: "Medium", domain: "Home", project: "Personal", status: "open", due_date: "", created_at: now, updated_at: now },
    { id: "tsk_3", title: "Renew annual gym membership", next_action: "Compare annual plan vs quarterly renewal", priority: "Medium", domain: "Health", project: "Personal", status: "open", due_date: "", created_at: now, updated_at: now },
  ]);

  writeTab("BankTransactions", [
    { txn_id: "txn_demo1", date: today, account_id: "acc_icici", amount: 2400, direction: "debit", raw_description: "UPI/Swiggy Dinner + Alex Share", source: "manual", reconcile_status: "unsplit", type: "expense", merchant: "Swiggy", group_id: "", updated_at: now },
    { txn_id: "txn_demo2", date: today, account_id: "acc_axis", amount: 1450, direction: "debit", raw_description: "UPI/Blinkit Order", source: "manual", reconcile_status: "split", type: "expense", merchant: "Blinkit", group_id: "grp_home", updated_at: now },
  ]);

  writeTab("ExpenseSplits", [
    { split_id: "spl_demo1", txn_id: "txn_demo2", date: today, category: "Food & Groceries", subcategory: "Groceries & Staples", title: "Vegetables & Milk", amount: 1000, owner: "self", person: "", note: "", need_tier: "Essential", tags: "Channel:quick-commerce", group_id: "grp_home", settled_status: "open" },
    { split_id: "spl_demo2", txn_id: "txn_demo2", date: today, category: "Food & Groceries", subcategory: "Snacks & Beverages", title: "Evening Snacks", amount: 450, owner: "self", person: "", note: "", need_tier: "Lifestyle", tags: "Meal:snacks,Channel:quick-commerce", group_id: "grp_home", settled_status: "open" },
  ]);

  writeTab("Meta", [{ key: "schema_version", value: "2", updated_at: now }]);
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
    let stateBundle = {
      accounts: readTab("Accounts"),
      txns: readTab("BankTransactions"),
      splits: readTab("ExpenseSplits"),
      checkpoints: readTab("BalanceCheckpoints"),
      goals: readTab("Goals"),
      people: readTab("People"),
      attachments: readTab("Attachments"),
    };
    const seenByName = new Map();
    const seenByRef = new Map();
    const dupPairs = [];
    for (const a of stateBundle.accounts) {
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
    for (const [srcId, dstId] of dupPairs) {
      stateBundle = applyAccountMerge(stateBundle, srcId, dstId);
    }
    writeTab("Tasks", cleanT);
    if (dupPairs.length > 0) {
      writeTab("Accounts", stateBundle.accounts);
      writeTab("BankTransactions", stateBundle.txns);
      writeTab("ExpenseSplits", stateBundle.splits);
      writeTab("BalanceCheckpoints", stateBundle.checkpoints);
      writeTab("Goals", stateBundle.goals);
      writeTab("People", stateBundle.people);
      writeTab("Attachments", stateBundle.attachments);
    }
    return (tasks.length - cleanT.length) + dupPairs.length;
  }

  async listInbox() {
    return readTab("Inbox").sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async addInbox(rawText, source = "manual", extra = {}) {
    const rows = readTab("Inbox");
    const row = {
      id: extra.id || uid("inb"),
      created_at: extra.created_at || nowISO(),
      raw_text: String(rawText || "").trim(),
      source: source || "manual",
      status: extra.status || "unprocessed",
      converted_ref: extra.converted_ref || "",
    };
    rows.unshift(row);
    writeTab("Inbox", rows);
    return row;
  }

  async updateInboxStatus(id, status, convertedRef = "") {
    const rows = readTab("Inbox");
    const idx = rows.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], status, converted_ref: convertedRef };
    writeTab("Inbox", rows);
    return rows[idx];
  }

  async listTasks() {
    return readTab("Tasks");
  }

  async addTask(task) {
    const rows = readTab("Tasks");
    const now = nowISO();
    const row = {
      id: task.id || uid("tsk"), title: task.title.trim(), next_action: (task.next_action || "").trim(),
      priority: task.priority || "Medium", domain: task.domain || "Personal", project: task.project || "Personal",
      status: task.status || "open", due_date: task.due_date || "",
      created_at: task.created_at || now, updated_at: task.updated_at || now,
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
    const row = normalizeAccountRecord(acc);
    if (!acc._allowDuplicate) {
      const dup = findDuplicateAccount(rows, row);
      if (dup) throw new Error(`Account already exists: ${dup.name}`);
    }
    rows.push(row);
    writeTab("Accounts", rows);
    return row;
  }

  async updateAccount(accountId, patch) {
    const rows = readTab("Accounts");
    const idx = rows.findIndex((a) => a.account_id === accountId);
    if (idx < 0) return null;
    rows[idx] = normalizeAccountRecord({ ...rows[idx], ...patch }, accountId);
    writeTab("Accounts", rows);
    return rows[idx];
  }

  async mergeAccount(sourceAccountId, targetAccountId) {
    const res = applyAccountMerge({
      accounts: readTab("Accounts"),
      txns: readTab("BankTransactions"),
      splits: readTab("ExpenseSplits"),
      checkpoints: readTab("BalanceCheckpoints"),
      goals: readTab("Goals"),
      people: readTab("People"),
      attachments: readTab("Attachments"),
    }, sourceAccountId, targetAccountId);
    writeTab("Accounts", res.accounts);
    if (res.txnsChanged) writeTab("BankTransactions", res.txns);
    if (res.splitsChanged) writeTab("ExpenseSplits", res.splits);
    if (res.checkpointsChanged) writeTab("BalanceCheckpoints", res.checkpoints);
    if (res.goalsChanged) writeTab("Goals", res.goals);
    if (res.peopleChanged) writeTab("People", res.people);
    if (res.attachmentsChanged) writeTab("Attachments", res.attachments);
    return res.accounts;
  }

  async deleteAccount(accountId) {
    const accounts = readTab("Accounts");
    const refs = findAccountReferences({
      accounts,
      txns: readTab("BankTransactions"),
      splits: readTab("ExpenseSplits"),
      goals: readTab("Goals"),
      people: readTab("People"),
      attachments: readTab("Attachments"),
    }, accountId);
    if (refs.length) {
      throw new Error(`Cannot delete account — still referenced by ${refs.join(", ")}. Use Merge into Another Account instead.`);
    }
    writeTab("Accounts", accounts.filter((a) => a.account_id !== accountId));
    writeTab("BalanceCheckpoints", readTab("BalanceCheckpoints").filter((c) => c.account_id !== accountId));
  }

  async addTransfer({ date, time, from_account_id, to_account_id, amount, note, type = "transfer" }) {
    const txns = readTab("BankTransactions");
    const d = date || todayISO();
    const tm = time || "";
    const amt = Number(amount);
    const label = type === "cc_payment" ? "CC Bill Payment" : "Transfer";
    const idOut = uid("txn"), idIn = uid("txn"), stamp = nowISO();
    const outTxn = { txn_id: idOut, date: d, time: tm, account_id: from_account_id, amount: amt, direction: "debit", raw_description: `${label} out${note ? ": " + note : ""}`, source: "manual", reconcile_status: "ignored", type, merchant: "", group_id: "", updated_at: stamp, transfer_ref: idIn };
    const inTxn = { txn_id: idIn, date: d, time: tm, account_id: to_account_id, amount: amt, direction: "credit", raw_description: `${label} in${note ? ": " + note : ""}`, source: "manual", reconcile_status: "ignored", type, merchant: "", group_id: "", updated_at: stamp, transfer_ref: idOut };
    txns.unshift(inTxn, outTxn);
    writeTab("BankTransactions", txns);
    return [outTxn, inTxn];
  }

  async listBankTransactions() {
    return readTab("BankTransactions").sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.time || "").localeCompare(a.time || ""));
  }

  async addBankTransaction(txn) {
    const rows = readTab("BankTransactions");
    const row = {
      txn_id: txn.txn_id || uid("txn"), date: txn.date || todayISO(), time: txn.time || "", account_id: txn.account_id || "",
      amount: Number(txn.amount), direction: txn.direction || "debit",
      raw_description: (txn.raw_description || "").trim(), source: txn.source || "manual",
      reconcile_status: txn.reconcile_status || "unsplit", type: txn.type || "expense",
      merchant: (txn.merchant || "").trim(), group_id: txn.group_id || "", updated_at: nowISO(), transfer_ref: txn.transfer_ref || "",
      holding_entity_id: txn.holding_entity_id || "", units: txn.units || "",
    };
    rows.unshift(row);
    writeTab("BankTransactions", rows);
    return row;
  }

  async updateBankTransaction(txnId, patch) {
    const rows = readTab("BankTransactions");
    const t = rows.find((x) => x.txn_id === txnId);
    if (!t) throw new Error("Transaction not found");
    Object.assign(t, patch, { updated_at: nowISO() });
    if (patch.amount !== undefined) t.amount = Number(patch.amount);
    const splits = readTab("ExpenseSplits");
    const txnSplits = splits.filter((s) => s.txn_id === txnId);
    if (txnSplits.length > 0 && t.reconcile_status !== "ignored") {
      const totalSplit = txnSplits.reduce((sum, s) => sum + Number(s.amount || 0), 0);
      t.reconcile_status = Math.abs(totalSplit - Number(t.amount)) < 0.01 ? "split" : "partial";
    }
    if (patch.date) {
      splits.forEach((s) => { if (s.txn_id === txnId) s.date = t.date; });
      writeTab("ExpenseSplits", splits);
    }
    writeTab("BankTransactions", rows);
    return t;
  }

  async deleteBankTransaction(txnId) {
    const idSet = new Set([txnId]);
    const res = unlinkDeletedTxns(readTab("BankTransactions"), idSet);
    writeTab("BankTransactions", res.txns);
    writeTab("ExpenseSplits", readTab("ExpenseSplits").filter((s) => s.txn_id !== txnId));
  }

  async deleteBankTransactionsBatch(txnIds) {
    const idSet = new Set(txnIds);
    const res = unlinkDeletedTxns(readTab("BankTransactions"), idSet);
    writeTab("BankTransactions", res.txns);
    writeTab("ExpenseSplits", readTab("ExpenseSplits").filter((s) => !idSet.has(s.txn_id)));
  }

  async updateBankTransactionsBatch(txnIds, patch) {
    const idSet = new Set(txnIds);
    const now = nowISO();
    const rows = readTab("BankTransactions").map((t) => idSet.has(t.txn_id) ? { ...t, ...patch, updated_at: now } : t);
    writeTab("BankTransactions", rows);
  }

  async addBankTransactionsBatch(items) {
    const rows = readTab("BankTransactions");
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
    writeTab("BankTransactions", [...created, ...rows]);
    return created;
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
    writeTab("BankTransactions", txns);
    writeTab("ExpenseSplits", [...cleaned, ...allSplits]);
    return { txn, splits: cleaned };
  }

  async restoreSplitsBatch(incomingSplits = []) {
    if (!incomingSplits.length) return 0;
    const txns = readTab("BankTransactions");
    const existingSplits = readTab("ExpenseSplits");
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
    for (const [tid, list] of grouped.entries()) {
      const txn = txnMap.get(tid);
      if (!txn || txn.reconcile_status === "ignored") continue;
      const sum = list.reduce((acc, x) => acc + x.amount, 0);
      txn.reconcile_status = Math.abs(sum - Number(txn.amount)) < 0.01 ? "split" : "partial";
      txn.updated_at = stamp;
    }
    writeTab("ExpenseSplits", [...existingSplits, ...toAdd]);
    writeTab("BankTransactions", txns);
    return toAdd.length;
  }

  async listPeople() { return readTab("People"); }
  async addPerson(name, note = "", kind = "person", extra = {}) {
    const rows = readTab("People");
    const existing = rows.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
    if (existing) return existing;
    const propsStr = typeof extra.properties === "object" && extra.properties !== null
      ? JSON.stringify(extra.properties) : (extra.properties || "");
    const row = {
      person_id: extra.person_id || uid("per"), name: name.trim(), note, status: "active", kind: kind || "person",
      relationship: extra.relationship || "", phone: extra.phone || "", email: extra.email || "",
      upi_id: extra.upi_id || "", tax_id: extra.tax_id || "", important_date: extra.important_date || "",
      address: extra.address || "", website: extra.website || "", links: extra.links || "",
      properties: propsStr, blueprint_id: extra.blueprint_id || "",
    };
    rows.push(row);
    writeTab("People", rows);
    return row;
  }
  async addPeopleBatch(items = []) {
    if (!items.length) return [];
    const rows = readTab("People");
    const seen = new Set(rows.map((p) => String(p.name || "").trim().toLowerCase()));
    const created = [];
    items.forEach((it) => {
      const k = String(it.name || "").trim().toLowerCase();
      if (!k || seen.has(k)) return;
      seen.add(k);
      const propsStr = typeof it.properties === "object" && it.properties !== null
        ? JSON.stringify(it.properties) : (it.properties || "");
      const row = {
        person_id: it.person_id || uid("per"), name: it.name.trim(), note: it.note || "",
        status: it.status || "active", kind: it.kind || "entity", relationship: it.relationship || "",
        phone: it.phone || "", email: it.email || "", upi_id: it.upi_id || "", tax_id: it.tax_id || "",
        important_date: it.important_date || "", address: it.address || "", website: it.website || "",
        links: it.links || "", properties: propsStr, blueprint_id: it.blueprint_id || "",
      };
      rows.push(row);
      created.push(row);
    });
    if (created.length) writeTab("People", rows);
    return created;
  }
  async updatePerson(personId, patch) {
    const rows = readTab("People");
    const idx = rows.findIndex((p) => p.person_id === personId);
    if (idx < 0) return null;
    const oldName = rows[idx].name;
    const nextPatch = { ...patch };
    if (typeof nextPatch.properties === "object" && nextPatch.properties !== null) {
      nextPatch.properties = JSON.stringify(nextPatch.properties);
    }
    rows[idx] = { ...rows[idx], ...nextPatch };
    writeTab("People", rows);
    if (nextPatch.name !== undefined && String(nextPatch.name).trim().toLowerCase() !== String(oldName || "").trim().toLowerCase()) {
      const prop = propagatePersonRename({ splits: readTab("ExpenseSplits"), accounts: readTab("Accounts") }, oldName, nextPatch.name);
      if (prop.splitsChanged) writeTab("ExpenseSplits", prop.splits);
      if (prop.accountsChanged) writeTab("Accounts", prop.accounts);
    }
    return rows[idx];
  }
  async deletePerson(personId) {
    const people = readTab("People");
    const refs = findPersonReferences({
      people,
      accounts: readTab("Accounts"),
      txns: readTab("BankTransactions"),
      splits: readTab("ExpenseSplits"),
      goals: readTab("Goals"),
      attachments: readTab("Attachments"),
    }, personId);
    if (refs.length) {
      throw new Error(`Cannot delete entity — still referenced by ${refs.join(", ")}. Archive it instead.`);
    }
    writeTab("People", people.filter((p) => p.person_id !== personId));
  }

  async listBlueprints() { return readTab("EntityBlueprints"); }
  async addBlueprint(bp) {
    const rows = readTab("EntityBlueprints");
    const row = {
      blueprint_id: bp.blueprint_id || uid("bp"),
      name: String(bp.name || "").trim(),
      category: bp.category || "Other",
      icon: bp.icon || "🧩",
      services: typeof bp.services === "object" ? JSON.stringify(bp.services) : (bp.services || "[]"),
      fields: typeof bp.fields === "object" ? JSON.stringify(bp.fields) : (bp.fields || "[]"),
      capabilities: bp.capabilities || "",
      status: bp.status || "active",
    };
    rows.push(row);
    writeTab("EntityBlueprints", rows);
    return row;
  }
  async updateBlueprint(blueprintId, patch) {
    const rows = readTab("EntityBlueprints");
    const idx = rows.findIndex((b) => b.blueprint_id === blueprintId);
    if (idx < 0) return null;
    const next = { ...patch };
    if (typeof next.services === "object" && next.services !== null) next.services = JSON.stringify(next.services);
    if (typeof next.fields === "object" && next.fields !== null) next.fields = JSON.stringify(next.fields);
    rows[idx] = { ...rows[idx], ...next };
    writeTab("EntityBlueprints", rows);
    return rows[idx];
  }
  async deleteBlueprint(blueprintId) {
    const blueprints = readTab("EntityBlueprints");
    const refs = findBlueprintReferences({
      blueprints,
      accounts: readTab("Accounts"),
      people: readTab("People"),
    }, blueprintId);
    if (refs.length) {
      throw new Error(`Cannot delete blueprint — still referenced by ${refs.join(", ")}.`);
    }
    writeTab("EntityBlueprints", blueprints.filter((b) => b.blueprint_id !== blueprintId));
  }
  async seedBlueprintsAndCatalog() {
    const bps = readTab("EntityBlueprints");
    const missingBps = getMissingBlueprints(bps);
    if (missingBps.length) writeTab("EntityBlueprints", [...bps, ...missingBps]);
    const ppl = readTab("People");
    const missingInsts = getMissingInstitutions(ppl);
    if (missingInsts.length) writeTab("People", [...ppl, ...missingInsts]);
    return { blueprintsAdded: missingBps.length, institutionsAdded: missingInsts.length };
  }

  async listGroups() { return readTab("Groups"); }
  async addGroup(name, type = "trip", extra = {}) {
    const rows = readTab("Groups");
    const row = {
      group_id: extra.group_id || uid("grp"),
      name: String(name || "").trim(),
      type: type || "trip",
      status: extra.status || "active",
    };
    rows.push(row);
    writeTab("Groups", rows);
    return row;
  }
  async updateGroup(groupId, patch) {
    const rows = readTab("Groups");
    const idx = rows.findIndex((g) => g.group_id === groupId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    writeTab("Groups", rows);
    return rows[idx];
  }

  async listTagGroups() { return readTab("TagGroups"); }
  async addTagGroup({ name, values, suggested_categories = "" }) {
    const rows = readTab("TagGroups");
    const row = { tag_group_id: uid("tg"), name: name.trim(), values: values.trim(), suggested_categories: suggested_categories.trim(), status: "active" };
    rows.push(row);
    writeTab("TagGroups", rows);
    return row;
  }
  async updateTagGroup(tagGroupId, patch) {
    const rows = readTab("TagGroups");
    const idx = rows.findIndex((g) => g.tag_group_id === tagGroupId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    writeTab("TagGroups", rows);
    return rows[idx];
  }

  async listCategories() { return readTab("Categories"); }
  async seedDefaultCategories() {
    const rows = readTab("Categories").map((r) => ({ ...r }));
    const parentByKey = {};
    const remap = {};
    const cleaned = [];
    for (const r of rows) {
      if (!r.parent_id) {
        const k = `${r.kind || "expense"}|${(r.name || "").trim().toLowerCase()}`;
        if (parentByKey[k]) { remap[r.category_id] = parentByKey[k].category_id; continue; }
        parentByKey[k] = r;
      }
      cleaned.push(r);
    }
    cleaned.forEach((r) => { if (r.parent_id && remap[r.parent_id]) r.parent_id = remap[r.parent_id]; });
    let added = 0;
    const defIdToActual = {};
    for (const d of DEFAULT_CATEGORIES.filter((c) => !c.parent_id)) {
      const k = `${d.kind || "expense"}|${d.name.trim().toLowerCase()}`;
      if (parentByKey[k]) defIdToActual[d.category_id] = parentByKey[k].category_id;
      else { cleaned.push({ ...d }); parentByKey[k] = d; defIdToActual[d.category_id] = d.category_id; added++; }
    }
    const subKeys = new Set(cleaned.filter((r) => r.parent_id).map((r) => `${r.parent_id}|${(r.name || "").trim().toLowerCase()}`));
    for (const d of DEFAULT_CATEGORIES.filter((c) => c.parent_id)) {
      const pid = defIdToActual[d.parent_id] || d.parent_id;
      const sk = `${pid}|${d.name.trim().toLowerCase()}`;
      if (!subKeys.has(sk)) { cleaned.push({ ...d, parent_id: pid }); subKeys.add(sk); added++; }
    }
    if (added > 0 || Object.keys(remap).length > 0) writeTab("Categories", cleaned);
    return added;
  }
  async addCategory({ category_id, name, parent_id = "", kind = "expense", status = "active" }) {
    const rows = readTab("Categories");
    const row = { category_id: category_id || uid("cat"), name: String(name || "").trim(), parent_id, kind, status: status || "active" };
    rows.push(row);
    writeTab("Categories", rows);
    return row;
  }
  async updateCategory(categoryId, patch) {
    const rows = readTab("Categories");
    const idx = rows.findIndex((c) => c.category_id === categoryId);
    if (idx < 0) return null;
    const prev = rows[idx];
    rows[idx] = { ...prev, ...patch };
    writeTab("Categories", rows);
    if (patch.name !== undefined && String(patch.name).trim().toLowerCase() !== String(prev.name || "").trim().toLowerCase()) {
      const parentName = prev.parent_id ? (rows.find((r) => r.category_id === prev.parent_id)?.name || "") : "";
      const prop = propagateCategoryRename(readTab("ExpenseSplits"), { oldName: prev.name, newName: patch.name, isSubcategory: Boolean(prev.parent_id), parentName });
      if (prop.changed) writeTab("ExpenseSplits", prop.splits);
    }
    return rows[idx];
  }

  async listCheckpoints() {
    return readTab("BalanceCheckpoints").sort((a, b) => b.as_of_date.localeCompare(a.as_of_date));
  }
  async addCheckpoint({ account_id, as_of_date, recorded_balance, note = "" }) {
    const rows = readTab("BalanceCheckpoints");
    const row = { checkpoint_id: uid("chk"), account_id, as_of_date, recorded_balance: Number(recorded_balance), note: note.trim(), created_at: nowISO() };
    rows.unshift(row);
    writeTab("BalanceCheckpoints", rows);
    return row;
  }
  async updateCheckpoint(checkpointId, patch) {
    const rows = readTab("BalanceCheckpoints");
    const idx = rows.findIndex((c) => c.checkpoint_id === checkpointId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    writeTab("BalanceCheckpoints", rows);
    return rows[idx];
  }
  async deleteCheckpoint(checkpointId) {
    const rows = readTab("BalanceCheckpoints").filter((c) => c.checkpoint_id !== checkpointId);
    writeTab("BalanceCheckpoints", rows);
  }

  async listAttachments(parentId = null) {
    const rows = readTab("Attachments");
    return parentId ? rows.filter((a) => a.parent_id === parentId) : rows;
  }
  async uploadAttachment(parentType, parentId, file) {
    const rows = readTab("Attachments");
    const dataUrl = await new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.readAsDataURL(file);
    });
    const dataStr = String(dataUrl);
    if (dataStr.length > 60000) {
      throw new Error("Demo Mode supports attachments up to ~45 KB — connect Google Sheet/Drive for full file storage.");
    }
    const row = {
      attachment_id: uid("att"), parent_type: parentType, parent_id: parentId,
      file_name: file.name, mime_type: file.type || "application/octet-stream",
      drive_file_id: "demo_local", drive_url: dataStr, uploaded_at: nowISO(),
    };
    rows.unshift(row);
    writeTab("Attachments", rows);
    return row;
  }
  async addAttachmentRecord(att) {
    const rows = readTab("Attachments");
    const row = {
      attachment_id: att.attachment_id || uid("att"),
      parent_type: att.parent_type || "",
      parent_id: att.parent_id || "",
      file_name: att.file_name || "",
      mime_type: att.mime_type || "application/octet-stream",
      drive_file_id: att.drive_file_id || "",
      drive_url: att.drive_url || "",
      uploaded_at: att.uploaded_at || nowISO(),
    };
    rows.push(row);
    writeTab("Attachments", rows);
    return row;
  }

  async listMeta() { return readTab("Meta"); }
  async setMeta(key, value) {
    const rows = readTab("Meta");
    const idx = rows.findIndex((r) => r.key === key);
    const entry = { key, value: String(value), updated_at: nowISO() };
    if (idx >= 0) rows[idx] = entry;
    else rows.push(entry);
    writeTab("Meta", rows);
    return entry;
  }

  async settlePerson(personName, accountId) {
    const splits = readTab("ExpenseSplits");
    let net = 0;
    const key = personName.trim().toLowerCase();
    splits.forEach((s) => {
      const isOpen = (s.settled_status || "open") !== "settled";
      if ((s.person || "").trim().toLowerCase() === key && isOpen && isIOUOwner(s.owner)) {
        net += iouSignedAmount(s);
        s.settled_status = "settled";
      }
    });
    writeTab("ExpenseSplits", splits);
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

  async listGoals() { return readTab("Goals"); }
  async addGoal(g) {
    const rows = readTab("Goals");
    const row = {
      goal_id: g.goal_id || uid("goal"), name: (g.name || "").trim(), goal_type: g.goal_type || "buffer",
      target_amount: Number(g.target_amount || 0), target_pct: Number(g.target_pct || 0),
      horizon_filter: g.horizon_filter || "", purpose_filter: g.purpose_filter || "",
      liquidity_filter: g.liquidity_filter || "",
      linked_account_ids: g.linked_account_ids || "", linked_entity_ids: g.linked_entity_ids || "",
      target_date: g.target_date || "", status: g.status || "active", note: g.note || "",
    };
    rows.push(row);
    writeTab("Goals", rows);
    return row;
  }
  async updateGoal(goalId, patch) {
    const rows = readTab("Goals");
    const idx = rows.findIndex((g) => g.goal_id === goalId);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch };
    writeTab("Goals", rows);
    return rows[idx];
  }
  async deleteGoal(goalId) {
    writeTab("Goals", readTab("Goals").filter((g) => g.goal_id !== goalId));
  }
}
