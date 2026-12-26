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
  const skipRe = /^(page\s+\d+|statement\s+of|(?:your\s+)?opening\s+balance|(?:your\s+)?closing\s+balance|available\s+balance|total\s+|brought\s+forward|carried\s+forward|b\/?f\b|c\/?f\b|date\s+.*(?:debit|credit|withdrawal|deposit))/i;
  const metaRe = /\b(account\s+type\s*:|open\s+date\s*:|ifsc\s+code\s*:|micr\s+code\s*:|average\s+balance\s+maintained|lien\s+amount\s*:|nominee\s+name\s*:|detailed\s+statement\s+for|statement\s+of\s+account|mandatory\s+disclaimer|transaction\s+codes\s+in\s+your\s+account|registered\s+a\s+nominee)\b/i;
  const endSectionRe = /\b(term\s+deposits?\s+details|current\s+fd\s+opening|fixed\s+deposit\s+details|recurring\s+deposit\s+details|loan\s+account\s+details|mutual\s+fund\s+details|yes\s+rewardz\s+program|important\s+message\s+for\s+you)\b/i;
  // "15 Dec" in the date cell with its year wrapped onto the next line ("2019")
  const dayMonOnlyRe = /^(\d{1,2})[\s\-\/](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*$/i;
  const yearOnlyRe = /^(?:19|20)\d{2}$/;
  // Leading serial-number column ("1 05-10-2019 Opening Balance ...")
  const serialPrefixRe = /^\d{1,4}\s+(?=\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b)/;

  let colX = { debit: null, credit: null, balance: null };
  let sawHeader = false;
  let inEndSection = false;
  const txns = [];
  let prevBal = null;
  let lastYear = null;

  const parseCellsRow = (cells, allowAnyDate = false) => {
    const fullText = cells.map((c) => c.str).join(" ").replace(/\s+/g, " ").trim().replace(serialPrefixRe, "");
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
      inEndSection = false;
      return "header";
    }
    if (sawHeader && (endSectionRe.test(fullText) || (/opening\s+balance/i.test(fullText) && /closing\s+balance/i.test(fullText)))) {
      sawHeader = false;
      inEndSection = true;
      colX = { debit: null, credit: null, balance: null };
      prevBal = null;
      return "end";
    }
    if (inEndSection) return "end";
    if (skipRe.test(fullText) || metaRe.test(fullText)) return "skip";
    const anchored = allowAnyDate && sawHeader;
    let dateVal = "";
    let descText = fullText;
    const fullDateCells = cells.filter((c) => dateRe.test(String(c.str).trim()));
    const dayMonCell = fullDateCells.length ? null : cells.find((c) => dayMonOnlyRe.test(String(c.str).trim()));
    if (dayMonCell && (anchored || fullText.startsWith(String(dayMonCell.str).trim()))) {
      const yearCell = cells.find((c) => yearOnlyRe.test(String(c.str).trim()));
      const year = yearCell ? String(yearCell.str).trim() : lastYear;
      if (year) {
        dateVal = normalizeStmtDate(`${String(dayMonCell.str).trim()} ${year}`);
        descText = cells
          .filter((c) => !yearOnlyRe.test(String(c.str).trim()) && !dayMonOnlyRe.test(String(c.str).trim()))
          .map((c) => c.str).join(" ").replace(/\s+/g, " ").trim();
      }
    }
    if (!dateVal && anchored && fullDateCells.length) {
      // Prefer the left-most date cell (Txn Date column) over dates quoted inside a wrapped narration
      const leftMost = fullDateCells.reduce((a, b) => (b.x < a.x ? b : a));
      dateVal = normalizeStmtDate(String(leftMost.str).trim().match(dateRe)[1]);
    }
    if (!dateVal) {
      const dm = fullText.match(anchored ? dateAnyRe : dateRe);
      if (!dm) return null;
      dateVal = normalizeStmtDate(dm[1]);
    }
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

    const lineDesc = descText
      .replace(new RegExp(dateAnyRe.source, "gi"), "")
      .replace(/-?(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}(?:\s*(?:Cr|Dr))?/gi, "")
      .replace(/\s+/g, " ")
      .trim();

    if (/^(?:b\/?f|c\/?f|brought\s+forward|carried\s+forward|(?:your\s+)?opening\s+balance|(?:your\s+)?closing\s+balance)\b/i.test(lineDesc)) {
      if (numTokens.length) prevBal = numTokens[numTokens.length - 1].val;
      return "bf";
    }

    let amount = 0, direction = "debit", curBal = null, balOk = null;
    if (numTokens.length >= 1) {
      if (colX.debit !== null && colX.credit !== null) {
        const balanceIsRightmost = colX.balance !== null && colX.balance > colX.credit && colX.balance > colX.debit;
        // Guard single-number rows that sit in the Running Balance column (e.g. B/F or wrapped lines)
        if (numTokens.length === 1 && balanceIsRightmost && !numTokens[0].tag) {
          if (numTokens[0].x >= colX.balance - 12) {
            prevBal = numTokens[0].val;
            return "bf";
          }
          // Layouts that print no per-row running balance (e.g. Axis from Aug 2025): a dated row with a
          // narration and one amount inside the Withdrawals/Deposits columns is a transaction.
          // Footer/reward rows (date + lone amount, no narration) are still skipped.
          if (lineDesc.replace(/[\s\-]/g, "").length < 3) return "skip";
          const tok = numTokens[0];
          const rightCol = colX.credit > colX.debit ? "credit" : "debit";
          const rightX = Math.max(colX.credit, colX.debit);
          let dir = tok.x >= rightX - 4 ? rightCol : (rightCol === "credit" ? "debit" : "credit");
          if (tok.isNeg) dir = dir === "debit" ? "credit" : "debit";
          if (prevBal !== null) prevBal = dir === "credit" ? prevBal + tok.val : prevBal - tok.val;
          lastYear = dateVal.slice(0, 4);
          return { date: dateVal, description: lineDesc, amount: tok.val, direction: dir, bal: null, balOk: null };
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
          else if (/\b(interest\s+credit|cr\/|upi\/cr|neft\s+cr)\b/i.test(fullText) && !pick.isNeg) direction = "credit";
          else {
            direction = Math.abs(pick.x - colX.credit) < Math.abs(pick.x - colX.debit) ? "credit" : "debit";
            if (pick.isNeg) direction = direction === "debit" ? "credit" : "debit";
          }
          if (curBal !== null && prevBal !== null) {
            const expected = direction === "credit" ? prevBal + amount : prevBal - amount;
            balOk = Math.abs(expected - curBal) < 0.05;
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
        if (curBal !== null && prevBal !== null) {
          const expected = direction === "credit" ? prevBal + amount : prevBal - amount;
          balOk = Math.abs(expected - curBal) < 0.05;
        }
      }
      if (curBal !== null) prevBal = curBal;
    }
    if (amount > 0) lastYear = dateVal.slice(0, 4);
    return { date: dateVal, description: lineDesc, amount, direction, bal: curBal, balOk };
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
      const savedInEndSection = inEndSection;
      const savedPrevBal = prevBal;
      for (const boxItems of boxes) {
        if (!boxItems.length) continue;
        boxItems.sort((a, b) => (Math.abs(a.y - b.y) > 3 ? b.y - a.y : a.x - b.x));
        // If a single border box contains multiple date-led rows (e.g. B/F merged with first txn), split by y-line
        const subLinesMap = new Map();
        for (const it of boxItems) {
          const yk = Math.round(it.y / 3) * 3;
          if (!subLinesMap.has(yk)) subLinesMap.set(yk, []);
          subLinesMap.get(yk).push(it);
        }
        const subLines = [...subLinesMap.entries()].sort((a, b) => b[0] - a[0]).map(([, cs]) => cs.sort((a, b) => a.x - b.x));
        const dateLedCount = subLines.filter((cs) => dateRe.test(cs.map((c) => c.str).join(" ").trim())).length;
        const hasBfInBox = boxItems.some((c) => /\bb\/?f\b/i.test(c.str));
        if (hasBfInBox && dateLedCount >= 2) {
          for (const sl of subLines) {
            const sres = parseCellsRow(sl, true);
            if (sres && typeof sres === "object" && sres.amount > 0) txns.push({ ...sres, include: true });
          }
          continue;
        }
        const res = parseCellsRow(boxItems, true);
        if (res && typeof res === "object" && res.amount > 0) {
          txns.push({ ...res, include: true });
        }
      }
      // If border boxes yielded 0 rows (e.g. PDF only drew outer frame lines), fall through to line-based parser
      if (txns.length > startLen) continue;
      colX = savedColX;
      sawHeader = savedSawHeader;
      inEndSection = savedInEndSection;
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
      if (res === "header" || res === "skip" || res === "bf" || res === "end") {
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
  const out = txns.filter((t) => t.amount > 0).map((t) => ({ ...t, description: t.description || "PDF Transaction" }));
  return reconcileReverseChronology(out);
}

/**
 * Statements listed newest-first: the in-order pass compares each row's balance with the NEWER row,
 * so direction / balOk inferred from the balance are wrong. Re-derive them against the next (older) row.
 */
function reconcileReverseChronology(rows) {
  if (rows.length < 2 || !(rows[0].date > rows[rows.length - 1].date)) return rows;
  for (let i = 0; i < rows.length - 1; i++) {
    const cur = rows[i], older = rows[i + 1];
    if (cur.bal == null || older.bal == null) continue;
    if (Math.abs(older.bal + cur.amount - cur.bal) < 0.05) { cur.direction = "credit"; cur.balOk = true; }
    else if (Math.abs(older.bal - cur.amount - cur.bal) < 0.05) { cur.direction = "debit"; cur.balOk = true; }
    else cur.balOk = false;
  }
  rows[rows.length - 1].balOk = null;
  return rows;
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

/**
 * Converts Tesseract.js word bounding boxes (top-down image coordinates) into
 * pdf.js-compatible { x, y, str } items (bottom-up coordinates) with gentle
 * cleanup for common OCR splits in bank statements (split commas/dates, .oo).
 */
export function ocrWordsToPdfItems(words = [], pageHeight = 1000, scale = 1) {
  const s = scale > 0 ? scale : 1;
  const normTok = (raw) => {
    let t = String(raw || "").trim();
    if (!t) return "";
    // Fix common OCR decimal zeros (e.g. 21,500.oo -> 21,500.00)
    t = t.replace(/\.([oO]{2})$/, ".00").replace(/\.(\d)[oO]$/, ".$10").replace(/\.[oO](\d)$/, ".0$1");
    // Fix merged first slash in DD/MM/YYYY (e.g. 01105/2020 -> 01/05/2020)
    const mDate = t.match(/^(\d{2})1(\d{2})\/(\d{4})$/);
    if (mDate) {
      const dd = Number(mDate[1]), mm = Number(mDate[2]);
      if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) t = `${mDate[1]}/${mDate[2]}/${mDate[3]}`;
    }
    return t;
  };

  const mapped = words
    .map((w) => {
      const str = normTok(w?.text);
      const b = w?.bbox;
      if (!str || !b) return null;
      const x = b.x0 / s;
      const x1 = b.x1 / s;
      const y = (pageHeight - (b.y0 + b.y1) / 2) / s;
      return { x, x1, y, str };
    })
    .filter(Boolean)
    .sort((a, b) => (Math.abs(a.y - b.y) > 4 ? b.y - a.y : a.x - b.x));

  const out = [];
  for (const it of mapped) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.y - it.y) <= 4 && it.x - prev.x1 <= 10) {
      const splitNum = /^[\d,]+$/.test(prev.str) && /^[,.]\d/.test(it.str);
      const splitDate = /^\d{2}$/.test(prev.str) && /^\/\d{2}\/\d{4}$/.test(it.str);
      if (splitNum || splitDate) {
        prev.str = normTok(prev.str + it.str);
        prev.x1 = it.x1;
        continue;
      }
    }
    out.push({ x: it.x, x1: it.x1, y: it.y, str: it.str });
  }
  return out.map(({ x, y, str }) => ({ x, y, str }));
}

