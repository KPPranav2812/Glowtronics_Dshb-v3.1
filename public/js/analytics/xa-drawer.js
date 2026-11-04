/* ════════════════════════════════════════════════════════════
   DRILL-DOWN DRAWER
   Product → buyers → customer → their products → … with a
   breadcrumb trail. Tabs: Summary · Trend · Buyers/Products ·
   Segments · Transactions.
════════════════════════════════════════════════════════════ */
(() => {
    "use strict";
    const { S, sum, div, short, fdate, daysBetween } = XA;
    const D = { stack: [], tab: "summary", gran: "month", data: null, P: null, C: null, token: 0 };
    const top = () => D.stack[D.stack.length - 1];

    document.body.insertAdjacentHTML("beforeend", `
        <div class="xa-overlay hidden" id="xDrawerOv"></div>
        <aside class="xa-drawer" id="xDrawer" aria-hidden="true">
          <header class="xa-dr-head">
            <div class="xa-crumbs" id="xCrumbs"></div>
            <div class="xa-dr-act"><button class="xa-tool" id="xBack" title="Back">←</button><button class="xa-tool" id="xClose" title="Close (Esc)">✕</button></div>
          </header>
          <div class="xa-dr-body" id="xDrBody"></div>
        </aside>`);

    /* recently viewed */
    XA.recent = {
        get() { try { return JSON.parse(localStorage.getItem("sa-recent")) || []; } catch { return []; } },
        add(e) { try { const a = this.get().filter(x => !(x.type === e.type && x.id === e.id)); a.unshift(e); localStorage.setItem("sa-recent", JSON.stringify(a.slice(0, 8))); } catch { /* ignore */ } }
    };

    /* open / close */
    XA.open = (type, id, name) => {
        id = Number(id);
        const t = top();
        if (t && t.type === type && t.id === id && $("xDrawer").classList.contains("open")) return;
        D.stack.push({ type, id, name: name || "" });
        D.tab = "summary";
        $("xDrawer").classList.add("open");
        $("xDrawerOv").classList.remove("hidden");
        $("xDrawer").setAttribute("aria-hidden", "false");
        document.body.classList.add("xa-noscroll");
        load();
    };
    XA.closeDrawer = () => {
        $("xDrawer").classList.remove("open");
        $("xDrawerOv").classList.add("hidden");
        $("xDrawer").setAttribute("aria-hidden", "true");
        document.body.classList.remove("xa-noscroll");
        D.stack = []; D.token++;
        Object.keys(charts).filter(k => k.startsWith("xd_")).forEach(destroy);
    };
    XA.drawerOpen = () => $("xDrawer").classList.contains("open");
    XA.drawerBack = () => { if (D.stack.length > 1) { D.stack.pop(); D.tab = "summary"; load(); } else XA.closeDrawer(); };
    XA.refreshDrawer = () => { if (XA.drawerOpen() && D.data) drawTab(); };
    XA.reloadDrawer = () => { if (D.stack.length) load(); };

    function crumbs() {
        $("xCrumbs").innerHTML = `<span class="xa-crumb-root">Drill-down</span>` + D.stack.map((s, i) => {
            const lbl = `${s.type === "product" ? "◇" : "◎"} ${esc(short(s.name || s.type + " " + s.id, 22))}`;
            return i === D.stack.length - 1 ? `<b>${lbl}</b>` : `<button data-dcrumb="${i}">${lbl}</button>`;
        }).join(`<i>›</i>`);
    }

    async function load() {
        const e = top(), token = ++D.token;
        crumbs();
        $("xDrBody").innerHTML = `<div class="xa-dr-loading"><span class="xa-spin"></span> Loading ${e.type}…</div>`;
        try {
            const [data, P, C] = await Promise.all([
                XA.cached(`d:${e.type}:${e.id}:${XA.fkey()}`, () => apiGet(`/analytics/drill/${e.type}/${e.id}`, getFilters())),
                XA.loadProducts().catch(() => null), XA.loadCustomers().catch(() => null)
            ]);
            if (token !== D.token) return;
            Object.assign(D, { data, P, C });
            e.name = data.name || e.name || `${e.type} ${e.id}`;
            XA.recent.add({ type: e.type, id: e.id, name: e.name });
            crumbs();
            render();
        } catch (err) {
            if (token === D.token) $("xDrBody").innerHTML = `<div class="empty-state"><div class="empty-icon">!</div><p>${esc(err.message)}</p></div>`;
        }
    }

    /* rank / class from the cached all-entity tables */
    function info(e) {
        if (e.type === "product" && D.P) {
            const byS = D.P.products.slice().sort((a, b) => b.sales - a.sales);
            const me = XA.enrichProducts(D.P).find(p => p.itemId === e.id);
            return { rank: byS.findIndex(p => p.itemId === e.id) + 1, of: byS.length, me };
        }
        if (e.type === "customer" && D.C) {
            const list = XA.enrichCustomers(D.C), i = list.findIndex(c => c.customerId === e.id);
            return { rank: i + 1, of: list.length, me: list[i] };
        }
        return { rank: 0, of: 0, me: null };
    }

    const ibox = (ico, tone, label, value, sub, bar) => `
        <div class="xa-ibox xa-${tone}"><div class="xa-ibox-ico">${ico}</div>
          <div class="xa-ibox-t"><span>${label}</span><b>${value}</b>${bar != null ? XA.progress(bar, `var(--${tone})`) : ""}<small>${sub}</small></div></div>`;

    function render() {
        const e = top(), d = D.data, s = d.summary, isP = e.type === "product", inf = info(e), me = inf.me;
        const since = s.lastDate ? daysBetween(D.P?.asOf || D.C?.asOf || new Date(), s.lastDate) : null;
        const chips = [`<span>ID ${e.id}</span>`,
            inf.rank ? `<span>#${inf.rank} of ${inf.of} by revenue</span>` : "",
            isP && me ? `${XA.abcBadge(me.abc)}${XA.xyzBadge(me.xyz)}` : "",
            !isP && me ? `${XA.abcBadge(me.tier)}${XA.segBadge(me.seg)}` : ""].join("");

        $("xDrBody").innerHTML = `
            <div class="xa-dr-title">
              <div class="xa-hero-av xa-av-sm">${esc(XA.initials(e.name))}</div>
              <div class="xa-dr-name"><div class="eyebrow">${isP ? "Product" : "Customer"} drill-down</div><h3>${esc(e.name)}</h3><div class="xa-chips">${chips}</div></div>
              <button class="btn-ghost xa-mini" id="xDrCsv">⬇ All transactions CSV</button>
            </div>
            ${d.empty ? XA.callout("amber", "No activity in this range", "There are no transactions for this selection with the current filters.") : ""}
            <div class="xa-ibox-row">
              ${ibox("₹", "indigo", "Revenue", money(s.sales), `${div(s.sales, s.scopeSales) * 100 >= 0 ? (div(s.sales, s.scopeSales) * 100).toFixed(1) : 0}% of all sales in scope`, div(s.sales, s.scopeSales) * 100)}
              ${ibox("▦", "amber", "Units", num(s.qty), `${num(s.tx)} transaction lines`, null)}
              ${ibox("#", "sky", "Invoices", num(s.invoices), isP ? `${num(s.related)} customers` : `${num(s.related)} products`, null)}
              ${ibox("≈", "violet", isP ? "Avg price / unit" : "Avg order value", isP ? (s.avgPrice == null ? "—" : full(s.avgPrice)) : money(div(s.sales, s.invoices)), isP && s.minPrice != null ? `range ${full(s.minPrice)} – ${full(s.maxPrice)}` : "per invoice", null)}
              ${ibox("◷", "emerald", "Last activity", since == null ? "—" : `${since}d ago`, `${fdate(s.firstDate)} → ${fdate(s.lastDate)}`, null)}
            </div>
            <nav class="xa-tabs">${[["summary", "Summary"], ["trend", "Trend"], ["related", isP ? "Buyers" : "Products"], ["segments", "Segments"], ["tx", "Transactions"]]
                .map(([k, l]) => `<button class="${D.tab === k ? "on" : ""}" data-dtab="${k}">${l}</button>`).join("")}</nav>
            <div id="xTab" class="xa-tab"></div>`;
        drawTab();
    }

    function periods(monthly, gran) {
        if (gran === "month") return monthly.map(m => ({ label: XA.mlabel(m.period), sales: m.sales, qty: m.qty, tx: m.tx }));
        const map = new Map();
        monthly.forEach(m => {
            const [y, mm] = m.period.split("-").map(Number), fy = mm >= 4 ? y : y - 1, fl = `${fy}-${String((fy + 1) % 100).padStart(2, "0")}`;
            const label = gran === "year" ? `FY ${fl}` : `${fl} Q${Math.floor(((mm + 8) % 12) / 3) + 1}`;
            const b = map.get(label) || { label, sales: 0, qty: 0, tx: 0 };
            b.sales += m.sales; b.qty += m.qty; b.tx += m.tx; map.set(label, b);
        });
        return [...map.values()];
    }

    const ring = (key, id, rows) => {
        const cols = ["#6366F1", "#0EA5E9", "#10B981", "#F59E0B", "#8B5CF6", "#F43F5E", "#06B6D4", "#64748B"];
        XA.chart(key, id, { type: "doughnut", data: { labels: rows.map(r => r.name), datasets: [{ data: rows.map(r => r.sales), backgroundColor: rows.map((_, i) => cols[i % cols.length]), borderWidth: 0 }] },
            options: { ...BASE, cutout: "62%", plugins: { legend: { display: true, position: "bottom", labels: { color: tc(), boxWidth: 8, font: { size: 9 } } }, tooltip: { callbacks: { label: c => ` ${c.label}: ${full(c.raw)}` } } } } });
    };

    function drawTab() {
        Object.keys(charts).filter(k => k.startsWith("xd_")).forEach(destroy);
        const e = top(), d = D.data, s = d.summary, isP = e.type === "product", el = $("xTab");
        if (!el) return;
        document.querySelectorAll("[data-dtab]").forEach(b => b.classList.toggle("on", b.dataset.dtab === D.tab));
        const relName = isP ? "customer" : "product", relLbl = isP ? "Buyers" : "Products";
        const tickM = { grid: { color: gc() }, ticks: { color: tc(), callback: moneyTick, font: { size: 9 } } };

        if (D.tab === "summary") {
            const inf = info(e), me = inf.me, rel = d.related, topRel = rel[0], notes = [];
            notes.push(XA.callout("indigo", "Position", `Ranks <b>#${inf.rank || "—"}</b> of ${inf.of || "—"} by revenue and contributes <b>${(div(s.sales, s.scopeSales) * 100).toFixed(1)}%</b> of sales in the current scope.`));
            if (isP && me) notes.push(XA.callout("sky", `Class ${me.cell} · ${XA.CELLS[me.cell][0]}`, XA.CELLS[me.cell][1]));
            if (!isP && me) notes.push(XA.callout("sky", `Segment: ${me.seg}`, XA.SEGS[me.seg].d));
            if (topRel && s.sales > 0) notes.push(XA.callout(div(topRel.sales, s.sales) > 0.5 ? "amber" : "slate", `Top ${relName}`, `<b>${esc(short(topRel.name, 40))}</b> accounts for <b>${(div(topRel.sales, s.sales) * 100).toFixed(0)}%</b> of this ${e.type}'s revenue${div(topRel.sales, s.sales) > 0.5 ? " — high dependency." : "."}`));
            if (isP && s.minPrice != null && s.avgPrice && (s.maxPrice - s.minPrice) / s.avgPrice > 0.3) notes.push(XA.callout("amber", "Price spread", `Unit price ranged ${full(s.minPrice)} – ${full(s.maxPrice)} (avg ${full(s.avgPrice)}). Check whether discounting is intentional.`));
            el.innerHTML = `
                <div class="xa-grid xa-g21">
                  <div class="card xa-card"><div class="xa-body"><div class="eyebrow">Monthly revenue</div><div class="canvas-wrap h240"><canvas id="xdSum"></canvas></div></div></div>
                  <div class="card xa-card"><div class="xa-body"><div class="eyebrow">Top ${relLbl.toLowerCase()}</div>${rel.slice(0, 6).map(r => `
                      <div class="xa-rel xa-click" data-xa-open="${relName}:${r.id}" data-xa-name="${esc(r.name)}"><span>${esc(short(r.name, 28))}</span><b>${money(r.sales)}</b>${XA.progress(div(r.sales, s.sales) * 100)}</div>`).join("") || `<div class="xa-muted">—</div>`}</div></div>
                </div>
                <div class="xa-callouts">${notes.join("")}</div>`;
            XA.chart("xd_sum", "xdSum", { type: "bar", data: { labels: d.monthly.map(m => XA.mlabel(m.period)), datasets: [{ data: d.monthly.map(m => m.sales), backgroundColor: "#6366F1CC", borderRadius: 3 }] },
                options: { ...BASE, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${full(c.raw)}` } } }, scales: { x: { grid: { display: false }, ticks: { color: tc(), font: { size: 8 }, maxTicksLimit: 14 } }, y: tickM } } });
        }

        if (D.tab === "trend") {
            const per = periods(d.monthly, D.gran);
            el.innerHTML = `
                <div class="xa-dr-tools"><span class="xa-muted">Granularity (fiscal year starts April)</span>
                  <div class="xa-seg" data-dseg>${[["month", "Monthly"], ["quarter", "Quarterly"], ["year", "Yearly"]].map(([v, l]) => `<button class="${D.gran === v ? "on" : ""}" data-g="${v}">${l}</button>`).join("")}</div></div>
                <div class="card xa-card"><div class="xa-body"><div class="eyebrow">Revenue &amp; units</div><div class="canvas-wrap h280"><canvas id="xdTr"></canvas></div></div></div>
                <div class="card xa-card"><div class="xa-body"><div class="eyebrow">${isP ? "Average price per unit" : "Transactions"}</div><div class="canvas-wrap h200"><canvas id="xdTr2"></canvas></div></div></div>
                <div id="xdPer"></div>`;
            XA.chart("xd_tr", "xdTr", { type: "bar",
                data: { labels: per.map(p => p.label), datasets: [
                    { type: "line", label: "Units", data: per.map(p => p.qty), yAxisID: "y2", borderColor: "#F59E0B", pointRadius: 2, borderWidth: 2, tension: 0.25, order: 0 },
                    { label: "Revenue", data: per.map(p => p.sales), backgroundColor: "#6366F1CC", borderRadius: 3, order: 1 }] },
                options: { ...BASE, plugins: { legend: { display: true, position: "top", labels: { color: tc(), boxWidth: 10, font: { size: 10 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${c.dataset.yAxisID === "y2" ? num(c.raw) + " units" : full(c.raw)}` } } },
                    scales: { x: { grid: { display: false }, ticks: { color: tc(), font: { size: 9 }, maxTicksLimit: 16 } }, y: tickM, y2: { position: "right", grid: { display: false }, ticks: { color: tc(), callback: numTick, font: { size: 9 } } } } } });
            XA.chart("xd_tr2", "xdTr2", isP
                ? { type: "line", data: { labels: per.map(p => p.label), datasets: [{ data: per.map(p => (p.qty > 0 ? p.sales / p.qty : null)), borderColor: "#10B981", backgroundColor: "#10B98118", fill: true, tension: 0.25, borderWidth: 2, pointRadius: 3, spanGaps: true }] },
                    options: { ...BASE, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${full(c.raw)} / unit` } } }, scales: { x: { grid: { display: false }, ticks: { color: tc(), font: { size: 9 }, maxTicksLimit: 16 } }, y: tickM } } }
                : { type: "bar", data: { labels: per.map(p => p.label), datasets: [{ data: per.map(p => p.tx), backgroundColor: "#0EA5E9CC", borderRadius: 3 }] },
                    options: { ...BASE, plugins: { legend: { display: false } }, scales: { x: { grid: { display: false }, ticks: { color: tc(), font: { size: 9 }, maxTicksLimit: 16 } }, y: { grid: { color: gc() }, ticks: { color: tc(), precision: 0, font: { size: 9 } } } } } });
            const rows = per.map((p, i) => ({ ...p, prev: i ? per[i - 1].sales : null, price: p.qty > 0 ? p.sales / p.qty : null }));
            rows.forEach(r => { r.chg = r.prev ? (r.sales - r.prev) / r.prev * 100 : null; });
            XA.mountTable("xdPer", { rows: rows.slice().reverse(), pageSize: 12,
                csv: { name: `${e.type}_${e.id}_${D.gran}`, map: r => ({ Period: r.label, "Revenue (₹)": r.sales, Units: r.qty, Transactions: r.tx, "Avg price": r.price == null ? "" : +r.price.toFixed(2), "Change %": r.chg == null ? "" : +r.chg.toFixed(1) }) },
                cols: [{ k: "label", label: "Period", cls: "cell-name", sortable: false }, { k: "sales", label: "Revenue", render: r => full(r.sales) }, { k: "qty", label: "Units", render: r => num(r.qty) }, { k: "tx", label: "Txns", render: r => num(r.tx) },
                    { k: "price", label: "Avg price", render: r => (r.price == null ? "—" : full(r.price)) }, { k: "chg", label: "vs previous", render: r => (r.chg == null ? "—" : `<span class="${r.chg >= 0 ? "pos" : "neg"}">${r.chg >= 0 ? "▲" : "▼"} ${Math.abs(r.chg).toFixed(1)}%</span>`) }] });
        }

        if (D.tab === "related") {
            const rel = d.related;
            el.innerHTML = `<div class="card xa-card"><div class="xa-body"><div class="eyebrow">Top 10 ${relLbl.toLowerCase()} by revenue</div><div class="canvas-wrap h300"><canvas id="xdRel"></canvas></div></div></div><div id="xdRelTbl"></div>`;
            const t10 = rel.slice(0, 10);
            XA.chart("xd_rel", "xdRel", { type: "bar", data: { labels: t10.map(r => short(r.name, 26)), datasets: [{ data: t10.map(r => r.sales), backgroundColor: "#6366F1CC", borderRadius: 4, maxBarThickness: 22 }] },
                options: { ...BASE, indexAxis: "y", onClick: (_ev, els) => { if (els.length) { const r = t10[els[0].index]; XA.open(relName, r.id, r.name); } },
                    plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${full(c.raw)}` } } }, scales: { x: tickM, y: { grid: { display: false }, ticks: { color: tc(), font: { size: 9 } } } } } });
            XA.mountTable("xdRelTbl", { rows: rel, sort: "sales", search: r => r.name, placeholder: `Search ${relLbl.toLowerCase()}…`, rowAttr: r => `data-xa-open="${relName}:${r.id}" data-xa-name="${esc(r.name)}" class="xa-click"`,
                csv: { name: `${e.type}_${e.id}_${relLbl.toLowerCase()}`, map: r => ({ [relLbl]: r.name, ID: r.id, "Revenue (₹)": r.sales, Units: r.qty, Transactions: r.tx, "Share %": +(div(r.sales, s.sales) * 100).toFixed(2), "Last": r.lastDate }) },
                cols: [{ k: "name", label: relLbl.slice(0, -1) || relLbl, cls: "cell-name", render: r => esc(short(r.name, 36)) }, { k: "sales", label: "Revenue", render: r => full(r.sales) }, { k: "share", label: "Share", val: r => r.sales, render: r => (div(r.sales, s.sales) * 100).toFixed(1) + "%" },
                    { k: "qty", label: "Units", render: r => num(r.qty) }, { k: "tx", label: "Txns", render: r => num(r.tx) }, { k: "lastDate", label: "Last", render: r => fdate(r.lastDate) }] });
        }

        if (D.tab === "segments") {
            const blk = (t, id) => `<div class="card xa-card"><div class="xa-body"><div class="eyebrow">${t}</div><div class="canvas-wrap h240"><canvas id="${id}"></canvas></div></div></div>`;
            el.innerHTML = `<div class="xa-grid xa-g11">${blk("By sector", "xdSec")}${blk("By sales area", "xdAr")}</div><div class="xa-grid xa-g11">${blk("By sales type", "xdTy")}${blk("Domestic vs export", "xdVo")}</div>`;
            ring("xd_sec", "xdSec", d.sectors.slice(0, 8)); ring("xd_ar", "xdAr", d.areas.slice(0, 8));
            ring("xd_ty", "xdTy", d.types.slice(0, 8)); ring("xd_vo", "xdVo", d.vouchers.slice(0, 8));
        }

        if (D.tab === "tx") {
            el.innerHTML = `<div class="xa-muted" style="margin-bottom:8px">Latest ${d.latest.length} lines. Use “All transactions CSV” above for the full list.</div><div id="xdTx"></div>`;
            XA.mountTable("xdTx", { rows: d.latest, pageSize: 15, search: r => `${r.party} ${r.invoice}`, placeholder: "Search invoice / party…",
                csv: { name: `${e.type}_${e.id}_latest`, map: r => ({ Date: r.date, Invoice: r.invoice, [isP ? "Customer" : "Product"]: r.party, Quantity: r.qty, Rate: r.rate ?? "", "Amount (₹)": r.amount, Voucher: r.voucher, Area: r.area, Sector: r.sector }) },
                cols: [{ k: "date", label: "Date", render: r => fdate(r.date) }, { k: "invoice", label: "Invoice" }, { k: "party", label: isP ? "Customer" : "Product", cls: "cell-name", render: r => esc(short(r.party, 30)) },
                    { k: "qty", label: "Qty", render: r => num(r.qty) }, { k: "rate", label: "Rate", render: r => (r.rate == null ? "—" : full(r.rate)) }, { k: "amount", label: "Amount", render: r => full(r.amount) }, { k: "voucher", label: "Type" }] });
        }
    }

    /* drawer events */
    $("xClose").addEventListener("click", XA.closeDrawer);
    $("xDrawerOv").addEventListener("click", XA.closeDrawer);
    $("xBack").addEventListener("click", XA.drawerBack);
    $("xDrawer").addEventListener("click", async ev => {
        const c = ev.target.closest("[data-dcrumb]");
        if (c) { D.stack.length = +c.dataset.dcrumb + 1; D.tab = "summary"; load(); return; }
        const t = ev.target.closest("[data-dtab]");
        if (t) { D.tab = t.dataset.dtab; drawTab(); return; }
        const g = ev.target.closest("[data-dseg] [data-g]");
        if (g) { D.gran = g.dataset.g; drawTab(); return; }
        if (ev.target.closest("#xDrCsv")) {
            const e = top(), btn = ev.target.closest("#xDrCsv");
            btn.disabled = true; btn.textContent = "Fetching…";
            try {
                const rows = await apiGet("/analytics/transactions", { ...getFilters(), [e.type === "product" ? "item_id" : "customer_id"]: e.id, limit: 50000 });
                downloadCSV(rows, `${e.type}_${e.id}_transactions`);
                toast(`CSV downloaded — ${rows.length} rows`);
            } catch (err) { toast("Export failed: " + err.message); }
            btn.disabled = false; btn.textContent = "⬇ All transactions CSV";
        }
    });
})();
