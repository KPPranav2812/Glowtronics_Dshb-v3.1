const { getDB } = require("../config/db");
const { buildMatch, parsePositiveInt } = require("../config/utils");

function transactions() {
    return getDB().collection("transactions");
}

const DIMENSION_FIELDS = {
    sector: "$sector",
    sales_area: "$sales_area",
    sales_type: "$sales_type",
    product: "$product_name",
    customer: "$customer_name"
};

function resolveDimension(dimension) {
    const field = DIMENSION_FIELDS[dimension];
    if (!field) {
        const error = new Error(`Unsupported dimension: ${dimension}`);
        error.statusCode = 400;
        throw error;
    }
    return field;
}

/* ============================================================
   OVERVIEW
   ============================================================ */

async function getOverview(query) {
    const col = transactions();
    const match = buildMatch(query);

    const [totals, customers, products, invoices, split] = await Promise.all([
        col.aggregate([
            { $match: match },
            { $group: {
                _id: null,
                totalSales: { $sum: "$amount" },
                totalQuantity: { $sum: { $ifNull: ["$quantity", 0] } },
                transactionCount: { $sum: 1 }
            } }
        ]).toArray(),

        col.aggregate([{ $match: match }, { $group: { _id: "$customer_id" } }, { $count: "count" }]).toArray(),
        col.aggregate([{ $match: match }, { $group: { _id: "$item_id" } }, { $count: "count" }]).toArray(),
        col.aggregate([{ $match: match }, { $group: { _id: "$invoice_no" } }, { $count: "count" }]).toArray(),

        col.aggregate([
            { $match: match },
            { $group: {
                _id: null,
                domesticSales: { $sum: { $cond: ["$is_domestic", "$amount", 0] } },
                exportSales: { $sum: { $cond: ["$is_export", "$amount", 0] } }
            } }
        ]).toArray()
    ]);

    const totalsDoc = totals[0] || {};
    const splitDoc = split[0] || {};

    return {
        totalSales: totalsDoc.totalSales || 0,
        totalQuantity: totalsDoc.totalQuantity || 0,
        transactionCount: totalsDoc.transactionCount || 0,
        invoiceCount: invoices[0]?.count || 0,
        customerCount: customers[0]?.count || 0,
        productCount: products[0]?.count || 0,
        domesticSales: splitDoc.domesticSales || 0,
        exportSales: splitDoc.exportSales || 0
    };
}

/* ============================================================
   SALES
   ============================================================ */

async function getSalesTrend(query = {}) {
    const col = transactions();
    const match = buildMatch(query);
    const granularity = query.granularity || "month";

    let groupId;
    if (granularity === "year") {
        groupId = { fiscalYear: "$fiscal_year" };
    } else if (granularity === "quarter") {
        groupId = { fiscalYear: "$fiscal_year", quarter: "$fiscal_quarter_no" };
    } else {
        groupId = { fiscalYear: "$fiscal_year", month: "$fiscal_month" };
    }

    const rows = await col.aggregate([
        { $match: match },
        { $group: { _id: groupId, sales: { $sum: "$amount" }, transactions: { $sum: 1 } } },
        { $sort: { "_id.fiscalYear": 1, "_id.quarter": 1, "_id.month": 1 } }
    ]).toArray();

    return rows.map(row => {
        const id = row._id;
        let label;

        if (granularity === "year") label = id.fiscalYear;
        else if (granularity === "quarter") label = `${id.fiscalYear} Q${id.quarter}`;
        else label = `${id.fiscalYear}-${String(id.month).padStart(2, "0")}`;

        return {
            period: { fiscalYear: id.fiscalYear, quarter: id.quarter ?? null, month: id.month ?? null, label },
            sales: row.sales || 0,
            transactions: row.transactions || 0
        };
    });
}

async function getDomesticExport(query = {}) {
    const col = transactions();
    const match = buildMatch(query);

    const rows = await col.aggregate([
        { $match: match },
        { $group: { _id: "$voucher_type", sales: { $sum: "$amount" } } }
    ]).toArray();

    let domestic = 0;
    let exportSales = 0;

    for (const row of rows) {
        if (row._id === "Domestic Sales") domestic = row.sales || 0;
        if (row._id === "Export Sales") exportSales = row.sales || 0;
    }

    return { domestic, export: exportSales };
}

