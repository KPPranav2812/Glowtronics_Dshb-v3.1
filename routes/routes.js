const express = require("express");
const { getDB } = require("../config/db");
const { sendSuccess, asyncHandler } = require("../config/utils");
const services = require("./services");

const router = express.Router();

/* ---------- Health ---------- */

router.get("/health", asyncHandler(async (req, res) => {
    const db = getDB();
    await db.command({ ping: 1 });
    sendSuccess(res, { status: "ok", database: process.env.DB_NAME, mongodb: "connected" });
}));

/* ---------- Overview ---------- */

router.get("/overview", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.getOverview(req.query));
}));

/* ---------- Sales ---------- */

router.get("/sales/trend", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.getSalesTrend(req.query));
}));

router.get("/sales/domestic-export", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.getDomesticExport(req.query));
}));

router.get("/sales/by/:dimension", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.getDimensionSales(req.query, req.params.dimension));
}));

router.get("/sales/yoy/:dimension", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.getYoYByDimension(req.query, req.params.dimension));
}));

/* ---------- Customers ---------- */

router.get("/customers/top", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.getTopCustomers(req.query));
}));

router.get("/customers/:customerId", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.getCustomerDetail(req.params.customerId, req.query));
}));

/* ---------- Products ---------- */
/* NOTE: "/products" and "/products/top" must stay registered before
   "/products/:itemId" or the param route would swallow them. */

router.get("/products", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.listProducts(req.query));
}));

router.get("/products/top", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.getTopProducts(req.query));
}));

router.get("/products/:itemId", asyncHandler(async (req, res) => {
    sendSuccess(res, await services.getProductSales(req.params.itemId, req.query));
}));

module.exports = router;
