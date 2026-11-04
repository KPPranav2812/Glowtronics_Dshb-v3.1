/* ════════════════════════════════════════════
   API
════════════════════════════════════════════ */
const API_BASE = "http://localhost:5000/api";

async function apiGet(path, params = {}) {
    const q = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v !== "" && v != null)
    ).toString();
    const r = await fetch(API_BASE + path + (q ? "?" + q : ""));
    let body;
    try { body = await r.json(); } catch { throw new Error("API returned invalid JSON"); }
    if (!r.ok || body.success === false)
        throw new Error(body?.error?.message || `Request failed: ${r.status}`);
    return body.data;
}

/* ════════════════════════════════════════════
   STATE
════════════════════════════════════════════ */
const $ = id => document.getElementById(id);
let charts           = {};
let filters          = {};
let totalSales       = 0;
let productList      = [];
let selectedProducts = []; // [{itemId, productName, color}]
let lastLoadedData   = {}; // cache for export
const MAX_PRODUCTS   = 5;

/* ════════════════════════════════════════════
   THEME
════════════════════════════════════════════ */
const html        = document.documentElement;
const themeToggle = $("themeToggle");
const themeLabel  = $("themeLabel");

function applyTheme(theme) {
    html.setAttribute("data-theme", theme);
    themeLabel.textContent = theme === "dark" ? "Dark" : "Light";
    themeToggle.setAttribute("aria-checked", String(theme === "dark"));
    try { localStorage.setItem("sa-theme", theme); } catch {}
}

themeToggle.addEventListener("click", () => {
    applyTheme(html.getAttribute("data-theme") === "dark" ? "light" : "dark");
});

try {
    const saved = localStorage.getItem("sa-theme");
    if (saved === "light" || saved === "dark") applyTheme(saved);
} catch {}

/* ════════════════════════════════════════════
   FORMATTERS
════════════════════════════════════════════ */
const money = n => {
    n = Number(n) || 0;
    return Math.abs(n) >= 1e9 ? `₹${(n/1e9).toFixed(2)}B`
         : Math.abs(n) >= 1e6 ? `₹${(n/1e6).toFixed(2)}M`
         : Math.abs(n) >= 1e3 ? `₹${(n/1e3).toFixed(1)}K`
         : `₹${n.toLocaleString("en-IN", {maximumFractionDigits:0})}`;
};
const full      = n => `₹${(Number(n)||0).toLocaleString("en-IN", {maximumFractionDigits:2})}`;
const num       = n => (Number(n)||0).toLocaleString("en-IN", {maximumFractionDigits:0});
const pct       = (a, b) => b ? `${(100*a/b).toFixed(1)}%` : "0.0%";
const esc       = s => String(s ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const moneyTick = v => v>=1e9?`₹${(v/1e9).toFixed(1)}B`:v>=1e6?`₹${(v/1e6).toFixed(1)}M`:v>=1e3?`₹${(v/1e3).toFixed(0)}K`:`₹${v}`;
const numTick   = v => v>=1e6?`${(v/1e6).toFixed(1)}M`:v>=1e3?`${(v/1e3).toFixed(0)}K`:`${v}`;

function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 3000);
}

/* ════════════════════════════════════════════
   CHART HELPERS
════════════════════════════════════════════ */
const COLORS = ["#6366F1","#10B981","#F59E0B","#F43F5E","#0EA5E9","#8B5CF6","#06B6D4","#84CC16"];

function gc() { return getComputedStyle(html).getPropertyValue("--chart-grid").trim() || "#1E1E2A"; }
function tc() { return getComputedStyle(html).getPropertyValue("--chart-tick").trim() || "#50506A"; }

function destroy(k) { if (charts[k]) { charts[k].destroy(); delete charts[k]; } }

const BASE = { responsive: true, maintainAspectRatio: false, animation: { duration: 400 } };
const tip  = cb => ({ callbacks: { label: cb } });

