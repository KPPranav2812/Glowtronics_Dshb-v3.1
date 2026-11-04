/* ════════════════════════════════════════════════════════════
   BOOT · view router, command palette (Ctrl+K), shortcuts,
   event delegation and hooks into the existing filters.
════════════════════════════════════════════════════════════ */
(() => {
    "use strict";
    const { S } = XA;
    const VIEW_KEYS = ["smart", "matrix", "pareto", "c360", "demand", "explorer"];

    /* ---------- view containers ---------- */
    const foot = document.querySelector(".footer");
    Object.keys(S.views).forEach(k => {
        if (!$("view-" + k)) {
            const d = document.createElement("div");
            d.className = "view xa-view hidden"; d.id = "view-" + k;
            foot.parentNode.insertBefore(d, foot);
        }
    });

    /* ---------- router ---------- */
    let token = 0;
    async function renderView(name) {
        const v = S.views[name], root = $("view-" + name);
        if (!v || !root) return;
        const t = ++token;
        root.classList.add("xa-loading");
        try { await v.render(root); }
        catch (e) {
            console.error(e);
            toast(e.message || "Failed to load analytics");
            root.innerHTML = `<div class="empty-state"><div class="empty-icon">!</div><p>${esc(e.message || "Failed to load")}</p><small>Is the backend running with the analytics routes (server.js updated)?</small></div>`;
        } finally { if (t === token) root.classList.remove("xa-loading"); }
    }
    const rerender = () => { if (S.view !== "dashboard") renderView(S.view); };

    function setView(name) {
        if (name !== "dashboard" && !S.views[name]) name = "dashboard";
        S.view = name;
        document.querySelectorAll(".view").forEach(v => v.classList.toggle("hidden", v.id !== "view-" + name));
        document.querySelectorAll(".nav-item[data-view]").forEach(a => a.classList.toggle("active", a.dataset.view === name));
        if (name !== "dashboard") document.querySelectorAll(".nav-item[data-section]").forEach(a => a.classList.remove("active"));
        else { const o = document.querySelector('.nav-item[data-section="overview"]'); if (o) o.classList.add("active"); }
        $("pageTitle").textContent = name === "dashboard" ? "Overview" : S.views[name].title;
        window.scrollTo({ top: 0 });
        $("sidebar").classList.remove("open");
        if (name !== "dashboard") renderView(name);
    }
    XA.setView = setView;

    XA.setFilter = (kind, value) => {
        const sel = $(kind === "sector" ? "sector" : "area");
        if (![...sel.options].some(o => o.value === value)) { const o = document.createElement("option"); o.value = value; o.textContent = value; sel.appendChild(o); }
        sel.value = value;
        $("apply").click();
        toast(`Filtered by ${value}`);
    };

    let timer;
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { rerender(); if (XA.drawerOpen()) XA.reloadDrawer(); }, 200); };

    /* ---------- navigation ---------- */
    document.querySelectorAll(".nav-item[data-view]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); setView(a.dataset.view); }));
    document.querySelectorAll(".nav-item[data-section]").forEach(a => a.addEventListener("click", e => {
        if (S.view === "dashboard") return;
        e.preventDefault(); setView("dashboard");
        requestAnimationFrame(() => { const t = $(a.dataset.section); if (t) t.scrollIntoView({ behavior: "smooth" }); });
    }));

    /* ---------- click delegation ---------- */
    document.addEventListener("click", e => {
        const t = e.target; let el;
        if ((el = t.closest("[data-xa-open]"))) { const [type, id] = el.dataset.xaOpen.split(":"); XA.open(type, id, el.dataset.xaName); return; }
        if ((el = t.closest("[data-xa-view]"))) { if (el.dataset.xaCell) S.p.mCell = el.dataset.xaCell; if (XA.drawerOpen()) XA.closeDrawer(); setView(el.dataset.xaView); return; }
        if ((el = t.closest("[data-xa-filter]"))) { const i = el.dataset.xaFilter.indexOf("|"); XA.setFilter(el.dataset.xaFilter.slice(0, i), el.dataset.xaFilter.slice(i + 1)); return; }
        if ((el = t.closest(".xa-seg[data-seg] > button"))) {
            const name = el.parentElement.dataset.seg, raw = el.dataset.v;
            if (name === "abcPreset") { const [a, b] = raw.split("-").map(Number); S.p.abcA = a; S.p.abcB = b; }
            else S.p[name] = raw !== "" && !isNaN(+raw) ? +raw : raw;
            rerender(); return;
        }
        if ((el = t.closest("[data-cell]"))) { S.p.mCell = el.dataset.cell; rerender(); return; }
        if ((el = t.closest("[data-cseg]"))) { S.p.cSeg = S.p.cSeg === el.dataset.cseg ? null : el.dataset.cseg; rerender(); return; }
        if (t.closest("[data-cseg-clear]")) { S.p.cSeg = null; rerender(); return; }
        if ((el = t.closest(".xa-tool[data-tool]"))) {
            const card = el.closest(".xa-card");
            if (el.dataset.tool === "collapse") { card.classList.toggle("collapsed"); el.textContent = card.classList.contains("collapsed") ? "+" : "–"; }
            else { card.classList.toggle("maximized"); document.body.classList.toggle("xa-maxed", card.classList.contains("maximized")); setTimeout(() => window.dispatchEvent(new Event("resize")), 60); }
        }
    });

    document.addEventListener("change", e => {
        const i = e.target.closest("[data-param]");
        if (!i) return;
        const v = parseFloat(i.value);
        if (isNaN(v)) return;
        S.p[i.dataset.param] = v;
        if (S.p.abcA >= S.p.abcB) S.p.abcB = Math.min(100, S.p.abcA + 1);
        if (S.p.xyzX >= S.p.xyzY) S.p.xyzY = +(S.p.xyzX + 0.1).toFixed(2);
        rerender();
    });

    /* existing top-10 tables become clickable drill-downs (no change to app.js) */
    const hookTable = (id, pick) => {
        const tb = $(id); if (!tb) return;
        tb.title = "Click a row to drill down";
        tb.addEventListener("click", e => { const tr = e.target.closest("tr"); if (!tr) return; const r = pick(tr.sectionRowIndex); if (r) XA.open(r[0], r[1], r[2]); });
    };
    hookTable("productTable", i => { const p = lastLoadedData.p && lastLoadedData.p[i]; return p && ["product", p.itemId, p.productName]; });
    hookTable("customerTable", i => { const c = lastLoadedData.c && lastLoadedData.c[i]; return c && ["customer", c.customerId, c.customerName]; });

    /* ---------- keep views in sync with the global filters ---------- */
    ["apply", "refresh"].forEach(id => $(id).addEventListener("click", () => { S.cache.clear(); schedule(); }));
    $("reset").addEventListener("click", schedule);
    $("globalPresets").addEventListener("click", e => { if (e.target.closest(".preset")) schedule(); });
    ["dateFrom", "dateTo"].forEach(id => $(id).addEventListener("change", schedule));
    new MutationObserver(() => { rerender(); XA.refreshDrawer(); }).observe(html, { attributes: true, attributeFilter: ["data-theme"] });

    /* ---------- command palette ---------- */
    document.body.insertAdjacentHTML("beforeend", `
        <div class="xa-palette-ov hidden" id="xPal"><div class="xa-palette">
          <div class="xa-pal-in"><span>⌕</span><input id="xPalQ" placeholder="Jump to a view, product or customer…" autocomplete="off"><kbd class="xa-kbd">Esc</kbd></div>
          <div class="xa-pal-list" id="xPalList"></div>
          <div class="xa-pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> navigate</span><span><kbd>↵</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
        </div></div>
        <div class="modal-overlay hidden" id="xHelp"><div class="modal">
          <div class="modal-head"><div><div class="eyebrow">Shortcuts</div><h3 class="modal-title">Keyboard shortcuts</h3></div><button class="modal-close" id="xHelpClose">×</button></div>
          <div class="modal-section"><div class="xa-keys">
            ${[["Ctrl K  ·  /", "Search & jump anywhere"], ["0", "Dashboard"], ["1", "Smart Insights"], ["2", "ABC-XYZ Matrix"], ["3", "Pareto 80/20"], ["4", "Customer 360"], ["5", "Demand & Velocity"], ["6", "Drill-down Explorer"],
               ["T", "Toggle light / dark"], ["E", "Export data"], ["R", "Refresh data"], ["Backspace", "Back inside a drill-down"], ["Esc", "Close drawer / dialog"], ["?", "This help"]]
                .map(([k, d]) => `<div><kbd>${k}</kbd><span>${d}</span></div>`).join("")}</div></div>
          <div class="modal-footer"><button class="btn-ghost" id="xHelpOk">Close</button></div>
        </div></div>`);

    let palCust = [], palIdx = 0, palRows = [];
    const palOpen = () => !$("xPal").classList.contains("hidden");
    const openHelp = () => $("xHelp").classList.remove("hidden");
    const closeHelp = () => $("xHelp").classList.add("hidden");
    const closePal = () => $("xPal").classList.add("hidden");

    function palBuild(q) {
        const f = s => !q || s.toLowerCase().includes(q), out = [];
        [["dashboard", "Dashboard (Overview)", "0"], ["smart", "Smart Insights", "1"], ["matrix", "ABC-XYZ Matrix", "2"], ["pareto", "Pareto 80/20", "3"],
         ["c360", "Customer 360", "4"], ["demand", "Demand & Velocity", "5"], ["explorer", "Drill-down Explorer", "6"]]
            .filter(v => f(v[1])).forEach(v => out.push({ k: "View", ico: "▸", label: v[1], hint: v[2], run: () => setView(v[0]) }));
        [["Toggle light / dark", "T", () => $("themeToggle").click()], ["Export data…", "E", () => $("exportBtn").click()], ["Refresh data", "R", () => $("refresh").click()], ["Keyboard shortcuts", "?", openHelp]]
            .filter(a => f(a[0])).forEach(a => out.push({ k: "Action", ico: "⚙", label: a[0], hint: a[1], run: a[2] }));
        (typeof productList !== "undefined" ? productList : []).filter(p => f(p.productName || "")).slice(0, 8)
            .forEach(p => out.push({ k: "Product", ico: "◇", label: p.productName, run: () => XA.open("product", p.itemId, p.productName) }));
        palCust.filter(c => f(c.customerName || "")).slice(0, 8)
            .forEach(c => out.push({ k: "Customer", ico: "◎", label: c.customerName, run: () => XA.open("customer", c.customerId, c.customerName) }));
        return out;
    }
    function palDraw() {
        const q = $("xPalQ").value.trim().toLowerCase();
        palRows = palBuild(q);
        palIdx = Math.min(palIdx, Math.max(0, palRows.length - 1));
        let last = "";
        $("xPalList").innerHTML = palRows.map((r, i) => {
            const h = r.k !== last ? `<div class="xa-pal-grp">${r.k}s</div>` : ""; last = r.k;
            return `${h}<button class="xa-pal-row ${i === palIdx ? "on" : ""}" data-pi="${i}"><span class="xa-pal-ico">${r.ico}</span><span class="xa-pal-l">${esc(r.label)}</span>${r.hint ? `<kbd>${r.hint}</kbd>` : ""}</button>`;
        }).join("") || `<div class="xa-muted" style="padding:18px">No matches.</div>`;
        const on = $("xPalList").querySelector(".on"); if (on) on.scrollIntoView({ block: "nearest" });
    }
    function palRun(i) { const r = palRows[i]; if (r) { closePal(); r.run(); } }
    function openPal() {
        $("xPal").classList.remove("hidden"); $("xPalQ").value = ""; palIdx = 0; palDraw(); $("xPalQ").focus();
        XA.loadCustomers().then(d => { palCust = d.customers; if (palOpen()) palDraw(); }).catch(() => { });
    }
    $("xPalQ").addEventListener("input", () => { palIdx = 0; palDraw(); });
    $("xPalQ").addEventListener("keydown", e => {
        if (e.key === "ArrowDown") { e.preventDefault(); palIdx = Math.min(palRows.length - 1, palIdx + 1); palDraw(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); palIdx = Math.max(0, palIdx - 1); palDraw(); }
        else if (e.key === "Enter") { e.preventDefault(); palRun(palIdx); }
    });
    $("xPalList").addEventListener("click", e => { const b = e.target.closest("[data-pi]"); if (b) palRun(+b.dataset.pi); });
    $("xPal").addEventListener("click", e => { if (e.target === $("xPal")) closePal(); });
    $("xHelp").addEventListener("click", e => { if (e.target === $("xHelp")) closeHelp(); });
    $("xHelpClose").addEventListener("click", closeHelp);
    $("xHelpOk").addEventListener("click", closeHelp);
    $("xaSearchBtn").addEventListener("click", openPal);
    $("xaHelpBtn").addEventListener("click", openHelp);

    /* ---------- keyboard shortcuts ---------- */
    document.addEventListener("keydown", e => {
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPal(); return; }
        if (e.key === "Escape") {
            const max = document.querySelector(".xa-card.maximized");
            if (palOpen()) closePal();
            else if (!$("xHelp").classList.contains("hidden")) closeHelp();
            else if (!$("exportModal").classList.contains("hidden")) $("exportModal").classList.add("hidden");
            else if (max) { max.classList.remove("maximized"); document.body.classList.remove("xa-maxed"); }
            else if (XA.drawerOpen()) XA.closeDrawer();
            else if (typing) e.target.blur();
            return;
        }
        if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === "/") { e.preventDefault(); openPal(); }
        else if (e.key === "?") openHelp();
        else if (e.key === "0") setView("dashboard");
        else if (/^[1-6]$/.test(e.key)) setView(VIEW_KEYS[+e.key - 1]);
        else if (e.key === "t") $("themeToggle").click();
        else if (e.key === "e") $("exportBtn").click();
        else if (e.key === "r") $("refresh").click();
        else if (e.key === "Backspace" && XA.drawerOpen()) { e.preventDefault(); XA.drawerBack(); }
    });
})();
