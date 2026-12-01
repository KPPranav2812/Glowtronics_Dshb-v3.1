/* ════════════════════════════════════════════════════════════
   ADD NEW DATA
   Drop an Excel / CSV file → columns are matched automatically →
   the server checks it (ids, duplicates, problems) → a PREVIEW
   dashboard opens (old + new, or new only) → saving needs two
   confirmations and then old + new becomes the saved baseline.
════════════════════════════════════════════════════════════ */
(() => {
    "use strict";
    const $ = id => document.getElementById(id), esc = Viz.esc;
    const nf = v => Number(v || 0).toLocaleString("en-IN");

    /* the columns we need, and the header names that usually mean them */
    const FIELDS = [
        { k: "date", label: "Date", req: 1, pats: [[/^(invoice|bill|voucher|document|doc|transaction|txn|posting|sales)?\s*date$/i, 10], [/date/i, 6]] },
        { k: "customer", label: "Customer", req: 1, not: /(\bid|code|\bno\.?)$/i, pats: [[/^(customer|party|client|buyer)(\s*name)?$/i, 10], [/customer|party|client|buyer|consignee|ledger/i, 5]] },
        { k: "product", label: "Product", req: 1, not: /(\bid|code|\bno\.?)$/i, pats: [[/^(product|item|material|part)(\s*(name|description|desc))?$/i, 10], [/product|item|material|description|particulars|part\b/i, 5]] },
        { k: "qty", label: "Quantity", req: 1, pats: [[/^(qty|quantity|units|nos|pcs|billed qty|invoice qty)$/i, 10], [/qty|quantit|units|pcs|\bnos\b/i, 6]] },
        { k: "amount", label: "Amount (INR)", req: 1, pats: [[/^(amount|net amount|taxable (value|amount)|sales (value|amount)|invoice (value|amount)|value|basic amount|total amount)$/i, 10], [/amount|value|sales|revenue|taxable/i, 5]] },
        { k: "type", label: "Sales type (Domestic / Export)", pats: [[/^(sales|voucher|invoice)\s*type$/i, 10], [/type|domestic|export|market/i, 4]] },
        { k: "invoice", label: "Invoice no.", pats: [[/^(invoice|inv|bill|voucher|document|doc)\s*(no|number|#|num)\.?$/i, 10], [/invoice|voucher no|bill no|doc no/i, 6]] },
        { k: "customerId", label: "Customer ID", pats: [[/(customer|party|client).*(\bid|code)$/i, 10]] },
        { k: "productId", label: "Product ID", pats: [[/(product|item|part|material).*(\bid|code)$/i, 10]] }
    ];
    const S = { reset() { Object.assign(S, { name: "", wb: null, sheets: [], sheet: "", grid: [], headerRow: 0, headers: [], body: [], map: {}, dayFirst: true, defVoucher: "Domestic Sales", analysis: null, rows: [], mode: "merged", preview: null, protectedWrite: null, busy: false }); } };
    S.reset();

    /* ───────────── reading files ───────────── */
    function parseCSV(text, delim) {
        text = text.replace(/^\uFEFF/, "");
        if (!delim) { const first = text.split(/\r?\n/, 1)[0]; delim = [",", ";", "\t", "|"].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0]; }
        const rows = []; let row = [], cell = "", q = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
            else if (ch === '"') q = true;
            else if (ch === delim) { row.push(cell); cell = ""; }
            else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some(c => c !== "")) rows.push(row); row = []; }
            else cell += ch;
        }
        row.push(cell); if (row.some(c => c !== "")) rows.push(row);
        return rows;
    }
    const sheetGrid = (wb, n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "", blankrows: false });

    function ensureXLSX() {                                   // loaded only when an Excel file is dropped, so it can never delay the dashboard
        if (window.XLSX) return Promise.resolve();
        return new Promise((ok, no) => {
            const sc = document.createElement("script");
            sc.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"; sc.onload = ok;
            sc.onerror = () => no(new Error("The Excel reader could not be loaded (are you offline?). Save the file as CSV and drop it again."));
            document.head.appendChild(sc);
        });
    }

    async function readFile(file) {
        const ext = file.name.split(".").pop().toLowerCase();
        if (["csv", "tsv", "txt"].includes(ext)) { S.grid = parseCSV(await file.text(), ext === "tsv" ? "\t" : null); }
        else if (["xlsx", "xls"].includes(ext)) {
            await ensureXLSX();
            S.wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
            const grids = Object.fromEntries(S.wb.SheetNames.map(n => [n, sheetGrid(S.wb, n)]));
            S.sheets = S.wb.SheetNames.filter(n => grids[n].length > 1);
            if (!S.sheets.length) throw new Error("I could not find any data in this workbook.");
            S.sheet = S.sheets.map(n => [n, headerScore(grids[n]).score]).sort((a, b) => b[1] - a[1])[0][0];   // the sheet that looks most like sales data
            S.grid = grids[S.sheet];
        } else throw new Error("Please drop an Excel (.xlsx, .xls) or CSV file.");
        if (S.grid.length < 2) throw new Error("I could not find any data rows in this file.");
        prepare();
    }

    /** find the header row, name the columns, guess which column is which */
    function headerScore(grid) {
        let best = 0, score = -1;
        for (let r = 0; r < Math.min(grid.length, 20); r++) {
            const cells = grid[r].map(c => String(c ?? "").trim()).filter(Boolean);
            if (cells.length < 2) continue;
            const hits = grid[r].reduce((s, c) => s + (FIELDS.some(f => f.pats.some(([re]) => re.test(String(c).trim()))) ? 1 : 0), 0);
            if (hits * 10 + cells.length > score) { score = hits * 10 + cells.length; best = r; }
        }
        return { best, score };
    }
    function prepare() {
        const best = headerScore(S.grid).best;
        S.headerRow = best;
        const seen = {};
        S.headers = S.grid[best].map((c, i) => { let h = String(c ?? "").trim() || `Column ${i + 1}`; seen[h] = (seen[h] || 0) + 1; return seen[h] > 1 ? `${h} (${seen[h]})` : h; });
        S.body = S.grid.slice(best + 1);
        const cand = [];
        FIELDS.forEach(f => S.headers.forEach((h, i) => { if (f.not && f.not.test(h)) return; let s = 0; f.pats.forEach(([re, sc]) => { if (re.test(h)) s = Math.max(s, sc); }); if (s) cand.push({ k: f.k, i, s }); }));
        cand.sort((a, b) => b.s - a.s);
        S.map = {}; const used = new Set();
        for (const c of cand) { if (S.map[c.k] != null || used.has(c.i)) continue; S.map[c.k] = c.i; used.add(c.i); }
    }

    /* ───────────── turning cells into clean values ───────────── */
    const pad = n => String(n).padStart(2, "0");
    function iso(y, m, d) {
        if (!(m >= 1 && m <= 12 && d >= 1 && y >= 1900 && y <= 2200)) return null;
        return d > new Date(Date.UTC(y, m, 0)).getUTCDate() ? null : `${y}-${pad(m)}-${pad(d)}`;
    }
    const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    function parseDate(v, dayFirst) {
        if (v instanceof Date) { const d = new Date(v.getTime() + 12 * 36e5); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); }
        if (typeof v === "number") { if (v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); } return null; }
        const s = String(v ?? "").trim(); let m;
        if (!s) return null;
        if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
        if ((m = s.match(/^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/. ,]+(\d{2,4})/))) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; return mo ? iso(+m[3] < 100 ? 2000 + +m[3] : +m[3], mo, +m[1]) : null; }
        if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
            let a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000;
            let d = dayFirst ? a : b, mo = dayFirst ? b : a;
            if (mo > 12 && d <= 12) [d, mo] = [mo, d];
            return iso(y, mo, d);
        }
        return null;
    }
    function parseNum(v) {
        if (typeof v === "number") return Number.isFinite(v) ? v : null;
        let s = String(v ?? "").trim(); if (!s) return null;
        const neg = /^\(.*\)$/.test(s) || /^-/.test(s);
        s = s.replace(/[()₹$€£,\s]|INR|Rs\.?/gi, "").replace(/^-/, "");
        const n = Number(s);
        return Number.isFinite(n) ? (neg ? -n : n) : null;
    }
    const idOf = v => { const n = parseNum(v); return n != null && Number.isInteger(n) ? n : null; };
    function voucherOf(v) {
        if (S.map.type == null) return S.defVoucher;
        const s = String(v ?? "").toLowerCase();
        return /export/.test(s) ? "Export Sales" : /domestic|local|home|india/.test(s) ? "Domestic Sales" : S.defVoucher;
    }
    function buildRows() {
        const m = S.map, out = [];
        S.body.forEach((cells, bi) => {
            if (cells.every(c => String(c ?? "").trim() === "")) return;
            const g = k => (m[k] == null ? "" : cells[m[k]]);
            out.push({
                row: S.headerRow + bi + 2, date: parseDate(g("date"), S.dayFirst), invoice: String(g("invoice") ?? "").trim(),
                customer: String(g("customer") ?? "").trim(), customerId: m.customerId == null ? null : idOf(g("customerId")),
                product: String(g("product") ?? "").trim(), productId: m.productId == null ? null : idOf(g("productId")),
                qty: parseNum(g("qty")), amount: parseNum(g("amount")), voucher: voucherOf(g("type"))
            });
        });
        return out;
    }
    const sample = i => { for (const r of S.body.slice(0, 300)) { const v = r[i]; if (String(v ?? "").trim() !== "") return v; } return ""; };
    const show = v => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

    /* ───────────── modal plumbing ───────────── */
    const box = () => $("modalBox");
    function open(html) { box().innerHTML = html; $("modal").classList.remove("hidden"); }
    function close() { if (S.busy) return; $("modal").classList.add("hidden"); box().innerHTML = ""; }
    const err = m => `<div class="err" role="alert">${esc(m)}</div>`;
    function setErr(m) { const e = box().querySelector(".err"); if (e) e.remove(); box().insertAdjacentHTML("beforeend", err(m)); }

    /* ───────────── step 1: check the columns ───────────── */
    function stepColumns(msg) {
        const missing = FIELDS.filter(f => f.req && S.map[f.k] == null).map(f => f.label);
        const opts = k => `<option value="">— not in my file —</option>` + S.headers.map((h, i) => `<option value="${i}"${S.map[k] === i ? " selected" : ""}>${esc(h)}</option>`).join("");
        const rowsHtml = FIELDS.map(f => {
            const i = S.map[f.k], v = i == null ? "" : sample(i);
            const extra = f.k === "date" && i != null ? (() => { const d = parseDate(v, S.dayFirst); return d ? ` → <b>${d}</b>` : ` → <b class="req">not a date</b>`; })() : "";
            return `<tr><td>${esc(f.label)}${f.req ? ' <span class="req">*</span>' : ""}</td><td><select data-map="${f.k}">${opts(f.k)}</select></td><td class="smp">${i == null ? "" : esc(show(v)) + extra}</td></tr>`;
        }).join("");
        open(`
          <h2>Add new sales data</h2>
          <p class="sub"><b>${esc(S.name)}</b> · ${nf(S.body.length)} rows${S.sheets.length > 1 ? ` · sheet <select data-sheet>${S.sheets.map(n => `<option${n === S.sheet ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>` : ""}<br>
          I matched your columns automatically — please check them. <span class="req">*</span> = required.</p>
          <table class="map-t">${rowsHtml}</table>
          <div class="opts">
            <label>Dates are <select data-dayfirst><option value="1"${S.dayFirst ? " selected" : ""}>day first (31/03/2025)</option><option value="0"${S.dayFirst ? "" : " selected"}>month first (03/31/2025)</option></select></label>
            ${S.map.type == null ? `<label>All rows are <select data-defv><option${S.defVoucher === "Domestic Sales" ? " selected" : ""} value="Domestic Sales">Domestic</option><option${S.defVoucher === "Export Sales" ? " selected" : ""} value="Export Sales">Export</option></select> sales</label>` : ""}
          </div>
          ${missing.length ? `<div class="note">Still needed: <b>${esc(missing.join(", "))}</b></div>` : ""}
          ${msg ? err(msg) : ""}
          <div class="foot-btns"><button class="btn" data-a="cancel">Cancel</button><button class="btn primary" data-a="check"${missing.length ? " disabled" : ""}>Check data →</button></div>`);
    }

    /* ───────────── step 2: what the server found ───────────── */
    async function check() {
        S.busy = true; const b = box().querySelector('[data-a="check"]'); b.disabled = true; b.textContent = "Checking…";
        try {
            S.rows = buildRows();
            if (!S.rows.length) throw new Error("No data rows were found under the header row.");
            S.analysis = await Data.post("/import/preview", { rows: S.rows, fileName: S.name });
            S.busy = false; stepSummary();
        } catch (e) { S.busy = false; stepColumns(e.message); }
    }
    const dmy = d => (d ? d.split("-").reverse().join("/") : "–");
    function stepSummary() {
        const A = S.analysis, s = A.summary, none = s.toInsert === 0;
        const probs = A.invalid.slice(0, 8).map(x => `<li>Row ${x.row ?? x.i + 1}: ${esc(x.why)}</li>`).join("");
        open(`
          <h2>${none ? "Nothing new to add" : "Ready to preview"}</h2>
          <p class="sub"><b>${esc(S.name)}</b></p>
          <div class="stats">
            <div class="stat"><span>Rows in file</span><b>${nf(s.total)}</b></div>
            <div class="stat good"><span>New rows to add</span><b>${nf(s.toInsert)}</b></div>
            <div class="stat ${s.duplicates ? "warn" : ""}"><span>Already in database (skipped)</span><b>${nf(s.duplicates)}</b></div>
            <div class="stat ${s.invalid ? "bad" : ""}"><span>Problems (skipped)</span><b>${nf(s.invalid)}</b></div>
            <div class="stat"><span>Dates</span><b style="font-size:16px">${dmy(s.dateFrom)} → ${dmy(s.dateTo)}</b></div>
            <div class="stat"><span>Sales (INR Lakhs) · Qty (K)</span><b style="font-size:16px">${Data.fmtL(s.amount)} · ${Data.fmtK(s.qty)}</b></div>
          </div>
          ${s.newProducts || s.newCustomers ? `<div class="note">This file introduces <b>${s.newProducts}</b> new product(s) and <b>${s.newCustomers}</b> new customer(s) — they will be tagged “new” in the lists.</div>` : ""}
          ${s.invalid ? `<div class="note"><b>Skipped because of problems</b> (fix them in the file and drop it again if they matter):<ul class="plain">${probs}${s.invalid > 8 ? `<li>…and ${nf(s.invalid - 8)} more</li>` : ""}</ul></div>` : ""}
          ${none ? "" : `<div class="opts"><b>Show in the dashboard:</b>
            <div class="seg" id="mdSeg"><button data-md="merged" class="${S.mode === "merged" ? "on" : ""}">Old + New data</button><button data-md="new" class="${S.mode === "new" ? "on" : ""}">New data only</button></div></div>
            <p class="sub" style="margin-top:8px">This only opens a <b>preview</b>. Nothing is saved until you confirm twice.</p>`}
          <div class="foot-btns"><button class="btn" data-a="back">← Back</button><button class="btn" data-a="cancel">Cancel</button>${none ? "" : `<button class="btn primary" data-a="preview">Open preview dashboard</button>`}</div>`);
    }

    /* ───────────── preview mode ───────────── */
    const key = t => t.trim().replace(/\s+/g, " ").toLowerCase();
    function previewRows() {
        const A = S.analysis, skip = new Set([...A.dup, ...A.invalid.map(x => x.i)]);
        const out = [];
        S.rows.forEach((r, i) => {
            if (skip.has(i)) return;
            const p = A.prodIds[key(r.product)], c = A.custIds[key(r.customer)];
            out.push({ y: +r.date.slice(0, 4), m: +r.date.slice(5, 7), pid: p.id, pname: p.name, cid: c.id, cname: c.name, area: p.area || "Others", qty: r.qty, amt: r.amount, voucher: r.voucher });
        });
        return out;
    }
    function bar() {
        const P = S.preview, el = $("previewBar");
        if (!P) { el.classList.add("hidden"); el.innerHTML = ""; return; }
        const s = S.analysis.summary;
        el.classList.remove("hidden");
        el.innerHTML = `<div class="pbar-in"><span class="ptag">PREVIEW — not saved</span><span class="pfile">${esc(S.name)}</span>
          <span class="psum">${nf(s.toInsert)} new rows · ${dmy(s.dateFrom)} → ${dmy(s.dateTo)}${s.duplicates ? ` · ${nf(s.duplicates)} duplicates skipped` : ""}</span>
          <div class="seg" id="pMode"><button data-pm="merged" class="${P.mode === "merged" ? "on" : ""}">Old + New</button><button data-pm="new" class="${P.mode === "new" ? "on" : ""}">New data only</button></div>
          <span class="sp"></span><button class="btn" data-a="discard">Discard preview</button><button class="btn primary" data-a="save1">Save to database…</button></div>`;
    }
    async function openPreview() {
        const fys = Object.keys(S.analysis.summary.byFy).map(f => +f.slice(0, 4));
        S.preview = { rows: previewRows(), mode: S.mode };
        Data.setPreview(S.preview);
        document.body.classList.add("is-preview");
        Dash.addYears(fys);
        close(); bar(); await Dash.reload();
        window.scrollTo({ top: 0 });
    }
    async function leavePreview(fresh) {
        S.preview = null; Data.setPreview(null);
        document.body.classList.remove("is-preview"); bar();
        if (fresh) await Dash.fresh(); else await Dash.reload();
    }

    /* ───────────── saving: two confirmations ───────────── */
    async function needsPassword() {
        if (S.protectedWrite == null) { try { S.protectedWrite = (await Data.get("/import/status")).writeProtected; } catch { S.protectedWrite = false; } }
        return S.protectedWrite;
    }
    function save1() {
        const s = S.analysis.summary;
        open(`
          <h2>Save to the database — step 1 of 2</h2>
          <p class="sub">Please review what will be saved permanently.</p>
          <div class="stats">
            <div class="stat good"><span>Rows that will be added</span><b>${nf(s.toInsert)}</b></div>
            <div class="stat"><span>Dates</span><b style="font-size:16px">${dmy(s.dateFrom)} → ${dmy(s.dateTo)}</b></div>
            <div class="stat"><span>Sales (INR Lakhs)</span><b>${Data.fmtL(s.amount)}</b></div>
          </div>
          <div class="note">After saving, <b>old + new becomes the saved data</b> (the baseline for your next file).
            ${s.duplicates ? `<br>${nf(s.duplicates)} row(s) already in the database will <b>not</b> be added again.` : ""}
            ${s.newProducts || s.newCustomers ? `<br>${s.newProducts} new product(s) and ${s.newCustomers} new customer(s) will be created.` : ""}</div>
          <div class="foot-btns"><button class="btn" data-a="cancel">Cancel</button><button class="btn primary" data-a="save2">Continue →</button></div>`);
    }
    async function save2() {
        const prot = await needsPassword();
        open(`
          <h2>Save to the database — step 2 of 2</h2>
          <p class="sub"><b>Final confirmation.</b> This writes ${nf(S.analysis.summary.toInsert)} rows to your live database.</p>
          <div class="opts"><label>Type <b>SAVE</b> to confirm <input type="text" id="cfWord" autocomplete="off" style="width:110px"></label>
          ${prot ? `<label>Save password <input type="password" id="cfKey" autocomplete="off" style="width:170px"></label>` : ""}</div>
          <div class="foot-btns"><button class="btn" data-a="save1">← Back</button><button class="btn danger" data-a="commit" disabled>Save permanently</button></div>`);
        $("cfWord").focus();
    }
    async function commit() {
        S.busy = true; const b = box().querySelector('[data-a="commit"]'); b.disabled = true; b.textContent = "Saving…";
        try {
            const k = $("cfKey") ? $("cfKey").value : "";
            const r = await Data.post("/import/commit", { rows: S.rows, fileName: S.name, confirm: "SAVE" }, k ? { "x-import-key": k } : {});
            S.busy = false; S.batch = r;
            await leavePreview(true);
            stepDone(r);
        } catch (e) { S.busy = false; await save2(); setErr(e.message); }
    }
    function stepDone(r) {
        open(`
          <h2>Saved ✓</h2>
          <p class="sub"><b>${nf(r.inserted)}</b> rows were added. Your old + new data is now the saved baseline, and the dashboard shows it.</p>
          <div class="note">Import reference: <b>${esc(r.batchId)}</b>. If this was a mistake you can undo this import.</div>
          <div class="foot-btns"><button class="btn" data-a="undo1">Undo this import…</button><button class="btn primary" data-a="cancel">Done</button></div>`);
    }

    /* ───────────── history + undo ───────────── */
    async function history() {
        open(`<h2>Import history</h2><p class="sub">Loading…</p>`);
        try {
            const [list, prot] = await Promise.all([Data.get("/import/history"), needsPassword()]);
            open(`<h2>Import history</h2><p class="sub">Every file saved through this page. Undo removes exactly the rows that import added.</p>
              ${list.length ? `<table class="hist"><thead><tr><th>When</th><th>File</th><th>Rows</th><th>Dates</th><th></th></tr></thead><tbody>${list.map(b =>
                `<tr><td>${esc(new Date(b.importedAt).toLocaleString("en-IN"))}</td><td>${esc(b.fileName)}</td><td>${nf(b.rows)}</td><td>${dmy(b.dateFrom)} → ${dmy(b.dateTo)}</td>
                 <td>${b.undone ? "undone" : `<button class="link" data-a="undoH" data-id="${esc(b.batchId)}">Undo…</button>`}</td></tr>`).join("")}</tbody></table>` : `<p class="note">No imports yet.</p>`}
              ${prot ? `<div class="opts"><label>Save password <input type="password" id="cfKey" autocomplete="off" style="width:170px"></label></div>` : ""}
              <div class="foot-btns"><button class="btn primary" data-a="cancel">Close</button></div>`);
        } catch (e) { open(`<h2>Import history</h2>${err(e.message)}<div class="foot-btns"><button class="btn primary" data-a="cancel">Close</button></div>`); }
    }
    function undoAsk(batchId, fromHistory) {
        open(`<h2>Undo this import?</h2><p class="sub">All rows added by <b>${esc(batchId)}</b> will be removed from the database.</p>
          <div class="opts"><label>Type <b>UNDO</b> to confirm <input type="text" id="cfWord" autocomplete="off" style="width:110px"></label>
          ${S.protectedWrite ? `<label>Save password <input type="password" id="cfKey" autocomplete="off" style="width:170px"></label>` : ""}</div>
          <div class="foot-btns"><button class="btn" data-a="${fromHistory ? "hist" : "cancel"}">Back</button><button class="btn danger" data-a="undo2" data-id="${esc(batchId)}" disabled>Undo import</button></div>`);
        $("cfWord").focus();
    }
    async function undo(batchId) {
        S.busy = true; const b = box().querySelector('[data-a="undo2"]'); b.disabled = true; b.textContent = "Removing…";
        try {
            const k = $("cfKey") ? $("cfKey").value : "";
            const r = await Data.post("/import/undo", { batchId, confirm: "UNDO" }, k ? { "x-import-key": k } : {});
            S.busy = false; await Dash.fresh();
            open(`<h2>Import undone</h2><p class="sub">${nf(r.deleted)} rows were removed. The dashboard shows the data as it was before.</p><div class="foot-btns"><button class="btn primary" data-a="cancel">Done</button></div>`);
        } catch (e) { S.busy = false; undoAsk(batchId, false); setErr(e.message); }
    }

    /* ───────────── entry points ───────────── */
    async function start(file) {
        S.reset(); S.name = file.name;
        open(`<h2>Reading ${esc(file.name)}…</h2>`);
        try { await readFile(file); stepColumns(); }
        catch (e) { open(`<h2>Could not read the file</h2>${err(e.message)}<div class="foot-btns"><button class="btn primary" data-a="cancel">Close</button></div>`); }
    }
    const keep = () => { const p = S.preview; S.reset(); S.preview = p; };   // not used for resets while previewing

    document.addEventListener("click", async e => {
        const t = e.target;
        if (t.closest("#dropZone")) { $("fileIn").click(); return; }
        if (t.closest("#histBtn")) { history(); return; }
        const pm = t.closest("[data-pm]");
        if (pm && S.preview) { S.preview.mode = pm.dataset.pm; Data.setPreview({ ...S.preview }); bar(); await Dash.reload(); return; }
        const md = t.closest("[data-md]");
        if (md) { S.mode = md.dataset.md; box().querySelectorAll("[data-md]").forEach(b => b.classList.toggle("on", b === md)); return; }
        const a = t.closest("[data-a]");
        if (!a || a.disabled) return;
        switch (a.dataset.a) {
            case "cancel": close(); break;
            case "check": check(); break;
            case "back": stepColumns(); break;
            case "preview": openPreview(); break;
            case "discard": await leavePreview(false); toast("Preview discarded — nothing was saved."); break;
            case "save1": save1(); break;
            case "save2": save2(); break;
            case "commit": commit(); break;
            case "undo1": undoAsk(S.batch.batchId, false); break;
            case "undoH": undoAsk(a.dataset.id, true); break;
            case "undo2": undo(a.dataset.id); break;
            case "hist": history(); break;
        }
    });
    document.addEventListener("change", e => {
        const t = e.target;
        if (t.matches("[data-map]")) { S.map[t.dataset.map] = t.value === "" ? null : +t.value; stepColumns(); }
        else if (t.matches("[data-sheet]")) { S.sheet = t.value; S.grid = sheetGrid(S.wb, S.sheet); prepare(); stepColumns(); }
        else if (t.matches("[data-dayfirst]")) { S.dayFirst = t.value === "1"; stepColumns(); }
        else if (t.matches("[data-defv]")) { S.defVoucher = t.value; }
        else if (t.id === "fileIn" && t.files[0]) { start(t.files[0]); t.value = ""; }
    });
    document.addEventListener("input", e => {
        const t = e.target;
        if (t.id !== "cfWord") return;
        const b = box().querySelector('[data-a="commit"], [data-a="undo2"]');
        if (b) b.disabled = t.value.trim() !== (b.dataset.a === "commit" ? "SAVE" : "UNDO");
    });
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && !$("modal").classList.contains("hidden")) close();
        if ((e.key === "Enter" || e.key === " ") && e.target.id === "dropZone") { e.preventDefault(); $("fileIn").click(); }
    });
    window.addEventListener("keydown", e => { if (!$("modal").classList.contains("hidden") && /^[123t/]$/i.test(e.key) && !/^(INPUT|SELECT)$/.test(e.target.tagName)) e.stopImmediatePropagation(); }, true);

    /* drag and drop anywhere on the page */
    let depth = 0;
    const hasFiles = e => [...((e.dataTransfer && e.dataTransfer.types) || [])].includes("Files");
    window.addEventListener("dragenter", e => { if (hasFiles(e)) { depth++; $("dropOverlay").classList.remove("hidden"); } });
    window.addEventListener("dragover", e => { if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener("dragleave", e => { if (hasFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) $("dropOverlay").classList.add("hidden"); } });
    window.addEventListener("drop", e => {
        if (!hasFiles(e)) return;
        e.preventDefault(); depth = 0; $("dropOverlay").classList.add("hidden");
        if (e.dataTransfer.files[0]) start(e.dataTransfer.files[0]);
    });

    function toast(m) { const t = $("toast"); t.textContent = m; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); }
    window.Importer = { start, _parse: { parseDate, parseNum, parseCSV } };
})();
