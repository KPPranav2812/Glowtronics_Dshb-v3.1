/* ============================================================
   ADVANCED ANALYTICS ROUTES   →   mounted at /api/analytics
   GET /products          every product with dense monthly series (ABC-XYZ, Pareto, demand)
   GET /customers         every customer with dense monthly series (RFM, tiers, Pareto)
   GET /drill/:type/:id   one product / customer, split into tabs worth of data
   GET /transactions      raw rows for CSV export (supports item_id / customer_id)
   All endpoints accept the same filters as the rest of the API.
   ============================================================ */

const express = require("express");
const { getDB } = require("../config/db");
const { buildMatch, parsePositiveInt, sendSuccess, asyncHandler } = require("../config/utils");

const router = express.Router();
const col = () => getDB().collection("transactions");

/* $toDate makes this work whether transaction_date is a Date or an ISO string */
const MONTH = {
    y: { $year: { $toDate: "$transaction_date" } },
    m: { $month: { $toDate: "$transaction_date" } }
};
const QTY = { $ifNull: ["$quantity", 0] };

const pad = n => String(n).padStart(2, "0");
const mkey = (y, m) => `${y}-${pad(m)}`;
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const iso = d => (d ? new Date(d).toISOString().slice(0, 10) : null);

/** contiguous list of "YYYY-MM" keys covering every [year, month] pair */
function monthSpan(pairs) {
    let lo = Infinity, hi = -Infinity;
    for (const [y, m] of pairs) {
        const v = y * 12 + m - 1;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
    }
    const out = [];
    for (let v = lo; v <= hi; v++) out.push(mkey(Math.floor(v / 12), (v % 12) + 1));
    return out;
}

