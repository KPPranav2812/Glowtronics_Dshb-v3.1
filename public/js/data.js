/* ════════════════════════════════════════════════════════════
   DATA LAYER
   One request per sales type returns every product and customer
   with a monthly series. Everything else (financial / calendar
   year, quarter, month, YoY growth, totals) is computed here, so
   switching slicers never needs another round-trip.
════════════════════════════════════════════════════════════ */
window.Data = (() => {
    "use strict";

    const API = window.API_BASE || "http://localhost:5000/api";

    /** every request has a timeout, and failures say WHAT is wrong (backend down / backend slow / API error) */
    async function request(path, opts, ms) {
        const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
        let r;
        try { r = await fetch(API + path, { ...opts, signal: ctl.signal }); }
        catch (e) {
            clearTimeout(timer);
            if (e.name === "AbortError") throw Object.assign(new Error(`The server did not answer ${path.split("?")[0]} within ${Math.round(ms / 1000)} seconds.`), { slow: true });
            throw Object.assign(new Error("Cannot reach the backend at " + API.replace(/\/api$/, "") + " — is it running (npm run dev)?"), { down: true });
        }
        clearTimeout(timer);
        let b;
        try { b = await r.json(); } catch { throw new Error("The API returned something that is not JSON."); }
        if (!r.ok || b.success === false) throw new Error((b && b.error && b.error.message) || `Request failed (${r.status})`);
        return b.data;
    }
    function get(path, params = {}, ms = window.API_TIMEOUT || 90000) {
        const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null)).toString();
        return request(path + (q ? "?" + q : ""), {}, ms);
    }

    /* ---------- formatting (INR Lakhs, quantity in K) ---------- */
    const nf = (v, d) => v.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
    const fmtL = v => nf((v || 0) / 1e5, 2);
    const fmtK = v => nf((v || 0) / 1e3, 1);
    const fmtPct = g => (g == null ? "–" : (g >= 0 ? "+" : "") + g.toFixed(1) + "%");
    const gClass = g => (g == null ? "" : g >= 0 ? "pos" : "neg");
    const fyLabel = y => `FY ${String(y % 100).padStart(2, "0")}-${String((y + 1) % 100).padStart(2, "0")}`;
    const fyDb = y => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    /* ---------- loading ---------- */
    const TYPE_FILTER = { both: {}, domestic: { voucher_type: "Domestic Sales" }, export: { voucher_type: "Export Sales" } };
    const VOUCHER = { domestic: "Domestic Sales", export: "Export Sales" };
    const cache = {};
    const mi = k => { const [y, m] = k.split("-").map(Number); return y * 12 + m - 1; };
    const mkey = v => `${Math.floor(v / 12)}-${String((v % 12) + 1).padStart(2, "0")}`;
    const span = (lo, hi) => { const u = []; for (let v = lo; v <= hi; v++) u.push(mkey(v)); return u; };

    const post = (path, body, headers = {}) => request(path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }, 120000);

    /** the server sends sparse series [monthIndex, sales, qty]; pad onto the shared month span as dense arrays */
    function fromSeries(res, U) {
        const off = res.months.length ? mi(res.months[0]) - mi(U[0]) : 0, n = U.length;
        return res.items.map(it => {
            const ms = new Array(n).fill(0), mq = new Array(n).fill(0);
            let sales = 0, qty = 0;
            for (const [i, s, q] of it.s) { ms[i + off] += s; mq[i + off] += q; sales += s; qty += q; }
            const nm = String(it.name ?? `#${it.id}`);
            return { id: String(it.id), name: nm, sort: nm.toLowerCase(), ms, mq, sales, qty };
        });
    }

    /** the saved (baseline) data from the API, before calendars are derived */
    async function fetchRaw(type) {
        const f = TYPE_FILTER[type];
        const [p, c, a] = await Promise.all([get("/analytics/series", { ...f, by: "product" }), get("/analytics/series", { ...f, by: "customer" }), get("/analytics/series", { ...f, by: "area" })]);
        const ends = [p.months, c.months, a.months].filter(m => m.length);
        const U = ends.length ? span(Math.min(...ends.map(m => mi(m[0]))), Math.max(...ends.map(m => mi(m[m.length - 1])))) : [];
        return { months: U, products: fromSeries(p, U), customers: fromSeries(c, U), areas: fromSeries(a, U), skipped: Math.max(p.skipped || 0, c.skipped || 0, a.skipped || 0) };
    }

    /** add new rows (already resolved to ids) on top of `raw` — or on top of nothing for "new data only" */
    function mergeRows(raw, rows) {
        const base = raw || { months: [], products: [], customers: [], areas: [] };
        const keys = rows.map(r => r.y * 12 + r.m - 1);
        const los = [...keys, ...(base.months.length ? [mi(base.months[0])] : [])], his = [...keys, ...(base.months.length ? [mi(base.months[base.months.length - 1])] : [])];
        if (!los.length) return { months: [], products: [], customers: [], areas: [] };
        const lo = Math.min(...los), hi = Math.max(...his), U = span(lo, hi), n = U.length;
        const off = base.months.length ? mi(base.months[0]) - lo : 0;
        const grow = items => new Map(items.map(it => {
            const ms = new Array(n).fill(0), mq = new Array(n).fill(0);
            it.ms.forEach((v, i) => { ms[i + off] = v; }); it.mq.forEach((v, i) => { mq[i + off] = v; });
            return [it.id, { ...it, ms, mq }];
        }));
        const P = grow(base.products), C = grow(base.customers), A = grow(base.areas || []);
        const add = (map, id, name, i, amt, qty) => {
            id = String(id);
            let it = map.get(id);
            if (!it) { it = { id, name, sort: name.toLowerCase(), ms: new Array(n).fill(0), mq: new Array(n).fill(0), isNew: true }; map.set(id, it); }
            it.ms[i] += amt; it.mq[i] += qty;
        };
        for (const r of rows) { const i = r.y * 12 + r.m - 1 - lo; add(P, r.pid, r.pname, i, r.amt, r.qty); add(C, r.cid, r.cname, i, r.amt, r.qty); add(A, r.area || "Others", r.area || "Others", i, r.amt, r.qty); }
        const fin = map => [...map.values()].map(it => ({ ...it, sales: it.ms.reduce((a, b) => a + b, 0), qty: it.mq.reduce((a, b) => a + b, 0) }));
        return { months: U, products: fin(P), customers: fin(C), areas: fin(A) };
    }

    function finish(raw) {
        const cal = raw.months.map((k, i) => {
            const [y, m] = k.split("-").map(Number), fy = m >= 4 ? y : y - 1;
            return { i, k, y, m, fy, fq: Math.floor(((m + 8) % 12) / 3) + 1, cq: Math.ceil(m / 3) };
        });
        const cmp = (a, b) => a.sort.localeCompare(b.sort, undefined, { numeric: true });
        const products = raw.products.slice().sort(cmp), customers = raw.customers.slice().sort(cmp), areas = (raw.areas || []).slice().sort(cmp);
        // only financial years that actually contain sales are offered (a year with no data is not listed)
        const active = new Set();
        cal.forEach(m => { if (products.some(x => x.ms[m.i] !== 0 || x.mq[m.i] !== 0)) active.add(m.fy); });
        return { cal, fys: [...active].sort((a, b) => a - b), products, customers, areas, skipped: raw.skipped || 0 };
    }

    /* ---------- preview mode: { rows, mode: "merged" | "new" } ---------- */
    let preview = null, previewVer = 0;
    function setPreview(p) { preview = p; previewVer++; }
    const isPreview = () => !!preview;
    const previewInfo = () => preview;

    async function build(type) {
        if (!preview) return finish(await fetchRaw(type));
        const rows = preview.rows.filter(r => type === "both" || r.voucher === VOUCHER[type]);
        return finish(mergeRows(preview.mode === "merged" ? await fetchRaw(type) : null, rows));
    }

    function load(type) {
        const key = preview ? `p${previewVer}|${preview.mode}|${type}` : type;
        if (!cache[key]) cache[key] = build(type).catch(e => { delete cache[key]; throw e; });
        return cache[key];
    }
    const clear = () => { Object.keys(cache).forEach(k => delete cache[k]); };

    /* ---------- periods: FY/CY × year/quarter/month ---------- */
    function periods(cal, basis, gran) {
        const map = new Map(), list = [];
        for (const c of cal) {
            const y = basis === "FY" ? c.fy : c.y;
            const s = gran === "year" ? 0 : gran === "quarter" ? (basis === "FY" ? c.fq : c.cq) : c.m;
            const key = y + "|" + s;
            let p = map.get(key);
            if (!p) {
                const yl = basis === "FY" ? fyLabel(y) : "CY " + y;
                const label = gran === "year" ? yl : gran === "quarter" ? `${yl} Q${s}` : `${MON[c.m - 1]} ${String(c.y).slice(2)}`;
                p = { key, y, s, idx: list.length, label, months: [] };
                map.set(key, p); list.push(p);
            }
            p.months.push(c.i);
        }
        return { list, map };
    }

    /** sum of the chosen items per period. `vis[i]` says whether month i is inside the selected years.
     *  Growth is always the true change versus the same period one year earlier (complete data). */
    function series(items, cal, per, vis, which) {
        const n = cal.length, tot = new Float64Array(n);
        for (const it of items) { const a = it[which]; for (let i = 0; i < n; i++) tot[i] += a[i]; }
        const full = per.list.map(p => p.months.reduce((s, i) => s + tot[i], 0));
        const rows = [];
        per.list.forEach((p, j) => {
            if (!p.months.some(i => vis[i])) return;
            const value = p.months.reduce((s, i) => s + (vis[i] ? tot[i] : 0), 0);
            const pr = per.map.get(`${p.y - 1}|${p.s}`), base = pr ? full[pr.idx] : 0;
            rows.push({ label: p.label, y: p.y, s: p.s, value, growth: base > 0 ? (full[j] - base) / base * 100 : null });
        });
        return rows;
    }

    /** total of one item over the visible months */
    const visSum = (it, vis, which) => { const a = it[which]; let s = 0; for (let i = 0; i < a.length; i++) if (vis[i]) s += a[i]; return s; };

    return { get, post, load, clear, setPreview, isPreview, previewInfo, periods, series, visSum, fmtL, fmtK, fmtPct, gClass, fyLabel, fyDb, MON };
})();
