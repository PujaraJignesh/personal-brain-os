/**
 * Lightweight Finance OS helpers (Sprint 6 — P2-4, P2-5, P2-7).
 * Zero DOM dependencies — unit-testable in Node.
 */

// P2-5: Multi-currency support (INR default, zero Sheet column breakage)
export const SUPPORTED_CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];

export function convertToINR(amount, currency = "INR", fxRate = 1) {
  const num = Number(amount || 0);
  const cur = String(currency || "INR").toUpperCase();
  if (cur === "INR") return Math.round(num * 100) / 100;
  const rate = Number(fxRate || 0);
  if (!rate || rate <= 0) throw new Error(`Valid FX rate required for ${cur}`);
  return Math.round(num * rate * 100) / 100;
}

export function formatCurrencyNote(amount, currency = "INR", fxRate = 1, baseNote = "") {
  const cur = String(currency || "INR").toUpperCase();
  if (cur === "INR") return String(baseNote || "").trim();
  const tag = `[FX: ${cur} ${Number(amount || 0).toFixed(2)} @ ${Number(fxRate || 1)}]`;
  return [tag, String(baseNote || "").trim()].filter(Boolean).join(" ");
}

// P2-4: Recurring transaction / SIP template builder
export function buildDraftFromTemplate(tpl, dateIso) {
  if (!tpl || !tpl.account_id) throw new Error("Template missing account_id");
  const amt = convertToINR(tpl.amount, tpl.currency || "INR", tpl.fx_rate || 1);
  return {
    date: dateIso,
    account_id: tpl.account_id,
    amount: amt,
    direction: tpl.direction === "credit" ? "credit" : "debit",
    raw_description: String(tpl.title || tpl.description || "Recurring entry").trim(),
    source: "manual",
    type: tpl.type || (tpl.direction === "credit" ? "income" : "expense"),
    split: {
      category: tpl.category || "",
      subcategory: tpl.subcategory || "",
      title: String(tpl.title || "Recurring entry").trim(),
      amount: amt,
      owner: tpl.owner || "self",
      person: tpl.person || "",
      note: formatCurrencyNote(tpl.amount, tpl.currency, tpl.fx_rate, tpl.note || "Recurring template"),
      need_tier: tpl.need_tier || "",
      tags: tpl.tags || "recurring",
    },
  };
}

// P2-7: Legacy-account migration detector
export function findLegacyUnmappedAccounts(accounts = []) {
  return accounts.filter((a) => {
    if (!a || (a.status || "active") === "closed") return false;
    if (a.type === "cash") return false;
    const hasBlueprint = Boolean(a.blueprint_id && String(a.blueprint_id).trim());
    const hasRel = Boolean(a.relationship_id && String(a.relationship_id).trim());
    return !hasBlueprint || !hasRel;
  });
}
