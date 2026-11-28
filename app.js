import { PRIORITIES, DOMAINS, EXPENSE_CATEGORIES, SPLIT_OWNERS, todayISO } from "./adapters/storage.js";
import { LocalDemoAdapter } from "./adapters/local_demo.js";
import { GoogleSheetsAdapter } from "./adapters/google_sheets.js";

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
  financeView: "ledger", // ledger | accounts | receivables
  financeFilter: "all", // all | unsplit | partial | split | ignored
  inbox: [],
  tasks: [],
  accounts: [],
  txns: [],
  splits: [],
};

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function fmtINR(n) {
  return "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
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
  const [inbox, tasks, accounts, txns, splits] = await Promise.all([
    state.adapter.listInbox(),
    state.adapter.listTasks(),
    state.adapter.listAccounts(),
    state.adapter.listBankTransactions(),
    state.adapter.listExpenseSplits(),
  ]);
  state.inbox = inbox;
  state.tasks = tasks;
  state.accounts = accounts;
  state.txns = txns;
  state.splits = splits;
  updateBadges();
  render();
}

function updateBadges() {
  const openTasks = state.tasks.filter((t) => t.status !== "done");
  const urgentHigh = openTasks.filter((t) => t.priority === "Urgent" || t.priority === "High");
  const unprocInbox = state.inbox.filter((i) => i.status === "unprocessed");
  const unsplitTxns = state.txns.filter((t) => t.reconcile_status === "unsplit" || t.reconcile_status === "partial");

  $("badgeFocus").textContent = urgentHigh.length;
  $("badgeInbox").textContent = unprocInbox.length;
  $("badgeTasks").textContent = openTasks.length;
  $("badgeFinance").textContent = unsplitTxns.length;
}

function setRoute(route) {
  state.route = route;
  document.querySelectorAll("[data-route]").forEach((b) => {
    b.classList.toggle("active", b.dataset.route === route);
  });
  render();
}

function render() {
  const root = $("viewRoot");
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
  }
}

