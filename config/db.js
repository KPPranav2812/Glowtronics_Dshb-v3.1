const { MongoClient, ServerApiVersion } = require("mongodb");

let client;
let db;

async function connectDB() {
    if (db) return db;

    const uri = process.env.MONGODB_URI;
    const dbName = process.env.DB_NAME;

    if (!uri) throw new Error("MONGODB_URI is missing from .env");
    if (!dbName) throw new Error("DB_NAME is missing from .env");

    client = new MongoClient(uri, {
        serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true },
        maxPoolSize: 20,
        minPoolSize: 2
    });

    await client.connect();
    db = client.db(dbName);
    await db.command({ ping: 1 });

    console.log(`MongoDB connected: ${dbName}`);
    return db;
}

function getDB() {
    if (!db) throw new Error("MongoDB has not been connected yet.");
    return db;
}

function getClient() {
    return client;
}

async function closeDB() {
    if (client) {
        await client.close();
        client = null;
        db = null;
    }
}

module.exports = { connectDB, getDB, getClient, closeDB };
