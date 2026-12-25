/**
 * Pure CSV & PDF bank statement parsing helpers.
 * Zero DOM or CDN dependencies — unit-testable in Node.
 */

export function parseCSVText(text) {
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

export function assignStatementTimes(items) {
  if (!items.length) return items;
  const reverseOrder = (items[0].date || "") > (items[items.length - 1].date || "");
  const counts = {};
  const fmtMins = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return items.map((it) => {
    if (it.time) return it;
    const d = it.date || "";
    counts[d] = (counts[d] || 0) + 1;
    const mins = reverseOrder ? Math.max(0, 1439 - counts[d] + 1) : Math.min(1439, counts[d]);
    return { ...it, time: fmtMins(mins) };
  });
}

export function normalizeStmtDate(raw) {
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m1 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m1) {
    const d = m1[1].padStart(2, "0"), mo = m1[2].padStart(2, "0");
    const y = m1[3].length === 2 ? `20${m1[3]}` : m1[3];
    return `${y}-${mo}-${d}`;
  }
  const months = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  const m2 = s.match(/^(\d{1,2})[\s\-\/]([A-Za-z]{3})[\s\-\/](\d{2,4})$/);
  if (m2) {
    const mo = months[m2[2].toLowerCase()];
    if (mo) {
      const y = m2[3].length === 2 ? `20${m2[3]}` : m2[3];
      return `${y}-${mo}-${m2[1].padStart(2, "0")}`;
    }
  }
  return "";
}

export function extractHorizontalBorders(opList, OPS) {
  const mulM = (m1, m2) => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
  const txPt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const rawY = [];

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];
    if (fn === OPS.save) stack.push(ctm.slice());
    else if (fn === OPS.restore) { if (stack.length) ctm = stack.pop(); }
    else if (fn === OPS.transform && args) ctm = mulM(ctm, args);
    else if (fn === OPS.constructPath && args) {
      const ops = args[0] || [];
      const coords = args[1] || [];
      let ci = 0, cx = 0, cy = 0;
      for (let oi = 0; oi < ops.length; oi++) {
        const op = ops[oi];
        if (op === OPS.moveTo) { cx = coords[ci++]; cy = coords[ci++]; }
        else if (op === OPS.lineTo) {
          const nx = coords[ci++], ny = coords[ci++];
          const [tx1, ty1] = txPt(ctm, cx, cy);
          const [tx2, ty2] = txPt(ctm, nx, ny);
          if (Math.abs(ty1 - ty2) < 1.5 && Math.abs(tx1 - tx2) > 120) rawY.push(ty1);
          cx = nx; cy = ny;
        } else if (op === OPS.curveTo) { cx = coords[ci + 4]; cy = coords[ci + 5]; ci += 6; }
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) { cx = coords[ci + 2]; cy = coords[ci + 3]; ci += 4; }
        else if (op === OPS.rectangle) {
          const rx = coords[ci++], ry = coords[ci++], rw = coords[ci++], rh = coords[ci++];
          const [tx1, ty1] = txPt(ctm, rx, ry);
          const [tx2, ty2] = txPt(ctm, rx + rw, ry + rh);
          if (Math.abs(tx2 - tx1) > 120) {
            if (Math.abs(ty2 - ty1) < 3) rawY.push(ty1);
            else if (Math.abs(ty2 - ty1) >= 8) { rawY.push(ty1); rawY.push(ty2); }
          }
        }
      }
    }
  }
  rawY.sort((a, b) => b - a);
  const merged = [];
  for (const y of rawY) {
    if (!merged.length || Math.abs(merged[merged.length - 1] - y) > 2.5) merged.push(y);
  }
  return merged;
}

