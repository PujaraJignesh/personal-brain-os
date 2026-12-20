/**
 * Pure notice, recurring-date, and RFC-5545 calendar export helpers.
 * Zero DOM globals required except inside downloadIcsEvent().
 */

export function addDaysISO(iso, days) {
  const d = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonthsToISO(iso, months) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return iso;
  const [y, m, d] = iso.split("-").map(Number);
  const totalM = (y * 12 + (m - 1)) + Number(months || 0);
  const ny = Math.floor(totalM / 12);
  const nm = (totalM % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

export function advanceCycleDateISO(iso, { frequency = "", intervalMonths = 0 } = {}) {
  const m = Number(intervalMonths || 0);
  if (m > 0) return addMonthsToISO(iso, m);
  const f = String(frequency || "").toLowerCase();
  if (f === "annual" || f === "yearly") return addMonthsToISO(iso, 12);
  if (f === "half-yearly" || f === "half_yearly") return addMonthsToISO(iso, 6);
  if (f === "quarterly") return addMonthsToISO(iso, 3);
  if (f === "monthly") return addMonthsToISO(iso, 1);
  return "";
}

export function nextAnnualDateISO(iso, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "";
  const curY = Number(today.slice(0, 4));
  const mmdd = iso.slice(5);
  const make = (y) => {
    if (mmdd === "02-29") {
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      return `${y}-02-${leap ? "29" : "28"}`;
    }
    return `${y}-${mmdd}`;
  };
  let cand = make(curY);
  if (cand < today) cand = make(curY + 1);
  return cand;
}

export function nextMonthlyDayISO(dayNum, today) {
  const d = Number(dayNum);
  if (!Number.isFinite(d) || d < 1 || d > 31) return "";
  const [y0, m0] = today.split("-").map(Number);
  const clamp = (y, m) => {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const dd = Math.min(d, last);
    return `${y}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  };
  let cand = clamp(y0, m0);
  if (cand < today) {
    const ny = m0 === 12 ? y0 + 1 : y0;
    const nm = m0 === 12 ? 1 : m0 + 1;
    cand = clamp(ny, nm);
  }
  return cand;
}

export function diffDaysISO(targetIso, today) {
  const a = new Date(today + "T00:00:00Z");
  const b = new Date(targetIso + "T00:00:00Z");
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 9999;
  return Math.round((b - a) / 86400000);
}

export function computeUpcomingNoticesFromData(
  { people = [], accounts = [], today, windowDays = 45, parseEntityProps, inferEntityBlueprintId, getBlueprintObj, isPersonEntity, inferAccountBlueprintId, fmtINR = (v) => `₹${v}` }
) {
  const out = [];
  const push = (item) => {
    if (!item.date || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) return;
    const daysAway = diffDaysISO(item.date, today);
    const maxLookback = item.annual ? 0 : -30;
    const win = Math.max(windowDays, Number(item.remindDays || 0));
    if (daysAway >= maxLookback && daysAway <= win) {
      out.push({ ...item, daysAway });
    }
  };

  people.filter((p) => (p.status || "active") !== "archived").forEach((p) => {
    const pr = parseEntityProps(p);
    const bpId = inferEntityBlueprintId(p);
    const bp = getBlueprintObj(bpId);
    const bday = pr.birthday || p.important_date;
    if (bday && isPersonEntity(p)) {
      const next = nextAnnualDateISO(bday, today);
      push({ id: `nt_bday_${p.person_id}`, icon: "🎂", title: `${p.name} — ${p.relationship || "Birthday / Date"}`, categoryLabel: "Birthday / Important Date", date: next, annual: true, remindDays: 7, entityId: p.person_id, detail: `Since ${bday.slice(0, 4)}` });
    }
    if (pr.warranty_end) {
      push({ id: `nt_war_${p.person_id}`, icon: "🛡", title: `${p.name} Warranty Expiry`, categoryLabel: "Warranty", date: pr.warranty_end, remindDays: 30, entityId: p.person_id, detail: [pr.brand, pr.model].filter(Boolean).join(" ") });
    }
    if (pr.next_service_due) {
      const intM = Number(pr.service_interval_months || 0);
      const nextDue = intM > 0 ? advanceCycleDateISO(pr.next_service_due, { intervalMonths: intM }) : "";
      push({
        id: `nt_srv_${p.person_id}`, icon: "🔧", title: `${p.name} Service Due`, categoryLabel: "Maintenance / Service",
        date: pr.next_service_due, remindDays: 14, entityId: p.person_id, detail: pr.location || "",
        advanceField: nextDue ? "next_service_due" : "", nextCycleDate: nextDue,
      });
    }
    if (pr.next_due_date) {
      const nextDue = pr.frequency && pr.frequency !== "One-Time" ? advanceCycleDateISO(pr.next_due_date, { frequency: pr.frequency }) : "";
      push({
        id: `nt_due_${p.person_id}`, icon: "🔔", title: `${p.name}`, categoryLabel: pr.notice_kind || bp?.name || "Upcoming Expense / Renewal",
        date: pr.next_due_date, annual: pr.frequency === "Annual", remindDays: 30, entityId: p.person_id,
        detail: pr.expected_amount ? fmtINR(pr.expected_amount) : "",
        expectedAmount: pr.expected_amount ? Number(pr.expected_amount) : "",
        advanceField: nextDue ? "next_due_date" : "", nextCycleDate: nextDue,
      });
    }
    if (pr.maturity_date && !pr.next_due_date) {
      push({ id: `nt_mat_${p.person_id}`, icon: "💰", title: `${p.name} Maturity`, categoryLabel: "Investment Maturity", date: pr.maturity_date, remindDays: 30, entityId: p.person_id, detail: pr.purchase_value ? fmtINR(pr.purchase_value) : "" });
    }
    (bp?.fieldsArr || []).forEach((f) => {
      if (f.type === "date" && pr[f.key] && !["birthday", "warranty_end", "next_service_due", "next_due_date", "maturity_date"].includes(f.key)) {
        const dt = f.annual ? nextAnnualDateISO(pr[f.key], today) : pr[f.key];
        push({ id: `nt_fld_${p.person_id}_${f.key}`, icon: bp?.icon || "📅", title: `${p.name} — ${f.label}`, categoryLabel: bp?.name || "Entity Date", date: dt, annual: Boolean(f.annual), remindDays: Number(f.remind_days || 15), entityId: p.person_id, detail: "" });
      }
    });
  });

  accounts.filter((a) => (a.status || "active") !== "closed").forEach((a) => {
    const ap = parseEntityProps(a);
    const dueD = a.due_day || ap.due_day;
    if (dueD && (a.type === "credit_card" || inferAccountBlueprintId(a) === "bp_credit_card")) {
      const next = nextMonthlyDayISO(dueD, today);
      push({ id: `nt_cc_${a.account_id}`, icon: "💳", title: `${a.name} Bill Due`, categoryLabel: "Credit Card Due", date: next, remindDays: 7, accountId: a.account_id, detail: `Due day ${dueD}` });
    }
    if (ap.emi_day) {
      const next = nextMonthlyDayISO(ap.emi_day, today);
      push({ id: `nt_emi_${a.account_id}`, icon: "🏠", title: `${a.name} EMI Due`, categoryLabel: "Loan EMI", date: next, remindDays: 5, accountId: a.account_id, detail: ap.emi_amount ? fmtINR(ap.emi_amount) : "", expectedAmount: ap.emi_amount ? Number(ap.emi_amount) : "" });
    }
    if (ap.renewal_date) {
      push({ id: `nt_ren_${a.account_id}`, icon: "💳", title: `${a.name} Renewal / Fee`, categoryLabel: "Card Renewal", date: ap.renewal_date, remindDays: 15, accountId: a.account_id, detail: "" });
    }
    if (a.maturity_date) {
      push({ id: `nt_amat_${a.account_id}`, icon: "💰", title: `${a.name} Maturity`, categoryLabel: "Account Maturity", date: a.maturity_date, remindDays: 30, accountId: a.account_id, detail: "" });
    }
  });

  return out.sort((a, b) => a.daysAway - b.daysAway || a.date.localeCompare(b.date));
}

export function buildGoogleCalendarUrl(notice, fallbackDate) {
  const baseDate = notice.date || fallbackDate;
  const start = String(baseDate).replace(/-/g, "");
  const end = addDaysISO(baseDate, 1).replace(/-/g, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: notice.title || "Brain OS Reminder",
    dates: `${start}/${end}`,
    details: [notice.categoryLabel, notice.detail, "Added from Personal Brain OS"].filter(Boolean).join(" — "),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsContent(notice, fallbackDate, nowStamp = new Date().toISOString()) {
  const baseDate = notice.date || fallbackDate;
  const start = String(baseDate).replace(/-/g, "");
  const end = addDaysISO(baseDate, 1).replace(/-/g, "");
  const escIcs = (v) => String(v || "").replace(/[\\,;]/g, (m) => "\\" + m).replace(/\r?\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Personal Brain OS//Notices//EN",
    "BEGIN:VEVENT",
    `UID:${notice.id || Date.now()}@personalbrainos`,
    `DTSTAMP:${nowStamp.replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${escIcs(notice.title)}`,
    `DESCRIPTION:${escIcs([notice.categoryLabel, notice.detail].filter(Boolean).join(" — "))}`,
    ...(notice.annual ? ["RRULE:FREQ=YEARLY"] : []),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escIcs(notice.title)}`,
    `TRIGGER:-P${Math.max(1, Number(notice.remindDays || 7))}D`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export function downloadIcsEvent(notice, fallbackDate) {
  const content = buildIcsContent(notice, fallbackDate);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
  a.download = `${String(notice.title || "reminder").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.ics`;
  a.click();
}
