/* ════════════════════════════════════════════════════════════
   ADVANCED ANALYTICS · core
   State, data loading, ABC-XYZ classification, RFM, momentum.
   Relies on globals from app.js ($, apiGet, getFilters, money …)
════════════════════════════════════════════════════════════ */
window.XA = (() => {
    "use strict";

    const S = {
        view: "dashboard",
        cache: new Map(),
        views: {},
        tables: new Map(),
        p: {                                    // user-tunable parameters
            abcBasis: "sales", abcA: 80, abcB: 95,
            xyzBasis: "qty", xyzX: 0.5, xyzY: 1.0, mCell: null,
            pEntity: "products", pMetric: "sales", pT: 80,
            cSeg: null, dBasis: "qty", heat: "row"
        }
    };

    /* ---------- tiny utils ---------- */
    const sum = a => a.reduce((x, y) => x + y, 0);
    const div = (a, b) => (b ? a / b : 0);
    const maxBy = (a, f) => a.reduce((b, x) => (b === undefined || f(x) > f(b) ? x : b), undefined);
    const minBy = (a, f) => a.reduce((b, x) => (b === undefined || f(x) < f(b) ? x : b), undefined);
    const fkey = () => JSON.stringify(getFilters());
    const fdate = d => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const mlabel = k => { const [y, m] = k.split("-"); return `${MON[+m - 1]} ${y.slice(2)}`; };
    const daysBetween = (a, b) => Math.max(0, Math.round((new Date(a) - new Date(b)) / 864e5));
    const short = (s, n = 26) => (s && s.length > n ? s.slice(0, n - 1) + "…" : s || "");
    const initials = s => (s || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();

    function scopeText() {
        const f = getFilters(), parts = [];
        if (f.from || f.to) parts.push(`${f.from || "start"} → ${f.to || "today"}`);
        ["fiscal_year", "sales_area", "sales_type", "sector"].forEach(k => f[k] && parts.push(f[k]));
        return parts.length ? parts.join(" · ") : "All data";
    }

    /* ---------- cached loaders (keyed by current filters) ---------- */
    function cached(key, fn) {
        if (!S.cache.has(key)) S.cache.set(key, fn().catch(e => { S.cache.delete(key); throw e; }));
        return S.cache.get(key);
    }
    const loadProducts  = () => cached("p:" + fkey(), () => apiGet("/analytics/products", getFilters()));
    const loadCustomers = () => cached("c:" + fkey(), () => apiGet("/analytics/customers", getFilters()));

    /* ---------- momentum: last k months vs the k months before ---------- */
    function momentum(arr) {
        const n = arr.length, k = Math.min(6, Math.floor(n / 2));
        if (k < 1) return { pct: null, last: 0, prev: 0, isNew: false };
        const last = sum(arr.slice(-k)), prev = sum(arr.slice(-2 * k, -k));
        if (prev > 0) return { pct: (last - prev) / prev * 100, last, prev, isNew: false };
        return { pct: null, last, prev, isNew: last > 0 };
    }

    /* ---------- ABC: cumulative-share classification ---------- */
    function classifyABC(items, key, aCut, bCut) {
        const sorted = items.slice().sort((a, b) => b[key] - a[key]);
        const total = sum(sorted.map(i => Math.max(i[key], 0)));
        let cum = 0;
        return sorted.map((it, i) => {
            const v = Math.max(it[key], 0), before = total ? cum / total * 100 : 0;
            cum += v;
            return {
                ...it, rank: i + 1, share: total ? v / total * 100 : 0,
                cumBefore: before, cum: total ? cum / total * 100 : 0,
                abc: before < aCut ? "A" : before < bCut ? "B" : "C"
            };
        });
    }

    /* ---------- ABC + XYZ for products ---------- */
    function enrichProducts(d, o = {}) {
        const P = { ...S.p, ...o };
        const key = P.abcBasis === "qty" ? "quantity" : "sales";
        return classifyABC(d.products, key, P.abcA, P.abcB).map(p => {
            const cv = P.xyzBasis === "qty" && p.quantity > 0 ? p.cvQty : p.cvSales;
            const xyz = cv == null ? "Z" : cv <= P.xyzX ? "X" : cv <= P.xyzY ? "Y" : "Z";
            return { ...p, cv, xyz, cell: p.abc + xyz, mom: momentum(p.monthlySales) };
        });
    }

    /* ---------- RFM for customers (percentile scores, tie-safe) ---------- */
    const SEGS = {
        "Champions":       { c: "#6366F1", d: "Recent, frequent, high spend — reward and retain." },
        "Loyal":           { c: "#0EA5E9", d: "Buy regularly — upsell and ask for referrals." },
        "New / Promising": { c: "#8B5CF6", d: "Recent but few orders — nurture them." },
        "Need Attention":  { c: "#F59E0B", d: "Average recency, low frequency — re-engage." },
        "At Risk":         { c: "#F43F5E", d: "Used to buy often, gone quiet — win back now." },
        "Hibernating":     { c: "#64748B", d: "Low recency and frequency — low-cost reactivation." }
    };
    const segOf = (R, F) =>
        R >= 4 && F >= 4 ? "Champions" : R >= 3 && F >= 3 ? "Loyal" : R >= 4 ? "New / Promising"
        : R <= 2 && F >= 3 ? "At Risk" : R <= 2 ? "Hibernating" : "Need Attention";

    function pscore(v, sorted) {
        const n = sorted.length;
        let lo = 0; while (lo < n && sorted[lo] < v) lo++;
        let hi = lo; while (hi < n && sorted[hi] === v) hi++;
        return Math.min(5, Math.floor((lo + hi) / 2 / n * 5) + 1);
    }

    function enrichCustomers(d) {
        const list = classifyABC(d.customers, "sales", 80, 95);
        const asOf = d.asOf || new Date().toISOString().slice(0, 10);
        const rec = list.map(c => daysBetween(asOf, c.lastDate));
        const fq = list.map(c => c.invoiceCount);
        const mn = list.map(c => c.sales);
        const sort = a => a.slice().sort((x, y) => x - y);
        const sr = sort(rec), sf = sort(fq), sm = sort(mn);
        return list.map((c, i) => {
            const R = 6 - pscore(rec[i], sr), F = pscore(fq[i], sf), M = pscore(mn[i], sm);
            return { ...c, tier: c.abc, recency: rec[i], R, F, M, seg: segOf(R, F), mom: momentum(c.monthlySales) };
        });
    }

    /* ---------- ABC-XYZ cell playbook ---------- */
    const CELLS = {
        AX: ["Stable stars", "High value, steady demand. Replenish continuously with tight stock control — never stock out."],
        AY: ["Seasonal stars", "High value, variable demand. Hold safety stock and forecast on seasonality."],
        AZ: ["Erratic stars", "High value, unpredictable. Investigate big one-off orders; buffer carefully or agree call-offs with the customer."],
        BX: ["Steady middle", "Medium value, steady demand. Automate reorder points."],
        BY: ["Variable middle", "Medium value, variable demand. Review periodically with moderate safety stock."],
        BZ: ["Erratic middle", "Medium value, unpredictable. Order against confirmed demand only."],
        CX: ["Steady long-tail", "Low value, steady demand. Order in bulk rarely, keep minimal stock, automate."],
        CY: ["Variable long-tail", "Low value, variable demand. Consolidate suppliers; review twice a year."],
        CZ: ["Erratic long-tail", "Low value, unpredictable. Candidates to discontinue or make strictly to order."]
    };

    return {
        S, sum, div, maxBy, minBy, fkey, fdate, mlabel, MON, daysBetween, short, initials, scopeText,
        cached, loadProducts, loadCustomers, momentum, classifyABC, enrichProducts, enrichCustomers,
        SEGS, segOf, CELLS
    };
})();
