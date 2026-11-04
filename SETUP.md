# Glowtronics Sales Intelligence — v4 (Advanced Analytics)

## What's new
Everything that existed before is unchanged. New (sidebar → **Advanced Analytics**):

| Key | View | What it answers |
|---|---|---|
| `1` | **Smart Insights** | One-look page: best customer, best product, highest demand, rising star, biggest decline, concentration risk · product performance **treemap** (size = revenue, green/red = momentum) · growth × revenue **portfolio matrix** · auto-generated recommended actions |
| `2` | **ABC-XYZ Matrix** | 3×3 matrix (value × demand variability) with live-tunable cut-offs, playbook per cell, CV-vs-revenue map, full classification table (CSV) |
| `3` | **Pareto 80/20** | Products / Customers / Sectors / Areas · revenue or units · 70/80/90/95 % threshold (use **90** for the 90-10 view) · Pareto chart, decile bands, concentration curve, Gini |
| `4` | **Customer 360** | Best-customer hero card · A/B/C tiers · **RFM segments** (Champions → Hibernating) · customer map · new-vs-returning by month · searchable directory |
| `5` | **Demand & Velocity** | Highest demand, fastest mover, most consistent, peak month · ranking · rising/declining · **demand heatmap** (product × month) · seasonality · velocity table with status (Fast / Steady / Slow / Dormant) |
| `6` | **Drill-down Explorer** | Search any product/customer, recently viewed |

**Drill-down drawer** (click almost anything — treemap tiles, bubbles, table rows, the existing Top-10 tables):
Summary · Trend (monthly / quarterly / yearly, fiscal-year aware, avg price per unit) · Buyers *or* Products · Segments (sector, area, type, domestic/export) · Transactions.
You can hop product → customer → product with a breadcrumb trail; `Backspace` goes back.

**Also:** AdminLTE-style small boxes / info boxes / callouts, card **collapse & maximize** tools, sortable + searchable + paged tables with **CSV export**, **Ctrl+K command palette**, keyboard shortcuts (`?` shows them), all views follow the global date range + filters and the light/dark switch.

