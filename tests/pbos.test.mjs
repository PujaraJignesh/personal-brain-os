import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  HEADERS, TXN_TYPES, DEFAULT_BLUEPRINTS, DEFAULT_INSTITUTIONS, DEFAULT_CATEGORIES,
  formatAccountDisplayName, applyAccountMerge, unlinkDeletedTxns,
  syncAccountFlatAndProps, propagatePersonRename, propagateCategoryRename,
  getMissingBlueprints, getMissingInstitutions,
} from "../adapters/storage.js";
import {
  advanceCycleDateISO, nextAnnualDateISO, nextMonthlyDayISO,
  computeUpcomingNoticesFromData, buildIcsContent,
} from "../domain/notices.js";
import { computeHoldingStatsFromData } from "../domain/holdings.js";
import { parseCSVText, normalizeStmtDate, assignStatementTimes, markPdfDuplicates, parseBankPdfPages, ocrWordsToPdfItems } from "../domain/importers.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const lsStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
  setItem: (k, v) => lsStore.set(k, String(v)),
  removeItem: (k) => lsStore.delete(k),
};

const { LocalDemoAdapter } = await import("../adapters/local_demo.js");
const { GoogleSheetsAdapter } = await import("../adapters/google_sheets.js");

function extractPublicMethods(src, className) {
  const idx = src.indexOf(`export class ${className}`);
  const body = src.slice(idx);
  const skip = new Set(["constructor", "if", "for", "switch", "while", "catch"]);
  return new Set(
    [...body.matchAll(/^\s{2}(?:async\s+)?([a-zA-Z][a-zA-Z0-9_]*)\s*\(/gm)]
      .map((m) => m[1])
      .filter((m) => !m.startsWith("_") && !skip.has(m))
  );
}

test("Schema & catalog integrity", () => {
  assert.ok(TXN_TYPES.includes("tds_credit"), "TXN_TYPES must include tds_credit");
  assert.ok(DEFAULT_BLUEPRINTS.length >= 15);
  assert.ok(DEFAULT_INSTITUTIONS.some((i) => i.name === "ICICI Bank" && i.blueprint_id === "bp_bank"));
  assert.ok(DEFAULT_INSTITUTIONS.some((i) => i.name === "CDSL" && i.blueprint_id === "bp_depository"));
  assert.ok(DEFAULT_INSTITUTIONS.some((i) => i.name === "Zerodha" && i.blueprint_id === "bp_platform"));

  assert.equal(
    formatAccountDisplayName({ institutionName: "ICICI Bank", blueprintName: "Savings Account", accountRef: "9876541234" }),
    "ICICI Bank · Savings (••1234)"
  );
  assert.equal(
    formatAccountDisplayName({ label: "Amazon Pay ICICI", institutionName: "ICICI Bank", blueprintName: "Credit Card", accountRef: "4321" }),
    "Amazon Pay ICICI (••4321)"
  );
  assert.equal(
    formatAccountDisplayName({ label: "Salary A/C", institutionName: "ICICI Bank", blueprintName: "Savings Account", accountRef: "1234" }),
    "ICICI Bank · Salary A/C (••1234)"
  );
});

test("Adapter method parity (LocalDemoAdapter vs GoogleSheetsAdapter)", () => {
  const demoSrc = fs.readFileSync(path.join(ROOT, "adapters", "local_demo.js"), "utf8");
  const gsSrc = fs.readFileSync(path.join(ROOT, "adapters", "google_sheets.js"), "utf8");
  const demoMethods = extractPublicMethods(demoSrc, "LocalDemoAdapter");
  const gsMethods = extractPublicMethods(gsSrc, "GoogleSheetsAdapter");
  const onlyDemo = [...demoMethods].filter((m) => !gsMethods.has(m)).sort();
  const onlyGs = [...gsMethods].filter((m) => !demoMethods.has(m)).sort();
  assert.deepEqual(onlyDemo, ["resetDemo"]);
  assert.deepEqual(onlyGs, ["backupJsonToDrive", "signOut"]);
});

test("LocalDemoAdapter seed hygiene, categories, duplicates, relationships & merge", async () => {
  lsStore.clear();
  const demo = new LocalDemoAdapter();
  await demo.init();

  const bps = await demo.listBlueprints();
  const people = await demo.listPeople();
  assert.equal(getMissingBlueprints(bps).length, 0);
  assert.equal(getMissingInstitutions(people).length, 0);

  // Generic demo hygiene + canonical categories
  const allDemoJson = JSON.stringify({
    people: await demo.listPeople(),
    tasks: await demo.listTasks(),
    inbox: await demo.listInbox(),
    splits: await demo.listExpenseSplits(),
  });
  assert.ok(!/Close Yes Bank|Rahul|Passport|v4 household/i.test(allDemoJson), "Demo seed must stay generic");
  const rootCatNames = new Set(DEFAULT_CATEGORIES.filter((c) => !c.parent_id).map((c) => c.name));
  for (const s of await demo.listExpenseSplits()) {
    assert.ok(rootCatNames.has(s.category), `Demo split category '${s.category}' should be canonical`);
  }

  // Duplicate guard & multiple distinct accounts under 1 Customer ID
  await assert.rejects(
    () => demo.addAccount({
      name: "Different Label Same Ref", blueprint_id: "bp_savings",
      relationship_id: "ent_rel_icici", institution_id: "ent_bank_icici", account_ref: "1234",
    }),
    /already exists/
  );
  const acc2 = await demo.addAccount({
    name: formatAccountDisplayName({ institutionName: "ICICI Bank", blueprintName: "Savings Account", accountRef: "9999" }),
    blueprint_id: "bp_savings", relationship_id: "ent_rel_icici", institution_id: "ent_bank_icici", account_ref: "9999",
  });
  const cc1 = await demo.addAccount({
    name: formatAccountDisplayName({ label: "Coral", institutionName: "ICICI Bank", blueprintName: "Credit Card", accountRef: "4321" }),
    blueprint_id: "bp_credit_card", relationship_id: "ent_rel_icici", institution_id: "ent_bank_icici", account_ref: "4321",
    credit_limit: 200000, billing_day: 15, due_day: 5,
  });
  assert.ok(acc2.account_id && cc1.account_id);

  // Batch rejects blank account_id (P1-5) and populates updated_at (P1-4)
  await assert.rejects(() => demo.addBankTransactionsBatch([{ amount: 10, direction: "debit" }]), /missing account_id/i);
  const [bt] = await demo.addBankTransactionsBatch([{ account_id: acc2.account_id, amount: 500, direction: "debit", raw_description: "Merge test" }]);
  assert.ok(bt.updated_at);
  await demo.addCheckpoint({ account_id: acc2.account_id, as_of_date: "2026-12-01", recorded_balance: 1000 });
  await demo.addAttachmentRecord({ attachment_id: "att_m1", parent_type: "account", parent_id: acc2.account_id, file_name: "a.pdf", drive_url: "https://drive.google.com/a" });
  await demo.addAccount({ account_id: "acc_fd_m", name: "FD Merge", type: "fd", payout_account_id: acc2.account_id });

  await demo.mergeAccount(acc2.account_id, "acc_icici");
  assert.ok(!(await demo.listAccounts()).some((a) => a.account_id === acc2.account_id));
  assert.equal((await demo.listBankTransactions()).find((t) => t.txn_id === bt.txn_id).account_id, "acc_icici");
  assert.equal((await demo.listCheckpoints()).find((c) => c.as_of_date === "2026-12-01").account_id, "acc_icici");
  assert.equal((await demo.listAccounts()).find((a) => a.account_id === "acc_fd_m").payout_account_id, "acc_icici");
  assert.equal((await demo.listAttachments()).find((a) => a.attachment_id === "att_m1").parent_id, "acc_icici");
});

test("LocalDemoAdapter settlePerson (incl. reimbursement), guards, unlink & lossless restore helpers", async () => {
  lsStore.clear();
  const demo = new LocalDemoAdapter();
  await demo.init();

  await demo.addBankTransaction({ txn_id: "t1", date: "2026-12-01", account_id: "acc_icici", amount: 1000, direction: "debit", raw_description: "Paid" });
  await demo.addBankTransaction({ txn_id: "t2", date: "2026-12-02", account_id: "acc_icici", amount: 400, direction: "credit", raw_description: "Reimb" });
  await demo.saveTransactionSplits("t1", [{ amount: 1000, owner: "receivable", person: "Acme Co", category: "" }]);
  await demo.saveTransactionSplits("t2", [{ amount: 400, owner: "reimbursement", person: "Acme Co", category: "Reimbursement" }]);
  assert.equal(await demo.settlePerson("Acme Co", "acc_icici"), 600);
  assert.ok((await demo.listExpenseSplits()).filter((s) => s.person === "Acme Co").every((s) => s.settled_status === "settled"));

  // ID/status preservation & idempotent restoreSplitsBatch
  assert.equal((await demo.addGroup("Trip", "trip", { group_id: "grp_x", status: "archived" })).group_id, "grp_x");
  assert.equal((await demo.addGoal({ goal_id: "goal_x", name: "EF", target_amount: 100 })).goal_id, "goal_x");
  const tsk = await demo.addTask({ id: "tsk_x", title: "Done", status: "done", created_at: "2025-01-01T00:00:00Z" });
  assert.equal(tsk.status, "done");
  assert.equal((await demo.addInbox("Cap", "quick", { id: "inb_x", status: "converted", converted_ref: "tsk_x" })).status, "converted");
  assert.equal((await demo.addCategory({ category_id: "cat_x", name: "CatX", kind: "expense" })).category_id, "cat_x");

  await demo.addBankTransaction({ txn_id: "t_sp", date: "2026-12-03", account_id: "acc_icici", amount: 500, direction: "debit", raw_description: "Split" });
  assert.equal(await demo.restoreSplitsBatch([
    { split_id: "sp1", txn_id: "t_sp", amount: 300, owner: "self", category: "Food & Groceries" },
    { split_id: "sp2", txn_id: "t_sp", amount: 200, owner: "self", category: "Other" },
  ]), 2);
  assert.equal(await demo.restoreSplitsBatch([{ split_id: "sp1", txn_id: "t_sp", amount: 300 }]), 0);
  const spTxn = (await demo.listBankTransactions()).find((t) => t.txn_id === "t_sp");
  assert.equal(spTxn.reconcile_status, "split");
  assert.ok(spTxn.updated_at);

  // Reference guards & transfer peer unlink
  await assert.rejects(() => demo.deleteAccount("acc_icici"), /Cannot delete account/);
  await assert.rejects(() => demo.deletePerson("ent_bank_icici"), /Cannot delete entity/);
  await assert.rejects(() => demo.deleteBlueprint("bp_savings"), /Cannot delete blueprint/);
  const [outT, inT] = await demo.addTransfer({ date: "2026-12-04", from_account_id: "acc_icici", to_account_id: "acc_axis", amount: 250, note: "xfer" });
  assert.ok(outT.updated_at && inT.updated_at);
  await demo.deleteBankTransaction(outT.txn_id);
  assert.equal((await demo.listBankTransactions()).find((t) => t.txn_id === inT.txn_id).transfer_ref, "");

  // Pure helper unit check
  const m = applyAccountMerge({
    accounts: [{ account_id: "a", name: "A" }, { account_id: "b", name: "B" }],
    txns: [], splits: [], checkpoints: [], goals: [], people: [], attachments: [],
  }, "a", "b");
  assert.equal(m.accounts.length, 1);
  const u = unlinkDeletedTxns([{ txn_id: "p1", transfer_ref: "p2" }, { txn_id: "p2", transfer_ref: "p1" }], new Set(["p1"]));
  assert.equal(u.txns[0].transfer_ref, "");
});

test("GoogleSheetsAdapter: fresh 29-col create, write-before-clear, numeric coercion, memory-only token & 401 cap", async () => {
  lsStore.clear();
  lsStore.set("pbos_google_token", "legacy_persisted_tok");
  lsStore.set("pbos_google_token_exp", String(Date.now() + 3600_000));

  const gs = new GoogleSheetsAdapter("client_id");
  assert.equal(globalThis.localStorage.getItem("pbos_google_token"), null, "SEC-01: constructor must purge legacy localStorage token");
  assert.equal(gs.token, null);

  let authCalls = 0;
  globalThis.window = {
    google: {
      accounts: {
        oauth2: {
          initTokenClient: ({ callback }) => ({
            requestAccessToken: () => {
              authCalls++;
              callback({ access_token: `mem_tok_${authCalls}`, expires_in: 3600 });
            },
          }),
        },
      },
    },
  };

  const calls = [];
  let scenario = "fresh_create";
  let gridFailOnce = false;
  let hits401 = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || "GET";
    const body = opts.body && typeof opts.body === "string" ? JSON.parse(opts.body) : null;
    calls.push({ method, url: String(url), body });
    const json = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data, text: async () => JSON.stringify(data) });

    if (scenario === "fresh_create") {
      if (String(url).includes("/drive/v3/files?")) return json({ files: [] });
      if (method === "POST" && String(url) === "https://sheets.googleapis.com/v4/spreadsheets") {
        const accSheet = body.sheets.find((s) => s.properties.title === "Accounts");
        assert.ok(accSheet.properties.gridProperties.columnCount >= HEADERS.Accounts.length);
        return json({ spreadsheetId: "ss_test" });
      }
      return json({});
    }
    if (scenario === "overwrite_expand") {
      if (gridFailOnce && method === "PUT" && String(url).includes("!A2:")) {
        gridFailOnce = false;
        return json({ error: { message: "exceeds grid limits" } }, 400);
      }
      if (String(url).includes("?fields=")) {
        return json({ sheets: [{ properties: { title: "Tasks", sheetId: 7, gridProperties: { rowCount: 2, columnCount: 10 } } }] });
      }
      return json({});
    }
    if (scenario === "overwrite_fail") {
      if (method === "PUT" && String(url).includes("!A2:")) {
        return json({ error: "boom" }, 500);
      }
      return json({});
    }
    if (scenario === "num_cols") {
      return json({
        values: [
          ["g1", "EF", "buffer", "100000", "25", "", "", "", "", "", "", "active", ""],
        ],
      });
    }
    if (scenario === "opt_num_cols") {
      return json({
        values: [
          ["a1", "Card", "credit_card", "0", "INR", "active", "200000", "15", "", "off", "Self"],
        ],
      });
    }
    if (scenario === "settle") {
      return json({
        values: [
          ["s1", "t1", "2026-12-01", "", "", "Paid", "1000", "receivable", "Beta Co", "", "Essential", "", "", "open"],
          ["s2", "t2", "2026-12-02", "Reimbursement", "", "Reimb", "350", "reimbursement", "Beta Co", "", "Essential", "", "", "open"],
        ],
      });
    }
    if (scenario === "loop_401") {
      hits401++;
      return json({ error: "unauthorized" }, 401);
    }
    return json({});
  };

  try {
    await gs._ensureSpreadsheet();
    assert.equal(gs.spreadsheetId, "ss_test");
    assert.equal(globalThis.localStorage.getItem("pbos_google_token"), null, "SEC-01: token must stay strictly in memory");

    // P0-3: expand + write-before-clear
    calls.length = 0;
    scenario = "overwrite_expand";
    gridFailOnce = true;
    await gs._overwriteTab("Tasks", [{ id: "t1", title: "A" }, { id: "t2", title: "B" }]);
    const lastPutIdx = calls.map((c, i) => (c.method === "PUT" && c.url.includes("!A2:") ? i : -1)).filter((i) => i >= 0).pop();
    const clearIdx = calls.findIndex((c) => c.url.includes(":clear"));
    assert.ok(lastPutIdx >= 0 && clearIdx > lastPutIdx);
    assert.ok(calls.some((c) => c.body?.requests?.[0]?.appendDimension?.dimension === "ROWS"));
    assert.ok(calls[clearIdx].url.includes("!A4:AZ:clear"));

    // P0-3: failed PUT never clears
    calls.length = 0;
    scenario = "overwrite_fail";
    await assert.rejects(() => gs._overwriteTab("Tasks", [{ id: "t1" }]), /boom/);
    assert.ok(!calls.some((c) => c.url.includes(":clear")));

    // P1-4: required & optional numeric coercion
    scenario = "num_cols";
    const [goal] = await gs.listGoals();
    assert.strictEqual(goal.target_amount, 100000);
    assert.strictEqual(goal.target_pct, 25);

    scenario = "opt_num_cols";
    const [acc] = await gs.listAccounts();
    assert.strictEqual(acc.credit_limit, 200000);
    assert.strictEqual(acc.billing_day, 15);
    assert.strictEqual(acc.due_day, "");

    // P1-5: batch rejects missing account_id
    await assert.rejects(() => gs.addBankTransactionsBatch([{ amount: 50, direction: "debit" }]), /missing account_id/i);

    // P0-4: settlePerson handles reimbursement
    scenario = "settle";
    assert.equal(await gs.settlePerson("Beta Co", null), 650);

    // P1-8: bounded 401 retry
    scenario = "loop_401";
    hits401 = 0;
    await assert.rejects(() => gs._fetch("https://sheets.googleapis.com/v4/spreadsheets/x"), /Google API 401/);
    assert.equal(hits401, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Domain modules: FIFO tax lots, notices/ICS, importers, sync & rename propagation", async () => {
  // P1-9: canonical sync between flat Accounts cols and properties JSON
  const synced = syncAccountFlatAndProps({
    credit_limit: "", billing_day: "", due_day: "", account_ref: "",
    properties: JSON.stringify({ credit_limit: 150000, billing_day: 12, due_day: 2, last4: "4321" }),
  });
  assert.equal(synced.creditLimit, 150000);
  assert.equal(synced.billingDay, 12);
  assert.equal(synced.dueDay, 2);
  assert.equal(synced.accountRef, "4321");

  // P1-10: rename propagation for Person & Category
  const pr = propagatePersonRename({
    splits: [{ person: "Old Co", amount: 100 }],
    accounts: [{ owner_person: "Old Co" }],
  }, "Old Co", "New Co");
  assert.equal(pr.splitsChanged, true);
  assert.equal(pr.accountsChanged, true);
  assert.equal(pr.splits[0].person, "New Co");
  assert.equal(pr.accounts[0].owner_person, "New Co");

  const cr = propagateCategoryRename(
    [{ category: "Food", subcategory: "Snacks" }, { category: "Travel", subcategory: "Snacks" }],
    { oldName: "Snacks", newName: "Tiffin", isSubcategory: true, parentName: "Food" }
  );
  assert.equal(cr.changed, true);
  assert.equal(cr.splits[0].subcategory, "Tiffin");
  assert.equal(cr.splits[1].subcategory, "Snacks");

  // P1-7: FIFO tax-lot matching (LTCG >365d vs STCG <=365d) + unrounded precision
  const hs = computeHoldingStatsFromData("ent_bond", {
    people: [{ person_id: "ent_bond", properties: JSON.stringify({ is_holding: "true", current_nav: 15 }) }],
    accounts: [{ account_id: "acc_dm", type: "demat" }],
    splits: [],
    txns: [
      { txn_id: "b1", date: "2024-01-01", account_id: "acc_dm", direction: "credit", amount: 1000, units: 100, reconcile_status: "ignored", holding_entity_id: "ent_bond", raw_description: "Buy 1" },
      { txn_id: "b2", date: "2026-06-01", account_id: "acc_dm", direction: "credit", amount: 1200, units: 100, reconcile_status: "ignored", holding_entity_id: "ent_bond", raw_description: "Buy 2" },
      { txn_id: "s1", date: "2026-09-01", account_id: "acc_dm", direction: "debit", amount: 2250, units: 150, reconcile_status: "ignored", holding_entity_id: "ent_bond", raw_description: "Sell 150" },
    ],
  });
  // Sold 150 @ ₹15 = ₹2250: 100 from b1 @ ₹10 (LTCG +₹500) + 50 from b2 @ ₹12 (STCG +₹150)
  assert.equal(hs.totalUnits, 50);
  assert.equal(hs.fifoLTCG, 500);
  assert.equal(hs.fifoSTCG, 150);
  assert.equal(hs.fifoRealizedGain, 650);
  assert.equal(hs.fifoOpenLots.length, 1);
  assert.equal(hs.fifoOpenLots[0].costBasis, 600);
  assert.equal(hs.totalInvested, 600);
  assert.equal(hs.netReturn, 800, "netReturn includes fifoRealizedGain (650) + unrealizedPnl (150)");

  // Notices, cycle advance, leap year & ICS
  assert.equal(advanceCycleDateISO("2026-01-31", { frequency: "Monthly" }), "2026-02-28");
  assert.equal(advanceCycleDateISO("2026-03-15", { frequency: "Annual" }), "2027-03-15");
  assert.equal(advanceCycleDateISO("2026-03-15", { intervalMonths: 6 }), "2026-09-15");
  assert.equal(nextAnnualDateISO("2000-02-29", "2026-03-01"), "2027-02-28");
  assert.equal(nextMonthlyDayISO(31, "2026-02-01"), "2026-02-28");

  const notices = computeUpcomingNoticesFromData({
    today: "2026-12-20",
    windowDays: 45,
    people: [{
      person_id: "ent_pol", name: "Health Policy", status: "active", blueprint_id: "bp_notice",
      properties: JSON.stringify({ next_due_date: "2026-12-30", frequency: "Annual", expected_amount: 18000 }),
    }],
    accounts: [],
    parseEntityProps: (p) => JSON.parse(p.properties || "{}"),
    inferEntityBlueprintId: (p) => p.blueprint_id,
    getBlueprintObj: () => ({ name: "Policy", fieldsArr: [] }),
    isPersonEntity: () => false,
    inferAccountBlueprintId: () => "bp_savings",
  });
  assert.equal(notices.length, 1);
  assert.equal(notices[0].advanceField, "next_due_date");
  assert.equal(notices[0].nextCycleDate, "2027-12-30");
  const ics = buildIcsContent(notices[0], "2026-12-20", "2026-12-20T00:00:00.000Z");
  assert.match(ics, /RRULE:FREQ=YEARLY/);
  assert.match(ics, /BEGIN:VALARM/);

  // Importers
  assert.deepEqual(parseCSVText('a,"b,c",d\r\n1,"2""3",4'), [["a", "b,c", "d"], ["1", '2"3', "4"]]);
  assert.equal(normalizeStmtDate("05-Mar-26"), "2026-03-05");
  assert.equal(normalizeStmtDate("31/12/2025"), "2025-12-31");
  const timed = assignStatementTimes([{ date: "2026-12-01" }, { date: "2026-12-01" }]);
  assert.equal(timed[0].time, "00:01");
  assert.equal(timed[1].time, "00:02");

  // Occurrence-aware PDF duplicate matching (same-day ATM pulls stay checked!)
  const pdfRows = Array.from({ length: 4 }, () => ({
    date: "2026-02-13", direction: "debit", amount: 10000, description: "ATM-CASH/BOPAL",
  }));
  const fresh = markPdfDuplicates(pdfRows, [], "acc_axis");
  assert.equal(fresh.filter((r) => r.include).length, 4, "Fresh PDF keeps all 4 ATM pulls");
  const partial = markPdfDuplicates(pdfRows, [
    { date: "2026-02-13", account_id: "acc_axis", direction: "debit", amount: 10000, raw_description: "ATM-CASH/BOPAL" },
    { date: "2026-02-13", account_id: "acc_icici", direction: "debit", amount: 10000, raw_description: "ATM-CASH/BOPAL" },
  ], "acc_axis");
  assert.equal(partial.filter((r) => r.isDup).length, 1, "Only 1 matching row on SAME account marked DUP");
  assert.equal(partial.filter((r) => r.include).length, 3, "Remaining 3 ATM pulls stay checked");
  const reimp = markPdfDuplicates(pdfRows, Array.from({ length: 4 }, () => ({
    date: "2026-02-13", account_id: "acc_axis", direction: "debit", amount: 10000, raw_description: "ATM-CASH/BOPAL",
  })), "acc_axis");
  assert.equal(reimp.filter((r) => r.isDup).length, 4, "Re-import of exact same 4 marks all 4 DUP");

  // Multi-date B/F + 0.00 withdrawal + deposit + Running Balance column guard (Yes Bank layout)
  const samplePages = [{
    borders: [500, 470, 440, 410],
    items: [
      { x: 40, y: 485, str: "Transaction Date" },
      { x: 105, y: 485, str: "Value Date" },
      { x: 170, y: 485, str: "Description" },
      { x: 320, y: 485, str: "Withdrawals" },
      { x: 390, y: 485, str: "Deposits" },
      { x: 460, y: 485, str: "Running Balance" },
      // B/F row with two dates and only running balance
      { x: 40, y: 455, str: "01/06/2026" },
      { x: 105, y: 455, str: "01/06/2026" },
      { x: 170, y: 455, str: "B/F ..." },
      { x: 495, y: 455, str: "10,962.91" },
      // Real deposit row with 0.00 withdrawal, 68.00 deposit, 11,030.91 running balance
      { x: 40, y: 425, str: "01/07/2026" },
      { x: 105, y: 425, str: "30/06/2026" },
      { x: 170, y: 425, str: "Credit Interest Capitalised on SB A/c" },
      { x: 350, y: 425, str: "0.00" },
      { x: 420, y: 425, str: "68.00" },
      { x: 495, y: 425, str: "11,030.91" },
    ],
  }];
  const parsedPdf = parseBankPdfPages(samplePages);
  assert.equal(parsedPdf.length, 1, "B/F row with two dates must be skipped");
  assert.equal(parsedPdf[0].date, "2026-07-01");
  assert.equal(parsedPdf[0].amount, 68, "Must pick Deposit 68.00, not Running Balance 11,030.91");
  assert.equal(parsedPdf[0].direction, "credit");

  // Outer-frame-only borders fallback to line-based parser (must NOT yield 0 transactions)
  const fallbackPages = [{
    borders: [700, 600, 100],
    items: [
      { x: 40, y: 650, str: "Statement Of Transactions" },
      { x: 40, y: 550, str: "Transaction Date" },
      { x: 320, y: 550, str: "Withdrawals" },
      { x: 390, y: 550, str: "Deposits" },
      { x: 460, y: 550, str: "Running Balance" },
      { x: 40, y: 520, str: "01/02/2024" },
      { x: 105, y: 520, str: "01/02/2024" },
      { x: 170, y: 520, str: "B/F ..." },
      { x: 495, y: 520, str: "12,160.10" },
      { x: 40, y: 490, str: "03/02/2024" },
      { x: 105, y: 490, str: "03/02/2024" },
      { x: 170, y: 490, str: "UPI/403447937268/Sample Merchant" },
      { x: 350, y: 490, str: "1,885.00" },
      { x: 420, y: 490, str: "0.00" },
      { x: 495, y: 490, str: "10,275.10" },
      { x: 40, y: 460, str: "05/02/2024" },
      { x: 105, y: 460, str: "05/02/2024" },
      { x: 170, y: 460, str: "NEFT Cr-SAMPLE EMPLOYER" },
      { x: 350, y: 460, str: "0.00" },
      { x: 420, y: 460, str: "34,800.00" },
      { x: 495, y: 460, str: "44,063.10" },
    ],
  }];
  const fb = parseBankPdfPages(fallbackPages);
  assert.equal(fb.length, 2, "Fallback line-based parser recovers both transactions");
  assert.equal(fb[0].amount, 1885);
  assert.equal(fb[0].direction, "debit");
  assert.equal(fb[1].amount, 34800);
  assert.equal(fb[1].direction, "credit");

  // Reversal (negative withdrawal -> credit), Deposits-before-Withdrawals (DD-Mon-YYYY), & trailing no-balance footer skip
  const revAndOrderPages = [{
    borders: [600, 570, 540, 510, 480, 450],
    items: [
      { x: 40, y: 585, str: "Transaction Date" },
      { x: 110, y: 585, str: "Description" },
      { x: 310, y: 585, str: "Deposits" },
      { x: 385, y: 585, str: "Withdrawals" },
      { x: 465, y: 585, str: "Running Balance" },
      { x: 40, y: 555, str: "01-Jan-2023" },
      { x: 110, y: 555, str: "B/F ..." },
      { x: 495, y: 555, str: "50,000.00" },
      { x: 40, y: 525, str: "02-Jan-2023" },
      { x: 110, y: 525, str: "ATM Cash Withdrawal" },
      { x: 340, y: 525, str: "0.00" },
      { x: 410, y: 525, str: "10,000.00" },
      { x: 495, y: 525, str: "40,000.00" },
      { x: 40, y: 495, str: "02-Jan-2023" },
      { x: 110, y: 495, str: "ATM Cash Reversal" },
      { x: 340, y: 495, str: "0.00" },
      { x: 410, y: 495, str: "-10,000.00" },
      { x: 495, y: 495, str: "50,000.00" },
      // Trailing non-transaction row with date + single amount, no running balance
      { x: 40, y: 465, str: "02-Jan-2023" },
      { x: 410, y: 465, str: "7.40" },
    ],
  }];
  const revParsed = parseBankPdfPages(revAndOrderPages);
  assert.equal(revParsed.length, 2, "Must skip B/F and no-balance trailing row");
  assert.equal(revParsed[0].date, "2023-01-02");
  assert.equal(revParsed[0].amount, 10000);
  assert.equal(revParsed[0].direction, "debit");
  assert.equal(revParsed[1].amount, 10000);
  assert.equal(revParsed[1].direction, "credit", "Negative withdrawal must parse as credit reversal");

  // Axis-style regression (Particulars | Debit | Credit | Balance, blank opposite column)
  const axisPages = [{
    borders: [500, 470, 440, 410],
    items: [
      { x: 40, y: 485, str: "Tran Date" },
      { x: 110, y: 485, str: "Particulars" },
      { x: 310, y: 485, str: "Debit" },
      { x: 385, y: 485, str: "Credit" },
      { x: 465, y: 485, str: "Balance" },
      { x: 40, y: 455, str: "15-03-2025" },
      { x: 110, y: 455, str: "ATM-CASH/SAMPLE" },
      { x: 330, y: 455, str: "10,000.00" },
      { x: 490, y: 455, str: "25,000.00" },
      { x: 40, y: 425, str: "31-03-2025" },
      { x: 110, y: 425, str: "Int.Pd" },
      { x: 405, y: 425, str: "215.00" },
      { x: 490, y: 425, str: "25,215.00" },
    ],
  }];
  const axisParsed = parseBankPdfPages(axisPages);
  assert.equal(axisParsed.length, 2, "Axis-style layout must remain unaffected");
  assert.equal(axisParsed[0].direction, "debit");
  assert.equal(axisParsed[0].amount, 10000);
  assert.equal(axisParsed[1].direction, "credit");
  assert.equal(axisParsed[1].amount, 215);

  // OCR word-box conversion (top-down -> bottom-up, split comma/date, .oo -> .00) + balOk flag
  const ocrItems = ocrWordsToPdfItems([
    { text: "Transaction", bbox: { x0: 100, y0: 100, x1: 200, y1: 120 } },
    { text: "Date", bbox: { x0: 205, y0: 100, x1: 240, y1: 120 } },
    { text: "Withdrawals", bbox: { x0: 800, y0: 100, x1: 900, y1: 120 } },
    { text: "Deposits", bbox: { x0: 975, y0: 100, x1: 1050, y1: 120 } },
    { text: "Running", bbox: { x0: 1150, y0: 100, x1: 1220, y1: 120 } },
    { text: "Balance", bbox: { x0: 1225, y0: 100, x1: 1300, y1: 120 } },
    { text: "01", bbox: { x0: 100, y0: 160, x1: 120, y1: 180 } },
    { text: "/05/2020", bbox: { x0: 124, y0: 160, x1: 200, y1: 180 } },
    { text: "B/F", bbox: { x0: 350, y0: 160, x1: 390, y1: 180 } },
    { text: "10,000.oo", bbox: { x0: 1180, y0: 160, x1: 1290, y1: 180 } },
    { text: "01105/2020", bbox: { x0: 100, y0: 220, x1: 200, y1: 240 } },
    { text: "Sample", bbox: { x0: 350, y0: 220, x1: 420, y1: 240 } },
    { text: "1", bbox: { x0: 820, y0: 220, x1: 830, y1: 240 } },
    { text: ",500.oo", bbox: { x0: 835, y0: 220, x1: 900, y1: 240 } },
    { text: "0.00", bbox: { x0: 1000, y0: 220, x1: 1040, y1: 240 } },
    { text: "8,500.00", bbox: { x0: 1180, y0: 220, x1: 1290, y1: 240 } },
    // Deliberately corrupted balance to verify balOk === false flag
    { text: "02/05/2020", bbox: { x0: 100, y0: 280, x1: 200, y1: 300 } },
    { text: "Sample", bbox: { x0: 350, y0: 280, x1: 420, y1: 300 } },
    { text: "500.00", bbox: { x0: 820, y0: 280, x1: 880, y1: 300 } },
    { text: "0.00", bbox: { x0: 1000, y0: 280, x1: 1040, y1: 300 } },
    { text: "8,100.00", bbox: { x0: 1180, y0: 280, x1: 1290, y1: 300 } },
  ], 1500, 2.5);
  const ocrParsed = parseBankPdfPages([{ items: ocrItems, borders: [] }]);
  assert.equal(ocrParsed.length, 2, "OCR items must parse cleanly via parseBankPdfPages");
  assert.equal(ocrParsed[0].date, "2020-05-01");
  assert.equal(ocrParsed[0].amount, 1500);
  assert.equal(ocrParsed[0].direction, "debit");
  assert.equal(ocrParsed[0].balOk, true, "Exact running balance must set balOk = true");
  assert.equal(ocrParsed[1].balOk, false, "Mismatched OCR balance must set balOk = false");

  // B/F merged with first real txn in same border box + TERM DEPOSITS DETAILS end-section stop
  const endSectionPages = [{
    borders: [600, 520, 480, 440, 400],
    items: [
      { x: 40, y: 580, str: "Transaction Date" },
      { x: 110, y: 580, str: "Description" },
      { x: 320, y: 580, str: "Withdrawals" },
      { x: 390, y: 580, str: "Deposits" },
      { x: 465, y: 580, str: "Running Balance" },
      // B/F and first transaction inside ONE box (no border between y=555 and y=540)
      { x: 40, y: 555, str: "01/12/2018" },
      { x: 110, y: 555, str: "B/F ..." },
      { x: 410, y: 555, str: "0.00" },
      { x: 495, y: 555, str: "12,914.37" },
      { x: 40, y: 540, str: "04/12/2018" },
      { x: 110, y: 540, str: "SAMPLE STORE" },
      { x: 340, y: 540, str: "113.30" },
      { x: 410, y: 540, str: "0.00" },
      { x: 495, y: 540, str: "12,801.07" },
      // Summary end marker followed by Term Deposits table (must NOT leak FD principals as debits)
      { x: 40, y: 500, str: "Opening Balance: 12,914.37 Total Withdrawals: 113.30 Closing Balance: 12,801.07" },
      { x: 40, y: 460, str: "TERM DEPOSITS DETAILS AS ON" },
      { x: 40, y: 420, str: "31/12/2018" },
      { x: 110, y: 420, str: "FD Principal" },
      { x: 340, y: 420, str: "50,000.00" },
      { x: 495, y: 420, str: "50,000.00" },
    ],
  }];
  const esParsed = parseBankPdfPages(endSectionPages);
  assert.equal(esParsed.length, 1, "Must recover txn merged with B/F and stop before TERM DEPOSITS DETAILS");
  assert.equal(esParsed[0].date, "2018-12-04");
  assert.equal(esParsed[0].amount, 113.3);
  assert.equal(esParsed[0].direction, "debit");

  // P3-7: Demo attachment >45 KB rejects instead of silently truncating
  const origFR = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsDataURL() {
      this.result = "data:application/octet-stream;base64," + "A".repeat(70000);
      this.onload();
    }
  };
  try {
    lsStore.clear();
    const demo = new LocalDemoAdapter();
    await demo.init();
    await assert.rejects(() => demo.uploadAttachment("account", "acc_icici", { name: "big.pdf", type: "application/pdf" }), /45 KB/);
  } finally {
    globalThis.FileReader = origFR;
  }
});