export function parseBankPdfPages(pagesData) {
  const dateRe = /^(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}[\s\-\/](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s\-\/]\d{2,4}|\d{4}-\d{2}-\d{2})\b/i;
  const dateAnyRe = /\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}[\s\-\/](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s\-\/]\d{2,4}|\d{4}-\d{2}-\d{2})\b/i;
  const amtRe = /(?:^|\s)(-?(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2})(?:\s*(Cr|Dr))?(?=\s|$)/gi;
  const skipRe = /^(page\s+\d+|statement\s+of|opening\s+balance|closing\s+balance|available\s+balance|total\s+|brought\s+forward|carried\s+forward|b\/?f\b|c\/?f\b|date\s+.*(?:debit|credit|withdrawal|deposit))/i;
  const metaRe = /\b(account\s+type\s*:|open\s+date\s*:|ifsc\s+code\s*:|micr\s+code\s*:|average\s+balance\s+maintained|lien\s+amount\s*:|nominee\s+name\s*:|detailed\s+statement\s+for|statement\s+of\s+account|mandatory\s+disclaimer|transaction\s+codes\s+in\s+your\s+account|registered\s+a\s+nominee)\b/i;

  let colX = { debit: null, credit: null, balance: null };
  let sawHeader = false;
  const txns = [];
  let prevBal = null;

  const parseCellsRow = (cells, allowAnyDate = false) => {
    const fullText = cells.map((c) => c.str).join(" ").replace(/\s+/g, " ").trim();
    if (!fullText) return "empty";
    const lower = fullText.toLowerCase();
    if ((lower.includes("withdrawal") || lower.includes("debit")) && (lower.includes("deposit") || lower.includes("credit"))) {
      cells.forEach((c) => {
        const cl = c.str.toLowerCase();
        if (cl.includes("withdrawal") || cl.includes("debit")) colX.debit = c.x;
        if (cl.includes("deposit") || cl.includes("credit")) colX.credit = c.x;
        if (cl.includes("balance")) colX.balance = c.x;
      });
      sawHeader = true;
      return "header";
    }
    if (skipRe.test(fullText) || metaRe.test(fullText)) return "skip";
    const dm = fullText.match(allowAnyDate && sawHeader ? dateAnyRe : dateRe);
    if (!dm) return null;
    const dateVal = normalizeStmtDate(dm[1]);
    if (!dateVal) return null;

    const numTokens = [];
    cells.forEach((c) => {
      let m;
      const re = new RegExp(amtRe.source, "gi");
      while ((m = re.exec(c.str)) !== null) {
        const rawNum = Number(m[1].replace(/,/g, ""));
        if (!Number.isNaN(rawNum)) {
          numTokens.push({ x: c.x, val: Math.abs(rawNum), isNeg: rawNum < 0, tag: (m[2] || "").toLowerCase() });
        }
      }
    });

    const lineDesc = fullText
      .replace(new RegExp(dateAnyRe.source, "gi"), "")
      .replace(/-?(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}(?:\s*(?:Cr|Dr))?/gi, "")
      .replace(/\s+/g, " ")
      .trim();

    if (/^(?:b\/?f|c\/?f|brought\s+forward|carried\s+forward|opening\s+balance|closing\s+balance)\b/i.test(lineDesc)) {
      if (numTokens.length) prevBal = numTokens[numTokens.length - 1].val;
      return "bf";
    }

    let amount = 0, direction = "debit", curBal = null;
    if (numTokens.length >= 1) {
      if (colX.debit !== null && colX.credit !== null) {
        const balanceIsRightmost = colX.balance !== null && colX.balance > colX.credit && colX.balance > colX.debit;
        // Guard single-number rows that sit in the Running Balance column (e.g. B/F or wrapped lines)
        if (numTokens.length === 1 && balanceIsRightmost && !numTokens[0].tag) {
          if (numTokens[0].x >= colX.balance - 12) {
            prevBal = numTokens[0].val;
            return "bf";
          }
          // Non-transaction footer/reward rows lack a running balance column value
          return "skip";
        }
        const balTok = colX.balance !== null && numTokens.length >= 2
          ? (balanceIsRightmost
            ? numTokens.reduce((best, t) => (t.x > best.x ? t : best))
            : numTokens.reduce((best, t) => Math.abs(t.x - colX.balance) < Math.abs(best.x - colX.balance) ? t : best))
          : null;
        if (balTok) curBal = balTok.val;
        const txnToks = numTokens.filter((t) => t !== balTok && t.val > 0);
        if (txnToks.length) {
          const pick = txnToks[0];
          amount = pick.val;
          if (pick.tag === "cr") direction = "credit";
          else if (pick.tag === "dr") direction = "debit";
          else if (curBal !== null && prevBal !== null && Math.abs((prevBal + amount) - curBal) < 0.05) direction = "credit";
          else if (curBal !== null && prevBal !== null && Math.abs((prevBal - amount) - curBal) < 0.05) direction = "debit";
          else {
            direction = Math.abs(pick.x - colX.credit) < Math.abs(pick.x - colX.debit) ? "credit" : "debit";
            if (pick.isNeg) direction = direction === "debit" ? "credit" : "debit";
          }
        }
      } else {
        if (numTokens.length >= 2) curBal = numTokens[numTokens.length - 1].val;
        const pick = numTokens.find((t) => t.val > 0 && t !== (numTokens.length >= 2 ? numTokens[numTokens.length - 1] : null)) || numTokens[0];
        amount = pick.val;
        if (pick.tag === "cr") direction = "credit";
        else if (pick.tag === "dr") direction = "debit";
        else if (curBal !== null && prevBal !== null && Math.abs((prevBal + amount) - curBal) < 0.05) direction = "credit";
        else if (curBal !== null && prevBal !== null && Math.abs((prevBal - amount) - curBal) < 0.05) direction = "debit";
        else if (/\b(cr|credit|salary|refund|interest|neft.*in|imps.*in)\b/i.test(fullText)) direction = "credit";
      }
      if (curBal !== null) prevBal = curBal;
    }
    return { date: dateVal, description: lineDesc, amount, direction };
  };

  for (const { items, borders } of pagesData) {
    if (borders && borders.length >= 3) {
      const boxes = Array.from({ length: borders.length - 1 }, () => []);
      for (const it of items) {
        const str = (it.str || "").trim();
        if (!str) continue;
        const bi = borders.findIndex((b, idx) => idx < borders.length - 1 && it.y <= b + 2 && it.y >= borders[idx + 1] - 2);
        if (bi >= 0) boxes[bi].push({ x: it.x, y: it.y, str });
      }
      const startLen = txns.length;
      const savedColX = { ...colX };
      const savedSawHeader = sawHeader;
      const savedPrevBal = prevBal;
      for (const boxItems of boxes) {
        if (!boxItems.length) continue;
        boxItems.sort((a, b) => (Math.abs(a.y - b.y) > 3 ? b.y - a.y : a.x - b.x));
        const res = parseCellsRow(boxItems, true);
        if (res && typeof res === "object" && res.amount > 0) {
          txns.push({ ...res, include: true });
        }
      }
      // If border boxes yielded 0 rows (e.g. PDF only drew outer frame lines), fall through to line-based parser
      if (txns.length > startLen) continue;
      colX = savedColX;
      sawHeader = savedSawHeader;
      prevBal = savedPrevBal;
    }

    const rowsMap = new Map();
    for (const it of items) {
      const str = (it.str || "").trim();
      if (!str) continue;
      const yKey = Math.round(it.y / 3) * 3;
      if (!rowsMap.has(yKey)) rowsMap.set(yKey, []);
      rowsMap.get(yKey).push({ x: it.x, str });
    }
    const lines = [...rowsMap.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([y, cells]) => ({ y, cells: cells.sort((a, b) => a.x - b.x) }));

    let pendingPreDesc = "";
    let afterSkip = true;

    for (let li = 0; li < lines.length; li++) {
      const { y, cells } = lines[li];
      const fullText = cells.map((c) => c.str).join(" ").replace(/\s+/g, " ").trim();
      if (!fullText) continue;

      const res = parseCellsRow(cells, false);
      if (res === "header" || res === "skip" || res === "bf") {
        pendingPreDesc = "";
        afterSkip = true;
        continue;
      }
      if (res && typeof res === "object") {
        const desc = [pendingPreDesc, res.description].filter(Boolean).join(" ").trim();
        pendingPreDesc = "";
        afterSkip = false;
        txns.push({ ...res, description: desc, include: res.amount > 0 });
      } else if (fullText.length > 2 && !/^\d[\d,]*\.\d{2}$/.test(fullText)) {
        const gapPrev = li > 0 ? Math.abs(lines[li - 1].y - y) : 999;
        const gapNext = li + 1 < lines.length ? Math.abs(y - lines[li + 1].y) : 999;
        const belongsToNext = afterSkip || txns.length === 0 || (gapPrev > gapNext * 1.25);
        if (belongsToNext) {
          if (pendingPreDesc.length < 180) pendingPreDesc = `${pendingPreDesc} ${fullText}`.trim();
        } else {
          const prev = txns[txns.length - 1];
          if (prev.description.length < 180) prev.description = `${prev.description} ${fullText}`.trim();
        }
      }
    }
  }
  return txns.filter((t) => t.amount > 0).map((t) => ({ ...t, description: t.description || "PDF Transaction" }));
}

export function markPdfDuplicates(rows, existingTxns = [], accountId = "") {
  const sig = (date, accId, direction, amount, desc) =>
    `${date || ""}|${accId || ""}|${direction || ""}|${Number(amount || 0)}|${String(desc || "").trim().toLowerCase()}`;
  const remaining = new Map();
  for (const t of existingTxns) {
    if (accountId && t.account_id !== accountId) continue;
    const k = sig(t.date, t.account_id, t.direction, t.amount, t.raw_description);
    remaining.set(k, (remaining.get(k) || 0) + 1);
  }
  return rows.map((r) => {
    const k = sig(r.date, accountId, r.direction, r.amount, r.description);
    const rem = remaining.get(k) || 0;
    if (rem > 0) {
      remaining.set(k, rem - 1);
      return { ...r, isDup: true, include: false };
    }
    return { ...r, isDup: false, include: true };
  });
}
