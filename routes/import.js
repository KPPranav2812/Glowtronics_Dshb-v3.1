/* ============================================================
   DATA IMPORT   →   mounted at /api/import
   POST /preview   read-only check of parsed rows: ids, duplicates, problems
   POST /commit    writes the new rows to MongoDB (needs confirm: "SAVE")
   GET  /history   previous imports
   POST /undo      removes one import batch (needs confirm: "UNDO")
   GET  /status    tells the page whether a save password is required

   The browser parses the Excel/CSV file and sends plain rows:
   { date:"YYYY-MM-DD", invoice, customer, customerId?, product, productId?, qty, amount, voucher, row }
   Optional protection: set IMPORT_KEY in .env and saving / undo then require it.
   ============================================================ */

const express = require("express");
const crypto = require("crypto");
const { getDB } = require("../config/db");
const { sendSuccess, asyncHandler } = require("../config/utils");

const router = express.Router();
const MAX_ROWS = 200000;

const norm = s => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const r2 = n => Math.round(n * 100) / 100;
const fail = (message, status = 400) => Object.assign(new Error(message), { statusCode: status });
const VOUCHERS = ["Domestic Sales", "Export Sales"];

function fiscalOf(date) {                                   // "2025-04-09" → fiscal fields (year starts April)
    const y = +date.slice(0, 4), m = +date.slice(5, 7), fy = m >= 4 ? y : y - 1;
    return { fiscal_year: `${fy}-${String((fy + 1) % 100).padStart(2, "0")}`, fiscal_month: ((m + 8) % 12) + 1, fiscal_quarter_no: Math.floor(((m + 8) % 12) / 3) + 1 };
}

function problem(r) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date || "") || Number.isNaN(Date.parse(r.date + "T00:00:00Z"))) return "invalid date";
    const y = +r.date.slice(0, 4);
    if (y < 1990 || y > 2100) return "date out of range";
    if (!norm(r.customer)) return "missing customer";
    if (!norm(r.product)) return "missing product";
    if (typeof r.qty !== "number" || !Number.isFinite(r.qty)) return "invalid quantity";
    if (typeof r.amount !== "number" || !Number.isFinite(r.amount)) return "invalid amount";
    return null;
}

/** Everything both /preview and /commit need: ids, duplicates, problems, totals. */
async function analyse(rows, withMeta = false) {
    if (!Array.isArray(rows) || !rows.length) throw fail("No rows were received.");
    if (rows.length > MAX_ROWS) throw fail(`Too many rows (${rows.length}). The limit is ${MAX_ROWS}.`);

    const T = getDB().collection("transactions");
    const [pm, cm, am] = await Promise.all([
        T.aggregate([{ $group: { _id: "$item_id", name: { $last: "$product_name" } } }]).toArray(),
        T.aggregate([{ $group: { _id: "$customer_id", name: { $last: "$customer_name" } } }]).toArray(),
        T.aggregate([{ $group: { _id: "$item_id", v: { $last: "$sales_area" } } }]).toArray()
    ]);
    const areaOf = new Map(am.map(x => [x._id, x.v]));
    const known = (list) => {
        const byName = new Map(), nameOf = new Map(); let max = 0;
        for (const x of list) {
            if (x._id == null) continue;
            if (typeof x._id === "number" && x._id > max) max = x._id;
            if (x.name && !byName.has(norm(x.name))) byName.set(norm(x.name), x._id);
            if (x.name) nameOf.set(x._id, x.name);
        }
        return { byName, nameOf, max };
    };
    const P = known(pm), C = known(cm);
    const used = { prod: {}, cust: {} };
    let nextP = P.max + 1, nextC = C.max + 1;

    const resolve = (kind, name, explicit) => {
        const K = kind === "prod" ? P : C, key = norm(name), out = used[kind];
        if (out[key]) return out[key];
        let id = Number.isFinite(explicit) ? explicit : K.byName.get(key), isNew = false;
        if (id == null) { id = kind === "prod" ? nextP++ : nextC++; isNew = true; }
        else if (!K.nameOf.has(id)) isNew = true;
        return (out[key] = { id, name: K.nameOf.get(id) || String(name).trim().replace(/\s+/g, " "), isNew, ...(kind === "prod" ? { area: areaOf.get(id) || "Others" } : {}) });
    };

    const invalid = [], valid = [];
    rows.forEach((r, i) => {
        const why = problem(r || {});
        if (why) invalid.push({ i, row: r && r.row, why }); else valid.push(i);
    });

    // duplicates against what is already stored (same invoice, product, customer, date, qty, amount)
    const dup = new Set();
    if (valid.length) {
        const dates = valid.map(i => rows[i].date).sort();
        const existing = await T.find({ transaction_date: { $gte: new Date(dates[0] + "T00:00:00.000Z"), $lte: new Date(dates[dates.length - 1] + "T23:59:59.999Z") } })
            .project({ _id: 0, invoice_no: 1, item_id: 1, customer_id: 1, transaction_date: 1, quantity: 1, amount: 1 }).toArray();
        const key = (inv, p, c, d, q, a) => [norm(inv), p, c, d, r2(Number(q) || 0), r2(Number(a) || 0)].join("|");
        const have = new Set(existing.map(e => key(e.invoice_no, e.item_id, e.customer_id, new Date(e.transaction_date).toISOString().slice(0, 10), e.quantity, e.amount)));
        for (const i of valid) {
            const r = rows[i], p = resolve("prod", r.product, r.productId), c = resolve("cust", r.customer, r.customerId);
            if (have.has(key(r.invoice, p.id, c.id, r.date, r.qty, r.amount))) dup.add(i);
        }
    }

    const insert = valid.filter(i => !dup.has(i));
    insert.forEach(i => { resolve("prod", rows[i].product, rows[i].productId); resolve("cust", rows[i].customer, rows[i].customerId); });

    const byFy = {};
    let amount = 0, qty = 0, from = null, to = null;
    for (const i of insert) {
        const r = rows[i], fy = fiscalOf(r.date).fiscal_year;
        amount += r.amount; qty += r.qty;
        (byFy[fy] = byFy[fy] || { rows: 0, amount: 0 }).rows++; byFy[fy].amount = r2(byFy[fy].amount + r.amount);
        if (!from || r.date < from) from = r.date;
        if (!to || r.date > to) to = r.date;
    }
    const summary = {
        total: rows.length, valid: valid.length, invalid: invalid.length, duplicates: dup.size, toInsert: insert.length,
        dateFrom: from, dateTo: to, amount: r2(amount), qty: r2(qty), byFy,
        newProducts: Object.values(used.prod).filter(x => x.isNew).length, newCustomers: Object.values(used.cust).filter(x => x.isNew).length
    };

    const out = { summary, prodIds: used.prod, custIds: used.cust, dup: [...dup], invalid: invalid.slice(0, 200), insert };
    if (withMeta && insert.length) {                         // sector / sales area of known customers and products, reused for new lines
        const sm = await T.aggregate([{ $group: { _id: "$customer_id", v: { $last: "$sector" } } }]).toArray();
        out.sector = new Map(sm.map(x => [x._id, x.v])); out.area = areaOf;
    }
    return out;
}