/** coefficient of variation (population) — null when there is no positive demand */
function cvOf(arr) {
    const n = arr.length;
    if (!n) return null;
    const mean = arr.reduce((a, b) => a + b, 0) / n;
    if (mean <= 0) return null;
    const sd = Math.sqrt(arr.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
    return sd / mean;
}

/* ------------------------------------------------------------
   Shared roll-up: one row per entity with a dense monthly series
   ------------------------------------------------------------ */
async function rollup(match, kind) {
    const isP = kind === "product";
    const rows = await col().aggregate([
        { $match: match },
        { $group: {
            _id: { id: isP ? "$item_id" : "$customer_id", ...MONTH },
            name: { $first: isP ? "$product_name" : "$customer_name" },
            sales: { $sum: "$amount" },
            qty: { $sum: QTY },
            tx: { $sum: 1 },
            invoices: { $addToSet: "$invoice_no" },
            others: { $addToSet: isP ? "$customer_id" : "$item_id" },
            first: { $min: "$transaction_date" },
            last: { $max: "$transaction_date" }
        } }
    ], { allowDiskUse: true }).toArray();

    const valid = rows.filter(r => r._id.id != null && r._id.y != null && r._id.m != null);
    const months = monthSpan(valid.map(r => [r._id.y, r._id.m]));
    const idx = new Map(months.map((k, i) => [k, i]));
    const by = new Map();
    let asOf = null;

    for (const r of valid) {
        let e = by.get(r._id.id);
        if (!e) {
            e = {
                id: r._id.id, name: r.name, sales: 0, qty: 0, tx: 0,
                inv: new Set(), oth: new Set(), first: null, last: null,
                ms: new Array(months.length).fill(0), mq: new Array(months.length).fill(0)
            };
            by.set(r._id.id, e);
        }
        const i = idx.get(mkey(r._id.y, r._id.m));
        e.sales += r.sales; e.qty += r.qty; e.tx += r.tx;
        e.ms[i] += r.sales; e.mq[i] += r.qty;
        r.invoices.forEach(v => e.inv.add(v));
        r.others.forEach(v => e.oth.add(v));
        if (r.first && (!e.first || r.first < e.first)) e.first = r.first;
        if (r.last && (!e.last || r.last > e.last)) e.last = r.last;
        if (r.last && (!asOf || r.last > asOf)) asOf = r.last;
    }

    const items = [...by.values()].map(e => {
        const base = {
            sales: r2(e.sales),
            quantity: r2(e.qty),
            transactions: e.tx,
            invoiceCount: e.inv.size,
            activeMonths: e.ms.reduce((n, v, i) => n + (v !== 0 || e.mq[i] !== 0 ? 1 : 0), 0),
            firstDate: iso(e.first),
            lastDate: iso(e.last),
            cvSales: cvOf(e.ms),
            cvQty: cvOf(e.mq),
            monthlySales: e.ms.map(r2),
            monthlyQty: e.mq.map(r2)
        };
        return isP
            ? { itemId: e.id, productName: e.name || `Item ${e.id}`, customerCount: e.oth.size,
                avgPrice: e.qty > 0 ? r2(e.sales / e.qty) : null, ...base }
            : { customerId: e.id, customerName: e.name || `Customer ${e.id}`, productCount: e.oth.size,
                aov: e.inv.size ? r2(e.sales / e.inv.size) : 0, ...base };
    }).sort((a, b) => b.sales - a.sales);

    return { months, asOf: iso(asOf), items };
}

router.get("/products", asyncHandler(async (req, res) => {
    const { months, asOf, items } = await rollup(buildMatch(req.query), "product");
    sendSuccess(res, { months, asOf, products: items });
}));

router.get("/customers", asyncHandler(async (req, res) => {
    const { months, asOf, items } = await rollup(buildMatch(req.query), "customer");
    sendSuccess(res, { months, asOf, customers: items });
}));

/* ------------------------------------------------------------
   Drill-down for one product or customer
   ------------------------------------------------------------ */
router.get("/drill/:type/:id", asyncHandler(async (req, res) => {
    const { type } = req.params;
    const id = Number(req.params.id);

    if (!["product", "customer"].includes(type) || !Number.isFinite(id)) {
        const err = new Error("Invalid drill-down target");
        err.statusCode = 400;
        throw err;
    }

    const isP = type === "product";
    const limit = parsePositiveInt(req.query.limit, 50, 500);
    const q = { ...req.query };
    delete q.limit; delete q.item_id; delete q.customer_id;

    const match = buildMatch({ ...q, [isP ? "item_id" : "customer_id"]: String(id) });
    const scope = buildMatch(q);
    const C = col();

    const relId = isP ? "$customer_id" : "$item_id";
    const relName = isP ? "$customer_name" : "$product_name";
    const split = field => C.aggregate([
        { $match: match },
        { $group: { _id: { $ifNull: [field, "Unknown"] }, sales: { $sum: "$amount" }, qty: { $sum: QTY } } },
        { $sort: { sales: -1 } }
    ]).toArray();

    const [sumRows, monthRows, related, sectors, areas, types, vouchers, scopeRows, latest] = await Promise.all([
        C.aggregate([
            { $match: match },
            { $addFields: { _rate: { $cond: [{ $gt: [QTY, 0] }, { $divide: ["$amount", "$quantity"] }, null] } } },
            { $group: {
                _id: null,
                name: { $first: isP ? "$product_name" : "$customer_name" },
                sales: { $sum: "$amount" }, qty: { $sum: QTY }, tx: { $sum: 1 },
                invoices: { $addToSet: "$invoice_no" },
                rel: { $addToSet: relId },
                first: { $min: "$transaction_date" }, last: { $max: "$transaction_date" },
                minRate: { $min: "$_rate" }, maxRate: { $max: "$_rate" }
            } }
        ]).toArray(),

        C.aggregate([
            { $match: match },
            { $group: { _id: MONTH, sales: { $sum: "$amount" }, qty: { $sum: QTY }, tx: { $sum: 1 } } }
        ]).toArray(),

        C.aggregate([
            { $match: match },
            { $group: {
                _id: { id: relId, name: relName },
                sales: { $sum: "$amount" }, qty: { $sum: QTY }, tx: { $sum: 1 },
                last: { $max: "$transaction_date" }
            } },
            { $sort: { sales: -1 } },
            { $limit: 100 }
        ]).toArray(),

        split("$sector"), split("$sales_area"), split("$sales_type"), split("$voucher_type"),

        C.aggregate([{ $match: scope }, { $group: { _id: null, sales: { $sum: "$amount" } } }]).toArray(),

        C.find(match).sort({ transaction_date: -1 }).limit(limit).project({
            _id: 0, transaction_date: 1, invoice_no: 1, customer_name: 1, product_name: 1,
            quantity: 1, amount: 1, voucher_type: 1, sales_area: 1, sector: 1
        }).toArray()
    ]);

    const s = sumRows[0];
    const valid = monthRows.filter(r => r._id.y != null && r._id.m != null);
    const keys = valid.length ? monthSpan(valid.map(r => [r._id.y, r._id.m])) : [];
    const mm = new Map(valid.map(r => [mkey(r._id.y, r._id.m), r]));

    const monthly = keys.map(k => {
        const r = mm.get(k);
        const sales = r ? r.sales : 0, qty = r ? r.qty : 0;
        return { period: k, sales: r2(sales), qty: r2(qty), tx: r ? r.tx : 0, price: qty > 0 ? r2(sales / qty) : null };
    });

    const pick = rows => rows.map(r => ({ name: r._id, sales: r2(r.sales), qty: r2(r.qty) }));

    sendSuccess(res, {
        type, id,
        empty: !s,
        name: s ? s.name : null,
        summary: {
            sales: r2(s?.sales), qty: r2(s?.qty), tx: s?.tx || 0,
            invoices: s ? s.invoices.length : 0,
            related: s ? s.rel.length : 0,
            firstDate: iso(s?.first), lastDate: iso(s?.last),
            avgPrice: s && s.qty > 0 ? r2(s.sales / s.qty) : null,
            minPrice: s?.minRate != null ? r2(s.minRate) : null,
            maxPrice: s?.maxRate != null ? r2(s.maxRate) : null,
            scopeSales: r2(scopeRows[0]?.sales)
        },
        monthly,
        related: related.map(r => ({
            id: r._id.id, name: r._id.name || "Unknown",
            sales: r2(r.sales), qty: r2(r.qty), tx: r.tx, lastDate: iso(r.last)
        })),
        sectors: pick(sectors), areas: pick(areas), types: pick(types), vouchers: pick(vouchers),
        latest: latest.map(t => ({
            date: iso(t.transaction_date), invoice: t.invoice_no ?? "",
            party: (isP ? t.customer_name : t.product_name) || "",
            qty: t.quantity ?? 0, amount: r2(t.amount),
            rate: t.quantity > 0 ? r2(t.amount / t.quantity) : null,
            voucher: t.voucher_type || "", area: t.sales_area || "", sector: t.sector || ""
        }))
    });
}));

/* ------------------------------------------------------------
   Raw transactions (CSV export for a customer / product / everything)
   ------------------------------------------------------------ */
router.get("/transactions", asyncHandler(async (req, res) => {
    const limit = parsePositiveInt(req.query.limit, 5000, 50000);
    const rows = await col().find(buildMatch(req.query)).sort({ transaction_date: -1 }).limit(limit).project({
        _id: 0, transaction_date: 1, fiscal_year: 1, invoice_no: 1, customer_id: 1, customer_name: 1,
        item_id: 1, product_name: 1, sector: 1, sales_area: 1, sales_type: 1, voucher_type: 1,
        quantity: 1, amount: 1
    }).toArray();

    sendSuccess(res, rows.map(t => ({
        Date: iso(t.transaction_date), "Fiscal Year": t.fiscal_year ?? "", Invoice: t.invoice_no ?? "",
        "Customer ID": t.customer_id ?? "", Customer: t.customer_name ?? "",
        "Item ID": t.item_id ?? "", Product: t.product_name ?? "",
        Sector: t.sector ?? "", "Sales Area": t.sales_area ?? "", "Sales Type": t.sales_type ?? "",
        Voucher: t.voucher_type ?? "", Quantity: t.quantity ?? 0, "Amount (₹)": r2(t.amount)
    })));
}));


/* ------------------------------------------------------------
   /series — what the dashboard loads. Much lighter than /products + /customers:
   only month / sales / quantity, SPARSE (only months that have sales), cached for 60 s.
   Rows with impossible dates (year < 1990 or > 2100) are ignored and counted in `skipped`.
   ------------------------------------------------------------ */
const seriesCache = new Map();
router.get("/series", asyncHandler(async (req, res) => {
    const by = req.query.by === "customer" ? "customer" : req.query.by === "area" ? "area" : "product";
    const q = { ...req.query }; delete q.by;
    const ck = by + JSON.stringify(q), hit = seriesCache.get(ck);
    const area = { $ifNull: ["$sales_area", "Unknown"] };
    if (hit && Date.now() - hit.t < 60000) return sendSuccess(res, hit.data);

    const rows = await col().aggregate([
        { $match: buildMatch(q) },
        { $group: {
            _id: { id: by === "product" ? "$item_id" : by === "customer" ? "$customer_id" : area, ...MONTH },
            name: { $first: by === "product" ? "$product_name" : by === "customer" ? "$customer_name" : area },
            sales: { $sum: "$amount" }, qty: { $sum: QTY }
        } }
    ], { allowDiskUse: true }).toArray();

    let skipped = 0;
    const ok = rows.filter(r => {
        const good = r._id.id != null && Number.isInteger(r._id.y) && r._id.y >= 1990 && r._id.y <= 2100 && Number.isInteger(r._id.m);
        if (!good) skipped += 1;
        return good;
    });
    const months = ok.length ? monthSpan(ok.map(r => [r._id.y, r._id.m])) : [];
    const lo = months.length ? +months[0].slice(0, 4) * 12 + (+months[0].slice(5) - 1) : 0;
    const byId = new Map();
    for (const r of ok) {
        let e = byId.get(r._id.id);
        if (!e) { e = { id: r._id.id, name: r.name || `#${r._id.id}`, s: [] }; byId.set(r._id.id, e); }
        e.s.push([r._id.y * 12 + r._id.m - 1 - lo, r2(r.sales), r2(r.qty)]);
    }
    const data = { months, items: [...byId.values()], skipped };
    seriesCache.set(ck, { t: Date.now(), data });
    sendSuccess(res, data);
}));
router._bust = () => seriesCache.clear();

router._helpers = { monthSpan, cvOf };
module.exports = router;