/* Single-series line */
function lineChart(key, id, labels, values, color = "#6366F1") {
    destroy(key);
    charts[key] = new Chart($(id), {
        type: "line",
        data: { labels, datasets: [{ data: values, borderColor: color, backgroundColor: color+"14",
            fill: true, tension: .35, borderWidth: 2,
            pointRadius: 3, pointBackgroundColor: color, pointHoverRadius: 6 }] },
        options: { ...BASE, interaction: { mode:"index", intersect:false },
            plugins: { legend:{display:false}, tooltip: tip(c=>` Sales: ${full(c.raw)}`) },
            scales: {
                x: { grid:{color:gc()}, ticks:{color:tc(),font:{size:9},maxTicksLimit:12} },
                y: { grid:{color:gc()}, ticks:{color:tc(),font:{size:9},callback:moneyTick} }
            }
        }
    });
}

function trendChart(rows) {
    lineChart("trend","trend",
        rows.map(x => x.period.label || `${x.period.fiscalYear} Q${x.period.quarter}`),
        rows.map(x => x.sales));
}

/* Multi-series line (sales value) */
function multiLineChart(key, id, datasets, yTickFn, tooltipFn) {
    destroy(key);
    const allPeriods = [...new Set(datasets.flatMap(d => d.data.map(p => p.period)))].sort();
    charts[key] = new Chart($(id), {
        type: "line",
        data: {
            labels: allPeriods,
            datasets: datasets.map(d => ({
                label: d.label,
                data: allPeriods.map(p => { const f = d.data.find(x => x.period===p); return f ? f.value : null; }),
                borderColor: d.color, backgroundColor: d.color+"12",
                fill: false, tension: .35, borderWidth: 2.5,
                pointRadius: 3, pointHoverRadius: 6, spanGaps: true
            }))
        },
        options: { ...BASE, interaction: { mode:"index", intersect:false },
            plugins: {
                legend: { display:true, position:"top", labels:{color:tc(),boxWidth:10,font:{size:10},padding:14} },
                tooltip: tip(c => ` ${c.dataset.label}: ${tooltipFn(c.raw)}`)
            },
            scales: {
                x: { grid:{color:gc()}, ticks:{color:tc(),font:{size:9},maxTicksLimit:14} },
                y: { grid:{color:gc()}, ticks:{color:tc(),font:{size:9},callback:yTickFn} }
            }
        }
    });
}

/* Ring / pie */
function ringChart(key, id, labels, values, cutout="72%", colors) {
    colors = colors || labels.map((_,i) => COLORS[i%COLORS.length]);
    destroy(key);
    charts[key] = new Chart($(id), {
        type: "doughnut",
        data: { labels, datasets: [{ data:values, backgroundColor:colors, borderWidth:0, hoverOffset:6 }] },
        options: { ...BASE, cutout,
            plugins: { legend:{display:false}, tooltip: tip(c=>` ${c.label}: ${full(c.raw)}`) }
        }
    });
}

function paletteLegend(elId, labels, values, colors) {
    colors = colors || labels.map((_,i) => COLORS[i%COLORS.length]);
    const sum = values.reduce((a,b)=>a+b,0);
    $(elId).innerHTML = labels.map((l,i) =>
        `<span><i style="background:${colors[i]}"></i>${esc(l)} ${pct(values[i],sum)}</span>`
    ).join("");
}

/* Bar */
function bars(key, id, rows, horizontal=false) {
    destroy(key);
    const colors = rows.map((_,i) => COLORS[i%COLORS.length]);
    charts[key] = new Chart($(id), {
        type: "bar",
        data: { labels: rows.map(x=>x.name), datasets: [{
            data: rows.map(x=>x.sales),
            backgroundColor: colors.map(c=>c+"CC"),
            hoverBackgroundColor: colors,
            borderRadius:5, maxBarThickness:28
        }] },
        options: { ...BASE, indexAxis: horizontal?"y":"x",
            plugins: { legend:{display:false}, tooltip: tip(c=>` Sales: ${full(c.raw)}`) },
            scales: horizontal
                ? { x:{grid:{color:gc()},ticks:{color:tc(),callback:moneyTick,font:{size:8}}}, y:{grid:{display:false},ticks:{color:tc(),font:{size:9}}} }
                : { x:{grid:{display:false},ticks:{color:tc(),font:{size:8},maxRotation:50}}, y:{grid:{color:gc()},ticks:{color:tc(),callback:moneyTick,font:{size:8}}} }
        }
    });
}

