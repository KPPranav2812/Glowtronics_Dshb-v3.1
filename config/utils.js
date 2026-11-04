/* ============================================================
   QUERY FILTERS
   One buildMatch() shared by every service — this is the only
   version now, so date-range and multi-select filtering works
   consistently across overview/sales/customers/products.
   ============================================================ */

function parseList(value) {
    if (!value) return [];
    return String(value).split(",").map(v => v.trim()).filter(Boolean);
}

function parseNumberList(value) {
    return parseList(value).map(Number).filter(Number.isFinite);
}

const IN_LIST_FIELDS = {
    fiscal_year: "fiscal_year",
    voucher_type: "voucher_type",
    sales_type: "sales_type",
    sales_area: "sales_area",
    sector: "sector"
};

function buildMatch(query = {}) {
    const match = {};

    if (query.from || query.to) {
        match.transaction_date = {};
        if (query.from) match.transaction_date.$gte = new Date(`${query.from}T00:00:00.000Z`);
        if (query.to) match.transaction_date.$lte = new Date(`${query.to}T23:59:59.999Z`);
    }

    for (const [param, field] of Object.entries(IN_LIST_FIELDS)) {
        const values = parseList(query[param]);
        if (values.length) match[field] = { $in: values };
    }

    const customerIds = parseNumberList(query.customer_id);
    if (customerIds.length) match.customer_id = { $in: customerIds };

    const itemIds = parseNumberList(query.item_id);
    if (itemIds.length) match.item_id = { $in: itemIds };

    return match;
}

function parsePositiveInt(value, fallback, max) {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(Math.max(parsed, 1), max);
}

/* ============================================================
   RESPONSES
   ============================================================ */

function sendSuccess(res, data, statusCode = 200) {
    return res.status(statusCode).json({ success: true, data });
}

function sendError(res, message = "Something went wrong", statusCode = 500) {
    return res.status(statusCode).json({ success: false, error: { message } });
}

/* ============================================================
   ASYNC ROUTE WRAPPER
   ============================================================ */

function asyncHandler(fn) {
    return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = {
    parseList,
    parseNumberList,
    buildMatch,
    parsePositiveInt,
    sendSuccess,
    sendError,
    asyncHandler
};