test("Static security, duplicate-function, CSP & version-stamp checks", () => {
  const appSrc = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const htmlSrc = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const swSrc = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");

  // Every top-level function declaration in app.js must be unique (ES modules reject duplicates!)
  const fnCounts = new Map();
  for (const m of appSrc.matchAll(/^(?:async\s+)?function\s+([a-zA-Z0-9_]+)\s*\(/gm)) {
    fnCounts.set(m[1], (fnCounts.get(m[1]) || 0) + 1);
  }
  const dupFns = [...fnCounts.entries()].filter(([, c]) => c > 1);
  assert.deepEqual(dupFns, [], `Duplicate top-level functions in app.js: ${JSON.stringify(dupFns)}`);
  assert.match(appSrc, /source:\s*"split_xfer",\s*\r?\n\s*reconcile_status:\s*"ignored"/);

  // Extract & verify esc() and safeUrl() behavior
  const escFn = appSrc.match(/function esc\(s\)\s*\{[\s\S]*?\n\}/)?.[0];
  const safeUrlFn = appSrc.match(/function safeUrl\(raw\)\s*\{[\s\S]*?\n\}/)?.[0];
  assert.ok(escFn && safeUrlFn, "esc() and safeUrl() must exist");
  const esc = new Function(`${escFn}; return esc;`)();
  const safeUrl = new Function(`${safeUrlFn}; return safeUrl;`)();

  assert.equal(esc(`<a href="'x'">&`), "&lt;a href=&quot;&#39;x&#39;&quot;&gt;&amp;");
  assert.equal(safeUrl("https://example.com/a"), "https://example.com/a");
  assert.equal(safeUrl("data:application/pdf;base64,JVBERi0="), "data:application/pdf;base64,JVBERi0=");
  assert.equal(safeUrl("data:image/png;base64,iVBORw0="), "data:image/png;base64,iVBORw0=");
  assert.equal(safeUrl("javascript:alert(1)"), "");
  assert.equal(safeUrl("vbscript:msgbox(1)"), "");
  assert.equal(safeUrl("data:text/html;base64,PHNjcmlwdD4="), "");
  assert.equal(safeUrl("data:image/svg+xml;base64,PHN2Zz4="), "");

  // CSP & synchronized ?v=N cache-bust stamps across index.html, app.js (adapters+domain), and sw.js
  assert.match(htmlSrc, /http-equiv="Content-Security-Policy"/);
  const swVer = swSrc.match(/const CACHE_VERSION = "v(\d+)";/)?.[1];
  assert.ok(swVer, "sw.js must define CACHE_VERSION");
  const versions = [
    ...htmlSrc.matchAll(/\?v=(\d+)/g),
    ...appSrc.matchAll(/from "\.\/(?:adapters|domain)\/[^"]+\?v=(\d+)"/g),
  ].map((m) => m[1]);
  versions.push(swVer);
  assert.equal(versions.length, 12, "Expected 12 version stamps (2 index.html, 9 app.js, 1 sw.js)");
  assert.equal(new Set(versions).size, 1, `Mismatched ?v=N versions: ${versions.join(",")}`);
});

test("Sprint 6 helpers: currency (P2-5), recurring templates (P2-4) & legacy accounts (P2-7)", async () => {
  const { SUPPORTED_CURRENCIES, convertToINR, formatCurrencyNote, buildDraftFromTemplate, findLegacyUnmappedAccounts } = await import("../domain/extras.js");
  assert.ok(SUPPORTED_CURRENCIES.includes("INR") && SUPPORTED_CURRENCIES.includes("USD"));
  assert.equal(convertToINR(125.5, "INR", 90), 125.5);
  assert.equal(convertToINR(10, "USD", 84.5), 845);
  assert.throws(() => convertToINR(10, "USD", 0), /FX rate/);
  assert.match(formatCurrencyNote(10, "USD", 84.5, "Cloud sub"), /\[FX: USD 10\.00 @ 84\.5\] Cloud sub/);

  const draft = buildDraftFromTemplate({ account_id: "acc_a", amount: 5000, direction: "debit", title: "Monthly SIP", category: "Investment", tags: "sip" }, "2027-01-05");
  assert.equal(draft.date, "2027-01-05");
  assert.equal(draft.source, "manual");
  assert.equal(draft.split.amount, 5000);

  const legacy = findLegacyUnmappedAccounts([
    { account_id: "a1", name: "Cash", type: "cash", status: "active" },
    { account_id: "a2", name: "Mapped Bank", type: "bank", status: "active", blueprint_id: "bp_bank", relationship_id: "rel_1" },
    { account_id: "a3", name: "Old Bank", type: "bank", status: "active" },
    { account_id: "a4", name: "Closed Bank", type: "bank", status: "closed" },
  ]);
  assert.deepEqual(legacy.map((a) => a.account_id), ["a3"]);
});

test("Sprint 5 domain modules: matchManualTransactions (P2-10) & projectScheduledCashFlows (P2-11)", async () => {
  const { matchManualTransactions } = await import("../domain/importers.js");
  const { projectScheduledCashFlows } = await import("../domain/predictions.js");

  // P2-10: fuzzy match manual txn by (account_id, direction, amount ±1, date ±3d)
  const existing = [
    { txn_id: "m1", account_id: "acc_a", direction: "debit", amount: 500, date: "2026-12-10", source: "manual", raw_description: "Store purchase" },
    { txn_id: "m2", account_id: "acc_a", direction: "debit", amount: 1200, date: "2026-12-15", source: "manual", raw_description: "Unmatched manual" },
    { txn_id: "b1", account_id: "acc_a", direction: "debit", amount: 500, date: "2026-12-10", source: "csv", raw_description: "Already imported" },
  ];
  const incoming = [
    { date: "2026-12-12", direction: "debit", amount: 500.5, description: "UPI/123/STORE", include: true },
    { date: "2026-12-18", direction: "debit", amount: 250, description: "UPI/456/OTHER", include: true },
  ];
  const res = matchManualTransactions(incoming, existing, "acc_a");
  assert.equal(res.rows[0].linkManual, true);
  assert.equal(res.rows[0].include, false);
  assert.equal(res.rows[0].matchedManualTxnId, "m1");
  assert.equal(res.rows[0].matchDeltaDays, 2);
  assert.equal(res.rows[1].linkManual, undefined);
  assert.equal(res.rows[1].include, true);
  assert.deepEqual(res.unmatchedManualIds, ["m2"]);

  // P2-11: project FD maturity, Notice bill, and Bond coupon + auto-match actual txn
  const markers = projectScheduledCashFlows({
    today: "2026-12-01",
    horizonDays: 90,
    accounts: [
      { account_id: "fd1", name: "Sample FD", type: "fd", balance: 50000, status: "active", properties: JSON.stringify({ maturity_date: "2027-01-15" }) },
    ],
    people: [
      { person_id: "n1", name: "Annual Renewal", kind: "notice", status: "active", properties: JSON.stringify({ due_date: "2026-12-20", amount: 1500, direction: "debit" }) },
      { person_id: "b1", name: "Demo Bond", status: "active", properties: JSON.stringify({ coupon_rate: 12, face_value: 10000, payout_freq: "monthly", next_coupon_date: "2026-12-10" }) },
    ],
    txns: [
      { txn_id: "t_cpn", date: "2026-12-11", direction: "credit", amount: 100 },
    ],
  });
  assert.equal(markers.filter((m) => m.kind === "maturity").length, 1);
  assert.equal(markers.filter((m) => m.kind === "notice").length, 1);
  const coupons = markers.filter((m) => m.kind === "coupon");
  assert.equal(coupons.length, 3);
  assert.equal(coupons[0].reconciled, true);
  assert.equal(coupons[0].matchedTxnId, "t_cpn");
  assert.equal(coupons[1].reconciled, false);

  // Regression: SBI OCR summary rows ("Your Opening/Closing Balance on", "TRANSACTION OVERVIEW") & INTEREST CREDIT
  const { parseBankPdfPages } = await import("../domain/importers.js");
  const sbiRows = parseBankPdfPages([{
    borders: [],
    items: [
      { x: 10, y: 700, str: "Date" }, { x: 80, y: 700, str: "Transaction Reference" },
      { x: 300, y: 700, str: "Credit" }, { x: 370, y: 700, str: "Debit" }, { x: 450, y: 700, str: "Balance" },
      { x: 10, y: 680, str: "01-09-23" }, { x: 80, y: 680, str: "Your Opening Balance on : Z" }, { x: 450, y: 680, str: "2862.00" },
      { x: 10, y: 660, str: "25-09-23" }, { x: 80, y: 660, str: "INTEREST CREDIT = =" }, { x: 300, y: 660, str: "20.00" }, { x: 450, y: 660, str: "2882.00" },
      { x: 10, y: 640, str: "30-09-23" }, { x: 80, y: 640, str: "Your Closing Balance on : <" }, { x: 450, y: 640, str: "2882.00" },
      { x: 10, y: 610, str: "TRANSACTION OVERVIEW" },
      { x: 10, y: 590, str: "30-09-23" }, { x: 80, y: 590, str: "Your Closing Balance on 30-09-23:" }, { x: 450, y: 590, str: "2882.00" },
    ],
  }]);
  assert.equal(sbiRows.length, 1);
  assert.equal(sbiRows[0].direction, "credit");
  assert.equal(sbiRows[0].amount, 20);
});

test("UX v2 domain helpers: labels, owner chips, provenance, month gaps, chains, ATM, hints, statements, presets & usage", async () => {
  const {
    uiStatusLabel, uiOwnerLabel, formatAccountWithOwner, parseCheckpointProvenance,
    computeMissingStatementMonths, buildViewIndexes, isAtmWithdrawalDesc,
    detectTransferChains, buildReferenceHintMap, findReferenceHint,
    buildEntityStatementRowsPure, buildSplitPresetRows, computeCategoryUsage,
  } = await import("../domain/ux.js");

  assert.equal(uiStatusLabel("unsplit"), "Needs sorting");
  assert.equal(uiOwnerLabel("iou_repayment"), "Paid back");
  assert.equal(uiOwnerLabel("payable"), "Borrowed");
  assert.equal(uiOwnerLabel("self", "income"), "Income");

  const people = [{ person_id: "p1", name: "Alex Doe", relationship: "Self", status: "active" }];
  assert.equal(formatAccountWithOwner({ name: "Axis Bank · Savings", owner_person: "Priya Doe" }, people), "Axis · Priya");
  assert.equal(formatAccountWithOwner({ name: "ICICI Bank · Savings", owner_person: "Self" }, people), "ICICI · Alex");
  assert.equal(formatAccountWithOwner({ name: "Cash · Household", owner_person: "Household" }, people), "Cash · Household");

  assert.equal(parseCheckpointProvenance("[PDF-verified] Dec closing balance").kind, "verified");
  assert.equal(parseCheckpointProvenance("[Cashew note — unverified, needs PDF]").kind, "unverified");
  assert.equal(parseCheckpointProvenance("Quick balance check").kind, "manual");

  const gaps = computeMissingStatementMonths([
    { date: "2024-06-10" }, { date: "2024-08-02" }, { date: "2024-09-15" },
  ]);
  assert.deepEqual(gaps.missing, ["2024-07"]);
  assert.equal(gaps.totalMonths, 4);
  assert.equal(gaps.coveredMonths, 3);

  assert.equal(isAtmWithdrawalDesc("ATM-CASH/BOPAL/AHMEDABAD/140226"), true);
  assert.equal(isAtmWithdrawalDesc("BRA NCH SANAND GJIN 400614020368"), true);
  assert.equal(isAtmWithdrawalDesc("Non YES ATM Fin txn chg dom"), false);

  const chains = detectTransferChains([
    { txn_id: "t1", date: "2024-11-14", account_id: "acc_yes", direction: "debit", amount: 30000, reconcile_status: "unsplit", type: "expense" },
    { txn_id: "t2", date: "2024-11-14", account_id: "acc_ind", direction: "credit", amount: 30000, reconcile_status: "unsplit", type: "income" },
    { txn_id: "t3", date: "2024-11-14", account_id: "acc_ind", direction: "debit", amount: 30000, reconcile_status: "unsplit", type: "expense" },
    { txn_id: "t4", date: "2024-11-14", account_id: "acc_ax", direction: "credit", amount: 30000, reconcile_status: "unsplit", type: "income" },
  ]);
  assert.equal(chains.length, 1);
  assert.equal(chains[0].legs.length, 4);

  const hintMap = buildReferenceHintMap([
    { date: "2026-01-06", amount: -3045, "category name": "Food", "subcategory name": "Eating Out", title: "Dinner", note: "Mauve" },
    { date: "10100101", amount: 100, Category: "Bad", "Sub-Category": "Sentinel" },
  ]);
  const hint = findReferenceHint({ date: "2026-01-06", amount: 3045 }, hintMap);
  assert.equal(hint.cat, "Food");
  assert.equal(hint.note, "Mauve");
  assert.equal(hint.ambiguous, false);

  const stmt = buildEntityStatementRowsPure("Vendor Co", [
    { split_id: "s1", txn_id: "x1", date: "2025-01-01", title: "Loan in", amount: 1000, owner: "payable", person: "Vendor Co", note: "Advance", settled_status: "open" },
    { split_id: "s2", txn_id: "x2", date: "2025-01-10", title: "Repaid", amount: 400, owner: "iou_repayment", person: "Vendor Co", note: "ATM cash", settled_status: "open" },
  ], new Map([
    ["x1", { txn_id: "x1", date: "2025-01-01", account_id: "a1", type: "income" }],
    ["x2", { txn_id: "x2", date: "2025-01-10", account_id: "a2", type: "expense" }],
  ]), new Map([
    ["a1", { account_id: "a1", name: "Axis Bank · Savings", owner_person: "Priya Doe" }],
    ["a2", { account_id: "a2", name: "Cash · Household", owner_person: "Household" }],
  ]), { search: "atm", people });
  assert.equal(stmt.rows.length, 1);
  assert.equal(stmt.rows[0].running, 400);
  const fullStmt = buildEntityStatementRowsPure("Vendor Co", [
    { split_id: "s1", txn_id: "x1", date: "2025-01-01", title: "Loan in", amount: 1000, owner: "payable", person: "Vendor Co", settled_status: "open" },
    { split_id: "s2", txn_id: "x2", date: "2025-01-10", title: "Repaid", amount: 400, owner: "iou_repayment", person: "Vendor Co", settled_status: "open" },
  ], new Map(), new Map(), { people });
  assert.equal(fullStmt.finalBalance, -600);

  const qf = buildSplitPresetRows("quarter_family", 1000, { baseTitle: "Tour" });
  assert.equal(qf.length, 2);
  assert.equal(qf[0].amount, 250);
  assert.equal(qf[1].amount, 750);
  const eq3 = buildSplitPresetRows("equal_n", 100, { n: 3, baseTitle: "Trip" });
  assert.equal(eq3.reduce((s, r) => s + r.amount, 0), 100);
  const sal = buildSplitPresetRows("salary_breakdown", 50000);
  assert.equal(sal.length, 3);

  const idx = buildViewIndexes({
    accounts: [{ account_id: "a1", owner_person: "Self", status: "active" }],
    txns: [{ txn_id: "x1" }],
    people,
    groups: [{ group_id: "g1" }],
    splits: [{ split_id: "s1", txn_id: "x1", person: "Vendor Co", group_id: "g1", category: "Food", subcategory: "Milk", amount: 120 }],
  });
  assert.equal(idx.splitsByTxnId.get("x1").length, 1);
  assert.equal(idx.splitsByGroup.get("g1").length, 1);
  const usage = computeCategoryUsage([], [{ category: "Food", subcategory: "Milk", amount: 120 }]);
  assert.equal(usage.byCat.get("Food").total, 120);
  assert.equal(usage.bySub.get("Food|||Milk").count, 1);
});

test("PDF parser layouts: split-year dates, left-most txn date, serial column, no-balance rows & newest-first", async () => {
  const { parseBankPdfPages } = await import("../domain/importers.js");
  const hdr = (y) => [
    { x: 40, y, str: "Txn Date" }, { x: 140, y, str: "Description" },
    { x: 380, y, str: "Debit" }, { x: 440, y, str: "Credit" }, { x: 510, y, str: "Balance" },
  ];

  // Two-digit day wraps its year onto the next line inside the same bordered row ("15 Dec" / "2019")
  const split = parseBankPdfPages([{
    borders: [620, 590, 560, 530],
    items: [
      ...hdr(605),
      { x: 40, y: 580, str: "1 Dec 2019" }, { x: 140, y: 580, str: "SAMPLE ONE" }, { x: 380, y: 580, str: "100.00" }, { x: 515, y: 580, str: "900.00" },
      { x: 58, y: 550, str: "15 Dec" }, { x: 111, y: 550, str: "15 Dec" }, { x: 140, y: 550, str: "SAMPLE TWO" },
      { x: 380, y: 550, str: "50.00" }, { x: 515, y: 550, str: "850.00" }, { x: 66, y: 541, str: "2019" }, { x: 119, y: 541, str: "2019" },
    ],
  }]);
  assert.equal(split.length, 2);
  assert.equal(split[1].date, "2019-12-15", "Wrapped year must not be read as the day (2015)");
  assert.equal(split[1].description, "SAMPLE TWO");
  assert.equal(split[1].balOk, true);

  // Narration quoting an earlier date wraps ABOVE the Txn Date cell; the Txn Date column must win
  const interest = parseBankPdfPages([{
    borders: [620, 590, 545],
    items: [
      ...hdr(605),
      { x: 33, y: 580, str: "01-08-2025" }, { x: 80, y: 580, str: "Opening Balance" }, { x: 515, y: 580, str: "1000.00 Cr" },
      { x: 80, y: 570, str: "000000:Int.Pd:01-05-2025 to" }, { x: 33, y: 565, str: "05-08-2025" }, { x: 80, y: 560, str: "31-07-2025" },
      { x: 455, y: 565, str: "36.00" }, { x: 515, y: 565, str: "1036.00 Cr" },
    ],
  }]);
  assert.equal(interest.length, 1);
  assert.equal(interest[0].date, "2025-08-05");
  assert.equal(interest[0].direction, "credit");

  // Leading serial-number column: "1 <date> Opening Balance" is a balance line, not a credit
  const serial = parseBankPdfPages([{
    borders: [620, 590, 575, 560],
    items: [
      { x: 32, y: 605, str: "S.No" }, ...hdr(605).slice(0, 2),
      { x: 390, y: 605, str: "Debit" }, { x: 455, y: 605, str: "Credit" }, { x: 490, y: 605, str: "Balance" },
      { x: 32, y: 582, str: "1" }, { x: 54, y: 582, str: "05-10-2019" }, { x: 96, y: 582, str: "Opening Balance" },
      { x: 412, y: 582, str: "-" }, { x: 468, y: 582, str: "-" }, { x: 490, y: 582, str: "2,000.00 Cr" },
      { x: 32, y: 567, str: "2" }, { x: 54, y: 567, str: "06-10-2019" }, { x: 96, y: 567, str: "ATM/CASH/SAMPLE" },
      { x: 390, y: 567, str: "500.00" }, { x: 468, y: 567, str: "-" }, { x: 490, y: 567, str: "1,500.00 Cr" },
    ],
  }]);
  assert.equal(serial.length, 1, "Numbered Opening Balance row must not import as a credit");
  assert.equal(serial[0].direction, "debit");
  assert.equal(serial[0].amount, 500);
  assert.equal(serial[0].balOk, true);

  // Rows with no per-row running balance: direction comes from the Withdrawals/Deposits column
  const noBal = parseBankPdfPages([{
    borders: [640, 615, 590, 565, 540],
    items: [
      { x: 35, y: 630, str: "Txn Date" }, { x: 160, y: 630, str: "Transaction" }, { x: 291, y: 630, str: "Withdrawals" },
      { x: 367, y: 630, str: "Deposits" }, { x: 441, y: 630, str: "Balance" },
      { x: 30, y: 605, str: "01-08-2025" }, { x: 85, y: 605, str: "UPI/P2A/SAMPLE IN" }, { x: 374, y: 605, str: "15,000.00" },
      { x: 30, y: 580, str: "02-08-2025" }, { x: 85, y: 580, str: "UPI/P2M/SAMPLE OUT" }, { x: 318, y: 580, str: "270.00" },
      { x: 30, y: 555, str: "03-08-2025" }, { x: 85, y: 555, str: "UPI/P2M/SAMPLE SMALL" }, { x: 340, y: 555, str: "2.00" },
    ],
  }]);
  assert.deepEqual(noBal.map((r) => [r.amount, r.direction]), [[15000, "credit"], [270, "debit"], [2, "debit"]]);

  // Newest-first statements: direction & balOk come from the next (older) row's balance
  const rev = parseBankPdfPages([{
    borders: [],
    items: [
      ...hdr(700),
      { x: 40, y: 680, str: "04 DEC 2021" }, { x: 140, y: 680, str: "SAMPLE C" }, { x: 380, y: 680, str: "62.00" }, { x: 510, y: 680, str: "1,938.00" },
      { x: 40, y: 660, str: "02 DEC 2021" }, { x: 140, y: 660, str: "SAMPLE B" }, { x: 440, y: 660, str: "500.00" }, { x: 510, y: 660, str: "2,000.00" },
      { x: 40, y: 640, str: "01 DEC 2021" }, { x: 140, y: 640, str: "SAMPLE A" }, { x: 380, y: 640, str: "100.00" }, { x: 510, y: 640, str: "1,500.00" },
    ],
  }]);
  assert.deepEqual(rev.map((r) => [r.direction, r.balOk]), [["debit", true], ["credit", true], ["debit", null]]);
});
