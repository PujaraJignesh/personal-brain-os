/**
 * Pure Investment Holding & FIFO Tax-Lot Engine (P1-7).
 * Keeps full floating-point unit & price precision internally; rounds only display outputs.
 */

function defaultParseProps(p) {
  if (!p?.properties) return {};
  if (typeof p.properties === "object") return p.properties;
  try {
    const parsed = JSON.parse(p.properties);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function isHoldingEntity(p, parseEntityProps = defaultParseProps) {
  const pr = parseEntityProps(p);
  return pr.is_holding === "true" || pr.is_holding === true || Boolean(pr.purchase_value || pr.maturity_date || pr.asset_class);
}

function daysBetween(fromIso, toIso) {
  if (!fromIso || !toIso) return 0;
  const a = new Date(fromIso + "T00:00:00Z");
  const b = new Date(toIso + "T00:00:00Z");
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.round((b - a) / 86400000);
}

export function computeHoldingStatsFromData(entityId, { people = [], accounts = [], txns = [], splits = [], parseEntityProps = defaultParseProps }) {
  const p = people.find((x) => x.person_id === entityId);
  const pr = parseEntityProps(p);
  const accTypeMap = Object.fromEntries(accounts.map((a) => [a.account_id, a.type]));
  const isCustodyType = (t) => ["investment", "demat", "fd", "rd", "tax_asset"].includes(t);
  const lots = [];
  const splitTxns = new Set();
  let fees = 0;
  let realizedReturn = 0;

  splits.forEach((s) => {
    if (s.holding_entity_id !== entityId) return;
    if (s.owner === "xfer") return;
    const t = txns.find((x) => x.txn_id === s.txn_id);
    if (s.owner === "holding_fee") {
      const fAmt = Number(s.amount || 0);
      fees += fAmt;
      lots.push({ date: s.date, amount: fAmt, units: 0, kind: "Fee", isBuy: false, desc: s.title, txn_id: s.txn_id });
      splitTxns.add(s.txn_id);
      return;
    }
    if (t && (t.type === "income" || t.direction === "credit")) {
      const rAmt = Number(s.amount || 0) + Number(s.tds_amount || 0);
      realizedReturn += rAmt;
      lots.push({ date: s.date, amount: rAmt, units: 0, kind: rAmt >= 0 ? "Income / Gain" : "Loss", isBuy: false, desc: s.title, txn_id: s.txn_id });
      splitTxns.add(s.txn_id);
      return;
    }
    lots.push({ date: s.date, amount: Number(s.amount || 0), units: Number(s.units || 0), kind: "Buy", isBuy: true, desc: s.title, txn_id: s.txn_id });
    splitTxns.add(s.txn_id);
  });

  txns.forEach((t) => {
    if (t.holding_entity_id !== entityId || t.type === "tds_credit") return;
    const peer = t.transfer_ref ? txns.find((o) => o.txn_id === t.transfer_ref) : null;
    if (peer && peer.holding_entity_id === entityId) {
      const tCust = isCustodyType(accTypeMap[t.account_id]);
      const pCust = isCustodyType(accTypeMap[peer.account_id]);
      if (!tCust && pCust) return;
      if (tCust === pCust && t.direction === "debit") return;
    }
    if (t.reconcile_status === "ignored" || t.source === "split_xfer" || t.transfer_ref) {
      const isBuy = t.direction === "credit";
      lots.push({ date: t.date, amount: Number(t.amount || 0), units: Number(t.units || 0), kind: isBuy ? "Buy" : "Sell", isBuy, desc: t.raw_description, txn_id: t.transfer_ref || t.txn_id });
    } else if (!splitTxns.has(t.txn_id)) {
      const isBuy = t.direction === "debit";
      lots.push({ date: t.date, amount: Number(t.amount || 0), units: Number(t.units || 0), kind: isBuy ? "Buy" : "Sell", isBuy, desc: t.raw_description, txn_id: t.txn_id });
    }
  });

  lots.sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.isBuy ? -1 : 1));

  // Unrounded running totals + FIFO tax-lot queue
  let boughtUnits = 0, boughtAmt = 0, netUnits = 0, netInvested = 0;
  const fifoQueue = [];
  const fifoRealizedSales = [];
  let fifoRealizedGain = 0, fifoSTCG = 0, fifoLTCG = 0;

  lots.forEach((l) => {
    if (l.kind === "Buy") {
      boughtUnits += l.units;
      boughtAmt += l.amount;
      netUnits += l.units;
      netInvested += l.amount;
      if (l.units > 0) {
        fifoQueue.push({
          date: l.date,
          remainingUnits: l.units,
          unitCost: l.amount / l.units,
          txn_id: l.txn_id,
          desc: l.desc,
        });
      }
    } else if (l.kind === "Sell") {
      netUnits -= l.units;
      netInvested -= l.amount;
      if (l.units > 0 && fifoQueue.length > 0) {
        let toSell = l.units;
        const saleUnitPrice = l.amount / l.units;
        let matchedCost = 0;
        let matchedUnits = 0;
        while (toSell > 1e-9 && fifoQueue.length > 0) {
          const head = fifoQueue[0];
          const take = Math.min(head.remainingUnits, toSell);
          const cost = take * head.unitCost;
          const proceeds = take * saleUnitPrice;
          const gain = proceeds - cost;
          const holdingDays = daysBetween(head.date, l.date);
          const term = holdingDays > 365 ? "LTCG" : "STCG";
          fifoRealizedSales.push({
            buyDate: head.date,
            sellDate: l.date,
            units: Math.round(take * 10000) / 10000,
            cost: Math.round(cost * 100) / 100,
            proceeds: Math.round(proceeds * 100) / 100,
            gain: Math.round(gain * 100) / 100,
            holdingDays,
            term,
            buyTxnId: head.txn_id,
            sellTxnId: l.txn_id,
          });
          if (term === "LTCG") fifoLTCG += gain;
          else fifoSTCG += gain;
          fifoRealizedGain += gain;
          matchedCost += cost;
          matchedUnits += take;
          head.remainingUnits -= take;
          toSell -= take;
          if (head.remainingUnits <= 1e-9) fifoQueue.shift();
        }
        l.fifoMatchedUnits = Math.round(matchedUnits * 10000) / 10000;
        l.fifoCostBasis = Math.round(matchedCost * 100) / 100;
      }
    }
  });

  const avgPriceExact = boughtUnits > 0 ? boughtAmt / boughtUnits : 0;
  const avgPrice = Math.round(avgPriceExact * 100) / 100;
  const fifoOpenLots = fifoQueue.map((q) => ({
    date: q.date,
    units: Math.round(q.remainingUnits * 10000) / 10000,
    unitCost: Math.round(q.unitCost * 100) / 100,
    costBasis: Math.round(q.remainingUnits * q.unitCost * 100) / 100,
    txn_id: q.txn_id,
    desc: q.desc,
  }));
  const fifoCostExact = fifoQueue.reduce((acc, q) => acc + q.remainingUnits * q.unitCost, 0);
  const currentNav = Number(pr.current_nav || 0);
  const fallbackVal = boughtUnits > 0 || netInvested > 0
    ? Math.max(0, netUnits > 0 ? (Number(pr.current_value || 0) || netInvested) : 0)
    : Number(pr.current_value || pr.purchase_value || 0);
  const currentVal = currentNav > 0 && netUnits > 0 ? Math.round(netUnits * currentNav * 100) / 100 : fallbackVal;
  const costBasis = fifoQueue.length > 0 && netUnits > 0
    ? Math.round(fifoCostExact * 100) / 100
    : (boughtUnits > 0 && netUnits > 0
      ? Math.round(avgPriceExact * netUnits * 100) / 100
      : Math.max(0, netUnits > 0 || !lots.some((l) => l.kind === "Sell") ? (Number(pr.purchase_value || 0) || netInvested) : 0));
  const unrealizedPnl = Math.round((currentVal - costBasis) * 100) / 100;
  const netReturn = Math.round((realizedReturn + fifoRealizedGain + unrealizedPnl - fees) * 100) / 100;

  return {
    lots,
    totalUnits: Math.round(netUnits * 10000) / 10000,
    avgPrice,
    totalInvested: costBasis,
    currentNav,
    currentVal,
    pnl: unrealizedPnl,
    unrealizedPnl,
    fees: Math.round(fees * 100) / 100,
    realizedReturn: Math.round(realizedReturn * 100) / 100,
    netReturn,
    fifoOpenLots,
    fifoRealizedSales,
    fifoRealizedGain: Math.round(fifoRealizedGain * 100) / 100,
    fifoSTCG: Math.round(fifoSTCG * 100) / 100,
    fifoLTCG: Math.round(fifoLTCG * 100) / 100,
  };
}