/* Grouped bar */
function groupedBars(key, id, labels, seriesA, seriesB, labelA, labelB) {
    destroy(key);
    charts[key] = new Chart($(id), {
        type: "bar",
        data: { labels, datasets: [
            { label:labelA, data:seriesA, backgroundColor:"#6366F1CC", borderRadius:4, maxBarThickness:18 },
            { label:labelB, data:seriesB, backgroundColor:"#8B5CF680", borderRadius:4, maxBarThickness:18 }
        ] },
        options: { ...BASE,
            plugins: {
                legend: { display:true, position:"top", labels:{color:tc(),boxWidth:8,font:{size:9}} },
                tooltip: tip(c=>` ${c.dataset.label}: ${full(c.raw)}`)
            },
            scales: {
                x: { grid:{display:false}, ticks:{color:tc(),font:{size:8},maxRotation:50} },
                y: { grid:{color:gc()}, ticks:{color:tc(),callback:moneyTick,font:{size:8}} }
            }
        }
    });
}

/* Multi-product previous vs current */
function multiPrevChart(key, id, productDataList) {
    destroy(key);
    charts[key] = new Chart($(id), {
        type: "bar",
        data: {
            labels: productDataList.map(d=>d.label),
            datasets: [
                { label:"Previous", data:productDataList.map(d=>d.previous||0), backgroundColor:productDataList.map(d=>d.color+"70"), borderRadius:4, maxBarThickness:28 },
                { label:"Current",  data:productDataList.map(d=>d.current),     backgroundColor:productDataList.map(d=>d.color+"CC"), borderRadius:4, maxBarThickness:28 }
            ]
        },
        options: { ...BASE,
            plugins: {
                legend: { display:true, position:"top", labels:{color:tc(),boxWidth:10,font:{size:10}} },
                tooltip: tip(c=>` ${c.dataset.label}: ${full(c.raw)}`)
            },
            scales: {
                x: { grid:{display:false}, ticks:{color:tc(),font:{size:9}} },
                y: { grid:{color:gc()}, ticks:{color:tc(),callback:moneyTick,font:{size:8}} }
            }
        }
    });
}

function renderConcentration(key,chartId,legendId,totalId,rows,nameField,cutout,scopeTotal) {
    const top5 = rows.slice(0,5);
    const top5Sum = top5.reduce((a,x)=>a+x.sales,0);
    const others = Math.max(scopeTotal - top5Sum, 0);
    const labels = top5.map(x=>x[nameField]);
    const values = top5.map(x=>x.sales);
    if (others > 0) { labels.push("Others"); values.push(others); }
    const colors = labels.map((_,i)=>COLORS[i%COLORS.length]);
    ringChart(key,chartId,labels,values,cutout,colors);
    paletteLegend(legendId,labels,values,colors);
    $(totalId).textContent = money(scopeTotal);
}

function latestYoyRows(rows, limit=8) {
    const map = new Map();
    rows.forEach(r => map.set(r.name, r));
    return Array.from(map.values()).filter(r=>r.previousSales!=null).sort((a,b)=>b.sales-a.sales).slice(0,limit);
}

/* ════════════════════════════════════════════
   TIMELINE / PRESET WIRING
════════════════════════════════════════════ */
function applyPreset(days, fromId, toId) {
    if (days === "all") { $(fromId).value = ""; $(toId).value = ""; return; }
    const to = new Date(), from = new Date();
    from.setDate(to.getDate() - Number(days) + 1);
    $(toId).value   = to.toISOString().slice(0,10);
    $(fromId).value = from.toISOString().slice(0,10);
}

function setActivePreset(groupEl, btn) {
    groupEl.querySelectorAll(".preset").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
}

const globalPresetsEl  = $("globalPresets");
const insightPresetsEl = $("insightPresets");

globalPresetsEl.querySelectorAll(".preset").forEach(btn => {
    btn.addEventListener("click", () => {
        applyPreset(btn.dataset.days, "dateFrom", "dateTo");
        setActivePreset(globalPresetsEl, btn);
        refreshAll();
    });
});

insightPresetsEl.querySelectorAll(".preset").forEach(btn => {
    btn.addEventListener("click", () => {
        applyPreset(btn.dataset.insightDays, "insightFrom", "insightTo");
        setActivePreset(insightPresetsEl, btn);
        renderInsights();
    });
});

