/* ════════════════════════════════════════════════════════════
   VIEWS 3 · Demand & Velocity  +  Drill-down Explorer
════════════════════════════════════════════════════════════ */
(() => {
    "use strict";
    const { S, sum, div, maxBy, minBy, short, daysBetween } = XA;
    const sgn = v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%";
    const openP = p => `data-xa-open="product:${p.itemId}" data-xa-name="${esc(p.productName)}"`;

    /* ═════════════ DEMAND & VELOCITY ═════════════ */
    async function demand(root) {
        const pd = await XA.loadProducts();
        if (!pd.products.length) return XA.empty(root);

        let basis = S.p.dBasis, note = "";
        if (basis === "qty" && sum(pd.products.map(p => p.quantity)) <= 0) { basis = "sales"; note = XA.callout("amber", "No quantity data", "Units are missing for this range, so revenue is used as the demand measure."); }
        const qty = basis === "qty", aK = qty ? "monthlyQty" : "monthlySales", tK = qty ? "quantity" : "sales";
        const fmt = qty ? v => num(v) : v => money(v), unit = qty ? "units" : "revenue";
        const nM = pd.months.length, asOf = pd.asOf;

        const D = pd.products.map(p => {
            const arr = p[aK], v = p[tK];
            return { ...p, arr, v, mom: XA.momentum(arr), perActive: div(v, p.activeMonths), recency: daysBetween(asOf, p.lastDate), cvB: qty && p.quantity > 0 ? p.cvQty : p.cvSales };
        }).sort((a, b) => b.v - a.v);
        const totalV = sum(D.map(d => d.v));

        /* seasonality by calendar month, fiscal order Apr → Mar */
        const seas = new Array(12).fill(0);
        pd.months.forEach((k, i) => { const m = +k.split("-")[1] - 1; D.forEach(d => { seas[m] += d.arr[i]; }); });
        const order = [3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2];
        const peak = maxBy(order, m => seas[m]);

        const top20 = D.slice(0, Math.max(5, Math.ceil(D.length * 0.2)));
        const consistent = minBy(top20.filter(d => d.cvB != null), d => d.cvB);
        const fastest = maxBy(D.filter(d => d.activeMonths >= Math.min(2, nM)), d => d.perActive);
        const movers = D.filter(d => d.mom.pct != null && d.mom.prev >= totalV * 0.002);
        const gain = movers.filter(d => d.mom.pct > 0).sort((a, b) => b.mom.pct - a.mom.pct).slice(0, 5);
        const lose = movers.filter(d => d.mom.pct < 0).sort((a, b) => a.mom.pct - b.mom.pct).slice(0, 5);

        const perSorted = D.map(d => d.perActive).sort((a, b) => a - b);
        const q = f => perSorted[Math.floor(perSorted.length * f)] ?? 0;
        const status = d => d.recency > 90 ? ["Dormant", "rose"] : d.perActive >= q(0.75) ? ["Fast mover", "indigo"] : d.perActive <= q(0.25) ? ["Slow mover", "slate"] : ["Steady", "sky"];

        const boxes = [
            XA.box({ tone: "amber", icon: "⚡", label: `Highest demand (${unit})`, value: fmt(D[0].v) + (qty ? " units" : ""), sub: esc(short(D[0].productName, 34)), foot: "Drill into product →", attrs: openP(D[0]) }),
            XA.box({ tone: "indigo", icon: "➤", label: "Fastest mover / month", value: fastest ? fmt(fastest.perActive) : "—", sub: fastest ? esc(short(fastest.productName, 34)) : "", foot: "Drill into product →", attrs: fastest ? openP(fastest) : "" }),
            XA.box({ tone: "sky", icon: "≈", label: "Steadiest top seller", value: consistent ? `CV ${consistent.cvB.toFixed(2)}` : "—", sub: consistent ? esc(short(consistent.productName, 34)) : "", foot: "Drill into product →", attrs: consistent ? openP(consistent) : "" }),
            XA.box({ tone: "violet", icon: "◔", label: "Peak month of the year", value: XA.MON[peak], sub: `${(div(seas[peak], sum(seas)) * 100).toFixed(0)}% of ${unit} in this month` })
        ].join("");

        const moverList = (arr, tone) => arr.length ? arr.map(d => `
            <div class="xa-mover xa-click" ${openP(d)}><span class="xa-mover-n">${esc(short(d.productName, 30))}</span>
            <span class="xa-mover-s">${XA.spark(d.arr, `var(--${tone})`, 60, 18)}</span><b class="${tone === "green" ? "pos" : "neg"}">${sgn(d.mom.pct)}</b></div>`).join("")
            : `<div class="xa-muted" style="padding:10px">Nothing to show.</div>`;

        root.innerHTML = `
            ${XA.head("Demand", "Demand &amp; velocity", "What sells the most, how fast, how steadily — and when.",
                `<span class="xa-ctl-inline">${XA.seg("dBasis", [["qty", "Units"], ["sales", "Revenue"]], S.p.dBasis)}</span>`)}
            ${note}
            <div class="xa-grid xa-g4">${boxes}</div>
            <div class="xa-grid xa-g21">
              ${XA.card({ eyebrow: `Top 15 by ${unit} · colour = momentum`, title: "Demand ranking", body: `<div class="canvas-wrap h380"><canvas id="xDem"></canvas></div>` })}
              <div class="xa-stack">
                ${XA.card({ eyebrow: "Latest vs previous period", title: "▲ Rising", body: moverList(gain, "green") })}
                ${XA.card({ eyebrow: "Latest vs previous period", title: "▼ Declining", body: moverList(lose, "red") })}
              </div>
            </div>
            ${XA.card({ eyebrow: "Calendar months in fiscal order · top 3 highlighted", title: "Seasonality", body: `<div class="canvas-wrap h260"><canvas id="xSeas"></canvas></div>` })}
            ${XA.card({ eyebrow: "Top 15 products × month", title: "Demand heatmap",
                right: `<span class="xa-ctl-inline">${XA.seg("heat", [["row", "Per product"], ["all", "Global"]], S.p.heat)}</span>`, body: `<div class="xa-heatwrap" id="xHeat"></div>` })}
            ${XA.card({ eyebrow: "Dormant = no sale in the last 90 days of range", title: `Velocity table (${D.length})`, body: `<div id="xVelTbl"></div>` })}`;

        /* ranking bars */
        const T15 = D.slice(0, 15);
        XA.chart("x_dem", "xDem", {
            type: "bar",
            data: { labels: T15.map(d => short(d.productName, 26)), datasets: [{ data: T15.map(d => d.v), borderRadius: 4, maxBarThickness: 22,
                backgroundColor: T15.map(d => (d.mom.isNew || (d.mom.pct != null && d.mom.pct > 5) ? "rgba(16,185,129,.8)" : d.mom.pct != null && d.mom.pct < -5 ? "rgba(244,63,94,.8)" : "rgba(99,102,241,.75)")) }] },
            options: { ...BASE, indexAxis: "y", onClick: XA.clickOpen("product", el => { const d = T15[el.index]; return d && { id: d.itemId, name: d.productName }; }),
                plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => { const d = T15[c.dataIndex]; return [` ${qty ? num(c.raw) + " units" : full(c.raw)}`, ` Momentum ${d.mom.isNew ? "New" : d.mom.pct == null ? "—" : sgn(d.mom.pct)}`]; } } } },
                scales: { x: { grid: { color: gc() }, ticks: { color: tc(), callback: qty ? numTick : moneyTick, font: { size: 9 } } }, y: { grid: { display: false }, ticks: { color: tc(), font: { size: 9 } } } } }
        });

        /* seasonality */
        const top3 = [...order].sort((a, b) => seas[b] - seas[a]).slice(0, 3);
        XA.chart("x_seas", "xSeas", {
            type: "bar",
            data: { labels: order.map(m => XA.MON[m]), datasets: [{ data: order.map(m => seas[m]), borderRadius: 4, backgroundColor: order.map(m => (top3.includes(m) ? "#6366F1" : "#6366F155")) }] },
            options: { ...BASE, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${qty ? num(c.raw) + " units" : full(c.raw)}` } } },
                scales: { x: { grid: { display: false }, ticks: { color: tc(), font: { size: 10 } } }, y: { grid: { color: gc() }, ticks: { color: tc(), callback: qty ? numTick : moneyTick, font: { size: 9 } } } } }
        });

        /* heatmap (last 24 months) */
        const from = Math.max(0, nM - 24), months = pd.months.slice(from), H = D.slice(0, 15);
        const gMax = Math.max(1, ...H.map(d => Math.max(...d.arr.slice(from))));
        $("xHeat").innerHTML = `<table class="xa-heat"><thead><tr><th></th>${months.map(m => `<th><span>${XA.mlabel(m)}</span></th>`).join("")}<th>Total</th></tr></thead><tbody>
            ${H.map(d => { const row = d.arr.slice(from), rMax = Math.max(1, ...row), mx = S.p.heat === "row" ? rMax : gMax;
                return `<tr><td class="xa-heat-n xa-click" ${openP(d)}>${esc(short(d.productName, 26))}</td>${row.map((v, i) =>
                    `<td class="xa-heat-c" title="${esc(d.productName)} · ${XA.mlabel(months[i])} · ${qty ? num(v) + " units" : full(v)}" style="${v > 0 ? `background:color-mix(in srgb,var(--indigo) ${Math.max(8, v / mx * 90).toFixed(0)}%,transparent)` : ""}"></td>`).join("")}<td class="xa-heat-t">${fmt(d.v)}</td></tr>`; }).join("")}
            </tbody></table>`;

        XA.mountTable("xVelTbl", {
            rows: D, sort: "v", search: r => r.productName, placeholder: "Search products…", rowAttr: r => `${openP(r)} class="xa-click"`,
            csv: { name: `demand_velocity_${basis}`, map: r => ({ Product: r.productName, "Item ID": r.itemId, [qty ? "Units" : "Revenue (₹)"]: r.v, "Per active month": +r.perActive.toFixed(2), "Active months": r.activeMonths, "Days since last sale": r.recency, "Momentum %": r.mom.pct == null ? "" : +r.mom.pct.toFixed(1), Status: status(r)[0] }) },
            cols: [
                { k: "productName", label: "Product", cls: "cell-name", render: r => esc(short(r.productName, 38)) },
                { k: "v", label: qty ? "Units" : "Revenue", render: r => fmt(r.v) },
                { k: "perActive", label: "Per active month", render: r => fmt(r.perActive) },
                { k: "activeMonths", label: "Active months", render: r => `${r.activeMonths}/${nM}${XA.progress(div(r.activeMonths, nM) * 100)}` },
                { k: "recency", label: "Last sale", render: r => `${r.recency}d ago` },
                { k: "mom", label: "Momentum", val: r => r.mom.pct, render: r => XA.growthHtml(r.mom) },
                { k: "arr", label: "Trend", sortable: false, render: r => XA.spark(r.arr, XA.trendColor(r.mom.pct)) },
                { k: "st", label: "Status", val: r => status(r)[0], render: r => `<span class="xa-pill xa-pill-${status(r)[1]}">${status(r)[0]}</span>` }
            ]
        });
    }

    /* ═════════════ DRILL-DOWN EXPLORER ═════════════ */
    async function explorer(root) {
        const [pd, cd] = await Promise.all([XA.loadProducts(), XA.loadCustomers()]);
        const P = pd.products, C = cd.customers, totP = sum(P.map(p => p.sales)), totC = sum(C.map(c => c.sales));
        const recent = (XA.recent && XA.recent.get()) || [];

        root.innerHTML = `
            ${XA.head("Explore", "Drill-down explorer", "Search any product or customer, then drill into trend, buyers, segments and transactions.")}
            <div class="card xa-explore-bar">
              <span class="xa-explore-ico">⌕</span>
              <input id="xExpQ" class="xa-explore-in" placeholder="Search products or customers…" autocomplete="off">
              <kbd class="xa-kbd">Ctrl K</kbd>
            </div>
            ${recent.length ? `<div class="xa-recent"><span>Recently viewed</span>${recent.map(r => `<a class="xa-chip-link" data-xa-open="${r.type}:${r.id}" data-xa-name="${esc(r.name)}">${r.type === "product" ? "◇" : "◎"} ${esc(short(r.name, 28))}</a>`).join("")}</div>` : ""}
            <div class="xa-grid xa-g11">
              ${XA.card({ eyebrow: `${P.length} products`, title: "Products", body: `<div id="xExpP" class="xa-ents"></div>` })}
              ${XA.card({ eyebrow: `${C.length} customers`, title: "Customers", body: `<div id="xExpC" class="xa-ents"></div>` })}
            </div>
            ${XA.callout("indigo", "Tip", "Inside a drill-down you can keep going — click a customer in a product's buyer list (or a product in a customer's list) to hop across. Use the breadcrumb or ← to go back.")}`;

        const row = (type, id, name, sales, tot, arr) => `
            <div class="xa-ent xa-click" data-xa-open="${type}:${id}" data-xa-name="${esc(name)}">
              <span class="xa-ent-n">${esc(short(name, 34))}</span>
              <span class="xa-ent-s">${XA.spark(arr, "var(--indigo)", 70, 20)}</span>
              <span class="xa-ent-v">${money(sales)}<small>${(div(sales, tot) * 100).toFixed(1)}%</small></span></div>`;
        const draw = q => {
            const f = s => !q || s.toLowerCase().includes(q);
            const pp = P.filter(p => f(p.productName)), cc = C.filter(c => f(c.customerName));
            $("xExpP").innerHTML = pp.slice(0, 14).map(p => row("product", p.itemId, p.productName, p.sales, totP, p.monthlySales)).join("") || `<div class="xa-muted">No products match.</div>`;
            $("xExpC").innerHTML = cc.slice(0, 14).map(c => row("customer", c.customerId, c.customerName, c.sales, totC, c.monthlySales)).join("") || `<div class="xa-muted">No customers match.</div>`;
        };
        draw("");
        $("xExpQ").addEventListener("input", e => draw(e.target.value.trim().toLowerCase()));
    }

    S.views.demand = { title: "Demand & Velocity", render: demand };
    S.views.explorer = { title: "Drill-down Explorer", render: explorer };
})();
