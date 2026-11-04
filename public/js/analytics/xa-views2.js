/* ════════════════════════════════════════════════════════════
   VIEWS 2 · Pareto (80/20 · 90/10)  +  Customer 360
════════════════════════════════════════════════════════════ */
(() => {
    "use strict";
    const { S, sum, div, maxBy, short, fdate } = XA;
    const avg = a => (a.length ? sum(a) / a.length : 0);

    /* ═════════════ PARETO ═════════════ */
    async function pareto(root) {
        const p = S.p, mk = p.pMetric === "qty" ? "qty" : "sales";
        const mLbl = mk === "qty" ? "units" : "revenue", fmt = mk === "qty" ? v => num(v) : v => money(v);
        let rows = [], label = p.pEntity;

        if (p.pEntity === "products") {
            const d = await XA.loadProducts();
            rows = d.products.map(x => ({ kind: "product", id: x.itemId, name: x.productName, sales: x.sales, qty: x.quantity }));
        } else if (p.pEntity === "customers") {
            const d = await XA.loadCustomers();
            rows = d.customers.map(x => ({ kind: "customer", id: x.customerId, name: x.customerName, sales: x.sales, qty: x.quantity }));
        } else {
            const dim = p.pEntity === "sectors" ? "sector" : "sales_area", kind = p.pEntity === "sectors" ? "sector" : "area";
            const d = await apiGet(`/sales/by/${dim}`, { ...getFilters(), limit: 100 });
            rows = d.map(x => ({ kind, id: null, name: x.name, sales: x.sales, qty: x.quantity }));
            label = p.pEntity === "sectors" ? "sectors" : "sales areas";
        }

        rows = rows.filter(r => r[mk] > 0).sort((a, b) => b[mk] - a[mk]);
        if (!rows.length) return XA.empty(root);

        const T = p.pT, total = sum(rows.map(r => r[mk]));
        let cum = 0;
        const R = rows.map((r, i) => {
            const before = cum / total * 100; cum += r[mk];
            return { ...r, v: r[mk], rank: i + 1, share: r[mk] / total * 100, cumBefore: before, cum: cum / total * 100, core: before < T };
        });
        const N = R.length, nT = R.filter(r => r.core).length;
        const topShare = q => sum(R.slice(0, Math.max(1, Math.ceil(N * q / 100))).map(r => r.v)) / total * 100;
        const gini = (() => { const a = R.map(r => r.v).sort((x, y) => x - y), n = a.length; let w = 0; a.forEach((v, i) => (w += (i + 1) * v)); return (2 * w) / (n * sum(a)) - (n + 1) / n; })();

        const act = r => {
            if (r.kind === "product" || r.kind === "customer") XA.open(r.kind, r.id, r.name);
            else XA.setFilter(r.kind, r.name);
        };
        const tickFn = mk === "qty" ? numTick : moneyTick;

        const controls = `<div class="xa-controls">
            <div class="xa-ctl"><span>Analyse</span>${XA.seg("pEntity", [["products", "Products"], ["customers", "Customers"], ["sectors", "Sectors"], ["areas", "Sales areas"]], p.pEntity)}</div>
            <div class="xa-ctl"><span>Measure</span>${XA.seg("pMetric", [["sales", "Revenue"], ["qty", "Units"]], p.pMetric)}</div>
            <div class="xa-ctl"><span>Vital-few threshold</span>${XA.seg("pT", [[70, "70%"], [80, "80%"], [90, "90%"], [95, "95%"]], p.pT)}</div></div>`;

        root.innerHTML = `
            ${XA.head("Concentration", "Pareto analysis · 80/20 &amp; 90/10", "How few " + label + " drive most of the " + mLbl + "?")}
            ${XA.card({ eyebrow: "Settings", title: "What to analyse", body: controls })}
            <div class="xa-grid xa-g4">
              ${XA.box({ tone: "indigo", icon: "◉", label: `Vital few (${T}% of ${mLbl})`, value: `${nT} of ${N}`, sub: `${(nT / N * 100).toFixed(0)}% of ${label} deliver ${T}% of ${mLbl}` })}
              ${XA.box({ tone: "sky", icon: "⑩", label: "Top 10% of " + label, value: topShare(10).toFixed(1) + "%", sub: `of ${mLbl} (${Math.max(1, Math.ceil(N * 0.1))} items)` })}
              ${XA.box({ tone: "amber", icon: "⑳", label: "Top 20% of " + label, value: topShare(20).toFixed(1) + "%", sub: `of ${mLbl} (${Math.max(1, Math.ceil(N * 0.2))} items)` })}
              ${XA.box({ tone: "violet", icon: "◔", label: "Concentration (Gini)", value: gini.toFixed(2), sub: gini > 0.7 ? "Very concentrated" : gini > 0.5 ? "Concentrated" : "Fairly spread" })}
            </div>
            ${XA.card({ eyebrow: `Top ${Math.min(N, 40)} of ${N} · bars inside the threshold are highlighted`, title: "Pareto chart", body: `<div class="canvas-wrap h380"><canvas id="xPar"></canvas></div>` })}
            <div class="xa-grid xa-g11">
              ${XA.card({ eyebrow: "Share by 10% band of " + label, title: "Decile distribution", body: `<div class="canvas-wrap h300"><canvas id="xDec"></canvas></div>` })}
              ${XA.card({ eyebrow: "Closer to the top-left = more concentrated", title: "Concentration curve", body: `<div class="canvas-wrap h300"><canvas id="xLor"></canvas></div>` })}
            </div>
            ${XA.card({ eyebrow: "Click a row to drill down" + (R[0].kind === "sector" || R[0].kind === "area" ? " (filters the whole dashboard)" : ""), title: `Ranked ${label}`, body: `<div id="xParTbl"></div>` })}`;

        const S40 = R.slice(0, 40);
        XA.chart("x_par", "xPar", {
            type: "bar",
            data: {
                labels: S40.map(r => short(r.name, 16)),
                datasets: [
                    { type: "line", label: "Cumulative %", data: S40.map(r => r.cum), yAxisID: "y2", borderColor: "#F59E0B", backgroundColor: "#F59E0B", tension: 0.25, pointRadius: 2, borderWidth: 2, order: 0 },
                    { type: "line", label: `${T}% line`, data: S40.map(() => T), yAxisID: "y2", borderColor: tc(), borderDash: [5, 4], pointRadius: 0, borderWidth: 1, order: 0 },
                    { label: mk === "qty" ? "Units" : "Revenue", data: S40.map(r => r.v), backgroundColor: S40.map(r => (r.core ? "#6366F1CC" : "#64748B66")), borderRadius: 3, order: 1 }
                ]
            },
            options: {
                ...BASE, onClick: (_e, els) => { if (els.length) act(S40[els[0].index]); },
                plugins: { legend: { display: true, position: "top", labels: { color: tc(), boxWidth: 10, font: { size: 10 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${c.dataset.yAxisID === "y2" ? c.raw.toFixed(1) + "%" : (mk === "qty" ? num(c.raw) : full(c.raw))}` } } },
                scales: {
                    x: { grid: { display: false }, ticks: { color: tc(), font: { size: 8 }, maxRotation: 60 } },
                    y: { grid: { color: gc() }, ticks: { color: tc(), callback: tickFn, font: { size: 9 } } },
                    y2: { position: "right", min: 0, max: 100, grid: { display: false }, ticks: { color: tc(), callback: v => v + "%", font: { size: 9 } } }
                }
            }
        });

        const dec = Array.from({ length: 10 }, (_, d) => sum(R.slice(Math.floor(N * d / 10), Math.floor(N * (d + 1) / 10)).map(r => r.v)) / total * 100);
        let c2 = 0; const decCum = dec.map(v => (c2 += v));
        XA.chart("x_dec", "xDec", {
            type: "bar",
            data: {
                labels: dec.map((_, i) => `${i * 10}–${(i + 1) * 10}%`),
                datasets: [
                    { type: "line", label: "Cumulative", data: decCum, yAxisID: "y2", borderColor: "#F59E0B", pointRadius: 3, borderWidth: 2, tension: 0.2 },
                    { label: "Share", data: dec, backgroundColor: dec.map((_, i) => (i === 0 ? "#6366F1" : "#6366F155")), borderRadius: 4 }
                ]
            },
            options: {
                ...BASE,
                plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${c.raw.toFixed(1)}%` } } },
                scales: {
                    x: { grid: { display: false }, ticks: { color: tc(), font: { size: 9 } }, title: { display: true, text: `${label} ranked best → worst`, color: tc(), font: { size: 10 } } },
                    y: { grid: { color: gc() }, ticks: { color: tc(), callback: v => v + "%", font: { size: 9 } } },
                    y2: { position: "right", min: 0, max: 100, grid: { display: false }, ticks: { color: tc(), callback: v => v + "%", font: { size: 9 } } }
                }
            }
        });

        const lor = [{ x: 0, y: 0 }].concat(R.map((r, i) => ({ x: (i + 1) / N * 100, y: r.cum })));
        XA.chart("x_lor", "xLor", {
            type: "scatter",
            data: {
                datasets: [
                    { label: "Actual", data: lor, showLine: true, borderColor: "#6366F1", backgroundColor: "#6366F122", fill: true, pointRadius: 0, borderWidth: 2.5, tension: 0.1 },
                    { label: "Perfect equality", data: [{ x: 0, y: 0 }, { x: 100, y: 100 }], showLine: true, borderColor: tc(), borderDash: [5, 4], pointRadius: 0, borderWidth: 1 }
                ]
            },
            options: {
                ...BASE,
                plugins: { legend: { display: true, position: "top", labels: { color: tc(), boxWidth: 10, font: { size: 10 } } }, tooltip: { callbacks: { label: c => ` ${c.parsed.x.toFixed(0)}% of ${label} → ${c.parsed.y.toFixed(0)}% of ${mLbl}` } } },
                scales: {
                    x: { min: 0, max: 100, grid: { color: gc() }, ticks: { color: tc(), callback: v => v + "%", font: { size: 9 } }, title: { display: true, text: `% of ${label}`, color: tc(), font: { size: 10 } } },
                    y: { min: 0, max: 100, grid: { color: gc() }, ticks: { color: tc(), callback: v => v + "%", font: { size: 9 } }, title: { display: true, text: `% of ${mLbl}`, color: tc(), font: { size: 10 } } }
                }
            }
        });

        XA.mountTable("xParTbl", {
            rows: R, sort: "rank", dir: 1, search: r => r.name, placeholder: "Search " + label + "…",
            csv: { name: `pareto_${p.pEntity}_${mk}`, map: r => ({ Rank: r.rank, Name: r.name, [mk === "qty" ? "Units" : "Revenue (₹)"]: r.v, "Share %": +r.share.toFixed(2), "Cumulative %": +r.cum.toFixed(2), Group: r.core ? "Vital few" : "Useful many" }) },
            rowAttr: r => (r.kind === "product" || r.kind === "customer" ? `data-xa-open="${r.kind}:${r.id}" data-xa-name="${esc(r.name)}" class="xa-click"` : `data-xa-filter="${r.kind}|${esc(r.name)}" class="xa-click"`),
            cols: [
                { k: "rank", label: "#" },
                { k: "name", label: "Name", cls: "cell-name", render: r => esc(short(r.name, 44)) },
                { k: "v", label: mk === "qty" ? "Units" : "Revenue", render: r => (mk === "qty" ? num(r.v) : full(r.v)) },
                { k: "share", label: "Share", render: r => r.share.toFixed(1) + "%" },
                { k: "cum", label: "Cumulative", render: r => `${r.cum.toFixed(1)}%${XA.progress(r.cum, r.core ? "var(--indigo)" : "var(--text-muted)")}` },
                { k: "core", label: "Group", val: r => (r.core ? 1 : 0), render: r => (r.core ? `<span class="xa-abc xa-abc-A">Vital few</span>` : `<span class="xa-abc xa-abc-C">Useful many</span>`) }
            ]
        });
    }

    /* ═════════════ CUSTOMER 360 ═════════════ */
    async function c360(root) {
        const cd = await XA.loadCustomers();
        if (!cd.customers.length) return XA.empty(root);

        const C = XA.enrichCustomers(cd), total = sum(C.map(c => c.sales)), best = C[0], nM = cd.months.length;
        const segNames = Object.keys(XA.SEGS);
        const segs = segNames.map(n => { const a = C.filter(c => c.seg === n); return { n, cnt: a.length, sales: sum(a.map(c => c.sales)) }; });
        const tierCnt = t => C.filter(c => c.tier === t).length;
        const open = c => `data-xa-open="customer:${c.customerId}" data-xa-name="${esc(c.customerName)}"`;
        const filt = S.p.cSeg;
        const rowsT = filt ? C.filter(c => c.seg === filt) : C;

        const hero = `
            <section class="card xa-hero">
              <div class="xa-hero-av">${esc(XA.initials(best.customerName))}</div>
              <div class="xa-hero-main">
                <div class="eyebrow">♛ Best customer · #1 by revenue</div>
                <h3>${esc(best.customerName)}</h3>
                <div class="xa-chips">${XA.abcBadge(best.tier)}${XA.segBadge(best.seg)}<span>Active ${best.activeMonths} of ${nM} months</span><span>First sale ${fdate(best.firstDate)}</span></div>
                <div class="xa-runners">${C.slice(1, 3).map((c, i) => `<a class="xa-link" ${open(c)}>#${i + 2} ${esc(short(c.customerName, 26))} · ${money(c.sales)}</a>`).join("")}</div>
              </div>
              <div class="xa-hero-stats">
                <div><b>${money(best.sales)}</b><span>Revenue</span></div>
                <div><b>${best.share.toFixed(1)}%</b><span>Share of sales</span></div>
                <div><b>${num(best.invoiceCount)}</b><span>Invoices</span></div>
                <div><b>${num(best.productCount)}</b><span>Products bought</span></div>
                <div><b>${money(best.aov)}</b><span>Avg order value</span></div>
                <div><b>${best.recency}d</b><span>Since last order</span></div>
              </div>
              <button class="btn-primary" ${open(best)}>Open 360° profile →</button>
            </section>`;

        const segCards = segs.map(s => `
            <button class="xa-segcard ${filt === s.n ? "on" : ""}" data-cseg="${esc(s.n)}" style="--sc:${XA.SEGS[s.n].c}">
              <span class="xa-segcard-t">${s.n}</span><b>${s.cnt}</b>
              <span class="xa-segcard-s">${money(s.sales)} · ${(div(s.sales, total) * 100).toFixed(0)}%</span>
              <span class="xa-segcard-d">${XA.SEGS[s.n].d}</span></button>`).join("");

        root.innerHTML = `
            ${XA.head("Customers", "Customer 360", "Who your best customers are, who is slipping away, and how the base is growing.")}
            ${hero}
            <div class="xa-grid xa-g4">
              ${XA.box({ tone: "indigo", icon: "A", label: "Tier A customers", value: tierCnt("A"), sub: "make up the top 80% of revenue" })}
              ${XA.box({ tone: "sky", icon: "B", label: "Tier B customers", value: tierCnt("B"), sub: "next 15% of revenue" })}
              ${XA.box({ tone: "violet", icon: "C", label: "Tier C customers", value: tierCnt("C"), sub: "last 5% of revenue" })}
              ${XA.box({ tone: "rose", icon: "!", label: "At-risk revenue", value: money(segs.find(s => s.n === "At Risk").sales), sub: `${segs.find(s => s.n === "At Risk").cnt} customers gone quiet` })}
            </div>
            ${XA.card({ eyebrow: "Recency · Frequency · Monetary — click to filter the table", title: "RFM segments", body: `<div class="xa-segcards">${segCards}</div>` })}
            <div class="xa-grid xa-g21">
              ${XA.card({ eyebrow: "x = invoices · y = revenue · size = recency", title: "Customer map", body: `<div class="canvas-wrap h340"><canvas id="xRfm"></canvas></div>` })}
              ${XA.card({ eyebrow: "Revenue by segment", title: "Segment mix", body: `<div class="donut-wrap"><canvas id="xSegDonut"></canvas></div><div class="legend" id="xSegLegend"></div>` })}
            </div>
            ${XA.card({ eyebrow: "First purchase within the selected range", title: "Customer base over time", body: `<div class="canvas-wrap h300"><canvas id="xBase"></canvas></div>` })}
            ${XA.card({ eyebrow: filt ? `Segment: ${filt}` : "All customers", title: `Customer directory (${rowsT.length})`,
                right: filt ? `<button class="btn-ghost xa-mini" data-cseg-clear>✕ Clear filter</button>` : "", body: `<div id="xCustTbl"></div>` })}`;

        XA.chart("x_rfm", "xRfm", {
            type: "bubble",
            data: { datasets: [{ data: C.map(c => ({ x: c.invoiceCount, y: c.sales, r: 4 + c.R * 2.4 })), backgroundColor: C.map(c => XA.SEGS[c.seg].c + "88"), borderColor: C.map(c => XA.SEGS[c.seg].c), borderWidth: 1 }] },
            options: {
                ...BASE, onClick: XA.clickOpen("customer", el => { const c = C[el.index]; return c && { id: c.customerId, name: c.customerName }; }),
                plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => { const k = C[c.dataIndex]; return [` ${short(k.customerName, 36)}`, ` ${k.seg}`, ` ${full(k.sales)} · ${k.invoiceCount} invoices`, ` Last order ${k.recency}d ago`]; } } } },
                scales: {
                    x: { title: { display: true, text: "Invoices (frequency)", color: tc(), font: { size: 10 } }, grid: { color: gc() }, ticks: { color: tc(), font: { size: 9 } } },
                    y: { title: { display: true, text: "Revenue (₹)", color: tc(), font: { size: 10 } }, grid: { color: gc() }, ticks: { color: tc(), callback: moneyTick, font: { size: 9 } } }
                }
            }
        });

        const sd = segs.filter(s => s.sales > 0);
        XA.chart("x_segd", "xSegDonut", {
            type: "doughnut",
            data: { labels: sd.map(s => s.n), datasets: [{ data: sd.map(s => s.sales), backgroundColor: sd.map(s => XA.SEGS[s.n].c), borderWidth: 0, hoverOffset: 6 }] },
            options: { ...BASE, cutout: "68%", plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.label}: ${full(c.raw)}` } } } }
        });
        $("xSegLegend").innerHTML = sd.map(s => `<span><i style="background:${XA.SEGS[s.n].c}"></i>${s.n} ${pct(s.sales, total)}</span>`).join("");

        const newBy = cd.months.map(() => 0), act = cd.months.map(() => 0);
        C.forEach(c => { const f = c.monthlySales.findIndex(v => v !== 0); if (f >= 0) newBy[f]++; c.monthlySales.forEach((v, i) => { if (v !== 0) act[i]++; }); });
        XA.chart("x_base", "xBase", {
            type: "bar",
            data: {
                labels: cd.months.map(XA.mlabel),
                datasets: [
                    { type: "line", label: "Active customers", data: act, borderColor: "#F59E0B", pointRadius: 2, borderWidth: 2, tension: 0.25, order: 0 },
                    { label: "First purchase in range", data: newBy, backgroundColor: "#8B5CF6CC", borderRadius: 3, stack: "s" },
                    { label: "Returning", data: act.map((a, i) => a - newBy[i]), backgroundColor: "#0EA5E9AA", borderRadius: 3, stack: "s" }
                ]
            },
            options: {
                ...BASE, plugins: { legend: { display: true, position: "top", labels: { color: tc(), boxWidth: 10, font: { size: 10 } } } },
                scales: { x: { stacked: true, grid: { display: false }, ticks: { color: tc(), font: { size: 9 }, maxTicksLimit: 18 } }, y: { stacked: true, grid: { color: gc() }, ticks: { color: tc(), precision: 0, font: { size: 9 } } } }
            }
        });

        XA.mountTable("xCustTbl", {
            rows: rowsT, sort: "sales", search: r => r.customerName, placeholder: "Search customers…",
            rowAttr: r => `${open(r)} class="xa-click"`,
            csv: { name: "customer_360", map: r => ({ Rank: r.rank, Customer: r.customerName, "Customer ID": r.customerId, Tier: r.tier, Segment: r.seg, "Revenue (₹)": r.sales, "Share %": +r.share.toFixed(2), Invoices: r.invoiceCount, Products: r.productCount, "Avg order (₹)": r.aov, "Last purchase": r.lastDate, "Days since": r.recency, R: r.R, F: r.F, M: r.M }) },
            cols: [
                { k: "rank", label: "#" },
                { k: "customerName", label: "Customer", cls: "cell-name", render: r => esc(short(r.customerName, 36)) },
                { k: "tier", label: "Tier", render: r => XA.abcBadge(r.tier) },
                { k: "seg", label: "Segment", render: r => XA.segBadge(r.seg) },
                { k: "sales", label: "Revenue", render: r => full(r.sales) },
                { k: "share", label: "Share", render: r => r.share.toFixed(1) + "%" },
                { k: "invoiceCount", label: "Invoices", render: r => num(r.invoiceCount) },
                { k: "productCount", label: "Products", render: r => num(r.productCount) },
                { k: "aov", label: "Avg order", render: r => money(r.aov) },
                { k: "recency", label: "Last order", render: r => `${r.recency}d ago` },
                { k: "monthlySales", label: "Trend", sortable: false, render: r => XA.spark(r.monthlySales, XA.trendColor(r.mom.pct)) }
            ]
        });
    }

    S.views.pareto = { title: "Pareto 80/20", render: pareto };
    S.views.c360 = { title: "Customer 360", render: c360 };
})();
