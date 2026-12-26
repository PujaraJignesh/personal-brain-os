/**
 * Pure UX v2 helpers (zero DOM dependencies).
 * Powers plain household language, account ownership labels, checkpoint provenance,
 * missing statement-month detection, transfer chains, ATM batch detection,
 * reference CSV hints, split presets, category usage, and entity statements.
 */

import { isIOUOwner, iouSignedAmount } from "../adapters/storage.js";

export const UI_STATUS_LABELS = {
  unsplit: "Needs sorting",
  partial: "Partially sorted",
  split: "Sorted",
  ignored: "Moved / Ignored",
};

export const UI_OWNER_LABELS = {
  self: "Household",
  xfer: "Moved between accounts",
  holding_fee: "Investment fee",
  receivable: "Lent / Paid for them",
  payable: "Borrowed",
  reimbursement: "Owed back to me",
  iou_repayment: "Paid back",
  iou_received: "Got back",
};

export function uiStatusLabel(status) {
  return UI_STATUS_LABELS[String(status || "").toLowerCase()] || (status || "Needs sorting");
}

export function uiOwnerLabel(owner, txnType = "") {
  const k = String(owner || "").toLowerCase();
  if (k === "self" && txnType === "income") return "Income";
  return UI_OWNER_LABELS[k] || (owner || "—");
}

export function resolveSelfFirstName(people = []) {
  const selfEnt = (people || []).find((p) => (p.status || "active") !== "archived" && (p.relationship || "").trim().toLowerCase() === "self");
  const name = String(selfEnt?.name || "").trim();
  if (!name) return "Self";
  return name.split(/\s+/)[0];
}

export function shortOwnerName(ownerPerson, selfLabel = "Self") {
  const raw = String(ownerPerson || "").trim();
  if (!raw || raw.toLowerCase() === "self") return selfLabel;
  if (raw.toLowerCase() === "household") return "Household";
  return raw.split(/\s+/)[0];
}