["dateFrom","dateTo"].forEach(id => {
    $(id).addEventListener("change", () => {
        globalPresetsEl.querySelectorAll(".preset").forEach(b => b.classList.remove("active"));
        refreshAll();
    });
});
["insightFrom","insightTo"].forEach(id => {
    $(id).addEventListener("change", () => {
        insightPresetsEl.querySelectorAll(".preset").forEach(b => b.classList.remove("active"));
        renderInsights();
    });
});

function getFilters() {
    return {
        fiscal_year: $("fy").value,
        sales_area:  $("area").value,
        sales_type:  $("type").value,
        sector:      $("sector").value,
        from:        $("dateFrom").value,
        to:          $("dateTo").value
    };
}

function getInsightFilters() {
    return {
        fiscal_year: $("fy").value,
        sales_area:  $("area").value,
        sales_type:  $("type").value,
        sector:      $("sector").value,
        from:        $("insightFrom").value,
        to:          $("insightTo").value
    };
}

/* ════════════════════════════════════════════
   SECTORS DROPDOWN
════════════════════════════════════════════ */
async function populateSectors() {
    try {
        const rows = await apiGet("/sales/by/sector", { limit:100 });
        const sel = $("sector"), old = sel.value;
        rows.forEach(x => {
            const o = document.createElement("option");
            o.value = x.name; o.textContent = x.name;
            sel.appendChild(o);
        });
        sel.value = old;
    } catch {}
}

/* ════════════════════════════════════════════
   MAIN LOAD
════════════════════════════════════════════ */
async function load() {
    filters = getFilters();
    try {
        const [o,t,m,se,ar,ty,y,c,p] = await Promise.all([
            apiGet("/overview",            filters),
            apiGet("/sales/trend",         { ...filters, granularity: $("granularity").value }),
            apiGet("/sales/domestic-export",filters),
            apiGet("/sales/by/sector",     { ...filters, limit:15 }),
            apiGet("/sales/by/sales_area", { ...filters, limit:10 }),
            apiGet("/sales/by/sales_type", { ...filters, limit:10 }),
            apiGet("/sales/yoy/sector",    filters),
            apiGet("/customers/top",       { ...filters, limit:10 }),
            apiGet("/products/top",        { ...filters, limit:10 })
        ]);

        // Cache for export
        lastLoadedData = { o, t, m, se, ar, ty, y, c, p };
        totalSales = o.totalSales || 0;

        // Overview KPIs
        $("salesTotal").textContent   = money(o.totalSales);
        $("export").textContent       = money(o.exportSales);
        $("domestic").textContent     = money(o.domesticSales);
        $("transactions").textContent = num(o.transactionCount);
        $("kpiCustomers").textContent = num(o.customerCount);
        $("kpiProducts").textContent  = num(o.productCount);
        $("exportPct").textContent    = pct(o.exportSales, o.totalSales) + " of total";
        $("domesticPct").textContent  = pct(o.domesticSales, o.totalSales) + " of total";
        $("marketTotal").textContent  = money(o.totalSales);

        // Analytics KPIs
        $("aSalesTotal").textContent  = money(o.totalSales);
        $("aInvoices").textContent    = num(o.invoiceCount || 0);
        $("aQty").textContent         = num(o.totalQuantity || 0);
        $("aAvgTx").textContent       = money(o.transactionCount ? o.totalSales/o.transactionCount : 0);

        // Charts
        trendChart(t);

        const mColors = ["#6366F1","#0EA5E9"];
        ringChart("market","market",["Export","Domestic"],[m.export||0,m.domestic||0],"72%",mColors);
        paletteLegend("legend",["Export","Domestic"],[m.export||0,m.domestic||0],mColors);

        bars("sector","sectorChart", se, true);
        bars("area",  "areaChart",   ar, false);

        const tyColors = ty.map((_,i) => COLORS[i%COLORS.length]);
        ringChart("type","typeChart",ty.map(x=>x.name),ty.map(x=>x.sales),"0%",tyColors);
        paletteLegend("typeLegend",ty.map(x=>x.name),ty.map(x=>x.sales),tyColors);
        $("typeTotal").textContent = money(ty.reduce((a,x)=>a+x.sales,0));

        const yoyTop = latestYoyRows(y, 8);
        if (yoyTop.length)
            groupedBars("yoy","yoyChart",yoyTop.map(r=>r.name),yoyTop.map(r=>r.sales),yoyTop.map(r=>r.previousSales),"Current","Previous");

        bars("customerBar","customerBarChart", c.map(x=>({name:x.customerName,sales:x.sales})), true);
        renderConcentration("customerConc","customerConcChart","customerConcLegend","customerConcTotal",
            c.map(x=>({name:x.customerName,sales:x.sales})),"name","70%",totalSales);

        bars("productBar","productBarChart", p.map(x=>({name:x.productName,sales:x.sales})), true);
        renderConcentration("productConc","productConcChart","productConcLegend","productConcTotal",
            p.map(x=>({name:x.productName,sales:x.sales})),"name","0%",totalSales);

        // YoY table
        $("yoyTable").innerHTML = y.slice().reverse().slice(0,40).map(x => {
            const g = x.yoyGrowth;
            return `<tr><td>${esc(x.name)}</td><td>${esc(x.fiscalYear)}</td><td>${full(x.sales)}</td><td>${x.previousSales==null?"—":full(x.previousSales)}</td><td class="${g==null?"":g>=0?"pos":"neg"}">${g==null?"—":(g>=0?"+":"")+g.toFixed(1)+"%"}</td></tr>`;
        }).join("");

        // Customer table
        const maxC = c.length ? c[0].sales : 1;
        $("customerTable").innerHTML = c.map((x,i) => `<tr>
            <td>${i+1}</td><td class="cell-name">${esc(x.customerName)}</td>
            <td>${full(x.sales)}</td><td>${num(x.transactions)}</td><td>${num(x.productCount)}</td>
            <td>${pct(x.sales,totalSales)}</td>
            <td class="share-bar-wrap"><div class="share-bar"><div class="share-bar-fill" style="width:${(x.sales/maxC*100).toFixed(1)}%"></div></div></td>
        </tr>`).join("");

        // Product table
        $("productTable").innerHTML = p.map((x,i) => `<tr>
            <td>${i+1}</td><td class="cell-name">${esc(x.productName)}</td>
            <td>${full(x.sales)}</td><td>${num(x.quantity)}</td><td>${num(x.customerCount)}</td><td>${num(x.transactions)}</td>
        </tr>`).join("");

        $("updated").textContent = new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});

        updateExportScopeSummary();
    } catch(e) { console.error(e); toast(e.message); }
}