function guard(req) {
    if (process.env.IMPORT_KEY && req.get("x-import-key") !== process.env.IMPORT_KEY) throw fail("Wrong or missing save password.", 401);
}

router.get("/status", (req, res) => sendSuccess(res, { writeProtected: !!process.env.IMPORT_KEY }));

router.post("/preview", asyncHandler(async (req, res) => {
    const { insert, ...rest } = await analyse(req.body.rows);
    sendSuccess(res, rest);
}));

router.post("/commit", asyncHandler(async (req, res) => {
    guard(req);
    if (req.body.confirm !== "SAVE") throw fail("The save was not confirmed.");
    const A = await analyse(req.body.rows, true), rows = req.body.rows;
    if (!A.insert.length) throw fail("Nothing new to save — every row is invalid or already in the database.", 409);

    const db = getDB(), now = new Date();
    const batchId = "imp_" + now.toISOString().replace(/[-:T.Z]/g, "").slice(0, 14) + "_" + crypto.randomBytes(3).toString("hex");
    const file = String(req.body.fileName || "upload").slice(0, 200);

    const docs = A.insert.map(i => {
        const r = rows[i], p = A.prodIds[norm(r.product)], c = A.custIds[norm(r.customer)];
        const voucher = VOUCHERS.includes(r.voucher) ? r.voucher : "Domestic Sales";
        return {
            transaction_date: new Date(r.date + "T00:00:00.000Z"), ...fiscalOf(r.date),
            voucher_type: voucher, is_domestic: voucher === "Domestic Sales", is_export: voucher === "Export Sales", sales_type: "Product",
            sales_area: A.area.get(p.id) || "Others", sector: A.sector.get(c.id) || "Others",
            customer_id: c.id, customer_name: c.name, item_id: p.id, product_name: p.name,
            amount: r2(r.amount), quantity: r.qty, invoice_no: r.invoice == null ? "" : String(r.invoice).trim(),
            import_batch: batchId, imported_at: now, source_file: file
        };
    });
    for (let k = 0; k < docs.length; k += 1000) await db.collection("transactions").insertMany(docs.slice(k, k + 1000), { ordered: false });
    await db.collection("imports").insertOne({ batch_id: batchId, file_name: file, imported_at: now, rows_inserted: docs.length, ...A.summary, byFy: undefined });
    try { require("./analytics")._bust(); } catch { /* cache only */ }
    sendSuccess(res, { batchId, inserted: docs.length, summary: A.summary }, 201);
}));

router.get("/history", asyncHandler(async (req, res) => {
    const list = await getDB().collection("imports").find({}).sort({ imported_at: -1 }).limit(20).toArray();
    sendSuccess(res, list.map(b => ({ batchId: b.batch_id, fileName: b.file_name, importedAt: b.imported_at, rows: b.rows_inserted, dateFrom: b.dateFrom, dateTo: b.dateTo, undone: !!b.undone_at })));
}));

router.post("/undo", asyncHandler(async (req, res) => {
    guard(req);
    if (req.body.confirm !== "UNDO") throw fail("The undo was not confirmed.");
    const db = getDB(), b = await db.collection("imports").findOne({ batch_id: req.body.batchId });
    if (!b) throw fail("Import not found.", 404);
    if (b.undone_at) throw fail("This import was already undone.", 409);
    const r = await db.collection("transactions").deleteMany({ import_batch: b.batch_id });
    await db.collection("imports").updateOne({ batch_id: b.batch_id }, { $set: { undone_at: new Date() } });
    try { require("./analytics")._bust(); } catch { /* cache only */ }
    sendSuccess(res, { deleted: r.deletedCount });
}));

router._helpers = { norm, fiscalOf, problem };
module.exports = router;