/* ---------------- FOCUS ---------------- */
function renderFocus(root) {
  const today = todayISO();
  const loggedToday = state.txns.some((t) => t.date === today) || state.splits.some((s) => s.date === today);
  const unproc = state.inbox.filter((i) => i.status === "unprocessed");
  const unsplit = state.txns.filter((t) => t.reconcile_status === "unsplit" || t.reconcile_status === "partial");
  const urgentHigh = state.tasks.filter((t) => t.status !== "done" && (t.priority === "Urgent" || t.priority === "High"));

  root.innerHTML = `
    <div class="stack">
      <div class="awareness-banner ${loggedToday ? "ok" : "warn"}">
        <div>
          <strong>${loggedToday ? "Expenses logged today" : "No expenses logged today yet"}</strong>
          <div class="muted">${unproc.length} unprocessed inbox · ${unsplit.length} unsplit bank transactions</div>
        </div>
        <div style="display:flex;gap:8px;">
          ${unsplit.length ? `<button class="btn btn-outline btn-sm" id="goUnsplit">Review Unsplit (${unsplit.length})</button>` : ""}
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
        <div class="stat-card"><b>${unproc.length}</b><span>Inbox Unprocessed</span></div>
        <div class="stat-card"><b>${unsplit.length}</b><span>Unsplit Bank Txns</span></div>
        <div class="stat-card"><b>${fmtINR(state.splits.filter((s) => s.owner === "receivable").reduce((a, b) => a + b.amount, 0))}</b><span>Receivables Owed</span></div>
      </div>

      <div class="card">
        <h3 style="margin-bottom:12px;">Urgent &amp; High Priority</h3>
        ${urgentHigh.length === 0 ? `<p class="muted">Clear! Nothing Urgent or High right now.</p>` : `
          <table><tbody>
            ${urgentHigh.map((t) => `
              <tr class="clickable" data-open-task="${esc(t.id)}">
                <td><span class="tag tag-${esc(t.priority)}">${esc(t.priority)}</span></td>
                <td><strong>${esc(t.title)}</strong><div class="muted">${esc(t.next_action)}</div></td>
                <td><span class="muted">${esc(t.domain)}</span></td>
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
    await loadAll();
  };
  $("goAddTxn").onclick = () => openNewTxnDrawer();
  if ($("goUnsplit")) $("goUnsplit").onclick = () => { state.financeFilter = "unsplit"; setRoute("finance"); };
  root.querySelectorAll("[data-open-task]").forEach((el) => {
    el.onclick = () => openTaskDrawer(el.dataset.openTask);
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
  const open = state.tasks.filter((t) => {
    if (t.status === "done") return false;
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
    bodyHtml = `
      <div class="card" style="padding:0;overflow-x:auto;">
        <table>
          <thead><tr><th>Priority</th><th>Task</th><th>Domain</th><th>Project</th><th>Due</th><th></th></tr></thead>
          <tbody>
            ${open.map((t) => `
              <tr class="clickable" data-open-task="${esc(t.id)}">
                <td><span class="tag tag-${esc(t.priority)}">${esc(t.priority)}</span></td>
                <td><strong>${esc(t.title)}</strong><div class="muted">${esc(t.next_action)}</div></td>
                <td>${esc(t.domain)}</td>
                <td>${esc(t.project)}</td>
                <td class="num">${esc(t.due_date || "—")}</td>
                <td><button class="btn btn-outline btn-sm" data-done-task="${esc(t.id)}">Done</button></td>
              </tr>`).join("")}
          </tbody>
        </table>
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
                <div class="k-card" data-open-task="${esc(t.id)}">
                  <div style="font-weight:600;margin-bottom:4px;">${esc(t.title)}</div>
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
                <div class="k-card" data-open-task="${esc(t.id)}">
                  <div style="display:flex;justify-content:space-between;gap:8px;">
                    <strong>${esc(t.title)}</strong>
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
        ${["All", ...PRIORITIES].map((p) => `<button class="chip ${state.taskFilterPriority === p ? "active" : ""}" data-tpri="${p}">${p}</button>`).join("")}
        <input type="search" id="taskSearchInput" placeholder="Filter tasks..." value="${esc(state.taskSearch)}" style="max-width:220px;" />
      </div>
      ${bodyHtml}
    </div>
  `;

  root.querySelectorAll("[data-tview]").forEach((b) => { b.onclick = () => { state.taskView = b.dataset.tview; render(); }; });
  root.querySelectorAll("[data-tpri]").forEach((b) => { b.onclick = () => { state.taskFilterPriority = b.dataset.tpri; render(); }; });
  $("togglePersonal").onclick = () => { state.personalOnly = !state.personalOnly; render(); };
  $("taskSearchInput").oninput = (e) => { state.taskSearch = e.target.value; render(); };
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
}

/* ---------------- FINANCE LEDGER & SPLITS ---------------- */
function computeAccountBalances() {
  const map = {};
  state.accounts.forEach((a) => {
    map[a.account_id] = { ...a, inflow: 0, outflow: 0, balance: Number(a.opening_balance || 0) };
  });
  state.txns.forEach((t) => {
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

function renderFinance(root) {
  const accMap = Object.fromEntries(state.accounts.map((a) => [a.account_id, a.name]));
  const balances = computeAccountBalances();
  const netWorth = balances.filter((a) => a.status !== "closed").reduce((s, a) => s + a.balance, 0);
  const selfTotal = state.splits.filter((s) => s.owner === "self" || s.owner === "shared").reduce((a, b) => a + b.amount, 0);
  const recvTotal = state.splits.filter((s) => s.owner === "receivable").reduce((a, b) => a + b.amount, 0);
  const unsplitCount = state.txns.filter((t) => t.reconcile_status === "unsplit" || t.reconcile_status === "partial").length;

  let bodyHtml = "";
  if (state.financeView === "ledger") {
    const filtered = state.txns.filter((t) => state.financeFilter === "all" || t.reconcile_status === state.financeFilter);
    bodyHtml = `
      <div class="toolbar">
        ${[["all", "All"], ["unsplit", "Unsplit"], ["partial", "Partial"], ["split", "Split"], ["ignored", "Transfers / Ignored"]].map(([v, lab]) =>
          `<button class="chip ${state.financeFilter === v ? "active" : ""}" data-ffin="${v}">${lab}</button>`
        ).join("")}
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table>
          <thead><tr><th>Date</th><th>Account</th><th>Raw Bank Description</th><th class="num">Amount</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${filtered.length === 0 ? `<tr><td colspan="6" class="muted" style="text-align:center;padding:24px;">No transactions in this view.</td></tr>` :
              filtered.map((t) => `
              <tr class="clickable" data-split-txn="${esc(t.txn_id)}">
                <td>${esc(t.date)}</td>
                <td>${esc(accMap[t.account_id] || t.account_id)}</td>
                <td><strong>${esc(t.raw_description)}</strong></td>
                <td class="num">${t.direction === "credit" ? "+" : ""}${fmtINR(t.amount)}</td>
                <td><span class="tag tag-${esc(t.reconcile_status)}">${esc(t.reconcile_status)}</span></td>
                <td><button class="btn btn-outline btn-sm">Split / View</button></td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`;
  } else if (state.financeView === "accounts") {
    bodyHtml = `
      <div class="grid-3">
        ${balances.map((a) => `
          <div class="card" style="display:flex;flex-direction:column;gap:8px;opacity:${a.status === "closed" ? "0.6" : "1"};">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>${esc(a.name)}</strong>
              <span class="tag tag-Low">${esc(a.type)}${a.status === "closed" ? " · closed" : ""}</span>
            </div>
            <div style="font-family:'IBM Plex Mono',monospace;font-size:22px;font-weight:600;">${fmtINR(a.balance)}</div>
            <div class="muted">Open: ${fmtINR(a.opening_balance)} · +${fmtINR(a.inflow)} / -${fmtINR(a.outflow)}</div>
            <button class="btn btn-outline btn-sm" data-edit-acc="${esc(a.account_id)}" style="align-self:flex-start;">Edit / Status</button>
          </div>
        `).join("")}
      </div>`;
  } else {
    const byPerson = {};
    state.splits.filter((s) => s.owner === "receivable").forEach((s) => {
      const p = (s.person || "Unspecified").trim();
      (byPerson[p] ||= { person: p, total: 0, items: [] });
      byPerson[p].total += Number(s.amount || 0);
      byPerson[p].items.push(s);
    });
    const people = Object.values(byPerson).sort((a, b) => b.total - a.total);
    bodyHtml = people.length === 0
      ? `<div class="card"><p class="muted">No pending receivables! Split a transaction with Owner = "receivable" + Person to track who owes you.</p></div>`
      : `<div class="grid-2">
          ${people.map((p) => `
            <div class="card stack" style="gap:10px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <h3>${esc(p.person)}</h3>
                <strong style="font-family:'IBM Plex Mono',monospace;font-size:18px;">${fmtINR(p.total)}</strong>
              </div>
              <div class="stack" style="gap:6px;">
                ${p.items.map((it) => `
                  <div style="display:flex;justify-content:space-between;font-size:13px;border-bottom:1px solid var(--rule);padding-bottom:4px;">
                    <span>${esc(it.date)} · ${esc(it.title)}</span>
                    <span class="num">${fmtINR(it.amount)}</span>
                  </div>`).join("")}
              </div>
              <button class="btn btn-primary btn-sm" data-settle-person="${esc(p.person)}" style="align-self:flex-start;">Settle Up (${fmtINR(p.total)})</button>
            </div>`).join("")}
        </div>`;
  }

  root.innerHTML = `
    <div class="stack">
      <div class="strip">
        <div class="stat-card"><b>${fmtINR(netWorth)}</b><span>Total Across Accounts</span></div>
        <div class="stat-card"><b>${unsplitCount}</b><span>Need Split / Review</span></div>
        <div class="stat-card"><b>${fmtINR(selfTotal)}</b><span>Categorised Spend</span></div>
        <div class="stat-card"><b>${fmtINR(recvTotal)}</b><span>Receivables Owed</span></div>
      </div>

      <div class="toolbar">
        <button class="chip ${state.financeView === "ledger" ? "active" : ""}" data-fview="ledger">Ledger &amp; Splits</button>
        <button class="chip ${state.financeView === "accounts" ? "active" : ""}" data-fview="accounts">Accounts (${balances.length})</button>
        <button class="chip ${state.financeView === "receivables" ? "active" : ""}" data-fview="receivables">Receivables (Splitwise)</button>
        <div style="display:flex;gap:6px;margin-left:auto;flex-wrap:wrap;">
          <button class="btn btn-outline btn-sm" id="btnImportCsv">Import CSV</button>
          <button class="btn btn-outline btn-sm" id="btnAddTransfer">+ Transfer</button>
          <button class="btn btn-outline btn-sm" id="btnAddAccount">+ Account</button>
        </div>
      </div>

      ${bodyHtml}
    </div>
  `;

  root.querySelectorAll("[data-fview]").forEach((b) => { b.onclick = () => { state.financeView = b.dataset.fview; render(); }; });
  root.querySelectorAll("[data-ffin]").forEach((b) => { b.onclick = () => { state.financeFilter = b.dataset.ffin; render(); }; });
  root.querySelectorAll("[data-split-txn]").forEach((el) => { el.onclick = () => openSplitDrawer(el.dataset.splitTxn); });
  root.querySelectorAll("[data-edit-acc]").forEach((b) => { b.onclick = () => openEditAccountDrawer(b.dataset.editAcc); });
  root.querySelectorAll("[data-settle-person]").forEach((b) => { b.onclick = () => openSettleDrawer(b.dataset.settlePerson); });
  $("btnAddAccount").onclick = () => openNewAccountDrawer();
  $("btnAddTransfer").onclick = () => openTransferDrawer();
  $("btnImportCsv").onclick = () => openCsvImportDrawer();
}

/* ---------------- DRAWERS ---------------- */
function openDrawer(title, html) {
  $("drawerTitle").textContent = title;
  $("drawerBody").innerHTML = html;
  $("drawerBackdrop").classList.remove("hidden");
  $("drawer").classList.remove("hidden");
}

function closeDrawer() {
  $("drawerBackdrop").classList.add("hidden");
  $("drawer").classList.add("hidden");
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
  openDrawer("Log Bank Transaction", `
    <div class="grid-2">
      <div class="form-row"><label>Date</label><input type="date" id="txDate" value="${todayISO()}" /></div>
      <div class="form-row"><label>Account</label><select id="txAcc">${state.accounts.filter((a) => a.status === "active").map((a) => `<option value="${esc(a.account_id)}">${esc(a.name)}</option>`).join("")}</select></div>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>Amount (INR)</label><input type="number" id="txAmt" step="0.01" value="${esc(prefillAmt)}" placeholder="0.00" /></div>
      <div class="form-row"><label>Direction</label><select id="txDir"><option value="debit">Debit (Spent)</option><option value="credit">Credit (Received)</option></select></div>
    </div>
    <div class="form-row"><label>Raw Description</label><input type="text" id="txDesc" value="${esc(prefillDesc)}" placeholder="e.g., UPI/Swiggy Dinner + Friend Share" /></div>
    <button class="btn btn-primary" id="txSubmit">Save Transaction</button>
  `);
  $("txSubmit").onclick = async () => {
    const amt = Number($("txAmt").value);
    if (!amt || amt <= 0) return toast("Enter a valid amount");
    const created = await state.adapter.addBankTransaction({
      date: $("txDate").value, account_id: $("txAcc").value, amount: amt,
      direction: $("txDir").value, raw_description: $("txDesc").value,
    });
    if (inboxId) await state.adapter.updateInboxStatus(inboxId, "converted", created.txn_id);
    closeDrawer();
    toast("Transaction saved");
    await loadAll();
    openSplitDrawer(created.txn_id);
  };
}

function openSplitDrawer(txnId) {
  const txn = state.txns.find((t) => t.txn_id === txnId);
  if (!txn) return;
  let rows = state.splits.filter((s) => s.txn_id === txnId).map((s) => ({ ...s }));
  if (rows.length === 0) {
    rows = [{ title: txn.raw_description, amount: txn.amount, category: "Other", owner: "self", person: "", note: "" }];
  }

  function renderSplitBody() {
    const totalSplit = rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);
    const rem = Number(txn.amount) - totalSplit;
    $("drawerBody").innerHTML = `
      <div class="card" style="background:var(--bg);box-shadow:none;">
        <div class="muted">${esc(txn.date)} · Raw Bank Ledger</div>
        <strong>${esc(txn.raw_description)}</strong>
        <div style="font-family:'IBM Plex Mono',monospace;font-size:18px;margin-top:4px;">${fmtINR(txn.amount)}</div>
      </div>

      <div class="awareness-banner ${Math.abs(rem) < 0.01 ? "ok" : "warn"}">
        <span>Remaining to allocate:</span>
        <strong>${fmtINR(rem)}</strong>
      </div>

      <div class="stack" id="splitRows">
        ${rows.map((r, idx) => `
          <div class="split-row" data-idx="${idx}">
            <div class="grid-2">
              <div class="form-row"><label>Title</label><input type="text" data-f="title" value="${esc(r.title)}" /></div>
              <div class="form-row"><label>Amount</label><input type="number" step="0.01" data-f="amount" value="${esc(r.amount)}" /></div>
            </div>
            <div class="grid-3">
              <div class="form-row"><label>Category</label><select data-f="category">${EXPENSE_CATEGORIES.map((c) => `<option ${c === r.category ? "selected" : ""}>${c}</option>`).join("")}</select></div>
              <div class="form-row"><label>Owner</label><select data-f="owner">${SPLIT_OWNERS.map((o) => `<option ${o === r.owner ? "selected" : ""}>${o}</option>`).join("")}</select></div>
              <div class="form-row"><label>Person (if shared/owed)</label><input type="text" data-f="person" value="${esc(r.person)}" placeholder="Optional" /></div>
            </div>
            <button class="btn btn-ghost btn-sm" data-del-split="${idx}" style="align-self:flex-end;">Remove</button>
          </div>
        `).join("")}
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-outline btn-sm" id="addSplitRow">+ Add Split</button>
        <button class="btn btn-primary" id="saveSplits" style="margin-left:auto;">Save Splits</button>
      </div>
    `;

    $("drawerBody").querySelectorAll(".split-row").forEach((el) => {
      const idx = Number(el.dataset.idx);
      el.querySelectorAll("[data-f]").forEach((inp) => {
        inp.oninput = () => {
          rows[idx][inp.dataset.f] = inp.dataset.f === "amount" ? Number(inp.value) : inp.value;
          const newRem = Number(txn.amount) - rows.reduce((s, x) => s + Number(x.amount || 0), 0);
          const banner = $("drawerBody").querySelector(".awareness-banner");
          banner.className = `awareness-banner ${Math.abs(newRem) < 0.01 ? "ok" : "warn"}`;
          banner.querySelector("strong").textContent = fmtINR(newRem);
        };
      });
    });

    $("drawerBody").querySelectorAll("[data-del-split]").forEach((b) => {
      b.onclick = () => { rows.splice(Number(b.dataset.delSplit), 1); renderSplitBody(); };
    });

    $("addSplitRow").onclick = () => {
      const remNow = Math.max(0, Number(txn.amount) - rows.reduce((s, x) => s + Number(x.amount || 0), 0));
      rows.push({ title: "", amount: remNow, category: "Other", owner: "self", person: "", note: "" });
      renderSplitBody();
    };

    $("saveSplits").onclick = async () => {
      await state.adapter.saveTransactionSplits(txnId, rows);
      closeDrawer();
      toast("Splits saved");
      await loadAll();
    };
  }

  openDrawer("Split Transaction", "");
  renderSplitBody();
}

function openNewAccountDrawer() {
  openDrawer("Add Account", `
    <div class="form-row"><label>Account Name</label><input type="text" id="acName" placeholder="e.g., HDFC Credit Card" /></div>
    <div class="grid-2">
      <div class="form-row"><label>Type</label><select id="acType"><option value="bank">Bank</option><option value="credit_card">Credit Card</option><option value="cash">Cash</option><option value="wallet">Wallet</option><option value="investment">Investment</option></select></div>
      <div class="form-row"><label>Opening Balance (INR)</label><input type="number" step="0.01" id="acOpen" value="0" /></div>
    </div>
    <button class="btn btn-primary" id="acSave">Add Account</button>
  `);
  $("acSave").onclick = async () => {
    const name = $("acName").value.trim();
    if (!name) return;
    await state.adapter.addAccount({ name, type: $("acType").value, opening_balance: Number($("acOpen").value || 0) });
    closeDrawer();
    toast("Account added");
    await loadAll();
  };
}

function openEditAccountDrawer(accountId) {
  const acc = state.accounts.find((a) => a.account_id === accountId);
  if (!acc) return;
  openDrawer("Edit Account", `
    <div class="form-row"><label>Account Name</label><input type="text" id="eaName" value="${esc(acc.name)}" /></div>
    <div class="grid-2">
      <div class="form-row"><label>Opening Balance (INR)</label><input type="number" step="0.01" id="eaOpen" value="${esc(acc.opening_balance || 0)}" /></div>
      <div class="form-row"><label>Status</label><select id="eaStatus"><option value="active" ${acc.status === "active" ? "selected" : ""}>active</option><option value="closed" ${acc.status === "closed" ? "selected" : ""}>closed</option></select></div>
    </div>
    <button class="btn btn-primary" id="eaSave">Save Account</button>
  `);
  $("eaSave").onclick = async () => {
    await state.adapter.updateAccount(accountId, {
      name: $("eaName").value.trim(),
      opening_balance: Number($("eaOpen").value || 0),
      status: $("eaStatus").value,
    });
    closeDrawer();
    toast("Account updated");
    await loadAll();
  };
}

function openTransferDrawer() {
  const active = state.accounts.filter((a) => a.status !== "closed");
  openDrawer("Inter-Account Transfer", `
    <p class="muted">Moves money between accounts without counting as an expense.</p>
    <div class="grid-2">
      <div class="form-row"><label>From Account</label><select id="trFrom">${active.map((a) => `<option value="${esc(a.account_id)}">${esc(a.name)}</option>`).join("")}</select></div>
      <div class="form-row"><label>To Account</label><select id="trTo">${active.map((a, i) => `<option value="${esc(a.account_id)}" ${i === 1 ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
    </div>
    <div class="grid-2">
      <div class="form-row"><label>Amount (INR)</label><input type="number" step="0.01" id="trAmt" placeholder="0.00" /></div>
      <div class="form-row"><label>Date</label><input type="date" id="trDate" value="${todayISO()}" /></div>
    </div>
    <div class="form-row"><label>Note</label><input type="text" id="trNote" placeholder="e.g., Moving balance before closing Yes Bank" /></div>
    <button class="btn btn-primary" id="trSave">Record Transfer</button>
  `);
  $("trSave").onclick = async () => {
    const from = $("trFrom").value, to = $("trTo").value, amt = Number($("trAmt").value);
    if (from === to) return toast("Pick two different accounts");
    if (!amt || amt <= 0) return toast("Enter a valid amount");
    await state.adapter.addTransfer({ date: $("trDate").value, from_account_id: from, to_account_id: to, amount: amt, note: $("trNote").value });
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

function parseCSVText(text) {
  const rows = [];
  let row = [], val = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], next = text[i + 1];
    if (inQuotes) {
      if (c === '"' && next === '"') { val += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else val += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ",") { row.push(val.trim()); val = ""; }
      else if (c === "\r" || c === "\n") {
        if (c === "\r" && next === "\n") i++;
        row.push(val.trim());
        if (row.some((x) => x !== "")) rows.push(row);
        row = []; val = "";
      } else val += c;
    }
  }
  if (val || row.length) { row.push(val.trim()); rows.push(row); }
  return rows;
}

function openCsvImportDrawer() {
  const active = state.accounts.filter((a) => a.status !== "closed");
  openDrawer("Import Bank / Cashew CSV", `
    <p class="muted">Upload a Bank Statement or Cashew CSV. Duplicates (same date + amount + description) are skipped.</p>
    <div class="form-row"><label>Target Account</label><select id="csvAcc">${active.map((a) => `<option value="${esc(a.account_id)}">${esc(a.name)}</option>`).join("")}</select></div>
    <div class="form-row"><label>CSV File</label><input type="file" id="csvFile" accept=".csv,text/csv" /></div>
    <div id="csvMapper" class="stack"></div>
  `);
  $("csvFile").onchange = async () => {
    const f = $("csvFile").files?.[0];
    if (!f) return;
    const parsed = parseCSVText(await f.text());
    if (parsed.length < 2) return toast("CSV appears empty");
    const headers = parsed[0];
    const body = parsed.slice(1);
    const findCol = (pats) => headers.findIndex((h) => pats.some((p) => h.toLowerCase().includes(p)));
    const dIdx = Math.max(0, findCol(["date"]));
    const descIdx = Math.max(0, findCol(["title", "desc", "narration", "particular", "note"]));
    const amtIdx = Math.max(0, findCol(["amount", "debit", "withdrawal"]));
    const dirIdx = findCol(["income", "type", "cr/dr"]);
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
        ${body.slice(0, 3).map((r) => `<div>${esc(r[dIdx] || "")} · ${esc(r[descIdx] || "")} · <strong>${esc(r[amtIdx] || "")}</strong></div>`).join("")}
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
        const existing = new Set(state.txns.map((t) => `${t.date}|${Number(t.amount)}|${t.raw_description.toLowerCase()}`));
        const toAdd = [];
        for (const r of body) {
          const rawAmt = Number(String(r[iA] || "0").replace(/[^0-9.-]/g, ""));
          if (!rawAmt) continue;
          const absAmt = Math.abs(rawAmt);
          const dateVal = String(r[iD] || todayISO()).slice(0, 10);
          const descVal = String(r[iN] || "Imported transaction").trim();
          const dirRaw = iT >= 0 ? String(r[iT] || "").toLowerCase() : "";
          const direction = (rawAmt > 0 && dirRaw === "true") || dirRaw.includes("credit") || dirRaw === "cr" ? "credit" : "debit";
          const key = `${dateVal}|${absAmt}|${descVal.toLowerCase()}`;
          if (existing.has(key)) continue;
          existing.add(key);
          toAdd.push({ date: dateVal, account_id: accId, amount: absAmt, direction, raw_description: descVal, source: "csv", reconcile_status: "unsplit" });
        }
        // Batch in chunks of 200 for Sheets API safety
        for (let k = 0; k < toAdd.length; k += 200) {
          await state.adapter.addBankTransactionsBatch(toAdd.slice(k, k + 200));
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

function openSettingsDrawer() {
  const mode = localStorage.getItem("pbos_mode") || "demo";
  const cid = getCleanClientId();
  openDrawer("Storage & Google Sheet Setup", `
    <p class="muted">Zero-cost BYO storage: use Demo Mode locally or sign in with Google to sync with your own private Google Sheet.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-primary" id="stQuickGoogle">Sign in with Google</button>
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
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-outline" id="stSave">Save &amp; Connect</button>
      <button class="btn btn-outline" id="stResetDemo">Reset Demo Data</button>
    </div>
    <hr style="border:0;border-top:1px solid var(--rule);margin:8px 0;" />
    <h3 style="font-size:15px;">Import / Export JSON</h3>
    <p class="muted">Import tasks, accounts, or inbox items from a local JSON file (skips duplicates).</p>
    <input type="file" id="stImportFile" accept=".json,application/json" />
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-outline btn-sm" id="stImportBtn">Import File</button>
      <button class="btn btn-outline btn-sm" id="stExportBtn">Export All JSON</button>
      <button class="btn btn-outline btn-sm" id="stDedupBtn">Remove Duplicates</button>
    </div>
  `);
  $("stQuickGoogle").onclick = async () => {
    localStorage.setItem("pbos_mode", "google");
    localStorage.setItem("pbos_google_client_id", getCleanClientId($("stCid").value));
    closeDrawer();
    await initAdapter();
    await loadAll();
    toast("Connected to Google Sheet");
  };
  $("stSave").onclick = async () => {
    localStorage.setItem("pbos_mode", $("stMode").value);
    localStorage.setItem("pbos_google_client_id", $("stCid").value.trim());
    closeDrawer();
    await initAdapter();
    await loadAll();
    toast("Storage updated");
  };
  $("stResetDemo").onclick = async () => {
    if (state.adapter.resetDemo) {
      await state.adapter.resetDemo();
      closeDrawer();
      toast("Demo data reset");
      await loadAll();
    }
  };
  $("stExportBtn").onclick = () => {
    const payload = { inbox: state.inbox, tasks: state.tasks, accounts: state.accounts, txns: state.txns, splits: state.splits };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `brain-os-backup-${todayISO()}.json`;
    a.click();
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
      const existingTasks = new Set(state.tasks.map((t) => t.title.trim().toLowerCase()));
      const existingAccs = new Set(state.accounts.map((a) => a.name.trim().toLowerCase()));
      for (const a of data.accounts || []) {
        const k = (a.name || "").trim().toLowerCase();
        if (k && !existingAccs.has(k)) {
          await state.adapter.addAccount(a);
          existingAccs.add(k);
          added++;
        }
      }
      for (const t of data.tasks || []) {
        const k = (t.title || "").trim().toLowerCase();
        if (k && !existingTasks.has(k)) {
          await state.adapter.addTask(t);
          existingTasks.add(k);
          added++;
        }
      }
      for (const i of data.inbox || []) {
        if (i.raw_text) {
          await state.adapter.addInbox(i.raw_text, i.source || "import");
          added++;
        }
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
      toast(`Removed ${removed} duplicate(s)`);
      await loadAll();
    } finally {
      btn.disabled = false;
      btn.textContent = "Remove Duplicates";
    }
  };
}

/* ---------------- COMMAND PALETTE ---------------- */
function openCmd() {
  $("cmdBackdrop").classList.remove("hidden");
  $("cmdInput").value = "";
  renderCmd("");
  $("cmdInput").focus();
}

function closeCmd() {
  $("cmdBackdrop").classList.add("hidden");
}

function renderCmd(q) {
  const ql = q.toLowerCase();
  const entries = [
    { label: "Go to Focus & Today", hint: "View", run: () => setRoute("focus") },
    { label: "Go to Inbox", hint: "View", run: () => setRoute("inbox") },
    { label: "Go to Tasks OS", hint: "View", run: () => setRoute("tasks") },
    { label: "Go to Finance Ledger & Splits", hint: "View", run: () => setRoute("finance") },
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

if (localStorage.getItem("pbos_theme") === "dark") {
  document.documentElement.dataset.theme = "dark";
}

await initAdapter();
await loadAll();