async function refreshAll() {
    await load();
    await renderInsights();
}

/* ════════════════════════════════════════════
   PRODUCT LIST
════════════════════════════════════════════ */
async function loadProductList() {
    try {
        productList = await apiGet("/products", {});
        $("productOptions").innerHTML = productList.map(p => `<option value="${esc(p.productName)}">`).join("");
    } catch {}
}

function findProduct(name) {
    const n = (name||"").trim().toLowerCase();
    if (!n) return null;
    return productList.find(p => (p.productName||"").trim().toLowerCase() === n) || null;
}

/* ════════════════════════════════════════════
   MULTI-PRODUCT TAGS
════════════════════════════════════════════ */
function renderTags() {
    const wrap = $("selectedTags");
    wrap.innerHTML = selectedProducts.map((p,i) => `
        <div class="product-tag">
          <span class="tag-dot" style="background:${p.color}"></span>
          <span>${esc(p.productName)}</span>
          <button class="tag-remove" data-idx="${i}" title="Remove">×</button>
        </div>`).join("");
    wrap.querySelectorAll(".tag-remove").forEach(btn => {
        btn.addEventListener("click", () => {
            selectedProducts.splice(Number(btn.dataset.idx), 1);
            // Re-assign colors so they stay consistent
            selectedProducts.forEach((p,i) => p.color = COLORS[i%COLORS.length]);
            renderTags();
            renderInsights();
        });
    });
    $("addProductBtn").disabled = selectedProducts.length >= MAX_PRODUCTS;
}

$("addProductBtn").addEventListener("click", () => {
    const input = $("productSearch");
    const match = findProduct(input.value);
    if (!match) { toast("Product not found — pick one from the list."); return; }
    if (selectedProducts.find(p => p.itemId === match.itemId)) { toast("Already added."); return; }
    if (selectedProducts.length >= MAX_PRODUCTS) { toast(`Max ${MAX_PRODUCTS} products.`); return; }
    selectedProducts.push({ ...match, color: COLORS[selectedProducts.length % COLORS.length] });
    input.value = "";
    $("addProductBtn").disabled = true;
    renderTags();
    renderInsights();
});

