/* ════════════════════════════════════════════════════════════
   VIEWS 1 · Smart Insights  +  ABC-XYZ Matrix
════════════════════════════════════════════════════════════ */
(() => {
    "use strict";
    const { S, sum, div, maxBy, minBy, short, fdate } = XA;
    const sgn = v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%";
    const openP = p => (p ? `data-xa-open="product:${p.itemId}" data-xa-name="${esc(p.productName)}"` : "");
    const openC = c => (c ? `data-xa-open="customer:${c.customerId}" data-xa-name="${esc(c.customerName)}"` : "");
    const ABC_COL = { A: "#6366F1", B: "#0EA5E9", C: "#8B5CF6" };

    /* ═════════════ SMART INSIGHTS ═════════════ */
    async function smart(root) {
        const [pd, cd] = await Promise.all([XA.loadProducts(), XA.loadCustomers()]);
        if (!pd.products.length) return XA.empty(root);

        const P = XA.enrichProducts(pd), C = XA.enrichCustomers(cd);
        const total = sum(P.map(p => p.sales));
        const bestC = maxBy(C, c => c.sales), bestP = maxBy(P, p => p.sales), topD = maxBy(P, p => p.quantity);
        const movers = P.filter(p => p.mom.pct != null && p.mom.prev >= total * 0.002);
        const rising = maxBy(movers.filter(p => p.mom.pct > 0), p => p.mom.pct);
        const falling = minBy(movers.filter(p => p.mom.pct < 0), p => p.mom.pct);
        const cs = C.slice().sort((a, b) => b.sales - a.sales), n20 = Math.max(1, Math.ceil(cs.length * 0.2));
        const top20 = div(sum(cs.slice(0, n20).map(c => c.sales)), sum(cs.map(c => c.sales))) * 100;

        const boxes = [
            XA.box({ tone: "indigo", icon: "♛", label: "Best customer", value: bestC ? money(bestC.sales) : "—",
                sub: bestC ? `${esc(short(bestC.customerName, 28))} · ${bestC.share.toFixed(1)}% of sales` : "", foot: "Open 360° profile →", attrs: openC(bestC) }),
            XA.box({ tone: "sky", icon: "★", label: "Best product", value: bestP ? money(bestP.sales) : "—",
                sub: bestP ? esc(short(bestP.productName, 34)) : "", foot: "Drill into product →", attrs: openP(bestP) }),
            XA.box({ tone: "amber", icon: "⚡", label: "Top demand", value: topD ? `${num(topD.quantity)} units` : "—",
                sub: topD ? esc(short(topD.productName, 34)) : "", foot: "Drill into product →", attrs: openP(topD) }),
            XA.box({ tone: "emerald", icon: "▲", label: "Rising star", value: rising ? sgn(rising.mom.pct) : "—",
                sub: rising ? esc(short(rising.productName, 34)) : "No clear riser yet", foot: "Drill into product →", attrs: openP(rising) }),
            XA.box({ tone: "rose", icon: "▼", label: "Biggest decline", value: falling ? sgn(falling.mom.pct) : "—",
                sub: falling ? esc(short(falling.productName, 34)) : "Nothing declining", foot: "Drill into product →", attrs: openP(falling) }),
            XA.box({ tone: "violet", icon: "◔", label: "Concentration", value: `${top20.toFixed(0)}%`,
                sub: `of sales from top 20% of customers (${n20})`, foot: "See Pareto →", attrs: `data-xa-view="pareto"` })
        ].join("");

        /* treemap */
        const sorted = P.slice().sort((a, b) => b.sales - a.sales), T = sorted.slice(0, 28), rest = sorted.slice(28);
        const tm = T.map(p => ({
            name: p.productName, v: p.sales, g: p.mom.isNew ? 40 : p.mom.pct, attrs: openP(p),
            sub: `${(div(p.sales, total) * 100).toFixed(1)}% · ${p.mom.isNew ? "New" : p.mom.pct == null ? "—" : sgn(p.mom.pct)}`
        }));
        if (rest.length) tm.push({ name: `${rest.length} other products`, v: sum(rest.map(p => p.sales)), others: true, sub: `${(div(sum(rest.map(p => p.sales)), total) * 100).toFixed(1)}%` });

        /* callouts */
        const cell = c => P.filter(p => p.cell === c);
        const AX = cell("AX"), AZ = cell("AZ"), CZ = cell("CZ");
        const rev = a => (div(sum(a.map(p => p.sales)), total) * 100).toFixed(1);
        const atRisk = C.filter(c => c.seg === "At Risk"), champs = C.filter(c => c.seg === "Champions");
        const decl = movers.filter(p => p.mom.pct < -20);
        const go = (v, t, cellKey = "") => `<a class="xa-link" data-xa-view="${v}" ${cellKey ? `data-xa-cell="${cellKey}"` : ""}>${t} →</a>`;
        const list = [];
        if (AX.length) list.push(XA.callout("indigo", `Protect ${AX.length} AX product${AX.length > 1 ? "s" : ""}`, `High value with steady demand — ${rev(AX)}% of revenue. Never let these stock out.`, go("matrix", "Open matrix", "AX")));
        if (AZ.length) list.push(XA.callout("amber", `${AZ.length} high-value product${AZ.length > 1 ? "s" : ""} with erratic demand`, `AZ items carry ${rev(AZ)}% of revenue but are hard to forecast — agree call-offs or hold a buffer.`, go("matrix", "Review AZ", "AZ")));
        if (CZ.length) list.push(XA.callout("slate", `${CZ.length} long-tail CZ product${CZ.length > 1 ? "s" : ""}`, `Only ${rev(CZ)}% of revenue and unpredictable — candidates to discontinue or make-to-order.`, go("matrix", "Review CZ", "CZ")));
        if (atRisk.length) list.push(XA.callout("rose", `${atRisk.length} customer${atRisk.length > 1 ? "s" : ""} at risk`, `They used to buy often but have gone quiet — ${(div(sum(atRisk.map(c => c.sales)), sum(C.map(c => c.sales))) * 100).toFixed(1)}% of revenue is exposed.`, go("c360", "Win them back")));
        if (champs.length) list.push(XA.callout("emerald", `${champs.length} champion customer${champs.length > 1 ? "s" : ""}`, `Recent, frequent and high spend. Protect these relationships first.`, go("c360", "See customers")));
        if (decl.length) list.push(XA.callout("rose", `${decl.length} product${decl.length > 1 ? "s" : ""} down more than 20%`, `Momentum is negative versus the previous period — check pricing, stock-outs or lost accounts.`, go("demand", "Demand view")));
        if (top20 > 80) list.push(XA.callout("amber", "Dependency risk", `${top20.toFixed(0)}% of sales come from the top 20% of customers — diversification would reduce risk.`, go("pareto", "See Pareto")));
        if (pd.months.length < 6) list.push(XA.callout("slate", "Short history", `Only ${pd.months.length} month(s) in range — XYZ and momentum are more reliable with 6+ months.`));
        if (!list.length) list.push(XA.callout("indigo", "All clear", "No notable risks detected for the current filters."));

        /* mini ABC-XYZ */
        const mini = ["A", "B", "C"].map(a => ["X", "Y", "Z"].map(x => {
            const arr = cell(a + x), share = div(sum(arr.map(p => p.sales)), total);
            return `<button class="xa-mini-cell" data-xa-view="matrix" data-xa-cell="${a + x}" style="--h:${(0.08 + share * 0.9).toFixed(2)}"><b>${a + x}</b><span>${arr.length}</span></button>`;
        }).join("")).join("");

        root.innerHTML = `
            ${XA.head("Smart Insights", "Your business at a glance", "Auto-generated from the current filters — click any tile to drill down.")}
            <div class="xa-grid xa-g6">${boxes}</div>
            <div class="xa-grid xa-g21">
              ${XA.card({ eyebrow: "Size = revenue · Colour = momentum", title: "Product performance map",
                    right: `<span class="xa-legend"><i style="background:#047857"></i>Growing <i style="background:#BE123C"></i>Declining <i style="background:#475569"></i>Flat / n.a.</span>`,
                    body: `<div class="xa-treemap">${XA.treemap(tm)}</div>` })}
              ${XA.card({ eyebrow: "Auto-generated", title: "Recommended actions", body: `<div class="xa-callouts">${list.join("")}</div>` })}
            </div>
            <div class="xa-grid xa-g21">
              ${XA.card({ eyebrow: "Growth × revenue · bubble = units", title: "Portfolio matrix", body: `<div class="canvas-wrap h340"><canvas id="xPort"></canvas></div>` })}
              ${XA.card({ eyebrow: "Click a cell to open the matrix", title: "ABC-XYZ snapshot (product count)",
                    body: `<div class="xa-mini-grid">${mini}</div><p class="xa-note">Rows: A = top ${S.p.abcA}% of ${S.p.abcBasis === "qty" ? "units" : "revenue"}, B = next, C = tail. Columns: X stable · Y variable · Z erratic demand.</p>` })}
            </div>`;

        /* portfolio bubble chart */
        const pts = P.filter(p => p.sales > 0).map(p => ({
            p, x: Math.max(-100, Math.min(200, p.mom.isNew ? 100 : (p.mom.pct ?? 0))), y: p.sales
        }));
        const maxQ = Math.max(1, ...pts.map(q => q.p.quantity));
        pts.forEach(q => { q.r = 4 + 14 * Math.sqrt(div(Math.max(q.p.quantity, 0), maxQ)); });
        const sortedY = pts.map(q => q.y).sort((a, b) => a - b), med = sortedY[Math.floor(sortedY.length / 2)] || 0;
        const col = q => (q.x >= 0 ? (q.y >= med ? "#6366F1" : "#F59E0B") : (q.y >= med ? "#0EA5E9" : "#64748B"));
        XA.chart("x_port", "xPort", {
            type: "bubble", plugins: [XA.guides],
            data: { datasets: [{ data: pts, backgroundColor: pts.map(q => col(q) + "99"), borderColor: pts.map(col), borderWidth: 1 }] },
            options: {
                ...BASE, onClick: XA.clickOpen("product", el => { const q = pts[el.index]; return q && { id: q.p.itemId, name: q.p.productName }; }),
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: c => { const q = pts[c.dataIndex]; return [` ${short(q.p.productName, 40)}`, ` Sales ${full(q.p.sales)}`, ` Momentum ${q.p.mom.isNew ? "New" : q.p.mom.pct == null ? "—" : sgn(q.p.mom.pct)}`]; } } },
                    xaGuides: { v: [{ at: 0 }], h: [{ at: med }], corners: [
                        { text: "★ STARS", right: true, color: "#6366F1" }, { text: "CASH COWS", color: "#0EA5E9" },
                        { text: "RISING · SMALL", right: true, bottom: true, color: "#F59E0B" }, { text: "DOGS · FADING", bottom: true, color: "#64748B" }] }
                },
                scales: {
                    x: { min: -115, max: 215, title: { display: true, text: "Momentum vs previous period (%)", color: tc(), font: { size: 10 } }, grid: { color: gc() }, ticks: { color: tc(), font: { size: 9 } } },
                    y: { title: { display: true, text: "Revenue (₹)", color: tc(), font: { size: 10 } }, grid: { color: gc() }, ticks: { color: tc(), callback: moneyTick, font: { size: 9 } } }
                }
            }
        });
    }

    /* ═════════════ ABC-XYZ MATRIX ═════════════ */
    async function matrix(root) {
        const pd = await XA.loadProducts();
        if (!pd.products.length) return XA.empty(root);

        const p = S.p, P = XA.enrichProducts(pd);
        const key = p.abcBasis === "qty" ? "quantity" : "sales", basisLbl = p.abcBasis === "qty" ? "units" : "revenue";
        const tot = sum(P.map(x => x[key])), N = P.length;
        const cells = {};
        ["A", "B", "C"].forEach(a => ["X", "Y", "Z"].forEach(x => (cells[a + x] = [])));
        P.forEach(x => cells[x.cell].push(x));
        const cShare = c => div(sum(cells[c].map(x => x[key])), tot);
        if (!p.mCell || !cells[p.mCell] || !cells[p.mCell].length) p.mCell = maxBy(Object.keys(cells), c => cShare(c));

        const rowsDef = [["A", "High value", `top ${p.abcA}% of ${basisLbl}`], ["B", "Medium value", `next ${p.abcB - p.abcA}%`], ["C", "Low value", `last ${100 - p.abcB}%`]];
        const colsDef = [["X", "Stable", `CV ≤ ${p.xyzX}`], ["Y", "Variable", `CV ≤ ${p.xyzY}`], ["Z", "Erratic", `CV > ${p.xyzY}`]];

        const grid = `<div class="xa-matrix"><div></div>${colsDef.map(([c, t, s]) => `<div class="xa-mx-col"><b>${c}</b> ${t}<small>${s}</small></div>`).join("")}
            ${rowsDef.map(([a, t, s]) => `<div class="xa-mx-row"><b>${a}</b> ${t}<small>${s}</small></div>` +
                colsDef.map(([x]) => { const c = a + x, arr = cells[c];
                    return `<button class="xa-mx-cell ${p.mCell === c ? "sel" : ""}" data-cell="${c}" style="--h:${(0.06 + cShare(c) * 0.9).toFixed(2)}">
                        <span class="xa-mx-code">${c}</span><span class="xa-mx-n">${arr.length}</span><span class="xa-mx-l">products</span>
                        <span class="xa-mx-s">${(cShare(c) * 100).toFixed(1)}% of ${basisLbl}</span></button>`; }).join("")).join("")}</div>`;

        const [ct, cd] = XA.CELLS[p.mCell];
        const sel = cells[p.mCell];

        const controls = `
            <div class="xa-controls">
              <div class="xa-ctl"><span>ABC based on</span>${XA.seg("abcBasis", [["sales", "Revenue"], ["qty", "Units"]], p.abcBasis)}</div>
              <div class="xa-ctl"><span>Cut-off preset (A / B)</span>${XA.seg("abcPreset", [["80-95", "80 / 95"], ["70-90", "70 / 90"], ["90-98", "90 / 98"]], `${p.abcA}-${p.abcB}`)}</div>
              <div class="xa-ctl"><span>XYZ based on</span>${XA.seg("xyzBasis", [["qty", "Units"], ["sales", "Revenue"]], p.xyzBasis)}</div>
              <div class="xa-ctl">${XA.numIn("abcA", p.abcA, 1, "A up to %")}${XA.numIn("abcB", p.abcB, 1, "B up to %")}${XA.numIn("xyzX", p.xyzX, 0.05, "X: CV ≤")}${XA.numIn("xyzY", p.xyzY, 0.05, "Y: CV ≤")}</div>
            </div>
            ${pd.months.length < 6 ? XA.callout("amber", "Short history", `Only ${pd.months.length} month(s) of data in this range — widen the date range for a reliable XYZ split.`) : ""}`;

        root.innerHTML = `
            ${XA.head("Inventory & demand", "ABC-XYZ Matrix", "Value (ABC) × demand variability (XYZ). Click a cell to see its products and the recommended policy.")}
            ${XA.card({ eyebrow: "Settings", title: "Classification rules", body: controls })}
            <div class="xa-grid xa-g12">
              ${XA.card({ eyebrow: `${N} products`, title: "The matrix", body: grid })}
              <div class="xa-stack">
                ${XA.card({ eyebrow: "Playbook", title: `${p.mCell} · ${ct}`, body: `<p class="xa-lead">${cd}</p>
                    <div class="xa-chips"><span>${sel.length} products</span><span>${(cShare(p.mCell) * 100).toFixed(1)}% of ${basisLbl}</span><span>${div(sel.length, N) * 100 >= 0 ? (div(sel.length, N) * 100).toFixed(1) : 0}% of range</span></div>` })}
                ${XA.card({ eyebrow: "% of products vs % of value", title: "ABC distribution", body: `<div class="canvas-wrap h200"><canvas id="xAbcDist"></canvas></div>` })}
              </div>
            </div>
            ${XA.card({ eyebrow: "CV vs revenue · bubble = units", title: "Demand variability map", body: `<div class="canvas-wrap h380"><canvas id="xXyz"></canvas></div>` })}
            ${XA.card({ eyebrow: `Cell ${p.mCell}`, title: `Products in ${p.mCell} — ${ct}`, body: `<div id="xCellTbl"></div>` })}
            ${XA.card({ eyebrow: "Everything", title: `Full classification (${N} products)`, body: `<div id="xAllTbl"></div>` })}`;

        /* ABC distribution (stacked 100%) */
        const cnt = a => P.filter(x => x.abc === a).length, val = a => div(sum(P.filter(x => x.abc === a).map(x => x[key])), tot) * 100;
        XA.chart("x_abc", "xAbcDist", {
            type: "bar",
            data: { labels: ["% of products", `% of ${basisLbl}`], datasets: ["A", "B", "C"].map(a => ({ label: a, data: [div(cnt(a), N) * 100, val(a)], backgroundColor: ABC_COL[a] + "CC", borderRadius: 3 })) },
            options: { ...BASE, indexAxis: "y",
                plugins: { legend: { display: true, position: "top", labels: { color: tc(), boxWidth: 10, font: { size: 10 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${c.raw.toFixed(1)}%` } } },
                scales: { x: { stacked: true, max: 100, grid: { color: gc() }, ticks: { color: tc(), callback: v => v + "%", font: { size: 9 } } }, y: { stacked: true, grid: { display: false }, ticks: { color: tc(), font: { size: 10 } } } } }
        });

        /* CV vs revenue bubble */
        const pts = P.filter(x => x.sales > 0).map(x => ({ p: x, x: Math.min(x.cv == null ? 3 : x.cv, 3), y: x.sales }));
        const maxQ = Math.max(1, ...pts.map(q => q.p.quantity));
        pts.forEach(q => { q.r = 4 + 13 * Math.sqrt(div(Math.max(q.p.quantity, 0), maxQ)); });
        XA.chart("x_xyz", "xXyz", {
            type: "bubble", plugins: [XA.guides],
            data: { datasets: [{ data: pts, backgroundColor: pts.map(q => ABC_COL[q.p.abc] + "88"), borderColor: pts.map(q => ABC_COL[q.p.abc]), borderWidth: 1 }] },
            options: { ...BASE, onClick: XA.clickOpen("product", el => { const q = pts[el.index]; return q && { id: q.p.itemId, name: q.p.productName }; }),
                plugins: { legend: { display: false },
                    tooltip: { callbacks: { label: c => { const q = pts[c.dataIndex]; return [` ${short(q.p.productName, 40)}`, ` ${q.p.cell} · CV ${q.p.cv == null ? "n/a" : q.p.cv.toFixed(2)}`, ` Sales ${full(q.p.sales)}`]; } } },
                    xaGuides: { v: [{ at: p.xyzX, label: "X | Y" }, { at: p.xyzY, label: "Y | Z" }] } },
                scales: { x: { min: 0, max: 3.1, title: { display: true, text: "Demand variability (CV — lower is steadier)", color: tc(), font: { size: 10 } }, grid: { color: gc() }, ticks: { color: tc(), font: { size: 9 } } },
                          y: { title: { display: true, text: "Revenue (₹)", color: tc(), font: { size: 10 } }, grid: { color: gc() }, ticks: { color: tc(), callback: moneyTick, font: { size: 9 } } } } }
        });

        /* tables */
        const cols = [
            { k: "rank", label: "#", val: r => r.rank },
            { k: "productName", label: "Product", cls: "cell-name", render: r => esc(short(r.productName, 38)) },
            { k: "cell", label: "Class", render: r => `${XA.abcBadge(r.abc)}${XA.xyzBadge(r.xyz)}` },
            { k: "sales", label: "Revenue", render: r => full(r.sales) },
            { k: "quantity", label: "Units", render: r => num(r.quantity) },
            { k: "share", label: "Share", render: r => r.share.toFixed(1) + "%" },
            { k: "cv", label: "CV", val: r => r.cv, render: r => (r.cv == null ? "—" : r.cv.toFixed(2)) },
            { k: "mom", label: "Momentum", val: r => r.mom.pct, render: r => XA.growthHtml(r.mom) },
            { k: "monthlySales", label: "Trend", sortable: false, render: r => XA.spark(r.monthlySales, XA.trendColor(r.mom.pct)) }
        ];
        const csvMap = r => ({ Rank: r.rank, Product: r.productName, "Item ID": r.itemId, ABC: r.abc, XYZ: r.xyz, Class: r.cell, "Revenue (₹)": r.sales, Units: r.quantity, "Share %": +r.share.toFixed(2), CV: r.cv == null ? "" : +r.cv.toFixed(3), "Active months": r.activeMonths });
        const rowAttr = r => `data-xa-open="product:${r.itemId}" data-xa-name="${esc(r.productName)}" class="xa-click"`;
        XA.mountTable("xCellTbl", { cols, rows: sel, rowAttr, search: r => r.productName, csv: { name: `abc_xyz_${p.mCell}`, map: csvMap }, sort: "sales" });
        XA.mountTable("xAllTbl", { cols, rows: P, rowAttr, search: r => r.productName, csv: { name: "abc_xyz_all", map: csvMap }, sort: "rank", dir: 1 });
    }

    S.views.smart = { title: "Smart Insights", render: smart };
    S.views.matrix = { title: "ABC-XYZ Matrix", render: matrix };
})();