async function getDimensionSales(query = {}, dimension) {
    const col = transactions();
    const match = buildMatch(query);
    const field = resolveDimension(dimension);
    const limit = parsePositiveInt(query.limit, 10, 100);

    const rows = await col.aggregate([
        { $match: match },
        { $group: {
            _id: field,
            sales: { $sum: "$amount" },
            transactions: { $sum: 1 },
            quantity: { $sum: { $ifNull: ["$quantity", 0] } }
        } },
        { $sort: { sales: -1 } },
        { $limit: limit }
    ]).toArray();

    return rows.map(row => ({
        name: row._id || "Unknown",
        sales: row.sales || 0,
        transactions: row.transactions || 0,
        quantity: row.quantity || 0
    }));
}

async function getYoYByDimension(query = {}, dimension) {
    const col = transactions();
    const match = buildMatch(query);
    const field = resolveDimension(dimension);

    const rows = await col.aggregate([
        { $match: match },
        { $group: { _id: { dimension: field, fiscalYear: "$fiscal_year" }, sales: { $sum: "$amount" } } },
        { $sort: { "_id.dimension": 1, "_id.fiscalYear": 1 } }
    ]).toArray();

    const result = [];
    const previousByDimension = new Map();

    for (const row of rows) {
        const name = row._id.dimension || "Unknown";
        const fiscalYear = row._id.fiscalYear;
        const sales = row.sales || 0;
        const previousSales = previousByDimension.has(name) ? previousByDimension.get(name) : null;

        let yoyGrowth = null;
        if (previousSales !== null && previousSales !== 0) {
            yoyGrowth = ((sales - previousSales) / previousSales) * 100;
        }

        result.push({ name, fiscalYear, sales, previousSales, yoyGrowth });
        previousByDimension.set(name, sales);
    }

    return result;
}

/* ============================================================
   CUSTOMERS
   ============================================================ */

async function getTopCustomers(query) {
    const col = transactions();
    const match = buildMatch(query);
    const limit = parsePositiveInt(query.limit, 10, 100);

    return col.aggregate([
        { $match: match },
        { $group: {
            _id: { customerId: "$customer_id", customerName: "$customer_name" },
            sales: { $sum: "$amount" },
            transactions: { $sum: 1 },
            products: { $addToSet: "$item_id" }
        } },
        { $project: {
            _id: 0,
            customerId: "$_id.customerId",
            customerName: "$_id.customerName",
            sales: 1,
            transactions: 1,
            productCount: { $size: "$products" }
        } },
        { $sort: { sales: -1 } },
        { $limit: limit }
    ]).toArray();
}

async function getCustomerDetail(customerId, query) {
    const numericId = Number(customerId);

    if (!Number.isInteger(numericId)) {
        const error = new Error("customerId must be an integer");
        error.statusCode = 400;
        throw error;
    }

    const col = transactions();
    const match = buildMatch(query);
    match.customer_id = numericId;

    const summary = await col.aggregate([
        { $match: match },
        { $group: {
            _id: null,
            sales: { $sum: "$amount" },
            transactions: { $sum: 1 },
            products: { $addToSet: "$item_id" },
            invoices: { $addToSet: "$invoice_no" }
        } }
    ]).toArray();

    const customer = await getDB().collection("customers").findOne({ customer_id: numericId });

    return {
        customer,
        summary: {
            sales: summary[0]?.sales || 0,
            transactions: summary[0]?.transactions || 0,
            productCount: summary[0] ? summary[0].products.length : 0,
            invoiceCount: summary[0] ? summary[0].invoices.length : 0
        }
    };
}

/* ============================================================
   PRODUCTS
   ============================================================ */

async function getTopProducts(query) {
    const col = transactions();
    const match = buildMatch(query);
    const limit = parsePositiveInt(query.limit, 10, 100);

    return col.aggregate([
        { $match: match },
        { $group: {
            _id: { itemId: "$item_id", productName: "$product_name" },
            sales: { $sum: "$amount" },
            quantity: { $sum: { $ifNull: ["$quantity", 0] } },
            transactions: { $sum: 1 },
            customers: { $addToSet: "$customer_id" }
        } },
        { $project: {
            _id: 0,
            itemId: "$_id.itemId",
            productName: "$_id.productName",
            sales: 1,
            quantity: 1,
            transactions: 1,
            customerCount: { $size: "$customers" }
        } },
        { $sort: { sales: -1 } },
        { $limit: limit }
    ]).toArray();
}