$("productSearch").addEventListener("keydown", e => { if (e.key === "Enter") $("addProductBtn").click(); });
$("productSearch").addEventListener("input", () => {
    const match = findProduct($("productSearch").value);
    $("addProductBtn").disabled = !match || selectedProducts.length >= MAX_PRODUCTS;
});

/* ════════════════════════════════════════════
   PRODUCT INSIGHTS — RENDER
════════════════════════════════════════════ */
async function renderInsights() {
    if (selectedProducts.length === 0) {
        $("productEmpty").classList.remove("hidden");
        $("productResult").classList.add("hidden");
        destroy("compChart"); destroy("qtyChart"); destroy("prevCompareChart");
        return;
    }

    $("productEmpty").classList.add("hidden");
    $("productResult").classList.remove("hidden");

    const insightF = getInsightFilters();

    try {
        const results = await Promise.all(
            selectedProducts.map(p => apiGet(`/products/${p.itemId}`, insightF))
        );

        // ── KPI rows (sales + quantity + growth + transactions)
        $("productKpiRows").innerHTML = selectedProducts.map((p,i) => {
            const d = results[i];
            const g = d.growthPct;
            const growthStr   = g == null ? "—" : (g>=0?"+":"")+g.toFixed(1)+"%";
            const growthClass = g == null ? "" : g>=0 ? "pos" : "neg";
            return `<div class="product-kpi-row">
              <span class="row-dot" style="background:${p.color}"></span>
              <span class="row-name">${esc(p.productName)}</span>
              <div class="row-stats">
                <div class="stat"><div class="stat-val">${money(d.summary.sales)}</div><div class="stat-label">Sales (₹)</div></div>
                <div class="stat"><div class="stat-val">${num(d.summary.quantity)}</div><div class="stat-label">Quantity</div></div>
                <div class="stat"><div class="stat-val ${growthClass}">${growthStr}</div><div class="stat-label">Growth</div></div>
                <div class="stat"><div class="stat-val">${num(d.summary.transactions)}</div><div class="stat-label">Txns</div></div>
                <div class="stat"><div class="stat-val">${num(d.summary.customerCount)}</div><div class="stat-label">Customers</div></div>
              </div>
            </div>`;
        }).join("");

        // ── Sales value multi-line chart
        const title = selectedProducts.length === 1 ? selectedProducts[0].productName : `${selectedProducts.length} products compared`;
        $("compChartTitle").textContent = title;

        multiLineChart("compChart","compChart",
            selectedProducts.map((p,i) => ({
                label: p.productName,
                data:  results[i].trend.map(t => ({ period: t.period, value: t.sales })),
                color: p.color
            })),
            moneyTick,
            v => full(v)
        );

        // ── Quantity multi-line chart
        $("qtyChartTitle").textContent = `Units sold — ${title}`;

        multiLineChart("qtyChart","qtyChart",
            selectedProducts.map((p,i) => ({
                label: p.productName,
                data:  results[i].trend.map(t => ({ period: t.period, value: t.quantity || 0 })),
                color: p.color
            })),
            numTick,
            v => num(v) + " units"
        );

        // ── Previous vs current (only when date range active)
        const hasPrev = results.some(d => d.previousSales != null);
        if (hasPrev) {
            $("prevCompareWrap").classList.remove("hidden");
            multiPrevChart("prevCompareChart","prevCompareChart",
                selectedProducts.map((p,i) => ({
                    label:    p.productName,
                    current:  results[i].summary.sales,
                    previous: results[i].previousSales,
                    color:    p.color
                }))
            );
        } else {
            $("prevCompareWrap").classList.add("hidden");
            destroy("prevCompareChart");
        }

    } catch(e) { toast(e.message); }
}

/* ════════════════════════════════════════════
   PROFILE DROPDOWN
════════════════════════════════════════════ */
const profileBtn      = $("profileBtn");
const profileDropdown = $("profileDropdown");

profileBtn.addEventListener("click", e => {
    e.stopPropagation();
    profileDropdown.classList.toggle("open");
});
document.addEventListener("click", e => {
    if (!$("profileWrap").contains(e.target)) profileDropdown.classList.remove("open");
});

