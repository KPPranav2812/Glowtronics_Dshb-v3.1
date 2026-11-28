require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");

const { connectDB, closeDB } = require("./config/db");
const { sendError } = require("./config/utils");
const routes = require("./routes/routes");
const analytics = require("./routes/analytics");
const importer = require("./routes/import");

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({
    origin: (process.env.CORS_ORIGIN || "http://localhost:5500,http://127.0.0.1:5500").split(",").map(s => s.trim())
}));
// data import needs a bigger body limit, so it is mounted before the global 1 MB parser
app.use("/api/import", express.json({ limit: "40mb" }), importer);
app.use(express.json({ limit: "1mb" }));
app.use(morgan("dev"));

app.get("/", (req, res) => {
    res.json({ name: "Business Sales Analytics API", version: "2.0.0", status: "running" });
});

app.use("/api/analytics", analytics);   // advanced analytics (ABC-XYZ, Pareto, RFM, drill-downs)
app.use("/api", routes);

// 404
app.use((req, res) => {
    sendError(res, `Route not found: ${req.method} ${req.originalUrl}`, 404);
});

// Error handler
app.use((err, req, res, next) => {
    console.error(`\nAPI ERROR — ${req.method} ${req.originalUrl}`);
    console.error(err);

    const status = err.statusCode || err.status || 500;
    sendError(res, status === 500 ? "Internal server error" : err.message, status);
});

async function start() {
    try {
        await connectDB();

        const server = app.listen(PORT, () => {
            console.log("\n======================================");
            console.log(" SALES ANALYTICS API");
            console.log("======================================");
            console.log(`Server: http://localhost:${PORT}`);
            console.log(`Database: ${process.env.DB_NAME}`);
            console.log("======================================\n");
        });

        async function shutdown(signal) {
            console.log(`\n${signal} received.`);
            server.close(async () => {
                await closeDB();
                console.log("Server stopped.");
                process.exit(0);
            });
        }

        process.on("SIGINT", () => shutdown("SIGINT"));
        process.on("SIGTERM", () => shutdown("SIGTERM"));
    } catch (error) {
        console.error("\nFailed to start server:");
        console.error(error.message);
        process.exit(1);
    }
}

start();