/** Lightweight list for the searchable product dropdown. */
async function listProducts(query = {}) {
    const col = transactions();
    const search = (query.search || "").trim();
    const limit = parsePositiveInt(query.limit, 500, 500);

    const pipeline = [];
    if (search) {
        pipeline.push({ $match: { product_name: { $regex: search, $options: "i" } } });
    }
    pipeline.push(
        { $group: { _id: { itemId: "$item_id", productName: "$product_name" } } },
        { $sort: { "_id.productName": 1 } },
        { $limit: limit }
    );

    const rows = await col.aggregate(pipeline).toArray();
    return rows.map(row => ({ itemId: row._id.itemId, productName: row._id.productName }));
}

function daysBetween(from, to) {
    return Math.round((to - from) / 86400000);
}

/**
 * Sales summary + growth-vs-previous-period + monthly trend for one product.
 * Growth is only computed when both from/to are supplied, since it needs a
 * defined window length to build the matching prior window.
 */
async function getProductSales(itemId, query = {}) {
    const numericId = Number(itemId);

    if (!Number.isInteger(numericId)) {
        const error = new Error("itemId must be an integer");
        error.statusCode = 400;
        throw error;
    }

    const col = transactions();
    const match = buildMatch({ ...query, item_id: String(numericId) });

    const [summaryRows, trendRows, product] = await Promise.all([
        col.aggregate([
            { $match: match },
            { $group: {
                _id: null,
                sales: { $sum: "$amount" },
                quantity: { $sum: { $ifNull: ["$quantity", 0] } },
                transactions: { $sum: 1 },
                customers: { $addToSet: "$customer_id" }
            } }
        ]).toArray(),

        col.aggregate([
            { $match: match },
            { $group: {
                _id: { y: { $year: "$transaction_date" }, m: { $month: "$transaction_date" } },
                sales: { $sum: "$amount" },
                qty: { $sum: { $ifNull: ["$quantity", 0] } }
            } },
            { $sort: { "_id.y": 1, "_id.m": 1 } }
        ]).toArray(),

        getDB().collection("products").findOne({ item_id: numericId })
    ]);

    const sales = summaryRows[0]?.sales || 0;

    let growthPct = null;
    let previousSales = null;

    if (query.from && query.to) {
        const from = new Date(`${query.from}T00:00:00.000Z`);
        const to = new Date(`${query.to}T23:59:59.999Z`);
        const spanDays = daysBetween(from, to) + 1;

        const prevTo = new Date(from.getTime() - 86400000);
        const prevFrom = new Date(prevTo.getTime() - (spanDays - 1) * 86400000);

        const prevMatch = buildMatch({
            ...query,
            item_id: String(numericId),
            from: prevFrom.toISOString().slice(0, 10),
            to: prevTo.toISOString().slice(0, 10)
        });

        const prevRows = await col.aggregate([
            { $match: prevMatch },
            { $group: { _id: null, sales: { $sum: "$amount" } } }
        ]).toArray();

        previousSales = prevRows[0]?.sales || 0;
        growthPct = previousSales ? ((sales - previousSales) / previousSales) * 100 : null;
    }

    return {
        product: product || null,
        summary: {
            sales,
            quantity: summaryRows[0]?.quantity || 0,
            transactions: summaryRows[0]?.transactions || 0,
            customerCount: summaryRows[0] ? summaryRows[0].customers.length : 0
        },
        growthPct,
        previousSales,
        trend: trendRows.map(row => ({
            period: `${row._id.y}-${String(row._id.m).padStart(2, "0")}`,
            sales: row.sales || 0,
            quantity: row.qty || 0
        }))
    };
}

module.exports = {
    getOverview,
    getSalesTrend,
    getDomesticExport,
    getDimensionSales,
    getYoYByDimension,
    getTopCustomers,
    getCustomerDetail,
    getTopProducts,
    listProducts,
    getProductSales
};