/* ════════════════════════════════════════════
   EXPORT
════════════════════════════════════════════ */
function updateExportScopeSummary() {
    const f   = filters;
    const parts = [];
    if (f.from || f.to) parts.push(`${f.from||"start"} → ${f.to||"today"}`);
    if (f.fiscal_year)  parts.push(`FY ${f.fiscal_year}`);
    if (f.sales_area)   parts.push(f.sales_area);
    if (f.sales_type)   parts.push(f.sales_type);
    if (f.sector)       parts.push(f.sector);
    const el = $("exportScopeSummary");
    if (el) el.textContent = parts.length ? parts.join(" · ") : "All data";
}

$("exportBtn").addEventListener("click", () => {
    updateExportScopeSummary();
    $("exportModal").classList.remove("hidden");
});
$("exportClose").addEventListener("click",  () => $("exportModal").classList.add("hidden"));
$("exportCancel").addEventListener("click", () => $("exportModal").classList.add("hidden"));
$("exportModal").addEventListener("click", e => { if (e.target === $("exportModal")) $("exportModal").classList.add("hidden"); });

$("exportConfirm").addEventListener("click", async () => {
    const ds   = document.querySelector('input[name="exportDs"]:checked').value;
    const gran = document.querySelector('input[name="exportGran"]:checked').value;
    const fmt  = document.querySelector('input[name="exportFmt"]:checked').value;

    $("exportConfirm").textContent = "Fetching…";
    $("exportConfirm").disabled = true;

    try {
        const rows = await fetchExportData(ds, gran);
        if (fmt === "csv") downloadCSV(rows, ds);
        else               downloadExcel(rows, ds);
        $("exportModal").classList.add("hidden");
        toast(`${fmt.toUpperCase()} downloaded — ${rows.length} rows`);
    } catch(e) {
        toast("Export failed: " + e.message);
    } finally {
        $("exportConfirm").textContent = "⬇ Download";
        $("exportConfirm").disabled = false;
    }
});

async function fetchExportData(dataset, granularity) {
    const f = filters;
    switch (dataset) {
        case "sales_trend": {
            const rows = await apiGet("/sales/trend", { ...f, granularity });
            return rows.map(r => ({
                "Period":       r.period.label || r.period.fiscalYear,
                "Fiscal Year":  r.period.fiscalYear || "",
                "Quarter":      r.period.quarter || "",
                "Month":        r.period.month || "",
                "Sales (₹)":   r.sales,
                "Transactions": r.transactions
            }));
        }
        case "customers": {
            const rows = await apiGet("/customers/top", { ...f, limit:100 });
            return rows.map((r,i) => ({
                "Rank":         i+1,
                "Customer":     r.customerName,
                "Sales (₹)":   r.sales,
                "Transactions": r.transactions,
                "Products":     r.productCount,
                "Share %":      totalSales ? +(100*r.sales/totalSales).toFixed(2) : 0
            }));
        }
        case "products": {
            const rows = await apiGet("/products/top", { ...f, limit:100 });
            return rows.map((r,i) => ({
                "Rank":         i+1,
                "Product":      r.productName,
                "Item ID":      r.itemId,
                "Sales (₹)":   r.sales,
                "Quantity":     r.quantity,
                "Customers":    r.customerCount,
                "Transactions": r.transactions
            }));
        }
        case "yoy": {
            const rows = await apiGet("/sales/yoy/sector", f);
            return rows.map(r => ({
                "Sector":          r.name,
                "Fiscal Year":     r.fiscalYear,
                "Sales (₹)":      r.sales,
                "Previous (₹)":   r.previousSales ?? "",
                "YoY Growth %":   r.yoyGrowth != null ? +r.yoyGrowth.toFixed(2) : ""
            }));
        }
        case "sector": {
            const rows = await apiGet("/sales/by/sector", { ...f, limit:100 });
            return rows.map(r => ({
                "Sector":       r.name,
                "Sales (₹)":  r.sales,
                "Transactions":r.transactions,
                "Quantity":    r.quantity
            }));
        }
        case "area": {
            const rows = await apiGet("/sales/by/sales_area", { ...f, limit:100 });
            return rows.map(r => ({
                "Sales Area":   r.name,
                "Sales (₹)":  r.sales,
                "Transactions":r.transactions,
                "Quantity":    r.quantity
            }));
        }
        case "domestic_export": {
            const r = await apiGet("/sales/domestic-export", f);
            return [
                { "Channel":"Domestic", "Sales (₹)": r.domestic },
                { "Channel":"Export",   "Sales (₹)": r.export   }
            ];
        }
        default: return [];
    }
}

