/* ════════════════════════════════════════════════════════════
   SALES PERFORMANCE DASHBOARD — app logic
   Slicers on the left (sales type, financial years, view) drive
   every number, chart and table on the page. No pop-ups, no
   drawers: everything is visible on the page itself.
════════════════════════════════════════════════════════════ */
(() => {
    "use strict";
    const $ = id => document.getElementById(id);
    const { fmtL, fmtK, fmtPct, gClass, fyLabel, fyDb } = Data;
    const esc = Viz.esc;
    const COLS_MAX = 25;                                   // per-item columns shown in a deep-dive table (export has all)

    const KINDS = {
        products:  { one: "product",  many: "products",  One: "Product",  Many: "Products" },
        customers: { one: "customer", many: "customers", One: "Customer", Many: "Customers" },
        areas:     { one: "sales area", many: "sales areas", One: "Sales area", Many: "Sales areas" }
    };
    const st = {
        type: "both", view: "overview", ovMetric: "sales", lines: null, fys: new Set(),
        products:  { sel: new Set(), q: "", gran: "year", basis: "FY" },
        customers: { sel: new Set(), q: "", gran: "year", basis: "FY" },
        areas:     { sel: new Set(), q: "", gran: "year", basis: "FY" }
    };
    const VIEWS = ["overview", "products", "customers", "areas"];
    let D = null, vis = [];
    const exporters = {};

    /* ───────────── small helpers ───────────── */
    const sum = a => a.reduce((x, y) => x + y, 0);
    let toastT;
    function toast(m) { const t = $("toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2600); }
    function setStatus(kind, text) { const s = $("status"); s.className = "status " + kind; s.querySelector("b").textContent = text; }
    function msg(text, retry) {
        const m = $("msg");
        m.classList.toggle("hidden", !text);
        m.innerHTML = text ? `<span>${esc(text)}</span>${retry ? `<button class="btn" id="retry">Retry</button>` : ""}` : "";
    }
    const typeText = () => ({ both: "Domestic + Export", domestic: "Domestic", export: "Export" }[st.type]);

    function fyText() {
        const a = [...st.fys].sort((x, y) => x - y);
        if (!a.length) return "";
        const short = y => `${String(y % 100).padStart(2, "0")}-${String((y + 1) % 100).padStart(2, "0")}`;
        if (a.length > 4) return `${fyLabel(a[0])} to ${fyLabel(a[a.length - 1])} (${a.length} years)`;
        return a.map((y, i) => (i ? short(y) : fyLabel(y))).join(", ");
    }
    function renderScope() {
        $("scope").textContent = `${typeText()} sales | ${fyText()}${st.lines != null ? ` | ${st.lines.toLocaleString("en-IN")} invoice lines` : ""}${Data.isPreview() ? " | PREVIEW — not saved" : ""}`;
    }
    let linesT;
    function refreshLines() {
        clearTimeout(linesT);
        linesT = setTimeout(async () => {
            const P = Data.previewInfo(), fys = new Set(st.fys);
            const local = P ? P.rows.filter(r => fys.has(r.m >= 4 ? r.y : r.y - 1) && (st.type === "both" || r.voucher === (st.type === "domestic" ? "Domestic Sales" : "Export Sales"))).length : 0;
            if (P && P.mode === "new") { st.lines = local; renderScope(); return; }
            const f = { fiscal_year: [...st.fys].sort((a, b) => a - b).map(fyDb).join(",") };
            if (st.type !== "both") f.voucher_type = st.type === "domestic" ? "Domestic Sales" : "Export Sales";
            try { st.lines = (await Data.get("/overview", f)).transactionCount + local; } catch { st.lines = null; }
            renderScope();
        }, 250);
    }

    /* ───────────── OVERVIEW ───────────── */
    function renderOverview() {
        const per = Data.periods(D.cal, "FY", "year");
        const S = Data.series(D.products, D.cal, per, vis, "ms"), Q = Data.series(D.products, D.cal, per, vis, "mq");
        const totS = sum(S.map(r => r.value)), totQ = sum(Q.map(r => r.value)), last = S[S.length - 1];
        const activeC = D.customers.filter(c => Data.visSum(c, vis, "ms") !== 0).length;
        const activeP = D.products.filter(p => Data.visSum(p, vis, "ms") !== 0).length;

        $("ovKpis").innerHTML = [
            kpi("Sales (INR Lakhs)", fmtL(totS), `${st.fys.size} year(s) selected`),
            kpi("YoY sales growth", last ? fmtPct(last.growth) : "–", last ? (last.growth == null ? "no earlier year to compare" : `${fyLabel(last.y)} vs ${fyLabel(last.y - 1)}`) : "", last ? gClass(last.growth) : ""),
            kpi("Quantity (K)", fmtK(totQ), "units sold, in thousands"),
            kpi("Customers · Products", `${activeC.toLocaleString("en-IN")} · ${activeP.toLocaleString("en-IN")}`, "with sales in the selected years")
        ].join("");

        const qty = st.ovMetric === "qty";
        $("ovTitle").textContent = qty ? "Overall YoY quantity growth (K)" : "Overall YoY sales growth (INR Lakhs)";
        const rows = (qty ? Q : S).map(r => ({ ...r, value: r.value / (qty ? 1e3 : 1e5) }));
        Viz.combo("ovChart", rows, qty ? "Quantity (K)" : "Sales (INR Lakhs)");

        const top = D.customers.map(c => ({ c, v: Data.visSum(c, vis, "ms") })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 10);
        const max = top.length ? top[0].v : 1;
        $("top10").innerHTML = top.map((x, i) => `<li data-id="${esc(x.c.id)}" tabindex="0" title="Open ${esc(x.c.name)}">
            <span class="rk">${i + 1}</span><span class="nm">${esc(x.c.name)}</span>
            <span class="bar"><i style="width:${(x.v / max * 100).toFixed(1)}%"></i></span><span class="vl">${fmtL(x.v)}</span></li>`).join("") || `<li class="none">No customer sales in the selected years.</li>`;

        const ar = D.areas.map(a => ({ a, v: Data.visSum(a, vis, "ms") })).filter(x => x.v > 0).sort((x, y) => y.v - x.v);
        const arTot = sum(ar.map(x => x.v)), arMax = ar.length ? ar[0].v : 1;
        $("ovAreas").innerHTML = ar.map((x, i) => `<li data-id="${esc(x.a.id)}" tabindex="0" title="${esc(x.a.name)} — ${(x.v / arTot * 100).toFixed(1)}% of sales">
            <span class="rk">${i + 1}</span><span class="nm">${esc(x.a.name)}</span>
            <span class="bar"><i style="width:${(x.v / arMax * 100).toFixed(1)}%"></i></span><span class="vl">${fmtL(x.v)}</span></li>`).join("") || `<li class="none">No sales area data in the selected years.</li>`;

        $("ovTable").innerHTML = Viz.table(
            [{ t: "Financial year" }, { t: "Sales (Lakhs)", num: 1 }, { t: "YoY growth", num: 1 }, { t: "Quantity (K)", num: 1 }, { t: "Qty YoY growth", num: 1 }],
            S.map((r, i) => [esc(r.label), fmtL(r.value), `<span class="${gClass(r.growth)}">${fmtPct(r.growth)}</span>`, fmtK(Q[i].value), `<span class="${gClass(Q[i].growth)}">${fmtPct(Q[i].growth)}</span>`]));
        exporters.ov = () => S.map((r, i) => ({ "Financial year": r.label, "Sales (Lakhs)": +(r.value / 1e5).toFixed(2), "YoY growth %": r.growth == null ? "" : +r.growth.toFixed(1), "Quantity (K)": +(Q[i].value / 1e3).toFixed(1), "Qty YoY growth %": Q[i].growth == null ? "" : +Q[i].growth.toFixed(1) }));
    }
    const kpi = (label, value, sub, cls = "") => `<div class="kpi"><span>${esc(label)}</span><b class="${cls}">${esc(value)}</b><small>${esc(sub)}</small></div>`;

    /* ───────────── PRODUCTS / CUSTOMERS (same layout) ───────────── */
    function explorerHTML(kind) {
        const K = KINDS[kind];
        return `
        <article class="card">
          <div class="card-h"><h3>${K.One} selection <small>(applies to the trend charts and the deep dive)</small></h3></div>
          <div class="sel-bar">
            <label class="srch"><span>Search ${K.many}</span><input id="${kind}Q" data-kind="${kind}" type="search" placeholder="Type to filter ${K.many}" autocomplete="off"></label>
            <button class="btn" data-act="${kind}|all">Select shown</button>
            <button class="btn" data-act="${kind}|none">Clear</button>
            <span class="count" id="${kind}Count"></span>
            <div class="ctl"><span>View</span><div class="seg" data-seg="${kind}|gran"><button data-v="year">Yearly</button><button data-v="quarter">Quarterly</button><button data-v="month">Monthly</button></div></div>
            <div class="ctl"><span>Basis</span><div class="seg" data-seg="${kind}|basis"><button data-v="FY">FY (Apr–Mar)</button><button data-v="CY">CY (Jan–Dec)</button></div></div>
          </div>
          <div class="chk-grid" id="${kind}List"></div>
        </article>

        <h3 class="sec">${K.One} trend <small>(total of selected ${K.many})</small></h3>
        <div class="grid2e">
          <article class="card"><div class="card-h"><h3>Sales (INR Lakhs) with YoY growth % trend</h3></div>
            <div class="chart" data-empty="Select one or more ${K.many} above"><canvas id="${kind}ChartS"></canvas></div></article>
          <article class="card"><div class="card-h"><h3>Quantity (K) with YoY growth % trend</h3></div>
            <div class="chart" data-empty="Select one or more ${K.many} above"><canvas id="${kind}ChartQ"></canvas></div></article>
        </div>

        <h3 class="sec">${K.One} deep dive <small>(totals of selected ${K.many})</small></h3>
        <div class="kpis kpis3" id="${kind}Kpis"></div>
        <article class="card">
          <div class="card-h"><h3 id="${kind}TblTitle">Sales by period</h3>
            <div class="exp"><button class="link" data-exp="${kind}|csv">CSV</button><button class="link" data-exp="${kind}|xls">Excel</button></div></div>
          <div class="tbl-wrap" id="${kind}Table"></div>
        </article>`;
    }

    const matches = kind => { const q = st[kind].q.trim().toLowerCase(); return D[kind].filter(it => !q || it.sort.includes(q)); };

    function drawList(kind) {
        const s = st[kind], shown = matches(kind), CAP = 1500;
        $(`${kind}List`).innerHTML = shown.slice(0, CAP).map(it =>
            `<label class="chk"><input type="checkbox" data-kind="${kind}" data-id="${esc(it.id)}"${s.sel.has(it.id) ? " checked" : ""}><span>${esc(it.name)}${it.isNew ? ' <em class="newtag">new</em>' : ""}</span></label>`).join("")
            + (shown.length > CAP ? `<div class="more">+ ${shown.length - CAP} more — type in the search box to narrow the list</div>` : "")
            || `<div class="more">Nothing matches “${esc(s.q)}”.</div>`;
    }
    function drawCount(kind) {
        $(`${kind}Count`).textContent = `${st[kind].sel.size} selected, ${matches(kind).length.toLocaleString("en-IN")} shown of ${D[kind].length.toLocaleString("en-IN")}`;
    }

    function renderExplorer(kind, relist = true) {
        const K = KINDS[kind], s = st[kind], per = Data.periods(D.cal, s.basis, s.gran);
        if (relist) drawList(kind);
        drawCount(kind);
        const chosen = D[kind].filter(it => s.sel.has(it.id));
        const S = Data.series(chosen, D.cal, per, vis, "ms"), Q = Data.series(chosen, D.cal, per, vis, "mq");

        Viz.combo(`${kind}ChartS`, chosen.length ? S.map(r => ({ ...r, value: r.value / 1e5 })) : [], "Sales (INR Lakhs)");
        Viz.combo(`${kind}ChartQ`, chosen.length ? Q.map(r => ({ ...r, value: r.value / 1e3 })) : [], "Quantity (K)");

        $(`${kind}Kpis`).innerHTML = [
            kpi(`Total sales of selected (Lakhs)`, fmtL(sum(S.map(r => r.value))), `${st.fys.size} year(s) selected`),
            kpi("Total quantity (K)", fmtK(sum(Q.map(r => r.value))), "units, in thousands"),
            kpi(`${K.Many} selected`, String(chosen.length), `of ${D[kind].length.toLocaleString("en-IN")}`)
        ].join("");

        const head0 = s.gran === "year" ? (s.basis === "FY" ? "Financial year" : "Calendar year") : s.gran === "quarter" ? "Quarter" : "Month";
        $(`${kind}TblTitle`).textContent = `${kind === "areas" ? "Area" : K.One} sales by ${s.gran === "year" ? "year" : s.gran}`;

        const ranked = chosen.map(it => ({ it, v: Data.visSum(it, vis, "ms") })).sort((a, b) => b.v - a.v);
        const cols = ranked.slice(0, COLS_MAX), rest = ranked.length - cols.length;
        const cs = cols.map(c => Data.series([c.it], D.cal, per, vis, "ms"));
        const head = [{ t: head0 }, ...cols.map(c => ({ t: `${c.it.name} (Lakhs)`, num: 1 })), ...(rest > 0 ? [{ t: `Other ${rest} (Lakhs)`, num: 1 }] : []), { t: "Total sales (Lakhs)", num: 1 }, { t: "Total qty (K)", num: 1 }];
        const rows = chosen.length ? S.map((r, j) => [esc(r.label), ...cs.map(x => fmtL(x[j].value)), ...(rest > 0 ? [fmtL(r.value - sum(cs.map(x => x[j].value)))] : []), `<b>${fmtL(r.value)}</b>`, fmtK(Q[j].value)]) : [];
        $(`${kind}Table`).innerHTML = chosen.length ? Viz.table(head, rows)
            + (rest > 0 ? `<p class="hint">Showing the ${COLS_MAX} biggest ${K.many}; the rest are grouped as “Other”. The CSV / Excel export contains every selected ${K.one}.</p>` : "")
            : `<p class="none">Select one or more ${K.many} above to see them here.</p>`;

        exporters[kind] = () => {
            const all = ranked.map(c => ({ n: c.it.name, s: Data.series([c.it], D.cal, per, vis, "ms") }));
            return S.map((r, j) => { const o = { [head0]: r.label }; all.forEach(a => { o[`${a.n} (Lakhs)`] = +(a.s[j].value / 1e5).toFixed(2); }); o["Total sales (Lakhs)"] = +(r.value / 1e5).toFixed(2); o["Total qty (K)"] = +(Q[j].value / 1e3).toFixed(1); return o; });
        };
    }

    /* ───────────── view / data flow ───────────── */
    function renderActive() {
        if (!D) return;
        if (st.view === "overview") renderOverview(); else renderExplorer(st.view);
    }
    function setView(v) {
        st.view = v;
        VIEWS.forEach(k => $("v-" + k).classList.toggle("hidden", k !== v));
        document.querySelectorAll("#viewBtns .pill").forEach(b => b.classList.toggle("on", b.dataset.view === v));
        try { history.replaceState(null, "", "#" + v); } catch { /* file:// */ }
        renderActive();
    }
    function syncSegs() {
        ["products", "customers"].forEach(k => document.querySelectorAll(`[data-seg^="${k}|"]`).forEach(seg => {
            const prop = seg.dataset.seg.split("|")[1];
            seg.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === st[k][prop]));
        }));
        document.querySelectorAll("#ovMetric button").forEach(b => b.classList.toggle("on", b.dataset.m === st.ovMetric));
    }
    function buildFY() {
        $("fyBtns").innerHTML = [...D.fys].sort((a, b) => a - b).map(y => `<button class="pill" data-fy="${y}">${fyLabel(y)}</button>`).join("");
        syncFY();
    }
    const syncFY = () => document.querySelectorAll("#fyBtns .pill").forEach(b => b.classList.toggle("on", st.fys.has(+b.dataset.fy)));
    function computeVis() { vis = D.cal.map(c => st.fys.has(c.fy)); }

    async function loadType() {
        msg(null); setStatus("busy", "Checking server…");
        const t0 = Date.now(), tick = setInterval(() => {
            const sec = Math.round((Date.now() - t0) / 1000);
            $("scope").textContent = `Loading sales data… ${sec}s` + (sec >= 6 ? " — the first load can take a while on a free Atlas cluster" : "");
        }, 1000);
        try {
            await Data.get("/health", {}, window.HEALTH_TIMEOUT || 10000).catch(e => {
                throw e.slow ? new Error("The backend is running but is not answering — it most likely cannot reach MongoDB. Check the backend terminal, and in Atlas that the cluster is not paused and your IP is allowed (Network Access).") : e;
            });
            setStatus("busy", "Loading data…");
            D = await Data.load(st.type);
        } catch (e) { clearInterval(tick); D = null; setStatus("bad", "Offline"); $("scope").textContent = "Could not load data"; msg(e.message, true); return; }
        clearInterval(tick);
        setStatus("ok", "Connected");
        if (!D.cal.length) msg("There is no sales data for this selection yet.");
        else if (D.skipped) msg(`${D.skipped} record(s) with impossible dates were ignored.`);

        st.fys = new Set([...st.fys].filter(y => D.fys.includes(y)));
        if (!st.fys.size) D.fys.slice(-3).forEach(y => st.fys.add(y));
        computeVis(); buildFY();

        ["products", "customers", "areas"].forEach(k => {
            const ids = new Set(D[k].map(it => it.id));
            st[k].sel = new Set([...st[k].sel].filter(id => ids.has(id)));
            if (!st[k].sel.size && D[k].length) {
                if (k === "areas") D[k].forEach(it => st[k].sel.add(it.id));                    // few areas: start with all of them
                else st[k].sel.add(D[k].slice().sort((a, b) => b.sales - a.sales)[0].id);
            }
        });
        renderScope(); renderActive(); refreshLines();
    }

    /* ───────────── events ───────────── */
    document.addEventListener("click", e => {
        const t = e.target; let b;
        if ((b = t.closest("#retry"))) { Data.clear(); loadType(); }
        else if ((b = t.closest("[data-type]"))) {
            if (b.dataset.type === st.type) return;
            st.type = b.dataset.type;
            document.querySelectorAll("#typeBtns .pill").forEach(x => x.classList.toggle("on", x === b));
            loadType();
        }
        else if ((b = t.closest("#viewBtns [data-view]"))) setView(b.dataset.view);
        else if ((b = t.closest("[data-fy]"))) {
            const y = +b.dataset.fy;
            if (st.fys.has(y)) { if (st.fys.size === 1) return toast("Keep at least one financial year selected."); st.fys.delete(y); } else st.fys.add(y);
            syncFY(); computeVis(); renderScope(); renderActive(); refreshLines();
        }
        else if (t.closest("#fyAll") || t.closest("#fyLatest")) {
            if (!D) return;
            st.fys = new Set(t.closest("#fyAll") ? D.fys : D.fys.slice(-3));
            syncFY(); computeVis(); renderScope(); renderActive(); refreshLines();
        }
        else if ((b = t.closest("#ovMetric button"))) { st.ovMetric = b.dataset.m; syncSegs(); renderOverview(); }
        else if ((b = t.closest(".seg[data-seg] > button"))) {
            const [k, prop] = b.parentElement.dataset.seg.split("|");
            st[k][prop] = b.dataset.v; syncSegs(); renderExplorer(k, false);
        }
        else if ((b = t.closest("[data-act]"))) {
            const [k, act] = b.dataset.act.split("|");
            if (act === "all") matches(k).forEach(it => st[k].sel.add(it.id)); else st[k].sel.clear();
            renderExplorer(k);
        }
        else if ((b = t.closest("[data-exp]"))) {
            const [k, kind] = b.dataset.exp.split("|"), fn = exporters[k];
            if (!fn || !Viz.download(fn(), k === "ov" ? "yoy_summary" : `${k}_deep_dive`, kind)) toast("Nothing to export yet.");
        }
        else if ((b = t.closest("#ovAreas li[data-id]"))) openItem("areas", b.dataset.id);
        else if ((b = t.closest(".top10 li[data-id]"))) openItem("customers", b.dataset.id);
        else if (t.closest("#theme")) toggleTheme();
    });
    document.addEventListener("keydown", e => {
        const li = e.target.closest && e.target.closest(".top10 li[data-id]");
        if (li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openItem(li.closest("#ovAreas") ? "areas" : "customers", li.dataset.id); }
    });
    document.addEventListener("change", e => {
        const cb = e.target.closest(".chk input");
        if (!cb) return;
        const k = cb.dataset.kind;
        if (cb.checked) st[k].sel.add(cb.dataset.id); else st[k].sel.delete(cb.dataset.id);
        renderExplorer(k, false);
    });
    document.addEventListener("input", e => {
        const i = e.target.closest(".srch input");
        if (!i) return;
        st[i.dataset.kind].q = i.value; renderExplorer(i.dataset.kind);
    });

    function openItem(kind, id) {
        st[kind].sel = new Set([id]); st[kind].q = "";
        const q = $(kind + "Q"); if (q) q.value = "";
        setView(kind); window.scrollTo({ top: 0 });
    }

    /* ───────────── theme + shortcuts ───────────── */
    function applyTheme(t) { document.documentElement.setAttribute("data-theme", t); try { localStorage.setItem("sa-theme", t); } catch { /* private mode */ } }
    function toggleTheme() { applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); renderActive(); }
    document.addEventListener("keydown", e => {
        if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        if (e.key === "1") setView("overview"); else if (e.key === "2") setView("products"); else if (e.key === "3") setView("customers"); else if (e.key === "4") setView("areas");
        else if (e.key === "t" || e.key === "T") toggleTheme();
        else if (e.key === "/" && st.view !== "overview") { e.preventDefault(); $(st.view + "Q").focus(); }
    });

    /* ───────────── start ───────────── */
    function init() {
        try { const s = localStorage.getItem("sa-theme"); if (s === "dark" || s === "light") applyTheme(s); } catch { /* ignore */ }
        $("v-products").innerHTML = explorerHTML("products");
        $("v-customers").innerHTML = explorerHTML("customers");
        $("v-areas").innerHTML = explorerHTML("areas");
        syncSegs();
        const h = location.hash.replace("#", "");
        if (["products", "customers", "areas"].includes(h)) { st.view = h; VIEWS.forEach(k => $("v-" + k).classList.toggle("hidden", k !== h)); document.querySelectorAll("#viewBtns .pill").forEach(b => b.classList.toggle("on", b.dataset.view === h)); }
        loadType();
    }
    init();

    /* small surface for the importer */
    window.Dash = {
        reload: () => loadType(),
        fresh: () => { Data.clear(); return loadType(); },
        addYears: ys => ys.forEach(y => st.fys.add(y)),
        refreshScope: () => { renderScope(); refreshLines(); }
    };
})();