/**
 * Fuzzy-matches incoming PDF/CSV statement rows against existing unverified
 * `manual` transactions on (account_id, direction, amount ±amountTol, date ±dateTol).
 * Prevents double-imports and enables 1-click "Link & Verify" preserving splits.
 */
export function matchManualTransactions(importRows = [], existingTxns = [], accountId = "", opts = {}) {
  const amountTol = opts.amountTol ?? 1;
  const dateTolDays = opts.dateTolDays ?? 3;
  const dayMs = 86400000;
  const toMs = (iso) => {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  };
  const manualPool = existingTxns.filter(
    (t) => t && t.source === "manual" && (!accountId || t.account_id === accountId)
  );
  const usedManual = new Set();

  const rows = importRows.map((r) => {
    if (r.isDup) return r;
    const rAmt = Number(r.amount || 0);
    const rMs = toMs(r.date);
    if (!rAmt || Number.isNaN(rMs)) return r;

    let best = null;
    let bestScore = Infinity;
    for (const m of manualPool) {
      if (usedManual.has(m.txn_id)) continue;
      if (m.direction && r.direction && m.direction !== r.direction) continue;
      const mAmt = Number(m.amount || 0);
      const aDiff = Math.abs(mAmt - rAmt);
      if (aDiff > amountTol) continue;
      const mMs = toMs(m.date);
      if (Number.isNaN(mMs)) continue;
      const dDiff = Math.abs(mMs - rMs) / dayMs;
      if (dDiff > dateTolDays) continue;
      const score = aDiff * 10 + dDiff;
      if (score < bestScore) {
        bestScore = score;
        best = { m, aDiff, dDiff };
      }
    }
    if (!best) return r;
    usedManual.add(best.m.txn_id);
    return {
      ...r,
      include: false,
      linkManual: true,
      matchedManualTxnId: best.m.txn_id,
      matchedManualDate: best.m.date,
      matchedManualAmount: Number(best.m.amount || 0),
      matchedManualDesc: best.m.raw_description || "",
      matchDeltaDays: Math.round(best.dDiff),
    };
  });

  const unmatchedManualIds = manualPool
    .filter((m) => !usedManual.has(m.txn_id))
    .map((m) => m.txn_id);
  return { rows, unmatchedManualIds };
}
