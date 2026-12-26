import {
  PRIORITIES, DOMAINS, EXPENSE_CATEGORIES, NEED_TIERS, SPLIT_OWNERS, isIOUOwner, iouSignedAmount,
  TXN_TYPES, CHECKIN_CADENCES, DEFAULT_TAG_GROUPS, DEFAULT_BLUEPRINTS, ACCOUNT_ASSET_CLASSES, ACCOUNT_PURPOSES,
  ACCOUNT_LIQUIDITIES, PAYOUT_FREQS, GOAL_TYPES, ENTITY_KINDS, RELATIONSHIP_PRESETS, LINK_TYPES,
  accountBlueprintFromType, accountTypeFromBlueprint, formatAccountDisplayName, findDuplicateAccount,
  todayISO, nowTimeLocal,
} from "./adapters/storage.js?v=94";
import { LocalDemoAdapter } from "./adapters/local_demo.js?v=94";
import { GoogleSheetsAdapter } from "./adapters/google_sheets.js?v=94";
import {
  addDaysISO, nextAnnualDateISO, nextMonthlyDayISO, diffDaysISO,
  computeUpcomingNoticesFromData, buildGoogleCalendarUrl as buildGoogleCalendarUrlPure,
  downloadIcsEvent as downloadIcsEventPure,
} from "./domain/notices.js?v=94";
import {
  isHoldingEntity as isHoldingEntityPure,
  computeHoldingStatsFromData,
} from "./domain/holdings.js?v=94";
import {
  parseCSVText, assignStatementTimes, normalizeStmtDate, extractHorizontalBorders, parseBankPdfPages, markPdfDuplicates, ocrWordsToPdfItems, matchManualTransactions,
} from "./domain/importers.js?v=94";
import { projectScheduledCashFlows } from "./domain/predictions.js?v=94";
import {
  SUPPORTED_CURRENCIES, convertToINR, formatCurrencyNote, buildDraftFromTemplate, findLegacyUnmappedAccounts,
} from "./domain/extras.js?v=94";
import {
  uiStatusLabel, uiOwnerLabel, resolveSelfFirstName, shortOwnerName,
  formatAccountWithOwner, parseCheckpointProvenance, computeMissingStatementMonths,
  buildViewIndexes, isAtmWithdrawalDesc, detectTransferChains,
  buildReferenceHintMap, findReferenceHint, buildEntityStatementRowsPure,
  buildSplitPresetRows, computeCategoryUsage,
} from "./domain/ux.js?v=94";

// Public OAuth SPA Client ID for the default GitHub Pages origin (override in Setup -> Google Client ID).
const DEFAULT_GOOGLE_CLIENT_ID = "1036119979289-21mo8um23ccbqqdu5qfljir0lghvj99r.apps.googleusercontent.com";

function getCleanClientId(raw) {
  const val = (raw ?? localStorage.getItem("pbos_google_client_id") ?? "").trim();
  if (/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(val)) return val;
  localStorage.removeItem("pbos_google_client_id");
  return DEFAULT_GOOGLE_CLIENT_ID;
}

const state = {
  adapter: null,
  route: "focus",
  taskView: "table", // table | kanban | domain
  personalOnly: false,
  taskFilterPriority: "All",
  taskSearch: "",
  showSnoozed: false,
  overviewShowFullBreakdown: false,
  stmtDetail: null, // null | { kind: "account"|"person"|"trip", id, name }
  stmtOpts: { iouOnly: true, includeSettled: true, newestFirst: true, fromDate: "", toDate: "", search: "" },
  financeView: "overview", // overview | review | statements | insights | accounts | setup (legacy aliases auto-mapped)
  statementsTab: "accounts", // accounts | people | trips
  statementsSearch: "",
  showAllHistory: false,
  insightsTab: "spend", // spend | matrix | forecast
  reviewMode: "grouped", // grouped | table
  matrixOwnerFilter: "",
  matrixMode: "amount", // amount | pct
  refHintMap: null,
  refHintName: "",
  refHintCount: 0,
  financeFilter: "unsplit", // all | unsplit | partial | split | ignored
  ledgerSort: "newest", // newest | oldest | amount_desc | amount_asc
  ledgerAccount: "",
  ledgerDir: "", // "" | debit | credit
  ledgerFrom: "",
  ledgerTo: "",
  ledgerSearch: "",
  ledgerGroupBy: "desc_amt", // "" | desc | desc_amt | date | month | account | status | direction
  collapsedLedgerGroups: new Set(),
  showAllXferSuggestions: false,
  expandedTxns: new Set(),
  selectedTxns: new Set(),
  entryOwnerFilter: "all", // all | expense | income | iou | transfer
  entryCatFilter: "",
  entryPersonFilter: "",
  entryAccountFilter: "",
  entryGroupFilter: "",
  entryFrom: "",
  entryTo: "",
  entrySearch: "",
  dashPeriod: "lifetime", // lifetime | month | last_month | quarter | last_quarter | year | last_year
  dashOwner: "all", // all | Self | <owner_person>
  dashPieMode: "category", // category | need_tier
  dashSpendView: "bars", // bars | donut
  dashCfWindow: "24", // 12 | 24 | all
  dashShowUnknown: true, // include unsplit/partial bank txns as "Unknown"
  repPeriod: "month", // month | last_month | 3m | year | custom | all
  repFrom: "",
  repTo: "",
  repGroup: "",
  repAccount: "",
  repOwner: "",
  repNeed: "",
  repCategory: "",
  repSubcategory: "",
  repTag: "",
  repSortBy: "amount", // amount | count
  repBy: "category", // category | subcategory | need_tier | merchant | account | group | tag:<name>
  repDrillKey: null,
  inbox: [],
  tasks: [],
  accounts: [],
  txns: [],
  splits: [],
  people: [],
  groups: [],
  categories: [],
  tagGroups: [],
  checkpoints: [],
  attachments: [],
  meta: [],
  goals: [],
  blueprints: [],
  peopleView: "cards", // cards | tree
  peopleFilter: "all",
  peopleSearch: "",
  treeFocusId: "",
  accountsView: "grouped", // grouped | cards | matrix
  matrixSource: "combined", // accounts | holdings | combined
  matrixRowDim: "platform",
  matrixColDim: "asset_class",
  matrixPurposeFilter: "",
  matrixLiquidityFilter: "",
  matrixHorizonFilter: "",
  cashflowMonths: 12,
  pages: {},
  pageSizes: {},
};

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function safeUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^data:(?:image\/(?:png|jpe?g|gif|webp)|application\/pdf);base64,/i.test(s)) return s;
  try {
    const base = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "https://localhost";
    const u = new URL(s, base);
    return (u.protocol === "https:" || u.protocol === "http:") ? u.href : "";
  } catch {
    return "";
  }
}

function fmtINR(n) {
  return "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function toast(msg, opts = null) {
  const el = $("toast");
  clearTimeout(toast._t);
  if (opts && typeof opts.onUndo === "function") {
    el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="toast-undo" id="toastUndoBtn">${esc(opts.undoLabel || "Undo")}</button>`;
    const btn = $("toastUndoBtn");
    if (btn) btn.onclick = async () => {
      el.classList.add("hidden");
      try { await opts.onUndo(); } catch (err) { toast("Undo failed: " + (err?.message || err)); }
    };
    el.classList.remove("hidden");
    toast._t = setTimeout(() => el.classList.add("hidden"), opts.duration || 8000);
    return;
  }
  el.textContent = msg;
  el.classList.remove("hidden");
  toast._t = setTimeout(() => el.classList.add("hidden"), 2600);
}

async function initAdapter() {
  const mode = localStorage.getItem("pbos_mode") || "demo";
  const clientId = getCleanClientId();
  if (mode === "google" && clientId) {
    try {
      const g = new GoogleSheetsAdapter(clientId);
      const info = await g.init();
      state.adapter = g;
      $("storageBadge").textContent = info.label;
      $("btnSettingsOpen").textContent = "Sheet Settings";
      return;
    } catch (err) {
      toast("Google auth needed — falling back to Demo Mode");
      console.warn(err);
    }
  }
  const demo = new LocalDemoAdapter();
  const info = await demo.init();
  state.adapter = demo;
  $("storageBadge").textContent = info.label;
  $("btnSettingsOpen").textContent = "Sign in with Google";
}

async function loadAll() {
  const [inbox, tasks, accounts, txns, splits, people, groups, categories, tagGroups, checkpoints, attachments, meta, goals, blueprints] = await Promise.all([
    state.adapter.listInbox(),
    state.adapter.listTasks(),
    state.adapter.listAccounts(),
    state.adapter.listBankTransactions(),
    state.adapter.listExpenseSplits(),
    state.adapter.listPeople(),
    state.adapter.listGroups(),
    state.adapter.listCategories(),
    state.adapter.listTagGroups(),
    state.adapter.listCheckpoints(),
    state.adapter.listAttachments(),
    state.adapter.listMeta(),
    state.adapter.listGoals ? state.adapter.listGoals() : Promise.resolve([]),
    state.adapter.listBlueprints ? state.adapter.listBlueprints() : Promise.resolve([]),
  ]);
  state.inbox = inbox;
  state.tasks = tasks;
  state.accounts = accounts;
  state.txns = txns;
  state.splits = splits;
  state.people = people;
  state.groups = groups;
  state.categories = categories;
  state.tagGroups = tagGroups;
  state.checkpoints = checkpoints;
  state.attachments = attachments;
  state.meta = meta;
  state.goals = goals || [];
  state.blueprints = blueprints || [];
  if (state.adapter.seedBlueprintsAndCatalog && (state.blueprints.length === 0 || !localStorage.getItem("pbos_seeded_blueprints_v1"))) {
    try {
      const sr = await state.adapter.seedBlueprintsAndCatalog();
      if (sr.blueprintsAdded > 0 && state.adapter.listBlueprints) state.blueprints = await state.adapter.listBlueprints();
      if (sr.institutionsAdded > 0) state.people = await state.adapter.listPeople();
      localStorage.setItem("pbos_seeded_blueprints_v1", "1");
    } catch (e) {
      console.warn("Blueprint/catalog seed skipped:", e);
    }
  }
  if (!localStorage.getItem("pbos_synced_tg_platform")) {
    const hasPlat = state.tagGroups.some((g) => (g.name || "").trim().toLowerCase() === "platform");
    if (!hasPlat) {
      const platDef = DEFAULT_TAG_GROUPS.find((g) => g.tag_group_id === "tg_platform");
      if (platDef) {
        await state.adapter.addTagGroup({ name: platDef.name, values: platDef.values, suggested_categories: platDef.suggested_categories });
        state.tagGroups = await state.adapter.listTagGroups();
      }
    }
    localStorage.setItem("pbos_synced_tg_platform", "1");
  }
  updateBadges();
  render();
}

async function reloadTabs(tabNames = []) {
  const loaders = {
    inbox: () => state.adapter.listInbox().then((v) => { state.inbox = v; }),
    tasks: () => state.adapter.listTasks().then((v) => { state.tasks = v; }),
    accounts: () => state.adapter.listAccounts().then((v) => { state.accounts = v; }),
    txns: () => state.adapter.listBankTransactions().then((v) => { state.txns = v; }),
    splits: () => state.adapter.listExpenseSplits().then((v) => { state.splits = v; }),
    people: () => state.adapter.listPeople().then((v) => { state.people = v; }),
    groups: () => state.adapter.listGroups().then((v) => { state.groups = v; }),
    categories: () => state.adapter.listCategories().then((v) => { state.categories = v; }),
    tagGroups: () => state.adapter.listTagGroups().then((v) => { state.tagGroups = v; }),
    checkpoints: () => state.adapter.listCheckpoints().then((v) => { state.checkpoints = v; }),
    attachments: () => state.adapter.listAttachments().then((v) => { state.attachments = v; }),
    meta: () => state.adapter.listMeta().then((v) => { state.meta = v; }),
    goals: () => (state.adapter.listGoals ? state.adapter.listGoals() : Promise.resolve([])).then((v) => { state.goals = v || []; }),
    blueprints: () => (state.adapter.listBlueprints ? state.adapter.listBlueprints() : Promise.resolve([])).then((v) => { state.blueprints = v || []; }),
  };
  await Promise.all(tabNames.filter((t) => loaders[t]).map((t) => loaders[t]()));
  updateBadges();
  render();
}

function getSysStateMap() {
  const row = state.meta.find((m) => m.key === "pbos_sys_state");
  if (!row || !row.value) return {};
  try { return JSON.parse(row.value); } catch { return {}; }
}

async function saveSysStateEntry(sysId, entry) {
  const map = getSysStateMap();
  if (entry === null) delete map[sysId];
  else map[sysId] = entry;
  await state.adapter.setMeta("pbos_sys_state", JSON.stringify(map));
  state.meta = await state.adapter.listMeta();
  updateBadges();
  render();
}

function computeSystemTasks(includeMuted = false) {
  const sysState = getSysStateMap();
  const now = Date.now();
  const today = todayISO();
  const cadenceDays = { daily: 1, weekly: 7, monthly: 30 };
  const sys = [];

  for (const acc of state.accounts) {
    if (acc.status === "closed") continue;
    const cad = acc.checkin_cadence || "off";
    if (cad !== "off" && cadenceDays[cad]) {
      const latestCp = state.checkpoints.find((c) => c.account_id === acc.account_id);
      const daysSince = latestCp ? Math.floor((new Date(today) - new Date(latestCp.as_of_date)) / 86400000) : 999;
      if (daysSince >= cadenceDays[cad]) {
        const sysId = `sys_due_${acc.account_id}`;
        const st = sysState[sysId] || {};
        const isSnoozed = (st.until || 0) > now;
        if (includeMuted || !isSnoozed) {
          sys.push({
            id: sysId,
            isSystem: true,
            muted: isSnoozed,
            title: `Check-in due: ${acc.name}`,
            next_action: `${latestCp ? `Last check-in: ${latestCp.as_of_date} (${daysSince}d ago)` : "Never checked in"} · Cadence: ${cad}`,
            priority: "Medium",
            domain: "Finance",
            project: "Personal",
            status: "open",
            due_date: today,
            run: () => { state.financeView = "accounts"; setRoute("finance"); openCheckpointDrawer(acc.account_id); },
          });
        }
      }
    }

    const wins = getAccountCheckpointWindows(acc.account_id);
    for (const w of wins) {
      if (!w.mismatch) continue;
      const sysId = `sys_chk_${w.checkpoint_id}`;
      const st = sysState[sysId] || {};
      const isAcked = st.ackMissing !== undefined && Math.abs(Number(st.ackMissing) - w.missing) < 0.01;
      const isSnoozed = (st.until || 0) > now;
      const isMuted = isAcked || isSnoozed;
      if (!includeMuted && isMuted) continue;
      const label = w.prevDate ? `${w.prevDate} → ${w.as_of_date}` : `Up to ${w.as_of_date}`;
      const sign = w.missing >= 0 ? "+" : "-";
      sys.push({
        id: sysId,
        isSystem: true,
        canAck: true,
        missingVal: w.missing,
        muted: isMuted,
        mutedReason: isAcked ? "Acked" : (isSnoozed ? "Snoozed" : ""),
        title: `Reconcile ${acc.name} (${label})`,
        next_action: `Missing ${sign}${fmtINR(Math.abs(w.missing))} · Expected ${w.expectedNet >= 0 ? "+" : "-"}${fmtINR(Math.abs(w.expectedNet))} vs Logged ${w.loggedNet >= 0 ? "+" : "-"}${fmtINR(Math.abs(w.loggedNet))}`,
        priority: "High",
        domain: "Finance",
        project: "Personal",
        status: "open",
        due_date: w.as_of_date,
        run: () => { state.financeView = "accounts"; setRoute("finance"); openCheckpointDrawer(acc.account_id); },
      });
    }
  }

  const unsplit = state.txns.filter((t) => t.reconcile_status === "unsplit" || t.reconcile_status === "partial");
  if (unsplit.length > 0) {
    const st = sysState["sys_unsplit"] || {};
    const isSnoozed = (st.until || 0) > now;
    if (includeMuted || !isSnoozed) {
      sys.push({
        id: "sys_unsplit",
        isSystem: true,
        muted: isSnoozed,
        mutedReason: isSnoozed ? "Snoozed" : "",
        title: `Categorize ${unsplit.length} pending transaction${unsplit.length > 1 ? "s" : ""}`,
        next_action: "Assign categories, need tier, tags, or friend shares",
        priority: "Medium",
        domain: "Finance",
        project: "Personal",
        status: "open",
        due_date: "",
        run: () => { state.financeView = "ledger"; state.financeFilter = "unsplit"; setRoute("finance"); },
      });
    }
  }

  const unproc = state.inbox.filter((i) => i.status === "unprocessed");
  if (unproc.length > 0) {
    const st = sysState["sys_inbox"] || {};
    const isSnoozed = (st.until || 0) > now;
    if (includeMuted || !isSnoozed) {
      sys.push({
        id: "sys_inbox",
        isSystem: true,
        muted: isSnoozed,
        mutedReason: isSnoozed ? "Snoozed" : "",
        title: `Process ${unproc.length} Inbox item${unproc.length > 1 ? "s" : ""}`,
        next_action: "Convert raw captures into Tasks or Expenses",
        priority: "Medium",
        domain: "Personal",
        project: "Personal",
        status: "open",
        due_date: "",
        run: () => setRoute("inbox"),
      });
    }
  }

  const lastBackupMs = Number(localStorage.getItem("pbos_last_backup_ms") || 0);
  if ((state.txns.length > 0 || state.tasks.length > 0) && (!lastBackupMs || now - lastBackupMs > 7 * 86400000)) {
    const st = sysState["sys_backup"] || {};
    const isSnoozed = (st.until || 0) > now;
    if (includeMuted || !isSnoozed) {
      sys.push({
        id: "sys_backup",
        isSystem: true,
        muted: isSnoozed,
        mutedReason: isSnoozed ? "Snoozed" : "",
        title: lastBackupMs ? "Run full backup (> 7 days since last backup)" : "Create your first full JSON / Drive backup",
        next_action: "Open Setup → Export All JSON or Backup to Google Drive",
        priority: "Low",
        domain: "Admin",
        project: "Personal",
        status: "open",
        due_date: "",
        run: () => openSettingsDrawer(),
      });
    }
  }

  return sys;
}

function openSysTaskActionDrawer(sysId) {
  const task = computeSystemTasks(true).find((s) => s.id === sysId);
  if (!task) return;
  openDrawer("System Task Options", `
    <div class="card" style="background:var(--bg);box-shadow:none;">
      <strong>${esc(task.title)}</strong>
      <div class="muted">${esc(task.next_action)}</div>
    </div>
    <div class="stack" style="gap:8px;">
      <button class="btn btn-outline" id="sn1">Snooze 1 Day</button>
      <button class="btn btn-outline" id="sn7">Snooze 7 Days</button>
      <button class="btn btn-outline" id="sn30">Snooze 30 Days</button>
      ${task.canAck ? `<button class="btn btn-primary" id="snAck">Acknowledge (mute unless window changes)</button>` : ""}
      ${task.muted ? `<button class="btn btn-outline" id="snClear">Un-snooze / Re-activate</button>` : ""}
    </div>
  `);
  $("sn1").onclick = async () => { closeDrawer(); await saveSysStateEntry(sysId, { until: Date.now() + 1 * 86400000 }); toast("Snoozed 1 day"); };
  $("sn7").onclick = async () => { closeDrawer(); await saveSysStateEntry(sysId, { until: Date.now() + 7 * 86400000 }); toast("Snoozed 7 days"); };
  $("sn30").onclick = async () => { closeDrawer(); await saveSysStateEntry(sysId, { until: Date.now() + 30 * 86400000 }); toast("Snoozed 30 days"); };
  if ($("snAck")) $("snAck").onclick = async () => { closeDrawer(); await saveSysStateEntry(sysId, { ackMissing: task.missingVal }); toast("Acknowledged"); };
  if ($("snClear")) $("snClear").onclick = async () => { closeDrawer(); await saveSysStateEntry(sysId, null); toast("Re-activated"); };
}

function updateBadges() {
  const sysTasks = computeSystemTasks();
  const openTasks = [...sysTasks, ...state.tasks.filter((t) => t.status !== "done")];
  const urgentHigh = openTasks.filter((t) => t.priority === "Urgent" || t.priority === "High");
  const unprocInbox = state.inbox.filter((i) => i.status === "unprocessed");
  const unsplitTxns = state.txns.filter((t) => t.reconcile_status === "unsplit" || t.reconcile_status === "partial");

  $("badgeFocus").textContent = urgentHigh.length;
  $("badgeInbox").textContent = unprocInbox.length;
  $("badgeTasks").textContent = openTasks.length;
  $("badgeFinance").textContent = unsplitTxns.length;
  if ($("badgePeople")) $("badgePeople").textContent = state.people.filter((p) => (p.status || "active") !== "archived").length;
}

function setRoute(route, pushHistory = true) {
  if (!["focus", "inbox", "tasks", "finance", "people"].includes(route)) route = "focus";
  if (pushHistory && route !== state.route) {
    history.pushState({ route }, "", `#${route}`);
  }
  state.route = route;
  document.querySelectorAll("[data-route]").forEach((b) => {
    b.classList.toggle("active", b.dataset.route === route);
  });
  render();
}

function paginateRows(key, items) {
  const size = state.pageSizes[key] ?? 50;
  const total = items.length;
  const totalPages = size > 0 ? Math.max(1, Math.ceil(total / size)) : 1;
  const page = Math.min(Math.max(1, state.pages[key] || 1), totalPages);
  state.pages[key] = page;
  const startIdx = size > 0 ? (page - 1) * size : 0;
  const endIdx = size > 0 ? Math.min(startIdx + size, total) : total;
  const pageItems = size > 0 ? items.slice(startIdx, endIdx) : items;
  return { pageItems, page, size, total, totalPages, start: total ? startIdx + 1 : 0, end: endIdx };
}

function renderPager(key, meta) {
  if (!meta || meta.total === 0) return "";
  return `
    <div class="pager" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;border-top:1px solid var(--rule);font-size:12.5px;">
      <div class="muted">Showing <strong>${meta.start}–${meta.end}</strong> of <strong>${meta.total}</strong></div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <label class="muted" style="display:inline-flex;align-items:center;gap:6px;margin:0;font-size:12px;">Rows
          <select data-pager-size="${esc(key)}" style="width:auto;padding:3px 8px;font-size:12px;">
            ${[25, 50, 100, 0].map((n) => `<option value="${n}" ${meta.size === n ? "selected" : ""}>${n === 0 ? "All" : n}</option>`).join("")}
          </select>
        </label>
        ${meta.totalPages > 1 ? `
          <button class="btn btn-outline btn-sm" data-pager-prev="${esc(key)}" ${meta.page <= 1 ? "disabled" : ""}>← Prev</button>
          <span class="muted">Page <strong>${meta.page}</strong> of ${meta.totalPages}</span>
          <button class="btn btn-outline btn-sm" data-pager-next="${esc(key)}" ${meta.page >= meta.totalPages ? "disabled" : ""}>Next →</button>
        ` : ""}
      </div>
    </div>`;
}

function bindPagers(root) {
  root.querySelectorAll("[data-pager-size]").forEach((sel) => {
    sel.onchange = () => {
      const k = sel.dataset.pagerSize;
      state.pageSizes[k] = Number(sel.value);
      state.pages[k] = 1;
      render();
    };
  });
  root.querySelectorAll("[data-pager-prev]").forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.pagerPrev;
      state.pages[k] = Math.max(1, (state.pages[k] || 1) - 1);
      render();
    };
  });
  root.querySelectorAll("[data-pager-next]").forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.pagerNext;
      state.pages[k] = (state.pages[k] || 1) + 1;
      render();
    };
  });
}

function render() {
  const root = $("viewRoot");
  const active = document.activeElement;
  const keepFocus = active && root.contains(active) && active.id && active.tagName === "INPUT"
    ? { id: active.id, start: active.selectionStart, end: active.selectionEnd }
    : null;
  if (state.route === "focus") {
    $("pageTitle").textContent = "Focus & Today";
    $("pageSub").textContent = `${todayISO()} · OS awareness across Inbox, Tasks, and Finance`;
    renderFocus(root);
  } else if (state.route === "inbox") {
    $("pageTitle").textContent = "Inbox";
    $("pageSub").textContent = "Raw capture — dump anything first, classify into Tasks or Finance later";
    renderInbox(root);
  } else if (state.route === "tasks") {
    $("pageTitle").textContent = "Tasks OS";
    $("pageSub").textContent = "Multi-view action board across domains & projects";
    renderTasks(root);
  } else if (state.route === "finance") {
    $("pageTitle").textContent = "Finance Ledger & Splits";
    $("pageSub").textContent = "Immutable Bank Transactions split into real Expense Entries & Receivables";
    renderFinance(root);
  } else if (state.route === "people") {
    $("pageTitle").textContent = "Entities & Relationships";
    $("pageSub").textContent = "Unified directory of People, Indian Banks, Relationships (Customer IDs), Holdings, Inventory & Places";
    renderPeople(root);
  }
  bindPagers(root);
  if (keepFocus) {
    const el = $(keepFocus.id);
    if (el) {
      el.focus();
      if (keepFocus.start !== null && el.setSelectionRange) {
        try { el.setSelectionRange(keepFocus.start, keepFocus.end); } catch {}
      }
    }
  }
}

/* ---------------- FOCUS ---------------- */
function renderFocus(root) {
  const today = todayISO();
  const loggedToday = state.txns.some((t) => t.date === today) || state.splits.some((s) => s.date === today);
  const unproc = state.inbox.filter((i) => i.status === "unprocessed");
  const unsplit = state.txns.filter((t) => t.reconcile_status === "unsplit" || t.reconcile_status === "partial");
  const urgentHigh = [...computeSystemTasks(), ...state.tasks.filter((t) => t.status !== "done")]
    .filter((t) => t.priority === "Urgent" || t.priority === "High");
  const notices = computeUpcomingNotices(45);

  root.innerHTML = `
    <div class="stack">
      <div class="awareness-banner ${loggedToday ? "ok" : "warn"}">
        <div>
          <strong>${loggedToday ? "Expenses logged today" : "No expenses logged today yet"}</strong>
          <div class="muted">${unproc.length} unprocessed inbox · ${unsplit.length} pending bank transactions</div>
        </div>
        <div style="display:flex;gap:8px;">
          ${unsplit.length ? `<button class="btn btn-outline btn-sm" id="goUnsplit">Categorize Pending (${unsplit.length})</button>` : ""}
          <button class="btn btn-primary btn-sm" id="goAddTxn">+ Log Expense</button>
        </div>
      </div>

      <div class="card">
        <form class="capture-bar" id="focusCaptureForm">
          <input type="text" id="focusCaptureInput" placeholder="Dump anything on your mind (task, expense, idea)..." required />
          <button class="btn btn-primary" type="submit">Capture</button>
        </form>
      </div>

      <div class="strip">
        <div class="stat-card"><b>${urgentHigh.length}</b><span>Urgent / High Tasks</span></div>
        <div class="stat-card"><b>${notices.length}</b><span>Notices (45d)</span></div>
        <div class="stat-card"><b>${unsplit.length}</b><span>Need Categorizing</span></div>
        <div class="stat-card"><b>${fmtINR(state.splits.filter((s) => s.owner === "receivable").reduce((a, b) => a + b.amount, 0))}</b><span>Receivables Owed</span></div>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
          <h3>Upcoming Notices, Warranties &amp; Birthdays (Next 45 Days)</h3>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-outline btn-sm" id="btnAddQuickNotice">+ Add Policy / Notice</button>
            <button class="btn btn-outline btn-sm" id="btnAddQuickInv">+ Add Warranty / Item</button>
          </div>
        </div>
        ${notices.length === 0
          ? `<p class="muted">Nothing due or expiring in the next 45 days. Add birthdays, warranties, service dates, or policy renewals on any Entity.</p>`
          : `<table><tbody>
              ${notices.slice(0, 12).map((n) => `
                <tr>
                  <td><span class="tag ${n.daysAway < 0 ? "tag-Urgent" : n.daysAway <= 7 ? "tag-High" : "tag-Low"}">${n.daysAway < 0 ? `${Math.abs(n.daysAway)}d overdue` : n.daysAway === 0 ? "Today" : `In ${n.daysAway}d`}</span></td>
                  <td>
                    <strong class="clickable" ${n.entityId ? `data-notice-ent="${esc(n.entityId)}"` : n.accountId ? `data-notice-acc="${esc(n.accountId)}"` : ""}>${esc(n.icon || "🔔")} ${esc(n.title)}</strong>
                    <div class="muted" style="font-size:12px;">${esc(n.date)} · ${esc(n.categoryLabel)}${n.detail ? ` · ${esc(n.detail)}` : ""}</div>
                  </td>
                  <td style="text-align:right;white-space:nowrap;">
                    ${n.advanceField && n.nextCycleDate ? `<button class="btn btn-primary btn-sm" data-renew-notice="${esc(n.id)}" title="Advance due date to ${esc(n.nextCycleDate)}">✓ Renew</button>` : ""}
                    ${n.expectedAmount || n.entityId ? `<button class="btn btn-ghost btn-sm" data-log-notice="${esc(n.id)}">+ Log</button>` : ""}
                    <a class="btn btn-outline btn-sm" href="${esc(buildGoogleCalendarUrl(n))}" target="_blank" rel="noopener">📅 Google Cal</a>
                    <button class="btn btn-ghost btn-sm" data-dl-ics="${esc(n.id)}">⬇ .ics</button>
                  </td>
                </tr>`).join("")}
            </tbody></table>`}
      </div>

      <div class="card">
        <h3 style="margin-bottom:12px;">Urgent &amp; High Priority</h3>
        ${urgentHigh.length === 0 ? `<p class="muted">Clear! Nothing Urgent or High right now.</p>` : `
          <table><tbody>
            ${urgentHigh.map((t) => `
              <tr class="clickable" ${t.isSystem ? `data-sys-task="${esc(t.id)}"` : `data-open-task="${esc(t.id)}"`}>
                <td><span class="tag tag-${esc(t.priority)}">${esc(t.priority)}</span>${t.isSystem ? ' <span class="tag tag-Low">SYS</span>' : ""}</td>
                <td><strong>${esc(t.title)}</strong><div class="muted">${esc(t.next_action)}</div></td>
                <td>${t.isSystem ? `<button class="btn btn-ghost btn-sm" data-snooze-sys="${esc(t.id)}">Snooze</button>` : `<span class="muted">${esc(t.domain)}</span>`}</td>
              </tr>`).join("")}
          </tbody></table>
        `}
      </div>
    </div>
  `;

  $("focusCaptureForm").onsubmit = async (e) => {
    e.preventDefault();
    const val = $("focusCaptureInput").value.trim();
    if (!val) return;
    await state.adapter.addInbox(val, "focus");
    toast("Captured to Inbox");
    await reloadTabs(["inbox"]);
  };
  $("goAddTxn").onclick = () => openNewTxnDrawer();
  if ($("btnAddQuickNotice")) $("btnAddQuickNotice").onclick = () => openPeopleDrawer({ blueprint_id: "bp_notice" });
  if ($("btnAddQuickInv")) $("btnAddQuickInv").onclick = () => openPeopleDrawer({ blueprint_id: "bp_inventory" });
  const noticeMap = Object.fromEntries(notices.map((n) => [n.id, n]));
  root.querySelectorAll("[data-renew-notice]").forEach((b) => {
    b.onclick = async () => {
      const n = noticeMap[b.dataset.renewNotice];
      if (!n || !n.entityId || !n.advanceField || !n.nextCycleDate) return;
      const ent = state.people.find((p) => p.person_id === n.entityId);
      if (!ent) return;
      b.disabled = true;
      try {
        const nextProps = { ...parseEntityProps(ent), [n.advanceField]: n.nextCycleDate };
        await state.adapter.updatePerson(ent.person_id, { properties: nextProps });
        toast(`Advanced "${n.title}" to ${n.nextCycleDate}`);
        await reloadTabs(["people"]);
      } catch (err) {
        b.disabled = false;
        toast(err?.message || "Could not advance date");
      }
    };
  });
  root.querySelectorAll("[data-log-notice]").forEach((b) => {
    b.onclick = () => {
      const n = noticeMap[b.dataset.logNotice];
      if (!n) return;
      openNewTxnDrawer(n.title, n.expectedAmount || "", null);
    };
  });
  root.querySelectorAll("[data-dl-ics]").forEach((b) => {
    b.onclick = () => { const n = noticeMap[b.dataset.dlIcs]; if (n) downloadIcsEvent(n); };
  });
  root.querySelectorAll("[data-notice-ent]").forEach((el) => {
    el.onclick = () => { setRoute("people"); openPersonDetailDrawer(el.dataset.noticeEnt); };
  });
  root.querySelectorAll("[data-notice-acc]").forEach((el) => {
    el.onclick = () => openAccountFormDrawer(el.dataset.noticeAcc);
  });
  if ($("goUnsplit")) $("goUnsplit").onclick = () => { state.financeFilter = "unsplit"; setRoute("finance"); };
  root.querySelectorAll("[data-open-task]").forEach((el) => {
    el.onclick = () => openTaskDrawer(el.dataset.openTask);
  });
  const sysMap = Object.fromEntries(computeSystemTasks().map((s) => [s.id, s]));
  root.querySelectorAll("[data-sys-task]").forEach((el) => {
    el.onclick = () => sysMap[el.dataset.sysTask]?.run();
  });
  root.querySelectorAll("[data-snooze-sys]").forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); openSysTaskActionDrawer(b.dataset.snoozeSys); };
  });
}

/* ---------------- INBOX ---------------- */
function renderInbox(root) {
  const items = state.inbox.filter((i) => i.status === "unprocessed");
  root.innerHTML = `
    <div class="stack">
      <div class="card">
        <form class="capture-bar" id="inboxCaptureForm">
          <input type="text" id="inboxCaptureInput" placeholder="Quick capture to Inbox..." required />
          <button class="btn btn-primary" type="submit">Add</button>
        </form>
      </div>

      <div class="card">
        <h3 style="margin-bottom:12px;">Unprocessed (${items.length})</h3>
        ${items.length === 0 ? `<p class="muted">Inbox zero! Everything has been processed.</p>` : `
          <div class="stack">
            ${items.map((item) => `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--rule);flex-wrap:wrap;">
                <div>
                  <div>${esc(item.raw_text)}</div>
                  <div class="muted">${esc(item.created_at.slice(0, 16).replace("T", " "))} · ${esc(item.source)}</div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-outline btn-sm" data-inb-task="${esc(item.id)}">→ Task</button>
                  <button class="btn btn-outline btn-sm" data-inb-txn="${esc(item.id)}">→ Expense</button>
                  <button class="btn btn-ghost btn-sm" data-inb-arch="${esc(item.id)}">Archive</button>
                </div>
              </div>
            `).join("")}
          </div>
        `}
      </div>
    </div>
  `;

  $("inboxCaptureForm").onsubmit = async (e) => {
    e.preventDefault();
    const val = $("inboxCaptureInput").value.trim();
    if (!val) return;
    await state.adapter.addInbox(val, "inbox");
    toast("Added to Inbox");
    await loadAll();
  };

  root.querySelectorAll("[data-inb-task]").forEach((b) => {
    b.onclick = () => {
      const item = state.inbox.find((i) => i.id === b.dataset.inbTask);
      openNewTaskDrawer(item.raw_text, item.id);
    };
  });
  root.querySelectorAll("[data-inb-txn]").forEach((b) => {
    b.onclick = () => {
      const item = state.inbox.find((i) => i.id === b.dataset.inbTxn);
      const numMatch = item.raw_text.match(/\b(\d+(?:\.\d{1,2})?)\b/);
      openNewTxnDrawer(item.raw_text, numMatch ? numMatch[1] : "", item.id);
    };
  });
  root.querySelectorAll("[data-inb-arch]").forEach((b) => {
    b.onclick = async () => {
      await state.adapter.updateInboxStatus(b.dataset.inbArch, "archived");
      toast("Archived");
      await loadAll();
    };
  });
}

/* ---------------- TASKS OS ---------------- */
function renderTasks(root) {
  const sysTasks = computeSystemTasks(state.showSnoozed);
  const open = [...sysTasks, ...state.tasks.filter((t) => t.status !== "done")].filter((t) => {
    if (state.personalOnly && t.project !== "Personal") return false;
    if (state.taskFilterPriority !== "All" && t.priority !== state.taskFilterPriority) return false;
    if (state.taskSearch) {
      const q = state.taskSearch.toLowerCase();
      if (!(`${t.title} ${t.next_action} ${t.domain} ${t.project}`.toLowerCase().includes(q))) return false;
    }
    return true;
  });

  const priOrder = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
  open.sort((a, b) => (priOrder[a.priority] ?? 9) - (priOrder[b.priority] ?? 9));

  let bodyHtml = "";
  if (state.taskView === "table") {
    const taskPage = paginateRows("tasks", open);
    bodyHtml = `
      <div class="card" style="padding:0;overflow-x:auto;">
        <table>
          <thead><tr><th>Priority</th><th>Task</th><th>Domain</th><th>Project</th><th>Due</th><th></th></tr></thead>
          <tbody>
            ${taskPage.pageItems.map((t) => `
              <tr class="clickable" ${t.isSystem ? `data-sys-task="${esc(t.id)}"` : `data-open-task="${esc(t.id)}"`}>
                <td><span class="tag tag-${esc(t.priority)}">${esc(t.priority)}</span>${t.isSystem ? ' <span class="tag tag-Low">SYS</span>' : ""}</td>
                <td><strong>${esc(t.title)}</strong><div class="muted">${esc(t.next_action)}</div></td>
                <td>${esc(t.domain)}</td>
                <td>${esc(t.project)}</td>
                <td class="num">${esc(t.due_date || "—")}</td>
                <td>${t.isSystem ? `<button class="btn btn-ghost btn-sm" data-snooze-sys="${esc(t.id)}">Snooze</button>` : `<button class="btn btn-outline btn-sm" data-done-task="${esc(t.id)}">Done</button>`}</td>
              </tr>`).join("")}
          </tbody>
        </table>
        ${renderPager("tasks", taskPage)}
      </div>`;
  } else if (state.taskView === "kanban") {
    bodyHtml = `
      <div class="kanban">
        ${PRIORITIES.map((p) => {
          const col = open.filter((t) => t.priority === p);
          return `
            <div class="kanban-col">
              <div class="kanban-head"><span>${p}</span><span class="badge">${col.length}</span></div>
              ${col.map((t) => `
                <div class="k-card" ${t.isSystem ? `data-sys-task="${esc(t.id)}"` : `data-open-task="${esc(t.id)}"`}>
                  <div style="font-weight:600;margin-bottom:4px;">${t.isSystem ? '<span class="tag tag-Low">SYS</span> ' : ""}${esc(t.title)}</div>
                  <div class="muted">${esc(t.domain)} · ${esc(t.project)}</div>
                </div>`).join("")}
            </div>`;
        }).join("")}
      </div>`;
  } else {
    const groups = {};
    open.forEach((t) => { (groups[t.domain || "Other"] ||= []).push(t); });
    bodyHtml = `
      <div class="grid-2">
        ${Object.entries(groups).map(([dom, list]) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <h3>${esc(dom)}</h3><span class="badge">${list.length}</span>
            </div>
            <div class="stack" style="gap:8px;">
              ${list.map((t) => `
                <div class="k-card" ${t.isSystem ? `data-sys-task="${esc(t.id)}"` : `data-open-task="${esc(t.id)}"`}>
                  <div style="display:flex;justify-content:space-between;gap:8px;">
                    <strong>${t.isSystem ? '<span class="tag tag-Low">SYS</span> ' : ""}${esc(t.title)}</strong>
                    <span class="tag tag-${esc(t.priority)}">${esc(t.priority)}</span>
                  </div>
                  ${t.next_action ? `<div class="muted">${esc(t.next_action)}</div>` : ""}
                </div>`).join("")}
            </div>
          </div>`).join("")}
      </div>`;
  }

  root.innerHTML = `
    <div class="stack">
      <div class="toolbar">
        <button class="chip ${state.taskView === "table" ? "active" : ""}" data-tview="table">Table</button>
        <button class="chip ${state.taskView === "kanban" ? "active" : ""}" data-tview="kanban">Kanban</button>
        <button class="chip ${state.taskView === "domain" ? "active" : ""}" data-tview="domain">By Domain</button>
        <span style="width:1px;height:20px;background:var(--rule);margin:0 4px;"></span>
        <button class="chip ${state.personalOnly ? "active" : ""}" id="togglePersonal">Personal Only</button>
        <button class="chip ${state.showSnoozed ? "active" : ""}" id="toggleSnoozed">Show Snoozed</button>
        ${["All", ...PRIORITIES].map((p) => `<button class="chip ${state.taskFilterPriority === p ? "active" : ""}" data-tpri="${p}">${p}</button>`).join("")}
        <input type="search" id="taskSearchInput" placeholder="Filter tasks..." value="${esc(state.taskSearch)}" style="max-width:220px;" />
      </div>
      ${bodyHtml}
    </div>
  `;

  root.querySelectorAll("[data-tview]").forEach((b) => { b.onclick = () => { state.taskView = b.dataset.tview; render(); }; });
  root.querySelectorAll("[data-tpri]").forEach((b) => { b.onclick = () => { state.taskFilterPriority = b.dataset.tpri; state.pages.tasks = 1; render(); }; });
  $("togglePersonal").onclick = () => { state.personalOnly = !state.personalOnly; state.pages.tasks = 1; render(); };
  $("toggleSnoozed").onclick = () => { state.showSnoozed = !state.showSnoozed; state.pages.tasks = 1; render(); };
  $("taskSearchInput").oninput = (e) => { state.taskSearch = e.target.value; state.pages.tasks = 1; render(); };
  root.querySelectorAll("[data-done-task]").forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      await state.adapter.updateTask(b.dataset.doneTask, { status: "done" });
      toast("Task marked done");
      await loadAll();
    };
  });
  root.querySelectorAll("[data-open-task]").forEach((el) => {
    el.onclick = () => openTaskDrawer(el.dataset.openTask);
  });
  const sysMap = Object.fromEntries(computeSystemTasks().map((s) => [s.id, s]));
  root.querySelectorAll("[data-sys-task]").forEach((el) => {
    el.onclick = () => sysMap[el.dataset.sysTask]?.run();
  });
  root.querySelectorAll("[data-snooze-sys]").forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); openSysTaskActionDrawer(b.dataset.snoozeSys); };
  });
}

/* ---------------- FINANCE LEDGER & SPLITS ---------------- */
function computeAccountBalances(asOfDate = null) {
  const map = {};
  state.accounts.forEach((a) => {
    map[a.account_id] = { ...a, inflow: 0, outflow: 0, balance: Number(a.opening_balance || 0) };
  });
  state.txns.forEach((t) => {
    if (asOfDate && t.date > asOfDate) return;
    if (t.type === "iou_paid_by_other") return;
    const acc = map[t.account_id];
    if (!acc) return;
    const amt = Number(t.amount || 0);
    if (t.direction === "credit") {
      acc.inflow += amt;
      acc.balance += amt;
    } else {
      acc.outflow += amt;
      acc.balance -= amt;
    }
  });
  return Object.values(map);
}

function getAccountCheckpointWindows(accountId) {
  const acc = state.accounts.find((a) => a.account_id === accountId);
  if (!acc) return [];
  const cps = state.checkpoints
    .filter((c) => c.account_id === accountId)
    .slice()
    .sort((a, b) => a.as_of_date.localeCompare(b.as_of_date));
  let prevDate = null;
  let prevBal = Number(acc.opening_balance || 0);
  const windows = [];
  for (const cp of cps) {
    let loggedNet = 0;
    for (const t of state.txns) {
      if (t.account_id !== accountId || t.type === "iou_paid_by_other") continue;
      if (t.date > cp.as_of_date) continue;
      if (prevDate !== null && t.date <= prevDate) continue;
      const amt = Number(t.amount || 0);
      loggedNet += t.direction === "credit" ? amt : -amt;
    }
    const expectedNet = Number(cp.recorded_balance) - prevBal;
    const missing = expectedNet - loggedNet;
    windows.push({
      ...cp,
      prevDate,
      prevBal,
      expectedNet,
      loggedNet,
      missing,
      mismatch: Math.abs(missing) >= 0.01,
    });
    prevDate = cp.as_of_date;
    prevBal = Number(cp.recorded_balance);
  }
  return windows.reverse();
}

function getPeriodBounds(period, customFrom = "", customTo = "") {
  const today = todayISO();
  const d = new Date();
  const y = d.getFullYear(), m = d.getMonth();
  const fmtYM = (yr, mo) => `${yr}-${String(mo + 1).padStart(2, "0")}`;
  if (period === "month") return [fmtYM(y, m) + "-01", today];
  if (period === "last_month") {
    const lm = new Date(y, m - 1, 1);
    const ym = fmtYM(lm.getFullYear(), lm.getMonth());
    return [ym + "-01", ym + "-31"];
  }
  if (period === "quarter") {
    const qStart = Math.floor(m / 3) * 3;
    return [fmtYM(y, qStart) + "-01", today];
  }
  if (period === "last_quarter") {
    const qStart = Math.floor(m / 3) * 3 - 3;
    const qs = new Date(y, qStart, 1);
    const qe = new Date(y, qStart + 2, 1);
    return [fmtYM(qs.getFullYear(), qs.getMonth()) + "-01", fmtYM(qe.getFullYear(), qe.getMonth()) + "-31"];
  }
  if (period === "year") return [`${y}-01-01`, today];
  if (period === "last_year") return [`${y - 1}-01-01`, `${y - 1}-12-31`];
  if (period === "fy") {
    const fyStart = m >= 3 ? y : y - 1;
    return [`${fyStart}-04-01`, today];
  }
  if (period === "last_fy") {
    const fyStart = (m >= 3 ? y : y - 1) - 1;
    return [`${fyStart}-04-01`, `${fyStart + 1}-03-31`];
  }
  if (period === "3m") {
    const m3 = new Date(y, m - 2, 1);
    return [fmtYM(m3.getFullYear(), m3.getMonth()) + "-01", today];
  }
  if (period === "custom") return [customFrom || "0000-01-01", customTo || "9999-12-31"];
  // lifetime
  const allDates = [...state.txns.map((t) => t.date), ...state.checkpoints.map((c) => c.as_of_date)].filter(Boolean).sort();
  return [allDates[0] || fmtYM(y, m) + "-01", today];
}

function getSamplePoints(fromD, toD) {
  const start = new Date(fromD + "T00:00:00");
  const end = new Date(toD + "T00:00:00");
  const totalMonths = Math.max(1, (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1);
  const step = Math.max(1, Math.ceil(totalMonths / 24));
  const pts = [];
  const cur = new Date(start.getFullYear(), start.getMonth(), 1);
  const endMonthStart = new Date(end.getFullYear(), end.getMonth(), 1);
  while (cur <= endMonthStart) {
    const ym = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}`;
    const eom = ym + "-31";
    pts.push({ asOf: eom > toD ? toD : eom, label: cur.toLocaleString("en-US", { month: "short", year: "2-digit" }) });
    cur.setMonth(cur.getMonth() + step);
  }
  if (!pts.length || pts[pts.length - 1].asOf < toD) {
    pts.push({ asOf: toD, label: end.toLocaleString("en-US", { month: "short", year: "2-digit" }) });
  }
  if (pts.length === 1) {
    pts.unshift({ asOf: fromD, label: fromD.slice(5) });
  }
  return pts;
}

function getAccountOwners() {
  const owners = new Set(["Self"]);
  state.accounts.forEach((a) => { if (a.owner_person && a.owner_person.trim()) owners.add(a.owner_person.trim()); });
  return [...owners];
}

function accountIncluded(acc, ownerFilter = "all") {
  if (!acc || acc.status === "closed") return false;
  if (acc.exclude_net_worth === "true" || acc.exclude_net_worth === true) return false;
  if (ownerFilter !== "all" && (acc.owner_person || "Self") !== ownerFilter) return false;
  return true;
}

function computeAnchoredNetWorth(asOfDate, ownerFilter = "all") {
  let total = 0;
  for (const acc of state.accounts) {
    if (!accountIncluded(acc, ownerFilter)) continue;
    const cps = state.checkpoints
      .filter((c) => c.account_id === acc.account_id && c.as_of_date <= asOfDate)
      .sort((a, b) => b.as_of_date.localeCompare(a.as_of_date));
    let bal = cps.length ? Number(cps[0].recorded_balance) : Number(acc.opening_balance || 0);
    const afterDate = cps.length ? cps[0].as_of_date : null;
    for (const t of state.txns) {
      if (t.account_id !== acc.account_id || t.type === "iou_paid_by_other") continue;
      if (t.date > asOfDate) continue;
      if (afterDate && t.date <= afterDate) continue;
      const amt = Number(t.amount || 0);
      bal += t.direction === "credit" ? amt : -amt;
    }
    total += bal;
  }
  return total;
}

function fmtCompactINR(n) {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

function getNetWorthPoints(fromD, toD, ownerFilter = "all") {
  return getSamplePoints(fromD, toD).map((p) => {
    const ledgerBals = computeAccountBalances(p.asOf).filter((a) => accountIncluded(a, ownerFilter));
    return {
      ...p,
      ledger: ledgerBals.reduce((s, a) => s + a.balance, 0),
      anchored: computeAnchoredNetWorth(p.asOf, ownerFilter),
    };
  });
}

function renderNetWorthSvg(fromD, toD, ownerFilter = "all", opts = {}) {
  const pts = opts.pts || getNetWorthPoints(fromD, toD, ownerFilter);
  const full = Boolean(opts.full);
  const vals = pts.flatMap((p) => [p.ledger, p.anchored]);
  const minV = Math.min(...vals, 0), maxV = Math.max(...vals, 1);
  const span = Math.max(1, maxV - minV);
  const W = full ? 1080 : 960, H = opts.height || (full ? 360 : 230);
  const padL = full ? 72 : 64, padR = full ? 42 : 36, padT = full ? 34 : 30, padB = full ? 38 : 34;
  const toY = (v) => padT + (1 - (v - minV) / span) * (H - padT - padB);
  const toX = (i) => padL + (i / Math.max(1, pts.length - 1)) * (W - padL - padR);

  const anchPoly = pts.map((p, i) => `${toX(i).toFixed(1)},${toY(p.anchored).toFixed(1)}`).join(" ");
  const ledgPoly = pts.map((p, i) => `${toX(i).toFixed(1)},${toY(p.ledger).toFixed(1)}`).join(" ");
  const labelStep = full ? 1 : (pts.length > 14 ? 2 : 1);
  const gridVals = full
    ? [minV, minV + span * 0.25, minV + span * 0.5, minV + span * 0.75, maxV]
    : [minV, minV + span / 2, maxV];

  return `
    <svg class="chart-svg" viewBox="0 0 ${W} ${H}">
      ${gridVals.map((gv) => `
        <line x1="${padL}" y1="${toY(gv).toFixed(1)}" x2="${W - padR}" y2="${toY(gv).toFixed(1)}" stroke="var(--rule)" stroke-width="1" stroke-dasharray="${gv === minV ? "" : "3 3"}" />
        <text x="${padL - 10}" y="${(toY(gv) + 4).toFixed(1)}" text-anchor="end" font-size="${full ? 12 : 11}" fill="var(--ink-3)" font-family="IBM Plex Mono, monospace">${fmtCompactINR(gv)}</text>
      `).join("")}
      <polyline fill="none" stroke="var(--accent)" stroke-width="${full ? 3.2 : 2.8}" points="${anchPoly}" />
      <polyline fill="none" stroke="var(--soon)" stroke-width="${full ? 2.4 : 2}" stroke-dasharray="5,4" points="${ledgPoly}" />
      ${pts.map((p, i) => {
        const showX = full ? (pts.length <= 16 || i % 2 === 0 || i === pts.length - 1) : (i % labelStep === 0 || i === pts.length - 1);
        const showVal = full ? (pts.length <= 18 || i === 0 || i === pts.length - 1 || i % 2 === 0) : (pts.length <= 12 || i === 0 || i === pts.length - 1 || i % 2 === 0);
        const cx = toX(i).toFixed(1), cyA = toY(p.anchored).toFixed(1), cyL = toY(p.ledger).toFixed(1);
        const valY = Math.max(14, Number(cyA) - 10).toFixed(1);
        return `
        <g>
          <title>${esc(p.label)} (${esc(p.asOf)}): Checkpoint ${fmtINR(p.anchored)} | Ledger ${fmtINR(p.ledger)}</title>
          <circle cx="${cx}" cy="${cyA}" r="${full ? 5 : 4.2}" fill="var(--accent)" />
          <circle cx="${cx}" cy="${cyL}" r="${full ? 3.4 : 2.8}" fill="var(--soon)" />
          ${showVal ? `<text x="${cx}" y="${valY}" text-anchor="middle" font-size="${full ? 11 : 10.5}" fill="var(--ink-2)" font-family="IBM Plex Mono, monospace">${fmtCompactINR(p.anchored)}</text>` : ""}
          ${showX ? `<text x="${cx}" y="${H - 10}" text-anchor="middle" font-size="${full ? 11.5 : 11}" fill="var(--ink-3)">${esc(p.label)}</text>` : ""}
        </g>`;
      }).join("")}
    </svg>`;
}

function openNetWorthModal(fromD, toD, ownerFilter = "all") {
  const existing = document.getElementById("nwModalBackdrop");
  if (existing) existing.remove();
  const pts = getNetWorthPoints(fromD, toD, ownerFilter);
  const backdrop = document.createElement("div");
  backdrop.id = "nwModalBackdrop";
  backdrop.className = "nw-modal-backdrop";
  const close = () => {
    backdrop.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  backdrop.innerHTML = `
    <div class="nw-modal" role="dialog" aria-modal="true" aria-label="Net Worth Trend">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;">Net Worth Trend</h2>
          <div class="muted" style="font-size:12px;margin-top:2px;">${esc(ownerFilter === "all" ? "All Household" : ownerFilter)} · ${esc(fromD)} to ${esc(toD)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
          <div class="muted" style="display:flex;gap:12px;font-size:12px;">
            <span><span style="color:var(--accent);font-weight:700;">━━</span> Checkpoint</span>
            <span><span style="color:var(--soon);font-weight:700;">┈</span> Ledger</span>
          </div>
          <button class="btn btn-outline btn-sm" id="nwModalClose">Close (Esc)</button>
        </div>
      </div>
      <div class="card" style="padding:16px 18px;">
        ${renderNetWorthSvg(fromD, toD, ownerFilter, { full: true, pts })}
      </div>
      <div class="table-wrap" style="max-height:34vh;overflow:auto;">
        <table class="data-table nw-modal-table">
          <thead>
            <tr>
              <th>Period</th>
              <th>As Of</th>
              <th style="text-align:right;">Checkpoint</th>
              <th style="text-align:right;">Ledger</th>
              <th style="text-align:right;">Diff</th>
            </tr>
          </thead>
          <tbody>
            ${[...pts].reverse().map((p) => {
              const diff = p.anchored - p.ledger;
              return `<tr>
                <td><strong>${esc(p.label)}</strong></td>
                <td class="num muted">${esc(p.asOf)}</td>
                <td class="num" style="text-align:right;">${fmtINR(p.anchored)}</td>
                <td class="num" style="text-align:right;">${fmtINR(p.ledger)}</td>
                <td class="num" style="text-align:right;color:${Math.abs(diff) < 1 ? "var(--ok)" : "var(--soon)"};">${diff >= 0 ? "+" : "-"}${fmtINR(Math.abs(diff))}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  backdrop.onclick = (e) => { if (e.target === backdrop) close(); };
  backdrop.querySelector("#nwModalClose").onclick = close;
  document.addEventListener("keydown", onKey);
}

const PIE_COLORS = ["#234F43", "#8F6111", "#3E6B9E", "#7A4B8C", "#A02D24", "#4A7C59", "#C2843C", "#6B7280"];

function renderDonutSvg(entries, centerLabel, centerVal) {
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (total <= 0) return `<p class="muted">No data for this period.</p>`;
  const R = 52, C = 2 * Math.PI * R;
  let offset = 0;
  const slices = entries.slice(0, 7);
  const rest = entries.slice(7).reduce((s, [, v]) => s + v, 0);
  if (rest > 0) slices.push(["Other", rest]);

  return `
    <div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap;">
      <svg width="140" height="140" viewBox="0 0 140 140" style="flex-shrink:0;">
        <g transform="rotate(-90 70 70)">
          ${slices.map(([, val], idx) => {
            const len = (val / total) * C;
            const seg = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${PIE_COLORS[idx % PIE_COLORS.length]}" stroke-width="20" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" />`;
            offset += len;
            return seg;
          }).join("")}
        </g>
        <text x="70" y="66" text-anchor="middle" font-size="10" fill="var(--ink-3)">${esc(centerLabel)}</text>
        <text x="70" y="82" text-anchor="middle" font-size="12" font-weight="700" fill="var(--ink)">${fmtINR(Math.round(centerVal))}</text>
      </svg>
      <div class="stack" style="gap:5px;flex:1;min-width:150px;">
        ${slices.map(([k, val], idx) => `
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;gap:8px;">
            <span style="display:flex;align-items:center;gap:6px;">
              <span style="width:9px;height:9px;border-radius:2px;background:${PIE_COLORS[idx % PIE_COLORS.length]};display:inline-block;"></span>
              ${esc(k)}
            </span>
            <span class="num">${fmtINR(val)} (${Math.round((val / total) * 100)}%)</span>
          </div>`).join("")}
      </div>
    </div>`;
}

function getUncategorizedRemainder(t, splitsByTxn) {
  if (!t) return 0;
  const st = t.reconcile_status || "unsplit";
  if (st !== "unsplit" && st !== "partial") return 0;
  if (t.type === "transfer" || t.type === "iou_paid_by_other") return 0;
  const tSplits = splitsByTxn.get(t.txn_id) || [];
  const used = tSplits.reduce((a, b) => a + Number(b.amount || 0), 0);
  return Math.max(0, Number(t.amount || 0) - used);
}

function renderCashFlowSvg(fromD, toD, ownerFilter = "all") {
  const txnMap = Object.fromEntries(state.txns.map((t) => [t.txn_id, t]));
  const accObjMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a]));
  const splitsByTxn = new Map();
  for (const s of state.splits) {
    if (!splitsByTxn.has(s.txn_id)) splitsByTxn.set(s.txn_id, []);
    splitsByTxn.get(s.txn_id).push(s);
  }
  const matchOwner = (t) => {
    if (ownerFilter === "all") return true;
    const acc = t?.account_id ? accObjMap[t.account_id] : null;
    return (acc?.owner_person || "Self") === ownerFilter;
  };
  const buckets = new Map();
  const ensure = (ym) => {
    if (!buckets.has(ym)) buckets.set(ym, { ym, inc: 0, exp: 0, unkInc: 0, unkExp: 0 });
    return buckets.get(ym);
  };
  for (const s of state.splits) {
    if (s.owner !== "self" || !s.date || s.date < fromD || s.date > toD) continue;
    const t = txnMap[s.txn_id];
    if (!matchOwner(t)) continue;
    if ((s.category || "").toLowerCase() === "transfer") continue;
    if (t?.type === "income" || t?.direction === "credit") {
      ensure(s.date.slice(0, 7)).inc += Number(s.amount || 0) + Number(s.tds_amount || 0);
    } else {
      ensure(s.date.slice(0, 7)).exp += Number(s.amount || 0);
    }
  }
  for (const t of state.txns) {
    if (!t.date || t.date < fromD || t.date > toD || !matchOwner(t)) continue;
    if (t.direction === "credit" && t.type === "income" && !splitsByTxn.has(t.txn_id)) {
      ensure(t.date.slice(0, 7)).inc += Number(t.amount || 0);
      continue;
    }
    if (state.dashShowUnknown) {
      const rem = getUncategorizedRemainder(t, splitsByTxn);
      if (rem > 0.01) {
        if (t.direction === "credit") ensure(t.date.slice(0, 7)).unkInc += rem;
        else ensure(t.date.slice(0, 7)).unkExp += rem;
      }
    }
  }
  const allRows = [...buckets.values()].sort((a, b) => a.ym.localeCompare(b.ym));
  const win = state.dashCfWindow === "all" ? allRows.length : Number(state.dashCfWindow || 24);
  const rows = allRows.slice(-Math.max(1, win));
  if (!rows.length) return `<p class="muted">No cash flow in this period yet.</p>`;

  const W = Math.max(960, rows.length * 44), H = 240, padL = 64, padR = 20, padT = 22, padB = 34;
  const maxV = Math.max(1, ...rows.flatMap((r) => [r.inc + r.unkInc, r.exp + r.unkExp]));
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const slot = plotW / rows.length;
  const barW = Math.min(24, Math.max(5, slot * 0.34));
  const yOf = (v) => padT + plotH - (v / maxV) * plotH;
  const fmtShort = (v) => v >= 100000 ? `${(v / 100000).toFixed(1)}L` : v >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`;
  const xStep = rows.length > 28 ? 3 : rows.length > 16 ? 2 : 1;

  const grid = [0, 0.5, 1].map((f) => {
    const y = padT + plotH * (1 - f);
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--rule)" stroke-dasharray="3 3" /><text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="var(--ink-3)" font-size="10.5" font-family="IBM Plex Mono, monospace">${fmtShort(maxV * f)}</text>`;
  }).join("");

  const bars = rows.map((r, i) => {
    const cx = padL + i * slot + slot / 2;
    const hInc = (r.inc / maxV) * plotH, hUnkInc = (r.unkInc / maxV) * plotH;
    const hExp = (r.exp / maxV) * plotH, hUnkExp = (r.unkExp / maxV) * plotH;
    const totInc = r.inc + r.unkInc, totExp = r.exp + r.unkExp;
    const net = totInc - totExp;
    const showLbl = i % xStep === 0 || i === rows.length - 1;
    const showVal = rows.length <= 16 && totInc > 0;
    const unkTip = (r.unkInc > 0 || r.unkExp > 0) ? ` (Unknown In: ${fmtINR(r.unkInc)} · Out: ${fmtINR(r.unkExp)})` : "";
    return `<g>
      <title>${esc(r.ym)} · In: ${fmtINR(totInc)} · Out: ${fmtINR(totExp)} · Net: ${net >= 0 ? "+" : "-"}${fmtINR(Math.abs(net))}${unkTip}</title>
      <rect x="${cx - barW - 1}" y="${yOf(r.inc)}" width="${barW}" height="${Math.max(0, hInc)}" rx="2" fill="var(--ok)" opacity="0.9" />
      ${hUnkInc > 0 ? `<rect x="${cx - barW - 1}" y="${yOf(totInc)}" width="${barW}" height="${Math.max(0, hUnkInc)}" rx="2" fill="#94a3b8" opacity="0.55" />` : ""}
      <rect x="${cx + 1}" y="${yOf(r.exp)}" width="${barW}" height="${Math.max(0, hExp)}" rx="2" fill="var(--over)" opacity="0.88" />
      ${hUnkExp > 0 ? `<rect x="${cx + 1}" y="${yOf(totExp)}" width="${barW}" height="${Math.max(0, hUnkExp)}" rx="2" fill="#94a3b8" opacity="0.8" />` : ""}
      ${showVal ? `<text x="${cx - barW / 2 - 1}" y="${Math.max(11, yOf(totInc) - 4)}" text-anchor="middle" fill="var(--ink-3)" font-size="8.5" font-family="IBM Plex Mono, monospace">${fmtShort(totInc)}</text>` : ""}
      ${showLbl ? `<text x="${cx}" y="${H - 10}" text-anchor="middle" fill="var(--ink-3)" font-size="9.5" font-family="IBM Plex Mono, monospace">${esc(r.ym.slice(2))}</text>` : ""}
    </g>`;
  }).join("");

  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly cash flow">${grid}${bars}</svg>`;
}

function renderFinanceDashboard(balances) {
  const [fromD, toD] = getPeriodBounds(state.dashPeriod);
  const txnMap = Object.fromEntries(state.txns.map((t) => [t.txn_id, t]));
  const accObjMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a]));
  const matchDashOwner = (t) => {
    if (state.dashOwner === "all") return true;
    const acc = t?.account_id ? accObjMap[t.account_id] : null;
    return (acc?.owner_person || "Self") === state.dashOwner;
  };
  const splitsByTxnDash = new Map();
  for (const s of state.splits) {
    if (!splitsByTxnDash.has(s.txn_id)) splitsByTxnDash.set(s.txn_id, []);
    splitsByTxnDash.get(s.txn_id).push(s);
  }
  const pSplits = state.splits.filter((s) => s.owner === "self" && txnMap[s.txn_id]?.type !== "income" && txnMap[s.txn_id]?.direction !== "credit" && (s.category || "").toLowerCase() !== "transfer" && s.date >= fromD && s.date <= toD && matchDashOwner(txnMap[s.txn_id]));
  const pIncomeTxns = state.txns.filter((t) => t.date >= fromD && t.date <= toD && t.direction === "credit" && (t.type === "income" || (splitsByTxnDash.has(t.txn_id) && splitsByTxnDash.get(t.txn_id).some((s) => s.owner === "self"))) && matchDashOwner(t));
  let unkIncome = 0, unkSpend = 0;
  for (const t of state.txns) {
    if (!t.date || t.date < fromD || t.date > toD || !matchDashOwner(t)) continue;
    if (t.direction === "credit" && t.type === "income" && !splitsByTxnDash.has(t.txn_id)) continue;
    const rem = getUncategorizedRemainder(t, splitsByTxnDash);
    if (rem > 0.01) {
      if (t.direction === "credit") unkIncome += rem;
      else unkSpend += rem;
    }
  }
  const catIncome = pIncomeTxns.reduce((sum, t) => {
    const tSplits = splitsByTxnDash.get(t.txn_id) || [];
    if (tSplits.length > 0) return sum + tSplits.filter((s) => (s.owner || "self") === "self").reduce((a, b) => a + Number(b.amount || 0) + Number(b.tds_amount || 0), 0);
    return sum + Number(t.amount || 0);
  }, 0);
  const catSpend = pSplits.reduce((s, x) => s + Number(x.amount || 0), 0);
  const pIncome = catIncome + (state.dashShowUnknown ? unkIncome : 0);
  const pSpend = catSpend + (state.dashShowUnknown ? unkSpend : 0);
  const netFlow = pIncome - pSpend;
  const savRate = pIncome > 0 ? Math.round((netFlow / pIncome) * 100) : 0;

  const periodUnsplit = state.txns.filter((t) => t.date >= fromD && t.date <= toD && (t.reconcile_status === "unsplit" || t.reconcile_status === "partial" || !t.reconcile_status) && matchDashOwner(t));
  const periodUnsplitAmt = periodUnsplit.reduce((s, t) => s + Number(t.amount || 0), 0);

  const bankCash = balances.filter((a) => accountIncluded(a, state.dashOwner) && ["bank", "current", "cash", "wallet", "platform"].includes(a.type)).reduce((s, a) => s + a.balance, 0);
  const invEquityMf = balances.filter((a) => accountIncluded(a, state.dashOwner) && ["investment", "demat"].includes(a.type)).reduce((s, a) => s + a.balance, 0);
  const invFdRd = balances.filter((a) => accountIncluded(a, state.dashOwner) && ["fd", "rd"].includes(a.type)).reduce((s, a) => s + a.balance, 0);
  const invTax = balances.filter((a) => accountIncluded(a, state.dashOwner) && a.type === "tax_asset").reduce((s, a) => s + a.balance, 0);
  const invTotal = invEquityMf + invFdRd + invTax;
  const debtTotal = balances.filter((a) => accountIncluded(a, state.dashOwner) && (a.type === "credit_card" || a.type === "loan")).reduce((s, a) => s + a.balance, 0);
  const netWorth = bankCash + invTotal - debtTotal;
  // Balance sheet includes net receivables/payables separately for Kubera-style clarity
  const bsTotalAssets = bankCash + invTotal;
  const bsTotalLiab = debtTotal;

  // Match header IOU math exactly (includes reimbursement & any non-settled status via shared helpers)
  const openIOURows = state.splits.filter((s) => (s.settled_status || "open") !== "settled" && isIOUOwner(s.owner));
  const netIou = openIOURows.reduce((sum, x) => sum + iouSignedAmount(x), 0);
  const openRec = openIOURows.filter((x) => iouSignedAmount(x) > 0).reduce((s, x) => s + iouSignedAmount(x), 0);
  const openPay = openIOURows.filter((x) => iouSignedAmount(x) < 0).reduce((s, x) => s + Math.abs(iouSignedAmount(x)), 0);

  const holdMktInfo = (() => {
    const holdings = state.people.filter((p) => (p.status || "active") !== "archived" && isHoldingEntity(p));
    let cost = 0, mkt = 0, hasNavDiff = false;
    holdings.forEach((h) => {
      const st = computeHoldingStats(h.person_id);
      cost += st.totalInvested;
      mkt += st.currentVal;
      if (Math.abs(st.currentVal - st.totalInvested) >= 1) hasNavDiff = true;
    });
    return { hasNavDiff, cost, mkt, pnl: Math.round((mkt - cost) * 100) / 100 };
  })();
  const owners = getAccountOwners();

  // Fix: blank need_tier -> "Untiered" (never inflate "Essential"); optionally include unsplit/partial as "Unknown"
  const pieBuckets = {};
  pSplits.forEach((s) => {
    const k = state.dashPieMode === "need_tier" ? (s.need_tier || "Untiered") : (s.category || "Other");
    pieBuckets[k] = (pieBuckets[k] || 0) + Number(s.amount || 0);
  });
  if (state.dashShowUnknown && unkSpend > 0.01) {
    pieBuckets["Unknown"] = (pieBuckets["Unknown"] || 0) + unkSpend;
  }
  const pieEntries = Object.entries(pieBuckets).sort((a, b) => b[1] - a[1]);
  const barColors = ["#234f43", "#7cb39f", "#8f6111", "#a02d24", "#4f6d7a", "#6b705c", "#9c6644", "#5c6b73"];
  const colorForKey = (k, i) => k === "Unknown" ? "#94a3b8" : barColors[i % barColors.length];

  // Income Breakdown buckets (gross = amount + TDS; includes unsplit credits as "Unknown" when enabled)
  const incBuckets = {};
  pIncomeTxns.forEach((t) => {
    const tSplits = splitsByTxnDash.get(t.txn_id) || [];
    if (tSplits.length > 0) {
      tSplits.filter((s) => (s.owner || "self") === "self").forEach((s) => {
        const k = s.category || "Other Income";
        incBuckets[k] = (incBuckets[k] || 0) + Number(s.amount || 0) + Number(s.tds_amount || 0);
      });
    } else {
      incBuckets["Unknown"] = (incBuckets["Unknown"] || 0) + Number(t.amount || 0);
    }
  });
  if (state.dashShowUnknown && unkIncome > 0.01) {
    incBuckets["Unknown"] = (incBuckets["Unknown"] || 0) + unkIncome;
  }
  const incEntries = Object.entries(incBuckets).sort((a, b) => b[1] - a[1]);
  const incColors = ["#15803d", "#234f43", "#4d7c0f", "#0f766e", "#3f6212", "#65a30d", "#166534", "#5c6b73"];
  const incColorForKey = (k, i) => k === "Unknown" ? "#94a3b8" : incColors[i % incColors.length];

  // Reconciliation progress per bank/cash account (owner-aware + provenance + missing months)
  const reconAccs = state.accounts
    .filter((a) => (a.status || "active") !== "closed" && ["bank", "current", "credit_card"].includes(a.type) && accountIncluded(a, state.dashOwner))
    .map((a) => {
      const list = state.txns.filter((t) => t.account_id === a.account_id);
      const total = list.length;
      const unsplit = list.filter((t) => t.reconcile_status === "unsplit" || t.reconcile_status === "partial" || !t.reconcile_status).length;
      const done = total - unsplit;
      const pct = total ? Math.round((done / total) * 100) : 0;
      const gaps = computeMissingStatementMonths(list.filter((t) => t.source !== "split_xfer"));
      const wins = getAccountCheckpointWindows(a.account_id);
      const ver = wins.filter((w) => parseCheckpointProvenance(w.note).kind === "verified").length;
      return { id: a.account_id, name: formatAccountWithOwner(a, state.people), total, unsplit, pct, missingMo: gaps.missing.length, ver };
    })
    .filter((x) => x.total > 0)
    .sort((a, b) => b.unsplit - a.unsplit)
    .slice(0, 6);

  // Top open balances leaderboard (People & Companies)
  const topPartiesMap = new Map();
  openIOURows.forEach((s) => {
    const nm = (s.person || "Unspecified").trim();
    const cur = topPartiesMap.get(nm) || { name: nm, net: 0, count: 0 };
    cur.net = Math.round((cur.net + iouSignedAmount(s)) * 100) / 100;
    cur.count++;
    topPartiesMap.set(nm, cur);
  });
  const topParties = [...topPartiesMap.values()].filter((p) => Math.abs(p.net) >= 1).sort((a, b) => Math.abs(b.net) - Math.abs(a.net)).slice(0, 5);

  // Asset allocation segments
  const allocTotal = Math.max(1, bankCash + invTotal);
  const allocRows = [
    ["Liquid Cash & Bank", bankCash, "#234f43"],
    ["Equity, Demat & MF", invEquityMf, "#4f6d7a"],
    ["FDs & RDs", invFdRd, "#8f6111"],
    ["Tax Assets / TDS", invTax, "#6b705c"],
  ].filter((r) => r[1] > 0);

  const legacyUnmapped = findLegacyUnmappedAccounts(state.accounts);
  // P2-11 Scheduled cash-flow prediction markers (next 90 days)
  const preds = projectScheduledCashFlows({
    accounts: balances,
    people: state.people,
    txns: state.txns,
    today: todayISO(),
    horizonDays: 90,
  }).slice(0, 6);

  const fmtSigned = (v) => {
    const n = Number(v || 0);
    const absStr = "₹" + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < 0 ? `−${absStr}` : absStr;
  };
  const fmtCard = fmtSigned;
  return `
    <div class="stack" style="gap:12px;">
      <div class="toolbar" style="margin-bottom:0;justify-content:space-between;">
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          ${[["month", "This Month"], ["last_month", "Last Month"], ["fy", "This FY"], ["last_fy", "Last FY"], ["year", "This Year"], ["lifetime", "Lifetime"]].map(([v, l]) =>
            `<button class="chip ${state.dashPeriod === v ? "active" : ""}" data-dper="${v}">${l}</button>`
          ).join("")}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button class="chip ${state.dashShowUnknown ? "active" : ""}" data-dshowunk="1">${state.dashShowUnknown ? "Unknown: Shown" : "Unknown: Hidden"}</button>
          <button class="btn btn-outline btn-sm" data-fview="statements">Statements →</button>
          <button class="btn btn-outline btn-sm" id="ovJumpMatrix">Portfolio Matrix →</button>
        </div>
      </div>

      <div class="dash-kpi-hero">
        <div class="kpi-card hero">
          <span class="kpi-label">Net Worth (Live)</span>
          <strong class="kpi-val">${fmtCard(netWorth)}</strong>
          <span class="kpi-sub">Cash ${fmtINR(bankCash)} · Inv ${fmtINR(invTotal)}${debtTotal ? ` · Debt −${fmtINR(debtTotal)}` : ""}${holdMktInfo.hasNavDiff ? ` · P&amp;L ${holdMktInfo.pnl >= 0 ? "+" : "−"}${fmtINR(Math.abs(holdMktInfo.pnl))}` : ""}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Net Cash Flow${periodUnsplit.length ? " *" : ""}</span>
          <strong class="kpi-val">${netFlow >= 0 ? "+" : "−"}${fmtCard(Math.abs(netFlow))}</strong>
          <span class="kpi-sub">In ${fmtINR(pIncome)} · Out ${fmtINR(pSpend)} · ${savRate}% saved</span>
        </div>
        <div class="kpi-card clickable" data-ov-jump-people="1">
          <span class="kpi-label">Open Balances (Net)</span>
          <strong class="kpi-val">${netIou >= 0 ? "+" : "−"}${fmtCard(Math.abs(netIou))}</strong>
          <span class="kpi-sub">Owed to us ${fmtINR(openRec)} · Owe ${fmtINR(openPay)}</span>
        </div>
        <div class="kpi-card clickable" data-djump-accounts="1">
          <span class="kpi-label">Liquid Cash</span>
          <strong class="kpi-val">${fmtCard(bankCash)}</strong>
          <span class="kpi-sub">Bank, Cash &amp; Wallets</span>
        </div>
        <div class="kpi-card clickable" data-djump-ledger="">
          <span class="kpi-label">Needs Sorting</span>
          <strong class="kpi-val" style="color:${periodUnsplit.length ? "var(--soon)" : "var(--ink)"};">${periodUnsplit.length}</strong>
          <span class="kpi-sub">${periodUnsplit.length ? `${fmtINR(periodUnsplitAmt)} to sort` : "All caught up"}</span>
        </div>
      </div>

      <div class="dash-bento-main">
        <div class="card stack" style="gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <h3 style="font-size:14.5px;">Net Worth Trend</h3>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <div class="muted" style="display:flex;gap:8px;font-size:11px;margin:0;">
                <span><span style="color:var(--accent);font-weight:700;">━━</span> Checkpoint</span>
                <span><span style="color:var(--soon);font-weight:700;">┈</span> Ledger</span>
              </div>
              <button class="btn btn-outline btn-sm" data-nw-expand="1">Expand</button>
            </div>
          </div>
          ${renderNetWorthSvg(fromD, toD, state.dashOwner)}
        </div>

        <div class="card stack" style="gap:10px;padding:12px 14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h3 style="font-size:14.5px;">Needs Your Eye &amp; Open Balances</h3>
            <button class="btn btn-ghost btn-sm" data-ov-jump-people="1" style="padding:2px 6px;font-size:11.5px;">All →</button>
          </div>
          <div class="stack" style="gap:5px;">
            ${periodUnsplit.length ? `<div class="ov-eye-row warn clickable" data-djump-ledger=""><span>${periodUnsplit.length} transaction${periodUnsplit.length === 1 ? "" : "s"} need sorting</span><strong class="mono-num">${fmtINR(periodUnsplitAmt)}</strong></div>` : `<div class="ov-eye-row"><span>Review queue</span><span class="prov-badge verified">All sorted</span></div>`}
            ${legacyUnmapped.length ? `<div class="ov-eye-row warn clickable" data-djump-accounts="1"><span>${legacyUnmapped.length} legacy account${legacyUnmapped.length === 1 ? "" : "s"} unmapped</span><span>Review →</span></div>` : ""}
            ${preds.filter((m) => !m.reconciled).slice(0, 1).map((m) => `<div class="ov-eye-row"><span>Next: ${esc(m.title)} (${esc(m.date)})</span><strong class="mono-num">${fmtINR(m.amount)}</strong></div>`).join("")}
          </div>
          <div style="border-top:1px solid var(--rule);padding-top:8px;" class="stack">
            <div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.04em;margin:0;">Top Open Balances</div>
            ${topParties.length === 0
              ? `<p class="muted" style="margin:0;font-size:12px;">All settled — no open person or company balances.</p>`
              : topParties.map((p) => `
                  <div class="ov-party-row clickable" data-ov-stmt="${esc(p.name)}">
                    <span><strong>${esc(p.name)}</strong> <span class="muted" style="font-size:11px;">(${p.count})</span></span>
                    <strong class="mono-num" style="font-size:12.5px;">${p.net >= 0 ? `Owes ${fmtINR(p.net)}` : `Owe ${fmtINR(-p.net)}`}</strong>
                  </div>`).join("")}
          </div>
        </div>
      </div>

      <div class="dash-bento-bottom">
        <div class="card stack" style="gap:8px;padding:12px 14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h3 style="font-size:14.5px;">Balance Sheet</h3>
            <button class="btn btn-ghost btn-sm" id="ovJumpMatrix2" style="padding:2px 6px;font-size:11.5px;">Matrix →</button>
          </div>
          <table class="bs-table">
            <tbody>
              <tr class="bs-sec"><td colspan="2">Assets</td></tr>
              <tr><td>Liquid Cash &amp; Bank</td><td class="num">${fmtINR(bankCash)}</td></tr>
              ${invEquityMf ? `<tr><td>Equity, Demat &amp; MF</td><td class="num">${fmtINR(invEquityMf)}</td></tr>` : ""}
              ${invFdRd ? `<tr><td>FDs &amp; RDs</td><td class="num">${fmtINR(invFdRd)}</td></tr>` : ""}
              ${invTax ? `<tr><td>Tax Assets / TDS</td><td class="num">${fmtINR(invTax)}</td></tr>` : ""}
              <tr class="bs-sub"><td>Total Assets</td><td class="num">${fmtINR(bsTotalAssets)}</td></tr>
              <tr class="bs-sec"><td colspan="2">Liabilities &amp; Tracked Balances</td></tr>
              ${bsTotalLiab ? `<tr><td>Cards &amp; Loans</td><td class="num">−${fmtINR(bsTotalLiab)}</td></tr>` : `<tr><td class="muted">Cards &amp; Loans</td><td class="num muted">₹0</td></tr>`}
              <tr class="bs-net"><td><strong>Net Worth (Accounts)</strong></td><td class="num"><strong>${fmtCard(netWorth)}</strong></td></tr>
              ${(openRec || openPay) ? `
                <tr><td class="muted">Owed to us (IOUs)</td><td class="num muted">+${fmtINR(openRec)}</td></tr>
                <tr><td class="muted">We owe (Payables)</td><td class="num muted">−${fmtINR(openPay)}</td></tr>
                <tr class="bs-net"><td><strong>Net Worth (incl. IOUs)</strong></td><td class="num"><strong>${fmtCard(netWorth + netIou)}</strong></td></tr>` : ""}
            </tbody>
          </table>
        </div>

        <div class="card stack" style="gap:8px;padding:12px 14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <h3 style="font-size:14.5px;">Monthly Cash Flow</h3>
              ${periodUnsplit.length ? `<span class="partial-pill">* Partial</span>` : ""}
            </div>
            <div style="display:flex;gap:4px;">
              ${[["12", "12M"], ["24", "24M"], ["all", "All"]].map(([v, l]) =>
                `<button class="chip ${state.dashCfWindow === v ? "active" : ""}" data-dcfwin="${v}">${l}</button>`
              ).join("")}
            </div>
          </div>
          ${renderCashFlowSvg(fromD, toD, state.dashOwner)}
        </div>
      </div>

      <div style="display:flex;justify-content:center;">
        <button type="button" class="btn btn-outline btn-sm" id="ovToggleBreakdown">
          ${state.overviewShowFullBreakdown ? "Hide Full Breakdown ↑" : "Show Full Breakdown (Spending, Income, Allocation, Progress &amp; Predictions) ↓"}
        </button>
      </div>

      ${state.overviewShowFullBreakdown ? `
      <div class="stack" style="gap:12px;">
      ${reconAccs.length ? `
        <div class="card stack" style="gap:8px;padding:12px 14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <h3 style="font-size:14px;">Account Progress &amp; Gaps</h3>
            <span class="muted" style="font-size:11.5px;margin:0;">Click to sort</span>
          </div>
          <div class="recon-strip-compact">
            ${reconAccs.map((a) => `
              <div class="recon-item" data-djump-ledger="${esc(a.id)}">
                <div class="recon-head"><strong>${esc(a.name)}</strong><span class="mono-num muted">${a.pct}%</span></div>
                <div class="bar-track"><div class="bar-fill" style="width:${a.pct}%;background:${a.unsplit === 0 ? "var(--ok)" : "var(--accent)"};"></div></div>
                <div style="display:flex;justify-content:space-between;gap:4px;align-items:center;font-size:11px;">
                  <span class="muted" style="margin:0;">${a.unsplit} to sort / ${a.total}</span>
                  <span style="display:flex;gap:3px;">
                    ${a.ver ? `<span class="prov-badge verified">PDF ${a.ver}</span>` : ""}
                    ${a.missingMo ? `<span class="prov-badge gap">${a.missingMo}m gap</span>` : ""}
                  </span>
                </div>
              </div>`).join("")}
          </div>
        </div>` : ""}

      <div class="card stack" style="gap:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <h3>Spending Breakdown</h3>
            ${periodUnsplit.length ? `<span class="partial-pill">${state.dashShowUnknown ? `Incl. Unknown (${periodUnsplit.length} unsplit)` : `Partial · ${periodUnsplit.length} unsplit excluded`}</span>` : ""}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <div style="display:flex;gap:4px;">
              <button class="chip ${state.dashPieMode === "category" ? "active" : ""}" data-dpiemode="category">Category</button>
              <button class="chip ${state.dashPieMode === "need_tier" ? "active" : ""}" data-dpiemode="need_tier">Need Tier</button>
            </div>
            <div style="display:flex;gap:4px;">
              <button class="chip ${state.dashSpendView === "bars" ? "active" : ""}" data-dspendview="bars">Bars</button>
              <button class="chip ${state.dashSpendView === "donut" ? "active" : ""}" data-dspendview="donut">Donut</button>
            </div>
          </div>
        </div>
        ${pieEntries.length ? (() => {
          const topEntries = pieEntries.slice(0, 8);
          const maxVal = Math.max(1, ...topEntries.map(([, v]) => v));
          if (state.dashSpendView === "donut") {
            const SIZE = 280, CX = SIZE / 2, CY = SIZE / 2, R = 92, SW = 48, C = 2 * Math.PI * R;
            let offset = 0;
            const slices = pieEntries.slice(0, 7);
            const rest = pieEntries.slice(7).reduce((s, [, v]) => s + v, 0);
            if (rest > 0) slices.push(["Other", rest]);
            const segs = [];
            const labels = [];
            slices.forEach(([k, val], i) => {
              const frac = pSpend > 0 ? val / pSpend : 0;
              const len = frac * C;
              const pct = Math.round(frac * 100);
              const color = colorForKey(k, i);
              segs.push(`<circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="${color}" stroke-width="${SW}" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" />`);
              if (pct >= 6) {
                const midFrac = (offset + len / 2) / C;
                const ang = midFrac * 2 * Math.PI - Math.PI / 2;
                const lx = CX + Math.cos(ang) * R;
                const ly = CY + Math.sin(ang) * R;
                labels.push(`<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="IBM Plex Mono, monospace">${pct}%</text>`);
              }
              offset += len;
            });
            return `<div class="spend-donut-wrap">
              <svg width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" class="spend-donut-svg">
                <g transform="rotate(-90 ${CX} ${CY})">${segs.join("")}</g>
                ${labels.join("")}
                <text x="${CX}" y="${CY - 8}" text-anchor="middle" font-size="12.5" fill="var(--ink-3)">Self Spend</text>
                <text x="${CX}" y="${CY + 14}" text-anchor="middle" font-size="17" font-weight="700" fill="var(--ink)" font-family="IBM Plex Mono, monospace">${fmtINR(Math.round(pSpend))}</text>
              </svg>
              <div class="stack" style="gap:6px;flex:1;min-width:260px;">
                <div class="muted" style="font-size:11.5px;text-align:right;">Click any row to drill into Reports (or Ledger for Unknown)</div>
                ${slices.map(([k, v], i) => {
                  const pct = pSpend > 0 ? Math.round((v / pSpend) * 100) : 0;
                  return `<div class="dash-share-row clickable" data-djump-rep="${esc(k)}">
                    <span style="display:flex;align-items:center;gap:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><span style="width:11px;height:11px;border-radius:3px;background:${colorForKey(k, i)};display:inline-block;flex-shrink:0;"></span>${esc(k)}</span>
                    <span class="num">${fmtINR(v)}</span>
                    <span class="muted" style="text-align:right;font-size:12px;">${pct}%</span>
                  </div>`;
                }).join("")}
              </div>
            </div>`;
          }
          return `<div class="stack" style="gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:12px;" class="muted">
              <span>${state.dashShowUnknown ? "Total Spend (incl. Unknown)" : "Categorized Spend"}: <strong style="color:var(--ink);">${fmtCard(pSpend)}</strong> · bars scaled to largest</span>
              <span>Click any row to drill in</span>
            </div>
            ${topEntries.map(([k, v], i) => {
              const pct = pSpend > 0 ? Math.round((v / pSpend) * 100) : 0;
              const relW = Math.max(v > 0 ? 2 : 0, Math.round((v / maxVal) * 100));
              return `<div class="dash-bar-row dash-bar-row-wide clickable" data-djump-rep="${esc(k)}">
                <span style="display:flex;align-items:center;gap:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><span style="width:10px;height:10px;border-radius:3px;background:${colorForKey(k, i)};display:inline-block;flex-shrink:0;"></span>${esc(k)}</span>
                <div class="bar-track-none"><div class="bar-fill-rel" style="width:${relW}%;background:${colorForKey(k, i)};"></div></div>
                <span class="num">${fmtINR(v)}</span>
                <span class="muted" style="text-align:right;font-size:12px;">${pct}%</span>
              </div>`;
            }).join("")}
          </div>`;
        })() : `<p class="muted">No categorized spend in this period yet.</p>`}
      </div>

      <div class="card stack" style="gap:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <h3>Income Breakdown</h3>
            ${unkIncome > 0.01 ? `<span class="partial-pill">${state.dashShowUnknown ? "Incl. Unknown credits" : "Unknown credits excluded"}</span>` : ""}
          </div>
          <div style="display:flex;gap:4px;">
            <button class="chip ${state.dashSpendView === "bars" ? "active" : ""}" data-dspendview="bars">Bars</button>
            <button class="chip ${state.dashSpendView === "donut" ? "active" : ""}" data-dspendview="donut">Donut</button>
          </div>
        </div>
        ${incEntries.length ? (() => {
          const topInc = incEntries.slice(0, 8);
          const maxInc = Math.max(1, ...topInc.map(([, v]) => v));
          const totInc = incEntries.reduce((s, [, v]) => s + v, 0);
          if (state.dashSpendView === "donut") {
            const SIZE = 280, CX = SIZE / 2, CY = SIZE / 2, R = 92, SW = 48, C = 2 * Math.PI * R;
            let offset = 0;
            const slices = incEntries.slice(0, 7);
            const rest = incEntries.slice(7).reduce((s, [, v]) => s + v, 0);
            if (rest > 0) slices.push(["Other Income", rest]);
            const segs = [];
            const labels = [];
            slices.forEach(([k, val], i) => {
              const frac = totInc > 0 ? val / totInc : 0;
              const len = frac * C;
              const pct = Math.round(frac * 100);
              const color = incColorForKey(k, i);
              segs.push(`<circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="${color}" stroke-width="${SW}" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" />`);
              if (pct >= 6) {
                const midFrac = (offset + len / 2) / C;
                const ang = midFrac * 2 * Math.PI - Math.PI / 2;
                const lx = CX + Math.cos(ang) * R;
                const ly = CY + Math.sin(ang) * R;
                labels.push(`<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff" font-family="IBM Plex Mono, monospace">${pct}%</text>`);
              }
              offset += len;
            });
            return `<div class="spend-donut-wrap">
              <svg width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" class="spend-donut-svg">
                <g transform="rotate(-90 ${CX} ${CY})">${segs.join("")}</g>
                ${labels.join("")}
                <text x="${CX}" y="${CY - 8}" text-anchor="middle" font-size="12.5" fill="var(--ink-3)">Total Income</text>
                <text x="${CX}" y="${CY + 14}" text-anchor="middle" font-size="17" font-weight="700" fill="var(--ok)" font-family="IBM Plex Mono, monospace">${fmtINR(Math.round(totInc))}</text>
              </svg>
              <div class="stack" style="gap:6px;flex:1;min-width:260px;">
                <div class="muted" style="font-size:11.5px;text-align:right;">Gross income (incl. TDS) · Click Unknown to jump to Ledger</div>
                ${slices.map(([k, v], i) => {
                  const pct = totInc > 0 ? Math.round((v / totInc) * 100) : 0;
                  return `<div class="dash-share-row ${k === "Unknown" ? "clickable" : ""}" ${k === "Unknown" ? 'data-djump-ledger=""' : ""}>
                    <span style="display:flex;align-items:center;gap:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><span style="width:11px;height:11px;border-radius:3px;background:${incColorForKey(k, i)};display:inline-block;flex-shrink:0;"></span>${esc(k)}</span>
                    <span class="num">${fmtINR(v)}</span>
                    <span class="muted" style="text-align:right;font-size:12px;">${pct}%</span>
                  </div>`;
                }).join("")}
              </div>
            </div>`;
          }
          return `<div class="stack" style="gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:12px;" class="muted">
              <span>${state.dashShowUnknown ? "Total Income (incl. Unknown)" : "Categorized Income"}: <strong style="color:var(--ok);">${fmtCard(totInc)}</strong> · bars scaled to largest</span>
              <span>Gross (incl. TDS)</span>
            </div>
            ${topInc.map(([k, v], i) => {
              const pct = totInc > 0 ? Math.round((v / totInc) * 100) : 0;
              const relW = Math.max(v > 0 ? 2 : 0, Math.round((v / maxInc) * 100));
              return `<div class="dash-bar-row dash-bar-row-wide ${k === "Unknown" ? "clickable" : ""}" ${k === "Unknown" ? 'data-djump-ledger=""' : ""}>
                <span style="display:flex;align-items:center;gap:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><span style="width:10px;height:10px;border-radius:3px;background:${incColorForKey(k, i)};display:inline-block;flex-shrink:0;"></span>${esc(k)}</span>
                <div class="bar-track-none"><div class="bar-fill-rel" style="width:${relW}%;background:${incColorForKey(k, i)};"></div></div>
                <span class="num">${fmtINR(v)}</span>
                <span class="muted" style="text-align:right;font-size:12px;">${pct}%</span>
              </div>`;
            }).join("")}
          </div>`;
        })() : `<p class="muted">No income recorded in this period yet.</p>`}
      </div>

      <div class="card stack" style="gap:12px;">
        <h3>Asset Allocation</h3>
        <div class="alloc-bar">
          ${allocRows.map(([, v, c]) => `<div style="width:${(v / allocTotal) * 100}%;background:${c};height:100%;"></div>`).join("")}
        </div>
        <div class="stack" style="gap:6px;">
          ${allocRows.length ? allocRows.map(([lbl, v, c]) => `
            <div class="dash-share-row">
              <span style="display:flex;align-items:center;gap:8px;"><span style="width:10px;height:10px;border-radius:3px;background:${c};display:inline-block;"></span>${esc(lbl)}</span>
              <span class="num">${fmtINR(v)}</span>
              <span class="muted" style="text-align:right;font-size:12px;">${Math.round((v / allocTotal) * 100)}%</span>
            </div>`).join("") : `<p class="muted">No positive asset balances yet.</p>`}
        </div>
        ${holdMktInfo.hasNavDiff ? `<div class="muted" style="font-size:12px;border-top:1px solid var(--rule);padding-top:8px;">Holdings cost ${fmtINR(holdMktInfo.cost)} · Market ${fmtINR(holdMktInfo.mkt)} · <strong style="color:${holdMktInfo.pnl >= 0 ? "var(--ok)" : "var(--over)"};">P&amp;L ${holdMktInfo.pnl >= 0 ? "+" : "-"}${fmtINR(Math.abs(holdMktInfo.pnl))}</strong></div>` : ""}
      </div>

      ${legacyUnmapped.length ? `
        <div class="card" style="padding:12px 16px;border-color:var(--soon);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:12.5px;">
          <span><strong>${legacyUnmapped.length} legacy account${legacyUnmapped.length === 1 ? "" : "s"} unmapped</strong> — missing Blueprint or Relationship link (${esc(legacyUnmapped.slice(0, 3).map((a) => a.name).join(", "))}${legacyUnmapped.length > 3 ? ` +${legacyUnmapped.length - 3}` : ""}).</span>
          <button class="btn btn-outline btn-sm" data-djump-accounts="1">Review Accounts</button>
        </div>` : ""}

      ${preds.length ? `
        <div class="card stack" style="gap:10px;padding:14px 18px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h3>Upcoming 90d Predicted Cash Flow</h3>
            <span class="muted">Overlay only — does not affect balances</span>
          </div>
          <div class="pred-list">
            ${preds.map((m) => `
              <div class="pred-card ${m.reconciled ? "done" : ""}">
                <div><strong>${esc(m.title)}</strong><div class="muted" style="font-size:11.5px;">${esc(m.date)} · ${esc(m.kind)}${m.reconciled ? " · Matched" : ""}</div></div>
                <strong class="num">${m.direction === "credit" ? "+" : "−"}${fmtINR(m.amount)}</strong>
              </div>`).join("")}
          </div>
        </div>` : ""}
      </div>` : ""}
    </div>`;
}

function getReportDateBounds() {
  return getPeriodBounds(state.repPeriod, state.repFrom, state.repTo);
}

function getFilteredReportSplits() {
  const [fromD, toD] = getReportDateBounds();
  const txnMap = Object.fromEntries(state.txns.map((t) => [t.txn_id, t]));
  const accObjMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a]));
  return state.splits.filter((s) => {
    if (s.owner !== "self") return false;
    if (txnMap[s.txn_id]?.type === "income" || txnMap[s.txn_id]?.direction === "credit") return false;
    if ((s.category || "").toLowerCase() === "transfer") return false;
    if (s.date < fromD || s.date > toD) return false;
    if (state.repGroup && s.group_id !== state.repGroup) return false;
    if (state.repNeed && (s.need_tier || "Untiered") !== state.repNeed) return false;
    if (state.repCategory && (s.category || "Other") !== state.repCategory) return false;
    if (state.repSubcategory && (s.subcategory || "") !== state.repSubcategory) return false;
    if (state.repTag) {
      const tags = (s.tags || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!tags.includes(state.repTag)) return false;
    }
    const t = txnMap[s.txn_id] || {};
    if (state.repAccount && t.account_id !== state.repAccount) return false;
    if (state.repOwner) {
      const owner = (t.account_id ? accObjMap[t.account_id]?.owner_person : "") || "Self";
      if (owner !== state.repOwner) return false;
    }
    return true;
  });
}

function renderFinanceReports() {
  const txnMap = Object.fromEntries(state.txns.map((t) => [t.txn_id, t]));
  const accMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a.name]));
  const accObjMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a]));
  const grpMap = Object.fromEntries(state.groups.map((g) => [g.group_id, g.name]));

  const rows = getFilteredReportSplits();

  const repCats = [...new Set(state.splits.filter((s) => s.owner === "self").map((s) => s.category || "Other"))].sort();
  const repSubcats = [...new Set(state.splits.filter((s) => s.owner === "self" && (!state.repCategory || (s.category || "Other") === state.repCategory)).map((s) => s.subcategory).filter(Boolean))].sort();
  const repTagOpts = [...new Set(state.splits.flatMap((s) => (s.tags || "").split(",").map((x) => x.trim()).filter(Boolean)))].sort();

  const total = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const buckets = {};
  const addBucket = (k, r) => {
    (buckets[k] ||= { key: k, total: 0, items: [] });
    buckets[k].total += Number(r.amount || 0);
    buckets[k].items.push(r);
  };

  rows.forEach((r) => {
    const t = txnMap[r.txn_id] || {};
    if (state.repBy === "category") addBucket(r.category || "Other", r);
    else if (state.repBy === "subcategory") addBucket(`${r.category || "Other"} → ${r.subcategory || "—"}`, r);
    else if (state.repBy === "need_tier") addBucket(r.need_tier || "Untiered", r);
    else if (state.repBy === "merchant") addBucket(t.merchant || "No Merchant", r);
    else if (state.repBy === "person") addBucket(r.person || "Unspecified", r);
    else if (state.repBy === "account") addBucket(accMap[t.account_id] || "Paid by Other / Unknown", r);
    else if (state.repBy === "owner") addBucket((t.account_id ? accObjMap[t.account_id]?.owner_person : "") || "Self", r);
    else if (state.repBy === "group") addBucket(grpMap[r.group_id] || "No Group", r);
    else if (state.repBy.startsWith("tag:")) {
      const tgName = state.repBy.slice(4);
      const found = (r.tags || "").split(",").map((x) => x.trim()).filter((x) => x.startsWith(tgName + ":"));
      if (found.length === 0) addBucket(`No ${tgName} tag`, r);
      else found.forEach((f) => addBucket(f.split(":")[1] || f, r));
    }
  });

  const sorted = Object.values(buckets).sort((a, b) =>
    state.repSortBy === "count"
      ? (b.items.length - a.items.length || b.total - a.total)
      : b.total - a.total
  );
  const maxVal = Math.max(1, ...sorted.map((b) => (state.repSortBy === "count" ? b.items.length : b.total)));
  const drillItems = state.repDrillKey && buckets[state.repDrillKey] ? buckets[state.repDrillKey].items : [];

  return `
    <div class="stack">
      <div class="card stack" style="gap:10px;">
        <div class="toolbar" style="margin-bottom:0;">
          ${[["month", "This Month"], ["last_month", "Last Month"], ["3m", "3 Months"], ["year", "This Year"], ["all", "All Time"], ["custom", "Custom"]].map(([v, l]) =>
            `<button class="chip ${state.repPeriod === v ? "active" : ""}" data-rper="${v}">${l}</button>`
          ).join("")}
        </div>
        ${state.repPeriod === "custom" ? `
          <div class="grid-2">
            <div class="form-row"><label>From</label><input type="date" id="repFrom" value="${esc(state.repFrom)}" /></div>
            <div class="form-row"><label>To</label><input type="date" id="repTo" value="${esc(state.repTo)}" /></div>
          </div>` : ""}
        <div class="grid-3">
          <div class="form-row"><label>Group By (Slice Axis)</label>
            <select id="repBy">
              <option value="category" ${state.repBy === "category" ? "selected" : ""}>Category</option>
              <option value="subcategory" ${state.repBy === "subcategory" ? "selected" : ""}>Category → Subcategory</option>
              <option value="need_tier" ${state.repBy === "need_tier" ? "selected" : ""}>Need Tier (Essential/Lifestyle)</option>
              <option value="merchant" ${state.repBy === "merchant" ? "selected" : ""}>Merchant</option>
              <option value="person" ${state.repBy === "person" ? "selected" : ""}>Person / Entity</option>
              <option value="account" ${state.repBy === "account" ? "selected" : ""}>Account</option>
              <option value="owner" ${state.repBy === "owner" ? "selected" : ""}>Account Owner</option>
              <option value="group" ${state.repBy === "group" ? "selected" : ""}>Event / Group</option>
              ${state.tagGroups.map((g) => `<option value="tag:${esc(g.name)}" ${state.repBy === "tag:" + g.name ? "selected" : ""}>Tag: ${esc(g.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-row"><label>Filter by Group / Event</label>
            <select id="repGroup">
              <option value="">All Groups</option>
              ${state.groups.map((g) => `<option value="${esc(g.group_id)}" ${state.repGroup === g.group_id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-row"><label>Account</label>
            <select id="repAccount">
              <option value="">All Accounts</option>
              ${state.accounts.map((a) => `<option value="${esc(a.account_id)}" ${state.repAccount === a.account_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="grid-3">
          <div class="form-row"><label>Category</label>
            <select id="repCategory">
              <option value="">All Categories</option>
              ${repCats.map((c) => `<option value="${esc(c)}" ${state.repCategory === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
          </div>
          <div class="form-row"><label>Subcategory</label>
            <select id="repSubcategory">
              <option value="">All Subcategories</option>
              ${repSubcats.map((sc) => `<option value="${esc(sc)}" ${state.repSubcategory === sc ? "selected" : ""}>${esc(sc)}</option>`).join("")}
            </select>
          </div>
          <div class="form-row"><label>Tag (Channel / Platform / Meal)</label>
            <select id="repTag">
              <option value="">All Tags</option>
              ${repTagOpts.map((tg) => `<option value="${esc(tg)}" ${state.repTag === tg ? "selected" : ""}>${esc(tg)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="grid-3">
          <div class="form-row"><label>Need Tier</label>
            <select id="repNeed">
              <option value="">All Tiers</option>
              ${NEED_TIERS.map((n) => `<option value="${n}" ${state.repNeed === n ? "selected" : ""}>${n}</option>`).join("")}
            </select>
          </div>
          <div class="form-row"><label>Account Owner</label>
            <select id="repOwner">
              <option value="">All Owners</option>
              ${getAccountOwners().map((o) => `<option value="${esc(o)}" ${state.repOwner === o ? "selected" : ""}>${esc(o)}</option>`).join("")}
            </select>
          </div>
          <div class="form-row"><label>Sort Bars By</label>
            <div style="display:flex;gap:6px;align-items:center;">
              <select id="repSortBy" style="flex:1;">
                <option value="amount" ${state.repSortBy === "amount" ? "selected" : ""}>Total ₹</option>
                <option value="count" ${state.repSortBy === "count" ? "selected" : ""}>Count (Orders / Visits)</option>
              </select>
              <button class="btn btn-outline btn-sm" id="repExportCsv">CSV</button>
            </div>
          </div>
        </div>
      </div>

      <div class="card stack" style="gap:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h3>Breakdown (${rows.length} entries · Total ${fmtINR(total)})</h3>
          <span class="muted">Click any bar to inspect rows</span>
        </div>
        ${sorted.length === 0 ? `<p class="muted">No matching self-spend entries in this period.</p>` : `
          <div class="stack" style="gap:8px;">
            ${sorted.map((b) => {
              const barVal = state.repSortBy === "count" ? b.items.length : b.total;
              const avg = b.items.length ? b.total / b.items.length : 0;
              return `
              <div class="bar-row clickable" data-rdrill="${esc(b.key)}" style="padding:4px 0;">
                <strong>${esc(b.key)}</strong>
                <div class="bar-track"><div class="bar-fill" style="width:${Math.round((barVal / maxVal) * 100)}%;"></div></div>
                <span class="num">${b.items.length}x · ${fmtINR(b.total)} (${total > 0 ? Math.round((b.total / total) * 100) : 0}%) <span class="muted" style="font-size:11px;">avg ${fmtINR(avg)}</span></span>
              </div>`;
            }).join("")}
          </div>`}
      </div>

      ${drillItems.length ? (() => {
        const drillPage = paginateRows("repDrill", drillItems);
        return `
        <div class="card" style="padding:0;overflow-x:auto;">
          <div style="padding:12px 16px;border-bottom:1px solid var(--rule);display:flex;justify-content:space-between;">
            <strong>Drill-down: ${esc(state.repDrillKey)} (${drillItems.length})</strong>
            <button class="btn btn-ghost btn-sm" id="repClearDrill">Close</button>
          </div>
          <table>
            <thead><tr><th>Date</th><th>Title</th><th>Category</th><th>Need</th><th>Tags</th><th class="num">Amount</th></tr></thead>
            <tbody>
              ${drillPage.pageItems.map((it) => `
                <tr class="clickable" data-split-txn="${esc(it.txn_id)}">
                  <td>${esc(it.date)}</td>
                  <td>${esc(it.title)}</td>
                  <td>${esc(it.category)}${it.subcategory ? ` → ${esc(it.subcategory)}` : ""}</td>
                  <td>${esc(it.need_tier || "Essential")}</td>
                  <td class="muted">${esc(it.tags || "—")}</td>
                  <td class="num">${fmtINR(it.amount)}</td>
                </tr>`).join("")}
            </tbody>
          </table>
          ${renderPager("repDrill", drillPage)}
        </div>`;
      })() : ""}
    </div>`;
}

function fmtStatusLabel(s, type = "") {
  if (s === "ignored") {
    if (type === "investment_purchase") return "Investment";
    if (type === "cc_payment") return "Card payment";
    if (type === "transfer") return "Moved";
    if (type === "settlement") return "Settled";
    return "Moved / Ignored";
  }
  return uiStatusLabel(s || "unsplit");
}

function normalizeFinanceView(v) {
  const m = {
    dashboard: "overview",
    goals: "overview",
    ledger: "review",
    entries: "statements",
    receivables: "statements",
    reports: "insights",
    cashflow: "insights",
    accounts: "accounts",
    setup: "setup",
    overview: "overview",
    review: "review",
    statements: "statements",
    insights: "insights",
  };
  return m[v] || "overview";
}

function getOwnerDisplayLabel(ownerPerson) {
  if (!ownerPerson || ownerPerson === "all") return "All";
  return shortOwnerName(ownerPerson, resolveSelfFirstName(state.people));
}

function accLabel(accOrId) {
  const a = typeof accOrId === "string" ? state.accounts.find((x) => x.account_id === accOrId) : accOrId;
  return a ? formatAccountWithOwner(a, state.people) : (accOrId || "—");
}

function normTxnDesc(t) {
  const raw = (t?.merchant || t?.raw_description || "").trim();
  const cleaned = raw
    .replace(/\b[A-Z]{2,6}\d{6,}[A-Z0-9]*\b/gi, "")
    .replace(/\b\d{2}[-/]\d{2}[-/]\d{2,4}\b/g, "")
    .replace(/\b\d{6,}\b/g, "")
    .replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10,}\b/gi, "")
    .replace(/\/{2,}/g, "/")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\/\-\s]+|[\/\-\s]+$/g, "");
  return cleaned || raw || "Unknown";
}

function getFilteredLedgerTxns() {
  const lq = state.ledgerSearch.trim().toLowerCase();
  const lqNum = lq.replace(/[₹,\s]/g, "");
  const accObjMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a]));
  const signedAmt = (t) => (t.direction === "credit" ? 1 : -1) * Number(t.amount || 0);
  return state.txns
    .filter((t) => {
      if (state.financeFilter !== "all" && t.reconcile_status !== state.financeFilter) return false;
      if (state.ledgerAccount && t.account_id !== state.ledgerAccount) return false;
      if (state.dashOwner && state.dashOwner !== "all") {
        const acc = t.account_id ? accObjMap[t.account_id] : null;
        if ((acc?.owner_person || "Self") !== state.dashOwner) return false;
      }
      if (state.ledgerDir && t.direction !== state.ledgerDir) return false;
      if (state.ledgerFrom && (t.date || "") < state.ledgerFrom) return false;
      if (state.ledgerTo && (t.date || "") > state.ledgerTo) return false;
      if (lq) {
        const textMatch = `${t.raw_description || ""} ${t.merchant || ""} ${t.date || ""}`.toLowerCase().includes(lq);
        const amtMatch = lqNum && String(t.amount ?? "").includes(lqNum);
        if (!textMatch && !amtMatch) return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (state.ledgerSort === "oldest") return (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || "");
      if (state.ledgerSort === "amount_desc") return signedAmt(b) - signedAmt(a);
      if (state.ledgerSort === "amount_asc") return signedAmt(a) - signedAmt(b);
      return (b.date || "").localeCompare(a.date || "") || (b.time || "").localeCompare(a.time || "");
    });
}

function parseEntityProps(p) {
  if (!p?.properties) return {};
  if (typeof p.properties === "object") return p.properties;
  try {
    const parsed = JSON.parse(p.properties);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function parseBpList(raw, fallback = []) {
  if (Array.isArray(raw)) return raw;
  const s = String(raw || "").trim();
  if (!s) return fallback;
  if (s.startsWith("[")) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return s.split(",").map((x) => x.trim()).filter(Boolean);
}

function parseBpCaps(bp) {
  return new Set(String(bp?.capabilities || "").split(",").map((x) => x.trim()).filter(Boolean));
}

function getActiveBlueprints() {
  const src = (state.blueprints && state.blueprints.length) ? state.blueprints : DEFAULT_BLUEPRINTS;
  return src.filter((b) => (b.status || "active") !== "archived");
}

function getBlueprintObj(bpId) {
  const src = getActiveBlueprints().find((b) => b.blueprint_id === bpId)
    || DEFAULT_BLUEPRINTS.find((b) => b.blueprint_id === bpId);
  if (!src) return null;
  return {
    ...src,
    servicesArr: parseBpList(src.services, []),
    fieldsArr: parseBpList(src.fields, []),
    caps: parseBpCaps(src),
  };
}

function inferEntityBlueprintId(p) {
  if (!p) return "bp_person";
  if (p.blueprint_id) return p.blueprint_id;
  if (isHoldingEntity(p)) return "bp_holding";
  if (p.kind === "entity") return "bp_holding";
  if (p.kind === "company") {
    if ((p.relationship || "").toLowerCase().includes("bank relationship")) return "bp_bank_rel";
    if ((p.name || "").toLowerCase().includes("bank")) return "bp_bank";
    return "bp_company";
  }
  return "bp_person";
}

function inferAccountBlueprintId(a) {
  if (!a) return "bp_savings";
  return a.blueprint_id || accountBlueprintFromType(a.type || "bank");
}

function isPersonEntity(p) {
  const bpId = inferEntityBlueprintId(p);
  return bpId === "bp_person" || (!p.blueprint_id && (p.kind || "person") === "person");
}

function isFinanceCounterpartyEntity(p) {
  const bpId = inferEntityBlueprintId(p);
  return !["bp_bank_rel", "bp_broker_rel", "bp_inventory", "bp_place", "bp_depository"].includes(bpId);
}

function computeUpcomingNotices(windowDays = 45) {
  return computeUpcomingNoticesFromData({
    people: state.people,
    accounts: state.accounts,
    today: todayISO(),
    windowDays,
    parseEntityProps,
    inferEntityBlueprintId,
    getBlueprintObj,
    isPersonEntity,
    inferAccountBlueprintId,
    fmtINR,
  });
}

function buildGoogleCalendarUrl(notice) {
  return buildGoogleCalendarUrlPure(notice, todayISO());
}

function downloadIcsEvent(notice) {
  return downloadIcsEventPure(notice, todayISO());
}

function isHoldingEntity(p) {
  return isHoldingEntityPure(p, parseEntityProps);
}

function computeHoldingStats(entityId) {
  return computeHoldingStatsFromData(entityId, {
    people: state.people,
    accounts: state.accounts,
    txns: state.txns,
    splits: state.splits,
    parseEntityProps,
  });
}

function entityToDimItem(p) {
  const pr = parseEntityProps(p);
  const stats = computeHoldingStats(p.person_id);
  return {
    _isEntity: true,
    person_id: p.person_id,
    account_id: p.person_id,
    name: p.name,
    type: "investment",
    status: p.status || "active",
    balance: stats.currentVal,
    purchase_value: stats.totalInvested || Number(pr.purchase_value || 0),
    purchase_date: pr.purchase_date || "",
    platform: pr.platform || "",
    provider: pr.provider || "",
    asset_class: pr.asset_class || "Other",
    purpose: pr.purpose || "investment",
    liquidity: pr.liquidity || "locked",
    maturity_date: pr.maturity_date || "",
    interest_rate: pr.interest_rate || "",
    interest_type: pr.interest_type || "compound",
    duration_months: pr.duration_months || "",
    payout_freq: pr.payout_freq || "",
    payout_account_id: pr.payout_account_id || "",
    linked_account_id: pr.linked_account_id || "",
    owner_person: pr.owner_person || "Self",
  };
}

function addMonthsISO(isoDate, months) {
  const d = new Date(isoDate + "T00:00:00");
  if (Number.isNaN(d.getTime())) return "";
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() < day) d.setDate(0);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

function renderCashFlowForecast(balances) {
  const accMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a.name]));
  const today = todayISO();
  const monthsAhead = Number(state.cashflowMonths || 12);
  const horizonEnd = monthsAhead > 0 ? addMonthsISO(today, monthsAhead) : "9999-12-31";
  const stepMap = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 };

  const instruments = [
    ...balances.filter((a) => a.status !== "closed" && (a.maturity_date || (a.interest_rate && a.payout_freq)))
      .map((a) => ({ ...a, _isEntity: false, principal: Number(a.balance || 0), anchor: today })),
    ...state.people.filter((p) => (p.status || "active") !== "archived" && isHoldingEntity(p))
      .map((p) => {
        const it = entityToDimItem(p);
        return { ...it, principal: Number(it.purchase_value || it.balance || 0), anchor: it.purchase_date || today };
      }),
  ];

  const events = [];
  instruments.forEach((inst) => {
    const P = Number(inst.principal || 0);
    const rate = Number(inst.interest_rate || 0) / 100;
    const mat = (inst.maturity_date || "").trim();
    const freq = (inst.payout_freq || "").trim();
    const destName = inst.payout_account_id ? (accMap[inst.payout_account_id] || inst.payout_account_id) : "Unassigned";

    if (freq && stepMap[freq] && P > 0 && rate > 0) {
      const step = stepMap[freq];
      const endLimit = mat && mat < horizonEnd ? mat : horizonEnd;
      let cur = inst.anchor || today;
      let guard = 0;
      while (guard++ < 240) {
        cur = addMonthsISO(cur, step);
        if (!cur || cur > endLimit) break;
        if (cur > today) {
          events.push({
            date: cur,
            name: inst.name,
            platform: inst.platform || "",
            kind: "Interest / Coupon",
            dest: destName,
            amount: Math.round(P * rate * (step / 12) * 100) / 100,
            id: inst._isEntity ? inst.person_id : inst.account_id,
            isEntity: inst._isEntity,
          });
        }
      }
    }

    if (mat && mat > today && mat <= horizonEnd) {
      let matAmt = P;
      if (freq === "cumulative" && P > 0 && rate > 0 && inst.anchor) {
        const yrs = Math.max(0, (new Date(mat + "T00:00:00") - new Date(inst.anchor + "T00:00:00")) / (365.25 * 86400000));
        if ((inst.interest_type || "compound") === "simple") {
          matAmt = Math.round((P + P * rate * yrs) * 100) / 100;
        } else {
          matAmt = Math.round((P * Math.pow(1 + rate / 4, 4 * yrs)) * 100) / 100;
        }
      }
      events.push({
        date: mat,
        name: inst.name,
        platform: inst.platform || "",
        kind: freq === "cumulative" ? "Maturity (Principal + Int)" : "Maturity Principal",
        dest: destName,
        amount: matAmt,
        id: inst._isEntity ? inst.person_id : inst.account_id,
        isEntity: inst._isEntity,
      });
    }
  });

  events.sort((a, b) => a.date.localeCompare(b.date));
  const totalInflow = events.reduce((s, e) => s + e.amount, 0);
  const intTotal = events.filter((e) => e.kind === "Interest / Coupon").reduce((s, e) => s + e.amount, 0);
  const matTotal = events.filter((e) => e.kind !== "Interest / Coupon").reduce((s, e) => s + e.amount, 0);

  return `
    <div class="stack">
      <div class="toolbar" style="margin-bottom:0;gap:6px;">
        ${[[6, "Next 6 Months"], [12, "Next 12 Months"], [24, "Next 24 Months"], [0, "All Future"]].map(([m, l]) =>
          `<button class="chip ${Number(state.cashflowMonths) === m ? "active" : ""}" data-cfwin="${m}">${l}</button>`
        ).join("")}
      </div>
      <div class="strip">
        <div class="stat-card"><b>${fmtINR(totalInflow)}</b><span>Projected Inflow</span></div>
        <div class="stat-card"><b>${fmtINR(intTotal)}</b><span>Interest / Coupons</span></div>
        <div class="stat-card"><b>${fmtINR(matTotal)}</b><span>Maturing Principals</span></div>
        <div class="stat-card"><b>${events.length}</b><span>Scheduled Events</span></div>
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table>
          <thead><tr><th>Date</th><th>Instrument / Account</th><th>Event</th><th>Payout To</th><th class="num">Expected Amount</th></tr></thead>
          <tbody>
            ${events.length === 0 ? `<tr><td colspan="5" class="muted" style="text-align:center;padding:24px;">No upcoming maturity dates or interest schedules found. Add <strong>Maturity Date</strong> / <strong>Interest Rate</strong> / <strong>Payout Frequency</strong> on an Account or Entity Holding.</td></tr>` :
              events.map((e) => `
                <tr class="clickable" ${e.isEntity ? `data-cf-ent="${esc(e.id)}"` : `data-edit-acc="${esc(e.id)}"`}>
                  <td>${esc(e.date)}</td>
                  <td><strong>${esc(e.name)}</strong>${e.platform ? `<div class="muted" style="font-size:11px;">${esc(e.platform)}</div>` : ""}</td>
                  <td><span class="tag tag-${e.kind === "Interest / Coupon" ? "income" : "Low"}">${esc(e.kind)}</span></td>
                  <td class="muted">${esc(e.dest)}</td>
                  <td class="num" style="color:var(--ok);">+${fmtINR(e.amount)}</td>
                </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </div>`;
}

function computeGoalProgress(goal, balances) {
  const linkedAccIds = new Set((goal.linked_account_ids || "").split(",").map((x) => x.trim()).filter(Boolean));
  const linkedEntIds = new Set((goal.linked_entity_ids || "").split(",").map((x) => x.trim()).filter(Boolean));
  const holdingItems = state.people
    .filter((p) => (p.status || "active") !== "archived" && isHoldingEntity(p))
    .map(entityToDimItem);
  const pool = [...balances.filter((a) => a.status !== "closed"), ...holdingItems];

  const matchesFilters = (item) => {
    if (goal.purpose_filter && inferPurpose(item) !== goal.purpose_filter) return false;
    if (goal.liquidity_filter && (item.liquidity || "liquid") !== goal.liquidity_filter) return false;
    if (goal.horizon_filter && getAccountHorizonInfo(item).label !== goal.horizon_filter) return false;
    return true;
  };

  if (goal.goal_type === "income_pct") {
    const ym = todayISO().slice(0, 7);
    const monthlyIncome = state.txns
      .filter((t) => (t.date || "").startsWith(ym) && t.type === "income")
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const targetPct = Number(goal.target_pct || 0);
    const targetAmt = Math.round(monthlyIncome * (targetPct / 100) * 100) / 100;
    const targetAccIds = new Set(
      balances
        .filter((a) => a.status !== "closed" && (linkedAccIds.size ? linkedAccIds.has(a.account_id) : (!goal.purpose_filter || inferPurpose(a) === goal.purpose_filter)))
        .map((a) => a.account_id)
    );
    const actualAmt = state.txns
      .filter((t) => (t.date || "").startsWith(ym) && t.direction === "credit" && targetAccIds.has(t.account_id) && (t.type === "transfer" || t.type === "investment_purchase" || t.type === "income"))
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const pct = targetAmt > 0 ? Math.min(100, Math.round((actualAmt / targetAmt) * 100)) : 0;
    return {
      current: actualAmt,
      target: targetAmt,
      pct,
      subtitle: `This month (${ym}): ${fmtINR(actualAmt)} / ${fmtINR(targetAmt)} (${targetPct}% of ${fmtINR(monthlyIncome)} income)`,
    };
  }

  let matched = [];
  if (goal.goal_type === "milestone" || linkedAccIds.size || linkedEntIds.size) {
    matched = pool.filter((it) => (it._isEntity ? linkedEntIds.has(it.person_id) : linkedAccIds.has(it.account_id)));
  } else {
    matched = pool.filter(matchesFilters);
  }
  const current = matched.reduce((s, it) => s + Number(it.balance || 0), 0);
  const target = Number(goal.target_amount || 0);
  const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
  return {
    current,
    target,
    pct,
    subtitle: `${fmtINR(current)} / ${fmtINR(target)} (${pct}%) · ${matched.length} linked/matching item${matched.length === 1 ? "" : "s"}`,
  };
}

function renderGoalsSection(balances) {
  const accMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a.name]));
  const perMap = Object.fromEntries(state.people.map((p) => [p.person_id, p]));
  const goals = state.goals || [];
  return `
    <div class="stack">
      <div class="toolbar" style="margin-bottom:0;justify-content:space-between;">
        <span class="muted" style="font-size:12.5px;">Track short/long-term buffers, % of monthly income rules, and entity-linked purchase goals.</span>
        <button class="btn btn-primary btn-sm" id="btnAddGoal">+ New Goal</button>
      </div>
      ${goals.length === 0
        ? `<div class="card"><p class="muted">No goals yet. Click <strong>+ New Goal</strong> to create a buffer goal (e.g., keep ₹200 Short-Term Saving), an income rule (e.g., 25% of monthly income), or a purchase milestone (e.g., Car).</p></div>`
        : `<div class="grid-3">
            ${goals.map((g) => {
              const prog = computeGoalProgress(g, balances);
              const lAccs = (g.linked_account_ids || "").split(",").map((x) => x.trim()).filter(Boolean);
              const lEnts = (g.linked_entity_ids || "").split(",").map((x) => x.trim()).filter(Boolean);
              const typeLabel = g.goal_type === "income_pct" ? "% Income Rule" : g.goal_type === "milestone" ? "Milestone" : "Buffer";
              const barColor = prog.pct >= 100 ? "var(--ok)" : "var(--accent)";
              return `
              <div class="card" style="display:flex;flex-direction:column;gap:8px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong>${esc(g.name)}</strong>
                  <span class="tag tag-${prog.pct >= 100 ? "income" : "Low"}">${esc(typeLabel)}</span>
                </div>
                <div style="font-size:12.5px;"><strong>${esc(prog.subtitle)}</strong></div>
                <div style="height:8px;background:var(--bg);border-radius:99px;overflow:hidden;border:1px solid var(--rule);">
                  <div style="height:100%;width:${prog.pct}%;background:${barColor};transition:width .2s;"></div>
                </div>
                <div class="muted" style="font-size:11.5px;display:flex;gap:6px;flex-wrap:wrap;">
                  ${g.purpose_filter ? `<span class="tag tag-Low">${esc(g.purpose_filter)}</span>` : ""}
                  ${g.liquidity_filter ? `<span class="tag tag-Low">${esc(g.liquidity_filter)}</span>` : ""}
                  ${g.horizon_filter ? `<span class="tag tag-Low">${esc(g.horizon_filter)}</span>` : ""}
                  ${g.target_date ? `<span>Target: ${esc(g.target_date)}</span>` : ""}
                </div>
                ${lAccs.length ? `<div class="muted" style="font-size:11.5px;">Accounts: ${lAccs.map((id) => esc(accMap[id] || id)).join(", ")}</div>` : ""}
                ${lEnts.length ? `<div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;font-size:11.5px;"><span class="muted">Entities:</span>${lEnts.map((id) => {
                  const ent = perMap[id];
                  return `<button type="button" class="btn btn-ghost btn-sm" data-cf-ent="${esc(id)}" style="padding:1px 6px;font-size:11px;">${esc(ent?.name || id)}</button>`;
                }).join("")}</div>` : ""}
                ${g.note ? `<div class="muted" style="font-size:11.5px;">${esc(g.note)}</div>` : ""}
                <div style="display:flex;gap:6px;margin-top:auto;">
                  <button class="btn btn-outline btn-sm" data-edit-goal="${esc(g.goal_id)}">Edit</button>
                  <button class="btn btn-ghost btn-sm" data-del-goal="${esc(g.goal_id)}" style="color:var(--over);">Delete</button>
                </div>
              </div>`;
            }).join("")}
          </div>`}
    </div>`;
}

function openGoalDrawer(goalId = null) {
  const g = goalId ? state.goals.find((x) => x.goal_id === goalId) : null;
  const gType = g?.goal_type || "buffer";
  const activeAccs = state.accounts.filter((a) => a.status !== "closed");
  const activeEnts = state.people.filter((p) => (p.status || "active") !== "archived");
  const selAccs = new Set((g?.linked_account_ids || "").split(",").map((x) => x.trim()).filter(Boolean));
  const selEnts = new Set((g?.linked_entity_ids || "").split(",").map((x) => x.trim()).filter(Boolean));

  openDrawer(g ? `Edit Goal — ${g.name}` : "New Financial Goal", `
    <div class="form-row"><label>Goal Name</label><input type="text" id="glName" value="${esc(g?.name || "")}" placeholder="e.g., Short-Term Saving Buffer, 25% Savings Rule, Buy Car" /></div>
    <div class="form-row"><label>Goal Type</label>
      <select id="glType">${GOAL_TYPES.map(([k, l]) => `<option value="${k}" ${k === gType ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
    </div>
    <div class="grid-3">
      <div class="form-row" id="glAmtRow"><label>Target Amount (INR)</label><input type="number" step="0.01" id="glAmt" value="${esc(g?.target_amount || "")}" placeholder="e.g., 5000" /></div>
      <div class="form-row" id="glPctRow"><label>Target % of Income</label><input type="number" step="0.1" id="glPct" value="${esc(g?.target_pct || "")}" placeholder="e.g., 25" /></div>
      <div class="form-row"><label>Target Date (optional)</label><input type="date" id="glDate" value="${esc(g?.target_date || "")}" /></div>
    </div>
    <div class="grid-3" id="glFiltersRow">
      <div class="form-row"><label>Purpose Filter</label>
        <select id="glPur"><option value="">Any</option>${ACCOUNT_PURPOSES.map(([k, l]) => `<option value="${k}" ${k === (g?.purpose_filter || "") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
      </div>
      <div class="form-row"><label>Liquidity Filter</label>
        <select id="glLiq"><option value="">Any</option>${ACCOUNT_LIQUIDITIES.map(([k, l]) => `<option value="${k}" ${k === (g?.liquidity_filter || "") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
      </div>
      <div class="form-row"><label>Horizon Filter</label>
        <select id="glHor">
          <option value="">Any</option>
          <option value="Short-Term" ${g?.horizon_filter === "Short-Term" ? "selected" : ""}>Short-Term</option>
          <option value="Long-Term" ${g?.horizon_filter === "Long-Term" ? "selected" : ""}>Long-Term</option>
          <option value="Open / No Maturity" ${g?.horizon_filter === "Open / No Maturity" ? "selected" : ""}>Open / No Maturity</option>
        </select>
      </div>
    </div>
    <div class="stack" style="gap:6px;">
      <strong style="font-size:12.5px;">Link Specific Accounts (optional)</strong>
      <div style="display:flex;gap:8px;flex-wrap:wrap;max-height:110px;overflow-y:auto;padding:6px;border:1px solid var(--rule);border-radius:6px;">
        ${activeAccs.map((a) => `<label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;margin:0;"><input type="checkbox" class="gl-acc-chk" value="${esc(a.account_id)}" ${selAccs.has(a.account_id) ? "checked" : ""} /> ${esc(a.name)}</label>`).join("")}
      </div>
    </div>
    <div class="stack" style="gap:6px;">
      <strong style="font-size:12.5px;">Link Specific Entities / Holdings (e.g., Car, Bond, FD)</strong>
      <div style="display:flex;gap:8px;flex-wrap:wrap;max-height:110px;overflow-y:auto;padding:6px;border:1px solid var(--rule);border-radius:6px;">
        ${activeEnts.map((p) => `<label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;margin:0;"><input type="checkbox" class="gl-ent-chk" value="${esc(p.person_id)}" ${selEnts.has(p.person_id) ? "checked" : ""} /> ${esc(p.name)}</label>`).join("")}
      </div>
    </div>
    <div class="form-row"><label>Note (optional)</label><input type="text" id="glNote" value="${esc(g?.note || "")}" /></div>
    <button class="btn btn-primary" id="glSave">${g ? "Save Goal" : "Create Goal"}</button>
  `);

  const syncTypeUI = () => {
    const t = $("glType").value;
    $("glAmtRow").classList.toggle("hidden", t === "income_pct");
    $("glPctRow").classList.toggle("hidden", t !== "income_pct");
    $("glFiltersRow").classList.toggle("hidden", t === "milestone");
  };
  syncTypeUI();
  $("glType").onchange = syncTypeUI;

  $("glSave").onclick = async () => {
    const name = $("glName").value.trim();
    if (!name) return toast("Goal name required");
    const payload = {
      name,
      goal_type: $("glType").value,
      target_amount: Number($("glAmt").value || 0),
      target_pct: Number($("glPct").value || 0),
      target_date: $("glDate").value,
      purpose_filter: $("glPur").value,
      liquidity_filter: $("glLiq").value,
      horizon_filter: $("glHor").value,
      linked_account_ids: [...document.querySelectorAll(".gl-acc-chk:checked")].map((c) => c.value).join(","),
      linked_entity_ids: [...document.querySelectorAll(".gl-ent-chk:checked")].map((c) => c.value).join(","),
      note: $("glNote").value.trim(),
    };
    if (g) await state.adapter.updateGoal(g.goal_id, payload);
    else await state.adapter.addGoal(payload);
    closeDrawer();
    toast(g ? "Goal updated" : "Goal created");
    await loadAll();
  };
}

function getDismissedXferData() {
  const fromMeta = state.meta.find((m) => m.key === "pbos_dismissed_xfer")?.value;
  let parsed = null;
  if (fromMeta) {
    try { parsed = JSON.parse(fromMeta); } catch {}
  }
  if (!parsed) {
    try { parsed = JSON.parse(localStorage.getItem("pbos_dismissed_xfer") || "null"); } catch {}
  }
  const legacyPairs = JSON.parse(localStorage.getItem("pbos_dismissed_xfer_pairs") || "[]");
  return {
    pairs: new Set([...(parsed?.pairs || []), ...legacyPairs]),
    sigs: new Set(parsed?.sigs || []),
    notXfer: new Set(parsed?.notXfer || []),
  };
}

function getXferSig(d, c) {
  return `${normTxnDesc(d)}|${d.account_id}|${Number(d.amount || 0).toFixed(2)}|${normTxnDesc(c)}|${c.account_id}`;
}

async function saveDismissedXferData(data) {
  const payload = JSON.stringify({
    pairs: [...data.pairs],
    sigs: [...data.sigs],
    notXfer: [...data.notXfer],
  });
  localStorage.setItem("pbos_dismissed_xfer", payload);
  await state.adapter.setMeta("pbos_dismissed_xfer", payload);
  const idx = state.meta.findIndex((m) => m.key === "pbos_dismissed_xfer");
  if (idx >= 0) state.meta[idx].value = payload;
  else state.meta.push({ key: "pbos_dismissed_xfer", value: payload });
}

function getShortTermMonths() {
  const n = Number(localStorage.getItem("pbos_short_term_months") || 12);
  return Number.isFinite(n) && n > 0 ? n : 12;
}

function inferAssetClass(a) {
  if (a.asset_class) return a.asset_class;
  if (a.type === "credit_card") return "Credit Card";
  if (a.type === "cash" || a.type === "wallet" || a.type === "platform") return "Cash / Wallet";
  if (a.type === "tax_asset") return "PPF / Tax Asset";
  if (a.type === "fd") return "Fixed Deposit (FD)";
  if (a.type === "rd") return "Recurring Deposit (RD)";
  if (a.type === "demat") return "Demat";
  if (a.type === "current") return "Current Account";
  if (a.type === "loan") return "Loan";
  if (a.type === "investment") return "Other";
  return "Savings / Bank";
}

function getGoalSavingAccountIds() {
  const ids = new Set();
  (state.goals || []).forEach((g) => {
    if (g.purpose_filter === "saving" && g.linked_account_ids) {
      g.linked_account_ids.split(",").map((x) => x.trim()).filter(Boolean).forEach((id) => ids.add(id));
    }
  });
  return ids;
}

function inferPurpose(a) {
  if (a.purpose) return a.purpose;
  if (a.account_id && getGoalSavingAccountIds().has(a.account_id)) return "saving";
  if (a.type === "credit_card" || a.type === "loan") return "debt";
  if (a.type === "fd" || a.type === "rd") return "saving";
  if (a.type === "demat" || a.type === "investment" || a.type === "tax_asset") return "investment";
  return "operating";
}

function inferLiquidity(a) {
  if (a.liquidity) return a.liquidity;
  if (a.type === "fd" || a.type === "rd" || a.type === "tax_asset") return "locked";
  return "liquid";
}

function getAccountHorizonInfo(a) {
  const mat = (a.maturity_date || "").trim();
  if (!mat) {
    if (a.type === "tax_asset" || a.asset_class === "PPF / Tax Asset") {
      return { label: "Long-Term", detail: "Tax Lock-in", monthsLeft: null };
    }
    return { label: "Open / No Maturity", detail: "No maturity date", monthsLeft: null };
  }
  const now = new Date(todayISO() + "T00:00:00");
  const end = new Date(mat + "T00:00:00");
  if (Number.isNaN(end.getTime())) return { label: "Open / No Maturity", detail: mat, monthsLeft: null };
  const monthsLeft = Math.round(((end - now) / (30.4375 * 86400000)) * 10) / 10;
  const thresh = getShortTermMonths();
  if (monthsLeft < 0) return { label: "Short-Term", detail: `Matured (${mat})`, monthsLeft };
  if (monthsLeft <= thresh) return { label: "Short-Term", detail: `${monthsLeft} mo left (${mat})`, monthsLeft };
  return { label: "Long-Term", detail: `${monthsLeft} mo left (${mat})`, monthsLeft };
}

function getAccountDimValue(a, dim) {
  if (dim === "platform") return (a.platform || "").trim() || "Unassigned";
  if (dim === "provider") return (a.provider || "").trim() || "Unassigned";
  if (dim === "asset_class") return inferAssetClass(a);
  if (dim === "purpose") {
    const p = inferPurpose(a);
    return ACCOUNT_PURPOSES.find(([k]) => k === p)?.[1] || p;
  }
  if (dim === "liquidity") return inferLiquidity(a) === "locked" ? "Locked" : "Liquid";
  if (dim === "horizon") return getAccountHorizonInfo(a).label;
  if (dim === "owner") return a.owner_person || "Self";
  return "Other";
}

function renderAccountCardHtml(a) {
  const wins = getAccountCheckpointWindows(a.account_id);
  const bad = wins.filter((w) => w.mismatch);
  const provCounts = { verified: 0, unverified: 0, manual: 0 };
  wins.forEach((w) => { provCounts[parseCheckpointProvenance(w.note).kind]++; });
  const gapInfo = computeMissingStatementMonths(state.txns.filter((t) => t.account_id === a.account_id && t.source !== "split_xfer"));
  const bpId = inferAccountBlueprintId(a);
  const bp = getBlueprintObj(bpId);
  const rel = a.relationship_id ? state.people.find((p) => p.person_id === a.relationship_id) : null;
  const relProps = rel ? parseEntityProps(rel) : {};
  const inst = a.institution_id ? state.people.find((p) => p.person_id === a.institution_id) : null;
  const ap = parseEntityProps(a);
  const dueD = a.due_day || ap.due_day;
  const lim = Number(a.credit_limit || ap.credit_limit || 0);
  const refVal = a.account_ref || ap.account_no || ap.last4 || ap.bo_id || "";
  const ownerShort = getOwnerDisplayLabel(a.owner_person || "Self");
  return `
    <div class="card" style="display:flex;flex-direction:column;gap:7px;opacity:${a.status === "closed" ? "0.6" : "1"};">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
        <div>
          <strong>${esc(a.name)}</strong>
          <div style="margin-top:2px;display:flex;gap:4px;flex-wrap:wrap;">
            <span class="owner-chip">${esc(ownerShort)}</span>
            ${(a.exclude_net_worth === "true" || a.exclude_net_worth === true) ? `<span class="tag tag-High">Excl. NW</span>` : ""}
          </div>
        </div>
        <span class="tag tag-Low">${esc(bp ? `${bp.icon || ""} ${bp.name}`.trim() : inferAssetClass(a))}${a.status === "closed" ? " · closed" : ""}</span>
      </div>
      <div class="muted" style="font-size:11.5px;display:flex;gap:6px;flex-wrap:wrap;margin:0;">
        ${inst ? `<span>${esc(inst.name)}</span>` : (a.provider ? `<span>${esc(a.provider)}</span>` : "")}
        ${relProps.customer_id ? `<span>· CIF: <code>${esc(relProps.customer_id)}</code></span>` : ""}
        ${a.platform && (!inst || inst.name !== a.platform) ? `<span>· ${esc(a.platform)}</span>` : ""}
      </div>
      <div class="mono-num" style="font-size:20px;font-weight:600;">${fmtINR(a.balance)}</div>
      <div class="muted" style="margin:0;font-size:11.5px;">Open: ${fmtINR(a.opening_balance)} · +${fmtINR(a.inflow)} / −${fmtINR(a.outflow)}</div>
      ${refVal ? `<div class="muted" style="font-size:11px;margin:0;">A/C / Ref: <code>${esc(refVal)}</code></div>` : ""}
      ${bpId === "bp_credit_card" && (lim || dueD) ? `<div class="muted" style="margin:0;font-size:11.5px;">Limit: ${fmtINR(lim)} · Due day ${esc(dueD || "—")}</div>` : ""}
      <div style="display:flex;gap:4px;flex-wrap:wrap;font-size:11px;">
        ${wins.length
          ? `<span class="tag ${bad.length ? "tag-Urgent" : "tag-Medium"}">${wins.length} check-in${wins.length === 1 ? "" : "s"} · ${bad.length ? `${bad.length} drift` : "OK"}</span>`
          : `<span class="tag tag-Low">No check-in</span>`}
        ${provCounts.verified > 0 ? `<span class="prov-badge verified">PDF-verified (${provCounts.verified})</span>` : ""}
        ${provCounts.unverified > 0 ? `<span class="prov-badge unverified">Unverified (${provCounts.unverified})</span>` : ""}
        ${gapInfo.missing.length > 0 ? `<span class="prov-badge gap" title="${esc(gapInfo.missing.join(", "))}">${gapInfo.missing.length} missing mo</span>` : ""}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:auto;padding-top:4px;">
        <button class="btn btn-outline btn-sm" data-open-acc-pb="${esc(a.account_id)}">Passbook →</button>
        <button class="btn btn-outline btn-sm" data-chk-acc="${esc(a.account_id)}">Check-in</button>
        <button class="btn btn-ghost btn-sm" data-edit-acc="${esc(a.account_id)}">Edit</button>
      </div>
    </div>`;
}

function renderPortfolioMatrix(balances) {
  const dims = [
    ["platform", "Platform"],
    ["provider", "Provider (Custodian)"],
    ["asset_class", "Asset Class"],
    ["purpose", "Purpose (Saving / Inv)"],
    ["liquidity", "Liquid vs Locked"],
    ["horizon", "Short vs Long Term"],
    ["owner", "Owner"],
  ];
  const holdingItems = state.people
    .filter((p) => (p.status || "active") !== "archived" && isHoldingEntity(p))
    .map(entityToDimItem);
  const linkedAccIds = new Set(holdingItems.map((h) => h.linked_account_id).filter(Boolean));
  const combinedPool = [...holdingItems];
  balances.forEach((a) => {
    if (!linkedAccIds.has(a.account_id)) {
      combinedPool.push(a);
    } else {
      const linkedSum = holdingItems.filter((h) => h.linked_account_id === a.account_id).reduce((s, h) => s + h.balance, 0);
      const rem = Math.round((a.balance - linkedSum) * 100) / 100;
      if (Math.abs(rem) >= 1) {
        combinedPool.push({ ...a, name: `${a.name} (Unallocated)`, balance: rem });
      }
    }
  });
  const pool = state.matrixSource === "accounts"
    ? balances
    : state.matrixSource === "holdings"
      ? holdingItems
      : combinedPool;
  const activeOwner = state.matrixOwnerFilter || (state.dashOwner !== "all" ? state.dashOwner : "");
  const filtered = pool.filter((a) => {
    if (a.status === "closed") return false;
    if (activeOwner && (a.owner_person || "Self") !== activeOwner) return false;
    if (state.matrixPurposeFilter && inferPurpose(a) !== state.matrixPurposeFilter) return false;
    if (state.matrixLiquidityFilter && inferLiquidity(a) !== state.matrixLiquidityFilter) return false;
    if (state.matrixHorizonFilter && getAccountHorizonInfo(a).label !== state.matrixHorizonFilter) return false;
    return true;
  });
  const rowKeys = [...new Set(filtered.map((a) => getAccountDimValue(a, state.matrixRowDim)))].sort();
  const colKeys = [...new Set(filtered.map((a) => getAccountDimValue(a, state.matrixColDim)))].sort();
  const cellMap = new Map();
  filtered.forEach((a) => {
    const rk = getAccountDimValue(a, state.matrixRowDim);
    const ck = getAccountDimValue(a, state.matrixColDim);
    const k = `${rk}|||${ck}`;
    if (!cellMap.has(k)) cellMap.set(k, { sum: 0, accs: [] });
    const c = cellMap.get(k);
    c.sum += a.balance;
    c.accs.push(a);
  });
  window.__matrixCellMap = cellMap;
  const colTotals = colKeys.map((ck) => filtered.filter((a) => getAccountDimValue(a, state.matrixColDim) === ck).reduce((s, a) => s + a.balance, 0));
  const grandTotal = filtered.reduce((s, a) => s + a.balance, 0);
  const fmtCell = (val) => state.matrixMode === "pct"
    ? `${grandTotal ? Math.round((val / grandTotal) * 1000) / 10 : 0}%`
    : fmtINR(val);
  const owners = getAccountOwners();

  return `
    <div class="stack" style="gap:10px;">
      <div class="toolbar" style="margin-bottom:0;gap:8px;flex-wrap:wrap;align-items:center;">
        <label class="muted" style="font-size:12px;margin:0;display:inline-flex;align-items:center;gap:6px;">Source
          <select id="matSource" style="width:auto;padding:4px 8px;font-size:12px;">
            <option value="combined" ${state.matrixSource === "combined" ? "selected" : ""}>Accounts + Holdings</option>
            <option value="accounts" ${state.matrixSource === "accounts" ? "selected" : ""}>Accounts Only</option>
            <option value="holdings" ${state.matrixSource === "holdings" ? "selected" : ""}>Holdings (Entities) Only</option>
          </select>
        </label>
        <label class="muted" style="font-size:12px;margin:0;display:inline-flex;align-items:center;gap:6px;">Rows
          <select id="matRowDim" style="width:auto;padding:4px 8px;font-size:12px;">
            ${dims.map(([k, l]) => `<option value="${k}" ${state.matrixRowDim === k ? "selected" : ""}>${l}</option>`).join("")}
          </select>
        </label>
        <label class="muted" style="font-size:12px;margin:0;display:inline-flex;align-items:center;gap:6px;">Cols
          <select id="matColDim" style="width:auto;padding:4px 8px;font-size:12px;">
            ${dims.map(([k, l]) => `<option value="${k}" ${state.matrixColDim === k ? "selected" : ""}>${l}</option>`).join("")}
          </select>
        </label>
        <select id="matOwnerFilt" style="width:auto;padding:4px 8px;font-size:12px;">
          <option value="">All Owners</option>
          ${owners.map((o) => `<option value="${esc(o)}" ${state.matrixOwnerFilter === o ? "selected" : ""}>${esc(getOwnerDisplayLabel(o))}</option>`).join("")}
        </select>
        <select id="matPurFilt" style="width:auto;padding:4px 8px;font-size:12px;">
          <option value="">All Purposes</option>
          ${ACCOUNT_PURPOSES.map(([k, l]) => `<option value="${k}" ${state.matrixPurposeFilter === k ? "selected" : ""}>${l}</option>`).join("")}
        </select>
        <select id="matLiqFilt" style="width:auto;padding:4px 8px;font-size:12px;">
          <option value="">All Liquidity</option>
          ${ACCOUNT_LIQUIDITIES.map(([k, l]) => `<option value="${k}" ${state.matrixLiquidityFilter === k ? "selected" : ""}>${l}</option>`).join("")}
        </select>
        <select id="matHorFilt" style="width:auto;padding:4px 8px;font-size:12px;">
          <option value="">All Horizons</option>
          <option value="Short-Term" ${state.matrixHorizonFilter === "Short-Term" ? "selected" : ""}>Short-Term (≤${getShortTermMonths()}m)</option>
          <option value="Long-Term" ${state.matrixHorizonFilter === "Long-Term" ? "selected" : ""}>Long-Term (&gt;${getShortTermMonths()}m)</option>
          <option value="Open / No Maturity" ${state.matrixHorizonFilter === "Open / No Maturity" ? "selected" : ""}>Open / No Maturity</option>
        </select>
        <div style="display:flex;gap:4px;margin-left:auto;">
          <button type="button" class="chip ${state.matrixMode === "amount" ? "active" : ""}" data-matmode="amount">₹</button>
          <button type="button" class="chip ${state.matrixMode === "pct" ? "active" : ""}" data-matmode="pct">%</button>
          <button type="button" class="btn btn-outline btn-sm" id="matExportCsv">Export CSV</button>
        </div>
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>${esc(dims.find(([k]) => k === state.matrixRowDim)?.[1] || "Row")}</th>
              ${colKeys.map((ck) => `<th class="num">${esc(ck)}</th>`).join("")}
              <th class="num">Total</th>
            </tr>
          </thead>
          <tbody>
            ${rowKeys.length === 0 ? `<tr><td colspan="${colKeys.length + 2}" class="muted" style="text-align:center;padding:24px;">No active accounts or holdings match these filters.</td></tr>` :
              rowKeys.map((rk) => {
                const rowSum = filtered.filter((a) => getAccountDimValue(a, state.matrixRowDim) === rk).reduce((s, a) => s + a.balance, 0);
                return `
                  <tr>
                    <td><strong>${esc(rk)}</strong></td>
                    ${colKeys.map((ck) => {
                      const key = `${rk}|||${ck}`;
                      const cell = cellMap.get(key);
                      if (!cell) return `<td class="num muted">—</td>`;
                      return `<td class="num clickable" data-mat-cell="${esc(key)}" title="${esc(cell.accs.map((x) => x.name).join(", "))}">
                        <strong>${fmtCell(cell.sum)}</strong>
                        ${cell.accs.length > 1 ? `<div class="muted" style="font-size:10.5px;margin:0;">${cell.accs.length} items</div>` : ""}
                      </td>`;
                    }).join("")}
                    <td class="num"><strong>${fmtCell(rowSum)}</strong></td>
                  </tr>`;
              }).join("")}
          </tbody>
          ${rowKeys.length ? `
            <tfoot>
              <tr style="background:var(--bg);font-weight:600;">
                <td>Total</td>
                ${colTotals.map((t) => `<td class="num">${fmtCell(t)}</td>`).join("")}
                <td class="num">${fmtCell(grandTotal)}</td>
              </tr>
            </tfoot>` : ""}
        </table>
      </div>
      <div class="muted" style="font-size:11.5px;margin:0;">Click any cell to view all accounts &amp; holdings inside it (fixed multi-item drill-down).</div>
    </div>`;
}

function openMatrixCellDrawer(cellKey) {
  const cell = window.__matrixCellMap?.get(cellKey);
  if (!cell) return;
  const [rk, ck] = cellKey.split("|||");
  openDrawer(`${rk} × ${ck}`, `
    <div class="awareness-banner">
      <span>${cell.accs.length} item${cell.accs.length === 1 ? "" : "s"} in this cell</span>
      <strong class="mono-num">${fmtINR(cell.sum)}</strong>
    </div>
    <div class="stack" style="gap:8px;">
      ${cell.accs.map((item) => `
        <div class="card" style="padding:10px 12px;box-shadow:none;display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <div>
            <strong>${esc(item.name)}</strong>
            <div class="muted" style="font-size:11.5px;margin:0;">
              ${item._isEntity ? "Holding Entity" : "Account"} · ${esc(getOwnerDisplayLabel(item.owner_person || "Self"))}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <strong class="mono-num">${fmtINR(item.balance)}</strong>
            ${item._isEntity
              ? `<button class="btn btn-outline btn-sm" data-mc-ent="${esc(item.person_id)}">Details →</button>`
              : `<button class="btn btn-outline btn-sm" data-mc-pb="${esc(item.account_id)}">Passbook →</button><button class="btn btn-ghost btn-sm" data-mc-acc="${esc(item.account_id)}">Edit</button>`}
          </div>
        </div>`).join("")}
    </div>
  `);
  $("drawerBody").querySelectorAll("[data-mc-ent]").forEach((b) => { b.onclick = () => openPersonDetailDrawer(b.dataset.mcEnt); });
  $("drawerBody").querySelectorAll("[data-mc-pb]").forEach((b) => { b.onclick = () => openAccountPassbookDrawer(b.dataset.mcPb); });
  $("drawerBody").querySelectorAll("[data-mc-acc]").forEach((b) => { b.onclick = () => openEditAccountDrawer(b.dataset.mcAcc); });
}

function renderAccountsSection(balances) {
  const activeAccs = balances.filter((a) => a.status !== "closed");
  const savTotal = activeAccs.filter((a) => inferPurpose(a) === "saving").reduce((s, a) => s + a.balance, 0);
  const invTotal = activeAccs.filter((a) => inferPurpose(a) === "investment").reduce((s, a) => s + a.balance, 0);
  const liqTotal = activeAccs.filter((a) => inferLiquidity(a) !== "locked" && inferPurpose(a) !== "debt").reduce((s, a) => s + a.balance, 0);
  const lockTotal = activeAccs.filter((a) => inferLiquidity(a) === "locked").reduce((s, a) => s + a.balance, 0);
  const stTotal = activeAccs.filter((a) => getAccountHorizonInfo(a).label === "Short-Term").reduce((s, a) => s + a.balance, 0);
  const ltTotal = activeAccs.filter((a) => getAccountHorizonInfo(a).label === "Long-Term").reduce((s, a) => s + a.balance, 0);

  const viewMode = state.accountsView === "matrix" ? "grouped" : state.accountsView;
  const headerHtml = `
    <div class="stack" style="gap:10px;">
      <div class="toolbar" style="margin-bottom:0;justify-content:space-between;flex-wrap:wrap;gap:8px;">
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="chip ${viewMode === "grouped" ? "active" : ""}" data-aview="grouped">By Bank / Relationship</button>
          <button class="chip ${viewMode === "cards" ? "active" : ""}" data-aview="cards">All Cards</button>
          <button class="btn btn-ghost btn-sm" id="btnJumpMatrix">Open Portfolio Matrix →</button>
        </div>
        <div class="muted" style="font-size:12px;display:flex;gap:12px;flex-wrap:wrap;margin:0;">
          <span>Saving: <strong class="mono-num">${fmtINR(savTotal)}</strong></span>
          <span>Investment: <strong class="mono-num">${fmtINR(invTotal)}</strong></span>
          <span>Liquid: <strong class="mono-num">${fmtINR(liqTotal)}</strong> · Locked: <strong class="mono-num">${fmtINR(lockTotal)}</strong></span>
          <span>Short-Term (≤${getShortTermMonths()}m): <strong class="mono-num">${fmtINR(stTotal)}</strong> · Long-Term: <strong class="mono-num">${fmtINR(ltTotal)}</strong></span>
        </div>
      </div>`;

  if (viewMode === "grouped") {
    const perMap = Object.fromEntries(state.people.map((p) => [p.person_id, p]));
    const groups = new Map();
    const put = (key, title, subtitle, relId, instId, acc) => {
      if (!groups.has(key)) groups.set(key, { key, title, subtitle, relId, instId, items: [] });
      groups.get(key).items.push(acc);
    };
    state.people.filter((p) => (p.status || "active") !== "archived" && ["bp_bank_rel", "bp_broker_rel"].includes(inferEntityBlueprintId(p))).forEach((rel) => {
      const rp = parseEntityProps(rel);
      const inst = perMap[rp.bank_entity_id || rp.platform_entity_id];
      const title = inst ? `🏦 ${inst.name}` : `🤝 ${rel.name}`;
      const subParts = [];
      if (rp.customer_id) subParts.push(`Customer ID: ${rp.customer_id}`);
      if (rp.client_id) subParts.push(`Client ID: ${rp.client_id}`);
      if (rp.tier) subParts.push(rp.tier);
      groups.set(`rel:${rel.person_id}`, { key: `rel:${rel.person_id}`, title, subtitle: subParts.join(" · ") || rel.name, relId: rel.person_id, instId: inst?.person_id || "", items: [] });
    });
    balances.forEach((a) => {
      if (a.relationship_id && perMap[a.relationship_id]) {
        const rel = perMap[a.relationship_id];
        const rp = parseEntityProps(rel);
        const inst = perMap[a.institution_id || rp.bank_entity_id || rp.platform_entity_id];
        put(`rel:${rel.person_id}`, inst ? `🏦 ${inst.name}` : `🤝 ${rel.name}`, rp.customer_id ? `Customer ID: ${rp.customer_id}` : rel.name, rel.person_id, inst?.person_id || "", a);
      } else if (a.institution_id && perMap[a.institution_id]) {
        const inst = perMap[a.institution_id];
        put(`inst:${inst.person_id}`, `🏛 ${inst.name}`, "Direct Accounts (no Customer ID linked yet)", "", inst.person_id, a);
      } else {
        const prov = (a.provider || a.platform || "").trim();
        if (prov) put(`prov:${prov.toLowerCase()}`, `🏛 ${prov}`, "Link to a Bank / Platform Relationship in Edit", "", "", a);
        else put("unlinked", "Standalone / Cash / Other Accounts", "Cash wallets or unlinked legacy accounts", "", "", a);
      }
    });
    const sections = [...groups.values()];
    return `
      ${headerHtml}
        ${sections.length === 0 ? `<div class="card"><p class="muted">No accounts yet. Click <strong>+ Account</strong> or create a Bank Relationship under Entities.</p></div>` :
          sections.map((g) => {
            const sum = g.items.reduce((s, a) => s + a.balance, 0);
            return `
              <div class="card stack" style="gap:10px;">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--rule);padding-bottom:8px;">
                  <div>
                    <strong style="font-size:14.5px;">${esc(g.title)}</strong>
                    ${g.subtitle ? `<div class="muted" style="font-size:12px;">${esc(g.subtitle)}</div>` : ""}
                  </div>
                  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                    <strong style="font-family:'IBM Plex Mono',monospace;font-size:15px;">${fmtINR(sum)}</strong>
                    ${g.relId ? `<button class="btn btn-ghost btn-sm" data-view-rel="${esc(g.relId)}">View Relationship</button>` : ""}
                    ${g.relId ? `<button class="btn btn-outline btn-sm" data-add-acc-rel="${esc(g.relId)}">+ Add Account</button>` : g.instId ? `<button class="btn btn-outline btn-sm" data-add-acc-inst="${esc(g.instId)}">+ Add Account</button>` : ""}
                  </div>
                </div>
                ${g.items.length === 0
                  ? `<div class="muted" style="font-size:12.5px;">No accounts under this relationship yet — click <strong>+ Add Account</strong> to add Savings, Current, Credit Card, or Loan under this Customer ID.</div>`
                  : `<div class="grid-3">${g.items.map(renderAccountCardHtml).join("")}</div>`}
              </div>`;
          }).join("")}
      </div>`;
  }

  return `
    ${headerHtml}
      <div class="grid-3">
        ${balances.map(renderAccountCardHtml).join("")}
      </div>
    </div>`;
}

function openAccountPassbookDrawer(accountId) {
  const acc = state.accounts.find((a) => a.account_id === accountId);
  if (!acc) return;
  let search = "";
  let newestFirst = true;

  const draw = () => {
    const allAccTxns = state.txns.filter((t) => t.account_id === accountId && t.type !== "iou_paid_by_other");
    const cps = state.checkpoints
      .filter((c) => c.account_id === accountId)
      .slice()
      .sort((a, b) => (a.as_of_date || "").localeCompare(b.as_of_date || ""));
    const chrono = allAccTxns.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || ""));
    let startBal = Number(acc.opening_balance || 0);
    if (cps.length) {
      const cp0 = cps[0];
      const preNet = chrono.filter((t) => (t.date || "") <= cp0.as_of_date).reduce((s, t) => s + (t.direction === "credit" ? 1 : -1) * Number(t.amount || 0), 0);
      startBal = Math.round((Number(cp0.recorded_balance || 0) - preNet) * 100) / 100;
    }
    let run = startBal;
    const timeline = [];
    const cpByDate = new Map();
    cps.forEach((c) => {
      if (!cpByDate.has(c.as_of_date)) cpByDate.set(c.as_of_date, []);
      cpByDate.get(c.as_of_date).push(c);
    });
    const usedCpDates = new Set();
    const pushCpsFor = (dt) => {
      if (usedCpDates.has(dt) || !cpByDate.has(dt)) return;
      usedCpDates.add(dt);
      cpByDate.get(dt).forEach((cp) => {
        const prov = parseCheckpointProvenance(cp.note);
        timeline.push({ kind: "cp", date: cp.as_of_date, time: "23:59", recorded: Number(cp.recorded_balance || 0), calc: run, note: cp.note || "", prov });
      });
    };
    const allDates = [...new Set([...chrono.map((t) => t.date || ""), ...cps.map((c) => c.as_of_date || "")])].filter(Boolean).sort();
    const txByDate = new Map();
    chrono.forEach((t) => {
      if (!txByDate.has(t.date || "")) txByDate.set(t.date || "", []);
      txByDate.get(t.date || "").push(t);
    });
    allDates.forEach((dt) => {
      (txByDate.get(dt) || []).forEach((t) => {
        const signed = (t.direction === "credit" ? 1 : -1) * Number(t.amount || 0);
        run = Math.round((run + signed) * 100) / 100;
        timeline.push({ kind: "txn", date: t.date, time: t.time || "", txn: t, signed, running: run });
      });
      pushCpsFor(dt);
    });
    const q = search.trim().toLowerCase();
    const qNum = q.replace(/[₹,\s]/g, "");
    const visible = timeline.filter((it) => {
      if (!q) return true;
      if (it.kind === "cp") return `${it.note} ${it.prov.label} ${it.date}`.toLowerCase().includes(q);
      const t = it.txn;
      return `${t.raw_description || ""} ${t.merchant || ""} ${t.date || ""}`.toLowerCase().includes(q) || (qNum && String(t.amount ?? "").includes(qNum));
    });
    const display = newestFirst ? visible.slice().reverse() : visible;
    const gapInfo = computeMissingStatementMonths(allAccTxns);
    const isCash = acc.type === "cash";
    const basisNote = isCash
      ? (cps.length ? `Cash balance anchored to ${cps.length} cash checkpoint(s) (latest: ${cps[cps.length - 1].as_of_date} = ${fmtINR(cps[cps.length - 1].recorded_balance)})` : "Estimated from ATM inflows minus logged cash outflows (no cash checkpoint yet)")
      : (cps.length ? `Anchored to ${cps.length} checkpoint(s)` : "Calculated from opening balance + logged transactions");

    openDrawer(`Passbook — ${formatAccountWithOwner(acc, state.people)}`, `
      <div class="stack" style="gap:10px;">
        <div class="strip">
          <div class="stat-card"><b class="mono-num">${fmtINR(run)}</b><span>Ending Balance</span></div>
          <div class="stat-card"><b>${allAccTxns.length}</b><span>Transactions</span></div>
          <div class="stat-card"><b>${cps.length}</b><span>Checkpoints</span></div>
          <div class="stat-card"><b style="color:${gapInfo.missing.length ? "var(--soon)" : "var(--ok)"};">${gapInfo.missing.length}</b><span>Missing Months</span></div>
        </div>
        <div class="muted" style="font-size:12px;margin:0;">${esc(basisNote)}${gapInfo.missing.length ? ` · Missing: <code>${esc(gapInfo.missing.slice(0, 8).join(", "))}${gapInfo.missing.length > 8 ? ` +${gapInfo.missing.length - 8} more` : ""}</code>` : ""}</div>
        <div class="toolbar" style="margin-bottom:0;gap:6px;flex-wrap:wrap;">
          <input type="text" id="pbSearch" value="${esc(search)}" placeholder="Search description, amount, checkpoint..." style="max-width:260px;padding:5px 8px;font-size:12.5px;" />
          <button type="button" class="chip ${newestFirst ? "active" : ""}" id="pbOrder">${newestFirst ? "Newest First" : "Oldest First"}</button>
          <button type="button" class="btn btn-outline btn-sm" id="pbCheckin">Check-in</button>
          <button type="button" class="btn btn-outline btn-sm" id="pbExportCsv" style="margin-left:auto;">Export CSV</button>
        </div>
        <div class="card" style="padding:0;overflow-x:auto;">
          <table>
            <thead><tr><th>Date</th><th>Description</th><th>Status</th><th class="num">Change</th><th class="num">Balance</th></tr></thead>
            <tbody>
              ${display.length === 0 ? `<tr><td colspan="5" class="muted" style="text-align:center;padding:24px;">No passbook entries.</td></tr>` :
                display.slice(0, 400).map((it) => {
                  if (it.kind === "cp") {
                    const diff = Math.round((it.recorded - it.calc) * 100) / 100;
                    const cls = it.prov.kind === "verified" ? "verified" : (it.prov.kind === "unverified" ? "unverified" : "manual");
                    return `<tr class="cp-marker-row">
                      <td style="white-space:nowrap;"><strong>${esc(it.date)}</strong></td>
                      <td><span class="prov-badge ${cls}">${esc(it.prov.label)}</span> ${esc(it.note || "Checkpoint")}</td>
                      <td>${Math.abs(diff) < 1 ? `<span class="tag tag-Medium">Exact</span>` : `<span class="tag tag-Urgent">Drift ${diff >= 0 ? "+" : "-"}${fmtINR(Math.abs(diff))}</span>`}</td>
                      <td class="num muted">—</td>
                      <td class="num"><strong>${fmtINR(it.recorded)}</strong></td>
                    </tr>`;
                  }
                  const t = it.txn;
                  return `<tr class="clickable" data-pb-txn="${esc(t.txn_id)}">
                    <td style="white-space:nowrap;">${esc(it.date)}</td>
                    <td><strong>${esc(t.merchant || t.raw_description || "—")}</strong>${t.merchant && t.raw_description ? `<div class="muted" style="font-size:11px;margin:0;">${esc(t.raw_description.slice(0, 72))}</div>` : ""}</td>
                    <td style="white-space:nowrap;"><span class="tag tag-${esc(t.reconcile_status || "unsplit")}">${esc(fmtStatusLabel(t.reconcile_status, t.type))}</span></td>
                    <td class="num" style="color:${it.signed >= 0 ? "var(--ok)" : "var(--over)"};">${it.signed >= 0 ? "+" : "−"}${fmtINR(Math.abs(it.signed))}</td>
                    <td class="num"><strong>${fmtINR(it.running)}</strong></td>
                  </tr>`;
                }).join("")}
            </tbody>
          </table>
          ${display.length > 400 ? `<div class="muted" style="padding:8px 12px;font-size:11.5px;">Showing first 400 of ${display.length} rows — use search or Export CSV for full history.</div>` : ""}
        </div>
      </div>
    `, true);

    $("pbSearch").oninput = (e) => { search = e.target.value; draw(); setTimeout(() => { const el = $("pbSearch"); if (el) { el.focus(); el.setSelectionRange(search.length, search.length); } }, 0); };
    $("pbOrder").onclick = () => { newestFirst = !newestFirst; draw(); };
    $("pbCheckin").onclick = () => openCheckpointDrawer(accountId);
    $("pbExportCsv").onclick = () => {
      const lines = [["date", "kind", "description", "status", "change", "balance"].join(","),
        ...timeline.map((it) => it.kind === "cp"
          ? [it.date, "checkpoint", `"${`${it.prov.label} ${it.note}`.replace(/"/g, '""')}"`, "checkpoint", "", it.recorded].join(",")
          : [it.date, it.txn.direction, `"${String(it.txn.raw_description || "").replace(/"/g, '""')}"`, it.txn.reconcile_status, it.signed, it.running].join(","))];
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
      a.download = `passbook-${(acc.name || acc.account_id).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${todayISO()}.csv`;
      a.click();
    };
    $("drawerBody").querySelectorAll("[data-pb-txn]").forEach((tr) => { tr.onclick = () => openSplitDrawer(tr.dataset.pbTxn); });
  };
  draw();
}

function openGroupStatementDrawer(groupId) {
  const grp = state.groups.find((g) => g.group_id === groupId);
  if (!grp) return;
  const gSplits = state.splits.filter((s) => s.group_id === groupId).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const total = gSplits.reduce((s, x) => s + Number(x.amount || 0), 0);
  const selfSum = gSplits.filter((s) => s.owner === "self").reduce((s, x) => s + Number(x.amount || 0), 0);
  const byPerson = new Map();
  gSplits.forEach((s) => {
    const label = s.owner === "self" ? "Household (our share)" : (s.person || uiOwnerLabel(s.owner));
    const cur = byPerson.get(label) || { count: 0, total: 0 };
    cur.count++;
    cur.total = Math.round((cur.total + Number(s.amount || 0)) * 100) / 100;
    byPerson.set(label, cur);
  });
  const txnMap = Object.fromEntries(state.txns.map((t) => [t.txn_id, t]));
  const accObjMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a]));

  openDrawer(`${grp.name} — Trip / Event Statement`, `
    <div class="stack" style="gap:10px;">
      <div class="strip">
        <div class="stat-card"><b class="mono-num">${fmtINR(total)}</b><span>Total Trip / Event</span></div>
        <div class="stat-card"><b class="mono-num" style="color:var(--ok);">${fmtINR(selfSum)}</b><span>Household Share</span></div>
        <div class="stat-card"><b>${gSplits.length}</b><span>Items</span></div>
      </div>
      <div class="card stack" style="padding:10px 12px;box-shadow:none;gap:6px;">
        <strong style="font-size:12.5px;">Per-Person Share Breakdown</strong>
        ${[...byPerson.entries()].map(([who, info]) => `
          <div style="display:flex;justify-content:space-between;font-size:12.5px;border-top:1px solid var(--rule);padding-top:4px;">
            <span>${esc(who)} <span class="muted">(${info.count})</span></span>
            <strong class="mono-num">${fmtINR(info.total)}</strong>
          </div>`).join("")}
      </div>
      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="btn btn-outline btn-sm" id="grpExportCsv">Export CSV</button>
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table>
          <thead><tr><th>Date</th><th>Account</th><th>Description / Note</th><th>Share</th><th class="num">Amount</th></tr></thead>
          <tbody>
            ${gSplits.map((s) => {
              const t = txnMap[s.txn_id];
              const acc = t?.account_id ? accObjMap[t.account_id] : null;
              return `<tr class="clickable" data-gs-txn="${esc(s.txn_id)}">
                <td style="white-space:nowrap;">${esc(s.date)}</td>
                <td class="muted" style="white-space:nowrap;">${acc ? esc(formatAccountWithOwner(acc, state.people)) : "—"}</td>
                <td><strong>${esc(s.title)}</strong>${s.note ? `<div class="muted" style="font-size:11px;margin:0;">${esc(s.note)}</div>` : ""}</td>
                <td style="white-space:nowrap;"><span class="tag tag-${esc(s.owner || "self")}">${esc(uiOwnerLabel(s.owner))}</span>${s.person ? ` ${esc(s.person)}` : ""}</td>
                <td class="num"><strong>${fmtINR(s.amount)}</strong></td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `, true);
  $("grpExportCsv").onclick = () => {
    const lines = [["date", "title", "note", "role", "person", "amount"].join(","),
      ...gSplits.map((s) => [s.date, `"${String(s.title || "").replace(/"/g, '""')}"`, `"${String(s.note || "").replace(/"/g, '""')}"`, uiOwnerLabel(s.owner), `"${s.person || ""}"`, s.amount].join(","))];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `trip-${grp.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${todayISO()}.csv`;
    a.click();
  };
  $("drawerBody").querySelectorAll("[data-gs-txn]").forEach((tr) => { tr.onclick = () => openSplitDrawer(tr.dataset.gsTxn); });
}

function renderSetupSection() {
  const catUsage = computeCategoryUsage(state.categories, state.splits);
  const activeCatCount = state.categories.filter((c) => (c.status || "active") !== "archived").length;
  const tagCount = state.tagGroups.filter((t) => (t.status || "active") !== "archived").length;
  return `
    <div class="stack" style="gap:14px;">
      <div class="grid-3">
        <div class="card stack" style="gap:8px;">
          <strong>Import Bank Statements (PDF / CSV)</strong>
          <p class="muted" style="margin:0;font-size:12.5px;">Multi-file PDF parser with parallel OCR pool, balance CHECK badges, and fuzzy matching against manual entries.</p>
          <button class="btn btn-primary btn-sm" id="setupImportCsv" style="align-self:flex-start;">Import CSV / PDF</button>
        </div>
        <div class="card stack" style="gap:8px;">
          <strong>Reference Match Overlay</strong>
          <p class="muted" style="margin:0;font-size:12.5px;">Load a read-only <strong>Cashew</strong> or <strong>AndroMoney</strong> CSV to show category/note hints inside Review Queue without importing duplicate bank rows.</p>
          ${state.refHintMap
            ? `<div class="tag tag-Medium" style="align-self:flex-start;">Loaded: ${esc(state.refHintName)} (${state.refHintCount} rows)</div>`
            : `<div class="muted" style="font-size:11.5px;margin:0;">No reference overlay loaded (stays in memory only).</div>`}
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <input type="file" id="refOverlayFile" accept=".csv,text/csv" style="max-width:210px;padding:4px;font-size:12px;" />
            ${state.refHintMap ? `<button class="btn btn-ghost btn-sm" id="refOverlayClear">Clear</button>` : ""}
          </div>
        </div>
        <div class="card stack" style="gap:8px;">
          <strong>Categories &amp; Taxonomy Review</strong>
          <p class="muted" style="margin:0;font-size:12.5px;">${activeCatCount} active categories · ${catUsage.byCat.size} in use. Shows split counts, ₹ totals, and Rename / Merge propagation.</p>
          <button class="btn btn-outline btn-sm" id="setupCategories" style="align-self:flex-start;">Manage Categories</button>
        </div>
        <div class="card stack" style="gap:8px;">
          <strong>Tag Groups &amp; Quick Pills</strong>
          <p class="muted" style="margin:0;font-size:12.5px;">${tagCount} groups (vehicles, wash/service/consumable, meals, platforms, context) surfaced as quick pills.</p>
          <button class="btn btn-outline btn-sm" id="setupTagGroups" style="align-self:flex-start;">Manage Tag Groups</button>
        </div>
        <div class="card stack" style="gap:8px;">
          <strong>Add Accounts &amp; Manual Transfers</strong>
          <p class="muted" style="margin:0;font-size:12.5px;">Onboard bank/card/demat/FD accounts under Customer ID relationships, or log a manual paired transfer.</p>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" id="setupAddAccount">+ Account</button>
            <button class="btn btn-outline btn-sm" id="setupAddTransfer">+ Transfer</button>
            <button class="btn btn-outline btn-sm" id="setupAddGroup">+ Trip / Group</button>
          </div>
        </div>
        <div class="card stack" style="gap:8px;">
          <strong>Sheet Settings &amp; Backups</strong>
          <p class="muted" style="margin:0;font-size:12.5px;">Full 14-tab JSON export/restore, 1-click Google Drive backup, nightly Apps Script trigger, and connection setup.</p>
          <button class="btn btn-outline btn-sm" id="setupOpenSettings" style="align-self:flex-start;">Open Settings</button>
        </div>
      </div>
    </div>`;
}

function renderFinance(root) {
  state.financeView = normalizeFinanceView(state.financeView);
  const idx = buildViewIndexes(state);
  const accMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, formatAccountWithOwner(a, state.people)]));
  const balances = computeAccountBalances();
  const netWorth = balances.filter((a) => accountIncluded(a, state.dashOwner)).reduce((s, a) => s + a.balance, 0);
  const txnMap = Object.fromEntries(idx.txnById);
  const selfTotal = state.splits.filter((s) => s.owner === "self" && txnMap[s.txn_id]?.type !== "income" && txnMap[s.txn_id]?.direction !== "credit" && (s.category || "").toLowerCase() !== "transfer").reduce((a, b) => a + b.amount, 0);
  const openIOUs = state.splits.filter((s) => (s.settled_status || "open") !== "settled" && isIOUOwner(s.owner));
  const netIOU = openIOUs.reduce((s, x) => s + iouSignedAmount(x), 0);
  const unsplitCount = state.txns.filter((t) => t.reconcile_status === "unsplit" || t.reconcile_status === "partial").length;
  const driftAlerts = state.accounts
    .map((a) => ({ acc: a, bad: getAccountCheckpointWindows(a.account_id).filter((w) => w.mismatch) }))
    .filter((x) => x.bad.length > 0);
  const owners = getAccountOwners();

  let bodyHtml = "";
  if (state.financeView === "review") {
    if (state.reviewMode === "grouped" && !state.ledgerGroupBy) state.ledgerGroupBy = "desc_amt";
    if (state.reviewMode === "table" && state.ledgerGroupBy === "desc_amt") state.ledgerGroupBy = "";
    const filtered = getFilteredLedgerTxns();
    const hasLedgerFilters = Boolean(state.ledgerAccount || state.ledgerDir || state.ledgerFrom || state.ledgerTo || state.ledgerSearch);
    const splitsByTxn = Object.fromEntries([...idx.splitsByTxnId.entries()]);
    const ledgerPage = paginateRows("ledger", filtered);
    const pageItems = ledgerPage.pageItems;
    const anyWithChildren = pageItems.some((t) => (splitsByTxn[t.txn_id] || []).length > 0);
    const allExpanded = anyWithChildren && pageItems.every((t) => !(splitsByTxn[t.txn_id] || []).length || state.expandedTxns.has(t.txn_id));
    const allSel = pageItems.length > 0 && pageItems.every((t) => state.selectedTxns.has(t.txn_id));
    const selCount = state.selectedTxns.size;

    const pendingAtms = state.txns.filter((t) => t.reconcile_status === "unsplit" && t.direction === "debit" && t.account_id !== "acc_cash" && isAtmWithdrawalDesc(t.raw_description));
    const cashAccExists = state.accounts.some((a) => a.account_id === "acc_cash" || a.type === "cash");

    // Filtered Running Balance anchored to the FIRST (earliest) checkpoint per account
    const targetAccs = state.ledgerAccount
      ? state.accounts.filter((a) => a.account_id === state.ledgerAccount)
      : state.accounts.filter((a) => accountIncluded(a, state.dashOwner));
    let startBal = 0;
    const chronoFiltered = filtered.filter((t) => t.type !== "iou_paid_by_other")
      .slice()
      .sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || ""));
    targetAccs.forEach((acc) => {
      const cps = state.checkpoints
        .filter((c) => c.account_id === acc.account_id)
        .slice()
        .sort((a, b) => (a.as_of_date || "").localeCompare(b.as_of_date || ""));
      if (cps.length) {
        const cp0 = cps[0];
        let accStart = Number(cp0.recorded_balance || 0);
        const preNet = chronoFiltered
          .filter((t) => t.account_id === acc.account_id && (t.date || "") <= cp0.as_of_date)
          .reduce((s, t) => s + (t.direction === "credit" ? 1 : -1) * Number(t.amount || 0), 0);
        accStart -= preNet;
        startBal += accStart;
      } else {
        startBal += Number(acc.opening_balance || 0);
      }
    });
    const runBalMap = {};
    let runBal = startBal;
    chronoFiltered.forEach((t) => {
      runBal += (t.direction === "credit" ? 1 : -1) * Number(t.amount || 0);
      runBalMap[t.txn_id] = runBal;
    });

    const renderTxnRow = (t) => {
      const kids = splitsByTxn[t.txn_id] || [];
      const isExp = state.expandedTxns.has(t.txn_id);
      const isSel = state.selectedTxns.has(t.txn_id);
      const rBal = runBalMap[t.txn_id];
      const hint = t.reconcile_status === "unsplit" && state.refHintMap ? findReferenceHint(t, state.refHintMap) : null;
      return `
      <tr class="clickable" data-split-txn="${esc(t.txn_id)}" style="${isSel ? "background:var(--surface-2);" : ""}">
        <td><input type="checkbox" data-sel-txn="${esc(t.txn_id)}" ${isSel ? "checked" : ""} /></td>
        <td style="text-align:center;">
          ${kids.length
            ? `<button class="btn btn-ghost btn-sm" data-exp-txn="${esc(t.txn_id)}" title="${isExp ? "Collapse" : "Expand"} splits" style="padding:2px 6px;font-size:11.5px;">${isExp ? "▾" : "▸"} ${kids.length}</button>`
            : `<span class="muted">·</span>`}
        </td>
        <td style="white-space:nowrap;">${esc(t.date)}${t.time ? `<div class="muted" style="font-size:10.5px;margin:0;">${esc(t.time)}</div>` : ""}</td>
        <td style="white-space:nowrap;">${t.type === "iou_paid_by_other" ? '<span class="tag tag-payable">Paid by Other</span>' : esc(accMap[t.account_id] || t.account_id)}</td>
        <td>
          <strong>${esc(t.merchant || t.raw_description)}</strong>
          ${t.merchant && t.raw_description ? `<div class="muted" style="font-size:11px;margin:0;">${esc(t.raw_description)}</div>` : ""}
          ${hint ? `<div class="hint-pill">💡 ${esc(hint.source)}: ${esc([hint.cat, hint.sub].filter(Boolean).join(" / ") || "Match")}${hint.title ? ` — ${esc(hint.title.slice(0, 32))}` : ""}${hint.ambiguous ? ` (+${hint.count - 1})` : ""}</div>` : ""}
        </td>
        <td class="num" style="color:${t.direction === "credit" ? "var(--ok)" : "inherit"};">${t.direction === "credit" ? "+" : ""}${fmtINR(t.amount)}</td>
        <td class="num muted">${rBal !== undefined ? fmtINR(rBal) : "—"}</td>
        <td style="white-space:nowrap;"><span class="tag tag-${esc(t.reconcile_status)}">${esc(fmtStatusLabel(t.reconcile_status, t.type))}</span></td>
        <td style="white-space:nowrap;">
          <div style="display:flex;gap:4px;">
            <button class="btn btn-outline btn-sm">${t.reconcile_status === "split" || t.reconcile_status === "ignored" ? "View" : "Sort"}</button>
            ${t.reconcile_status === "unsplit" && t.type !== "iou_paid_by_other" ? `<button type="button" class="btn btn-ghost btn-sm" data-quick-moved="${esc(t.txn_id)}" title="1-click mark as Moved between accounts">Moved</button>` : ""}
          </div>
        </td>
      </tr>
      ${isExp ? kids.map((s) => `
        <tr class="clickable" data-split-txn="${esc(t.txn_id)}" style="background:var(--bg);font-size:12px;">
          <td></td>
          <td></td>
          <td class="muted" style="padding-left:14px;">↳</td>
          <td><span class="tag tag-${esc(s.owner || "self")}">${esc(uiOwnerLabel(s.owner, t.type))}</span>${s.person ? ` ${esc(s.person)}` : ""}</td>
          <td>
            <span>${esc(s.title)}</span>
            <div class="muted" style="font-size:10.5px;margin:0;">
              ${esc(s.category || "Other")}${s.subcategory ? ` → ${esc(s.subcategory)}` : ""}${s.need_tier ? ` · ${esc(s.need_tier)}` : ""}${s.tags ? ` · ${esc(s.tags)}` : ""}
            </div>
          </td>
          <td class="num">${fmtINR(s.amount)}</td>
          <td></td>
          <td colspan="2" class="muted" style="font-size:10.5px;">${s.owner !== "self" ? esc(s.settled_status || "open") : ""}</td>
        </tr>`).join("") : ""}`;
    };

    const getGroupKey = (t) => {
      if (state.ledgerGroupBy === "date") return t.date || "Unknown Date";
      if (state.ledgerGroupBy === "month") return (t.date || "").slice(0, 7) || "Unknown Month";
      if (state.ledgerGroupBy === "account") return t.type === "iou_paid_by_other" ? "Paid by Other" : (accMap[t.account_id] || t.account_id || "Unknown");
      if (state.ledgerGroupBy === "status") return fmtStatusLabel(t.reconcile_status || "unsplit", t.type);
      if (state.ledgerGroupBy === "direction") return t.direction === "credit" ? "Credit (In)" : "Debit (Out)";
      if (state.ledgerGroupBy === "desc") return normTxnDesc(t);
      if (state.ledgerGroupBy === "desc_amt") return `${normTxnDesc(t)} · ${t.direction === "credit" ? "+" : ""}${fmtINR(t.amount)}`;
      return "";
    };

    let rowsHtml = "";
    if (filtered.length === 0) {
      rowsHtml = `<tr><td colspan="9" class="muted" style="text-align:center;padding:24px;">Nothing matches these filters.</td></tr>`;
    } else if (!state.ledgerGroupBy) {
      rowsHtml = pageItems.map(renderTxnRow).join("");
    } else {
      const grpMap = new Map();
      pageItems.forEach((t) => {
        const k = getGroupKey(t);
        if (!grpMap.has(k)) grpMap.set(k, []);
        grpMap.get(k).push(t);
      });
      rowsHtml = [...grpMap.entries()].map(([k, items]) => {
        const isCol = state.collapsedLedgerGroups.has(k);
        const cred = items.filter((x) => x.direction === "credit").reduce((s, x) => s + Number(x.amount || 0), 0);
        const deb = items.filter((x) => x.direction !== "credit").reduce((s, x) => s + Number(x.amount || 0), 0);
        const net = cred - deb;
        const grpIds = items.map((x) => x.txn_id).join(",");
        const pendingIds = items.filter((x) => x.reconcile_status === "unsplit" && x.type !== "iou_paid_by_other").map((x) => x.txn_id);
        return `
          <tr class="clickable grp-head-row" data-lgrp="${esc(k)}">
            <td colspan="5">
              <span>${isCol ? "▸" : "▾"} ${esc(k)}</span>
              <span class="muted" style="font-weight:400;font-size:11.5px;margin-left:6px;">${items.length} row${items.length === 1 ? "" : "s"}</span>
              <span style="display:inline-flex;gap:4px;margin-left:8px;">
                <button type="button" class="btn btn-ghost btn-sm" data-sel-grp="${esc(grpIds)}" style="padding:1px 7px;font-size:11px;">Select</button>
                ${pendingIds.length ? `<button type="button" class="btn btn-primary btn-sm" data-cat-grp="${esc(pendingIds.join(","))}" style="padding:1px 8px;font-size:11px;">Sort All (${pendingIds.length})</button>` : ""}
              </span>
            </td>
            <td class="num" style="font-size:11.5px;">
              ${cred > 0 ? `<span style="color:var(--ok);">+${fmtINR(cred)}</span> ` : ""}
              ${deb > 0 ? `<span style="color:var(--over);">−${fmtINR(deb)}</span>` : ""}
            </td>
            <td colspan="3" class="num muted" style="font-size:11.5px;">Net ${net >= 0 ? "+" : "−"}${fmtINR(Math.abs(net))}</td>
          </tr>
          ${isCol ? "" : items.map(renderTxnRow).join("")}`;
      }).join("");
    }

    const dismissed = getDismissedXferData();
    const transferChains = detectTransferChains(state.txns, dismissed.notXfer, 3);
    const multiLegChains = transferChains.filter((c) => c.legs.length >= 3);
    const transferSuggestions = [];
    const pendingDebs = state.txns.filter((t) => !t.transfer_ref && !dismissed.notXfer.has(t.txn_id) && t.direction === "debit" && t.reconcile_status === "unsplit" && t.type !== "iou_paid_by_other");
    const pendingCreds = state.txns.filter((t) => !t.transfer_ref && !dismissed.notXfer.has(t.txn_id) && t.direction === "credit" && t.reconcile_status === "unsplit" && t.type !== "iou_paid_by_other");
    const usedCred = new Set();
    pendingDebs.forEach((d) => {
      const dMs = new Date((d.date || "") + "T00:00:00").getTime();
      const match = pendingCreds.find((c) => {
        if (usedCred.has(c.txn_id) || c.account_id === d.account_id) return false;
        if (Math.abs(Number(c.amount) - Number(d.amount)) >= 0.01) return false;
        const cMs = new Date((c.date || "") + "T00:00:00").getTime();
        if (Math.abs(cMs - dMs) > 2 * 86400000) return false;
        return !dismissed.pairs.has(`${d.txn_id}|${c.txn_id}`) && !dismissed.sigs.has(getXferSig(d, c));
      });
      if (match) {
        usedCred.add(match.txn_id);
        transferSuggestions.push({ deb: d, cred: match });
      }
    });

    bodyHtml = `
      <div class="toolbar" style="margin-bottom:0;gap:6px;">
        <button class="chip ${state.reviewMode === "grouped" ? "active" : ""}" data-rmode="grouped">Grouped</button>
        <button class="chip ${state.reviewMode === "table" ? "active" : ""}" data-rmode="table">Flat Table</button>
        <span class="muted">|</span>
        ${[["unsplit", `Needs sorting (${unsplitCount})`], ["partial", "Partially sorted"], ["split", "Sorted"], ["ignored", "Moved / Ignored"], ["all", "All"]].map(([v, lab]) =>
          `<button class="chip ${state.financeFilter === v ? "active" : ""}" data-ffin="${v}">${lab}</button>`
        ).join("")}
        <div style="display:flex;gap:6px;margin-left:auto;flex-wrap:wrap;align-items:center;">
          ${pendingAtms.length && cashAccExists ? `<button class="btn btn-outline btn-sm" id="btnAutoAtmRule">ATM → Cash (${pendingAtms.length})</button>` : ""}
          <select id="ledgerGroupBy" style="max-width:150px;padding:4px 8px;font-size:12px;">
            <option value="" ${!state.ledgerGroupBy ? "selected" : ""}>Group: None</option>
            <option value="desc_amt" ${state.ledgerGroupBy === "desc_amt" ? "selected" : ""}>Group: Desc + Amount</option>
            <option value="desc" ${state.ledgerGroupBy === "desc" ? "selected" : ""}>Group: Description</option>
            <option value="date" ${state.ledgerGroupBy === "date" ? "selected" : ""}>Group: Date</option>
            <option value="month" ${state.ledgerGroupBy === "month" ? "selected" : ""}>Group: Month</option>
            <option value="account" ${state.ledgerGroupBy === "account" ? "selected" : ""}>Group: Account</option>
            <option value="status" ${state.ledgerGroupBy === "status" ? "selected" : ""}>Group: Status</option>
            <option value="direction" ${state.ledgerGroupBy === "direction" ? "selected" : ""}>Group: In / Out</option>
          </select>
          <select id="ledgerSort" style="max-width:145px;padding:4px 8px;font-size:12px;">
            <option value="newest" ${state.ledgerSort === "newest" ? "selected" : ""}>Latest first</option>
            <option value="oldest" ${state.ledgerSort === "oldest" ? "selected" : ""}>Oldest first</option>
            <option value="amount_desc" ${state.ledgerSort === "amount_desc" ? "selected" : ""}>Largest ₹</option>
            <option value="amount_asc" ${state.ledgerSort === "amount_asc" ? "selected" : ""}>Smallest ₹</option>
          </select>
          ${filtered.length ? `<button class="btn btn-outline btn-sm" id="btnSelAllTxns">${allSel ? "Deselect" : "Select Page"}</button>` : ""}
          ${anyWithChildren ? `<button class="btn btn-ghost btn-sm" id="btnToggleAllTxns">${allExpanded ? "Collapse" : "Expand"}</button>` : ""}
        </div>
      </div>
      <div class="toolbar" style="margin-bottom:0;gap:8px;flex-wrap:wrap;align-items:center;">
        <select id="ledAcc" style="max-width:190px;padding:4px 8px;font-size:12px;">
          <option value="">All Accounts</option>
          ${state.accounts.map((a) => `<option value="${esc(a.account_id)}" ${state.ledgerAccount === a.account_id ? "selected" : ""}>${esc(accMap[a.account_id])}</option>`).join("")}
        </select>
        <select id="ledDir" style="max-width:130px;padding:4px 8px;font-size:12px;">
          <option value="">In &amp; Out</option>
          <option value="debit" ${state.ledgerDir === "debit" ? "selected" : ""}>Money Out</option>
          <option value="credit" ${state.ledgerDir === "credit" ? "selected" : ""}>Money In</option>
        </select>
        <input type="date" id="ledFrom" value="${esc(state.ledgerFrom)}" title="From Date" style="max-width:135px;padding:4px 6px;font-size:12px;" />
        <input type="date" id="ledTo" value="${esc(state.ledgerTo)}" title="To Date" style="max-width:135px;padding:4px 6px;font-size:12px;" />
        <input type="text" id="ledSearch" value="${esc(state.ledgerSearch)}" placeholder="Search desc, UPI, amount..." style="max-width:220px;padding:4px 8px;font-size:12px;margin-left:auto;" />
        <span class="muted" style="font-size:11.5px;margin:0;">${filtered.length} / ${state.txns.length}</span>
        ${hasLedgerFilters ? `<button class="btn btn-ghost btn-sm" id="ledClearFilters">Clear</button>` : ""}
      </div>
      ${state.refHintMap ? `<div class="awareness-banner ok" style="padding:8px 12px;font-size:12px;"><span><strong>Reference Overlay active:</strong> ${esc(state.refHintName)} (${state.refHintCount} hints — read-only)</span><button class="btn btn-ghost btn-sm" id="revClearRef">Remove</button></div>` : ""}
      ${multiLegChains.length ? `
        <div class="card stack" style="padding:10px 14px;background:var(--bg);box-shadow:none;gap:6px;">
          <strong style="font-size:12.5px;">Detected Multi-Leg Transfer Chains (${multiLegChains.length})</strong>
          ${multiLegChains.slice(0, 4).map((ch) => `
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:12px;border-top:1px solid var(--rule);padding-top:6px;">
              <span><strong>${esc(ch.date)}${ch.endDate !== ch.date ? ` → ${esc(ch.endDate)}` : ""}</strong> · <strong class="mono-num">${fmtINR(ch.amount)}</strong> · ${ch.legs.map((l) => `${esc(accMap[l.account_id] || l.account_id)} (${l.direction === "credit" ? "in" : "out"})`).join(" → ")}</span>
              <button class="btn btn-outline btn-sm" data-mark-chain="${esc(ch.legs.map((l) => l.txn_id).join(","))}">Mark All Moved</button>
            </div>`).join("")}
        </div>` : ""}
      ${transferSuggestions.length ? `
        <div class="card stack" style="padding:10px 14px;background:var(--bg);box-shadow:none;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <strong style="font-size:12.5px;">Suggested Moves Between Accounts (${transferSuggestions.length})</strong>
            ${transferSuggestions.length > 5 ? `<button class="btn btn-ghost btn-sm" id="btnToggleXferSug">${state.showAllXferSuggestions ? "Show Less" : `Show All (${transferSuggestions.length})`}</button>` : ""}
          </div>
          ${(state.showAllXferSuggestions ? transferSuggestions : transferSuggestions.slice(0, 5)).map(({ deb, cred }) => `
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:12px;border-top:1px solid var(--rule);padding-top:6px;">
              <span>
                <strong>${esc(deb.date)}</strong> · ${esc(accMap[deb.account_id] || deb.account_id)} → ${esc(accMap[cred.account_id] || cred.account_id)} · <strong class="mono-num">${fmtINR(deb.amount)}</strong>
                <span class="muted">(${esc((deb.raw_description || "").slice(0, 26))} ↔ ${esc((cred.raw_description || "").slice(0, 26))})</span>
              </span>
              <span style="display:flex;gap:4px;">
                <button class="btn btn-outline btn-sm" data-rev-xfer="${esc(deb.txn_id)}|${esc(cred.txn_id)}">Review</button>
                <button class="btn btn-primary btn-sm" data-app-xfer="${esc(deb.txn_id)}|${esc(cred.txn_id)}">Link Moved</button>
                <button class="btn btn-ghost btn-sm" data-rej-xfer="${esc(deb.txn_id)}|${esc(cred.txn_id)}">Reject</button>
                <button class="btn btn-ghost btn-sm" data-not-xfer="${esc(deb.txn_id)}|${esc(cred.txn_id)}">Not Move</button>
              </span>
            </div>`).join("")}
        </div>` : ""}
      ${selCount ? `
        <div class="card" style="padding:10px 14px;background:var(--bg);box-shadow:none;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <strong>${selCount} selected</strong>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button class="btn btn-primary btn-sm" id="btnBulkCategorize">Sort Selected</button>
            <button class="btn btn-outline btn-sm" id="btnBulkIgnore">Mark Moved / Ignored</button>
            <select id="bulkGrpSel" style="max-width:150px;padding:4px 8px;font-size:12px;">
              <option value="">Assign Trip/Group...</option>
              ${state.groups.filter((g) => (g.status || "active") !== "archived").map((g) => `<option value="${esc(g.group_id)}">${esc(g.name)}</option>`).join("")}
            </select>
            <button class="btn btn-outline btn-sm" id="btnBulkGroup">Apply Group</button>
            <button class="btn btn-outline btn-sm" id="btnBulkDelete" style="color:var(--over);border-color:var(--over);">Delete</button>
            <button class="btn btn-ghost btn-sm" id="btnBulkClear">Clear</button>
          </div>
        </div>` : ""}
      <div class="card" style="padding:0;overflow-x:auto;">
        <table>
          <thead><tr><th style="width:30px;"><input type="checkbox" id="chkAllTxns" ${allSel ? "checked" : ""} /></th><th style="width:48px;"></th><th>Date</th><th>Account</th><th>Description / Hint</th><th class="num">Amount</th><th class="num">Balance</th><th>Status</th><th></th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        ${renderPager("ledger", ledgerPage)}
      </div>`;
  } else if (state.financeView === "statements") {
    const sq = state.statementsSearch.trim().toLowerCase();
    const matchDashOwnerAcc = (a) => state.dashOwner === "all" || (a.owner_person || "Self") === state.dashOwner;
    const stmtAccs = balances.filter((a) => matchDashOwnerAcc(a) && (!sq || `${a.name} ${a.owner_person || ""} ${a.provider || ""}`.toLowerCase().includes(sq)));

    // Build unified People & Companies list (all entities with IOU/split history or company kind)
    const perMapByName = new Map();
    state.people.filter((p) => (p.status || "active") !== "archived" && (p.kind === "person" || p.kind === "company" || p.kind === "entity")).forEach((p) => {
      perMapByName.set(p.name.trim().toLowerCase(), p);
    });
    const partyStats = new Map();
    state.splits.forEach((s) => {
      const pname = (s.person || "").trim();
      if (!pname) return;
      const k = pname.toLowerCase();
      if (!partyStats.has(k)) {
        const ent = perMapByName.get(k);
        partyStats.set(k, { name: ent?.name || pname, person_id: ent?.person_id || null, kind: ent?.kind || "person", net: 0, openCount: 0, totalCount: 0, incSum: 0, expSum: 0 });
      }
      const st = partyStats.get(k);
      st.totalCount++;
      if (isIOUOwner(s.owner) && (s.settled_status || "open") !== "settled") {
        st.net = Math.round((st.net + iouSignedAmount(s)) * 100) / 100;
        st.openCount++;
      }
      if (txnMap[s.txn_id]?.type === "income") st.incSum += Number(s.amount || 0);
      else if (s.owner === "self") st.expSum += Number(s.amount || 0);
    });
    // Also surface active user-created companies/entities even before they have splits (skip ent_* catalog institutions)
    state.people.filter((p) => (p.status || "active") !== "archived" && (p.kind === "company" || p.kind === "entity") && !String(p.person_id || "").startsWith("ent_bank_") && !String(p.person_id || "").startsWith("ent_dep_") && !String(p.person_id || "").startsWith("ent_plat_")).forEach((p) => {
      const k = p.name.trim().toLowerCase();
      if (!partyStats.has(k)) {
        partyStats.set(k, { name: p.name, person_id: p.person_id, kind: p.kind || "company", net: 0, openCount: 0, totalCount: 0, incSum: 0, expSum: 0 });
      }
    });
    const parties = [...partyStats.values()]
      .filter((p) => !sq || `${p.name} ${p.kind}`.toLowerCase().includes(sq))
      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || b.totalCount - a.totalCount);

    const groupsList = state.groups.filter((g) => (g.status || "active") !== "archived").map((g) => {
      const gSplits = idx.splitsByGroup.get(g.group_id) || [];
      return {
        group_id: g.group_id,
        name: g.name,
        type: g.type || "trip",
        count: gSplits.length,
        total: gSplits.reduce((a, b) => a + Number(b.amount || 0), 0),
        self: gSplits.filter((s) => s.owner === "self").reduce((a, b) => a + Number(b.amount || 0), 0),
      };
    }).filter((g) => !sq || g.name.toLowerCase().includes(sq)).sort((a, b) => b.total - a.total);

    let subHtml = "";
    if (state.statementsTab === "accounts") {
      subHtml = `
        <div class="card" style="padding:0;overflow-x:auto;">
          <table>
            <thead><tr><th>Account</th><th>Owner</th><th>Checkpoints / Gaps</th><th class="num">Balance</th><th></th></tr></thead>
            <tbody>
              ${stmtAccs.map((a) => {
                const wins = getAccountCheckpointWindows(a.account_id);
                const bad = wins.filter((w) => w.mismatch);
                const verCnt = wins.filter((w) => parseCheckpointProvenance(w.note).kind === "verified").length;
                const unvCnt = wins.filter((w) => parseCheckpointProvenance(w.note).kind === "unverified").length;
                const gaps = computeMissingStatementMonths(state.txns.filter((t) => t.account_id === a.account_id && t.source !== "split_xfer"));
                return `<tr class="clickable" data-open-acc-pb="${esc(a.account_id)}">
                  <td><strong>${esc(a.name)}</strong>${a.type === "cash" && !wins.length ? `<div class="muted" style="font-size:11px;margin:0;">Estimated (no cash checkpoint)</div>` : ""}</td>
                  <td><span class="owner-chip">${esc(getOwnerDisplayLabel(a.owner_person || "Self"))}</span></td>
                  <td>
                    <div style="display:flex;gap:4px;flex-wrap:wrap;">
                      ${verCnt ? `<span class="prov-badge verified">PDF-verified ${verCnt}</span>` : ""}
                      ${unvCnt ? `<span class="prov-badge unverified">Unverified ${unvCnt}</span>` : ""}
                      ${bad.length ? `<span class="tag tag-Urgent">${bad.length} drift</span>` : ""}
                      ${gaps.missing.length ? `<span class="prov-badge gap" title="${esc(gaps.missing.join(", "))}">${gaps.missing.length} missing mo</span>` : (!verCnt && !unvCnt && !wins.length ? `<span class="muted" style="font-size:11.5px;">No check-in</span>` : "")}
                    </div>
                  </td>
                  <td class="num"><strong>${fmtINR(a.balance)}</strong></td>
                  <td style="white-space:nowrap;"><button class="btn btn-outline btn-sm" data-open-acc-pb="${esc(a.account_id)}">Passbook →</button></td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>`;
    } else if (state.statementsTab === "people") {
      subHtml = `
        <div class="card" style="padding:0;overflow-x:auto;">
          <table>
            <thead><tr><th>Person / Company</th><th>Kind</th><th>Activity</th><th class="num">Open Net Balance</th><th></th></tr></thead>
            <tbody>
              ${parties.length === 0 ? `<tr><td colspan="5" class="muted" style="text-align:center;padding:24px;">No people or companies with entries yet.</td></tr>` :
                parties.map((p) => `
                  <tr class="clickable" data-stmt-person-id="${esc(p.person_id || "")}" data-stmt-person-name="${esc(p.name)}">
                    <td><strong>${esc(p.name)}</strong></td>
                    <td><span class="tag tag-Low">${esc(p.kind)}</span></td>
                    <td class="muted">${p.totalCount} rows${p.openCount ? ` · ${p.openCount} open` : ""}${p.incSum ? ` · Inc ${fmtINR(p.incSum)}` : ""}</td>
                    <td class="num" style="font-weight:600;color:${p.net === 0 ? "var(--ink-3)" : (p.net > 0 ? "var(--ok)" : "var(--over)")};">
                      ${p.net === 0 ? "Settled (₹0)" : (p.net > 0 ? `Owes you ${fmtINR(p.net)}` : `You owe ${fmtINR(-p.net)}`)}
                    </td>
                    <td style="white-space:nowrap;">
                      <button class="btn btn-outline btn-sm" data-stmt-person-id="${esc(p.person_id || "")}" data-stmt-person-name="${esc(p.name)}">Statement →</button>
                      ${p.net !== 0 ? `<button class="btn btn-ghost btn-sm" data-settle-person="${esc(p.name)}">Settle</button>` : ""}
                    </td>
                  </tr>`).join("")}
            </tbody>
          </table>
        </div>`;
    } else {
      subHtml = `
        <div style="display:flex;justify-content:flex-end;">
          <button class="btn btn-outline btn-sm" id="btnAddGroup">+ New Trip / Group</button>
        </div>
        <div class="grid-3">
          ${groupsList.length === 0 ? `<div class="card"><p class="muted">No trips or groups yet.</p></div>` :
            groupsList.map((g) => `
              <div class="card stack clickable" data-open-grp="${esc(g.group_id)}" style="gap:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong>${esc(g.name)}</strong>
                  <span class="tag tag-Low">${esc(g.type)}</span>
                </div>
                <div class="mono-num" style="font-size:18px;font-weight:600;">${fmtINR(g.total)}</div>
                <div class="muted" style="font-size:11.5px;margin:0;">${g.count} items · Household share: <strong>${fmtINR(g.self)}</strong></div>
              </div>`).join("")}
        </div>`;
    }

    // All History (Entries) collapsible table — fixes B3 (searches note + raw_description + Date/Account/Group filters!)
    let historyHtml = "";
    if (state.showAllHistory) {
      const eq = state.entrySearch.trim().toLowerCase();
      const eqNum = eq.replace(/[₹,\s]/g, "");
      const catOpts = [...new Set(state.splits.map((s) => s.category).filter(Boolean))].sort();
      const perOpts = [...new Set(state.splits.map((s) => (s.person || "").trim()).filter(Boolean))].sort();
      const splitRows = state.splits.filter((s) => {
        const pt = txnMap[s.txn_id] || {};
        const isXfer = s.owner === "xfer";
        if (state.entryOwnerFilter === "transfer") return isXfer;
        if (isXfer && state.entryOwnerFilter !== "all") return false;
        if (state.entryOwnerFilter === "expense" && ((s.owner !== "self" && s.owner !== "holding_fee") || pt.type === "income")) return false;
        if (state.entryOwnerFilter === "income" && pt.type !== "income") return false;
        if (state.entryOwnerFilter === "iou" && !isIOUOwner(s.owner)) return false;
        if (state.entryCatFilter && s.category !== state.entryCatFilter) return false;
        if (state.entryPersonFilter && (s.person || "").trim() !== state.entryPersonFilter) return false;
        if (state.entryAccountFilter && pt.account_id !== state.entryAccountFilter) return false;
        if (state.entryGroupFilter && s.group_id !== state.entryGroupFilter) return false;
        if (state.entryFrom && (s.date || "") < state.entryFrom) return false;
        if (state.entryTo && (s.date || "") > state.entryTo) return false;
        if (state.dashOwner !== "all") {
          const acc = pt.account_id ? idx.accById.get(pt.account_id) : null;
          if ((acc?.owner_person || "Self") !== state.dashOwner) return false;
        }
        if (eq) {
          const textMatch = `${s.title || ""} ${s.note || ""} ${s.category || ""} ${s.subcategory || ""} ${s.person || ""} ${s.tags || ""} ${pt.raw_description || ""}`.toLowerCase().includes(eq);
          const amtMatch = eqNum && String(s.amount ?? "").includes(eqNum);
          if (!textMatch && !amtMatch) return false;
        }
        return true;
      }).map((s) => {
        const t = txnMap[s.txn_id] || {};
        const isInc = t.type === "income" || (t.direction === "credit" && s.owner === "self");
        const isXfer = s.owner === "xfer";
        const destName = s.target_account_id ? (accMap[s.target_account_id] || s.target_account_id) : "";
        const srcName = accMap[t.account_id] || t.account_id || "—";
        return {
          txn_id: s.txn_id, date: s.date, time: t.time || "",
          title: isXfer && destName ? `Moved: ${t.direction === "debit" ? `${srcName} → ${destName}` : `${destName} → ${srcName}`}` : s.title,
          note: s.note || "",
          meta: [s.need_tier, s.tags, s.tds_amount ? `TDS ${fmtINR(s.tds_amount)}` : ""].filter(Boolean).join(" · "),
          category: isXfer ? "Moved between accounts" : (s.category || (s.owner === "self" ? "Other" : "—")),
          subcategory: s.subcategory || "",
          badgeCls: isXfer ? "ignored" : isInc ? "income" : (s.owner || "self"),
          badgeLabel: uiOwnerLabel(s.owner, t.type),
          person: s.person || "",
          account: t.type === "iou_paid_by_other" ? "Paid by Other" : (isXfer && destName ? `${srcName} → ${destName}` : srcName),
          amount: Number(s.amount || 0),
          isInc,
        };
      });
      const transferRows = [];
      if ((state.entryOwnerFilter === "all" || state.entryOwnerFilter === "transfer") && !state.entryCatFilter && !state.entryPersonFilter && !state.entryGroupFilter) {
        const xferTxns = state.txns.filter((t) => (t.type === "transfer" || t.type === "investment_purchase" || t.type === "cc_payment") && t.source !== "split_xfer");
        const seenXfer = new Set();
        xferTxns.forEach((t) => {
          if (seenXfer.has(t.txn_id)) return;
          const peer = t.transfer_ref ? txnMap[t.transfer_ref] : null;
          seenXfer.add(t.txn_id);
          if (peer) seenXfer.add(peer.txn_id);
          const deb = t.direction === "debit" ? t : peer;
          const cred = t.direction === "credit" ? t : peer;
          const lead = deb || t;
          if (state.entryAccountFilter && deb?.account_id !== state.entryAccountFilter && cred?.account_id !== state.entryAccountFilter) return;
          if (state.entryFrom && (lead.date || "") < state.entryFrom) return;
          if (state.entryTo && (lead.date || "") > state.entryTo) return;
          if (state.dashOwner !== "all") {
            const dAcc = deb?.account_id ? idx.accById.get(deb.account_id) : null;
            const cAcc = cred?.account_id ? idx.accById.get(cred.account_id) : null;
            if ((dAcc?.owner_person || "Self") !== state.dashOwner && (cAcc?.owner_person || "Self") !== state.dashOwner) return;
          }
          const fromName = deb ? (accMap[deb.account_id] || deb.account_id) : "?";
          const toName = cred ? (accMap[cred.account_id] || cred.account_id) : "?";
          const typeTitle = t.type === "cc_payment" ? "Card payment" : t.type === "investment_purchase" ? "Investment" : "Moved";
          const rowTitle = `${typeTitle}: ${fromName} → ${toName}`;
          if (eq) {
            const textMatch = `${rowTitle} ${lead.raw_description || ""}`.toLowerCase().includes(eq);
            const amtMatch = eqNum && String(t.amount ?? "").includes(eqNum);
            if (!textMatch && !amtMatch) return;
          }
          transferRows.push({
            kind: "transfer",
            txn_id: lead.txn_id, date: lead.date, time: lead.time || "",
            title: rowTitle,
            note: lead.raw_description || "",
            meta: peer ? "Linked" : "Single-sided",
            category: t.type === "cc_payment" ? "Card Bill Payment" : t.type === "investment_purchase" ? "Investment Purchase" : "Moved between accounts",
            subcategory: peer ? "Linked" : "Single-sided",
            badgeCls: "ignored",
            badgeLabel: t.type === "cc_payment" ? "Card payment" : t.type === "investment_purchase" ? "Investment" : "Moved",
            person: "",
            account: `${fromName} → ${toName}`,
            amount: Number(t.amount || 0),
            isInc: false,
          });
        });
      }
      const entries = [...splitRows, ...transferRows].sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.time || "").localeCompare(a.time || ""));
      const entTotal = entries.filter((e) => e.kind !== "transfer" || state.entryOwnerFilter === "transfer").reduce((sum, s) => sum + s.amount, 0);
      const entriesPage = paginateRows("entries", entries);
      historyHtml = `
        <div class="stack" style="gap:8px;margin-top:8px;">
          <div class="toolbar" style="margin-bottom:0;flex-wrap:wrap;gap:6px;">
            ${[["all", "All"], ["expense", "Expenses"], ["income", "Income"], ["iou", "Balance items"], ["transfer", "Moved"]].map(([v, l]) =>
              `<button class="chip ${state.entryOwnerFilter === v ? "active" : ""}" data-eown="${v}">${l}</button>`
            ).join("")}
            <select id="entCat" style="max-width:150px;padding:4px 8px;font-size:12px;"><option value="">All Categories</option>${catOpts.map((c) => `<option value="${esc(c)}" ${state.entryCatFilter === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
            <select id="entPer" style="max-width:150px;padding:4px 8px;font-size:12px;"><option value="">All People</option>${perOpts.map((p) => `<option value="${esc(p)}" ${state.entryPersonFilter === p ? "selected" : ""}>${esc(p)}</option>`).join("")}</select>
            <select id="entAcc" style="max-width:155px;padding:4px 8px;font-size:12px;"><option value="">All Accounts</option>${state.accounts.map((a) => `<option value="${esc(a.account_id)}" ${state.entryAccountFilter === a.account_id ? "selected" : ""}>${esc(accMap[a.account_id])}</option>`).join("")}</select>
            <select id="entGrp" style="max-width:140px;padding:4px 8px;font-size:12px;"><option value="">All Groups</option>${state.groups.map((g) => `<option value="${esc(g.group_id)}" ${state.entryGroupFilter === g.group_id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select>
            <input type="date" id="entFrom" value="${esc(state.entryFrom)}" style="max-width:130px;padding:4px 6px;font-size:12px;" />
            <input type="date" id="entTo" value="${esc(state.entryTo)}" style="max-width:130px;padding:4px 6px;font-size:12px;" />
            <input type="text" id="entSearch" value="${esc(state.entrySearch)}" placeholder="Search title, note, amount..." style="max-width:200px;padding:4px 8px;font-size:12px;margin-left:auto;" />
          </div>
          <div class="muted" style="font-size:11.5px;margin:0;">${entries.length} entr${entries.length === 1 ? "y" : "ies"} · Total <strong class="mono-num">${fmtINR(entTotal)}</strong>${state.entryOwnerFilter === "all" && transferRows.length ? " (moves excluded from total)" : ""}</div>
          <div class="card" style="padding:0;overflow-x:auto;">
            <table>
              <thead><tr><th>Date</th><th>Title / Note</th><th>Category</th><th>Role / Party</th><th>Account</th><th class="num">Amount</th></tr></thead>
              <tbody>
                ${entriesPage.pageItems.length === 0 ? `<tr><td colspan="6" class="muted" style="text-align:center;padding:24px;">No matching entries.</td></tr>` :
                  entriesPage.pageItems.map((s) => `
                    <tr class="clickable" data-split-txn="${esc(s.txn_id)}">
                      <td style="white-space:nowrap;">${esc(s.date)}</td>
                      <td><strong>${esc(s.title)}</strong>${s.note ? `<div class="muted" style="font-size:11px;margin:0;">${esc(s.note)}</div>` : ""}${s.meta ? `<div class="muted" style="font-size:10.5px;margin:0;">${esc(s.meta)}</div>` : ""}</td>
                      <td>${esc(s.category)}${s.subcategory ? `<div class="muted" style="font-size:10.5px;margin:0;">${esc(s.subcategory)}</div>` : ""}</td>
                      <td><span class="tag tag-${esc(s.badgeCls)}">${esc(s.badgeLabel)}</span>${s.person ? ` ${esc(s.person)}` : ""}</td>
                      <td class="muted" style="white-space:nowrap;">${esc(s.account)}</td>
                      <td class="num">${s.isInc ? "+" : ""}${fmtINR(s.amount)}</td>
                    </tr>`).join("")}
              </tbody>
            </table>
            ${renderPager("entries", entriesPage)}
          </div>
        </div>`;
    }

    const renderInlineStatementDetail = () => {
      const det = state.stmtDetail;
      const opts = state.stmtOpts;
      if (det.kind === "account") {
        const acc = state.accounts.find((a) => a.account_id === det.id);
        if (!acc) { state.stmtDetail = null; return ""; }
        const allAccTxns = state.txns.filter((t) => t.account_id === acc.account_id && t.type !== "iou_paid_by_other");
        const cps = state.checkpoints.filter((c) => c.account_id === acc.account_id).slice().sort((a, b) => (a.as_of_date || "").localeCompare(b.as_of_date || ""));
        const chrono = allAccTxns.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || ""));
        let startBal = Number(acc.opening_balance || 0);
        if (cps.length) {
          const cp0 = cps[0];
          const preNet = chrono.filter((t) => (t.date || "") <= cp0.as_of_date).reduce((s, t) => s + (t.direction === "credit" ? 1 : -1) * Number(t.amount || 0), 0);
          startBal = Math.round((Number(cp0.recorded_balance || 0) - preNet) * 100) / 100;
        }
        let run = startBal;
        const timeline = [];
        const cpByDate = new Map();
        cps.forEach((c) => { if (!cpByDate.has(c.as_of_date)) cpByDate.set(c.as_of_date, []); cpByDate.get(c.as_of_date).push(c); });
        const allDates = [...new Set([...chrono.map((t) => t.date || ""), ...cps.map((c) => c.as_of_date || "")])].filter(Boolean).sort();
        const txByDate = new Map();
        chrono.forEach((t) => { if (!txByDate.has(t.date || "")) txByDate.set(t.date || "", []); txByDate.get(t.date || "").push(t); });
        allDates.forEach((dt) => {
          (txByDate.get(dt) || []).forEach((t) => {
            const signed = (t.direction === "credit" ? 1 : -1) * Number(t.amount || 0);
            run = Math.round((run + signed) * 100) / 100;
            timeline.push({ kind: "txn", date: t.date, txn: t, signed, running: run });
          });
          (cpByDate.get(dt) || []).forEach((cp) => {
            timeline.push({ kind: "cp", date: cp.as_of_date, recorded: Number(cp.recorded_balance || 0), calc: run, note: cp.note || "", prov: parseCheckpointProvenance(cp.note) });
          });
        });
        const q = (opts.search || "").trim().toLowerCase();
        const qNum = q.replace(/[₹,\s]/g, "");
        const visible = timeline.filter((it) => {
          if (opts.fromDate && it.date < opts.fromDate) return false;
          if (opts.toDate && it.date > opts.toDate) return false;
          if (!q) return true;
          if (it.kind === "cp") return `${it.note} ${it.prov.label} ${it.date}`.toLowerCase().includes(q);
          return `${it.txn.raw_description || ""} ${it.txn.merchant || ""} ${it.date}`.toLowerCase().includes(q) || (qNum && String(it.txn.amount ?? "").includes(qNum));
        });
        const display = opts.newestFirst ? visible.slice().reverse() : visible;
        const gaps = computeMissingStatementMonths(allAccTxns);
        window.__activeInlineStmtCsv = () => [
          ["date", "kind", "description", "status", "change", "balance"].join(","),
          ...timeline.map((it) => it.kind === "cp"
            ? [it.date, "checkpoint", `"${`${it.prov.label} ${it.note}`.replace(/"/g, '""')}"`, "checkpoint", "", it.recorded].join(",")
            : [it.date, it.txn.direction, `"${String(it.txn.raw_description || "").replace(/"/g, '""')}"`, it.txn.reconcile_status, it.signed, it.running].join(",")),
        ];
        window.__activeInlineStmtName = `passbook-${(acc.name || acc.account_id).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${todayISO()}.csv`;
        return `
          <div class="stack" style="gap:10px;">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" id="isBack">← Back to Accounts</button>
              <h2 style="font-size:20px;">${esc(formatAccountWithOwner(acc, state.people))}</h2>
              <div style="display:flex;gap:6px;margin-left:auto;">
                <button type="button" class="btn btn-outline btn-sm" data-chk-acc="${esc(acc.account_id)}">Check-in</button>
                <button type="button" class="btn btn-outline btn-sm" id="isExportCsv">Export CSV</button>
              </div>
            </div>
            <div class="strip stmt-kpi-strip">
              <div class="stat-card"><b>${fmtINR(run)}</b><span>Ending Balance</span></div>
              <div class="stat-card"><b>${allAccTxns.length}</b><span>Transactions</span></div>
              <div class="stat-card"><b>${cps.length}</b><span>Checkpoints</span></div>
              <div class="stat-card"><b style="color:${gaps.missing.length ? "var(--soon)" : "var(--ink)"};">${gaps.missing.length}</b><span>Missing Months</span></div>
            </div>
            ${gaps.missing.length ? `<div class="muted" style="font-size:11.5px;margin:0;">Missing months: <code>${esc(gaps.missing.slice(0, 12).join(", "))}${gaps.missing.length > 12 ? ` +${gaps.missing.length - 12} more` : ""}</code></div>` : ""}
            <div class="toolbar" style="margin-bottom:0;gap:6px;flex-wrap:wrap;">
              <input type="date" id="isFrom" value="${esc(opts.fromDate)}" style="max-width:135px;padding:4px 6px;font-size:12px;" />
              <input type="date" id="isTo" value="${esc(opts.toDate)}" style="max-width:135px;padding:4px 6px;font-size:12px;" />
              <input type="text" id="isSearch" value="${esc(opts.search)}" placeholder="Search description, amount, checkpoint..." style="max-width:250px;padding:4px 8px;font-size:12px;" />
              <button type="button" class="chip ${opts.newestFirst ? "active" : ""}" id="isOrder">${opts.newestFirst ? "Newest First" : "Oldest First"}</button>
              ${(opts.fromDate || opts.toDate || opts.search) ? `<button type="button" class="btn btn-ghost btn-sm" id="isClear">Clear</button>` : ""}
            </div>
            <div class="card" style="padding:0;overflow-x:auto;">
              <table>
                <thead><tr><th>Date</th><th>Description</th><th>Status</th><th class="num">Change</th><th class="num">Balance</th></tr></thead>
                <tbody>
                  ${display.length === 0 ? `<tr><td colspan="5" class="muted" style="text-align:center;padding:24px;">No passbook entries.</td></tr>` :
                    display.slice(0, 500).map((it) => {
                      if (it.kind === "cp") {
                        const diff = Math.round((it.recorded - it.calc) * 100) / 100;
                        return `<tr class="cp-marker-row">
                          <td style="white-space:nowrap;"><strong>${esc(it.date)}</strong></td>
                          <td><span class="prov-badge ${it.prov.kind}">${esc(it.prov.label)}</span> ${esc(it.note || "Checkpoint")}</td>
                          <td>${Math.abs(diff) < 1 ? `<span class="tag tag-Medium">Exact</span>` : `<span class="tag tag-Urgent">Drift ${diff >= 0 ? "+" : "−"}${fmtINR(Math.abs(diff))}</span>`}</td>
                          <td class="num muted">—</td>
                          <td class="num"><strong>${fmtINR(it.recorded)}</strong></td>
                        </tr>`;
                      }
                      const t = it.txn;
                      return `<tr class="clickable" data-split-txn="${esc(t.txn_id)}">
                        <td style="white-space:nowrap;">${esc(it.date)}</td>
                        <td><strong>${esc(t.merchant || t.raw_description || "—")}</strong>${t.merchant && t.raw_description ? `<div class="muted" style="font-size:11px;margin:0;">${esc(t.raw_description.slice(0, 90))}</div>` : ""}</td>
                        <td style="white-space:nowrap;"><span class="tag tag-${esc(t.reconcile_status || "unsplit")}">${esc(fmtStatusLabel(t.reconcile_status, t.type))}</span></td>
                        <td class="num">${it.signed >= 0 ? "+" : "−"}${fmtINR(Math.abs(it.signed))}</td>
                        <td class="num"><strong>${fmtINR(it.running)}</strong></td>
                      </tr>`;
                    }).join("")}
                </tbody>
              </table>
              ${display.length > 500 ? `<div class="muted" style="padding:8px 12px;font-size:11.5px;">Showing first 500 of ${display.length} rows — narrow by date/search or Export CSV.</div>` : ""}
            </div>
          </div>`;
      }
      if (det.kind === "trip") {
        const grp = state.groups.find((g) => g.group_id === det.id);
        if (!grp) { state.stmtDetail = null; return ""; }
        const gSplits = state.splits.filter((s) => s.group_id === grp.group_id).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
        const total = gSplits.reduce((s, x) => s + Number(x.amount || 0), 0);
        const selfSum = gSplits.filter((s) => s.owner === "self").reduce((s, x) => s + Number(x.amount || 0), 0);
        const byPerson = new Map();
        gSplits.forEach((s) => {
          const label = s.owner === "self" ? "Household (our share)" : (s.person || uiOwnerLabel(s.owner));
          const cur = byPerson.get(label) || { count: 0, total: 0 };
          cur.count++; cur.total = Math.round((cur.total + Number(s.amount || 0)) * 100) / 100;
          byPerson.set(label, cur);
        });
        window.__activeInlineStmtCsv = () => [
          ["date", "title", "note", "role", "person", "amount"].join(","),
          ...gSplits.map((s) => [s.date, `"${String(s.title || "").replace(/"/g, '""')}"`, `"${String(s.note || "").replace(/"/g, '""')}"`, uiOwnerLabel(s.owner), `"${s.person || ""}"`, s.amount].join(",")),
        ];
        window.__activeInlineStmtName = `trip-${grp.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${todayISO()}.csv`;
        return `
          <div class="stack" style="gap:10px;">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" id="isBack">← Back to Trips &amp; Events</button>
              <h2 style="font-size:20px;">${esc(grp.name)}</h2>
              <button type="button" class="btn btn-outline btn-sm" id="isExportCsv" style="margin-left:auto;">Export CSV</button>
            </div>
            <div class="strip">
              <div class="stat-card"><b>${fmtINR(total)}</b><span>Total Trip / Event</span></div>
              <div class="stat-card"><b>${fmtINR(selfSum)}</b><span>Household Share</span></div>
              <div class="stat-card"><b>${gSplits.length}</b><span>Items</span></div>
            </div>
            <div class="card stack" style="padding:10px 14px;gap:6px;">
              <strong style="font-size:12.5px;">Per-Person Share Breakdown</strong>
              ${[...byPerson.entries()].map(([who, info]) => `
                <div style="display:flex;justify-content:space-between;font-size:12.5px;border-top:1px solid var(--rule);padding-top:4px;">
                  <span>${esc(who)} <span class="muted">(${info.count})</span></span>
                  <strong class="mono-num">${fmtINR(info.total)}</strong>
                </div>`).join("")}
            </div>
            <div class="card" style="padding:0;overflow-x:auto;">
              <table>
                <thead><tr><th>Date</th><th>Account</th><th>Description / Note</th><th>Share</th><th class="num">Amount</th></tr></thead>
                <tbody>
                  ${gSplits.map((s) => {
                    const t = txnMap[s.txn_id];
                    return `<tr class="clickable" data-split-txn="${esc(s.txn_id)}">
                      <td style="white-space:nowrap;">${esc(s.date)}</td>
                      <td class="muted" style="white-space:nowrap;">${t?.account_id ? esc(accMap[t.account_id] || t.account_id) : "—"}</td>
                      <td><strong>${esc(s.title)}</strong>${s.note ? `<div class="muted" style="font-size:11px;margin:0;">${esc(s.note)}</div>` : ""}</td>
                      <td style="white-space:nowrap;"><span class="tag tag-${esc(s.owner || "self")}">${esc(uiOwnerLabel(s.owner))}</span>${s.person ? ` ${esc(s.person)}` : ""}</td>
                      <td class="num"><strong>${fmtINR(s.amount)}</strong></td>
                    </tr>`;
                  }).join("")}
                </tbody>
              </table>
            </div>
          </div>`;
      }
      // Person / Company running-balance statement (full-width!)
      const name = det.name;
      const { rows, finalBalance, totalPlus, totalMinus } = buildEntityStatementRows(name, opts);
      const displayRows = opts.newestFirst ? rows.slice().reverse() : rows;
      const balLabel = finalBalance === 0 ? "Settled (₹0)" : (finalBalance > 0 ? `Owes us ${fmtINR(finalBalance)}` : `We owe ${fmtINR(-finalBalance)}`);
      window.__activeInlineStmtCsv = () => [
        ["date", "account", "title", "note", "role", "settled", "change_signed", "running_balance"].join(","),
        ...rows.map((r) => [r.date, `"${String(r.account).replace(/"/g, '""')}"`, `"${String(r.title).replace(/"/g, '""')}"`, `"${String(r.note).replace(/"/g, '""')}"`, r.roleLabel, r.settled ? "settled" : "open", r.isIOU ? r.delta : 0, r.running].join(",")),
      ];
      window.__activeInlineStmtName = `statement-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${todayISO()}.csv`;
      return `
        <div class="stack" style="gap:10px;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm" id="isBack">← Back to People &amp; Companies</button>
            <h2 style="font-size:20px;">${esc(name)}</h2>
            <div style="display:flex;gap:6px;margin-left:auto;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm" id="isLogCash">+ Log Cash Entry</button>
              ${finalBalance !== 0 ? `<button type="button" class="btn btn-outline btn-sm" data-settle-person="${esc(name)}">Settle Up</button>` : ""}
              ${det.id ? `<button type="button" class="btn btn-ghost btn-sm" data-is-profile="${esc(det.id)}">Profile</button>` : ""}
              <button type="button" class="btn btn-outline btn-sm" id="isExportCsv">Export CSV</button>
            </div>
          </div>
          <div class="strip stmt-kpi-strip">
            <div class="stat-card"><b>${fmtINR(Math.abs(finalBalance))}</b><span>${esc(balLabel)}</span></div>
            <div class="stat-card"><b>+${fmtINR(totalPlus)}</b><span>Total + (Lent / Paid back)</span></div>
            <div class="stat-card"><b>−${fmtINR(totalMinus)}</b><span>Total − (Borrowed / Got back)</span></div>
            <div class="stat-card"><b>${rows.length}</b><span>Rows</span></div>
          </div>
          <div class="toolbar" style="margin-bottom:0;gap:6px;flex-wrap:wrap;">
            <button type="button" class="chip ${opts.iouOnly ? "active" : ""}" id="isIouOnly">Balance items</button>
            <button type="button" class="chip ${!opts.iouOnly ? "active" : ""}" id="isAllSplits">All history</button>
            <button type="button" class="chip ${opts.includeSettled ? "active" : ""}" id="isIncSettled">Include Settled</button>
            <button type="button" class="chip ${opts.newestFirst ? "active" : ""}" id="isOrder">${opts.newestFirst ? "Newest First" : "Oldest First"}</button>
            <input type="date" id="isFrom" value="${esc(opts.fromDate)}" style="max-width:135px;padding:4px 6px;font-size:12px;" />
            <input type="date" id="isTo" value="${esc(opts.toDate)}" style="max-width:135px;padding:4px 6px;font-size:12px;" />
            <input type="text" id="isSearch" value="${esc(opts.search)}" placeholder="Search title, note, amount..." style="max-width:220px;padding:4px 8px;font-size:12px;" />
            ${(opts.fromDate || opts.toDate || opts.search) ? `<button type="button" class="btn btn-ghost btn-sm" id="isClear">Clear</button>` : ""}
          </div>
          <div class="card" style="padding:0;overflow-x:auto;">
            <table>
              <thead><tr><th>Date</th><th>Account</th><th>Description / Note</th><th>Role</th><th class="num">Change</th><th class="num">Running Bal</th></tr></thead>
              <tbody>
                ${displayRows.length === 0 ? `<tr><td colspan="6" class="muted" style="text-align:center;padding:24px;">No matching entries for ${esc(name)}.</td></tr>` :
                  displayRows.map((r) => {
                    const chgStr = !r.isIOU ? `<span class="muted">${fmtINR(r.amount)}</span>` : (r.delta >= 0 ? `+${fmtINR(r.delta)}` : `−${fmtINR(-r.delta)}`);
                    const rbStr = r.running === 0 ? fmtINR(0) : (r.running > 0 ? `+${fmtINR(r.running)}` : `−${fmtINR(-r.running)}`);
                    return `<tr class="clickable" data-split-txn="${esc(r.txn_id)}">
                      <td style="white-space:nowrap;">${esc(r.date)}</td>
                      <td class="muted" style="white-space:nowrap;">${esc(r.account)}</td>
                      <td><strong>${esc(r.title)}</strong>${r.note ? `<div class="muted" style="font-size:11px;margin:0;">${esc(r.note)}</div>` : ""}</td>
                      <td style="white-space:nowrap;"><span class="tag tag-${esc(r.owner || "Low")}">${esc(r.roleLabel)}</span>${r.settled ? `<span class="tag tag-Low" style="margin-left:3px;">settled</span>` : ""}</td>
                      <td class="num">${chgStr}</td>
                      <td class="num"><strong>${rbStr}</strong></td>
                    </tr>`;
                  }).join("")}
              </tbody>
            </table>
          </div>
          <div class="muted" style="font-size:11.5px;margin:0;"><strong>+</strong> means ${esc(name)} owes us (or we paid back). <strong>−</strong> means we owe ${esc(name)} (or they paid back). Click any row to edit.</div>
        </div>`;
    };

    bodyHtml = state.stmtDetail
      ? renderInlineStatementDetail()
      : `
      <div class="stack" style="gap:10px;">
        <div class="toolbar" style="margin-bottom:0;gap:6px;flex-wrap:wrap;">
          <button class="chip ${state.statementsTab === "accounts" ? "active" : ""}" data-stab="accounts">Accounts (${stmtAccs.length})</button>
          <button class="chip ${state.statementsTab === "people" ? "active" : ""}" data-stab="people">People &amp; Companies (${parties.length})</button>
          <button class="chip ${state.statementsTab === "trips" ? "active" : ""}" data-stab="trips">Trips &amp; Events (${groupsList.length})</button>
          <input type="text" id="stmtSearch" value="${esc(state.statementsSearch)}" placeholder="Filter list..." style="max-width:190px;padding:4px 8px;font-size:12px;margin-left:auto;" />
          <button class="btn btn-outline btn-sm" id="btnToggleHistory">${state.showAllHistory ? "Hide All History" : `All History (${state.splits.length})`}</button>
        </div>
        ${subHtml}
        ${historyHtml}
      </div>`;
  } else if (state.financeView === "insights") {
    const itabHtml = state.insightsTab === "matrix"
      ? renderPortfolioMatrix(balances)
      : state.insightsTab === "forecast"
        ? renderCashFlowForecast(balances)
        : renderFinanceReports();
    bodyHtml = `
      <div class="stack" style="gap:10px;">
        <div class="toolbar" style="margin-bottom:0;gap:6px;">
          <button class="chip ${state.insightsTab === "spend" ? "active" : ""}" data-itab="spend">Spending &amp; Income</button>
          <button class="chip ${state.insightsTab === "matrix" ? "active" : ""}" data-itab="matrix">Portfolio Matrix</button>
          <button class="chip ${state.insightsTab === "forecast" ? "active" : ""}" data-itab="forecast">Cash-Flow Forecast</button>
        </div>
        ${itabHtml}
      </div>`;
  } else if (state.financeView === "accounts") {
    bodyHtml = renderAccountsSection(balances);
  } else if (state.financeView === "setup") {
    bodyHtml = renderSetupSection();
  } else {
    // Overview (3-row Mercury + Kubera executive layout; Goals sits inside Full Breakdown)
    bodyHtml = renderFinanceDashboard(balances) + (state.overviewShowFullBreakdown ? (state.goals.length ? `
      <div class="card stack" style="gap:8px;margin-top:12px;">
        <h3 style="font-size:15px;">Goals &amp; Buffers (${state.goals.length})</h3>
        ${renderGoalsSection(balances)}
      </div>` : `<div style="display:flex;justify-content:flex-end;margin-top:8px;"><button class="btn btn-ghost btn-sm" id="btnAddGoal">+ Track a Goal</button></div>`) : "");
  }

  root.innerHTML = `
    <div class="stack" style="gap:12px;">
      <div class="toolbar finance-nav-bar">
        <button class="chip ${state.financeView === "overview" ? "active" : ""}" data-fview="overview">Overview</button>
        <button class="chip ${state.financeView === "review" ? "active" : ""}" data-fview="review">Review Queue${unsplitCount ? ` (${unsplitCount})` : ""}</button>
        <button class="chip ${state.financeView === "statements" ? "active" : ""}" data-fview="statements">Statements</button>
        <button class="chip ${state.financeView === "insights" ? "active" : ""}" data-fview="insights">Insights</button>
        <button class="chip ${state.financeView === "accounts" ? "active" : ""}" data-fview="accounts">Accounts &amp; Check-ins (${balances.length})</button>
        <button class="chip ${state.financeView === "setup" ? "active" : ""}" data-fview="setup">Setup</button>
        ${owners.length > 1 ? `
          <div class="owner-pill-group" title="Filter by account owner">
            <button class="pill ${state.dashOwner === "all" ? "on" : ""}" data-downer="all">All</button>
            ${owners.map((o) => `<button class="pill ${state.dashOwner === o ? "on" : ""}" data-downer="${esc(o)}">${esc(getOwnerDisplayLabel(o))}</button>`).join("")}
          </div>` : ""}
      </div>
      ${driftAlerts.length ? `
        <div class="awareness-banner warn" style="padding:8px 14px;font-size:12.5px;">
          <span><strong>Check-ins needing attention:</strong> ${driftAlerts.map((d) => `${esc(accMap[d.acc.account_id] || d.acc.name)} (${d.bad.length} window${d.bad.length > 1 ? "s" : ""})`).join(" · ")}</span>
        </div>` : ""}

      ${bodyHtml}
    </div>
  `;

  root.querySelectorAll("[data-fview]").forEach((b) => { b.onclick = () => { state.financeView = b.dataset.fview; if (state.financeView !== "statements") state.stmtDetail = null; render(); }; });
  if ($("ovToggleBreakdown")) $("ovToggleBreakdown").onclick = () => { state.overviewShowFullBreakdown = !state.overviewShowFullBreakdown; render(); };
  if ($("ovJumpMatrix2")) $("ovJumpMatrix2").onclick = () => { state.financeView = "insights"; state.insightsTab = "matrix"; render(); };
  if ($("isBack")) $("isBack").onclick = () => { state.stmtDetail = null; render(); };
  if ($("isOrder")) $("isOrder").onclick = () => { state.stmtOpts.newestFirst = !state.stmtOpts.newestFirst; render(); };
  if ($("isIouOnly")) $("isIouOnly").onclick = () => { state.stmtOpts.iouOnly = true; render(); };
  if ($("isAllSplits")) $("isAllSplits").onclick = () => { state.stmtOpts.iouOnly = false; render(); };
  if ($("isIncSettled")) $("isIncSettled").onclick = () => { state.stmtOpts.includeSettled = !state.stmtOpts.includeSettled; render(); };
  if ($("isFrom")) $("isFrom").onchange = (e) => { state.stmtOpts.fromDate = e.target.value; render(); };
  if ($("isTo")) $("isTo").onchange = (e) => { state.stmtOpts.toDate = e.target.value; render(); };
  if ($("isSearch")) $("isSearch").oninput = (e) => {
    state.stmtOpts.search = e.target.value;
    const pos = e.target.selectionStart ?? state.stmtOpts.search.length;
    render();
    setTimeout(() => { const el = $("isSearch"); if (el) { el.focus(); el.setSelectionRange(pos, pos); } }, 0);
  };
  if ($("isClear")) $("isClear").onclick = () => { state.stmtOpts.fromDate = ""; state.stmtOpts.toDate = ""; state.stmtOpts.search = ""; render(); };
  if ($("isLogCash")) $("isLogCash").onclick = () => { if (state.stmtDetail?.name) openCashRepaymentDrawer(state.stmtDetail.name); };
  root.querySelectorAll("[data-is-profile]").forEach((b) => { b.onclick = () => openPersonDetailDrawer(b.dataset.isProfile); });
  if ($("isExportCsv")) $("isExportCsv").onclick = () => {
    const lines = typeof window.__activeInlineStmtCsv === "function" ? window.__activeInlineStmtCsv() : [];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = window.__activeInlineStmtName || `statement-${todayISO()}.csv`;
    a.click();
  };
  root.querySelectorAll("[data-quick-moved]").forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const id = b.dataset.quickMoved;
      const orig = state.txns.find((t) => t.txn_id === id);
      if (!orig) return;
      await state.adapter.updateBankTransaction(id, { reconcile_status: "ignored", type: "transfer" });
      toast("Marked as Moved between accounts", {
        onUndo: async () => {
          await state.adapter.updateBankTransaction(id, { reconcile_status: orig.reconcile_status || "unsplit", type: orig.type || "expense" });
          await loadAll();
        },
      });
      await loadAll();
    };
  });
  root.querySelectorAll("[data-rmode]").forEach((b) => {
    b.onclick = () => {
      state.reviewMode = b.dataset.rmode;
      state.ledgerGroupBy = state.reviewMode === "grouped" ? (state.ledgerGroupBy || "desc_amt") : "";
      state.pages.ledger = 1;
      render();
    };
  });
  root.querySelectorAll("[data-stab]").forEach((b) => { b.onclick = () => { state.statementsTab = b.dataset.stab; render(); }; });
  root.querySelectorAll("[data-itab]").forEach((b) => { b.onclick = () => { state.insightsTab = b.dataset.itab; render(); }; });
  if ($("stmtSearch")) $("stmtSearch").oninput = (e) => { state.statementsSearch = e.target.value; render(); };
  if ($("btnToggleHistory")) $("btnToggleHistory").onclick = () => { state.showAllHistory = !state.showAllHistory; render(); };
  if ($("btnJumpMatrix")) $("btnJumpMatrix").onclick = () => { state.financeView = "insights"; state.insightsTab = "matrix"; render(); };
  if ($("ovJumpMatrix")) $("ovJumpMatrix").onclick = () => { state.financeView = "insights"; state.insightsTab = "matrix"; render(); };
  root.querySelectorAll("[data-ov-jump-people]").forEach((b) => { b.onclick = () => { state.financeView = "statements"; state.statementsTab = "people"; render(); }; });
  root.querySelectorAll("[data-ov-stmt]").forEach((el) => {
    el.onclick = () => {
      const pName = el.dataset.ovStmt;
      const ent = state.people.find((p) => p.name.trim().toLowerCase() === pName.trim().toLowerCase());
      state.financeView = "statements";
      state.statementsTab = "people";
      state.stmtOpts = { iouOnly: true, includeSettled: true, newestFirst: true, fromDate: "", toDate: "", search: "" };
      state.stmtDetail = { kind: "person", id: ent?.person_id || null, name: pName };
      render();
    };
  });
  root.querySelectorAll("[data-open-acc-pb]").forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      state.financeView = "statements";
      state.statementsTab = "accounts";
      state.stmtOpts = { ...state.stmtOpts, fromDate: "", toDate: "", search: "", newestFirst: true };
      state.stmtDetail = { kind: "account", id: el.dataset.openAccPb, name: "" };
      render();
    };
  });
  root.querySelectorAll("[data-open-grp]").forEach((el) => {
    el.onclick = () => {
      state.financeView = "statements";
      state.statementsTab = "trips";
      state.stmtDetail = { kind: "trip", id: el.dataset.openGrp, name: "" };
      render();
    };
  });
  root.querySelectorAll("[data-stmt-person-name]").forEach((el) => {
    el.onclick = (e) => {
      if (e.target.closest("[data-settle-person]")) return;
      e.stopPropagation();
      state.financeView = "statements";
      state.statementsTab = "people";
      state.stmtOpts = { iouOnly: true, includeSettled: true, newestFirst: true, fromDate: "", toDate: "", search: "" };
      state.stmtDetail = { kind: "person", id: el.dataset.stmtPersonId || null, name: el.dataset.stmtPersonName };
      render();
    };
  });
  root.querySelectorAll("[data-mat-cell]").forEach((td) => {
    td.onclick = () => openMatrixCellDrawer(td.dataset.matCell);
  });
  root.querySelectorAll("[data-matmode]").forEach((b) => { b.onclick = () => { state.matrixMode = b.dataset.matmode; render(); }; });
  if ($("matOwnerFilt")) $("matOwnerFilt").onchange = (e) => { state.matrixOwnerFilter = e.target.value; render(); };
  if ($("matExportCsv")) $("matExportCsv").onclick = () => {
    const map = window.__matrixCellMap || new Map();
    const lines = [["row", "col", "items", "total"].join(","), ...[...map.entries()].map(([k, v]) => {
      const [rk, ck] = k.split("|||");
      return [`"${rk.replace(/"/g, '""')}"`, `"${ck.replace(/"/g, '""')}"`, v.accs.length, Math.round(v.sum * 100) / 100].join(",");
    })];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `portfolio-matrix-${todayISO()}.csv`;
    a.click();
  };
  if ($("btnAutoAtmRule")) $("btnAutoAtmRule").onclick = async () => {
    const cashAcc = state.accounts.find((a) => a.account_id === "acc_cash" || a.type === "cash");
    const pendingAtms = state.txns.filter((t) => t.reconcile_status === "unsplit" && t.direction === "debit" && t.account_id !== cashAcc?.account_id && isAtmWithdrawalDesc(t.raw_description));
    if (!cashAcc || !pendingAtms.length) return;
    if (!confirm(`Mark ${pendingAtms.length} pending ATM withdrawal(s) (incl. OCR patterns) as Moved → ${cashAcc.name}?`)) return;
    const ids = pendingAtms.map((t) => t.txn_id);
    await state.adapter.updateBankTransactionsBatch(ids, { reconcile_status: "ignored", type: "transfer" });
    toast(`Marked ${ids.length} ATM withdrawal(s) as Moved → ${cashAcc.name}`);
    await loadAll();
  };
  root.querySelectorAll("[data-mark-chain]").forEach((b) => {
    b.onclick = async () => {
      const ids = b.dataset.markChain.split(",").filter(Boolean);
      if (!ids.length || !confirm(`Mark all ${ids.length} legs of this transfer chain as Moved between accounts?`)) return;
      await state.adapter.updateBankTransactionsBatch(ids, { reconcile_status: "ignored", type: "transfer" });
      toast(`Marked ${ids.length} chain legs as moved`);
      await loadAll();
    };
  });
  if ($("revClearRef")) $("revClearRef").onclick = () => { state.refHintMap = null; state.refHintName = ""; state.refHintCount = 0; render(); };
  if ($("refOverlayClear")) $("refOverlayClear").onclick = () => { state.refHintMap = null; state.refHintName = ""; state.refHintCount = 0; toast("Reference overlay cleared"); render(); };
  if ($("refOverlayFile")) $("refOverlayFile").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let text = await file.text();
      if (file.name.toLowerCase().includes("andro") && text.split(/\r?\n/)[0]?.includes(",")) {
        const lines = text.split(/\r?\n/);
        if (!lines[0].toLowerCase().includes("category")) text = lines.slice(1).join("\n");
      }
      const parsed = parseCSVText(text);
      const hintMap = buildReferenceHintMap(parsed.rows || parsed);
      state.refHintMap = hintMap;
      state.refHintName = file.name;
      state.refHintCount = [...hintMap.values()].reduce((s, a) => s + a.length, 0);
      toast(`Loaded ${state.refHintCount} read-only hints from ${file.name}`);
      render();
    } catch (err) {
      toast("Failed to load reference CSV: " + (err?.message || err));
    }
  };
  if ($("setupImportCsv")) $("setupImportCsv").onclick = () => openCsvImportDrawer();
  if ($("setupCategories")) $("setupCategories").onclick = () => openCategoriesDrawer();
  if ($("setupTagGroups")) $("setupTagGroups").onclick = () => openTagGroupsDrawer();
  if ($("setupAddAccount")) $("setupAddAccount").onclick = () => openNewAccountDrawer();
  if ($("setupAddTransfer")) $("setupAddTransfer").onclick = () => openTransferDrawer();
  if ($("setupAddGroup")) $("setupAddGroup").onclick = () => openNewGroupDrawer();
  if ($("setupOpenSettings")) $("setupOpenSettings").onclick = () => $("btnSettingsOpen")?.click();
  if ($("entAcc")) $("entAcc").onchange = (e) => { state.entryAccountFilter = e.target.value; state.pages.entries = 1; render(); };
  if ($("entGrp")) $("entGrp").onchange = (e) => { state.entryGroupFilter = e.target.value; state.pages.entries = 1; render(); };
  if ($("entFrom")) $("entFrom").onchange = (e) => { state.entryFrom = e.target.value; state.pages.entries = 1; render(); };
  if ($("entTo")) $("entTo").onchange = (e) => { state.entryTo = e.target.value; state.pages.entries = 1; render(); };
  root.querySelectorAll("[data-ffin]").forEach((b) => { b.onclick = () => { state.financeFilter = b.dataset.ffin; state.pages.ledger = 1; render(); }; });
  if ($("ledgerGroupBy")) $("ledgerGroupBy").onchange = (e) => { state.ledgerGroupBy = e.target.value; state.collapsedLedgerGroups.clear(); state.pages.ledger = 1; render(); };
  root.querySelectorAll("[data-lgrp]").forEach((tr) => {
    tr.onclick = () => {
      const k = tr.dataset.lgrp;
      if (state.collapsedLedgerGroups.has(k)) state.collapsedLedgerGroups.delete(k);
      else state.collapsedLedgerGroups.add(k);
      render();
    };
  });
  root.querySelectorAll("[data-sel-grp]").forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const ids = b.dataset.selGrp.split(",").filter(Boolean);
      const allIn = ids.length > 0 && ids.every((id) => state.selectedTxns.has(id));
      if (allIn) ids.forEach((id) => state.selectedTxns.delete(id));
      else ids.forEach((id) => state.selectedTxns.add(id));
      render();
    };
  });
  root.querySelectorAll("[data-cat-grp]").forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const ids = b.dataset.catGrp.split(",").filter(Boolean);
      if (ids.length) openSplitDrawer(ids[0], ids.slice(1));
    };
  });
  if ($("ledgerSort")) $("ledgerSort").onchange = (e) => { state.ledgerSort = e.target.value; state.pages.ledger = 1; render(); };
  if ($("ledAcc")) $("ledAcc").onchange = (e) => { state.ledgerAccount = e.target.value; state.pages.ledger = 1; render(); };
  if ($("ledDir")) $("ledDir").onchange = (e) => { state.ledgerDir = e.target.value; state.pages.ledger = 1; render(); };
  if ($("ledFrom")) $("ledFrom").onchange = (e) => { state.ledgerFrom = e.target.value; state.pages.ledger = 1; render(); };
  if ($("ledTo")) $("ledTo").onchange = (e) => { state.ledgerTo = e.target.value; state.pages.ledger = 1; render(); };
  if ($("ledSearch")) $("ledSearch").oninput = (e) => { state.ledgerSearch = e.target.value; state.pages.ledger = 1; render(); };
  if ($("ledClearFilters")) $("ledClearFilters").onclick = () => {
    state.ledgerAccount = ""; state.ledgerDir = ""; state.ledgerFrom = ""; state.ledgerTo = ""; state.ledgerSearch = "";
    state.pages.ledger = 1;
    render();
  };
  root.querySelectorAll("[data-sel-txn]").forEach((cb) => {
    cb.onclick = (e) => e.stopPropagation();
    cb.onchange = () => {
      const id = cb.dataset.selTxn;
      if (cb.checked) state.selectedTxns.add(id);
      else state.selectedTxns.delete(id);
      render();
    };
  });
  const toggleAllVisible = () => {
    const pageTxns = paginateRows("ledger", getFilteredLedgerTxns()).pageItems;
    const allSel = pageTxns.length > 0 && pageTxns.every((t) => state.selectedTxns.has(t.txn_id));
    if (allSel) pageTxns.forEach((t) => state.selectedTxns.delete(t.txn_id));
    else pageTxns.forEach((t) => state.selectedTxns.add(t.txn_id));
    render();
  };
  if ($("chkAllTxns")) $("chkAllTxns").onchange = toggleAllVisible;
  if ($("btnSelAllTxns")) $("btnSelAllTxns").onclick = toggleAllVisible;
  if ($("btnBulkClear")) $("btnBulkClear").onclick = () => { state.selectedTxns.clear(); render(); };
  if ($("btnBulkCategorize")) $("btnBulkCategorize").onclick = () => {
    const selTxns = state.txns.filter((t) => state.selectedTxns.has(t.txn_id) && t.reconcile_status !== "ignored" && t.type !== "iou_paid_by_other");
    if (!selTxns.length) return toast("Select at least one non-transfer transaction");
    const dirs = new Set(selTxns.map((t) => t.direction));
    if (dirs.size > 1) return toast("Select either Debits or Credits together (not mixed)");
    openSplitDrawer(selTxns[0].txn_id, selTxns.slice(1).map((t) => t.txn_id), true);
  };
  if ($("btnToggleXferSug")) $("btnToggleXferSug").onclick = () => { state.showAllXferSuggestions = !state.showAllXferSuggestions; render(); };
  root.querySelectorAll("[data-rev-xfer]").forEach((b) => {
    b.onclick = () => {
      const [debId, credId] = b.dataset.revXfer.split("|");
      openReviewTransferDrawer(debId, credId);
    };
  });
  root.querySelectorAll("[data-app-xfer]").forEach((b) => {
    b.onclick = async () => {
      const [debId, credId] = b.dataset.appXfer.split("|");
      await state.adapter.updateBankTransaction(debId, { reconcile_status: "ignored", type: "transfer", transfer_ref: credId });
      await state.adapter.updateBankTransaction(credId, { reconcile_status: "ignored", type: "transfer", transfer_ref: debId });
      toast("Transfer linked & approved");
      await loadAll();
    };
  });
  root.querySelectorAll("[data-rej-xfer]").forEach((b) => {
    b.onclick = async () => {
      const [debId, credId] = b.dataset.rejXfer.split("|");
      const d = state.txns.find((t) => t.txn_id === debId);
      const c = state.txns.find((t) => t.txn_id === credId);
      const dis = getDismissedXferData();
      dis.pairs.add(`${debId}|${credId}`);
      if (d && c) dis.sigs.add(getXferSig(d, c));
      await saveDismissedXferData(dis);
      render();
    };
  });
  root.querySelectorAll("[data-not-xfer]").forEach((b) => {
    b.onclick = async () => {
      const [debId, credId] = b.dataset.notXfer.split("|");
      const dis = getDismissedXferData();
      dis.notXfer.add(debId);
      dis.notXfer.add(credId);
      await saveDismissedXferData(dis);
      toast("Excluded from future transfer suggestions");
      render();
    };
  });
  if ($("btnBulkIgnore")) $("btnBulkIgnore").onclick = async () => {
    const ids = [...state.selectedTxns];
    await state.adapter.updateBankTransactionsBatch(ids, { reconcile_status: "ignored", type: "transfer" });
    state.selectedTxns.clear();
    toast(`Marked ${ids.length} as transfer / ignored`);
    await loadAll();
  };
  if ($("btnBulkGroup")) $("btnBulkGroup").onclick = async () => {
    const grp = $("bulkGrpSel").value;
    if (!grp) return toast("Pick a group first");
    const ids = [...state.selectedTxns];
    await state.adapter.updateBankTransactionsBatch(ids, { group_id: grp });
    state.selectedTxns.clear();
    toast(`Assigned group to ${ids.length} transactions`);
    await loadAll();
  };
  if ($("btnBulkDelete")) $("btnBulkDelete").onclick = async () => {
    const ids = [...state.selectedTxns];
    if (!confirm(`Delete ${ids.length} selected transaction(s) and their splits?`)) return;
    await state.adapter.deleteBankTransactionsBatch(ids);
    state.selectedTxns.clear();
    toast(`Deleted ${ids.length} transactions`);
    await loadAll();
  };
  root.querySelectorAll("[data-exp-txn]").forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const id = b.dataset.expTxn;
      if (state.expandedTxns.has(id)) state.expandedTxns.delete(id);
      else state.expandedTxns.add(id);
      render();
    };
  });
  if ($("btnToggleAllTxns")) $("btnToggleAllTxns").onclick = () => {
    const pageTxns = paginateRows("ledger", getFilteredLedgerTxns()).pageItems;
    const hasKids = new Set(state.splits.map((s) => s.txn_id));
    const targets = pageTxns.filter((t) => hasKids.has(t.txn_id));
    const allOpen = targets.length > 0 && targets.every((t) => state.expandedTxns.has(t.txn_id));
    if (allOpen) targets.forEach((t) => state.expandedTxns.delete(t.txn_id));
    else targets.forEach((t) => state.expandedTxns.add(t.txn_id));
    render();
  };
  root.querySelectorAll("[data-eown]").forEach((b) => { b.onclick = () => { state.entryOwnerFilter = b.dataset.eown; state.pages.entries = 1; render(); }; });
  if ($("entCat")) $("entCat").onchange = (e) => { state.entryCatFilter = e.target.value; state.pages.entries = 1; render(); };
  if ($("entPer")) $("entPer").onchange = (e) => { state.entryPersonFilter = e.target.value; state.pages.entries = 1; render(); };
  if ($("entSearch")) $("entSearch").oninput = (e) => { state.entrySearch = e.target.value; state.pages.entries = 1; render(); };
  root.querySelectorAll("[data-split-txn]").forEach((el) => { el.onclick = () => openSplitDrawer(el.dataset.splitTxn); });
  root.querySelectorAll("[data-edit-acc]").forEach((b) => { b.onclick = () => openEditAccountDrawer(b.dataset.editAcc); });
  root.querySelectorAll("[data-chk-acc]").forEach((b) => { b.onclick = () => openCheckpointDrawer(b.dataset.chkAcc); });
  root.querySelectorAll("[data-settle-person]").forEach((b) => { b.onclick = () => openSettleDrawer(b.dataset.settlePerson); });
  root.querySelectorAll("[data-stmt-person]").forEach((b) => {
    b.onclick = () => openEntityStatementDrawer(null, b.dataset.stmtPerson);
  });
  root.querySelectorAll("[data-stmt-entity]").forEach((b) => {
    b.onclick = () => openEntityStatementDrawer(b.dataset.stmtEntity);
  });
  if ($("btnManagePeople")) $("btnManagePeople").onclick = () => setRoute("people");
  if ($("btnAddGroup")) $("btnAddGroup").onclick = () => openNewGroupDrawer();
  root.querySelectorAll("[data-dper]").forEach((b) => { b.onclick = () => { state.dashPeriod = b.dataset.dper; render(); }; });
  root.querySelectorAll("[data-downer]").forEach((b) => { b.onclick = () => { state.dashOwner = b.dataset.downer; render(); }; });
  root.querySelectorAll("[data-dpiemode]").forEach((b) => { b.onclick = () => { state.dashPieMode = b.dataset.dpiemode; render(); }; });
  root.querySelectorAll("[data-dspendview]").forEach((b) => { b.onclick = () => { state.dashSpendView = b.dataset.dspendview; render(); }; });
  root.querySelectorAll("[data-dcfwin]").forEach((b) => { b.onclick = () => { state.dashCfWindow = b.dataset.dcfwin; render(); }; });
  root.querySelectorAll("[data-dshowunk]").forEach((b) => { b.onclick = () => { state.dashShowUnknown = !state.dashShowUnknown; render(); }; });
  root.querySelectorAll("[data-nw-expand]").forEach((b) => {
    b.onclick = () => {
      const [fromD, toD] = getPeriodBounds(state.dashPeriod);
      openNetWorthModal(fromD, toD, state.dashOwner);
    };
  });
  root.querySelectorAll("[data-djump-ledger]").forEach((el) => {
    el.onclick = () => {
      state.financeView = "ledger";
      state.financeFilter = "unsplit";
      state.ledgerAccount = el.dataset.djumpLedger || "";
      state.pages.ledger = 1;
      render();
    };
  });
  root.querySelectorAll("[data-djump-iou]").forEach((el) => {
    el.onclick = () => { state.financeView = "entries"; state.entryOwnerFilter = "receivable"; state.pages.entries = 1; render(); };
  });
  root.querySelectorAll("[data-djump-accounts]").forEach((el) => {
    el.onclick = () => { state.financeView = "accounts"; render(); };
  });
  root.querySelectorAll("[data-djump-rep]").forEach((el) => {
    el.onclick = () => {
      if (el.dataset.djumpRep === "Unknown") {
        state.financeView = "ledger";
        state.financeFilter = "unsplit";
        state.ledgerAccount = "";
        state.pages.ledger = 1;
        render();
        return;
      }
      state.financeView = "reports";
      state.repPeriod = state.dashPeriod;
      if (state.dashPieMode === "need_tier") { state.repNeed = el.dataset.djumpRep; state.repCategory = ""; }
      else { state.repCategory = el.dataset.djumpRep; state.repNeed = ""; }
      state.repDrillKey = null;
      render();
    };
  });
  root.querySelectorAll("[data-rper]").forEach((b) => { b.onclick = () => { state.repPeriod = b.dataset.rper; state.repDrillKey = null; render(); }; });
  if ($("repFrom")) $("repFrom").onchange = (e) => { state.repFrom = e.target.value; render(); };
  if ($("repTo")) $("repTo").onchange = (e) => { state.repTo = e.target.value; render(); };
  if ($("repBy")) $("repBy").onchange = (e) => { state.repBy = e.target.value; state.repDrillKey = null; render(); };
  if ($("repGroup")) $("repGroup").onchange = (e) => { state.repGroup = e.target.value; state.repDrillKey = null; render(); };
  if ($("repAccount")) $("repAccount").onchange = (e) => { state.repAccount = e.target.value; state.repDrillKey = null; render(); };
  if ($("repOwner")) $("repOwner").onchange = (e) => { state.repOwner = e.target.value; state.repDrillKey = null; render(); };
  if ($("repNeed")) $("repNeed").onchange = (e) => { state.repNeed = e.target.value; state.repDrillKey = null; render(); };
  if ($("repCategory")) $("repCategory").onchange = (e) => { state.repCategory = e.target.value; state.repSubcategory = ""; state.repDrillKey = null; render(); };
  if ($("repSubcategory")) $("repSubcategory").onchange = (e) => { state.repSubcategory = e.target.value; state.repDrillKey = null; render(); };
  if ($("repTag")) $("repTag").onchange = (e) => { state.repTag = e.target.value; state.repDrillKey = null; render(); };
  if ($("repSortBy")) $("repSortBy").onchange = (e) => { state.repSortBy = e.target.value; render(); };
  root.querySelectorAll("[data-rdrill]").forEach((el) => { el.onclick = () => { state.repDrillKey = el.dataset.rdrill; render(); }; });
  if ($("repClearDrill")) $("repClearDrill").onclick = () => { state.repDrillKey = null; render(); };
  if ($("repExportCsv")) $("repExportCsv").onclick = () => {
    const filtered = getFilteredReportSplits();
    const lines = [["date", "title", "category", "subcategory", "need_tier", "tags", "amount"].join(","), ...filtered.map((s) => [s.date, `"${(s.title || "").replace(/"/g, '""')}"`, s.category, s.subcategory, s.need_tier, `"${s.tags || ""}"`, s.amount].join(","))];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `brain-os-report-${todayISO()}.csv`;
    a.click();
  };
  root.querySelectorAll("[data-aview]").forEach((b) => { b.onclick = () => { state.accountsView = b.dataset.aview; render(); }; });
  root.querySelectorAll("[data-view-rel]").forEach((b) => { b.onclick = () => { setRoute("people"); openPersonDetailDrawer(b.dataset.viewRel); }; });
  root.querySelectorAll("[data-add-acc-rel]").forEach((b) => { b.onclick = () => openAccountFormDrawer(null, { relationship_id: b.dataset.addAccRel }); });
  root.querySelectorAll("[data-add-acc-inst]").forEach((b) => { b.onclick = () => openAccountFormDrawer(null, { institution_id: b.dataset.addAccInst }); });
  if ($("matSource")) $("matSource").onchange = (e) => { state.matrixSource = e.target.value; render(); };
  if ($("matRowDim")) $("matRowDim").onchange = (e) => { state.matrixRowDim = e.target.value; render(); };
  if ($("matColDim")) $("matColDim").onchange = (e) => { state.matrixColDim = e.target.value; render(); };
  if ($("matPurFilt")) $("matPurFilt").onchange = (e) => { state.matrixPurposeFilter = e.target.value; render(); };
  if ($("matLiqFilt")) $("matLiqFilt").onchange = (e) => { state.matrixLiquidityFilter = e.target.value; render(); };
  if ($("matHorFilt")) $("matHorFilt").onchange = (e) => { state.matrixHorizonFilter = e.target.value; render(); };
  root.querySelectorAll("[data-cfwin]").forEach((b) => { b.onclick = () => { state.cashflowMonths = Number(b.dataset.cfwin); render(); }; });
  root.querySelectorAll("[data-cf-ent]").forEach((el) => { el.onclick = () => openPersonDetailDrawer(el.dataset.cfEnt); });
  if ($("btnAddGoal")) $("btnAddGoal").onclick = () => openGoalDrawer();
  root.querySelectorAll("[data-edit-goal]").forEach((b) => { b.onclick = () => openGoalDrawer(b.dataset.editGoal); });
  root.querySelectorAll("[data-del-goal]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("Delete this goal?")) return;
      await state.adapter.deleteGoal(b.dataset.delGoal);
      toast("Goal deleted");
      await loadAll();
    };
  });
  if ($("btnCategories")) $("btnCategories").onclick = () => openCategoriesDrawer();
  if ($("btnTagGroups")) $("btnTagGroups").onclick = () => openTagGroupsDrawer();
  if ($("btnAddAccount")) $("btnAddAccount").onclick = () => openNewAccountDrawer();
  if ($("btnAddTransfer")) $("btnAddTransfer").onclick = () => openTransferDrawer();
  if ($("btnImportCsv")) $("btnImportCsv").onclick = () => openCsvImportDrawer();
}

/* ---------------- PEOPLE & ENTITIES OS ---------------- */
function parsePersonLinks(str) {
  const s = String(str || "").trim();
  if (!s) return [];
  if (s.startsWith("[")) {
    try {
      const arr = JSON.parse(s);
      if (Array.isArray(arr)) return arr.filter((l) => l && l.type && l.targetId);
    } catch {}
  }
  return s.split(",").map((x) => x.trim()).filter(Boolean).map((tok) => {
    const idx = tok.indexOf(":");
    return idx > 0 ? { type: tok.slice(0, idx).trim(), targetId: tok.slice(idx + 1).trim() } : null;
  }).filter(Boolean);
}

function serializePersonLinks(arr) {
  const map = new Map();
  arr.forEach((l) => {
    if (!l || !l.type || !l.targetId) return;
    const clean = { type: l.type, targetId: l.targetId };
    if (l.start_date) clean.start_date = l.start_date;
    if (l.end_date) clean.end_date = l.end_date;
    if (l.is_current) clean.is_current = true;
    if (l.role) clean.role = l.role;
    map.set(`${l.type}:${l.targetId}`, clean);
  });
  return map.size ? JSON.stringify([...map.values()]) : "";
}

function formatLinkMeta(l) {
  if (!l) return "";
  const parts = [];
  if (l.role) parts.push(l.role);
  if (l.type === "spouse_of" && l.start_date) parts.push(`💍 ${l.start_date}`);
  else if (l.start_date || l.end_date || l.is_current) {
    const end = l.is_current ? "Current" : (l.end_date || "");
    parts.push([l.start_date || "?", end].filter(Boolean).join(" → "));
  }
  return parts.join(" · ");
}

function buildRelationshipGraph() {
  const active = state.people.filter((p) => (p.status || "active") !== "archived");
  const pMap = Object.fromEntries(active.map((p) => [p.person_id, p]));
  const parents = Object.fromEntries(active.map((p) => [p.person_id, new Set()]));
  const children = Object.fromEntries(active.map((p) => [p.person_id, new Set()]));
  const spouses = Object.fromEntries(active.map((p) => [p.person_id, new Set()]));
  const siblings = Object.fromEntries(active.map((p) => [p.person_id, new Set()]));
  const other = Object.fromEntries(active.map((p) => [p.person_id, []]));

  const addUndir = (map, a, b) => { if (pMap[a] && pMap[b] && a !== b) { map[a].add(b); map[b].add(a); } };
  const addParent = (childId, parentId) => {
    if (pMap[childId] && pMap[parentId] && childId !== parentId) {
      parents[childId].add(parentId);
      children[parentId].add(childId);
    }
  };

  // 1. Explicit links from every person
  active.forEach((p) => {
    parsePersonLinks(p.links).forEach((l) => {
      if (!pMap[l.targetId] || l.targetId === p.person_id) return;
      if (l.type === "child_of") addParent(p.person_id, l.targetId);
      else if (l.type === "parent_of") addParent(l.targetId, p.person_id);
      else if (l.type === "spouse_of") addUndir(spouses, p.person_id, l.targetId);
      else if (l.type === "sibling_of") addUndir(siblings, p.person_id, l.targetId);
      else other[p.person_id].push({ type: l.type, targetId: l.targetId, direct: true });
    });
  });

  // 2. Infer direct family edges from profile `relationship` relative to Self
  const selfPerson = active.find((p) => (p.relationship || "").trim().toLowerCase() === "self");
  if (selfPerson) {
    active.forEach((p) => {
      if (p.person_id === selfPerson.person_id) return;
      const rel = (p.relationship || "").trim().toLowerCase();
      if (rel === "spouse") addUndir(spouses, selfPerson.person_id, p.person_id);
      else if (rel === "parent") addParent(selfPerson.person_id, p.person_id);
      else if (rel === "child") addParent(p.person_id, selfPerson.person_id);
      else if (rel === "sibling") addUndir(siblings, selfPerson.person_id, p.person_id);
    });
  }

  // 3. Infer siblings from shared parents
  active.forEach((a) => {
    parents[a.person_id].forEach((parId) => {
      children[parId].forEach((bId) => {
        if (bId !== a.person_id) addUndir(siblings, a.person_id, bId);
      });
    });
  });

  return { pMap, parents, children, spouses, siblings, other };
}

function getAllLinksFor(personId) {
  const g = buildRelationshipGraph();
  const p = g.pMap[personId];
  if (!p) return [];
  const directLinks = parsePersonLinks(p.links);
  const directMap = Object.fromEntries(directLinks.map((l) => [`${l.type}:${l.targetId}`, l]));
  const invType = { child_of: "parent_of", parent_of: "child_of", spouse_of: "spouse_of", sibling_of: "sibling_of" };
  const findMeta = (type, targetId) => {
    const d = directMap[`${type}:${targetId}`];
    if (d) return d;
    const t = g.pMap[targetId];
    if (t && invType[type]) {
      return parsePersonLinks(t.links).find((l) => l.type === invType[type] && l.targetId === personId) || {};
    }
    return {};
  };
  const out = [];
  const seen = new Set();
  const push = (type, targetId) => {
    const t = g.pMap[targetId];
    if (!t) return;
    const k = `${type}:${targetId}`;
    if (seen.has(k)) return;
    seen.add(k);
    const meta = findMeta(type, targetId);
    out.push({ type, targetId, target: t, direct: Boolean(directMap[k]), start_date: meta.start_date || "", end_date: meta.end_date || "", is_current: Boolean(meta.is_current), role: meta.role || "" });
  };
  g.spouses[personId]?.forEach((id) => push("spouse_of", id));
  g.parents[personId]?.forEach((id) => push("child_of", id));
  g.children[personId]?.forEach((id) => push("parent_of", id));
  g.siblings[personId]?.forEach((id) => push("sibling_of", id));
  g.other[personId]?.forEach((l) => push(l.type, l.targetId));
  return out;
}

function computeFamilyTree(focusId) {
  const g = buildRelationshipGraph();
  const f = g.pMap[focusId];
  if (!f) return null;
  const toArr = (ids, exclude = new Set()) => [...ids].filter((id) => !exclude.has(id) && g.pMap[id]).map((id) => g.pMap[id]);
  const unionSets = (ids, fn) => {
    const res = new Set();
    ids.forEach((id) => fn(id).forEach((x) => res.add(x)));
    return res;
  };

  const fSpouses = g.spouses[focusId];
  const fParents = g.parents[focusId];
  const fInLawParents = unionSets(fSpouses, (id) => g.parents[id]);
  const fSiblings = g.siblings[focusId];
  const fSpouseSiblings = unionSets(fSpouses, (id) => g.siblings[id]);
  const fChildrenIds = new Set([...g.children[focusId], ...unionSets(fSpouses, (id) => g.children[id])]);
  const fGrandparents = unionSets(fParents, (id) => g.parents[id]);
  const fSpouseGrandparents = unionSets(fInLawParents, (id) => g.parents[id]);
  const fAuntsUncles = unionSets(fParents, (id) => g.siblings[id]);
  const fNiecesNephews = unionSets(fSiblings, (id) => g.children[id]);
  const fGrandchildrenIds = new Set([...unionSets(fChildrenIds, (id) => g.children[id]), ...unionSets(unionSets(fChildrenIds, (id) => g.spouses[id]), (id) => g.children[id])]);

  const seenGen = new Set([focusId]);
  const take = (ids, label) => {
    const items = toArr(ids, seenGen);
    items.forEach((p) => seenGen.add(p.person_id));
    return items.map((p) => ({ person: p, label }));
  };

  const spItems = take(fSpouses, "Spouse");
  const sibItems = take(fSiblings, "Sibling");
  const spSibItems = take(fSpouseSiblings, "In-Law");
  const parItems = take(fParents, "Parent");
  const inLawParItems = take(fInLawParents, "Parent-in-Law");
  const auntItems = take(fAuntsUncles, "Aunt / Uncle");
  const gpItems = take(fGrandparents, "Grandparent");
  const spGpItems = take(fSpouseGrandparents, "In-Law Grandparent");
  const childPeople = toArr(fChildrenIds, seenGen);
  childPeople.forEach((c) => seenGen.add(c.person_id));
  const nieceItems = take(fNiecesNephews, "Niece / Nephew");
  const gcItems = take(fGrandchildrenIds, "Grandchild");

  const linkLabel = (t) => LINK_TYPES.find((x) => x.id === t)?.label || t;
  const otherItems = g.other[focusId].map((l) => ({ person: g.pMap[l.targetId], label: linkLabel(l.type) })).filter((x) => x.person);

  return {
    g,
    focus: f,
    genM2: [...gpItems, ...spGpItems],
    genM1: [...parItems, ...inLawParItems, ...auntItems],
    spItems,
    sibItems: sibItems.map((it) => ({
      ...it,
      spouses: toArr(g.spouses[it.person.person_id], seenGen).map((sp) => { seenGen.add(sp.person_id); return sp; }),
    })),
    spSibItems,
    childGroups: childPeople.map((c) => ({
      person: c,
      spouses: toArr(g.spouses[c.person_id], seenGen).map((sp) => { seenGen.add(sp.person_id); return sp; }),
    })),
    nieceItems,
    genP2: gcItems,
    otherItems,
  };
}

function renderTreeNodeCard(p, badge = "", highlight = false) {
  return `
    <div class="card clickable" data-node-per="${esc(p.person_id)}" style="padding:10px 14px;min-width:160px;${highlight ? "border:2px solid var(--accent);background:var(--bg);" : ""}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <strong>${esc(p.name)}</strong>
        <span class="tag tag-${highlight ? "self" : "Low"}">${esc(badge || p.relationship || p.kind || "person")}</span>
      </div>
      ${p.important_date || p.phone ? `<div class="muted" style="font-size:11px;margin-top:3px;">${[p.important_date && `📅 ${p.important_date}`, p.phone].filter(Boolean).map(esc).join(" · ")}</div>` : ""}
    </div>`;
}

function renderPeopleTree() {
  const active = state.people.filter((p) => (p.status || "active") !== "archived");
  const persons = active.filter((p) => (p.kind || "person") === "person");
  const linkedTargets = new Set();
  active.forEach((p) => parsePersonLinks(p.links).forEach((l) => linkedTargets.add(l.targetId)));
  state.accounts.forEach((a) => {
    if (a.institution_id) linkedTargets.add(a.institution_id);
    if (a.relationship_id) linkedTargets.add(a.relationship_id);
  });
  const companies = active.filter((p) =>
    (p.kind === "company" || p.kind === "entity")
    && (!String(p.person_id || "").startsWith("ent_") || linkedTargets.has(p.person_id) || parsePersonLinks(p.links).length > 0)
  );
  const focus = active.find((p) => p.person_id === state.treeFocusId)
    || persons.find((p) => (p.relationship || "").toLowerCase() === "self")
    || persons[0]
    || active[0];

  if (!focus) return `<div class="card"><p class="muted">Add people or companies first to view your Relationship Tree.</p></div>`;
  const tree = computeFamilyTree(focus.person_id);

  return `
    <div class="stack" style="gap:14px;">
      <div class="card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div style="display:flex;align-items:center;gap:8px;">
          <strong style="font-size:13px;">Focus Tree On:</strong>
          <select id="treeFocusSel" style="max-width:220px;">
            ${active.map((p) => `<option value="${esc(p.person_id)}" ${p.person_id === focus.person_id ? "selected" : ""}>${esc(p.name)}${p.relationship ? ` (${esc(p.relationship)})` : ""}</option>`).join("")}
          </select>
        </div>
        <span class="muted" style="font-size:12px;">Click any node to view profile, accounts, IOUs, or add relationship links</span>
      </div>

      <div class="card stack" style="gap:16px;align-items:center;padding:20px;">
        ${tree.genM2.length ? `
          <div class="stack" style="gap:6px;align-items:center;">
            <span class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;">Grandparents</span>
            <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
              ${tree.genM2.map((x) => renderTreeNodeCard(x.person, x.label)).join("")}
            </div>
            <div class="muted">│</div>
          </div>` : ""}

        ${tree.genM1.length ? `
          <div class="stack" style="gap:6px;align-items:center;">
            <span class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;">Parents · In-Laws · Aunts &amp; Uncles</span>
            <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
              ${tree.genM1.map((x) => renderTreeNodeCard(x.person, x.label)).join("")}
            </div>
            <div class="muted">│</div>
          </div>` : ""}

        <div class="stack" style="gap:6px;align-items:center;">
          <span class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;">Focus · Spouse · Siblings</span>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;align-items:center;">
            ${renderTreeNodeCard(focus, focus.relationship || "Focus", true)}
            ${tree.spItems.map((x) => `<span class="muted" style="font-size:16px;">♥</span>${renderTreeNodeCard(x.person, x.label)}`).join("")}
            ${tree.sibItems.map((x) => `<span class="muted">·</span>${renderTreeNodeCard(x.person, x.label)}${x.spouses.map((sp) => `<span class="muted" style="font-size:16px;">♥</span>${renderTreeNodeCard(sp, "Sibling-in-Law")}`).join("")}`).join("")}
            ${tree.spSibItems.map((x) => `<span class="muted">·</span>${renderTreeNodeCard(x.person, x.label)}`).join("")}
          </div>
        </div>

        ${(tree.childGroups.length || tree.nieceItems.length) ? `
          <div class="stack" style="gap:6px;align-items:center;">
            <div class="muted">│</div>
            <span class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;">Children &amp; Spouses (In-Laws)</span>
            <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;align-items:center;">
              ${tree.childGroups.map((cg) => `${renderTreeNodeCard(cg.person, "Child")}${cg.spouses.map((cs) => `<span class="muted" style="font-size:16px;">♥</span>${renderTreeNodeCard(cs, "Child-in-Law")}`).join("")}`).join(`<span class="muted">·</span>`)}
              ${tree.nieceItems.map((x) => `<span class="muted">·</span>${renderTreeNodeCard(x.person, x.label)}`).join("")}
            </div>
          </div>` : ""}

        ${tree.genP2.length ? `
          <div class="stack" style="gap:6px;align-items:center;">
            <div class="muted">│</div>
            <span class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;">Grandchildren</span>
            <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
              ${tree.genP2.map((x) => renderTreeNodeCard(x.person, x.label)).join("")}
            </div>
          </div>` : ""}

        ${tree.otherItems.length ? `
          <div class="stack" style="gap:6px;align-items:center;width:100%;border-top:1px solid var(--rule);padding-top:12px;">
            <span class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;">Other Connections</span>
            <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
              ${tree.otherItems.map((x) => renderTreeNodeCard(x.person, x.label)).join("")}
            </div>
          </div>` : ""}
      </div>

      ${companies.length ? `
        <div class="stack" style="gap:8px;">
          <h3>Companies &amp; Entities Network</h3>
          <div class="grid-3">
            ${companies.map((c) => {
              const members = active.map((p) => {
                const match = parsePersonLinks(p.links).find((l) => l.targetId === c.person_id);
                return match ? { p, meta: formatLinkMeta(match) } : null;
              }).filter(Boolean);
              return `
              <div class="card stack clickable" data-node-per="${esc(c.person_id)}" style="gap:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong>${esc(c.name)}</strong>
                  <span class="tag tag-Low">${esc(c.relationship || c.kind)}</span>
                </div>
                <div class="muted" style="font-size:12px;">
                  ${members.length ? `Connected: ${members.map((m) => `${esc(m.p.name)}${m.meta ? ` (${esc(m.meta)})` : ""}`).join(", ")}` : "No linked people yet"}
                </div>
              </div>`;
            }).join("")}
          </div>
        </div>` : ""}
    </div>`;
}

function renderPeople(root) {
  const active = state.people.filter((p) => (p.status || "active") !== "archived");
  const bps = getActiveBlueprints();
  const bpMap = Object.fromEntries(bps.map((b) => [b.blueprint_id, b]));
  const cats = [...new Set(bps.map((b) => b.category || "Other"))];
  const filterMatch = (p, f) => {
    if (f === "all") return true;
    const bpId = inferEntityBlueprintId(p);
    const cat = bpMap[bpId]?.category || "Other";
    return cat === f;
  };
  const q = state.peopleSearch.trim().toLowerCase();
  const list = state.people.filter((p) => {
    const isArch = (p.status || "active") === "archived";
    if (state.peopleFilter === "archived") return isArch;
    if (isArch) return false;
    if (!filterMatch(p, state.peopleFilter)) return false;
    if (q) {
      const bp = bpMap[inferEntityBlueprintId(p)];
      const hay = `${p.name} ${p.note || ""} ${p.kind || ""} ${bp?.name || ""} ${p.relationship || ""} ${p.phone || ""} ${p.email || ""} ${p.upi_id || ""} ${p.tax_id || ""} ${p.properties || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const txnMap = Object.fromEntries(state.txns.map((t) => [t.txn_id, t]));
  const perMap = Object.fromEntries(state.people.map((p) => [p.person_id, p]));
  const accBalances = computeAccountBalances();

  root.innerHTML = `
    <div class="stack">
      <div class="strip">
        <div class="stat-card"><b>${active.filter((p) => filterMatch(p, "People")).length}</b><span>People</span></div>
        <div class="stat-card"><b>${active.filter((p) => filterMatch(p, "Institutions")).length}</b><span>Banks &amp; Institutions</span></div>
        <div class="stat-card"><b>${active.filter((p) => filterMatch(p, "Relationships")).length}</b><span>Relationships (CIF)</span></div>
        <div class="stat-card"><b>${active.filter((p) => filterMatch(p, "Inventory") || filterMatch(p, "Notices")).length}</b><span>Inventory &amp; Notices</span></div>
      </div>

      <div class="toolbar" style="flex-wrap:wrap;gap:6px;">
        <button class="chip ${state.peopleView === "cards" ? "active" : ""}" data-pview="cards">Directory</button>
        <button class="chip ${state.peopleView === "tree" ? "active" : ""}" data-pview="tree">Relationship Tree</button>
        ${state.peopleView === "cards" ? `
          <span class="muted">|</span>
          <button class="chip ${state.peopleFilter === "all" ? "active" : ""}" data-pfil="all">All</button>
          ${cats.filter((c) => c !== "Accounts").map((c) =>
            `<button class="chip ${state.peopleFilter === c ? "active" : ""}" data-pfil="${esc(c)}">${esc(c)}</button>`
          ).join("")}
          <button class="chip ${state.peopleFilter === "archived" ? "active" : ""}" data-pfil="archived">Archived</button>
          <input type="text" id="peopleSearch" value="${esc(state.peopleSearch)}" placeholder="Search name, bank, CIF, warranty..." style="max-width:220px;margin-left:auto;" />` : `<div style="margin-left:auto;"></div>`}
        <button class="btn btn-outline btn-sm" id="btnBlueprintsOS">⚙ Blueprints</button>
        <button class="btn btn-primary btn-sm" id="btnAddPersonOS">+ Add Entity</button>
      </div>

      ${state.peopleView === "tree"
        ? renderPeopleTree()
        : (list.length === 0
          ? `<div class="card"><p class="muted">No matching entities in this view.</p></div>`
          : `<div class="grid-3">
              ${list.map((p) => {
                const bpId = inferEntityBlueprintId(p);
                const bp = getBlueprintObj(bpId);
                const pr = parseEntityProps(p);
                const linked = state.splits.filter((s) => (s.person || "").trim().toLowerCase() === p.name.trim().toLowerCase());
                const incSum = linked.filter((s) => txnMap[s.txn_id]?.type === "income").reduce((a, b) => a + Number(b.amount || 0), 0);
                const expSum = linked.filter((s) => txnMap[s.txn_id]?.type !== "income" && s.owner === "self").reduce((a, b) => a + Number(b.amount || 0), 0);
                const iouNet = linked.filter((s) => (s.settled_status || "open") !== "settled" && isIOUOwner(s.owner))
                  .reduce((a, b) => a + iouSignedAmount(b), 0);
                const relAccs = accBalances.filter((a) => a.relationship_id === p.person_id || a.institution_id === p.person_id);
                const archived = (p.status || "active") === "archived";
                const refBank = pr.bank_entity_id ? perMap[pr.bank_entity_id]?.name : (pr.platform_entity_id ? perMap[pr.platform_entity_id]?.name : "");
                const highlights = [
                  refBank && `🏛 ${refBank}`,
                  pr.customer_id && `CIF: ${pr.customer_id}`,
                  pr.client_id && `ID: ${pr.client_id}`,
                  pr.rbi_category,
                  pr.brand && `${pr.brand}${pr.model ? ` ${pr.model}` : ""}`,
                  pr.warranty_end && `🛡 War: ${pr.warranty_end}`,
                  pr.next_due_date && `🔔 Due: ${pr.next_due_date}`,
                  pr.visit_status && `${pr.visit_status}${pr.city_region ? ` · ${pr.city_region}` : ""}`,
                  p.phone && `📞 ${p.phone}`,
                  p.important_date && `📅 ${p.important_date}`,
                ].filter(Boolean);
                return `
                  <div class="card stack" style="gap:8px;opacity:${archived ? "0.6" : "1"};">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                      <strong class="clickable" data-node-per="${esc(p.person_id)}">${esc(p.name)}</strong>
                      <div style="display:flex;gap:4px;flex-wrap:wrap;">
                        ${p.relationship && p.relationship !== "Bank Relationship" ? `<span class="tag tag-self">${esc(p.relationship)}</span>` : ""}
                        <span class="tag tag-Low">${esc(bp ? `${bp.icon || ""} ${bp.name}` : (p.kind || "entity"))}</span>
                      </div>
                    </div>
                    ${p.note ? `<div class="muted" style="font-size:12.5px;">${esc(p.note)}</div>` : ""}
                    ${highlights.length
                      ? `<div class="muted" style="font-size:11.5px;display:flex;flex-wrap:wrap;gap:6px;">${highlights.map((h) => `<span>${esc(h)}</span>`).join(" · ")}</div>`
                      : ""}
                    ${relAccs.length ? `<div style="font-size:12px;">💳 <strong>${relAccs.length}</strong> account${relAccs.length === 1 ? "" : "s"} · Balance: <strong>${fmtINR(relAccs.reduce((s, a) => s + a.balance, 0))}</strong></div>` : ""}
                    ${linked.length || incSum || expSum || iouNet ? `
                      <div class="muted" style="font-size:12px;">
                        ${incSum > 0 ? `Income: ${fmtINR(incSum)} · ` : ""}
                        ${expSum > 0 ? `Spend: ${fmtINR(expSum)} · ` : ""}
                        ${iouNet !== 0 ? `IOU: <strong style="color:${iouNet > 0 ? "var(--ok)" : "var(--over)"};">${iouNet > 0 ? "+" : "-"}${fmtINR(Math.abs(iouNet))}</strong> · ` : ""}
                        ${linked.length} linked split${linked.length === 1 ? "" : "s"}
                      </div>` : ""}
                    <div style="display:flex;gap:6px;margin-top:auto;">
                      <button class="btn btn-outline btn-sm" data-node-per="${esc(p.person_id)}">Details</button>
                      <button class="btn btn-outline btn-sm" data-os-ed-per="${esc(p.person_id)}">Edit</button>
                      <button class="btn btn-ghost btn-sm" data-os-arch-per="${esc(p.person_id)}">${archived ? "Restore" : "Archive"}</button>
                    </div>
                  </div>`;
              }).join("")}
            </div>`)}
    </div>`;

  root.querySelectorAll("[data-pview]").forEach((b) => { b.onclick = () => { state.peopleView = b.dataset.pview; render(); }; });
  root.querySelectorAll("[data-pfil]").forEach((b) => { b.onclick = () => { state.peopleFilter = b.dataset.pfil; render(); }; });
  if ($("peopleSearch")) $("peopleSearch").oninput = (e) => { state.peopleSearch = e.target.value; render(); };
  if ($("treeFocusSel")) $("treeFocusSel").onchange = (e) => { state.treeFocusId = e.target.value; render(); };
  $("btnAddPersonOS").onclick = () => openPeopleDrawer();
  if ($("btnBlueprintsOS")) $("btnBlueprintsOS").onclick = () => openBlueprintsDrawer();
  root.querySelectorAll("[data-node-per]").forEach((el) => { el.onclick = () => openPersonDetailDrawer(el.dataset.nodePer); });
  root.querySelectorAll("[data-os-ed-per]").forEach((b) => {
    b.onclick = () => openEditPersonDrawer(b.dataset.osEdPer);
  });
  root.querySelectorAll("[data-os-arch-per]").forEach((b) => {
    b.onclick = async () => {
      const p = state.people.find((x) => x.person_id === b.dataset.osArchPer);
      await state.adapter.updatePerson(p.person_id, { status: (p.status || "active") === "archived" ? "active" : "archived" });
      await loadAll();
    };
  });
}

function openPersonDetailDrawer(personId) {
  const p = state.people.find((x) => x.person_id === personId);
  if (!p) return;
  const bpId = inferEntityBlueprintId(p);
  const bp = getBlueprintObj(bpId);
  const pr = parseEntityProps(p);
  const perMap = Object.fromEntries(state.people.map((x) => [x.person_id, x]));
  const allLinks = getAllLinksFor(personId);
  const linkLabel = (t) => LINK_TYPES.find((x) => x.id === t)?.label || t;
  const others = state.people.filter((x) => x.person_id !== personId && (x.status || "active") !== "archived");
  const balances = computeAccountBalances();
  const isSelfRel = (p.relationship || "").toLowerCase() === "self";
  const ownedAccs = balances.filter((a) =>
    a.relationship_id === personId
    || a.institution_id === personId
    || (isPersonEntity(p) && ((a.owner_person || "Self").toLowerCase() === p.name.trim().toLowerCase() || (isSelfRel && (a.owner_person || "Self") === "Self")))
  );
  const childRels = bp?.caps.has("institution")
    ? state.people.filter((x) => (x.status || "active") !== "archived" && (parseEntityProps(x).bank_entity_id === personId || parseEntityProps(x).platform_entity_id === personId))
    : [];
  const svcBpIds = bp?.servicesArr?.length
    ? bp.servicesArr
    : (bp?.caps.has("relationship_parent") && (pr.bank_entity_id || pr.platform_entity_id)
      ? (getBlueprintObj(inferEntityBlueprintId(perMap[pr.bank_entity_id || pr.platform_entity_id]))?.servicesArr || [])
      : []);
  const ledgerSvcs = svcBpIds.filter((sid) => parseBpCaps(getBlueprintObj(sid)).has("ledger"));

  const txnMap = Object.fromEntries(state.txns.map((t) => [t.txn_id, t]));
  const linkedSplits = state.splits.filter((s) => (s.person || "").trim().toLowerCase() === p.name.trim().toLowerCase());
  const incSum = linkedSplits.filter((s) => txnMap[s.txn_id]?.type === "income").reduce((a, b) => a + Number(b.amount || 0), 0);
  const expSum = linkedSplits.filter((s) => txnMap[s.txn_id]?.type !== "income" && s.owner === "self").reduce((a, b) => a + Number(b.amount || 0), 0);
  const iouNet = linkedSplits.filter((s) => (s.settled_status || "open") !== "settled" && isIOUOwner(s.owner))
    .reduce((a, b) => a + iouSignedAmount(b), 0);
  const custom = Array.isArray(pr.custom) ? pr.custom : [];
  const accMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a.name]));
  const hold = isHoldingEntity(p);
  const hor = hold ? getAccountHorizonInfo({ maturity_date: pr.maturity_date, asset_class: pr.asset_class }) : null;
  const bpPropRows = (bp?.fieldsArr || []).map((f) => {
    const raw = pr[f.key];
    if (raw === undefined || raw === "") return null;
    if (f.type === "entity_ref") {
      const target = perMap[raw];
      return `<div>🔗 <strong>${esc(f.label)}:</strong> ${target ? `<span class="clickable" data-jump-per="${esc(target.person_id)}" style="text-decoration:underline;">${esc(target.name)}</span>` : esc(raw)}</div>`;
    }
    if (f.type === "date") {
      const calNotice = { id: `ent_${personId}_${f.key}`, title: `${p.name} — ${f.label}`, categoryLabel: bp.name, date: f.annual ? nextAnnualDateISO(raw, todayISO()) : raw, annual: Boolean(f.annual), remindDays: f.remind_days || 15 };
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;"><span>📅 <strong>${esc(f.label)}:</strong> ${esc(raw)}</span><a class="btn btn-ghost btn-sm" href="${esc(buildGoogleCalendarUrl(calNotice))}" target="_blank" rel="noopener" style="padding:1px 6px;font-size:11px;">📅 Add to Cal</a></div>`;
    }
    return `<div>▪ <strong>${esc(f.label)}:</strong> ${esc(raw)}</div>`;
  }).filter(Boolean);

  openDrawer(p.name, `
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
      ${p.relationship ? `<span class="tag tag-self">${esc(p.relationship)}</span>` : ""}
      <span class="tag tag-Low">${esc(bp ? `${bp.icon || ""} ${bp.name}` : (p.kind || "entity"))}</span>
      <button class="btn btn-outline btn-sm" id="pdStatement" style="margin-left:auto;">Statement →</button>
      <button class="btn btn-outline btn-sm" id="pdFocusTree">Focus Tree</button>
      <button class="btn btn-primary btn-sm" id="pdEdit">Edit Profile</button>
    </div>

    ${p.note ? `<p class="muted">${esc(p.note)}</p>` : ""}

    ${(bp?.caps.has("institution") || bp?.caps.has("relationship_parent")) ? `
      <div class="card stack" style="background:var(--bg);box-shadow:none;font-size:12.5px;gap:8px;">
        <strong>${bp?.caps.has("institution") ? "Services Offered & Quick Actions" : "Accounts / Services Under This Relationship"}</strong>
        ${bp?.caps.has("institution") ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="pdNewRelHere">+ Add ${bpId === "bp_platform" ? "Platform" : "Bank"} Relationship (Customer ID)</button>
            ${ledgerSvcs.map((sid) => {
              const sbp = getBlueprintObj(sid);
              return `<button type="button" class="btn btn-outline btn-sm" data-add-svc-inst="${esc(sid)}">+ Add ${esc(sbp?.name || sid)}</button>`;
            }).join("")}
          </div>
          ${childRels.length ? `<div style="border-top:1px solid var(--rule);padding-top:6px;"><strong>Customer Relationships (${childRels.length}):</strong> ${childRels.map((r) => `<button type="button" class="btn btn-ghost btn-sm" data-jump-per="${esc(r.person_id)}" style="padding:2px 6px;">${esc(r.name)}</button>`).join("")}</div>` : ""}` : `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${(ledgerSvcs.length ? ledgerSvcs : ["bp_savings", "bp_current", "bp_credit_card", "bp_loan"]).map((sid) => {
              const sbp = getBlueprintObj(sid);
              return `<button type="button" class="btn btn-outline btn-sm" data-add-svc-rel="${esc(sid)}">+ Add ${esc(sbp?.name || sid)}</button>`;
            }).join("")}
          </div>`}
      </div>` : ""}

    ${(hold || bpPropRows.length || custom.length) ? `
      <div class="card stack" style="background:var(--bg);box-shadow:none;font-size:12.5px;gap:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>Entity Properties</strong>
          ${hor && hor.label !== "Open / No Maturity" ? `<span class="tag tag-${hor.label === "Short-Term" ? "Medium" : "Low"}">${esc(hor.label)}</span>` : ""}
        </div>
        ${bpPropRows.join("")}
        ${hold ? `
          ${pr.platform ? `<div>🏛 <strong>Platform:</strong> ${esc(pr.platform)}</div>` : ""}
          ${pr.provider ? `<div>🏦 <strong>Provider (Custodian/Issuer):</strong> ${esc(pr.provider)}</div>` : ""}
          ${pr.asset_class ? `<div>📦 <strong>Asset Class:</strong> ${esc(pr.asset_class)}</div>` : ""}
          ${pr.linked_account_id ? `<div>🔗 <strong>Linked Account:</strong> ${esc(accMap[pr.linked_account_id] || pr.linked_account_id)}</div>` : ""}
          ${pr.purpose || pr.liquidity ? `<div>🧭 <strong>Classification:</strong> ${esc(pr.purpose || "investment")} · ${esc(pr.liquidity || "locked")}</div>` : ""}
          ${pr.purchase_date || pr.purchase_value ? `<div>💰 <strong>Purchase:</strong> ${pr.purchase_value ? fmtINR(pr.purchase_value) : "—"}${pr.purchase_date ? ` on ${esc(pr.purchase_date)}` : ""}</div>` : ""}
          ${pr.current_value ? `<div>📈 <strong>Current Value:</strong> ${fmtINR(pr.current_value)}</div>` : ""}
          ${pr.interest_rate || pr.payout_freq ? `<div>📊 <strong>Yield:</strong> ${pr.interest_rate ? `${esc(pr.interest_rate)}% p.a.` : "—"}${pr.interest_type ? ` (${esc(pr.interest_type)})` : ""}${pr.payout_freq ? ` · ${esc(pr.payout_freq)}` : ""}</div>` : ""}
          ${pr.duration_months ? `<div>⏱ <strong>Duration:</strong> ${esc(pr.duration_months)} months</div>` : ""}
          ${pr.maturity_date ? `<div>📅 <strong>Maturity:</strong> ${esc(hor.detail)}</div>` : ""}
          ${pr.payout_account_id ? `<div>🏦 <strong>Payout To:</strong> ${esc(accMap[pr.payout_account_id] || pr.payout_account_id)}</div>` : ""}
        ` : ""}
        ${custom.map((c) => `<div>🏷 <strong>${esc(c.key)}:</strong> ${esc(c.value)}</div>`).join("")}
      </div>` : ""}
    ${(() => {
      const stats = computeHoldingStats(personId);
      if (!stats.lots.length && !stats.currentNav && !stats.realizedReturn && !stats.fees) return "";
      return `
        <div class="card stack" style="background:var(--bg);box-shadow:none;font-size:12.5px;gap:6px;">
          <strong>Holdings, Lots &amp; Net Return (${stats.lots.length})</strong>
          <div>Units: <strong>${stats.totalUnits}</strong> · Avg Cost: <strong>${fmtINR(stats.avgPrice)}</strong> · Cost Basis: <strong>${fmtINR(stats.totalInvested)}</strong></div>
          <div>${stats.currentNav ? `NAV: ${fmtINR(stats.currentNav)} · ` : ""}Mkt/Val: <strong>${fmtINR(stats.currentVal)}</strong> · Returns/Gains: <strong>${stats.realizedReturn >= 0 ? "+" : "-"}${fmtINR(Math.abs(stats.realizedReturn))}</strong>${stats.fees ? ` · Fees: -${fmtINR(stats.fees)}` : ""} · Net Return: <strong style="color:${stats.netReturn >= 0 ? "var(--ok)" : "var(--over)"};">${stats.netReturn >= 0 ? "+" : "-"}${fmtINR(Math.abs(stats.netReturn))}</strong></div>
          ${(stats.fifoRealizedSales?.length || stats.fifoOpenLots?.length) ? `<div class="muted" style="font-size:11.5px;">FIFO Lots Open: <strong>${stats.fifoOpenLots.length}</strong>${stats.fifoRealizedSales.length ? ` · FIFO Realized: <strong>${stats.fifoRealizedGain >= 0 ? "+" : "-"}${fmtINR(Math.abs(stats.fifoRealizedGain))}</strong> (STCG: ${fmtINR(stats.fifoSTCG)} · LTCG: ${fmtINR(stats.fifoLTCG)})` : ""}</div>` : ""}
          ${stats.lots.slice(-8).reverse().map((l) => `
            <div class="clickable" data-open-txn-ent="${esc(l.txn_id)}" style="display:flex;justify-content:space-between;font-size:11.5px;border-top:1px solid var(--rule);padding-top:4px;">
              <span>${esc(l.date)} · ${esc(l.kind)} ${l.units ? `${l.units}u` : ""}</span>
              <span class="num">${l.amount < 0 ? "-" : ""}${fmtINR(Math.abs(l.amount))}</span>
            </div>`).join("")}
        </div>`;
    })()}
    ${[p.phone, p.email, p.upi_id, p.tax_id, p.important_date, p.address, p.website].some(Boolean) ? `
      <div class="card" style="background:var(--bg);box-shadow:none;font-size:12.5px;">
        ${[p.phone && `<div>📞 <strong>Phone:</strong> ${esc(p.phone)}</div>`,
           p.email && `<div>✉ <strong>Email:</strong> ${esc(p.email)}</div>`,
           p.upi_id && `<div>💳 <strong>UPI:</strong> ${esc(p.upi_id)}</div>`,
           p.tax_id && `<div>🪪 <strong>PAN/Tax ID:</strong> ${esc(p.tax_id)}</div>`,
           p.important_date && `<div>📅 <strong>Important Date:</strong> ${esc(p.important_date)}</div>`,
           p.address && `<div>📍 <strong>Address:</strong> ${esc(p.address)}</div>`,
           p.website && safeUrl(p.website) && `<div>🔗 <strong>Portal:</strong> <a href="${esc(safeUrl(p.website))}" target="_blank" rel="noopener">${esc(p.website)}</a></div>`].filter(Boolean).join("")}
      </div>` : ""}

    <div class="stack" style="gap:6px;">
      <strong style="font-size:13px;">Relationships &amp; Links (${allLinks.length})</strong>
      ${allLinks.length === 0 ? `<span class="muted" style="font-size:12px;">No relationships linked yet.</span>` : allLinks.map((l) => {
        const meta = formatLinkMeta(l);
        return `
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;padding:6px 8px;border:1px solid var(--rule);border-radius:6px;gap:8px;">
          <div class="clickable" data-jump-per="${esc(l.targetId)}">
            ${esc(linkLabel(l.type))}: <strong>${esc(l.target.name)}</strong>
            ${meta ? `<div class="muted" style="font-size:11px;">${esc(meta)}</div>` : ""}
          </div>
          ${l.direct ? `<div style="display:flex;gap:4px;"><button class="btn btn-ghost btn-sm" data-ed-link="${esc(l.type)}:${esc(l.targetId)}">Edit</button><button class="btn btn-ghost btn-sm" data-del-link="${esc(l.type)}:${esc(l.targetId)}">Remove</button></div>` : `<span class="muted" style="font-size:11px;">(auto)</span>`}
        </div>`;
      }).join("")}
      ${others.length ? `
        <div class="card stack" style="gap:8px;background:var(--bg);box-shadow:none;padding:10px;margin-top:4px;">
          <div class="grid-2">
            <div class="form-row"><label>Relationship</label><select id="pdLinkType">${LINK_TYPES.map((lt) => `<option value="${lt.id}">${esc(lt.label)}</option>`).join("")}</select></div>
            <div class="form-row"><label>Entity / Person / Place</label><select id="pdLinkTarget">${others.map((o) => `<option value="${esc(o.person_id)}">${esc(o.name)}</option>`).join("")}</select></div>
          </div>
          <div id="pdLinkMetaFields"></div>
          <button class="btn btn-outline btn-sm" id="pdAddLink" style="align-self:flex-start;">+ Save Link</button>
        </div>` : ""}
    </div>

    ${ownedAccs.length ? `
      <div class="stack" style="gap:4px;">
        <strong style="font-size:13px;">Linked Ledger Accounts (${ownedAccs.length})</strong>
        ${ownedAccs.map((a) => `<div class="clickable" data-pd-acc="${esc(a.account_id)}" style="display:flex;justify-content:space-between;font-size:12.5px;padding:4px 6px;border:1px solid var(--rule);border-radius:6px;"><span>${esc(a.name)}</span><span class="num">${fmtINR(a.balance)}</span></div>`).join("")}
      </div>` : ""}

    ${(linkedSplits.length || incSum || expSum || iouNet) ? `
      <div class="card" style="background:var(--bg);box-shadow:none;font-size:12.5px;">
        <strong>Finance Summary:</strong> Income ${fmtINR(incSum)} · Spend ${fmtINR(expSum)} · Open IOU ${iouNet >= 0 ? "+" : "-"}${fmtINR(Math.abs(iouNet))}
      </div>` : ""}
    ${(() => {
      const entAtts = state.attachments.filter((a) => a.parent_id === personId);
      return `
        <div class="stack" style="gap:6px;">
          <strong style="font-size:13px;">Documents &amp; Warranty Invoices (${entAtts.length})</strong>
          ${entAtts.map((a) => {
            const href = safeUrl(a.drive_url);
            return href
              ? `<a href="${esc(href)}" target="_blank" rel="noopener" style="font-size:12.5px;color:var(--accent);">${esc(a.file_name)}</a>`
              : `<span class="muted" style="font-size:12.5px;">${esc(a.file_name)} (invalid URL)</span>`;
          }).join("")}
          <div style="display:flex;gap:8px;align-items:center;">
            <input type="file" id="pdAttFile" accept="image/*,.pdf" />
            <button type="button" class="btn btn-outline btn-sm" id="pdAttUpload">Upload</button>
          </div>
        </div>`;
    })()}
    <div style="display:flex;justify-content:flex-end;">
      <button type="button" class="btn btn-ghost btn-sm" id="pdDeleteEnt" style="color:var(--over);">Delete Entity</button>
    </div>
    ${(() => {
      const lGoals = state.goals.filter((g) => (g.linked_entity_ids || "").split(",").includes(personId));
      const lTasks = state.tasks.filter((t) => t.status !== "done" && `${t.title} ${t.project}`.toLowerCase().includes(p.name.trim().toLowerCase()));
      const recentSplits = linkedSplits.slice().sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 6);
      if (!lGoals.length && !lTasks.length && !recentSplits.length) return "";
      return `
        <div class="card stack" style="background:var(--bg);box-shadow:none;font-size:12px;gap:6px;">
          <strong>Unified Activity &amp; Links</strong>
          ${lGoals.length ? `<div>🎯 <strong>Goals:</strong> ${lGoals.map((g) => esc(g.name)).join(", ")}</div>` : ""}
          ${lTasks.length ? `<div>✅ <strong>Open Tasks (${lTasks.length}):</strong> ${lTasks.slice(0, 4).map((t) => esc(t.title)).join(" · ")}</div>` : ""}
          ${recentSplits.map((s) => `
            <div class="clickable" data-open-txn-ent="${esc(s.txn_id)}" style="display:flex;justify-content:space-between;border-top:1px solid var(--rule);padding-top:4px;">
              <span>${esc(s.date)} · ${esc(s.title)}</span>
              <span class="num">${fmtINR(s.amount)}</span>
            </div>`).join("")}
        </div>`;
    })()}
  `);

  if ($("pdNewRelHere")) $("pdNewRelHere").onclick = () => openPeopleDrawer({
    blueprint_id: bpId === "bp_platform" ? "bp_broker_rel" : "bp_bank_rel",
    ...(bpId === "bp_platform" ? { platform_entity_id: personId } : { bank_entity_id: personId }),
  });
  $("drawerBody").querySelectorAll("[data-add-svc-inst]").forEach((b) => {
    b.onclick = () => openAccountFormDrawer(null, { blueprint_id: b.dataset.addSvcInst, institution_id: personId });
  });
  $("drawerBody").querySelectorAll("[data-add-svc-rel]").forEach((b) => {
    b.onclick = () => openAccountFormDrawer(null, { blueprint_id: b.dataset.addSvcRel, relationship_id: personId });
  });
  $("drawerBody").querySelectorAll("[data-pd-acc]").forEach((el) => {
    el.onclick = () => openAccountFormDrawer(el.dataset.pdAcc);
  });
  if ($("pdAttUpload")) $("pdAttUpload").onclick = async () => {
    const f = $("pdAttFile")?.files?.[0];
    if (!f) return toast("Select a file first");
    $("pdAttUpload").disabled = true; $("pdAttUpload").textContent = "Uploading...";
    try {
      await state.adapter.uploadAttachment("entity", personId, f);
      toast("Document uploaded");
      await loadAll();
      openPersonDetailDrawer(personId);
    } finally {
      if ($("pdAttUpload")) { $("pdAttUpload").disabled = false; $("pdAttUpload").textContent = "Upload"; }
    }
  };
  if ($("pdDeleteEnt")) $("pdDeleteEnt").onclick = async () => {
    if (linkedSplits.length || ownedAccs.length) return toast("Cannot delete: linked to accounts or splits (use Archive instead)");
    if (!confirm(`Delete "${p.name}"?`)) return;
    try {
      await state.adapter.deletePerson(personId);
      closeDrawer();
      toast("Deleted");
      await loadAll();
    } catch (err) {
      toast(err?.message || "Cannot delete entity — archive it instead");
    }
  };
  $("drawerBody").querySelectorAll("[data-open-txn-ent]").forEach((el) => {
    el.onclick = () => openSplitDrawer(el.dataset.openTxnEnt);
  });

  if ($("pdStatement")) $("pdStatement").onclick = () => openEntityStatementDrawer(personId);
  $("pdEdit").onclick = () => openEditPersonDrawer(personId);
  $("pdFocusTree").onclick = () => {
    state.treeFocusId = personId;
    state.peopleView = "tree";
    closeDrawer();
    render();
  };
  $("drawerBody").querySelectorAll("[data-jump-per]").forEach((el) => {
    el.onclick = () => openPersonDetailDrawer(el.dataset.jumpPer);
  });
  function renderLinkMetaInputs(prefill = {}) {
    const host = $("pdLinkMetaFields");
    if (!host) return;
    const t = $("pdLinkType").value;
    if (t === "spouse_of") {
      host.innerHTML = `
        <div class="grid-2">
          <div class="form-row"><label>Marriage Date</label><input type="date" id="pdStart" value="${esc(prefill.start_date || "")}" /></div>
          <div class="form-row"><label>Note (optional)</label><input type="text" id="pdRole" value="${esc(prefill.role || "")}" placeholder="e.g., Anniversary note" /></div>
        </div>`;
    } else if (t === "works_at") {
      const isCur = prefill.is_current !== undefined ? prefill.is_current : true;
      host.innerHTML = `
        <div class="grid-2">
          <div class="form-row"><label>Role / Designation</label><input type="text" id="pdRole" value="${esc(prefill.role || "")}" placeholder="e.g., Software Engineer" /></div>
          <div class="form-row"><label>Joining Date</label><input type="date" id="pdStart" value="${esc(prefill.start_date || "")}" /></div>
        </div>
        <div class="grid-2" style="align-items:center;">
          <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;"><input type="checkbox" id="pdCur" ${isCur ? "checked" : ""} /> Currently working here</label>
          <div class="form-row"><label>Separation Date</label><input type="date" id="pdEnd" value="${esc(prefill.end_date || "")}" ${isCur ? "disabled" : ""} /></div>
        </div>`;
      $("pdCur").onchange = () => { $("pdEnd").disabled = $("pdCur").checked; if ($("pdCur").checked) $("pdEnd").value = ""; };
    } else {
      host.innerHTML = `
        <div class="grid-2">
          <div class="form-row"><label>Start Date (optional)</label><input type="date" id="pdStart" value="${esc(prefill.start_date || "")}" /></div>
          <div class="form-row"><label>Note / Context (optional)</label><input type="text" id="pdRole" value="${esc(prefill.role || "")}" placeholder="e.g., College friend, Landlord" /></div>
        </div>`;
    }
  }
  if ($("pdLinkType")) {
    renderLinkMetaInputs();
    $("pdLinkType").onchange = () => renderLinkMetaInputs();
  }
  $("drawerBody").querySelectorAll("[data-ed-link]").forEach((b) => {
    b.onclick = () => {
      const [t, tid] = b.dataset.edLink.split(":");
      const existing = parsePersonLinks(p.links).find((l) => l.type === t && l.targetId === tid);
      if (!existing || !$("pdLinkType")) return;
      $("pdLinkType").value = existing.type;
      $("pdLinkTarget").value = existing.targetId;
      renderLinkMetaInputs(existing);
    };
  });
  $("drawerBody").querySelectorAll("[data-del-link]").forEach((b) => {
    b.onclick = async () => {
      const [t, tid] = b.dataset.delLink.split(":");
      const next = parsePersonLinks(p.links).filter((l) => !(l.type === t && l.targetId === tid));
      await state.adapter.updatePerson(personId, { links: serializePersonLinks(next) });
      await loadAll();
      openPersonDetailDrawer(personId);
    };
  });
  if ($("pdAddLink")) $("pdAddLink").onclick = async () => {
    const newLink = {
      type: $("pdLinkType").value,
      targetId: $("pdLinkTarget").value,
      start_date: $("pdStart")?.value || "",
      end_date: $("pdEnd")?.value || "",
      is_current: Boolean($("pdCur")?.checked),
      role: $("pdRole")?.value.trim() || "",
    };
    const next = [...parsePersonLinks(p.links), newLink];
    await state.adapter.updatePerson(personId, { links: serializePersonLinks(next) });
    toast("Relationship saved");
    await loadAll();
    openPersonDetailDrawer(personId);
  };
}

function buildEntityStatementRows(personName, opts = {}) {
  const txnById = new Map(state.txns.map((t) => [t.txn_id, t]));
  const accById = new Map(state.accounts.map((a) => [a.account_id, a]));
  return buildEntityStatementRowsPure(personName, state.splits, txnById, accById, { ...opts, people: state.people });
}

function openCashRepaymentDrawer(personName, onDone = null) {
  const cashAcc = state.accounts.find((a) => a.account_id === "acc_cash" || a.type === "cash") || state.accounts[0];
  openDrawer(`Log Cash Entry — ${personName}`, `
    <p class="muted" style="margin:0;">Quickly record cash paid back to or received from <strong>${esc(personName)}</strong> (writes both the Cash transaction and its linked balance entry).</p>
    <div class="grid-2">
      <div class="form-row"><label>Date</label><input type="date" id="crDate" value="${todayISO()}" /></div>
      <div class="form-row"><label>Amount (INR)</label><input type="number" step="0.01" id="crAmt" placeholder="e.g., 30000" /></div>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>Direction</label>
        <select id="crRole">
          <option value="iou_repayment">Paid back (I gave cash)</option>
          <option value="iou_received">Got back (They gave cash)</option>
          <option value="receivable">Lent (I gave cash)</option>
          <option value="payable">Borrowed (They gave cash)</option>
        </select>
      </div>
      <div class="form-row"><label>Account</label>
        <select id="crAcc">
          ${state.accounts.filter((a) => a.status !== "closed").map((a) => `<option value="${esc(a.account_id)}" ${a.account_id === cashAcc?.account_id ? "selected" : ""}>${esc(formatAccountWithOwner(a, state.people))}</option>`).join("")}
        </select>
      </div>
    </div>
    <div class="form-row"><label>Note / Source Context</label><input type="text" id="crNote" placeholder="e.g., From Axis ATM 3x10k on same day" /></div>
    <button class="btn btn-primary" id="crSave">Save Entry</button>
  `);
  $("crSave").onclick = async () => {
    const amt = Number($("crAmt").value || 0);
    if (!amt || amt <= 0) return toast("Enter a valid amount");
    const role = $("crRole").value;
    const isIn = role === "iou_received" || role === "payable";
    const dt = $("crDate").value || todayISO();
    const note = $("crNote").value.trim();
    const accId = $("crAcc").value;
    const title = `${uiOwnerLabel(role)} — ${personName}`;
    $("crSave").disabled = true;
    $("crSave").textContent = "Saving...";
    try {
      const created = await state.adapter.addBankTransaction({
        date: dt,
        account_id: accId,
        amount: amt,
        direction: isIn ? "credit" : "debit",
        raw_description: `${title}${note ? ` (${note})` : ""}`,
        source: "manual",
        type: role,
        merchant: personName,
      });
      await state.adapter.saveTransactionSplits(created.txn_id, [{
        date: dt,
        category: "",
        subcategory: "",
        title,
        amount: amt,
        owner: role,
        person: personName,
        note,
        tags: role === "iou_repayment" ? "iou-repayment" : "",
        settled_status: "open",
      }], "split");
      toast(`Saved ${fmtINR(amt)} for ${personName}`);
      await loadAll();
      if (typeof onDone === "function") onDone();
      else closeDrawer();
    } finally {
      if ($("crSave")) { $("crSave").disabled = false; $("crSave").textContent = "Save Entry"; }
    }
  };
}

function openEntityStatementDrawer(personId = null, personNameOverride = "") {
  const personObj = personId ? state.people.find((x) => x.person_id === personId) : null;
  const name = (personObj?.name || personNameOverride || "").trim();
  if (!name) return;
  let iouOnly = true;
  let includeSettled = true;
  let newestFirst = true;
  let fromDate = "";
  let toDate = "";
  let search = "";

  const renderStmt = () => {
    const { rows, finalBalance, totalPlus, totalMinus } = buildEntityStatementRows(name, { iouOnly, includeSettled, fromDate, toDate, search });
    const displayRows = newestFirst ? rows.slice().reverse() : rows;
    const balColor = finalBalance >= 0 ? "var(--ok)" : "var(--over)";
    const balLabel = finalBalance === 0
      ? "Settled (₹0)"
      : (finalBalance > 0 ? `Owes you ${fmtINR(finalBalance)}` : `You owe ${fmtINR(-finalBalance)}`);

    openDrawer(`${name} — Statement`, `
      <div class="stack" style="gap:10px;">
        <div class="strip stmt-kpi-strip">
          <div class="stat-card"><b style="color:${balColor};">${fmtINR(Math.abs(finalBalance))}</b><span>${esc(balLabel)}</span></div>
          <div class="stat-card"><b style="color:var(--ok);">+${fmtINR(totalPlus)}</b><span>Total + (Lent / Paid back)</span></div>
          <div class="stat-card"><b style="color:var(--over);">−${fmtINR(totalMinus)}</b><span>Total − (Borrowed / Got back)</span></div>
          <div class="stat-card"><b>${rows.length}</b><span>Rows</span></div>
        </div>

        <div class="toolbar" style="margin-bottom:0;flex-wrap:wrap;gap:6px;">
          <button type="button" class="chip ${iouOnly ? "active" : ""}" id="stIouOnly">Balance items</button>
          <button type="button" class="chip ${!iouOnly ? "active" : ""}" id="stAllSplits">All history</button>
          <button type="button" class="chip ${includeSettled ? "active" : ""}" id="stIncSettled">Include Settled</button>
          <button type="button" class="chip ${newestFirst ? "active" : ""}" id="stSortOrder">${newestFirst ? "Newest First" : "Oldest First"}</button>
          <button type="button" class="btn btn-primary btn-sm" id="stLogCash">+ Log Cash Entry</button>
          <button type="button" class="btn btn-outline btn-sm" id="stExportCsv" style="margin-left:auto;">Export CSV</button>
          ${personObj ? `<button type="button" class="btn btn-ghost btn-sm" id="stBackProfile">← Profile</button>` : ""}
        </div>

        <div class="toolbar" style="margin-bottom:0;flex-wrap:wrap;gap:6px;">
          <input type="date" id="stFrom" value="${esc(fromDate)}" style="max-width:135px;padding:4px 6px;font-size:12px;" />
          <input type="date" id="stTo" value="${esc(toDate)}" style="max-width:135px;padding:4px 6px;font-size:12px;" />
          <input type="text" id="stSearch" value="${esc(search)}" placeholder="Search title, note, amount..." style="max-width:230px;padding:4px 8px;font-size:12px;" />
          ${(fromDate || toDate || search) ? `<button type="button" class="btn btn-ghost btn-sm" id="stClear">Clear</button>` : ""}
        </div>

        <div class="card" style="padding:0;overflow-x:auto;">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Account</th>
                <th>Description / Note</th>
                <th>Role</th>
                <th class="num">Change</th>
                <th class="num">Running Bal</th>
              </tr>
            </thead>
            <tbody>
              ${displayRows.length === 0
                ? `<tr><td colspan="6" class="muted" style="text-align:center;padding:24px;">No matching entries for ${esc(name)}.</td></tr>`
                : displayRows.map((r) => {
                    const chgStr = !r.isIOU
                      ? `<span class="muted">${fmtINR(r.amount)}</span>`
                      : (r.delta >= 0
                        ? `<span style="color:var(--ok);">+${fmtINR(r.delta)}</span>`
                        : `<span style="color:var(--over);">−${fmtINR(-r.delta)}</span>`);
                    const rbStr = r.running === 0
                      ? fmtINR(0)
                      : (r.running > 0 ? `+${fmtINR(r.running)}` : `−${fmtINR(-r.running)}`);
                    return `
                      <tr class="clickable" data-stmt-txn="${esc(r.txn_id)}">
                        <td style="white-space:nowrap;">${esc(r.date)}</td>
                        <td class="muted" style="white-space:nowrap;">${esc(r.account)}</td>
                        <td>
                          <strong>${esc(r.title)}</strong>
                          ${r.note ? `<div class="muted" style="font-size:11px;margin:0;">${esc(r.note)}</div>` : ""}
                        </td>
                        <td style="white-space:nowrap;">
                          <span class="tag tag-${esc(r.owner || "Low")}">${esc(r.roleLabel)}</span>
                          ${r.settled ? `<span class="tag tag-Low" style="margin-left:3px;">settled</span>` : ""}
                        </td>
                        <td class="num">${chgStr}</td>
                        <td class="num" style="font-weight:600;color:${r.running >= 0 ? "var(--ok)" : "var(--over)"};">${rbStr}</td>
                      </tr>`;
                  }).join("")}
            </tbody>
          </table>
        </div>
        <div class="muted" style="font-size:11.5px;margin:0;">
          <strong>+</strong> means ${esc(name)} owes you (or you paid back). <strong>−</strong> means you owe ${esc(name)} (or they paid back). Click any row to inspect or edit.
        </div>
      </div>
    `, true);

    $("stIouOnly").onclick = () => { iouOnly = true; renderStmt(); };
    $("stAllSplits").onclick = () => { iouOnly = false; renderStmt(); };
    $("stIncSettled").onclick = () => { includeSettled = !includeSettled; renderStmt(); };
    $("stSortOrder").onclick = () => { newestFirst = !newestFirst; renderStmt(); };
    $("stFrom").onchange = (e) => { fromDate = e.target.value; renderStmt(); };
    $("stTo").onchange = (e) => { toDate = e.target.value; renderStmt(); };
    $("stSearch").oninput = (e) => { search = e.target.value; renderStmt(); setTimeout(() => { const el = $("stSearch"); if (el) { el.focus(); el.setSelectionRange(search.length, search.length); } }, 0); };
    if ($("stClear")) $("stClear").onclick = () => { fromDate = ""; toDate = ""; search = ""; renderStmt(); };
    $("stLogCash").onclick = () => openCashRepaymentDrawer(name, () => openEntityStatementDrawer(personId, name));
    if ($("stBackProfile")) $("stBackProfile").onclick = () => openPersonDetailDrawer(personObj.person_id);
    $("stExportCsv").onclick = () => {
      const lines = [
        ["date", "account", "title", "note", "role", "settled", "change_signed", "running_balance"].join(","),
        ...rows.map((r) => [
          r.date,
          `"${String(r.account).replace(/"/g, '""')}"`,
          `"${String(r.title).replace(/"/g, '""')}"`,
          `"${String(r.note).replace(/"/g, '""')}"`,
          r.roleLabel,
          r.settled ? "settled" : "open",
          r.isIOU ? r.delta : 0,
          r.running,
        ].join(",")),
      ];
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
      a.download = `statement-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${todayISO()}.csv`;
      a.click();
    };
    $("drawerBody").querySelectorAll("[data-stmt-txn]").forEach((tr) => {
      tr.onclick = () => openSplitDrawer(tr.dataset.stmtTxn);
    });
  };
  renderStmt();
}

/* ---------------- DRAWERS ---------------- */
function openDrawer(title, html, wide = false) {
  if (!history.state?.drawer) {
    history.pushState({ route: state.route, drawer: true }, "", `#${state.route}`);
  }
  $("drawer").classList.toggle("wide", Boolean(wide));
  $("drawerTitle").textContent = title;
  $("drawerBody").innerHTML = html;
  $("drawerBackdrop").classList.remove("hidden");
  $("drawer").classList.remove("hidden");
}

function closeDrawer(fromPop = false) {
  if ($("drawer").classList.contains("hidden")) return;
  $("drawer").classList.remove("wide");
  $("drawerBackdrop").classList.add("hidden");
  $("drawer").classList.add("hidden");
  if (!fromPop && history.state?.drawer) {
    history.back();
  }
}

function openTaskDrawer(taskId) {
  const t = state.tasks.find((x) => x.id === taskId);
  if (!t) return;
  openDrawer("Task Detail", `
    <div class="form-row"><label>Title</label><input type="text" id="edTitle" value="${esc(t.title)}" /></div>
    <div class="form-row"><label>Next Action</label><textarea id="edAction" rows="3">${esc(t.next_action)}</textarea></div>
    <div class="grid-2">
      <div class="form-row"><label>Priority</label><select id="edPri">${PRIORITIES.map((p) => `<option ${p === t.priority ? "selected" : ""}>${p}</option>`).join("")}</select></div>
      <div class="form-row"><label>Domain</label><select id="edDom">${DOMAINS.map((d) => `<option ${d === t.domain ? "selected" : ""}>${d}</option>`).join("")}</select></div>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>Project</label><input type="text" id="edProj" value="${esc(t.project)}" /></div>
      <div class="form-row"><label>Due Date</label><input type="date" id="edDue" value="${esc(t.due_date)}" /></div>
    </div>
    <div style="display:flex;gap:8px;margin-top:8px;">
      <button class="btn btn-primary" id="saveTaskEdit">Save Changes</button>
      <button class="btn btn-outline" id="markTaskDone">${t.status === "done" ? "Reopen" : "Mark Done"}</button>
    </div>
  `);
  $("saveTaskEdit").onclick = async () => {
    await state.adapter.updateTask(t.id, {
      title: $("edTitle").value,
      next_action: $("edAction").value,
      priority: $("edPri").value,
      domain: $("edDom").value,
      project: $("edProj").value,
      due_date: $("edDue").value,
    });
    closeDrawer();
    toast("Task updated");
    await loadAll();
  };
  $("markTaskDone").onclick = async () => {
    await state.adapter.updateTask(t.id, { status: t.status === "done" ? "open" : "done" });
    closeDrawer();
    toast("Status updated");
    await loadAll();
  };
}

function openNewTaskDrawer(prefillTitle = "", inboxId = null) {
  openDrawer("New Task", `
    <div class="form-row"><label>Title</label><input type="text" id="ntTitle" value="${esc(prefillTitle)}" placeholder="What needs doing?" /></div>
    <div class="form-row"><label>Next Action</label><textarea id="ntAction" rows="2" placeholder="Concrete next step..."></textarea></div>
    <div class="grid-2">
      <div class="form-row"><label>Priority</label><select id="ntPri">${PRIORITIES.map((p) => `<option ${p === "Medium" ? "selected" : ""}>${p}</option>`).join("")}</select></div>
      <div class="form-row"><label>Domain</label><select id="ntDom">${DOMAINS.map((d) => `<option>${d}</option>`).join("")}</select></div>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>Project</label><input type="text" id="ntProj" value="Personal" /></div>
      <div class="form-row"><label>Due Date</label><input type="date" id="ntDue" /></div>
    </div>
    <button class="btn btn-primary" id="ntSubmit">Create Task</button>
  `);
  $("ntSubmit").onclick = async () => {
    const title = $("ntTitle").value.trim();
    if (!title) return;
    const created = await state.adapter.addTask({
      title, next_action: $("ntAction").value, priority: $("ntPri").value,
      domain: $("ntDom").value, project: $("ntProj").value, due_date: $("ntDue").value,
    });
    if (inboxId) await state.adapter.updateInboxStatus(inboxId, "converted", created.id);
    closeDrawer();
    toast("Task created");
    await loadAll();
  };
}

function openNewTxnDrawer(prefillDesc = "", prefillAmt = "", inboxId = null) {
  const activeAccs = state.accounts.filter((a) => a.status !== "closed");
  openDrawer("Log Transaction", `
    <div class="grid-3">
      <div class="form-row"><label>Date</label><input type="date" id="txDate" value="${todayISO()}" /></div>
      <div class="form-row"><label>Time</label><input type="time" id="txTime" value="${nowTimeLocal()}" /></div>
      <div class="form-row"><label>Direction</label>
        <select id="txType">
          <option value="expense">Money Out (Debit)</option>
          <option value="income">Money In (Credit)</option>
          <option value="iou_paid_by_other">Paid by Someone Else (IOU)</option>
        </select>
      </div>
    </div>
    <div class="grid-2" id="txAccRow">
      <div class="form-row"><label>Account</label><select id="txAcc">${activeAccs.map((a) => `<option value="${esc(a.account_id)}">${esc(a.name)}</option>`).join("")}</select></div>
      <div class="form-row"><label>Amount (INR)</label><input type="number" id="txAmt" step="0.01" value="${esc(prefillAmt)}" placeholder="0.00" /></div>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>Merchant (optional)</label><input type="text" id="txMerch" placeholder="e.g., Blinkit, Swiggy" /></div>
      <div class="form-row"><label>Group (optional)</label><select id="txGrp"><option value="">None</option>${state.groups.map((g) => `<option value="${esc(g.group_id)}">${esc(g.name)}</option>`).join("")}</select></div>
    </div>
    <div class="form-row"><label>Raw Description</label><input type="text" id="txDesc" value="${esc(prefillDesc)}" placeholder="e.g., UPI/Blinkit groceries + snacks" /></div>
    <button class="btn btn-primary" id="txSubmit">Save &amp; Categorize</button>
  `);
  $("txType").onchange = () => {
    const isOther = $("txType").value === "iou_paid_by_other";
    $("txAcc").disabled = isOther;
  };
  $("txSubmit").onclick = async () => {
    const amt = Number($("txAmt").value);
    const tType = $("txType").value;
    if (!amt || amt <= 0) return toast("Enter a valid amount");
    const created = await state.adapter.addBankTransaction({
      date: $("txDate").value,
      time: $("txTime").value,
      account_id: tType === "iou_paid_by_other" ? "" : $("txAcc").value,
      amount: amt,
      direction: tType === "income" ? "credit" : "debit",
      raw_description: $("txDesc").value,
      type: tType,
      merchant: $("txMerch").value,
      group_id: $("txGrp").value,
    });
    if (inboxId) await state.adapter.updateInboxStatus(inboxId, "converted", created.txn_id);
    closeDrawer();
    toast("Transaction saved");
    await loadAll();
    openSplitDrawer(created.txn_id);
  };
}

function openEditTxnDrawer(txnId) {
  const txn = state.txns.find((t) => t.txn_id === txnId);
  if (!txn) return;
  const activeAccs = state.accounts.filter((a) => a.status !== "closed" || a.account_id === txn.account_id);
  openDrawer("Edit Transaction", `
    <div class="grid-3">
      <div class="form-row"><label>Date</label><input type="date" id="etxDate" value="${esc(txn.date)}" /></div>
      <div class="form-row"><label>Time</label><input type="time" id="etxTime" value="${esc(txn.time || "")}" /></div>
      <div class="form-row"><label>Direction</label>
        <select id="etxType">
          <option value="expense" ${txn.type === "expense" ? "selected" : ""}>Money Out (Debit)</option>
          <option value="income" ${txn.type === "income" ? "selected" : ""}>Money In (Credit)</option>
          <option value="iou_paid_by_other" ${txn.type === "iou_paid_by_other" ? "selected" : ""}>Paid by Someone Else (IOU)</option>
          ${["transfer", "investment_purchase", "cc_payment", "settlement"].includes(txn.type) ? `<option value="${esc(txn.type)}" selected>${esc(txn.type)}</option>` : ""}
        </select>
      </div>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>Account</label><select id="etxAcc" ${txn.type === "iou_paid_by_other" ? "disabled" : ""}>${activeAccs.map((a) => `<option value="${esc(a.account_id)}" ${a.account_id === txn.account_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
      <div class="form-row"><label>Amount (INR)</label><input type="number" id="etxAmt" step="0.01" value="${esc(txn.amount)}" /></div>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>Merchant (optional)</label><input type="text" id="etxMerch" value="${esc(txn.merchant || "")}" /></div>
      <div class="form-row"><label>Group (optional)</label><select id="etxGrp"><option value="">None</option>${state.groups.map((g) => `<option value="${esc(g.group_id)}" ${g.group_id === txn.group_id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></div>
    </div>
    <div class="form-row"><label>Raw Description</label><input type="text" id="etxDesc" value="${esc(txn.raw_description || "")}" /></div>
    <div style="display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap;">
      <button class="btn btn-ghost" id="etxDelete" style="color:var(--over);">Delete Transaction</button>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-outline" id="etxBack">Back to Splits</button>
        <button class="btn btn-primary" id="etxSave">Save Changes</button>
      </div>
    </div>
  `);
  $("etxType").onchange = () => {
    $("etxAcc").disabled = $("etxType").value === "iou_paid_by_other";
  };
  $("etxBack").onclick = () => openSplitDrawer(txnId);
  $("etxSave").onclick = async () => {
    const amt = Number($("etxAmt").value);
    const tType = $("etxType").value;
    if (!amt || amt <= 0) return toast("Enter a valid amount");
    await state.adapter.updateBankTransaction(txnId, {
      date: $("etxDate").value,
      time: $("etxTime").value,
      type: tType,
      direction: tType === "income" ? "credit" : (tType === "expense" || tType === "iou_paid_by_other" ? "debit" : txn.direction),
      account_id: tType === "iou_paid_by_other" ? "" : $("etxAcc").value,
      amount: amt,
      merchant: $("etxMerch").value.trim(),
      group_id: $("etxGrp").value,
      raw_description: $("etxDesc").value.trim(),
    });
    toast("Transaction updated");
    await loadAll();
    openSplitDrawer(txnId);
  };
  $("etxDelete").onclick = async () => {
    const snapTxn = state.txns.find((t) => t.txn_id === txnId);
    const snapSplits = state.splits.filter((s) => s.txn_id === txnId).map((s) => ({ ...s }));
    const msg = snapSplits.length
      ? `Delete this transaction and ${snapSplits.length} split${snapSplits.length === 1 ? "" : "s"}? (You can Undo for 8s)`
      : "Delete this transaction? (You can Undo for 8s)";
    if (!confirm(msg)) return;
    await state.adapter.deleteBankTransaction(txnId);
    closeDrawer();
    await loadAll();
    toast("Transaction deleted", snapTxn ? {
      undoLabel: "Undo",
      duration: 8000,
      onUndo: async () => {
        const added = await state.adapter.addBankTransactionsBatch([{ ...snapTxn }]);
        const restoredId = added?.[0]?.txn_id || snapTxn.txn_id;
        if (snapSplits.length && typeof state.adapter.restoreSplitsBatch === "function") {
          await state.adapter.restoreSplitsBatch(snapSplits.map((s) => ({ ...s, txn_id: restoredId })));
        }
        await loadAll();
        toast("Transaction restored");
      },
    } : null);
  };
}

async function saveTxnSplitsAndCounterparts(targetTxn, rowTemplates) {
  const oldChildren = state.txns
    .filter((t) => t.transfer_ref === targetTxn.txn_id && (t.source === "split_xfer" || t.source === "split_tds"))
    .map((t) => t.txn_id);

  // Write new state & counterparts FIRST before removing old synthetic peers (P1-3 safer ordering)
  if (
    rowTemplates.length === 1 &&
    rowTemplates[0].owner === "xfer" &&
    rowTemplates[0].target_account_id &&
    Math.abs(Number(rowTemplates[0].amount || 0) - Number(targetTxn.amount || 0)) < 0.01
  ) {
    const r = rowTemplates[0];
    const xType = r.transfer_type || "transfer";
    const label = xType === "cc_payment" ? "CC Bill Payment" : xType === "investment_purchase" ? "Investment Purchase" : "Transfer";
    const cpId = `txn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    await state.adapter.addBankTransactionsBatch([{
      txn_id: cpId,
      date: targetTxn.date,
      time: targetTxn.time || "",
      account_id: r.target_account_id,
      amount: Number(targetTxn.amount),
      direction: targetTxn.direction === "debit" ? "credit" : "debit",
      raw_description: `${label} ${targetTxn.direction === "debit" ? "in" : "out"}: ${r.title || targetTxn.raw_description}`,
      source: "split_xfer",
      reconcile_status: "ignored",
      type: xType,
      transfer_ref: targetTxn.txn_id,
      holding_entity_id: r.holding_entity_id || "",
      units: r.units || "",
    }]);
    await state.adapter.updateBankTransaction(targetTxn.txn_id, {
      reconcile_status: "ignored",
      type: xType,
      transfer_ref: cpId,
      holding_entity_id: "",
      units: "",
    });
    await state.adapter.saveTransactionSplits(targetTxn.txn_id, []);
    if (oldChildren.length) await state.adapter.deleteBankTransactionsBatch(oldChildren);
    return;
  }

  await state.adapter.saveTransactionSplits(targetTxn.txn_id, rowTemplates);
  const childTxns = [];
  rowTemplates.forEach((r) => {
    if (r.owner === "xfer" && r.target_account_id && Number(r.amount || 0) > 0) {
      const xType = r.transfer_type || "investment_purchase";
      const label = xType === "cc_payment" ? "CC Bill Payment" : xType === "investment_purchase" ? "Investment Purchase" : "Transfer";
      childTxns.push({
        date: targetTxn.date,
        time: targetTxn.time || "",
        account_id: r.target_account_id,
        amount: Number(r.amount),
        direction: targetTxn.direction === "debit" ? "credit" : "debit",
        raw_description: `${label} ${targetTxn.direction === "debit" ? "in" : "out"}: ${r.title || targetTxn.raw_description}`,
        source: "split_xfer",
        reconcile_status: "ignored",
        type: xType,
        transfer_ref: targetTxn.txn_id,
        holding_entity_id: r.holding_entity_id || "",
        units: r.units || "",
      });
    }
    if (r.owner === "self" && Number(r.tds_amount || 0) > 0 && r.tds_account_id) {
      childTxns.push({
        date: targetTxn.date,
        time: targetTxn.time || "",
        account_id: r.tds_account_id,
        amount: Number(r.tds_amount),
        direction: "credit",
        raw_description: `TDS Tax Credit: ${r.title || targetTxn.raw_description}`,
        source: "split_tds",
        reconcile_status: "ignored",
        type: "tds_credit",
        transfer_ref: targetTxn.txn_id,
        holding_entity_id: r.holding_entity_id || "",
        units: "",
      });
    }
  });
  if (childTxns.length) {
    await state.adapter.addBankTransactionsBatch(childTxns);
  }
  if (oldChildren.length) {
    await state.adapter.deleteBankTransactionsBatch(oldChildren);
  }
}

function openSplitDrawer(txnId, preselectedSimilarIds = null, fromSelection = false) {
  const txn = state.txns.find((t) => t.txn_id === txnId);
  if (!txn) return;
  const isPaidByOther = txn.type === "iou_paid_by_other";
  const isIncome = txn.type === "income" || (txn.direction === "credit" && txn.type !== "iou_paid_by_other");
  const baseDesc = normTxnDesc(txn);
  const preSet = Array.isArray(preselectedSimilarIds) && preselectedSimilarIds.length ? new Set(preselectedSimilarIds) : null;
  const preSelectedTxns = preSet
    ? state.txns.filter((t) => preSet.has(t.txn_id) && t.txn_id !== txnId && t.direction === txn.direction && t.type !== "iou_paid_by_other")
    : [];
  const simDesc = state.txns.filter((t) =>
    t.txn_id !== txnId &&
    t.direction === txn.direction &&
    t.reconcile_status === "unsplit" &&
    t.type !== "iou_paid_by_other" &&
    normTxnDesc(t) === baseDesc
  );
  const simDescAmt = simDesc.filter((t) => Math.abs(Number(t.amount) - Number(txn.amount)) < 0.01);
  let applySimilarMode = fromSelection && preSelectedTxns.length
    ? "selected"
    : preSet
      ? (state.ledgerGroupBy === "desc_amt" && simDescAmt.length ? "desc_amt" : "desc")
      : (simDescAmt.length ? "desc_amt" : "desc");
  let applySimilarChecked = Boolean((fromSelection && preSelectedTxns.length) || (preSet && simDesc.length));
  let addingPersonIdx = null;
  const getSimilarTargets = () => {
    if (applySimilarMode === "selected") return preSelectedTxns;
    return applySimilarMode === "desc_amt" ? simDescAmt : simDesc;
  };
  const getParentCats = () => {
    const activeCats = state.categories.filter((c) => (c.status || "active") !== "archived");
    return activeCats.filter((c) => !c.parent_id && (isIncome ? c.kind === "income" : c.kind !== "income"));
  };
  const defaultCat = () => getParentCats()[0]?.name || (isIncome ? "Salary" : "Other");
  let rows = state.splits.filter((s) => s.txn_id === txnId).map((s) => ({ ...s }));
  if (rows.length === 0) {
    rows = isPaidByOther
      ? [
          { title: txn.raw_description, amount: txn.amount / 2, category: "Food & Groceries", owner: "self", person: "", need_tier: "Essential", tags: "", group_id: txn.group_id || "" },
          { title: `Owed for ${txn.raw_description}`, amount: txn.amount / 2, category: "Other", owner: "payable", person: "", need_tier: "Essential", tags: "", group_id: txn.group_id || "" },
        ]
      : [{ title: txn.raw_description, amount: txn.amount, category: isIncome ? defaultCat() : "Other", owner: "self", person: "", need_tier: isIncome ? "" : "Essential", tags: "", group_id: txn.group_id || "" }];
  }

  function toggleTag(idx, tagVal) {
    const cur = new Set((rows[idx].tags || "").split(",").map((x) => x.trim()).filter(Boolean));
    if (cur.has(tagVal)) cur.delete(tagVal);
    else cur.add(tagVal);
    rows[idx].tags = [...cur].join(",");
  }

  function renderSplitBody() {
    const totalSplit = rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);
    const rem = Number(txn.amount) - totalSplit;
    const atts = state.attachments.filter((a) => a.parent_id === txnId);
    const activePeople = state.people.filter((p) => (p.status || "active") !== "archived" && isFinanceCounterpartyEntity(p)).sort((a, b) => a.name.localeCompare(b.name));

    const accDisplay = isPaidByOther ? "Paid by Someone Else" : accLabel(txn.account_id);
    const refHint = state.refHintMap ? findReferenceHint(txn, state.refHintMap) : null;
    $("drawerBody").innerHTML = `
      <div class="card" style="background:var(--bg);box-shadow:none;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <div>
            <div class="muted" style="margin:0;">${esc(txn.date)}${txn.time ? ` · ${esc(txn.time)}` : ""} · ${esc(accDisplay)}${txn.merchant ? ` · ${esc(txn.merchant)}` : ""}</div>
            <strong>${esc(txn.raw_description)}</strong>
            <div class="mono-num" style="font-size:18px;margin-top:4px;font-weight:600;">${fmtINR(txn.amount)}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${!isPaidByOther && txn.reconcile_status !== "ignored" ? `<button class="btn btn-outline btn-sm" id="btnConvertXfer">Mark Moved</button>` : ""}
            <button class="btn btn-outline btn-sm" id="btnEditTxn">Edit Txn</button>
          </div>
        </div>
        ${refHint ? `
          <div class="hint-pill" style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span>💡 <strong>${esc(refHint.source)} hint:</strong> ${esc([refHint.cat, refHint.sub].filter(Boolean).join(" / "))}${refHint.title ? ` — ${esc(refHint.title)}` : ""}${refHint.note ? ` (${esc(refHint.note.slice(0, 48))})` : ""}${refHint.ambiguous ? ` [${refHint.count} matches]` : ""}</span>
            <button type="button" class="btn btn-outline btn-sm" id="btnApplyRefHint" style="padding:2px 8px;font-size:11px;">Apply Hint</button>
          </div>` : ""}
      </div>

      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        <span class="muted" style="font-size:11.5px;margin:0;">Presets:</span>
        ${isIncome
          ? `<button type="button" class="pill" data-preset="salary_breakdown">Salary Breakdown</button>`
          : `<button type="button" class="pill" data-preset="equal_n">Equal N-way Split</button><button type="button" class="pill" data-preset="quarter_family">1/4 Household + 3/4 Family</button>`}
      </div>

      <div class="awareness-banner ${Math.abs(rem) < 0.01 ? "ok" : "warn"}">
        <span>Remaining to allocate:</span>
        <strong>${fmtINR(rem)}</strong>
      </div>

      <div class="stack" id="splitRows">
        ${rows.map((r, idx) => {
          const isSelf = (r.owner || "self") === "self";
          const isReimb = r.owner === "reimbursement";
          const isXferRole = r.owner === "xfer";
          const isFeeRole = r.owner === "holding_fee";
          const activeCats = state.categories.filter((c) => (c.status || "active") !== "archived");
          const parentCats = getParentCats();
          const catNames = isReimb ? ["Reimbursement"] : [...new Set(parentCats.map((c) => c.name))];
          if (isFeeRole && !catNames.includes("Investment Fees")) catNames.unshift("Investment Fees");
          const matchingParents = parentCats.filter((c) => c.name === r.category);
          const matchingIds = new Set(matchingParents.map((c) => c.category_id));
          const seenSub = new Set();
          const subCats = activeCats.filter((c) => matchingIds.has(c.parent_id) && !seenSub.has(c.name) && seenSub.add(c.name));
          const ownerChoices = isIncome
            ? [["self", "Income (Household)"], ["xfer", "Moved / Sale Return"], ["reimbursement", "Owed back to me (Reimb.)"], ["iou_received", "Got back (Paid back)"], ["payable", "Borrowed (I owe them)"]]
            : [["self", "Expense (Household)"], ["xfer", "Moved / Investment Buy"], ["holding_fee", "Investment Fee"], ["receivable", "Lent / Paid for them"], ["iou_repayment", "Paid back (I owe less)"], ["payable", "Borrowed"]];
          const ownerTypeLabel = isReimb ? "Reimbursement (Not Income)"
            : isFeeRole ? "Investment Fee (Holding Cost)"
            : r.owner === "iou_repayment" ? "IOU Repayment (Paying Back)"
            : r.owner === "iou_received" ? "IOU Received (Paid Back)"
            : esc(r.owner);
          const activeTags = new Set((r.tags || "").split(",").map((x) => x.trim()).filter(Boolean));
          const activeGroups = state.groups.filter((g) => (g.status || "active") !== "archived");
          const otherAccs = state.accounts.filter((a) => a.status !== "closed" && a.account_id !== txn.account_id);
          const taxAccs = state.accounts.filter((a) => a.status !== "closed");
          const holdingEnts = activePeople.filter((p) => p.kind === "entity" || isHoldingEntity(p));
          const hStats = r.holding_entity_id ? computeHoldingStats(r.holding_entity_id) : null;
          const saleUnits = Number(r.units || 0);
          const estSaleCost = hStats && hStats.avgPrice > 0 && saleUnits > 0 ? Math.round(hStats.avgPrice * saleUnits * 100) / 100 : 0;
          const relevantGroups = isSelf ? state.tagGroups.filter((g) => (g.status || "active") !== "archived" && (!g.suggested_categories || g.suggested_categories.split(",").map((c) => c.trim()).includes(r.category))) : [];
          return `
          <div class="split-row" data-idx="${idx}">
            <div class="grid-2">
              <div class="form-row"><label>Title / Note</label><input type="text" data-f="title" value="${esc(r.title)}" /></div>
              <div class="form-row"><label>Amount</label><input type="number" step="0.01" data-f="amount" value="${esc(r.amount)}" /></div>
            </div>
            <div class="grid-3">
              <div class="form-row"><label>Role / Owner</label><select data-f="owner">${ownerChoices.map(([ov, ol]) => `<option value="${ov}" ${ov === (r.owner || "self") ? "selected" : ""}>${ol}</option>`).join("")}</select></div>
              ${isXferRole ? `
                <div class="form-row"><label>Transfer Type</label><select data-f="transfer_type">
                  <option value="investment_purchase" ${(r.transfer_type || "investment_purchase") === "investment_purchase" ? "selected" : ""}>${isIncome ? "Sale / Redemption" : "Investment Purchase"}</option>
                  <option value="transfer" ${r.transfer_type === "transfer" ? "selected" : ""}>Self Transfer</option>
                  <option value="cc_payment" ${r.transfer_type === "cc_payment" ? "selected" : ""}>Credit Card Bill Payment</option>
                </select></div>
                <div class="form-row"><label>${isIncome ? "From Custody Account" : "To Account / Custody"}</label><select data-f="target_account_id">
                  <option value="">Select Account...</option>
                  ${otherAccs.map((a) => `<option value="${esc(a.account_id)}" ${a.account_id === r.target_account_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
                </select></div>` : `
                <div class="form-row"><label>${isSelf ? "Category" : "Category (optional)"}</label><select data-f="category" ${isReimb ? "disabled" : ""}>${!isSelf ? `<option value="" ${!r.category ? "selected" : ""}>None</option>` : ""}${catNames.map((c) => `<option ${c === r.category ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
                <div class="form-row"><label>Subcategory</label><select data-f="subcategory" ${isReimb ? "disabled" : ""}>
                  <option value="">None</option>
                  ${subCats.map((sc) => `<option ${sc.name === r.subcategory ? "selected" : ""}>${esc(sc.name)}</option>`).join("")}
                  ${r.subcategory && !subCats.some((sc) => sc.name === r.subcategory) ? `<option selected>${esc(r.subcategory)}</option>` : ""}
                  ${!isReimb ? `<option value="__new__">+ Add subcategory...</option>` : ""}
                </select></div>`}
            </div>
            ${isXferRole ? "" : `
              <div class="grid-3">
                ${isSelf && !isIncome
                  ? `<div class="form-row"><label>Need Tier</label><select data-f="need_tier">${NEED_TIERS.map((n) => `<option ${n === (r.need_tier || "Essential") ? "selected" : ""}>${n}</option>`).join("")}</select></div>`
                  : isSelf ? `<div class="form-row"><label>Type</label><input type="text" value="Income" disabled /></div>` : `<div class="form-row"><label>Type</label><input type="text" value="${ownerTypeLabel}" disabled /></div>`}
                <div class="form-row"><label>${isIncome && isSelf ? "From / Entity (Company)" : "Person / Entity"}</label><select data-f="person">
                  <option value="">None</option>
                  ${activePeople.map((p) => `<option value="${esc(p.name)}" ${p.name === r.person ? "selected" : ""}>${esc(p.name)}${p.kind && p.kind !== "person" ? ` (${esc(p.kind)})` : ""}</option>`).join("")}
                  ${r.person && !activePeople.some((p) => p.name === r.person) ? `<option value="${esc(r.person)}" selected>${esc(r.person)}</option>` : ""}
                  <option value="__new_person__">+ Add person / entity...</option>
                </select></div>
                <div class="form-row"><label>Group</label><select data-f="group_id"><option value="">None</option>${activeGroups.map((g) => `<option value="${esc(g.group_id)}" ${g.group_id === r.group_id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></div>
              </div>`}
            <div class="grid-2">
              <div class="form-row"><label>Holding Entity ${isFeeRole ? "(for return tracking)" : "(optional)"}</label><select data-f="holding_entity_id">
                <option value="">None</option>
                ${holdingEnts.map((p) => `<option value="${esc(p.person_id)}" ${p.person_id === r.holding_entity_id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
              </select></div>
              ${isXferRole || (!isFeeRole && !isIncome)
                ? `<div class="form-row"><label>${isIncome ? "Units Sold" : "Units"}</label><input type="number" step="0.0001" data-f="units" value="${esc(r.units || "")}" placeholder="e.g., 42" /></div>`
                : isSelf && isIncome
                  ? `<div class="form-row"><label>TDS Deducted (₹)</label><input type="number" step="0.01" data-f="tds_amount" value="${esc(r.tds_amount || "")}" placeholder="0" /></div>`
                  : `<div></div>`}
            </div>
            ${isSelf && isIncome && Number(r.tds_amount || 0) > 0 ? `
              <div class="grid-2" style="align-items:center;">
                <div class="form-row"><label>TDS / 26AS Tax Account</label><select data-f="tds_account_id">
                  <option value="">Select Tax Asset Account...</option>
                  ${taxAccs.map((a) => `<option value="${esc(a.account_id)}" ${(a.account_id === r.tds_account_id || (!r.tds_account_id && a.type === "tax_asset")) ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
                </select></div>
                <div class="muted" style="font-size:12px;">Gross Income: <strong>${fmtINR(Number(r.amount || 0) + Number(r.tds_amount || 0))}</strong></div>
              </div>` : ""}
            ${isXferRole && isIncome && estSaleCost > 0 ? (() => {
              const diff = Math.round((Number(txn.amount || 0) - estSaleCost) * 100) / 100;
              return `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;padding:6px 8px;background:var(--surface);border:1px solid var(--rule);border-radius:6px;">
                  <span>Cost Basis (${saleUnits}u @ ${fmtINR(hStats.avgPrice)}): <strong>${fmtINR(estSaleCost)}</strong></span>
                  <button type="button" class="btn btn-outline btn-sm" data-sale-split="${idx}">Split Principal &amp; ${diff >= 0 ? "Gain" : "Loss"} (${diff >= 0 ? "+" : "-"}${fmtINR(Math.abs(diff))})</button>
                </div>`;
            })() : ""}
            ${addingPersonIdx === idx ? `
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:8px;background:var(--surface);border:1px solid var(--rule);border-radius:6px;">
                <input type="text" id="newPerInlineName" placeholder="Person / company / entity name..." style="flex:2;min-width:140px;" />
                <select id="newPerInlineKind" style="flex:1;min-width:110px;">
                  ${ENTITY_KINDS.map((k) => `<option value="${k}" ${k === "person" ? "selected" : ""}>${k}</option>`).join("")}
                </select>
                <button type="button" class="btn btn-primary btn-sm" id="newPerInlineSave">Add</button>
                <button type="button" class="btn btn-ghost btn-sm" id="newPerInlineCancel">Cancel</button>
              </div>` : ""}
            ${relevantGroups.map((g) => `
              <div class="pill-row">
                <span class="muted" style="font-size:11px;">${esc(g.name)}:</span>
                ${g.values.split(",").map((v) => v.trim()).filter(Boolean).map((v) => {
                  const tagKey = `${g.name}:${v}`;
                  return `<button type="button" class="pill ${activeTags.has(tagKey) ? "on" : ""}" data-tag-idx="${idx}" data-tag-val="${esc(tagKey)}">${esc(v)}</button>`;
                }).join("")}
              </div>`).join("")}
            <button class="btn btn-ghost btn-sm" data-del-split="${idx}" style="align-self:flex-end;">Remove</button>
          </div>`;
        }).join("")}
      </div>

      ${(preSelectedTxns.length || simDesc.length) ? (() => {
        const targetList = getSimilarTargets();
        const modeOpts = [
          ...(preSelectedTxns.length ? [["selected", `Selected Rows (${preSelectedTxns.length})`]] : []),
          ...(simDescAmt.length ? [["desc_amt", `Same Desc + Amount (${simDescAmt.length})`]] : []),
          ...(simDesc.length && simDesc.length !== simDescAmt.length ? [["desc", `Same Description (${simDesc.length})`]] : simDesc.length && !simDescAmt.length ? [["desc", `Same Description (${simDesc.length})`]] : []),
        ];
        return `
        <div class="card" style="padding:10px 12px;background:var(--bg);box-shadow:none;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <label style="display:flex;align-items:center;gap:8px;margin:0;cursor:pointer;font-size:12.5px;">
            <input type="checkbox" id="applySimilarChk" ${applySimilarChecked ? "checked" : ""} />
            <span>Also apply to <strong>${targetList.length}</strong> other ${applySimilarMode === "selected" ? "selected" : "pending"} txn${targetList.length === 1 ? "" : "s"}</span>
          </label>
          ${modeOpts.length > 1 ? `
            <select id="applySimilarMode" style="width:auto;padding:3px 8px;font-size:12px;">
              ${modeOpts.map(([val, lab]) => `<option value="${val}" ${applySimilarMode === val ? "selected" : ""}>${lab}</option>`).join("")}
            </select>` : `<span class="muted" style="font-size:11.5px;">${modeOpts[0]?.[1] || ""}</span>`}
        </div>`;
      })() : ""}

      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-outline btn-sm" id="addSplitRow">+ Add Split</button>
        ${isIncome ? "" : `<button class="btn btn-outline btn-sm" id="splitEquallyBtn">Split Equally w/ Friends</button>`}
        <button class="btn btn-primary" id="saveSplits" style="margin-left:auto;">Save Splits</button>
      </div>

      <hr style="border:0;border-top:1px solid var(--rule);" />
      <div class="stack" style="gap:8px;">
        <strong style="font-size:13px;">Receipts &amp; Attachments (${atts.length})</strong>
        ${atts.map((a) => {
          const href = safeUrl(a.drive_url);
          return href
            ? `<a href="${esc(href)}" target="_blank" rel="noopener" style="font-size:12.5px;color:var(--accent);">${esc(a.file_name)}</a>`
            : `<span class="muted" style="font-size:12.5px;">${esc(a.file_name)} (invalid URL)</span>`;
        }).join("")}
        <div style="display:flex;gap:8px;align-items:center;">
          <input type="file" id="attFile" accept="image/*,.pdf" />
          <button class="btn btn-outline btn-sm" id="attUpload">Upload</button>
        </div>
      </div>
    `;

    $("btnEditTxn").onclick = () => openEditTxnDrawer(txnId);
    if ($("btnApplyRefHint") && refHint) $("btnApplyRefHint").onclick = () => {
      if (rows[0]) {
        if (refHint.title) rows[0].title = refHint.title;
        if (refHint.note) rows[0].note = `${refHint.source}: ${refHint.note}`.slice(0, 140);
        const matchCat = getParentCats().find((c) => c.name.toLowerCase() === refHint.cat.toLowerCase());
        if (matchCat) rows[0].category = matchCat.name;
      }
      renderSplitBody();
    };
    $("drawerBody").querySelectorAll("[data-preset]").forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.preset;
        const n = key === "equal_n" ? Number(prompt("Split equally how many ways?", "4") || 0) : 2;
        if (key === "equal_n" && (!n || n < 2)) return;
        const presetRows = buildSplitPresetRows(key, txn.amount, { n, baseTitle: txn.merchant || normTxnDesc(txn), groupId: txn.group_id || "" });
        if (presetRows.length) {
          rows = presetRows.map((pr) => ({ need_tier: isIncome ? "" : "Essential", tags: "", group_id: txn.group_id || "", ...pr }));
          renderSplitBody();
        }
      };
    });
    if ($("btnConvertXfer")) $("btnConvertXfer").onclick = () => {
      const bulkTargets = applySimilarChecked ? getSimilarTargets() : [];
      openConvertTransferDrawer(txnId, bulkTargets, fromSelection);
    };

    $("drawerBody").querySelectorAll(".split-row").forEach((el) => {
      const idx = Number(el.dataset.idx);
      el.querySelectorAll("[data-f]").forEach((inp) => {
        const handler = async () => {
          if (inp.dataset.f === "person" && inp.value === "__new_person__") {
            addingPersonIdx = idx;
            renderSplitBody();
            setTimeout(() => $("newPerInlineName")?.focus(), 0);
            return;
          }
          if (inp.dataset.f === "subcategory" && inp.value === "__new__") {
            const name = prompt(`New subcategory under ${rows[idx].category}:`);
            if (!name || !name.trim()) { rows[idx].subcategory = ""; renderSplitBody(); return; }
            let pObj = getParentCats().find((c) => c.name === rows[idx].category);
            if (!pObj) {
              pObj = await state.adapter.addCategory({ name: rows[idx].category, parent_id: "", kind: isIncome ? "income" : "expense" });
            }
            await state.adapter.addCategory({ name: name.trim(), parent_id: pObj.category_id, kind: pObj.kind || (isIncome ? "income" : "expense") });
            state.categories = await state.adapter.listCategories();
            rows[idx].subcategory = name.trim();
            renderSplitBody();
            return;
          }
          rows[idx][inp.dataset.f] = inp.dataset.f === "amount" ? Number(inp.value) : inp.value;
          if (inp.dataset.f === "category" || inp.dataset.f === "holding_entity_id" || inp.dataset.f === "units") {
            if (inp.dataset.f === "category") rows[idx].subcategory = "";
            if (inp.dataset.f !== "units") { renderSplitBody(); return; }
          }
          if (inp.dataset.f === "tds_amount") {
            const wasEmpty = !el.querySelector("[data-f='tds_account_id']");
            if (Number(inp.value || 0) > 0 && wasEmpty) {
              if (!rows[idx].tds_account_id) rows[idx].tds_account_id = state.accounts.find((a) => a.status !== "closed" && a.type === "tax_asset")?.account_id || "";
              renderSplitBody();
              return;
            }
          }
          if (inp.dataset.f === "owner") {
            if (inp.value === "reimbursement") { rows[idx].category = "Reimbursement"; rows[idx].subcategory = ""; }
            else if (inp.value === "holding_fee") { rows[idx].category = "Investment Fees"; rows[idx].subcategory = ""; }
            else if (inp.value === "xfer") {
              rows[idx].category = ""; rows[idx].subcategory = "";
              if (!rows[idx].transfer_type) rows[idx].transfer_type = "investment_purchase";
              if (!rows[idx].target_account_id) rows[idx].target_account_id = state.accounts.find((a) => a.status !== "closed" && a.account_id !== txn.account_id && ["demat", "investment", "fd", "rd"].includes(a.type))?.account_id || "";
            }
            else if (inp.value !== "self") { rows[idx].category = ""; rows[idx].subcategory = ""; }
            else if (!rows[idx].category || rows[idx].category === "Reimbursement") { rows[idx].category = isIncome ? defaultCat() : "Other"; }
            renderSplitBody();
            return;
          }
          const newRem = Number(txn.amount) - rows.reduce((s, x) => s + Number(x.amount || 0), 0);
          const banner = $("drawerBody").querySelector(".awareness-banner");
          banner.className = `awareness-banner ${Math.abs(newRem) < 0.01 ? "ok" : "warn"}`;
          banner.querySelector("strong").textContent = fmtINR(newRem);
        };
        if (inp.tagName === "SELECT") inp.onchange = handler;
        else inp.oninput = handler;
      });
    });

    if ($("newPerInlineSave")) $("newPerInlineSave").onclick = async () => {
      const name = $("newPerInlineName").value.trim();
      if (!name) return toast("Enter a name");
      const kind = $("newPerInlineKind").value || "person";
      await state.adapter.addPerson(name, "", kind);
      state.people = await state.adapter.listPeople();
      if (addingPersonIdx !== null && rows[addingPersonIdx]) rows[addingPersonIdx].person = name;
      addingPersonIdx = null;
      renderSplitBody();
    };
    if ($("newPerInlineCancel")) $("newPerInlineCancel").onclick = () => {
      addingPersonIdx = null;
      renderSplitBody();
    };

    $("drawerBody").querySelectorAll("[data-tag-val]").forEach((b) => {
      b.onclick = () => { toggleTag(Number(b.dataset.tagIdx), b.dataset.tagVal); renderSplitBody(); };
    });

    $("drawerBody").querySelectorAll("[data-del-split]").forEach((b) => {
      b.onclick = () => { rows.splice(Number(b.dataset.delSplit), 1); renderSplitBody(); };
    });
    $("drawerBody").querySelectorAll("[data-sale-split]").forEach((b) => {
      b.onclick = () => {
        const sIdx = Number(b.dataset.saleSplit);
        const row = rows[sIdx];
        if (!row?.holding_entity_id) return;
        const st = computeHoldingStats(row.holding_entity_id);
        const u = Number(row.units || 0);
        if (!u || st.avgPrice <= 0) return;
        const cost = Math.round(u * st.avgPrice * 100) / 100;
        const proceeds = Number(txn.amount || 0);
        const gain = Math.round((proceeds - cost) * 100) / 100;
        const entName = state.people.find((p) => p.person_id === row.holding_entity_id)?.name || "Holding";
        row.amount = cost;
        rows = rows.slice(0, sIdx + 1);
        if (Math.abs(gain) >= 0.01) {
          rows.push({
            title: `${gain >= 0 ? "Realized Gain" : "Realized Loss"}: ${entName}`,
            amount: gain,
            category: defaultCat(),
            owner: "self",
            person: "",
            need_tier: "",
            tags: "",
            group_id: txn.group_id || "",
            holding_entity_id: row.holding_entity_id,
          });
        }
        renderSplitBody();
      };
    });

    $("addSplitRow").onclick = () => {
      const remNow = Math.max(0, Number(txn.amount) - rows.reduce((s, x) => s + Number(x.amount || 0), 0));
      rows.push({ title: "", amount: remNow, category: isIncome ? defaultCat() : "Other", owner: "self", person: "", need_tier: isIncome ? "" : "Essential", tags: "", group_id: txn.group_id || "" });
      renderSplitBody();
    };

    if ($("splitEquallyBtn")) $("splitEquallyBtn").onclick = () => {
      const names = prompt("Enter friend names separated by commas (Me is included automatically):", "Rahul");
      if (names === null) return;
      const friends = names.split(",").map((s) => s.trim()).filter(Boolean);
      const count = friends.length + 1;
      const share = Math.round((Number(txn.amount) / count) * 100) / 100;
      const selfShare = Math.round((Number(txn.amount) - share * friends.length) * 100) / 100;
      rows = [
        { title: txn.raw_description, amount: selfShare, category: "Food", owner: "self", person: "", need_tier: "Essential", tags: "", group_id: txn.group_id || "" },
        ...friends.map((f) => ({ title: txn.raw_description, amount: share, category: "Other", owner: "receivable", person: f, need_tier: "Essential", tags: "", group_id: txn.group_id || "" })),
      ];
      renderSplitBody();
    };

    if ($("applySimilarChk")) $("applySimilarChk").onchange = (e) => {
      applySimilarChecked = e.target.checked;
    };
    if ($("applySimilarMode")) $("applySimilarMode").onchange = (e) => {
      applySimilarMode = e.target.value;
      renderSplitBody();
    };

    $("saveSplits").onclick = async () => {
      for (const r of rows) {
        if (r.person && r.person.trim()) await state.adapter.addPerson(r.person.trim(), "", isIncome ? "company" : "person");
        if (Number(r.tds_amount || 0) > 0 && !r.tds_account_id) {
          r.tds_account_id = state.accounts.find((a) => a.status !== "closed" && a.type === "tax_asset")?.account_id || "";
          if (!r.tds_account_id) return toast("Select a TDS / 26AS Tax Asset account for TDS");
        }
      }
      await saveTxnSplitsAndCounterparts(txn, rows);
      let extraCount = 0;
      if (applySimilarChecked) {
        const targets = getSimilarTargets();
        const baseAmt = Number(txn.amount || 0);
        for (const t2 of targets) {
          const t2Amt = Number(t2.amount || 0);
          let scaledRows;
          if (Math.abs(t2Amt - baseAmt) < 0.01 || baseAmt <= 0) {
            scaledRows = rows.map((r) => ({ ...r, title: r.title === txn.raw_description ? t2.raw_description : r.title, group_id: r.group_id || t2.group_id || "" }));
          } else {
            let running = 0;
            scaledRows = rows.map((r, i) => {
              const isLast = i === rows.length - 1;
              const amt = isLast ? Math.round((t2Amt - running) * 100) / 100 : Math.round((t2Amt * (Number(r.amount || 0) / baseAmt)) * 100) / 100;
              running += amt;
              return { ...r, amount: amt, title: r.title === txn.raw_description ? t2.raw_description : r.title, group_id: r.group_id || t2.group_id || "" };
            });
          }
          await saveTxnSplitsAndCounterparts(t2, scaledRows);
          extraCount += 1;
        }
      }
      if (fromSelection) state.selectedTxns.clear();
      closeDrawer();
      toast(extraCount ? `Saved ${1 + extraCount} transactions` : "Saved");
      await loadAll();
    };

    $("attUpload").onclick = async () => {
      const f = $("attFile").files?.[0];
      if (!f) return toast("Select an image or PDF first");
      $("attUpload").disabled = true;
      $("attUpload").textContent = "Uploading...";
      try {
        await state.adapter.uploadAttachment("txn", txnId, f);
        toast("Uploaded attachment");
        await loadAll();
        openSplitDrawer(txnId);
      } finally {
        if ($("attUpload")) { $("attUpload").disabled = false; $("attUpload").textContent = "Upload"; }
      }
    };
  }

  openDrawer("Categorize & Itemize", "");
  renderSplitBody();
}

function openReviewTransferDrawer(debId, credId) {
  const deb = state.txns.find((t) => t.txn_id === debId);
  const cred = state.txns.find((t) => t.txn_id === credId);
  if (!deb || !cred) return;
  const accMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a.name]));
  openDrawer("Review Possible Transfer", `
    <p class="muted">Compare both entries in full before linking them as a single Transfer.</p>
    <div class="card stack" style="background:var(--bg);box-shadow:none;gap:4px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="tag tag-over">Outgoing (Debit)</span>
        <strong style="font-family:'IBM Plex Mono',monospace;color:var(--over);">-${fmtINR(deb.amount)}</strong>
      </div>
      <div><strong>${esc(accMap[deb.account_id] || deb.account_id)}</strong> · ${esc(deb.date)}${deb.time ? ` ${esc(deb.time)}` : ""}</div>
      <div style="font-size:13px;">${esc(deb.raw_description)}</div>
      ${deb.merchant ? `<div class="muted" style="font-size:12px;">Merchant: ${esc(deb.merchant)}</div>` : ""}
    </div>
    <div class="card stack" style="background:var(--bg);box-shadow:none;gap:4px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="tag tag-ok">Incoming (Credit)</span>
        <strong style="font-family:'IBM Plex Mono',monospace;color:var(--ok);">+${fmtINR(cred.amount)}</strong>
      </div>
      <div><strong>${esc(accMap[cred.account_id] || cred.account_id)}</strong> · ${esc(cred.date)}${cred.time ? ` ${esc(cred.time)}` : ""}</div>
      <div style="font-size:13px;">${esc(cred.raw_description)}</div>
      ${cred.merchant ? `<div class="muted" style="font-size:12px;">Merchant: ${esc(cred.merchant)}</div>` : ""}
    </div>
    <div class="form-row"><label>Transfer Type</label>
      <select id="rvXferType">
        <option value="transfer">Self Transfer</option>
        <option value="investment_purchase">Investment Purchase</option>
        <option value="cc_payment">Credit Card Bill Payment</option>
      </select>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
      <button class="btn btn-ghost" id="rvXferNot">Not a Transfer</button>
      <button class="btn btn-ghost" id="rvXferRej">Reject Match</button>
      <button class="btn btn-primary" id="rvXferApp">Approve &amp; Link Transfer</button>
    </div>
  `);
  $("rvXferNot").onclick = async () => {
    const dis = getDismissedXferData();
    dis.notXfer.add(debId);
    dis.notXfer.add(credId);
    await saveDismissedXferData(dis);
    closeDrawer();
    toast("Excluded from future transfer suggestions");
    render();
  };
  $("rvXferRej").onclick = async () => {
    const dis = getDismissedXferData();
    dis.pairs.add(`${debId}|${credId}`);
    dis.sigs.add(getXferSig(deb, cred));
    await saveDismissedXferData(dis);
    closeDrawer();
    toast("Match rejected");
    render();
  };
  $("rvXferApp").onclick = async () => {
    const xType = $("rvXferType").value;
    await state.adapter.updateBankTransaction(debId, { reconcile_status: "ignored", type: xType, transfer_ref: credId });
    await state.adapter.updateBankTransaction(credId, { reconcile_status: "ignored", type: xType, transfer_ref: debId });
    closeDrawer();
    toast("Transfer linked & approved");
    await loadAll();
  };
}

function openConvertTransferDrawer(txnId, bulkTargets = [], fromSelection = false) {
  const txn = state.txns.find((t) => t.txn_id === txnId);
  if (!txn) return;
  const bulkList = (bulkTargets || []).filter((t) => t && t.txn_id !== txnId && t.reconcile_status !== "ignored" && t.type !== "iou_paid_by_other");
  let applyBulkXfer = bulkList.length > 0;
  const targets = state.accounts.filter((a) => a.status !== "closed" && a.account_id !== txn.account_id);
  const accMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a.name]));
  const srcName = accMap[txn.account_id] || txn.account_id;
  const oppDir = txn.direction === "debit" ? "credit" : "debit";
  const candidates = state.txns
    .filter((o) => o.txn_id !== txnId && o.account_id !== txn.account_id && o.direction === oppDir && !o.transfer_ref)
    .slice()
    .sort((a, b) => {
      const aExact = Math.abs(Number(a.amount) - Number(txn.amount)) < 0.01 ? 0 : 1;
      const bExact = Math.abs(Number(b.amount) - Number(txn.amount)) < 0.01 ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      return Math.abs(new Date(a.date) - new Date(txn.date)) - Math.abs(new Date(b.date) - new Date(txn.date));
    });
  const hasExactMatch = candidates.some((c) => Math.abs(Number(c.amount) - Number(txn.amount)) < 0.01);
  let linkMode = (!applyBulkXfer && hasExactMatch) ? "existing" : "new";

  openDrawer("Convert to Transfer / Investment", `
    <p class="muted">Link this transaction to its counterpart on another account — either map to an already-imported transaction or create a new counterpart entry.</p>
    <div class="card" style="background:var(--bg);box-shadow:none;">
      <div class="muted">${esc(txn.date)} · ${esc(srcName)} · ${txn.direction === "credit" ? "Credit" : "Debit"}</div>
      <strong>${esc(txn.raw_description)}</strong>
      <div style="font-family:'IBM Plex Mono',monospace;font-size:16px;margin-top:4px;">${fmtINR(txn.amount)}</div>
    </div>
    ${bulkList.length ? `
      <div class="card" style="padding:10px 12px;background:var(--bg);box-shadow:none;">
        <label style="display:flex;align-items:center;gap:8px;margin:0;cursor:pointer;font-size:12.5px;">
          <input type="checkbox" id="cxBulkChk" ${applyBulkXfer ? "checked" : ""} />
          <span>Also convert <strong>${bulkList.length}</strong> other selected transaction${bulkList.length === 1 ? "" : "s"} to Transfer</span>
        </label>
      </div>` : ""}
    <div class="form-row"><label>Transfer Type</label>
      <select id="cxType">
        <option value="transfer">Self Transfer</option>
        <option value="investment_purchase">Investment Purchase</option>
        <option value="cc_payment">Credit Card Bill Payment</option>
      </select>
    </div>
    <div class="toolbar" style="margin-bottom:0;">
      <button type="button" class="chip ${linkMode === "existing" ? "active" : ""}" id="cxTabExist">Map to Existing (${candidates.length})</button>
      <button type="button" class="chip ${linkMode === "new" ? "active" : ""}" id="cxTabNew">Create New Counterpart</button>
    </div>
    <div id="cxExistPane" class="form-row ${linkMode === "existing" ? "" : "hidden"}">
      <label>Select Counterpart Transaction (${oppDir === "credit" ? "Credit" : "Debit"} on another account)</label>
      <select id="cxExistTxn">
        ${candidates.length === 0 ? `<option value="">No unlinked ${oppDir} transactions found</option>` : candidates.slice(0, 60).map((c) => `
          <option value="${esc(c.txn_id)}">${esc(c.date)} · ${esc(accMap[c.account_id] || c.account_id)} · ${fmtINR(c.amount)} · ${esc((c.raw_description || "").slice(0, 42))}</option>
        `).join("")}
      </select>
    </div>
    <div id="cxNewPane" class="form-row ${linkMode === "new" ? "" : "hidden"}">
      <label>${txn.direction === "debit" ? "Destination Account (Receives Money / Asset)" : "Source Account (Sent Money)"}</label>
      <select id="cxTarget">
        ${targets.map((a) => `<option value="${esc(a.account_id)}">${esc(a.name)} (${esc(a.type)})</option>`).join("")}
      </select>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>Holding Entity (optional)</label>
        <select id="cxHoldEnt">
          <option value="">None</option>
          ${state.people.filter((p) => (p.status || "active") !== "archived" && (p.kind === "entity" || isHoldingEntity(p))).map((p) => `<option value="${esc(p.person_id)}">${esc(p.name)}</option>`).join("")}
        </select>
      </div>
      <div class="form-row"><label>Units (optional)</label><input type="number" step="0.0001" id="cxUnits" placeholder="e.g., 42" /></div>
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="btn btn-outline" id="cxBack">Back</button>
      <button class="btn btn-primary" id="cxSave">Link Transfer</button>
    </div>
  `);
  const setLinkMode = (m) => {
    linkMode = m;
    $("cxTabExist").classList.toggle("active", m === "existing");
    $("cxTabNew").classList.toggle("active", m === "new");
    $("cxExistPane").classList.toggle("hidden", m !== "existing");
    $("cxNewPane").classList.toggle("hidden", m !== "new");
  };
  if ($("cxBulkChk")) $("cxBulkChk").onchange = (e) => { applyBulkXfer = e.target.checked; };
  $("cxTabExist").onclick = () => setLinkMode("existing");
  $("cxTabNew").onclick = () => setLinkMode("new");
  $("cxBack").onclick = () => openSplitDrawer(txnId, bulkList.map((b) => b.txn_id), fromSelection);
  $("cxSave").onclick = async () => {
    const xType = $("cxType").value;
    const label = xType === "cc_payment" ? "CC Bill Payment" : xType === "investment_purchase" ? "Investment Purchase" : "Transfer";
    if (linkMode === "existing") {
      const otherId = $("cxExistTxn").value;
      if (!otherId) return toast("Select an existing counterpart transaction");
      const holdEntId = $("cxHoldEnt")?.value || "";
      const holdUnits = $("cxUnits")?.value.trim() || "";
      const accTypeMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a.type]));
      const isCust = (aid) => ["investment", "demat", "fd", "rd", "tax_asset"].includes(accTypeMap[aid]);
      const otherTxn = state.txns.find((t) => t.txn_id === otherId);
      const txnIsCust = isCust(txn.account_id) && (!otherTxn || !isCust(otherTxn.account_id));
      await state.adapter.saveTransactionSplits(txnId, []);
      await state.adapter.saveTransactionSplits(otherId, []);
      await state.adapter.updateBankTransaction(txnId, {
        reconcile_status: "ignored", type: xType, transfer_ref: otherId,
        holding_entity_id: txnIsCust ? holdEntId : "", units: txnIsCust ? holdUnits : "",
      });
      await state.adapter.updateBankTransaction(otherId, {
        reconcile_status: "ignored", type: xType, transfer_ref: txnId,
        holding_entity_id: !txnIsCust ? holdEntId : "", units: !txnIsCust ? holdUnits : "",
      });
      closeDrawer();
      toast("Linked existing transactions as Transfer");
      await loadAll();
      return;
    }
    const targetId = $("cxTarget").value;
    if (!targetId) return toast("Select a target account");
    const holdEntId = $("cxHoldEnt")?.value || "";
    const holdUnits = $("cxUnits")?.value.trim() || "";
    const batch = applyBulkXfer ? [txn, ...bulkList] : [txn];
    const counterparts = batch.map((src) => {
      const srcOpp = src.direction === "debit" ? "credit" : "debit";
      const cpId = `txn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      return {
        src,
        cp: {
          txn_id: cpId,
          date: src.date,
          time: src.time || "",
          account_id: targetId,
          amount: Number(src.amount),
          direction: srcOpp,
          raw_description: `${label} ${src.direction === "debit" ? "in" : "out"}: ${src.raw_description}`,
          source: src.source || "manual",
          reconcile_status: "ignored",
          type: xType,
          transfer_ref: src.txn_id,
          holding_entity_id: holdEntId,
          units: holdUnits,
        },
      };
    });
    for (const { src } of counterparts) {
      if (src.reconcile_status === "split" || src.reconcile_status === "partial") {
        await state.adapter.saveTransactionSplits(src.txn_id, []);
      }
    }
    await state.adapter.addBankTransactionsBatch(counterparts.map((x) => x.cp));
    for (const { src, cp } of counterparts) {
      await state.adapter.updateBankTransaction(src.txn_id, { reconcile_status: "ignored", type: xType, transfer_ref: cp.txn_id, holding_entity_id: "", units: "" });
    }
    if (fromSelection) state.selectedTxns.clear();
    closeDrawer();
    toast(counterparts.length > 1 ? `Converted ${counterparts.length} transactions to ${label}` : "Created counterpart & linked Transfer");
    await loadAll();
  };
}

function renderOwnerOptions(selected = "Self") {
  const names = new Set(["Self"]);
  state.people.filter((p) => (p.status || "active") !== "archived" && isPersonEntity(p)).forEach((p) => names.add(p.name));
  if (selected) names.add(selected);
  return [...names].map((n) => `<option value="${esc(n)}" ${n === selected ? "selected" : ""}>${esc(n)}</option>`).join("");
}

function renderBlueprintFieldsEditor(bp, props = {}, idPrefix = "bpf_", showCustom = true) {
  const fields = bp?.fieldsArr || [];
  const custom = Array.isArray(props.custom) ? props.custom : [];
  const fieldHtml = fields.length ? `
    <div class="grid-2">
      ${fields.map((f) => {
        const val = props[f.key] ?? "";
        const domId = `${idPrefix}${f.key}`;
        if (f.type === "select") {
          const opts = Array.isArray(f.options) ? f.options : String(f.options || "").split(",").map((x) => x.trim()).filter(Boolean);
          return `<div class="form-row"><label>${esc(f.label)}</label><select data-bp-key="${esc(f.key)}" id="${esc(domId)}"><option value="">Select...</option>${opts.map((o) => `<option value="${esc(o)}" ${val === o ? "selected" : ""}>${esc(o)}</option>`).join("")}${val && !opts.includes(val) ? `<option value="${esc(val)}" selected>${esc(val)}</option>` : ""}</select></div>`;
        }
        if (f.type === "entity_ref") {
          const refs = new Set(Array.isArray(f.ref_blueprints) ? f.ref_blueprints : []);
          const choices = state.people.filter((p) => (p.status || "active") !== "archived" && (!refs.size || refs.has(inferEntityBlueprintId(p)))).sort((a, b) => a.name.localeCompare(b.name));
          return `<div class="form-row"><label>${esc(f.label)}</label><select data-bp-key="${esc(f.key)}" id="${esc(domId)}"><option value="">Select...</option>${choices.map((c) => `<option value="${esc(c.person_id)}" ${val === c.person_id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>`;
        }
        if (f.type === "textarea") {
          return `<div class="form-row" style="grid-column:1 / -1;"><label>${esc(f.label)}</label><textarea data-bp-key="${esc(f.key)}" id="${esc(domId)}" rows="2" placeholder="${esc(f.placeholder || "")}">${esc(val)}</textarea></div>`;
        }
        const inpType = ["number", "date", "email", "url", "tel"].includes(f.type) ? f.type : "text";
        return `<div class="form-row"><label>${esc(f.label)}${f.remind_days ? ` <span class="muted" style="font-size:10.5px;">(🔔 ${f.annual ? "annual" : `${f.remind_days}d notice`})</span>` : ""}</label><input type="${inpType}" ${inpType === "number" ? 'step="any"' : ""} data-bp-key="${esc(f.key)}" id="${esc(domId)}" value="${esc(val)}" placeholder="${esc(f.placeholder || "")}" /></div>`;
      }).join("")}
    </div>` : "";
  const customHtml = showCustom ? `
    <div class="stack" style="gap:6px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:12.5px;">Custom Properties (Key → Value)</strong>
        <button type="button" class="btn btn-outline btn-sm" id="${esc(idPrefix)}addCustom">+ Add Property</button>
      </div>
      <div id="${esc(idPrefix)}customList" class="stack" style="gap:6px;">
        ${custom.map((c) => `
          <div class="custom-prop-row" style="display:flex;gap:6px;align-items:center;">
            <input type="text" class="cp-key" value="${esc(c.key)}" placeholder="Property name" style="flex:1;" />
            <input type="text" class="cp-val" value="${esc(c.value)}" placeholder="Value" style="flex:1;" />
            <button type="button" class="btn btn-ghost btn-sm cp-del">&times;</button>
          </div>`).join("")}
      </div>
    </div>` : "";
  return fieldHtml + customHtml;
}

function bindBlueprintCustomProps(idPrefix = "bpf_", onAnyInput = null) {
  const host = $(`${idPrefix}customList`);
  const bindRow = (row) => {
    row.querySelector(".cp-del").onclick = () => { row.remove(); if (onAnyInput) onAnyInput(); };
    if (onAnyInput) row.querySelectorAll("input").forEach((el) => { el.oninput = onAnyInput; });
  };
  host?.querySelectorAll(".custom-prop-row").forEach(bindRow);
  const btn = $(`${idPrefix}addCustom`);
  if (btn && host) {
    btn.onclick = () => {
      const div = document.createElement("div");
      div.className = "custom-prop-row";
      div.style.cssText = "display:flex;gap:6px;align-items:center;";
      div.innerHTML = `<input type="text" class="cp-key" placeholder="Property name" style="flex:1;" /><input type="text" class="cp-val" placeholder="Value" style="flex:1;" /><button type="button" class="btn btn-ghost btn-sm cp-del">&times;</button>`;
      bindRow(div);
      host.appendChild(div);
    };
  }
}

function readBlueprintFieldsFrom(container, idPrefix = "bpf_") {
  const out = {};
  container.querySelectorAll("[data-bp-key]").forEach((el) => {
    const k = el.dataset.bpKey;
    const v = el.value.trim();
    if (v !== "") out[k] = v;
  });
  const custom = [...(container.querySelectorAll(`#${idPrefix}customList .custom-prop-row`) || [])]
    .map((r) => ({ key: r.querySelector(".cp-key").value.trim(), value: r.querySelector(".cp-val").value.trim() }))
    .filter((c) => c.key && c.value);
  if (custom.length) out.custom = custom;
  return out;
}

function openAccountFormDrawer(accountId = null, prefill = {}) {
  const acc = accountId ? state.accounts.find((a) => a.account_id === accountId) : null;
  const ledgerBps = getActiveBlueprints().filter((b) => parseBpCaps(b).has("ledger"));
  const existingProps = acc ? {
    ...parseEntityProps(acc),
    ...(acc.account_ref ? { account_no: acc.account_ref, last4: acc.account_ref, loan_no: acc.account_ref, scheme_id: acc.account_ref, wallet_id: acc.account_ref, bo_id: acc.account_ref } : {}),
    ...(acc.credit_limit ? { credit_limit: acc.credit_limit } : {}),
    ...(acc.billing_day ? { billing_day: acc.billing_day } : {}),
    ...(acc.due_day ? { due_day: acc.due_day } : {}),
  } : {};

  let preRel = prefill.relationship_id || acc?.relationship_id || "";
  const preRelObj = preRel ? state.people.find((p) => p.person_id === preRel) : null;
  const preRelProps = preRelObj ? parseEntityProps(preRelObj) : {};
  let preInst = prefill.institution_id || acc?.institution_id || preRelProps.bank_entity_id || preRelProps.platform_entity_id || "";
  const initBpId = acc ? inferAccountBlueprintId(acc) : (prefill.blueprint_id || "bp_savings");

  const draft = {
    blueprint_id: initBpId,
    relationship_id: preRel,
    institution_id: preInst,
    inlineRelMode: false,
    newRelInstId: preInst || "ent_bank_icici",
    newRelCid: "",
    owner_person: acc?.owner_person || preRelProps.owner_person || "Self",
    opening_balance: acc?.opening_balance ?? 0,
    checkin_cadence: acc?.checkin_cadence || "weekly",
    status: acc?.status || "active",
    exclude_net_worth: acc?.exclude_net_worth === "true" || acc?.exclude_net_worth === true,
    platform: acc?.platform || "",
    provider: acc?.provider || "",
    purpose: acc?.purpose || "",
    liquidity: acc?.liquidity || "",
    maturity_date: acc?.maturity_date || "",
    details: acc?.details || "",
    customLabel: acc?.name || "",
    props: { ...existingProps },
  };

  function getInstName() {
    if (draft.inlineRelMode) return state.people.find((p) => p.person_id === draft.newRelInstId)?.name || "";
    if (draft.relationship_id) {
      const r = state.people.find((p) => p.person_id === draft.relationship_id);
      const rp = parseEntityProps(r);
      return state.people.find((p) => p.person_id === (rp.bank_entity_id || rp.platform_entity_id))?.name || draft.provider || "";
    }
    if (draft.institution_id) return state.people.find((p) => p.person_id === draft.institution_id)?.name || "";
    return draft.provider || draft.props.broker_dp || draft.props.depository || "";
  }

  function computePreviewTitle() {
    const bp = getBlueprintObj(draft.blueprint_id);
    const refVal = draft.props.last4 || draft.props.account_no || draft.props.loan_no || draft.props.bo_id || draft.props.scheme_id || draft.props.wallet_id || "";
    return formatAccountDisplayName({
      label: draft.customLabel,
      institutionName: getInstName(),
      blueprintName: bp?.name || "Account",
      accountRef: refVal,
      ownerPerson: draft.owner_person,
    });
  }

  function renderBody() {
    const bp = getBlueprintObj(draft.blueprint_id) || getBlueprintObj("bp_savings");
    const isBankSvc = bp.caps.has("bank_service");
    const isDemat = bp.caps.has("demat");
    const isPlat = bp.caps.has("platform_service");
    const rels = state.people.filter((p) => (p.status || "active") !== "archived" && ["bp_bank_rel", "bp_broker_rel"].includes(inferEntityBlueprintId(p))).sort((a, b) => a.name.localeCompare(b.name));
    const banks = state.people.filter((p) => (p.status || "active") !== "archived" && ["bp_bank", "bp_platform"].includes(inferEntityBlueprintId(p))).sort((a, b) => a.name.localeCompare(b.name));
    const platforms = state.people.filter((p) => (p.status || "active") !== "archived" && inferEntityBlueprintId(p) === "bp_platform").sort((a, b) => a.name.localeCompare(b.name));
    const mergeTargets = acc ? state.accounts.filter((x) => x.account_id !== acc.account_id && x.status !== "closed") : [];
    const perMap = Object.fromEntries(state.people.map((p) => [p.person_id, p]));

    const relSection = (isBankSvc || isDemat || isPlat) ? `
      <div class="card stack" style="background:var(--bg);box-shadow:none;gap:8px;padding:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:12.5px;">${isBankSvc ? "Bank & Customer ID Relationship" : "Platform / Broker & Relationship"}</strong>
          <span class="muted" style="font-size:11.5px;">Shared across all accounts at this bank</span>
        </div>
        <div class="grid-2">
          <div class="form-row"><label>Relationship (Customer ID / Client ID)</label>
            <select id="acRelSel">
              <option value="">None / Pick Institution directly</option>
              ${rels.map((r) => {
                const rp = parseEntityProps(r);
                const inst = perMap[rp.bank_entity_id || rp.platform_entity_id];
                const cid = rp.customer_id || rp.client_id || "";
                return `<option value="${esc(r.person_id)}" ${!draft.inlineRelMode && draft.relationship_id === r.person_id ? "selected" : ""}>${esc(inst ? `${inst.name}` : r.name)}${cid ? ` — ID: ${esc(cid)}` : ""}</option>`;
              }).join("")}
              <option value="__new_rel__" ${draft.inlineRelMode ? "selected" : ""}>+ New Bank / Customer ID Relationship...</option>
            </select>
          </div>
          ${(!draft.relationship_id && !draft.inlineRelMode) ? `
            <div class="form-row"><label>${isDemat || isPlat ? "Broker / Platform" : "Select Bank (India)"}</label>
              <select id="acInstSel">
                <option value="">Select...</option>
                ${(isBankSvc ? banks : platforms.length ? platforms : banks).map((b) => `<option value="${esc(b.person_id)}" ${draft.institution_id === b.person_id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}
              </select>
            </div>` : `<div></div>`}
        </div>
        ${draft.inlineRelMode ? `
          <div class="grid-2" style="padding:8px;border:1px solid var(--rule);border-radius:6px;background:var(--surface);">
            <div class="form-row"><label>Institution (Bank / Platform)</label>
              <select id="acNewRelInst">${banks.map((b) => `<option value="${esc(b.person_id)}" ${draft.newRelInstId === b.person_id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select>
            </div>
            <div class="form-row"><label>Customer ID / Client ID (Saved to Relationship)</label>
              <input type="text" id="acNewRelCid" value="${esc(draft.newRelCid)}" placeholder="e.g., 582910432" />
            </div>
          </div>` : ""}
      </div>` : "";

    openDrawer(acc ? `Edit Account — ${acc.name}` : "Add Account / Service", `
      <div class="grid-2">
        <div class="form-row"><label>Account / Service Type</label>
          <select id="acBpSel">${ledgerBps.map((b) => `<option value="${esc(b.blueprint_id)}" ${b.blueprint_id === draft.blueprint_id ? "selected" : ""}>${esc(`${b.icon || ""} ${b.name}`.trim())}</option>`).join("")}</select>
        </div>
        <div class="form-row"><label>Account Owner</label><select id="acOwner">${renderOwnerOptions(draft.owner_person)}</select></div>
      </div>

      ${relSection}

      <div id="acDynHost" class="stack" style="gap:8px;">
        ${renderBlueprintFieldsEditor(bp, draft.props, "acf_", true)}
      </div>

      <div class="grid-2">
        <div class="form-row"><label>Account Label <span class="muted">(Optional — leave blank to auto-name)</span></label>
          <input type="text" id="acLabel" value="${esc(draft.customLabel)}" placeholder="Optional nickname, e.g., Salary A/C, Main Card" />
        </div>
        <div class="form-row"><label>Opening Balance (INR)</label><input type="number" step="0.01" id="acOpen" value="${esc(draft.opening_balance)}" /></div>
      </div>
      <div class="muted" style="font-size:12px;">Display Title Preview: <strong id="acNamePreview">${esc(computePreviewTitle())}</strong></div>

      <div class="grid-3">
        <div class="form-row"><label>Check-in Cadence</label><select id="acCad">${CHECKIN_CADENCES.map((c) => `<option ${c === draft.checkin_cadence ? "selected" : ""}>${c}</option>`).join("")}</select></div>
        ${acc ? `<div class="form-row"><label>Status</label><select id="acStatus"><option value="active" ${draft.status === "active" ? "selected" : ""}>active</option><option value="closed" ${draft.status === "closed" ? "selected" : ""}>closed</option></select></div>` : `<div></div>`}
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;align-self:end;padding-bottom:6px;"><input type="checkbox" id="acExcl" ${draft.exclude_net_worth ? "checked" : ""} /> Exclude from Net Worth</label>
      </div>

      <details style="border:1px solid var(--rule);border-radius:8px;padding:8px 10px;">
        <summary style="cursor:pointer;font-size:12.5px;font-weight:600;">Classification, Horizon &amp; Notes (Optional)</summary>
        <div class="stack" style="gap:8px;margin-top:8px;">
          <div class="grid-3">
            <div class="form-row"><label>Purpose</label><select id="acPur"><option value="">Auto</option>${ACCOUNT_PURPOSES.map(([k, l]) => `<option value="${k}" ${k === draft.purpose ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
            <div class="form-row"><label>Liquidity</label><select id="acLiq"><option value="">Auto</option>${ACCOUNT_LIQUIDITIES.map(([k, l]) => `<option value="${k}" ${k === draft.liquidity ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
            <div class="form-row"><label>Maturity Date</label><input type="date" id="acMat" value="${esc(draft.maturity_date)}" /></div>
          </div>
          <div class="grid-2">
            <div class="form-row"><label>App / Platform Name (if different)</label><input type="text" id="acPlat" value="${esc(draft.platform)}" placeholder="e.g., iMobile, Kite, Stable Money" /></div>
            <div class="form-row"><label>Notes</label><input type="text" id="acDet" value="${esc(draft.details)}" placeholder="Branch, login hints, remarks..." /></div>
          </div>
        </div>
      </details>

      <div id="acDupAlert"></div>
      <button class="btn btn-primary" id="acSave">${acc ? "Save Account" : "Add Account"}</button>

      ${acc ? `
        <hr style="border:0;border-top:1px solid var(--rule);margin:4px 0;" />
        <div class="stack" style="gap:8px;padding:10px;border:1px solid var(--rule);border-radius:8px;background:var(--bg);">
          <strong style="font-size:12.5px;">Clean Up / Merge Duplicate Account</strong>
          <div class="muted" style="font-size:11.5px;">Moves all transactions, checkpoints, transfers, goals &amp; holdings onto the chosen account, then removes this duplicate.</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <select id="eaMergeTarget" style="flex:1;min-width:180px;">
              <option value="">Select account to keep...</option>
              ${mergeTargets.map((m) => `<option value="${esc(m.account_id)}">${esc(m.name)}</option>`).join("")}
            </select>
            <button type="button" class="btn btn-outline btn-sm" id="eaMergeBtn">Merge &amp; Remove This</button>
            <button type="button" class="btn btn-ghost btn-sm" id="eaDelBtn" style="color:var(--over);">Delete Empty</button>
          </div>
        </div>` : ""}
    `);

    const syncFromDom = () => {
      draft.owner_person = $("acOwner")?.value || "Self";
      draft.opening_balance = Number($("acOpen")?.value || 0);
      draft.checkin_cadence = $("acCad")?.value || "weekly";
      if ($("acStatus")) draft.status = $("acStatus").value;
      draft.exclude_net_worth = Boolean($("acExcl")?.checked);
      if ($("acPur")) draft.purpose = $("acPur").value;
      if ($("acLiq")) draft.liquidity = $("acLiq").value;
      if ($("acMat")) draft.maturity_date = $("acMat").value;
      if ($("acPlat")) draft.platform = $("acPlat").value.trim();
      if ($("acDet")) draft.details = $("acDet").value.trim();
      draft.customLabel = $("acLabel")?.value || "";
      if ($("acNewRelCid")) draft.newRelCid = $("acNewRelCid").value;
      const dynHost = $("acDynHost");
      if (dynHost) draft.props = { ...draft.props, ...readBlueprintFieldsFrom(dynHost, "acf_") };
      if ($("acNamePreview")) $("acNamePreview").textContent = computePreviewTitle();
    };

    $("drawerBody").querySelectorAll("input, select, textarea").forEach((el) => {
      if (["acBpSel", "acRelSel", "acInstSel", "acNewRelInst"].includes(el.id)) return;
      el.addEventListener("input", syncFromDom);
      el.addEventListener("change", syncFromDom);
    });
    bindBlueprintCustomProps("acf_", syncFromDom);

    $("acBpSel").onchange = () => {
      syncFromDom();
      draft.blueprint_id = $("acBpSel").value;
      renderBody();
    };
    if ($("acRelSel")) $("acRelSel").onchange = () => {
      syncFromDom();
      if ($("acRelSel").value === "__new_rel__") {
        draft.inlineRelMode = true;
        draft.relationship_id = "";
      } else {
        draft.inlineRelMode = false;
        draft.relationship_id = $("acRelSel").value;
        const r = state.people.find((p) => p.person_id === draft.relationship_id);
        const rp = r ? parseEntityProps(r) : {};
        if (rp.bank_entity_id || rp.platform_entity_id) draft.institution_id = rp.bank_entity_id || rp.platform_entity_id;
        if (rp.owner_person) draft.owner_person = rp.owner_person;
      }
      renderBody();
    };
    if ($("acInstSel")) $("acInstSel").onchange = () => { syncFromDom(); draft.institution_id = $("acInstSel").value; renderBody(); };
    if ($("acNewRelInst")) $("acNewRelInst").onchange = () => { syncFromDom(); draft.newRelInstId = $("acNewRelInst").value; if ($("acNamePreview")) $("acNamePreview").textContent = computePreviewTitle(); };

    $("acSave").onclick = async () => {
      syncFromDom();
      const btn = $("acSave");
      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        let finalRelId = draft.relationship_id;
        let finalInstId = draft.institution_id;
        if (draft.inlineRelMode && draft.newRelInstId) {
          finalInstId = draft.newRelInstId;
          const instObj = state.people.find((p) => p.person_id === finalInstId);
          const cid = draft.newRelCid.trim();
          const isPlat = inferEntityBlueprintId(instObj) === "bp_platform";
          const relBp = isPlat ? "bp_broker_rel" : "bp_bank_rel";
          const relTitle = `${instObj?.name || "Bank"}${cid ? ` — ${isPlat ? "ID" : "CIF"} ${cid}` : ""} (${draft.owner_person})`;
          const createdRel = await state.adapter.addPerson(relTitle, `${instObj?.name || ""} relationship`, "entity", {
            blueprint_id: relBp,
            relationship: isPlat ? "Broker / Bank" : "Bank Relationship",
            links: JSON.stringify([{ type: "customer_of", targetId: finalInstId }]),
            properties: JSON.stringify({
              ...(isPlat ? { platform_entity_id: finalInstId, client_id: cid } : { bank_entity_id: finalInstId, customer_id: cid }),
              owner_person: draft.owner_person,
            }),
          });
          finalRelId = createdRel.person_id;
        } else if (finalRelId && !finalInstId) {
          const rObj = state.people.find((p) => p.person_id === finalRelId);
          const rp = rObj ? parseEntityProps(rObj) : {};
          finalInstId = rp.bank_entity_id || rp.platform_entity_id || "";
        }
        const instObj = finalInstId ? state.people.find((p) => p.person_id === finalInstId) : null;
        const p = draft.props;
        const refVal = p.last4 || p.account_no || p.loan_no || p.bo_id || p.scheme_id || p.wallet_id || "";
        const computedName = computePreviewTitle();
        const payload = {
          name: computedName,
          type: accountTypeFromBlueprint(draft.blueprint_id),
          blueprint_id: draft.blueprint_id,
          relationship_id: finalRelId,
          institution_id: finalInstId,
          owner_person: draft.owner_person,
          opening_balance: Number(draft.opening_balance || 0),
          checkin_cadence: draft.checkin_cadence,
          status: draft.status,
          exclude_net_worth: draft.exclude_net_worth ? "true" : "",
          credit_limit: Number(p.credit_limit || 0),
          billing_day: p.billing_day || "",
          due_day: p.due_day || "",
          platform: draft.platform || (inferEntityBlueprintId(instObj) === "bp_platform" ? instObj.name : ""),
          provider: instObj?.name || draft.provider || p.depository || p.broker_dp || "",
          account_ref: refVal,
          purpose: draft.purpose,
          liquidity: draft.liquidity,
          maturity_date: draft.maturity_date || p.maturity_date || p.end_date || "",
          interest_rate: p.interest_rate || "",
          details: draft.details,
          properties: JSON.stringify(p),
        };
        if (!acc) {
          const dup = findDuplicateAccount(state.accounts, payload);
          if (dup) {
            const box = $("acDupAlert");
            if (box) {
              box.innerHTML = `<div class="card" style="background:var(--bg);border:1px solid var(--over);padding:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;"><span>Account already exists: <strong>${esc(dup.name)}</strong></span><button type="button" class="btn btn-outline btn-sm" id="acOpenDupBtn">Open Existing Account</button></div>`;
              if ($("acOpenDupBtn")) $("acOpenDupBtn").onclick = () => openAccountFormDrawer(dup.account_id);
            }
            toast(`Account already exists: ${dup.name}`);
            return;
          }
        }
        if (acc) await state.adapter.updateAccount(acc.account_id, payload);
        else await state.adapter.addAccount(payload);
        closeDrawer();
        toast(acc ? "Account updated" : "Account added");
        await loadAll();
      } catch (e) {
        toast(e?.message || "Could not save account");
      } finally {
        if ($("acSave")) { $("acSave").disabled = false; $("acSave").textContent = acc ? "Save Account" : "Add Account"; }
      }
    };

    if (acc && $("eaMergeBtn")) $("eaMergeBtn").onclick = async () => {
      const targetId = $("eaMergeTarget").value;
      if (!targetId) return toast("Select target account to keep");
      const targetAcc = state.accounts.find((x) => x.account_id === targetId);
      if (!confirm(`Merge "${acc.name}" INTO "${targetAcc?.name}"? All transactions, transfers & check-ins will move and "${acc.name}" will be removed.`)) return;
      const btn = $("eaMergeBtn");
      btn.disabled = true; btn.textContent = "Merging...";
      try {
        await state.adapter.mergeAccount(acc.account_id, targetId);
        closeDrawer();
        toast("Duplicate merged safely");
        await loadAll();
      } catch (e) {
        toast(e?.message || "Merge failed");
      } finally {
        if ($("eaMergeBtn")) { $("eaMergeBtn").disabled = false; $("eaMergeBtn").textContent = "Merge & Remove This"; }
      }
    };

    if (acc && $("eaDelBtn")) $("eaDelBtn").onclick = async () => {
      if (!confirm(`Delete account "${acc.name}"? Only works if it has 0 transactions.`)) return;
      try {
        await state.adapter.deleteAccount(acc.account_id);
        closeDrawer();
        toast("Account deleted");
        await loadAll();
      } catch (e) {
        toast(e?.message || "Cannot delete account with transactions — use Merge instead");
      }
    };
  }
  renderBody();
}

function openNewAccountDrawer(prefill = {}) { return openAccountFormDrawer(null, prefill); }
function openEditAccountDrawer(accountId) { return openAccountFormDrawer(accountId); }

function openCheckpointDrawer(accountId) {
  const acc = state.accounts.find((a) => a.account_id === accountId);
  if (!acc) return;
  const calc = computeAccountBalances(todayISO()).find((a) => a.account_id === accountId)?.balance ?? 0;
  const windows = getAccountCheckpointWindows(accountId);
  const gaps = computeMissingStatementMonths(state.txns.filter((t) => t.account_id === accountId && t.source !== "split_xfer"));
  openDrawer(`Balance Check-in — ${formatAccountWithOwner(acc, state.people)}`, `
    <p class="muted" style="margin:0;">Lock an EOD balance from your bank app/PDF statement. Each checkpoint validates its own window independently.</p>
    ${gaps.missing.length ? `<div class="awareness-banner warn" style="padding:8px 12px;font-size:12px;"><span><strong>${gaps.missing.length} missing statement month(s):</strong> <code>${esc(gaps.missing.slice(0, 10).join(", "))}${gaps.missing.length > 10 ? ` +${gaps.missing.length - 10}` : ""}</code></span></div>` : ""}
    <div class="grid-2">
      <div class="form-row"><label>As of Date</label><input type="date" id="cpDate" value="${todayISO()}" /></div>
      <div class="form-row"><label>Actual Bank Balance (INR)</label><input type="number" step="0.01" id="cpBal" value="${calc}" /></div>
    </div>
    <div class="form-row"><label>Note (tag [PDF-verified] or [unverified])</label><input type="text" id="cpNote" placeholder="e.g., [PDF-verified] Dec closing balance" /></div>
    <button class="btn btn-primary" id="cpSave">Save Checkpoint</button>
    <hr style="border:0;border-top:1px solid var(--rule);" />
    <strong style="font-size:13px;">Checkpoint Windows (${windows.length})</strong>
    <div class="stack" style="gap:8px;">
      ${windows.length === 0 ? `<span class="muted">None yet.</span>` : windows.map((w) => {
        const prov = parseCheckpointProvenance(w.note);
        return `
        <div class="card" style="padding:10px;box-shadow:none;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong>${w.prevDate ? `${esc(w.prevDate)} → ${esc(w.as_of_date)}` : `Up to ${esc(w.as_of_date)}`}</strong>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              <span class="prov-badge ${prov.kind}">${esc(prov.label)}</span>
              <span class="tag ${w.mismatch ? "tag-Urgent" : "tag-Medium"}">${w.mismatch ? `Missing ${w.missing >= 0 ? "+" : "−"}${fmtINR(Math.abs(w.missing))}` : "OK"}</span>
            </div>
          </div>
          <div class="muted" style="margin:2px 0 0;font-size:11.5px;">Recorded: ${fmtINR(w.recorded_balance)} · Expected net: ${w.expectedNet >= 0 ? "+" : "−"}${fmtINR(Math.abs(w.expectedNet))} · Logged net: ${w.loggedNet >= 0 ? "+" : "−"}${fmtINR(Math.abs(w.loggedNet))}</div>
          ${w.note ? `<div class="muted" style="margin:2px 0 0;font-size:11px;">${esc(w.note)}</div>` : ""}
          <div style="display:flex;gap:6px;margin-top:6px;">
            <button class="btn btn-outline btn-sm" data-ed-cp="${esc(w.checkpoint_id)}">Edit / Move</button>
            <button class="btn btn-ghost btn-sm" data-del-cp="${esc(w.checkpoint_id)}">Delete</button>
          </div>
        </div>`;
      }).join("")}
    </div>
  `);
  $("cpSave").onclick = async () => {
    const btn = $("cpSave");
    btn.disabled = true;
    btn.textContent = "Saving...";
    try {
      await state.adapter.addCheckpoint({
        account_id: accountId, as_of_date: $("cpDate").value,
        recorded_balance: Number($("cpBal").value || 0), note: $("cpNote").value,
      });
      toast("Checkpoint saved");
      await loadAll();
      openCheckpointDrawer(accountId);
    } finally {
      if ($("cpSave")) { $("cpSave").disabled = false; $("cpSave").textContent = "Save Checkpoint"; }
    }
  };
  $("drawerBody").querySelectorAll("[data-ed-cp]").forEach((b) => {
    b.onclick = () => openEditCheckpointDrawer(b.dataset.edCp, accountId);
  });
  $("drawerBody").querySelectorAll("[data-del-cp]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("Delete this checkpoint?")) return;
      await state.adapter.deleteCheckpoint(b.dataset.delCp);
      toast("Checkpoint deleted");
      await loadAll();
      openCheckpointDrawer(accountId);
    };
  });
}

function openEditCheckpointDrawer(checkpointId, returnAccountId) {
  const cp = state.checkpoints.find((c) => c.checkpoint_id === checkpointId);
  if (!cp) return;
  openDrawer("Edit / Move Checkpoint", `
    <div class="form-row"><label>Account</label>
      <select id="ecpAcc">${state.accounts.map((a) => `<option value="${esc(a.account_id)}" ${a.account_id === cp.account_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>As of Date</label><input type="date" id="ecpDate" value="${esc(cp.as_of_date)}" /></div>
      <div class="form-row"><label>Recorded Balance (INR)</label><input type="number" step="0.01" id="ecpBal" value="${esc(cp.recorded_balance)}" /></div>
    </div>
    <div class="form-row"><label>Note</label><input type="text" id="ecpNote" value="${esc(cp.note || "")}" /></div>
    <div style="display:flex;gap:8px;">
      <button class="btn btn-primary" id="ecpSave">Save Changes</button>
      <button class="btn btn-outline" id="ecpBack">Back</button>
    </div>
  `);
  $("ecpBack").onclick = () => openCheckpointDrawer(returnAccountId);
  $("ecpSave").onclick = async () => {
    const btn = $("ecpSave");
    btn.disabled = true;
    btn.textContent = "Saving...";
    try {
      await state.adapter.updateCheckpoint(checkpointId, {
        account_id: $("ecpAcc").value,
        as_of_date: $("ecpDate").value,
        recorded_balance: Number($("ecpBal").value || 0),
        note: $("ecpNote").value.trim(),
      });
      toast("Checkpoint updated");
      await loadAll();
      openCheckpointDrawer(returnAccountId);
    } catch (err) {
      toast("Save failed: " + err.message);
      console.error(err);
    } finally {
      if ($("ecpSave")) { $("ecpSave").disabled = false; $("ecpSave").textContent = "Save Changes"; }
    }
  };
}

function openNewGroupDrawer() {
  openDrawer("New Group", `
    <div class="form-row"><label>Group Name</label><input type="text" id="grName" placeholder="e.g., Sikkim Trip 2026" /></div>
    <div class="form-row"><label>Type</label><select id="grType"><option value="trip">Trip</option><option value="household">Household</option><option value="other">Other</option></select></div>
    <button class="btn btn-primary" id="grSave">Create Group</button>
  `);
  $("grSave").onclick = async () => {
    const name = $("grName").value.trim();
    if (!name) return;
    await state.adapter.addGroup(name, $("grType").value);
    closeDrawer();
    toast("Group created");
    await loadAll();
  };
}

function openCategoriesDrawer() {
  const parents = state.categories.filter((c) => !c.parent_id);
  const usage = computeCategoryUsage(state.categories, state.splits);
  openDrawer("Categories & Taxonomy Review", `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <p class="muted" style="margin:0;">Add, rename (propagates to past entries), merge/move, or archive any category.</p>
      <button class="btn btn-outline btn-sm" id="catSeedBtn">${parents.length === 0 ? "Load Default Categories" : "Sync Missing Defaults"}</button>
    </div>
    <div class="stack" style="gap:8px;">
      ${parents.length === 0
        ? `<div class="card" style="box-shadow:none;background:var(--bg);"><p class="muted" style="margin:0;">Your Categories tab is empty. Click <strong>Load Default Categories</strong> above to populate Food, Transport, Salary (Base Salary, Arrears, Bonus), etc., or add your own below.</p></div>`
        : parents.map((p) => {
          const subs = state.categories.filter((c) => c.parent_id === p.category_id);
          const isArch = (p.status || "active") === "archived";
          const cu = usage.byCat.get(p.name) || { count: 0, total: 0 };
          return `
            <div class="card" style="padding:10px;box-shadow:none;opacity:${isArch ? "0.55" : "1"};">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                <div>
                  <strong>${esc(p.name)}</strong>
                  <span class="muted" style="font-size:11px;margin-left:6px;">${cu.count ? `${cu.count} row${cu.count === 1 ? "" : "s"} · ${fmtINR(cu.total)}` : "unused"}</span>
                </div>
                <div style="display:flex;gap:4px;align-items:center;">
                  <span class="tag tag-Low">${esc(p.kind)}</span>
                  <button class="btn btn-ghost btn-sm" data-sub-cat="${esc(p.category_id)}">+ Sub</button>
                  <button class="btn btn-ghost btn-sm" data-ren-cat="${esc(p.category_id)}" title="Rename or merge into an existing category name">Rename/Merge</button>
                  <button class="btn btn-ghost btn-sm" data-arch-cat="${esc(p.category_id)}">${isArch ? "Restore" : "Archive"}</button>
                </div>
              </div>
              <div class="pill-row" style="margin-top:6px;">
                ${subs.length ? subs.map((s) => {
                  const su = usage.bySub.get(`${p.name}|||${s.name}`) || { count: 0, total: 0 };
                  return `<button type="button" class="pill ${(s.status || "active") !== "archived" ? "on" : ""}" data-tog-sub="${esc(s.category_id)}" title="Click to archive/restore (${su.count} rows, ${fmtINR(su.total)})">${esc(s.name)}${su.count ? ` (${su.count})` : ""}</button>`;
                }).join("") : `<span class="muted" style="font-size:11.5px;">No subcategories</span>`}
              </div>
            </div>`;
        }).join("")}
    </div>
    <hr style="border:0;border-top:1px solid var(--rule);" />
    <div class="form-row"><label>New Category / Subcategory Name</label><input type="text" id="catName" placeholder="e.g., Leave Encashment or Coffee" /></div>
    <div class="grid-2">
      <div class="form-row"><label>Parent Category (blank = top-level)</label>
        <select id="catParent"><option value="">None (Top-Level)</option>${parents.filter((p) => (p.status || "active") !== "archived").map((p) => `<option value="${esc(p.category_id)}">${esc(p.name)}</option>`).join("")}</select>
      </div>
      <div class="form-row"><label>Kind</label><select id="catKind"><option value="expense">expense</option><option value="income">income</option></select></div>
    </div>
    <button class="btn btn-primary" id="catSave">Add Category</button>
  `);
  $("catSeedBtn").onclick = async () => {
    const added = await state.adapter.seedDefaultCategories();
    toast(added ? `Loaded ${added} default categories` : "All defaults already present");
    await loadAll();
    openCategoriesDrawer();
  };
  $("drawerBody").querySelectorAll("[data-sub-cat]").forEach((b) => {
    b.onclick = () => {
      const p = state.categories.find((x) => x.category_id === b.dataset.subCat);
      if (!p) return;
      $("catParent").value = p.category_id;
      $("catKind").value = p.kind || "expense";
      $("catName").focus();
    };
  });
  $("drawerBody").querySelectorAll("[data-ren-cat]").forEach((b) => {
    b.onclick = async () => {
      const c = state.categories.find((x) => x.category_id === b.dataset.renCat);
      const next = prompt("Rename category:", c?.name || "");
      if (!next || !next.trim()) return;
      await state.adapter.updateCategory(c.category_id, { name: next.trim() });
      await loadAll();
      openCategoriesDrawer();
    };
  });
  $("drawerBody").querySelectorAll("[data-arch-cat]").forEach((b) => {
    b.onclick = async () => {
      const c = state.categories.find((x) => x.category_id === b.dataset.archCat);
      const nextStatus = (c.status || "active") === "archived" ? "active" : "archived";
      await state.adapter.updateCategory(c.category_id, { status: nextStatus });
      await loadAll();
      openCategoriesDrawer();
    };
  });
  $("drawerBody").querySelectorAll("[data-tog-sub]").forEach((b) => {
    b.onclick = async () => {
      const s = state.categories.find((x) => x.category_id === b.dataset.togSub);
      const nextStatus = (s.status || "active") === "archived" ? "active" : "archived";
      await state.adapter.updateCategory(s.category_id, { status: nextStatus });
      await loadAll();
      openCategoriesDrawer();
    };
  });
  $("catSave").onclick = async () => {
    const name = $("catName").value.trim();
    if (!name) return toast("Name required");
    await state.adapter.addCategory({ name, parent_id: $("catParent").value, kind: $("catKind").value });
    toast("Category added");
    await loadAll();
    openCategoriesDrawer();
  };
}

function openTagGroupsDrawer() {
  openDrawer("Extensible Tag Groups", `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <p class="muted" style="margin:0;">Add, edit values, or archive custom dimensions without changing your Sheet schema.</p>
      <button class="btn btn-outline btn-sm" id="tgSeedBtn">Sync Defaults</button>
    </div>
    <div class="stack" style="gap:8px;">
      ${state.tagGroups.map((g) => {
        const isArch = (g.status || "active") === "archived";
        return `
        <div class="card" style="padding:10px;box-shadow:none;opacity:${isArch ? "0.55" : "1"};">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${esc(g.name)}</strong>
            <div style="display:flex;gap:4px;">
              <button class="btn btn-ghost btn-sm" data-ed-tg="${esc(g.tag_group_id)}">Edit Values</button>
              <button class="btn btn-ghost btn-sm" data-arch-tg="${esc(g.tag_group_id)}">${isArch ? "Restore" : "Archive"}</button>
            </div>
          </div>
          ${g.suggested_categories ? `<div class="muted">Categories: ${esc(g.suggested_categories)}</div>` : ""}
          <div class="muted">${esc(g.values)}</div>
        </div>`;
      }).join("")}
    </div>
    <hr style="border:0;border-top:1px solid var(--rule);" />
    <div class="form-row"><label>New Group Name</label><input type="text" id="tgName" placeholder="e.g., For Whom" /></div>
    <div class="form-row"><label>Values (comma-separated)</label><input type="text" id="tgVals" placeholder="e.g., self,wife,parents,home" /></div>
    <div class="form-row"><label>Show for Categories (blank = all)</label><input type="text" id="tgCats" placeholder="e.g., Food & Groceries,Health & Medical" /></div>
    <button class="btn btn-primary" id="tgSave">Add Tag Group</button>
  `);
  if ($("tgSeedBtn")) $("tgSeedBtn").onclick = async () => {
    const existingNames = new Set(state.tagGroups.map((g) => (g.name || "").trim().toLowerCase()));
    let added = 0;
    for (const d of DEFAULT_TAG_GROUPS) {
      if (!existingNames.has(d.name.trim().toLowerCase())) {
        await state.adapter.addTagGroup({ name: d.name, values: d.values, suggested_categories: d.suggested_categories });
        added++;
      }
    }
    toast(added ? `Loaded ${added} default tag group(s)` : "All defaults already present");
    await loadAll();
    openTagGroupsDrawer();
  };
  $("drawerBody").querySelectorAll("[data-ed-tg]").forEach((b) => {
    b.onclick = async () => {
      const g = state.tagGroups.find((x) => x.tag_group_id === b.dataset.edTg);
      const next = prompt(`Edit values for ${g.name} (comma-separated):`, g.values);
      if (next === null) return;
      await state.adapter.updateTagGroup(g.tag_group_id, { values: next.trim() });
      await loadAll();
      openTagGroupsDrawer();
    };
  });
  $("drawerBody").querySelectorAll("[data-arch-tg]").forEach((b) => {
    b.onclick = async () => {
      const g = state.tagGroups.find((x) => x.tag_group_id === b.dataset.archTg);
      const nextStatus = (g.status || "active") === "archived" ? "active" : "archived";
      await state.adapter.updateTagGroup(g.tag_group_id, { status: nextStatus });
      await loadAll();
      openTagGroupsDrawer();
    };
  });
  $("tgSave").onclick = async () => {
    const name = $("tgName").value.trim(), values = $("tgVals").value.trim();
    if (!name || !values) return toast("Name and values required");
    await state.adapter.addTagGroup({ name, values, suggested_categories: $("tgCats").value });
    toast("Tag group added");
    await loadAll();
    openTagGroupsDrawer();
  };
}

function renderEntityPropsEditor(props = {}, kind = "person") {
  const platforms = [...new Set([
    ...state.accounts.map((a) => (a.platform || "").trim()),
    ...state.people.map((x) => (parseEntityProps(x).platform || "").trim()),
  ].filter(Boolean))].sort();
  const activeAccs = state.accounts.filter((a) => a.status !== "closed");
  const isHold = props.is_holding === "true" || props.is_holding === true || Boolean(props.purchase_value || props.maturity_date || props.asset_class);
  const custom = Array.isArray(props.custom) ? props.custom : [];
  return `
    <hr style="border:0;border-top:1px solid var(--rule);margin:4px 0;" />
    <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
      <input type="checkbox" id="entHoldChk" ${isHold || kind === "entity" ? "checked" : ""} />
      Financial Holding / Instrument (Bond, FD, RD, MF, Stock, Policy)
    </label>
    <div id="entHoldPane" class="stack ${isHold || kind === "entity" ? "" : "hidden"}" style="gap:8px;padding:10px;border:1px solid var(--rule);border-radius:8px;">
      <div class="grid-3">
        <div class="form-row"><label>Platform (App)</label>
          <input type="text" id="epPropPlat" list="entPlatList" value="${esc(props.platform || "")}" placeholder="e.g., Stable Money, Zerodha" />
          <datalist id="entPlatList">${platforms.map((pl) => `<option value="${esc(pl)}">`).join("")}</datalist>
        </div>
        <div class="form-row"><label>Provider (Bank / Depository)</label>
          <input type="text" id="epPropProv" value="${esc(props.provider || "")}" placeholder="e.g., SBI, CDSL, NSDL" />
        </div>
        <div class="form-row"><label>Linked Account</label>
          <select id="epPropLinkAcc"><option value="">None</option>${activeAccs.map((a) => `<option value="${esc(a.account_id)}" ${a.account_id === props.linked_account_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="grid-3">
        <div class="form-row"><label>Asset Class</label>
          <select id="epPropAsset">${ACCOUNT_ASSET_CLASSES.map((c) => `<option value="${esc(c)}" ${c === (props.asset_class || "Corporate Bonds") ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
        </div>
        <div class="form-row"><label>Purpose</label>
          <select id="epPropPur">${ACCOUNT_PURPOSES.map(([k, l]) => `<option value="${esc(k)}" ${k === (props.purpose || "investment") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
        </div>
        <div class="form-row"><label>Liquidity</label>
          <select id="epPropLiq">${ACCOUNT_LIQUIDITIES.map(([k, l]) => `<option value="${esc(k)}" ${k === (props.liquidity || "locked") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="grid-3">
        <div class="form-row"><label>Purchase Date</label><input type="date" id="epPropPurDate" value="${esc(props.purchase_date || "")}" /></div>
        <div class="form-row"><label>Purchase Value (INR)</label><input type="number" step="0.01" id="epPropPurVal" value="${esc(props.purchase_value || "")}" placeholder="0.00" /></div>
        <div class="form-row"><label>Current Value (optional)</label><input type="number" step="0.01" id="epPropCurVal" value="${esc(props.current_value || "")}" placeholder="Same as purchase" /></div>
      </div>
      <div class="grid-3">
        <div class="form-row"><label>Duration (months)</label><input type="number" id="epPropDur" value="${esc(props.duration_months || "")}" placeholder="e.g., 60" /></div>
        <div class="form-row"><label>Maturity / Lock-in End</label><input type="date" id="epPropMat" value="${esc(props.maturity_date || "")}" /></div>
        <div class="form-row"><label>Current NAV / Unit Price</label><input type="number" step="0.01" id="epPropNav" value="${esc(props.current_nav || "")}" placeholder="Optional" /></div>
      </div>
      <div class="grid-3">
        <div class="form-row"><label>Interest Rate (% p.a.)</label><input type="number" step="0.01" id="epPropRate" value="${esc(props.interest_rate || "")}" placeholder="e.g., 9.5" /></div>
        <div class="form-row"><label>Interest Type</label>
          <select id="epPropIntType">
            <option value="compound" ${(props.interest_type || "compound") === "compound" ? "selected" : ""}>Compound</option>
            <option value="simple" ${props.interest_type === "simple" ? "selected" : ""}>Simple (SI)</option>
          </select>
        </div>
        <div class="form-row"><label>Payout Frequency</label>
          <select id="epPropFreq">${PAYOUT_FREQS.map(([k, l]) => `<option value="${esc(k)}" ${k === (props.payout_freq || "") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="form-row"><label>Payout To Account</label>
        <select id="epPropPayAcc"><option value="">None</option>${activeAccs.map((a) => `<option value="${esc(a.account_id)}" ${a.account_id === props.payout_account_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
      </div>
    </div>
    <div class="stack" style="gap:6px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="font-size:12.5px;">Custom Properties (Key → Value)</strong>
        <button type="button" class="btn btn-outline btn-sm" id="btnAddCustomProp">+ Add Property</button>
      </div>
      <div id="customPropsList" class="stack" style="gap:6px;">
        ${custom.map((c) => `
          <div class="custom-prop-row" style="display:flex;gap:6px;align-items:center;">
            <input type="text" class="cp-key" value="${esc(c.key)}" placeholder="Property name (e.g., ISIN, Issuer)" style="flex:1;" />
            <input type="text" class="cp-val" value="${esc(c.value)}" placeholder="Value" style="flex:1;" />
            <button type="button" class="btn btn-ghost btn-sm cp-del">&times;</button>
          </div>`).join("")}
      </div>
    </div>
  `;
}

function bindEntityPropsEditor() {
  if ($("entHoldChk")) $("entHoldChk").onchange = (e) => {
    $("entHoldPane")?.classList.toggle("hidden", !e.target.checked);
  };
  const bindDel = (row) => {
    row.querySelector(".cp-del").onclick = () => row.remove();
  };
  $("customPropsList")?.querySelectorAll(".custom-prop-row").forEach(bindDel);
  if ($("btnAddCustomProp")) $("btnAddCustomProp").onclick = () => {
    const div = document.createElement("div");
    div.className = "custom-prop-row";
    div.style.cssText = "display:flex;gap:6px;align-items:center;";
    div.innerHTML = `
      <input type="text" class="cp-key" placeholder="Property name (e.g., ISIN, Issuer)" style="flex:1;" />
      <input type="text" class="cp-val" placeholder="Value" style="flex:1;" />
      <button type="button" class="btn btn-ghost btn-sm cp-del">&times;</button>`;
    bindDel(div);
    $("customPropsList").appendChild(div);
  };
}

function readEntityPropsEditor() {
  const isHold = Boolean($("entHoldChk")?.checked);
  const custom = [...($("customPropsList")?.querySelectorAll(".custom-prop-row") || [])].map((row) => ({
    key: row.querySelector(".cp-key").value.trim(),
    value: row.querySelector(".cp-val").value.trim(),
  })).filter((c) => c.key && c.value);
  const out = {};
  if (isHold) {
    out.is_holding = "true";
    out.platform = $("epPropPlat").value.trim();
    out.provider = $("epPropProv")?.value.trim() || "";
    out.linked_account_id = $("epPropLinkAcc").value;
    out.asset_class = $("epPropAsset").value;
    out.purpose = $("epPropPur").value;
    out.liquidity = $("epPropLiq").value;
    out.purchase_date = $("epPropPurDate").value;
    out.purchase_value = $("epPropPurVal").value.trim();
    out.current_value = $("epPropCurVal").value.trim();
    out.current_nav = $("epPropNav")?.value.trim() || "";
    out.duration_months = $("epPropDur")?.value.trim() || "";
    out.maturity_date = $("epPropMat").value || (out.duration_months && Number(out.duration_months) > 0 ? addMonthsISO(out.purchase_date || todayISO(), Number(out.duration_months)) : "");
    out.interest_rate = $("epPropRate").value.trim();
    out.interest_type = $("epPropIntType")?.value || "compound";
    out.payout_freq = $("epPropFreq").value;
    out.payout_account_id = $("epPropPayAcc").value;
  }
  if (custom.length) out.custom = custom;
  return Object.keys(out).length ? JSON.stringify(out) : "";
}

function openEntityFormDrawer(personId = null, prefill = {}) {
  const p = personId ? state.people.find((x) => x.person_id === personId) : null;
  const allBps = getActiveBlueprints().filter((b) => !parseBpCaps(b).has("ledger"));
  const initBp = p ? inferEntityBlueprintId(p) : (prefill.blueprint_id || "bp_person");
  const initProps = p ? parseEntityProps(p) : { ...prefill };

  const draft = {
    blueprint_id: allBps.some((b) => b.blueprint_id === initBp) ? initBp : (allBps[0]?.blueprint_id || "bp_person"),
    name: p?.name || "",
    kind: p?.kind || (initBp === "bp_person" ? "person" : (["bp_bank", "bp_platform", "bp_depository", "bp_company"].includes(initBp) ? "company" : "entity")),
    relationship: p?.relationship || (initBp === "bp_bank_rel" ? "Bank Relationship" : ""),
    phone: p?.phone || "",
    email: p?.email || "",
    upi_id: p?.upi_id || "",
    tax_id: p?.tax_id || "",
    important_date: p?.important_date || "",
    website: p?.website || "",
    address: p?.address || "",
    note: p?.note || "",
    props: initProps,
  };

  function suggestRelName() {
    if (draft.name.trim()) return draft.name;
    if (draft.blueprint_id === "bp_bank_rel" && draft.props.bank_entity_id) {
      const bank = state.people.find((x) => x.person_id === draft.props.bank_entity_id);
      return `${bank?.name || "Bank"}${draft.props.customer_id ? ` — CIF ${draft.props.customer_id}` : ""} (Self)`;
    }
    if (draft.blueprint_id === "bp_broker_rel" && draft.props.platform_entity_id) {
      const plat = state.people.find((x) => x.person_id === draft.props.platform_entity_id);
      return `${plat?.name || "Platform"}${draft.props.client_id ? ` — ID ${draft.props.client_id}` : ""} (Self)`;
    }
    return "";
  }

  function renderBody() {
    const bp = getBlueprintObj(draft.blueprint_id) || getBlueprintObj("bp_person");
    const isRelBp = ["bp_bank_rel", "bp_broker_rel"].includes(draft.blueprint_id);
    const isHoldBp = draft.blueprint_id === "bp_holding" || draft.props.is_holding === "true";
    const showContactMain = draft.blueprint_id === "bp_person" || bp?.caps.has("institution");
    const namePlaceholder = draft.blueprint_id === "bp_bank_rel" ? "Auto-generated from Bank + Customer ID (or custom)"
      : draft.blueprint_id === "bp_inventory" ? "e.g., MacBook Pro M3, LG 1.5T AC, Honda Activa"
      : draft.blueprint_id === "bp_notice" ? "e.g., HDFC Ergo Health Insurance, Passport"
      : draft.blueprint_id === "bp_place" ? "e.g., Udaipur, Kyoto"
      : "e.g., Neha, HDFC Bank, Navi Corporate Bond";

    openDrawer(p ? `Edit Entity — ${p.name}` : "Add Entity", `
      <datalist id="relPresets">${RELATIONSHIP_PRESETS.map((r) => `<option value="${esc(r)}"></option>`).join("")}</datalist>
      <div class="grid-2">
        <div class="form-row"><label>Entity Type (Blueprint)</label>
          <select id="entBpSel">${allBps.map((b) => `<option value="${esc(b.blueprint_id)}" ${b.blueprint_id === draft.blueprint_id ? "selected" : ""}>${esc(`${b.icon || ""} ${b.name}`)}</option>`).join("")}</select>
        </div>
        <div class="form-row"><label>Name${isRelBp ? ` <span class="muted">(Optional — auto-builds from Bank &amp; ID)</span>` : ""}</label>
          <input type="text" id="entName" value="${esc(draft.name)}" placeholder="${esc(namePlaceholder)}" />
        </div>
      </div>

      ${!isRelBp && !bp?.caps.has("inventory") && !bp?.caps.has("place") && !bp?.caps.has("notice") ? `
        <div class="grid-2">
          <div class="form-row"><label>Role / Relationship Label</label><input type="text" list="relPresets" id="entRel" value="${esc(draft.relationship)}" placeholder="e.g., Spouse, Employer, Friend" /></div>
          <div class="form-row"><label>Note (optional)</label><input type="text" id="entNote" value="${esc(draft.note)}" placeholder="Short context..." /></div>
        </div>` : `<div class="form-row"><label>Note (optional)</label><input type="text" id="entNote" value="${esc(draft.note)}" placeholder="Notes, context..." /></div>`}

      <div id="entDynHost" class="stack" style="gap:8px;">
        ${renderBlueprintFieldsEditor(bp, draft.props, "entf_", !isHoldBp)}
      </div>

      ${isHoldBp ? renderEntityPropsEditor(draft.props, "entity") : ""}

      <details ${showContactMain ? "open" : ""} style="border:1px solid var(--rule);border-radius:8px;padding:8px 10px;">
        <summary style="cursor:pointer;font-size:12.5px;font-weight:600;">Contact, Tax &amp; Portal Details</summary>
        <div class="stack" style="gap:8px;margin-top:8px;">
          <div class="grid-2">
            <div class="form-row"><label>Phone</label><input type="text" id="entPhone" value="${esc(draft.phone)}" placeholder="+91 ..." /></div>
            <div class="form-row"><label>Email</label><input type="email" id="entEmail" value="${esc(draft.email)}" placeholder="name@example.com" /></div>
          </div>
          <div class="grid-2">
            <div class="form-row"><label>UPI ID</label><input type="text" id="entUpi" value="${esc(draft.upi_id)}" placeholder="e.g., name@okicici" /></div>
            <div class="form-row"><label>PAN / Tax ID / GSTIN</label><input type="text" id="entTax" value="${esc(draft.tax_id)}" /></div>
          </div>
          <div class="grid-2">
            <div class="form-row"><label>Important Date</label><input type="date" id="entDate" value="${esc(draft.important_date)}" /></div>
            <div class="form-row"><label>Website / Portal URL</label><input type="url" id="entWeb" value="${esc(draft.website)}" placeholder="https://..." /></div>
          </div>
          <div class="form-row"><label>Address / City</label><input type="text" id="entAddr" value="${esc(draft.address)}" /></div>
        </div>
      </details>

      <button class="btn btn-primary" id="entSave">${p ? "Save Changes" : "Save Entity"}</button>
    `);

    const syncDraft = () => {
      draft.name = $("entName")?.value || "";
      if ($("entRel")) draft.relationship = $("entRel").value;
      if ($("entNote")) draft.note = $("entNote").value;
      if ($("entPhone")) draft.phone = $("entPhone").value;
      if ($("entEmail")) draft.email = $("entEmail").value;
      if ($("entUpi")) draft.upi_id = $("entUpi").value;
      if ($("entTax")) draft.tax_id = $("entTax").value;
      if ($("entDate")) draft.important_date = $("entDate").value;
      if ($("entWeb")) draft.website = $("entWeb").value;
      if ($("entAddr")) draft.address = $("entAddr").value;
      const dynHost = $("entDynHost");
      if (dynHost) draft.props = { ...draft.props, ...readBlueprintFieldsFrom(dynHost, "entf_") };
      if ($("entHoldChk")) {
        const holdJson = readEntityPropsEditor();
        if (holdJson) Object.assign(draft.props, JSON.parse(holdJson));
      }
    };

    if ($("entHoldChk")) bindEntityPropsEditor();
    bindBlueprintCustomProps("entf_", syncDraft);

    $("entBpSel").onchange = () => {
      syncDraft();
      draft.blueprint_id = $("entBpSel").value;
      draft.kind = draft.blueprint_id === "bp_person" ? "person" : (["bp_bank", "bp_platform", "bp_depository", "bp_company"].includes(draft.blueprint_id) ? "company" : "entity");
      if (draft.blueprint_id === "bp_bank_rel" && !draft.relationship) draft.relationship = "Bank Relationship";
      renderBody();
    };

    $("entSave").onclick = async () => {
      syncDraft();
      const finalName = suggestRelName().trim();
      if (!finalName) return toast("Name required");
      const btn = $("entSave");
      btn.disabled = true; btn.textContent = "Saving...";
      try {
        const payload = {
          name: finalName,
          kind: draft.blueprint_id === "bp_person" ? "person" : (["bp_bank", "bp_platform", "bp_depository", "bp_company"].includes(draft.blueprint_id) ? "company" : "entity"),
          blueprint_id: draft.blueprint_id,
          relationship: draft.relationship.trim(),
          phone: draft.phone.trim(),
          email: draft.email.trim(),
          upi_id: draft.upi_id.trim(),
          tax_id: draft.tax_id.trim(),
          important_date: draft.important_date,
          website: draft.website.trim(),
          address: draft.address.trim(),
          note: draft.note.trim(),
          properties: JSON.stringify(draft.props),
        };
        if (!p) {
          const targetInst = draft.props.bank_entity_id || draft.props.platform_entity_id;
          if (targetInst) payload.links = JSON.stringify([{ type: "customer_of", targetId: targetInst }]);
        }
        if (p) await state.adapter.updatePerson(personId, payload);
        else await state.adapter.addPerson(finalName, payload.note, payload.kind, payload);
        closeDrawer();
        toast(p ? "Entity updated" : "Entity added");
        await loadAll();
      } finally {
        if ($("entSave")) { $("entSave").disabled = false; $("entSave").textContent = p ? "Save Changes" : "Save Entity"; }
      }
    };
  }
  renderBody();
}

function openEditPersonDrawer(personId) { return openEntityFormDrawer(personId); }
function openPeopleDrawer(prefill = {}) { return openEntityFormDrawer(null, prefill); }

function openBlueprintsDrawer(editBpId = null) {
  const bps = getActiveBlueprints();
  const ledgerOpts = bps.filter((b) => parseBpCaps(b).has("ledger"));

  if (editBpId) {
    const isNew = editBpId === "__new__";
    const existing = !isNew ? getBlueprintObj(editBpId) : null;
    const draft = {
      name: existing?.name || "",
      category: existing?.category || "Other",
      icon: existing?.icon || "🧩",
      capabilities: existing?.capabilities || "",
      services: existing?.servicesArr ? [...existing.servicesArr] : [],
      fields: existing?.fieldsArr ? existing.fieldsArr.map((f) => ({ ...f })) : [],
    };

    const renderBpEditor = () => {
      const caps = new Set(draft.capabilities.split(",").map((x) => x.trim()).filter(Boolean));
      openDrawer(isNew ? "Create Entity Blueprint" : `Edit Blueprint — ${draft.name}`, `
        <div class="grid-3">
          <div class="form-row"><label>Blueprint Name</label><input type="text" id="bpEdName" value="${esc(draft.name)}" placeholder="e.g., Doctor / Vehicle / Policy" /></div>
          <div class="form-row"><label>Category Group</label><input type="text" id="bpEdCat" value="${esc(draft.category)}" placeholder="e.g., Health, Inventory, Places" /></div>
          <div class="form-row"><label>Icon</label><input type="text" id="bpEdIcon" value="${esc(draft.icon)}" /></div>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12.5px;">
          <label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" id="bpCapLed" ${caps.has("ledger") ? "checked" : ""} /> Holds Money / Ledger Account</label>
          <label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" id="bpCapInst" ${caps.has("institution") ? "checked" : ""} /> Institution Offering Services</label>
          <label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" id="bpCapRel" ${caps.has("relationship_parent") ? "checked" : ""} /> Relationship Parent (Holds Accounts)</label>
        </div>
        ${caps.has("institution") ? `
          <div class="card stack" style="background:var(--bg);box-shadow:none;gap:6px;padding:10px;">
            <strong style="font-size:12.5px;">Services Offered by This Institution Type</strong>
            <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px;">
              ${ledgerOpts.map((lb) => `<label style="display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" class="bp-svc-chk" value="${esc(lb.blueprint_id)}" ${draft.services.includes(lb.blueprint_id) ? "checked" : ""} /> ${esc(lb.name)}</label>`).join("")}
            </div>
          </div>` : ""}
        <div class="stack" style="gap:6px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:13px;">Property Fields (${draft.fields.length})</strong>
            <button type="button" class="btn btn-outline btn-sm" id="bpAddField">+ Add Property Field</button>
          </div>
          <div id="bpFieldList" class="stack" style="gap:8px;">
            ${draft.fields.map((f, idx) => `
              <div class="card bp-field-row stack" data-fidx="${idx}" style="background:var(--bg);box-shadow:none;padding:8px;gap:6px;">
                <div class="grid-3">
                  <div class="form-row"><label>Label</label><input type="text" class="bpf-lbl" value="${esc(f.label)}" placeholder="e.g., Warranty Expiry" /></div>
                  <div class="form-row"><label>Field Type</label><select class="bpf-type">${["text", "number", "date", "select", "entity_ref", "url", "textarea"].map((t) => `<option value="${t}" ${f.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
                  <div class="form-row"><label>Notice Days (if date)</label><input type="number" class="bpf-rem" value="${esc(f.remind_days || "")}" placeholder="e.g., 30" /></div>
                </div>
                <div style="display:flex;gap:8px;align-items:center;">
                  <input type="text" class="bpf-opts" value="${esc(Array.isArray(f.options) ? f.options.join(", ") : (Array.isArray(f.ref_blueprints) ? f.ref_blueprints.join(", ") : ""))}" placeholder="Dropdown options (comma-separated) or ref blueprint IDs" style="flex:1;" />
                  <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;"><input type="checkbox" class="bpf-ann" ${f.annual ? "checked" : ""} /> Annual</label>
                  <button type="button" class="btn btn-ghost btn-sm bpf-del" style="color:var(--over);">&times;</button>
                </div>
              </div>`).join("")}
          </div>
        </div>
        <div style="display:flex;gap:8px;justify-content:space-between;">
          <button type="button" class="btn btn-outline" id="bpBackBtn">← All Blueprints</button>
          <button type="button" class="btn btn-primary" id="bpSaveBtn">Save Blueprint</button>
        </div>
      `);

      const readFields = () => {
        draft.name = $("bpEdName").value.trim();
        draft.category = $("bpEdCat").value.trim() || "Other";
        draft.icon = $("bpEdIcon").value.trim() || "🧩";
        const newCaps = [...caps].filter((c) => !["ledger", "institution", "relationship_parent"].includes(c));
        if ($("bpCapLed").checked) newCaps.push("ledger");
        if ($("bpCapInst").checked) newCaps.push("institution");
        if ($("bpCapRel").checked) newCaps.push("relationship_parent");
        draft.capabilities = newCaps.join(",");
        if ($("drawerBody").querySelectorAll(".bp-svc-chk").length) {
          draft.services = [...$("drawerBody").querySelectorAll(".bp-svc-chk:checked")].map((c) => c.value);
        }
        draft.fields = [...$("drawerBody").querySelectorAll(".bp-field-row")].map((r, i) => {
          const lbl = r.querySelector(".bpf-lbl").value.trim();
          const type = r.querySelector(".bpf-type").value;
          const optsRaw = r.querySelector(".bpf-opts").value.trim();
          const rem = r.querySelector(".bpf-rem").value.trim();
          const ann = r.querySelector(".bpf-ann").checked;
          const prevKey = draft.fields[i]?.key;
          const key = prevKey || lbl.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || `field_${i + 1}`;
          const fObj = { key, label: lbl || key, type };
          if (type === "select" && optsRaw) fObj.options = optsRaw.split(",").map((x) => x.trim()).filter(Boolean);
          if (type === "entity_ref" && optsRaw) fObj.ref_blueprints = optsRaw.split(",").map((x) => x.trim()).filter(Boolean);
          if (rem) fObj.remind_days = Number(rem);
          if (ann) fObj.annual = true;
          return fObj;
        }).filter((f) => f.label);
      };

      $("bpCapInst").onchange = () => { readFields(); renderBpEditor(); };
      $("bpAddField").onclick = () => { readFields(); draft.fields.push({ key: "", label: "", type: "text" }); renderBpEditor(); };
      $("drawerBody").querySelectorAll(".bpf-del").forEach((b) => {
        b.onclick = () => { readFields(); const idx = Number(b.closest(".bp-field-row").dataset.fidx); draft.fields.splice(idx, 1); renderBpEditor(); };
      });
      $("bpBackBtn").onclick = () => openBlueprintsDrawer();
      $("bpSaveBtn").onclick = async () => {
        readFields();
        if (!draft.name) return toast("Blueprint name required");
        const btn = $("bpSaveBtn"); btn.disabled = true; btn.textContent = "Saving...";
        try {
          if (isNew) await state.adapter.addBlueprint(draft);
          else await state.adapter.updateBlueprint(editBpId, draft);
          toast("Blueprint saved");
          await loadAll();
          openBlueprintsDrawer();
        } finally {
          if ($("bpSaveBtn")) { $("bpSaveBtn").disabled = false; $("bpSaveBtn").textContent = "Save Blueprint"; }
        }
      };
    };
    renderBpEditor();
    return;
  }

  openDrawer("Configurable Entity Blueprints", `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <p class="muted" style="margin:0;">Every Entity Type, its properties, bank services &amp; reminder rules are data-driven here.</p>
      <button type="button" class="btn btn-primary btn-sm" id="bpNewBtn">+ New Blueprint</button>
    </div>
    <div class="stack" style="gap:8px;">
      ${bps.map((b) => {
        const fields = parseBpList(b.fields, []);
        return `
          <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;box-shadow:none;">
            <div>
              <strong>${esc(b.icon || "🧩")} ${esc(b.name)}</strong> <span class="tag tag-Low">${esc(b.category || "Other")}</span>
              <div class="muted" style="font-size:11.5px;">${fields.length} field${fields.length === 1 ? "" : "s"}${b.capabilities ? ` · ${esc(b.capabilities)}` : ""}</div>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-ed-bp="${esc(b.blueprint_id)}">Configure</button>
          </div>`;
      }).join("")}
    </div>
  `);
  $("bpNewBtn").onclick = () => openBlueprintsDrawer("__new__");
  $("drawerBody").querySelectorAll("[data-ed-bp]").forEach((b) => {
    b.onclick = () => openBlueprintsDrawer(b.dataset.edBp);
  });
}

function openTransferDrawer() {
  const active = state.accounts.filter((a) => a.status !== "closed");
  openDrawer("Inter-Account / CC Payment", `
    <p class="muted">Moves money between accounts (or pays a Credit Card bill) without counting as an expense.</p>
    <div class="form-row"><label>Transfer Type</label><select id="trType"><option value="transfer">Self Transfer</option><option value="investment_purchase">Investment Purchase</option><option value="cc_payment">Credit Card Bill Payment</option></select></div>
    <div class="grid-2">
      <div class="form-row"><label>From Account</label><select id="trFrom">${active.map((a) => `<option value="${esc(a.account_id)}">${esc(a.name)}</option>`).join("")}</select></div>
      <div class="form-row"><label>To Account</label><select id="trTo">${active.map((a, i) => `<option value="${esc(a.account_id)}" ${i === 1 ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
    </div>
    <div class="grid-3">
      <div class="form-row"><label>Amount (INR)</label><input type="number" step="0.01" id="trAmt" placeholder="0.00" /></div>
      <div class="form-row"><label>Date</label><input type="date" id="trDate" value="${todayISO()}" /></div>
      <div class="form-row"><label>Time</label><input type="time" id="trTime" value="${nowTimeLocal()}" /></div>
    </div>
    <div class="form-row"><label>Note</label><input type="text" id="trNote" placeholder="e.g., Moving balance before closing Yes Bank" /></div>
    <button class="btn btn-primary" id="trSave">Record Transfer</button>
  `);
  $("trSave").onclick = async () => {
    const from = $("trFrom").value, to = $("trTo").value, amt = Number($("trAmt").value);
    if (from === to) return toast("Pick two different accounts");
    if (!amt || amt <= 0) return toast("Enter a valid amount");
    await state.adapter.addTransfer({ date: $("trDate").value, time: $("trTime").value, from_account_id: from, to_account_id: to, amount: amt, note: $("trNote").value, type: $("trType").value });
    closeDrawer();
    toast("Transfer recorded");
    await loadAll();
  };
}

function openSettleDrawer(person) {
  const active = state.accounts.filter((a) => a.status !== "closed");
  openDrawer(`Settle Up with ${person}`, `
    <p class="muted">Marks all receivables from <strong>${esc(person)}</strong> as settled and optionally logs the incoming payment.</p>
    <div class="form-row"><label>Received Into Account</label>
      <select id="stlAcc">
        ${active.map((a) => `<option value="${esc(a.account_id)}">${esc(a.name)}</option>`).join("")}
        <option value="">Don't log bank transaction</option>
      </select>
    </div>
    <button class="btn btn-primary" id="stlConfirm">Confirm Settlement</button>
  `);
  $("stlConfirm").onclick = async () => {
    const amt = await state.adapter.settlePerson(person, $("stlAcc").value || null);
    closeDrawer();
    toast(`Settled ${fmtINR(amt)} with ${person}`);
    await loadAll();
  };
}

function openCsvImportDrawer() {
  const active = state.accounts.filter((a) => a.status !== "closed");
  let mode = "pdf";
  openDrawer("Import Statement (PDF / CSV)", `
    <div class="toolbar" style="margin-bottom:4px;">
      <button class="chip active" id="impTabPdf">PDF Statement</button>
      <button class="chip" id="impTabCsv">CSV / Cashew</button>
    </div>
    <div class="form-row"><label>Target Account</label><select id="csvAcc">${active.map((a) => `<option value="${esc(a.account_id)}">${esc(a.name)}</option>`).join("")}</select></div>
    <div id="impPdfPane" class="stack">
      <p class="muted">Runs 100% in your browser via <code>pdf.js</code>. Supports password-protected bank/CC PDFs and skips duplicates.</p>
      <div class="grid-2">
        <div class="form-row"><label>PDF Statement(s)</label><input type="file" id="pdfFile" accept=".pdf,application/pdf" multiple /></div>
        <div class="form-row"><label>PDF Password (if locked)</label><input type="password" id="pdfPass" placeholder="Optional" /></div>
      </div>
      <div id="pdfPreview" class="stack"></div>
    </div>
    <div id="impCsvPane" class="stack hidden">
      <p class="muted">Upload one or more Bank Statement or Cashew CSVs. Duplicates (same date + amount + description) are skipped.</p>
      <div class="form-row"><label>CSV File(s)</label><input type="file" id="csvFile" accept=".csv,text/csv" multiple /></div>
      <div id="csvMapper" class="stack"></div>
    </div>
  `, true);

  const switchMode = (m) => {
    mode = m;
    $("impTabPdf").classList.toggle("active", m === "pdf");
    $("impTabCsv").classList.toggle("active", m === "csv");
    $("impPdfPane").classList.toggle("hidden", m !== "pdf");
    $("impCsvPane").classList.toggle("hidden", m !== "csv");
  };
  $("impTabPdf").onclick = () => switchMode("pdf");
  $("impTabCsv").onclick = () => switchMode("csv");

  async function parseSelectedPdf() {
    const files = [...($("pdfFile").files || [])].sort((a, b) => a.name.localeCompare(b.name));
    if (!files.length) return;
    $("pdfPreview").innerHTML = `<p class="muted">Loading PDF parser...</p>`;
    try {
      const pdfjsLib = await import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.min.mjs");
      pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.worker.min.mjs";
      let password = $("pdfPass").value || undefined;
      let rows = [];
      let ocrUsedCount = 0;
      const ocrFailedFiles = [];
      let ocrScheduler = null;
      const getOcrScheduler = async () => {
        if (ocrScheduler) return ocrScheduler;
        const TesseractMod = await import("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js");
        const createWorker = TesseractMod.createWorker || TesseractMod.default?.createWorker;
        const createScheduler = TesseractMod.createScheduler || TesseractMod.default?.createScheduler;
        if (!createWorker) throw new Error("OCR engine unavailable");
        if (createScheduler) {
          const poolSize = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
          const sched = createScheduler();
          const workers = await Promise.all(Array.from({ length: poolSize }, () => createWorker("eng")));
          workers.forEach((w) => sched.addWorker(w));
          ocrScheduler = sched;
          return sched;
        }
        const single = await createWorker("eng");
        ocrScheduler = {
          addJob: (_kind, img) => single.recognize(img),
          terminate: () => single.terminate(),
        };
        return ocrScheduler;
      };
      try {
        for (let fi = 0; fi < files.length; fi++) {
          const f = files[fi];
          $("pdfPreview").innerHTML = `<p class="muted">Parsing ${fi + 1} / ${files.length}: ${esc(f.name)}...</p>`;
          const data = await f.arrayBuffer();
          let doc;
          try {
            doc = await pdfjsLib.getDocument({ data: data.slice(0), password }).promise;
          } catch (err) {
            if (err?.name === "PasswordException") {
              password = prompt(`Enter password for ${f.name}:`);
              if (!password) { $("pdfPreview").innerHTML = `<p class="muted">Cancelled (password required for ${esc(f.name)}).</p>`; return; }
              $("pdfPass").value = password;
              doc = await pdfjsLib.getDocument({ data: data.slice(0), password }).promise;
            } else throw err;
          }
          const pagesData = [];
          for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const [content, opList] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
            pagesData.push({
              items: content.items.map((it) => ({ x: it.transform[4], y: it.transform[5], str: it.str })),
              borders: extractHorizontalBorders(opList, pdfjsLib.OPS),
            });
          }
          const hasAnyText = pagesData.some((p) => p.items.some((it) => (it.str || "").trim().length > 0));
          if (!hasAnyText) {
            // On-demand parallel in-browser OCR fallback (P2-12) for flattened/scanned PDFs
            try {
              const sched = await getOcrScheduler();
              const ocrScale = 2.5;
              $("pdfPreview").innerHTML = `<p class="muted">OCR ${fi + 1} / ${files.length}: ${esc(f.name)} (${doc.numPages} pages, parallel pool)...</p>`;
              const ocrPagesData = await Promise.all(
                Array.from({ length: doc.numPages }, async (_, idx) => {
                  const i = idx + 1;
                  const page = await doc.getPage(i);
                  const viewport = page.getViewport({ scale: ocrScale });
                  const canvas = document.createElement("canvas");
                  canvas.width = Math.ceil(viewport.width);
                  canvas.height = Math.ceil(viewport.height);
                  await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
                  const { data: ocrRes } = await sched.addJob("recognize", canvas);
                  const words = ocrRes?.words || [];
                  const ch = canvas.height;
                  canvas.width = 0;
                  canvas.height = 0;
                  return {
                    items: ocrWordsToPdfItems(words, ch, ocrScale),
                    borders: pagesData[i - 1]?.borders || [],
                  };
                })
              );
              const parsedOcr = parseBankPdfPages(ocrPagesData);
              parsedOcr.forEach((r) => rows.push({ ...r, fileName: f.name, fromOcr: true }));
              ocrUsedCount++;
            } catch (ocrErr) {
              console.warn("OCR fallback failed for", f.name, ocrErr);
              ocrFailedFiles.push(f.name);
            }
            continue;
          }
          parseBankPdfPages(pagesData).forEach((r) => rows.push({ ...r, fileName: f.name }));
        }
      } finally {
        if (ocrScheduler) { try { await ocrScheduler.terminate(); } catch {} }
      }
      const ocrFailNote = ocrFailedFiles.length
        ? `<div class="card" style="border-color:var(--warn, #d97706);background:var(--bg);box-shadow:none;padding:10px 14px;font-size:12.5px;"><strong>Could not OCR ${ocrFailedFiles.length} PDF${ocrFailedFiles.length === 1 ? "" : "s"}:</strong> ${esc(ocrFailedFiles.slice(0, 6).join(", "))}${ocrFailedFiles.length > 6 ? ` +${ocrFailedFiles.length - 6} more` : ""}. Check internet access for OCR model download or upload the original password-protected PDF.</div>`
        : "";
      if (!rows.length) {
        $("pdfPreview").innerHTML = ocrFailNote || `<p class="muted">No transaction rows detected (PDF may be scanned/image-only or use an unsupported layout).</p>`;
        return;
      }
      const selectedAccId = $("csvAcc")?.value || "";
      rows = markPdfDuplicates(rows, state.txns, selectedAccId);
      const manualMatch = matchManualTransactions(rows, state.txns, selectedAccId);
      rows = manualMatch.rows;
      const manualMatchedCount = rows.filter((r) => r.linkManual).length;
      const manualNote = (manualMatchedCount || manualMatch.unmatchedManualIds.length)
        ? `<div class="card" style="border-color:var(--accent);background:var(--bg);box-shadow:none;padding:10px 14px;font-size:12.5px;">Manual match (P2-10): <strong>${manualMatchedCount}</strong> matched to existing manual entries (unchecked to prevent duplicates)${manualMatch.unmatchedManualIds.length ? ` · <strong>${manualMatch.unmatchedManualIds.length}</strong> manual entr${manualMatch.unmatchedManualIds.length === 1 ? "y" : "ies"} still pending bank confirmation` : ""}.</div>`
        : "";

      let hideDups = false;
      const renderPdfPreview = () => {
        const selected = rows.filter((r) => r.include);
        const dupCount = rows.filter((r) => r.isDup).length;
        const totDeb = selected.filter((r) => r.direction === "debit").reduce((s, r) => s + Number(r.amount || 0), 0);
        const totCred = selected.filter((r) => r.direction === "credit").reduce((s, r) => s + Number(r.amount || 0), 0);
        const visible = hideDups ? rows.map((r, i) => ({ r, i })).filter(({ r }) => !r.isDup) : rows.map((r, i) => ({ r, i }));
        const balFailCount = rows.filter((r) => r.balOk === false).length;
        const ocrNote = ocrUsedCount
          ? `<div class="card" style="border-color:var(--warn, #d97706);background:var(--bg);box-shadow:none;padding:10px 14px;font-size:12.5px;">Used in-browser <strong>OCR</strong> on <strong>${ocrUsedCount}</strong> flattened/image PDF${ocrUsedCount === 1 ? "" : "s"}${balFailCount ? ` · <strong>${balFailCount}</strong> row${balFailCount === 1 ? "" : "s"} flagged <strong>CHECK</strong> (running balance mismatch)` : " · all running balances matched"}.</div>`
          : "";
        $("pdfPreview").innerHTML = `
          ${ocrFailNote}
          ${ocrNote}
          ${manualNote}
          <div class="card" style="background:var(--bg);box-shadow:none;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
            <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12.5px;">
              <span>${files.length} file${files.length === 1 ? "" : "s"} · Selected: <strong>${selected.length} / ${rows.length}</strong>${dupCount ? ` (${dupCount} dup)` : ""}</span>
              <span>Debits: <strong style="color:var(--over);">${fmtINR(totDeb)}</strong></span>
              <span>Credits: <strong style="color:var(--ok);">${fmtINR(totCred)}</strong></span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <button class="btn btn-ghost btn-sm" id="pdfSelAll">${selected.length === rows.length ? "Deselect All" : "Select All"}</button>
              ${dupCount ? `<button class="btn btn-ghost btn-sm" id="pdfHideDup">${hideDups ? "Show Dups" : "Hide Dups"}</button>` : ""}
              <button class="btn btn-primary btn-sm" id="pdfImportBtn">Import ${selected.length} Selected</button>
            </div>
          </div>
          <div style="max-height:58vh;overflow-y:auto;border:1px solid var(--rule);border-radius:8px;">
            <table style="font-size:12.5px;width:100%;">
              <thead><tr><th style="width:32px;"></th><th style="width:130px;">Date</th><th>Description</th><th style="width:92px;">Type</th><th class="num" style="width:110px;">Amount</th></tr></thead>
              <tbody>
                ${visible.map(({ r, i }) => `
                  <tr style="opacity:${r.include ? "1" : "0.5"};">
                    <td><input type="checkbox" data-pchk="${i}" ${r.include ? "checked" : ""} /></td>
                    <td><input type="date" data-pdate="${i}" value="${esc(r.date)}" style="padding:4px 6px;font-size:12px;width:124px;" /></td>
                    <td>
                      <div style="display:flex;align-items:center;gap:6px;">
                        <input type="text" data-pdesc="${i}" value="${esc(r.description)}" style="padding:4px 6px;font-size:12px;width:100%;" />
                        ${r.isDup ? `<span class="tag tag-partial" style="flex-shrink:0;">DUP</span>` : ""}
                        ${r.linkManual ? `<button type="button" class="btn btn-outline btn-sm" data-plink="${i}" style="flex-shrink:0;padding:2px 7px;font-size:11px;" title="Link bank details to manual entry (${esc(r.matchedManualDate)}, ${esc(r.matchedManualAmount)})">Link &amp; Verify</button>` : ""}
                        ${r.linkedDone ? `<span class="tag tag-split" style="flex-shrink:0;">LINKED</span>` : ""}
                        ${r.balOk === false ? `<span class="tag tag-over" style="flex-shrink:0;" title="Running balance mismatch — verify amount/type">CHECK</span>` : ""}
                      </div>
                    </td>
                    <td><select data-pdir="${i}" style="padding:4px 6px;font-size:12px;"><option value="debit" ${r.direction === "debit" ? "selected" : ""}>Debit</option><option value="credit" ${r.direction === "credit" ? "selected" : ""}>Credit</option></select></td>
                    <td class="num"><input type="number" step="0.01" data-pamt="${i}" value="${esc(r.amount)}" style="padding:4px 6px;font-size:12px;width:100px;text-align:right;" /></td>
                  </tr>`).join("")}
              </tbody>
            </table>
          </div>`;

        $("pdfSelAll").onclick = () => { const next = selected.length !== rows.length; rows.forEach((r) => { r.include = next; }); renderPdfPreview(); };
        if ($("pdfHideDup")) $("pdfHideDup").onclick = () => { hideDups = !hideDups; renderPdfPreview(); };
        $("pdfPreview").querySelectorAll("[data-pchk]").forEach((el) => { el.onchange = () => { rows[Number(el.dataset.pchk)].include = el.checked; renderPdfPreview(); }; });
        $("pdfPreview").querySelectorAll("[data-pdate]").forEach((el) => { el.onchange = () => { rows[Number(el.dataset.pdate)].date = el.value; }; });
        $("pdfPreview").querySelectorAll("[data-pdesc]").forEach((el) => { el.oninput = () => { rows[Number(el.dataset.pdesc)].description = el.value; }; });
        $("pdfPreview").querySelectorAll("[data-pdir]").forEach((el) => { el.onchange = () => { rows[Number(el.dataset.pdir)].direction = el.value; renderPdfPreview(); }; });
        $("pdfPreview").querySelectorAll("[data-pamt]").forEach((el) => { el.oninput = () => { rows[Number(el.dataset.pamt)].amount = Number(el.value || 0); }; });
        $("pdfPreview").querySelectorAll("[data-plink]").forEach((btn) => {
          btn.onclick = async () => {
            const idx = Number(btn.dataset.plink);
            const row = rows[idx];
            if (!row?.matchedManualTxnId) return;
            btn.disabled = true;
            btn.textContent = "Linking...";
            try {
              await state.adapter.updateBankTransaction(row.matchedManualTxnId, {
                date: row.date || row.matchedManualDate,
                raw_description: row.description || row.matchedManualDesc,
                source: "pdf",
              });
              row.linkManual = false;
              row.linkedDone = true;
              row.include = false;
              await loadAll();
              toast("Manual entry linked & verified");
              renderPdfPreview();
            } catch (err) {
              btn.disabled = false;
              btn.textContent = "Link & Verify";
              toast("Link failed: " + (err?.message || err));
            }
          };
        });

        $("pdfImportBtn").onclick = async () => {
          const picked = rows.filter((r) => r.include && Number(r.amount) > 0);
          if (!picked.length) return toast("Select at least one row");
          const btn = $("pdfImportBtn");
          btn.disabled = true;
          btn.textContent = "Importing...";
          try {
            const accId = $("csvAcc").value;
            const toAdd = assignStatementTimes(picked.map((r) => ({
              date: r.date || todayISO(),
              account_id: accId,
              amount: Math.abs(Number(r.amount)),
              direction: r.direction,
              raw_description: r.description.trim(),
              source: "pdf",
              reconcile_status: "unsplit",
              type: r.direction === "credit" ? "income" : "expense",
            })));
            for (let k = 0; k < toAdd.length; k += 200) {
              await state.adapter.addBankTransactionsBatch(toAdd.slice(k, k + 200));
            }
            closeDrawer();
            toast(`Imported ${toAdd.length} PDF transactions`);
            await loadAll();
          } finally {
            if ($("pdfImportBtn")) { $("pdfImportBtn").disabled = false; $("pdfImportBtn").textContent = `Import ${picked.length} Selected`; }
          }
        };
      };
      renderPdfPreview();
    } catch (err) {
      $("pdfPreview").innerHTML = `<p class="muted" style="color:var(--over);">PDF parse error: ${esc(err?.message || err)}</p>`;
    }
  }
  $("pdfFile").onchange = parseSelectedPdf;
  $("csvFile").onchange = async () => {
    const files = [...($("csvFile").files || [])].sort((a, b) => a.name.localeCompare(b.name));
    if (!files.length) return;
    let headers = null;
    const body = [];
    for (const f of files) {
      const parsed = parseCSVText(await f.text());
      if (parsed.length < 2) continue;
      if (!headers) headers = parsed[0];
      body.push(...parsed.slice(1));
    }
    if (!headers || !body.length) return toast("CSV appears empty");
    const findCol = (pats) => headers.findIndex((h) => pats.some((p) => h.toLowerCase().includes(p)));
    const dIdx = Math.max(0, findCol(["date"]));
    const descIdx = Math.max(0, findCol(["title", "desc", "narration", "particular", "note"]));
    const amtIdx = Math.max(0, findCol(["amount", "debit", "withdrawal"]));
    const dirIdx = findCol(["direction", "income", "type", "cr/dr", "dr/cr"]);
    const opts = (sel) => headers.map((h, i) => `<option value="${i}" ${i === sel ? "selected" : ""}>${esc(h || `Col ${i + 1}`)}</option>`).join("");

    $("csvMapper").innerHTML = `
      <div class="grid-3">
        <div class="form-row"><label>Date Col</label><select id="mDate">${opts(dIdx)}</select></div>
        <div class="form-row"><label>Description Col</label><select id="mDesc">${opts(descIdx)}</select></div>
        <div class="form-row"><label>Amount Col</label><select id="mAmt">${opts(amtIdx)}</select></div>
      </div>
      <div class="form-row"><label>Direction / Income Col (optional)</label><select id="mDir"><option value="-1">Assume Debit (-)</option>${opts(dirIdx)}</select></div>
      <div class="muted">Found ${body.length} rows. Preview first 3:</div>
      <div class="card" style="padding:8px;font-size:12px;">
        ${body.slice(0, 3).map((r) => `<div>${esc(r[dIdx] || "")} · ${esc(r[descIdx] || "")} · ${dirIdx >= 0 ? `<span>${esc(r[dirIdx] || "")}</span> · ` : ""}<strong>${esc(r[amtIdx] || "")}</strong></div>`).join("")}
      </div>
      <button class="btn btn-primary" id="csvRun">Import ${body.length} Rows</button>
    `;

    $("csvRun").onclick = async () => {
      const btn = $("csvRun");
      btn.disabled = true;
      btn.textContent = "Importing...";
      try {
        const iD = Number($("mDate").value), iN = Number($("mDesc").value), iA = Number($("mAmt").value), iT = Number($("mDir").value);
        const accId = $("csvAcc").value;
        const parsedCsvRows = [];
        for (const r of body) {
          const rawAmt = Number(String(r[iA] || "0").replace(/[^0-9.-]/g, ""));
          if (!rawAmt) continue;
          const absAmt = Math.abs(rawAmt);
          const dateVal = String(r[iD] || todayISO()).slice(0, 10);
          const descVal = String(r[iN] || "Imported transaction").trim();
          const dirRaw = iT >= 0 ? String(r[iT] || "").toLowerCase() : "";
          const direction = (rawAmt > 0 && dirRaw === "true") || dirRaw.includes("credit") || dirRaw === "cr" ? "credit" : "debit";
          parsedCsvRows.push({ date: dateVal, amount: absAmt, direction, description: descVal });
        }
        // Use occurrence-aware dedup scoped by (date, account_id, direction, amount, description)
        // so same-day repeat debits and debit/credit reversals are never dropped.
        const toAdd = markPdfDuplicates(parsedCsvRows, state.txns, accId)
          .filter((r) => !r.isDup)
          .map((r) => ({
            date: r.date,
            account_id: accId,
            amount: r.amount,
            direction: r.direction,
            raw_description: r.description,
            source: "csv",
            reconcile_status: "unsplit",
            type: r.direction === "credit" ? "income" : "expense",
          }));
        // Batch in chunks of 200 for Sheets API safety
        const timed = assignStatementTimes(toAdd);
        for (let k = 0; k < timed.length; k += 200) {
          await state.adapter.addBankTransactionsBatch(timed.slice(k, k + 200));
        }
        closeDrawer();
        toast(`Imported ${toAdd.length} new transactions`);
        await loadAll();
      } finally {
        btn.disabled = false;
        btn.textContent = `Import ${body.length} Rows`;
      }
    };
  };
}

function buildFullBackupPayload() {
  return {
    exported_at: new Date().toISOString(),
    version: 3,
    inbox: state.inbox,
    tasks: state.tasks,
    accounts: state.accounts,
    txns: state.txns,
    splits: state.splits,
    people: state.people,
    groups: state.groups,
    categories: state.categories,
    tagGroups: state.tagGroups,
    checkpoints: state.checkpoints,
    attachments: state.attachments,
    meta: state.meta,
    goals: state.goals,
    entityBlueprints: state.blueprints,
  };
}

const NIGHTLY_APPS_SCRIPT = `function nightlyBackup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var folders = DriveApp.getFoldersByName('PersonalBrainOS_Backups');
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder('PersonalBrainOS_Backups');
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var name = 'PersonalBrainOS_AutoBackup_' + stamp;
  DriveApp.getFileById(ss.getId()).makeCopy(name, folder);
  // Keep last 30 backups
  var files = [];
  var it = folder.getFiles();
  while (it.hasNext()) { var f = it.next(); if (f.getName().indexOf('PersonalBrainOS_AutoBackup_') === 0) files.push(f); }
  files.sort(function(a, b) { return b.getDateCreated() - a.getDateCreated(); });
  for (var i = 30; i < files.length; i++) files[i].setTrashed(true);
}`;

function openSettingsDrawer() {
  const mode = localStorage.getItem("pbos_mode") || "demo";
  const cid = getCleanClientId();
  const lastBkp = localStorage.getItem("pbos_last_backup_at") || "Never";
  openDrawer("Storage & Google Sheet Setup", `
    <p class="muted">Zero-cost BYO storage: use Demo Mode locally or sign in with Google to sync with your own private Google Sheet.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-primary" id="stQuickGoogle">Sign in with Google</button>
      <button class="btn btn-outline" id="stSignOut">Sign Out &amp; Clear Cache</button>
    </div>
    <div class="form-row"><label>Storage Mode</label>
      <select id="stMode">
        <option value="demo" ${mode === "demo" ? "selected" : ""}>Local Demo (Browser)</option>
        <option value="google" ${mode === "google" ? "selected" : ""}>Google Sheets (Private OAuth)</option>
      </select>
    </div>
    <div class="form-row"><label>Google OAuth Client ID (pre-configured)</label>
      <input type="text" id="stCid" value="${esc(cid)}" placeholder="12345-xxxx.apps.googleusercontent.com" />
    </div>
    <div class="form-row"><label>Short-Term Horizon Threshold (months)</label>
      <input type="number" min="1" max="120" id="stShortTerm" value="${esc(getShortTermMonths())}" />
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-outline" id="stSave">Save &amp; Connect</button>
      <button class="btn btn-outline" id="stResetDemo">Reset Demo Data</button>
    </div>
    <hr style="border:0;border-top:1px solid var(--rule);margin:8px 0;" />
    <h3 style="font-size:15px;">Full Backup &amp; Restore (All 14 Tabs)</h3>
    <p class="muted">Last backup: <strong>${esc(lastBkp)}</strong>. Includes Tasks, Finance, Splits, Goals, Entities/Tree, Blueprints, Checkpoints, Categories, Tag Groups &amp; Meta.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-primary btn-sm" id="stExportBtn">Download Full JSON</button>
      <button class="btn btn-outline btn-sm" id="stDriveBkpBtn">Backup to Google Drive</button>
      <button class="btn btn-outline btn-sm" id="stDedupBtn">Remove &amp; Merge Duplicates</button>
      <button class="btn btn-outline btn-sm" id="stSyncCatBtn">Sync Blueprints &amp; India Banks</button>
    </div>
    <div class="form-row" style="margin-top:6px;"><label>Restore / Import JSON Backup</label><input type="file" id="stImportFile" accept=".json,application/json" /></div>
    <button class="btn btn-outline btn-sm" id="stImportBtn" style="align-self:flex-start;">Import Backup File</button>
    <hr style="border:0;border-top:1px solid var(--rule);margin:8px 0;" />
    <h3 style="font-size:15px;">Nightly Cloud Auto-Backup (Apps Script)</h3>
    <p class="muted">Open your <code>PersonalBrainOS</code> Google Sheet → <strong>Extensions → Apps Script</strong>, paste this script, and add a daily 2 AM trigger.</p>
    <button class="btn btn-outline btn-sm" id="stCopyScript" style="align-self:flex-start;">Copy Nightly Backup Script</button>
  `);
  $("stSignOut").onclick = async () => {
    if (state.adapter?.signOut) state.adapter.signOut();
    localStorage.setItem("pbos_mode", "demo");
    localStorage.removeItem("pbos_seeded_blueprints_v1");
    closeDrawer();
    toast("Signed out & local token cleared");
    await initAdapter();
    await loadAll();
  };
  $("stCopyScript").onclick = async () => {
    await navigator.clipboard.writeText(NIGHTLY_APPS_SCRIPT);
    toast("Nightly backup script copied!");
  };
  $("stDriveBkpBtn").onclick = async () => {
    if (!state.adapter?.backupJsonToDrive) return toast("Switch to Google Sheets mode first");
    const btn = $("stDriveBkpBtn");
    btn.disabled = true; btn.textContent = "Backing up...";
    try {
      const payload = buildFullBackupPayload();
      await state.adapter.backupJsonToDrive(payload, `brain-os-backup-${todayISO()}.json`);
      localStorage.setItem("pbos_last_backup_ms", String(Date.now()));
      localStorage.setItem("pbos_last_backup_at", `${todayISO()} (Drive)`);
      toast("Backed up to Google Drive (PersonalBrainOS_Backups)");
      openSettingsDrawer();
    } finally {
      if ($("stDriveBkpBtn")) { $("stDriveBkpBtn").disabled = false; $("stDriveBkpBtn").textContent = "Backup to Google Drive"; }
    }
  };
  $("stQuickGoogle").onclick = async () => {
    localStorage.setItem("pbos_mode", "google");
    localStorage.setItem("pbos_google_client_id", getCleanClientId($("stCid").value));
    localStorage.removeItem("pbos_seeded_blueprints_v1");
    closeDrawer();
    await initAdapter();
    await loadAll();
    toast("Connected to Google Sheet");
  };
  $("stSave").onclick = async () => {
    localStorage.setItem("pbos_mode", $("stMode").value);
    localStorage.setItem("pbos_google_client_id", $("stCid").value.trim());
    localStorage.removeItem("pbos_seeded_blueprints_v1");
    const stm = Number($("stShortTerm")?.value || 12);
    if (stm > 0) localStorage.setItem("pbos_short_term_months", String(stm));
    closeDrawer();
    await initAdapter();
    await loadAll();
    toast("Storage updated");
  };
  $("stResetDemo").onclick = async () => {
    if (state.adapter.resetDemo) {
      await state.adapter.resetDemo();
      localStorage.setItem("pbos_seeded_blueprints_v1", "1");
      closeDrawer();
      toast("Demo data reset");
      await loadAll();
    }
  };
  $("stExportBtn").onclick = () => {
    const payload = buildFullBackupPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `brain-os-backup-${todayISO()}.json`;
    a.click();
    localStorage.setItem("pbos_last_backup_ms", String(Date.now()));
    localStorage.setItem("pbos_last_backup_at", `${todayISO()} (JSON)`);
    toast("Full 14-tab backup downloaded");
  };
  $("stImportBtn").onclick = async () => {
    const btn = $("stImportBtn");
    const file = $("stImportFile").files?.[0];
    if (!file) return toast("Select a JSON file first");
    btn.disabled = true;
    btn.textContent = "Importing...";
    try {
      const data = JSON.parse(await file.text());
      let added = 0;
      const existingTaskIds = new Set(state.tasks.map((t) => t.id).filter(Boolean));
      const existingTasks = new Set(state.tasks.map((t) => t.title.trim().toLowerCase()));
      const existingAccIds = new Set(state.accounts.map((a) => a.account_id).filter(Boolean));
      const existingAccs = new Set(state.accounts.map((a) => a.name.trim().toLowerCase()));
      const existingPeopleIds = new Set(state.people.map((p) => p.person_id).filter(Boolean));
      const existingPeople = new Set(state.people.map((p) => p.name.trim().toLowerCase()));
      const existingGroupIds = new Set(state.groups.map((g) => g.group_id).filter(Boolean));
      const existingGroups = new Set(state.groups.map((g) => g.name.trim().toLowerCase()));
      const existingGoalIds = new Set((state.goals || []).map((g) => g.goal_id).filter(Boolean));
      const existingGoals = new Set((state.goals || []).map((g) => g.name.trim().toLowerCase()));
      const existingCats = new Set(state.categories.map((c) => `${c.kind || "expense"}|${(c.parent_id || "")}|${(c.name || "").trim().toLowerCase()}`));
      const existingCatIds = new Set(state.categories.map((c) => c.category_id).filter(Boolean));
      const existingTgs = new Set(state.tagGroups.map((g) => (g.name || "").trim().toLowerCase()));
      const existingAttIds = new Set((state.attachments || []).map((a) => a.attachment_id).filter(Boolean));
      const existingInboxIds = new Set(state.inbox.map((i) => i.id).filter(Boolean));
      const existingInboxKeys = new Set(state.inbox.map((i) => `${i.created_at || ""}|${(i.raw_text || "").trim()}`));
      for (const a of data.accounts || []) {
        const k = (a.name || "").trim().toLowerCase();
        if (k && !(a.account_id && existingAccIds.has(a.account_id)) && !existingAccs.has(k)) {
          try {
            await state.adapter.addAccount(a);
            if (a.account_id) existingAccIds.add(a.account_id);
            existingAccs.add(k);
            added++;
          } catch {}
        }
      }
      const newPeople = (data.people || []).filter((p) => {
        const k = (p.name || "").trim().toLowerCase();
        if (!k || (p.person_id && existingPeopleIds.has(p.person_id)) || existingPeople.has(k)) return false;
        if (p.person_id) existingPeopleIds.add(p.person_id);
        existingPeople.add(k);
        return true;
      });
      if (newPeople.length) {
        if (state.adapter.addPeopleBatch) {
          const resP = await state.adapter.addPeopleBatch(newPeople);
          added += resP.length;
        } else {
          for (const p of newPeople) {
            await state.adapter.addPerson(p.name, p.note || "", p.kind || "person", p);
            added++;
          }
        }
      }
      for (const c of (data.categories || []).filter((x) => !x.parent_id)) {
        const k = `${c.kind || "expense"}||${(c.name || "").trim().toLowerCase()}`;
        if (c.name && !(c.category_id && existingCatIds.has(c.category_id)) && !existingCats.has(k)) {
          await state.adapter.addCategory(c);
          if (c.category_id) existingCatIds.add(c.category_id);
          existingCats.add(k);
          added++;
        }
      }
      state.categories = await state.adapter.listCategories();
      const catIdRemap = {};
      (data.categories || []).filter((x) => !x.parent_id).forEach((oldP) => {
        const match = state.categories.find((np) => !np.parent_id && (np.kind || "expense") === (oldP.kind || "expense") && np.name.trim().toLowerCase() === oldP.name.trim().toLowerCase());
        if (match) catIdRemap[oldP.category_id] = match.category_id;
      });
      for (const c of (data.categories || []).filter((x) => x.parent_id)) {
        const pid = catIdRemap[c.parent_id] || c.parent_id;
        if (c.name && !(c.category_id && existingCatIds.has(c.category_id)) && !state.categories.some((sc) => sc.parent_id === pid && sc.name.trim().toLowerCase() === c.name.trim().toLowerCase())) {
          await state.adapter.addCategory({ ...c, parent_id: pid });
          if (c.category_id) existingCatIds.add(c.category_id);
          added++;
        }
      }
      for (const tg of data.tagGroups || []) {
        const k = (tg.name || "").trim().toLowerCase();
        if (k && !existingTgs.has(k)) {
          await state.adapter.addTagGroup(tg);
          existingTgs.add(k);
          added++;
        }
      }
      // Occurrence-aware transaction dedup: match txn_id first, then (date, account_id, direction, amount, desc) count
      const txnSig = (t) => `${t.date || ""}|${t.account_id || ""}|${t.direction || ""}|${Number(t.amount || 0)}|${(t.raw_description || "").trim().toLowerCase()}`;
      const existingTxnIds = new Set(state.txns.map((t) => t.txn_id).filter(Boolean));
      const existingSigCounts = new Map();
      state.txns.forEach((t) => {
        const s = txnSig(t);
        existingSigCounts.set(s, (existingSigCounts.get(s) || 0) + 1);
      });
      const seenSigCounts = new Map();
      const newTxns = [];
      for (const t of data.txns || []) {
        const s = txnSig(t);
        const nth = (seenSigCounts.get(s) || 0) + 1;
        seenSigCounts.set(s, nth);
        if (t.txn_id && existingTxnIds.has(t.txn_id)) continue;
        if (!t.txn_id && nth <= (existingSigCounts.get(s) || 0)) continue;
        if (t.txn_id) existingTxnIds.add(t.txn_id);
        newTxns.push(t);
      }
      if (newTxns.length) {
        for (let i = 0; i < newTxns.length; i += 200) await state.adapter.addBankTransactionsBatch(newTxns.slice(i, i + 200));
        added += newTxns.length;
      }
      if ((data.splits || []).length) {
        if (state.adapter.restoreSplitsBatch) {
          added += await state.adapter.restoreSplitsBatch(data.splits);
        } else {
          const allTxnsNow = await state.adapter.listBankTransactions();
          const txnIdSet = new Set(allTxnsNow.map((t) => t.txn_id));
          const splitsByTxnImp = {};
          (data.splits || []).forEach((s) => {
            if (txnIdSet.has(s.txn_id)) (splitsByTxnImp[s.txn_id] ||= []).push(s);
          });
          const existingSplitTxns = new Set(state.splits.map((s) => s.txn_id));
          for (const [tid, list] of Object.entries(splitsByTxnImp)) {
            if (!existingSplitTxns.has(tid) && list.length) {
              await state.adapter.saveTransactionSplits(tid, list);
              added += list.length;
            }
          }
        }
      }
      const existingCps = new Set(state.checkpoints.map((c) => `${c.account_id}|${c.as_of_date}`));
      for (const c of data.checkpoints || []) {
        const k = `${c.account_id}|${c.as_of_date}`;
        if (!existingCps.has(k)) { await state.adapter.addCheckpoint(c); existingCps.add(k); added++; }
      }
      for (const g of data.groups || []) {
        const k = (g.name || "").trim().toLowerCase();
        if (k && !(g.group_id && existingGroupIds.has(g.group_id)) && !existingGroups.has(k)) {
          await state.adapter.addGroup(g.name, g.type || "trip", g);
          if (g.group_id) existingGroupIds.add(g.group_id);
          existingGroups.add(k);
          added++;
        }
      }
      for (const bp of data.entityBlueprints || []) {
        const k = (bp.name || "").trim().toLowerCase();
        if (k && state.adapter.addBlueprint && !state.blueprints.some((x) => (x.blueprint_id === bp.blueprint_id) || (x.name || "").trim().toLowerCase() === k)) {
          await state.adapter.addBlueprint(bp);
          added++;
        }
      }
      for (const gl of data.goals || []) {
        const k = (gl.name || "").trim().toLowerCase();
        if (k && !(gl.goal_id && existingGoalIds.has(gl.goal_id)) && !existingGoals.has(k) && state.adapter.addGoal) {
          await state.adapter.addGoal(gl);
          if (gl.goal_id) existingGoalIds.add(gl.goal_id);
          existingGoals.add(k);
          added++;
        }
      }
      for (const t of data.tasks || []) {
        const k = (t.title || "").trim().toLowerCase();
        if (k && !(t.id && existingTaskIds.has(t.id)) && !existingTasks.has(k)) {
          await state.adapter.addTask(t);
          if (t.id) existingTaskIds.add(t.id);
          existingTasks.add(k);
          added++;
        }
      }
      for (const m of data.meta || []) {
        if (m.key && !state.meta.some((x) => x.key === m.key)) {
          await state.adapter.setMeta(m.key, m.value);
          added++;
        }
      }
      for (const att of data.attachments || []) {
        if (att.attachment_id && existingAttIds.has(att.attachment_id)) continue;
        if (state.adapter.addAttachmentRecord && (att.file_name || att.drive_url)) {
          await state.adapter.addAttachmentRecord(att);
          if (att.attachment_id) existingAttIds.add(att.attachment_id);
          added++;
        }
      }
      for (const i of data.inbox || []) {
        const ik = `${i.created_at || ""}|${(i.raw_text || "").trim()}`;
        if (!i.raw_text) continue;
        if ((i.id && existingInboxIds.has(i.id)) || existingInboxKeys.has(ik)) continue;
        await state.adapter.addInbox(i.raw_text, i.source || "import", i);
        if (i.id) existingInboxIds.add(i.id);
        existingInboxKeys.add(ik);
        added++;
      }
      closeDrawer();
      toast(`Imported ${added} items`);
      await loadAll();
    } finally {
      btn.disabled = false;
      btn.textContent = "Import File";
    }
  };
  $("stDedupBtn").onclick = async () => {
    const btn = $("stDedupBtn");
    btn.disabled = true;
    btn.textContent = "Cleaning...";
    try {
      const removed = await state.adapter.deduplicate();
      closeDrawer();
      toast(`Merged / removed ${removed} duplicate(s)`);
      await loadAll();
    } finally {
      if ($("stDedupBtn")) { $("stDedupBtn").disabled = false; $("stDedupBtn").textContent = "Remove & Merge Duplicates"; }
    }
  };
  if ($("stSyncCatBtn")) $("stSyncCatBtn").onclick = async () => {
    if (!state.adapter.seedBlueprintsAndCatalog) return;
    const btn = $("stSyncCatBtn"); btn.disabled = true; btn.textContent = "Syncing...";
    try {
      const res = await state.adapter.seedBlueprintsAndCatalog();
      localStorage.setItem("pbos_seeded_blueprints_v1", "1");
      toast(`Synced +${res.blueprintsAdded} blueprints & +${res.institutionsAdded} Indian banks/platforms`);
      await loadAll();
    } finally {
      if ($("stSyncCatBtn")) { $("stSyncCatBtn").disabled = false; $("stSyncCatBtn").textContent = "Sync Blueprints & India Banks"; }
    }
  };
}

/* ---------------- COMMAND PALETTE ---------------- */
function openCmd() {
  if (!history.state?.cmd) {
    history.pushState({ route: state.route, cmd: true }, "", `#${state.route}`);
  }
  $("cmdBackdrop").classList.remove("hidden");
  $("cmdInput").value = "";
  renderCmd("");
  $("cmdInput").focus();
}

function closeCmd(fromPop = false) {
  if ($("cmdBackdrop").classList.contains("hidden")) return;
  $("cmdBackdrop").classList.add("hidden");
  if (!fromPop && history.state?.cmd) {
    history.back();
  }
}

function renderCmd(q) {
  const ql = q.toLowerCase();
  const entries = [
    { label: "Go to Focus & Today", hint: "View", run: () => setRoute("focus") },
    { label: "Go to Inbox", hint: "View", run: () => setRoute("inbox") },
    { label: "Go to Tasks OS", hint: "View", run: () => setRoute("tasks") },
    { label: "Go to Finance Ledger & Splits", hint: "View", run: () => setRoute("finance") },
    { label: "Go to Entities & Relationships", hint: "View", run: () => setRoute("people") },
    ...state.people.filter((p) => (p.status || "active") !== "archived").slice(0, 30).map((p) => ({ label: p.name, hint: `Entity · ${p.kind || "person"}`, run: () => setRoute("people") })),
    ...state.tasks.slice(0, 40).map((t) => ({ label: t.title, hint: `Task · ${t.priority}`, run: () => openTaskDrawer(t.id) })),
    ...state.txns.slice(0, 20).map((t) => ({ label: `${t.raw_description} (${fmtINR(t.amount)})`, hint: "Txn", run: () => openSplitDrawer(t.txn_id) })),
  ].filter((e) => !ql || e.label.toLowerCase().includes(ql) || e.hint.toLowerCase().includes(ql));

  $("cmdResults").innerHTML = entries.slice(0, 12).map((e, i) =>
    `<div class="cmd-item" data-ci="${i}"><span>${esc(e.label)}</span><span class="muted">${esc(e.hint)}</span></div>`
  ).join("");
  $("cmdResults").querySelectorAll(".cmd-item").forEach((el, i) => {
    el.onclick = () => { closeCmd(); entries[i].run(); };
  });
}

/* ---------------- BOOT ---------------- */
document.querySelectorAll("[data-route]").forEach((b) => {
  b.onclick = () => setRoute(b.dataset.route);
});
$("btnQuickAddTask").onclick = () => openNewTaskDrawer();
$("btnQuickAddTxn").onclick = () => openNewTxnDrawer();
$("drawerClose").onclick = closeDrawer;
$("drawerBackdrop").onclick = closeDrawer;
$("btnSettingsOpen").onclick = openSettingsDrawer;
$("btnMobileSettings").onclick = openSettingsDrawer;
$("btnCmdOpen").onclick = openCmd;
$("cmdBackdrop").onclick = (e) => { if (e.target === $("cmdBackdrop")) closeCmd(); };
$("cmdInput").oninput = (e) => renderCmd(e.target.value);
$("btnThemeToggle").onclick = () => {
  const cur = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = cur;
  localStorage.setItem("pbos_theme", cur);
};

window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    openCmd();
  } else if (e.key === "Escape") {
    closeCmd();
    closeDrawer();
  }
});

window.addEventListener("popstate", (e) => {
  if (!$("cmdBackdrop").classList.contains("hidden")) {
    closeCmd(true);
    return;
  }
  if (!$("drawer").classList.contains("hidden")) {
    closeDrawer(true);
    return;
  }
  const target = e.state?.route || location.hash.slice(1) || "focus";
  setRoute(target, false);
});

if (localStorage.getItem("pbos_theme") === "dark") {
  document.documentElement.dataset.theme = "dark";
}

const initRoute = ["focus", "inbox", "tasks", "finance", "people"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "focus";
state.route = initRoute;
history.replaceState({ route: initRoute }, "", `#${initRoute}`);
document.querySelectorAll("[data-route]").forEach((b) => {
  b.classList.toggle("active", b.dataset.route === initRoute);
});

await initAdapter();
await loadAll();

if (typeof navigator !== "undefined" && "serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