/* ── CSV download ── */
function downloadCSV(rows, name) {
    if (!rows.length) { toast("No data to export."); return; }
    const headers = Object.keys(rows[0]);
    const escape  = v => {
        const s = String(v ?? "");
        return s.includes(",") || s.includes('"') || s.includes("\n")
            ? `"${s.replaceAll('"','""')}"` : s;
    };
    const csv = [headers.map(escape).join(","), ...rows.map(r => headers.map(h => escape(r[h])).join(","))].join("\n");
    triggerDownload("data:text/csv;charset=utf-8,\uFEFF" + encodeURIComponent(csv), `${name}_${datestamp()}.csv`);
}

/* ── Excel download (pure JS, no library needed for simple xlsx) ── */
function downloadExcel(rows, name) {
    if (!rows.length) { toast("No data to export."); return; }
    const headers = Object.keys(rows[0]);

    // Build a minimal XLSX using the SpreadsheetML XML format
    const xmlRows = [
        `<Row>${headers.map(h=>`<Cell><Data ss:Type="String">${xmlEsc(h)}</Data></Cell>`).join("")}</Row>`,
        ...rows.map(r =>
            `<Row>${headers.map(h => {
                const v = r[h];
                const t = typeof v === "number" ? "Number" : "String";
                return `<Cell><Data ss:Type="${t}">${xmlEsc(String(v ?? ""))}</Data></Cell>`;
            }).join("")}</Row>`)
    ].join("");

    const xml = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Data">
<Table>${xmlRows}</Table>
</Worksheet>
</Workbook>`;

    triggerDownload("data:application/vnd.ms-excel;charset=utf-8," + encodeURIComponent(xml), `${name}_${datestamp()}.xls`);
}

function xmlEsc(s) { return s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;"); }
function datestamp() { return new Date().toISOString().slice(0,10); }
function triggerDownload(href, filename) {
    const a = document.createElement("a");
    a.href = href; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
}

/* ════════════════════════════════════════════
   SIDEBAR SCROLL SPY
════════════════════════════════════════════ */
const sectionTitles = {
    overview:"Overview", analytics:"Sales & Markets",
    customers:"Customers", products:"Products", insights:"Product Insights"
};
const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            const id = entry.target.id;
            document.querySelectorAll(".nav-item").forEach(a => {
                a.classList.toggle("active", a.dataset.section === id);
            });
            if (sectionTitles[id]) $("pageTitle").textContent = sectionTitles[id];
        }
    });
}, { threshold: 0.2, rootMargin: "-56px 0px 0px 0px" });

document.querySelectorAll(".page-section").forEach(s => observer.observe(s));

/* ════════════════════════════════════════════
   EVENTS
════════════════════════════════════════════ */
$("apply").onclick   = refreshAll;
$("refresh").onclick = refreshAll;

$("reset").onclick = () => {
    ["fy","area","type","sector"].forEach(id => $(id).value = "");
    applyPreset("all","dateFrom","dateTo");
    globalPresetsEl.querySelectorAll(".preset").forEach(b => b.classList.remove("active"));
    globalPresetsEl.querySelector('[data-days="all"]').classList.add("active");
    refreshAll();
};

$("granularity").onchange = async () => {
    try { trendChart(await apiGet("/sales/trend", { ...filters, granularity: $("granularity").value })); }
    catch(e) { toast(e.message); }
};

$("menu").onclick = () => $("sidebar").classList.toggle("open");
document.querySelectorAll(".nav-item:not(.disabled)").forEach(a => {
    a.addEventListener("click", () => $("sidebar").classList.remove("open"));
});

/* ════════════════════════════════════════════
   INIT
════════════════════════════════════════════ */
async function init() {
    try {
        const h = await apiGet("/health");
        $("apiStatus").textContent = h.mongodb === "connected" ? "Connected" : "Unavailable";
        $("dot").className = "api-dot " + (h.mongodb === "connected" ? "ok" : "bad");
    } catch {
        $("apiStatus").textContent = "Unavailable";
        $("dot").className = "api-dot bad";
        toast("Backend API is not reachable.");
    }
    await populateSectors();
    await loadProductList();
    await load();
}

init();
