# Glowtronics Sales Intelligence

Sales analytics dashboard — Node.js + Express + MongoDB backend, vanilla JS + Chart.js frontend.

**Dashboard:** overview KPIs, trends, sector/area/customer/product analysis, product insights, CSV/Excel export, light/dark theme.
**Advanced analytics:** Smart Insights, ABC-XYZ matrix, Pareto 80/20 & 90/10, Customer 360 (RFM), Demand & Velocity, drill-down drawer, `Ctrl+K` command palette and keyboard shortcuts.

## Quick start
```bash
git clone <repo-url> && cd <repo-folder>
npm install
cp .env.example .env        # Windows: copy .env.example .env
# edit .env → MONGODB_URI and DB_NAME
npm run dev                 # backend  → http://localhost:5000
npx http-server public -p 5500 -c-1   # frontend (2nd terminal) → http://localhost:5500
```

## Configuration (`.env`)
| Variable | Meaning |
|---|---|
| `MONGODB_URI` | Atlas / local MongoDB connection string (use a **read-only** user) |
| `DB_NAME` | database that holds `transactions`, `products`, `customers` |
| `PORT` | API port (default 5000) |
| `CORS_ORIGIN` | comma-separated frontend origins (default `http://localhost:5500,http://127.0.0.1:5500`) |

## Structure
```
server.js            Express app + startup
config/               db.js (Mongo connection) · utils.js (filters, responses)
routes/               routes.js · services.js (core API) · analytics.js (advanced analytics API)
public/               index.html · css/ · js/app.js · js/analytics/ (advanced views)
```

## Security
* `.env` is git-ignored — **never commit credentials**. The app only reads data, so give it a read-only database user.
* The app has **no login yet**. Do not expose it publicly with real data.

More detail: `SETUP.md` (setup, Compass, shortcuts, maths) and `GITHUB_GUIDE.md` (publishing and sharing).
