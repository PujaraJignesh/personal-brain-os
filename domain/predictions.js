/**
 * Pure scheduled cash-flow prediction helpers (P2-11).
 * Projects upcoming bond coupons, FD/RD maturities, and Notice bills
 * as read-only overlay markers without altering actual ledger balances.
 */

const DAY_MS = 86400000;

function parseISO(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addMonthsISO(iso, months) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + months, Number(m[3])));
  return d.toISOString().slice(0, 10);
}

function safeProps(raw) {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch { return {}; }
}

function matchActualTxn(marker, txns = []) {
  const targetMs = parseISO(marker.date);
  const amt = Number(marker.amount || 0);
  if (Number.isNaN(targetMs) || !amt) return null;
  for (const t of txns) {
    if (!t || !t.date) continue;
    if (marker.direction && t.direction && t.direction !== marker.direction) continue;
    const tMs = parseISO(t.date);
    if (Number.isNaN(tMs) || Math.abs(tMs - targetMs) > 7 * DAY_MS) continue;
    const tAmt = Number(t.amount || 0);
    if (Math.abs(tAmt - amt) <= Math.max(5, amt * 0.05)) return t.txn_id;
  }
  return null;
}

export function projectScheduledCashFlows({
  accounts = [],
  people = [],
  txns = [],
  today = new Date().toISOString().slice(0, 10),
  horizonDays = 90,
} = {}) {
  const todayMs = parseISO(today);
  const endMs = todayMs + horizonDays * DAY_MS;
  const markers = [];

  // 1. FD / RD maturities from Accounts
  for (const acc of accounts) {
    if (!acc || (acc.status || "active") === "closed") continue;
    if (!["fd", "rd"].includes(acc.type)) continue;
    const props = safeProps(acc.properties);
    const matDate = acc.maturity_date || props.maturity_date || "";
    const matMs = parseISO(matDate);
    if (Number.isNaN(matMs) || matMs < todayMs - 7 * DAY_MS || matMs > endMs) continue;
    const amt = Number(acc.balance || props.maturity_amount || props.principal || acc.opening_balance || 0);
    if (amt <= 0) continue;
    markers.push({
      id: `pred_mat_${acc.account_id}_${matDate}`,
      kind: "maturity",
      date: matDate,
      title: `${acc.name} Maturity`,
      direction: "credit",
      amount: Math.round(amt * 100) / 100,
      sourceId: acc.account_id,
    });
  }

  // 2. Recurring Notices & Bond/NCD Coupons from People/Entities
  for (const ent of people) {
    if (!ent || (ent.status || "active") === "archived") continue;
    const props = safeProps(ent.properties);
    const bp = String(ent.blueprint_id || "").toLowerCase();

    // Notice bills / renewals
    if (bp.includes("notice") || ent.kind === "notice") {
      const due = props.due_date || ent.important_date || "";
      const dueMs = parseISO(due);
      const amt = Number(props.amount || props.premium || 0);
      if (!Number.isNaN(dueMs) && dueMs >= todayMs - 7 * DAY_MS && dueMs <= endMs && amt > 0) {
        markers.push({
          id: `pred_not_${ent.person_id}_${due}`,
          kind: "notice",
          date: due,
          title: ent.name || "Scheduled Bill",
          direction: props.direction === "credit" ? "credit" : "debit",
          amount: Math.round(amt * 100) / 100,
          sourceId: ent.person_id,
        });
      }
    }

    // Bond / NCD coupon projections
    const couponRate = Number(props.coupon_rate || props.interest_rate || 0);
    const nextCoupon = props.next_coupon_date || "";
    const face = Number(props.face_value || props.invested || 0);
    if (couponRate > 0 && face > 0 && nextCoupon) {
      const freqRaw = String(props.payout_freq || props.coupon_freq || "annual").toLowerCase();
      const stepMonths = freqRaw.includes("month") ? 1 : freqRaw.includes("quarter") ? 3 : freqRaw.includes("semi") || freqRaw.includes("half") ? 6 : 12;
      const couponAmt = Math.round(((face * (couponRate / 100)) * (stepMonths / 12)) * 100) / 100;
      let cur = nextCoupon;
      let guard = 0;
      while (cur && guard++ < 12) {
        const curMs = parseISO(cur);
        if (Number.isNaN(curMs) || curMs > endMs) break;
        if (curMs >= todayMs - 7 * DAY_MS) {
          markers.push({
            id: `pred_cpn_${ent.person_id}_${cur}`,
            kind: "coupon",
            date: cur,
            title: `${ent.name} Coupon`,
            direction: "credit",
            amount: couponAmt,
            sourceId: ent.person_id,
          });
        }
        cur = addMonthsISO(cur, stepMonths);
      }
    }
  }

  return markers
    .map((m) => {
      const matchedTxnId = matchActualTxn(m, txns);
      return { ...m, reconciled: Boolean(matchedTxnId), matchedTxnId };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