**Bug fix included:** the Product Insights *quantity* chart previously always showed zero (the API didn't return monthly quantity). Fixed in `routes/services.js`.

## Files in this zip
```
Glow_Dsh-2/
├── server.js                      CHANGED  (+2 lines mounting analytics, CORS accepts localhost & 127.0.0.1)
├── config/db.js, utils.js         same
├── routes/
│   ├── routes.js                  same
│   ├── services.js                CHANGED  (product trend now returns monthly quantity)
│   └── analytics.js               NEW      (products, customers, drill, transactions endpoints)
├── public/
│   ├── index.html                 CHANGED  (additive only: nav group, search/help buttons, script tags)
│   ├── css/styles.css             same
│   ├── css/analytics.css          NEW
│   └── js/
│       ├── app.js                 same (untouched)
│       └── analytics/xa-*.js      NEW (core, ui, views1-3, drawer, boot)
└── SETUP.md
```
If you'd rather not overwrite `server.js`, just make these edits by hand:
```js
const analytics = require("./routes/analytics");            // with the other requires
app.use("/api/analytics", analytics);                       // just above app.use("/api", routes);
```
No new npm packages are needed. `package.json` is not in the zip so yours is never overwritten.

---

## Setup walkthrough (Windows / PowerShell)

### 0. Prerequisites
```powershell
node -v      # v18+ (you have v22)
npm -v
```

### 1. Put the files in place
Extract the zip over your existing `Glow_Dsh-2` folder (it will not touch `.env`, `node_modules` or `package.json`).

### 2. Install dependencies (only needed on a fresh machine / new folder)
```powershell
cd "C:\Users\Dell\Desktop\Pranav's Files\Work_Files\Glowtronics\Glow_Dsh-2"
npm install
```
Brand-new project with no `package.json`?
```powershell
npm init -y
npm install express cors helmet morgan mongodb dotenv
npm install -D nodemon
```
then add to `package.json` → `"scripts": { "start": "node server.js", "dev": "nodemon server.js" }`.

### 3. `.env` (in the project root, same level as `server.js`)
```
MONGODB_URI=mongodb+srv://<user>:<password>@sales-dashboard.xoihkle.mongodb.net/?retryWrites=true&w=majority
DB_NAME=<exact database name shown in Compass>
PORT=5000
CORS_ORIGIN=http://localhost:5500,http://127.0.0.1:5500
```
* Special characters in the password must be URL-encoded (`@` → `%40`, `#` → `%23`, `/` → `%2F`).
* Local MongoDB instead of Atlas: `MONGODB_URI=mongodb://localhost:27017`.

### 4. Start the backend  (Terminal 1)
```powershell
npm run dev
```
You should see `MongoDB connected: <db>` and `Server: http://localhost:5000`. Quick checks in the browser:
* `http://localhost:5000/api/health` → `"mongodb":"connected"`
* `http://localhost:5000/api/analytics/products` → JSON with `months` and `products`  *(proves the new routes are mounted)*

### 5. Start the frontend  (Terminal 2)
```powershell
npx http-server public -p 5500 -c-1
```
`-c-1` turns caching off, so you never see stale JS/CSS. Open **http://localhost:5500**.

---

## Connecting MongoDB Compass

1. Download **MongoDB Compass** → https://www.mongodb.com/try/download/compass and install.
2. Get your connection string
   * **Atlas:** cloud.mongodb.com → your project → **Database** → cluster → **Connect** → **Compass** → copy the string, replace `<password>` with your database-user password.
   * **Local:** `mongodb://localhost:27017`
3. Open Compass → **+ Add new connection** → paste the string → **Connect**.
4. Left sidebar → find your database. This exact name is your `DB_NAME`. You should see the collections **`transactions`**, **`products`**, **`customers`**.
5. Click `transactions` → **Schema** tab → analyse. Check that `transaction_date` is type **Date** (not String), and that `amount`, `quantity`, `item_id`, `customer_id` are numbers.
6. *(Recommended for speed as data grows)* `transactions` → **Indexes** → **Create Index** → `{ "transaction_date": 1 }`, then repeat for `{ "customer_id": 1 }` and `{ "item_id": 1 }`.
7. *(Only if a collection is empty)* **ADD DATA → Import JSON or CSV file**.

Compass can't connect on Atlas? → Atlas **Network Access** → **Add IP Address** → your current IP (or `0.0.0.0/0` for testing) · **Database Access** → confirm the user/password and a Read role. A TLS "alert 80" error almost always means the IP isn't allowed or the cluster is paused.

---

## Keyboard shortcuts
`Ctrl K` or `/` search & jump · `0` dashboard · `1`–`6` views · `T` theme · `E` export · `R` refresh · `Backspace` back in drill-down · `Esc` close · `?` help

## How the maths works (so you can trust it)
* **ABC** – items sorted by revenue (or units); **A** until the cumulative share *before* the item reaches the A cut-off (default 80 %), **B** until 95 %, **C** the rest. Presets 80/95, 70/90, 90/98 or type your own.
* **XYZ** – coefficient of variation (std-dev ÷ mean) of monthly demand, zero-sales months included. **X** ≤ 0.5 (stable), **Y** ≤ 1.0, **Z** above (erratic). Thresholds are editable. Needs ~6+ months for a reliable split (the app warns you).
* **Momentum** – last *k* months vs the *k* months before (k = up to 6). Green ▲ / red ▼ beyond ±5 %.
* **RFM** – Recency (days since last order, relative to the latest order in range), Frequency (distinct invoices), Monetary (revenue), scored 1–5 by percentile; segments: Champions, Loyal, New/Promising, Need Attention, At Risk, Hibernating.
* **Pareto** – "vital few" = items needed to reach the chosen share; Gini measures overall concentration (0 = spread evenly, 1 = one item has everything).

## Troubleshooting
| Symptom | Fix |
|---|---|
| New views show "Failed to load… analytics routes" | Backend not restarted, or `server.js` is missing the `/api/analytics` line |
| `Cannot find module './analytics'` | Path must be `./routes/analytics` (file lives in `routes/`) |
| CORS error in browser console | Open the app at exactly `http://localhost:5500` or `http://127.0.0.1:5500`, or set `CORS_ORIGIN` |
| Page looks unstyled / old | Serve **`public`** (not the project root) and use `-c-1`, hard refresh `Ctrl+Shift+R` |
| All numbers 0 | `DB_NAME` wrong — compare with Compass |
| XYZ all "Z" | Range too short (few months) → widen the date range |