export function shortenAccountName(name) {
  return String(name || "")
    .replace(/\bBank\s*·\s*Savings\b/i, "")
    .replace(/\bSavings\b/i, "")
    .replace(/\bSmall Finance Bank\b/i, "SFB")
    .replace(/\s*·\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function formatAccountWithOwner(acc, people = []) {
  if (!acc) return "—";
  const selfLabel = resolveSelfFirstName(people);
  const owner = shortOwnerName(acc.owner_person, selfLabel);
  const base = shortenAccountName(acc.name || acc.account_id || "Account");
  if (base.toLowerCase().includes(owner.toLowerCase())) return base;
  return `${base} · ${owner}`;
}

export function parseCheckpointProvenance(note) {
  const s = String(note || "").toLowerCase();
  if (s.includes("pdf-verified") || s.includes("statement verified") || s.includes("closing balance") || s.includes("pdf statement")) {
    return { kind: "verified", label: "PDF-verified" };
  }
  if (s.includes("unverified") || s.includes("needs pdf") || s.includes("cashew note")) {
    return { kind: "unverified", label: "Unverified (needs PDF)" };
  }
  return { kind: "manual", label: "Manual" };
}

export function computeMissingStatementMonths(txnsForAcc = []) {
  const months = new Set();
  for (const t of txnsForAcc) {
    const d = String(t?.date || "");
    if (/^\d{4}-\d{2}/.test(d)) months.add(d.slice(0, 7));
  }
  if (months.size === 0) return { start: "", end: "", missing: [], totalMonths: 0, coveredMonths: 0 };
  const sorted = [...months].sort();
  const start = sorted[0];
  const end = sorted[sorted.length - 1];
  let [y, m] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  const missing = [];
  let totalMonths = 0;
  while (y < ey || (y === ey && m <= em)) {
    totalMonths++;
    const key = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
    if (!months.has(key)) missing.push(key);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return { start, end, missing, totalMonths, coveredMonths: months.size };
}

export function buildViewIndexes(state) {
  const accById = new Map();
  const activeAccs = [];
  const ownerSet = new Set();
  const selfLabel = resolveSelfFirstName(state.people);
  for (const a of (state.accounts || [])) {
    accById.set(a.account_id, a);
    if (a.status !== "closed") {
      activeAccs.push(a);
      ownerSet.add(shortOwnerName(a.owner_person, selfLabel));
    }
  }
  const txnById = new Map();
  for (const t of (state.txns || [])) txnById.set(t.txn_id, t);
  const personById = new Map();
  for (const p of (state.people || [])) personById.set(p.person_id, p);
  const groupById = new Map();
  for (const g of (state.groups || [])) groupById.set(g.group_id, g);
  const splitsByTxnId = new Map();
  const splitsByPerson = new Map();
  const splitsByGroup = new Map();
  for (const s of (state.splits || [])) {
    if (s.txn_id) {
      if (!splitsByTxnId.has(s.txn_id)) splitsByTxnId.set(s.txn_id, []);
      splitsByTxnId.get(s.txn_id).push(s);
    }
    const pk = String(s.person || "").trim().toLowerCase();
    if (pk) {
      if (!splitsByPerson.has(pk)) splitsByPerson.set(pk, []);
      splitsByPerson.get(pk).push(s);
    }
    if (s.group_id) {
      if (!splitsByGroup.has(s.group_id)) splitsByGroup.set(s.group_id, []);
      splitsByGroup.get(s.group_id).push(s);
    }
  }
  return { accById, txnById, personById, groupById, splitsByTxnId, splitsByPerson, splitsByGroup, activeAccs, ownerOptions: [...ownerSet].sort(), selfLabel };
}

export function isAtmWithdrawalDesc(rawDesc) {
  const u = String(rawDesc || "").toUpperCase();
  if (!u) return false;
  if (u.includes("ATM") && (u.includes("CHARGE") || u.includes("FEE") || u.includes("AMC") || u.includes("DECLINE") || u.includes("CHG"))) return false;
  return (
    u.includes("ATM-CASH") ||
    u.includes("ATM CASH") ||
    u.includes("ATM WDL") ||
    u.includes("CASH WDL") ||
    u.includes("CRM CAM") ||
    u.includes("NFS/") ||
    u.includes("BRA NCH SANAND") ||
    /\bATM\b.*(?:WDL|CASH|WITHDRAW)/.test(u)
  );
}

function dayNum(iso) {
  const t = Date.parse(`${String(iso || "").slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(t) ? NaN : Math.round(t / 86400000);
}

/**
 * Groups pending unsplit transactions sharing the same amount across >=2 accounts within `maxDays`
 * into transfer chains (e.g. Yes -> IndusInd -> Axis) instead of isolated pairs only.
 */
export function detectTransferChains(txns = [], dismissedIds = new Set(), maxDays = 3) {
  const pool = txns.filter((t) =>
    t.reconcile_status === "unsplit" &&
    t.type !== "iou_paid_by_other" &&
    t.account_id &&
    !dismissedIds.has(t.txn_id) &&
    Number(t.amount || 0) >= 100
  );
  const byAmt = new Map();
  for (const t of pool) {
    const key = Math.round(Number(t.amount) * 100);
    if (!byAmt.has(key)) byAmt.set(key, []);
    byAmt.get(key).push(t);
  }
  const chains = [];
  for (const [amtKey, group] of byAmt.entries()) {
    if (group.length < 2) continue;
    const sorted = group.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || ""));
    let cluster = [];
    const flush = () => {
      if (cluster.length >= 2) {
        const accts = new Set(cluster.map((x) => x.account_id));
        const hasDeb = cluster.some((x) => x.direction === "debit");
        const hasCred = cluster.some((x) => x.direction === "credit");
        if (accts.size >= 2 && hasDeb && hasCred) {
          chains.push({
            id: cluster.map((x) => x.txn_id).sort().join("|"),
            amount: amtKey / 100,
            date: cluster[0].date,
            endDate: cluster[cluster.length - 1].date,
            legs: cluster.slice(),
          });
        }
      }
      cluster = [];
    };
    for (const item of sorted) {
      if (!cluster.length) {
        cluster.push(item);
      } else {
        const prevDay = dayNum(cluster[cluster.length - 1].date);
        const curDay = dayNum(item.date);
        if (!Number.isNaN(prevDay) && !Number.isNaN(curDay) && Math.abs(curDay - prevDay) <= maxDays) {
          cluster.push(item);
        } else {
          flush();
          cluster.push(item);
        }
      }
    }
    flush();
  }
  return chains.sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.amount - a.amount);
}

/**
 * Normalizes a Cashew or AndroMoney CSV row array into a fast exact-amount lookup map.
 */
export function buildReferenceHintMap(refRows = []) {
  const map = new Map();
  for (const r of refRows) {
    const rawDate = String(r.date || r.Date || "").trim();
    let isoDate = "";
    if (/^\d{4}-\d{2}-\d{2}/.test(rawDate)) isoDate = rawDate.slice(0, 10);
    else if (/^\d{8}$/.test(rawDate)) isoDate = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
    else if (/^\d{2}\/\d{2}\/\d{4}$/.test(rawDate)) {
      const [d, m, y] = rawDate.split("/");
      isoDate = `${y}-${m}-${d}`;
    }
    if (!isoDate || isoDate.startsWith("1010-")) continue;
    const amt = Math.round(Math.abs(Number(String(r.amount ?? r.Amount ?? "0").replace(/[₹,\s£]/g, ""))) * 100);
    if (!amt || Number.isNaN(amt)) continue;
    const cat = String(r["category name"] || r.Category || "").trim();
    const sub = String(r["subcategory name"] || r["Sub-Category"] || "").trim();
    const title = String(r.title || r.Title || r.Note || "").trim();
    const note = String(r.note || r.Note || r.Remark || "").trim();
    const acct = String(r.account || r.Account || r["Expense(Transfer Out)"] || "").trim();
    const entry = { date: isoDate, amount: amt / 100, cat, sub, title, note, acct, source: r["category name"] !== undefined ? "Cashew" : "AndroMoney" };
    if (!map.has(amt)) map.set(amt, []);
    map.get(amt).push(entry);
  }
  return map;
}

export function findReferenceHint(txn, hintMap, maxDays = 2) {
  if (!txn || !hintMap || !hintMap.size) return null;
  const key = Math.round(Math.abs(Number(txn.amount || 0)) * 100);
  const cands = hintMap.get(key);
  if (!cands?.length) return null;
  const tDay = dayNum(txn.date);
  if (Number.isNaN(tDay)) return null;
  const near = cands.filter((c) => {
    const cDay = dayNum(c.date);
    return !Number.isNaN(cDay) && Math.abs(cDay - tDay) <= maxDays;
  });
  if (near.length === 1) return { ...near[0], ambiguous: false };
  if (near.length > 1) return { ...near[0], ambiguous: true, count: near.length };
  return null;
}

export function buildEntityStatementRowsPure(personName, splits = [], txnById = new Map(), accById = new Map(), { iouOnly = true, includeSettled = true, fromDate = "", toDate = "", search = "", people = [] } = {}) {
  const key = String(personName || "").trim().toLowerCase();
  const q = String(search || "").trim().toLowerCase();
  const qNum = q.replace(/[₹,\s]/g, "");
  const getTxn = (id) => (txnById instanceof Map ? txnById.get(id) : txnById?.[id]) || null;
  const getAcc = (id) => (accById instanceof Map ? accById.get(id) : accById?.[id]) || null;

  const matched = (splits || []).filter((s) => {
    if (String(s.person || "").trim().toLowerCase() !== key) return false;
    if (iouOnly && !isIOUOwner(s.owner)) return false;
    if (!includeSettled && isIOUOwner(s.owner) && (s.settled_status || "open") === "settled") return false;
    const txn = getTxn(s.txn_id);
    const dt = s.date || txn?.date || "";
    if (fromDate && dt < fromDate) return false;
    if (toDate && dt > toDate) return false;
    if (q) {
      const hay = `${s.title || ""} ${s.note || ""} ${s.category || ""} ${s.subcategory || ""} ${s.tags || ""} ${txn?.raw_description || ""}`.toLowerCase();
      const numHit = qNum && String(s.amount ?? "").includes(qNum);
      if (!hay.includes(q) && !numHit) return false;
    }
    return true;
  });

  matched.sort((a, b) => {
    const da = a.date || getTxn(a.txn_id)?.date || "";
    const db = b.date || getTxn(b.txn_id)?.date || "";
    if (da !== db) return da.localeCompare(db);
    const ta = getTxn(a.txn_id)?.time || "";
    const tb = getTxn(b.txn_id)?.time || "";
    if (ta !== tb) return ta.localeCompare(tb);
    return String(a.split_id || "").localeCompare(String(b.split_id || ""));
  });

  let running = 0;
  let totalPlus = 0;
  let totalMinus = 0;
  const rows = matched.map((s) => {
    const txn = getTxn(s.txn_id);
    const acc = txn ? getAcc(txn.account_id) : null;
    const isIOU = isIOUOwner(s.owner);
    const delta = isIOU ? iouSignedAmount(s) : 0;
    running = Math.round((running + delta) * 100) / 100;
    if (delta > 0) totalPlus = Math.round((totalPlus + delta) * 100) / 100;
    if (delta < 0) totalMinus = Math.round((totalMinus - delta) * 100) / 100;
    return {
      split_id: s.split_id,
      txn_id: s.txn_id,
      date: s.date || txn?.date || "",
      account: acc ? formatAccountWithOwner(acc, people) : (txn?.account_id || "—"),
      title: s.title || txn?.raw_description || "—",
      note: s.note || "",
      category: [s.category, s.subcategory].filter(Boolean).join(" / "),
      owner: s.owner || "",
      roleLabel: uiOwnerLabel(s.owner, txn?.type || ""),
      settled: (s.settled_status || "open") === "settled",
      amount: Number(s.amount || 0),
      delta,
      running,
      isIOU,
    };
  });
  return { rows, finalBalance: running, totalPlus, totalMinus };
}

export function buildSplitPresetRows(preset, totalAmount, { n = 2, baseTitle = "", person = "", groupId = "" } = {}) {
  const amt = Math.round(Number(totalAmount || 0) * 100) / 100;
  if (amt <= 0) return [];
  if (preset === "equal_n") {
    const count = Math.max(2, Math.min(10, Math.round(Number(n) || 2)));
    const each = Math.floor((amt / count) * 100) / 100;
    const rem = Math.round((amt - each * count) * 100) / 100;
    return Array.from({ length: count }, (_, idx) => ({
      title: idx === 0 ? `${baseTitle || "Shared"} (Your share)` : `${baseTitle || "Shared"} (Share ${idx + 1})`,
      amount: idx === 0 ? Math.round((each + rem) * 100) / 100 : each,
      owner: idx === 0 ? "self" : "receivable",
      person: idx === 0 ? "" : person,
      group_id: groupId,
    }));
  }
  if (preset === "quarter_family") {
    const selfPart = Math.round((amt * 0.25) * 100) / 100;
    const otherPart = Math.round((amt - selfPart) * 100) / 100;
    return [
      { title: `${baseTitle || "Tour"} (1/4 household share)`, amount: selfPart, owner: "self", person: "", category: "Travel", group_id: groupId },
      { title: `${baseTitle || "Tour"} (3/4 family share)`, amount: otherPart, owner: "iou_repayment", person, group_id: groupId },
    ];
  }
  if (preset === "salary_breakdown") {
    return [
      { title: `${baseTitle || "Salary"} — Base Salary`, amount: amt, owner: "self", category: "Salary", subcategory: "Base Salary", person },
      { title: `${baseTitle || "Salary"} — Bonus / Incentive / Arrears`, amount: 0, owner: "self", category: "Salary", subcategory: "Bonus", person },
      { title: `${baseTitle || "Salary"} — Reimbursement`, amount: 0, owner: "reimbursement", category: "", subcategory: "", person },
    ];
  }
  return [];
}

export function computeCategoryUsage(categories = [], splits = []) {
  const byCat = new Map();
  const bySub = new Map();
  for (const s of splits) {
    const cat = String(s.category || "").trim();
    const sub = String(s.subcategory || "").trim();
    const amt = Number(s.amount || 0);
    if (cat) {
      const cur = byCat.get(cat) || { count: 0, total: 0 };
      cur.count++;
      cur.total = Math.round((cur.total + amt) * 100) / 100;
      byCat.set(cat, cur);
    }
    if (cat && sub) {
      const k = `${cat}|||${sub}`;
      const cur = bySub.get(k) || { count: 0, total: 0 };
      cur.count++;
      cur.total = Math.round((cur.total + amt) * 100) / 100;
      bySub.set(k, cur);
    }
  }
  return { byCat, bySub, categories };
}
