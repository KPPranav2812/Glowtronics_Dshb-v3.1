/* ════════════════════════════════════════════════════════════
   ADVANCED ANALYTICS · UI toolkit
   AdminLTE-style building blocks: small boxes, cards with
   collapse/maximize tools, callouts, segmented controls,
   sortable tables, treemap, sparklines, chart helpers.
════════════════════════════════════════════════════════════ */
(() => {
    "use strict";
    const { S, sum, maxBy } = XA;

    /* ---------- HTML components ---------- */
    const head = (eyebrow, title, sub = "", right = "") => `
        <div class="xa-head">
          <div><div class="eyebrow">${eyebrow}</div><h2 class="section-title">${title}</h2>
          ${sub ? `<div class="xa-sub">${sub}</div>` : ""}</div>
          <div class="xa-head-right"><span class="xa-scope" title="Current filters">${esc(XA.scopeText())}</span>${right}</div>
        </div>`;

    const box = o => `
        <div class="xa-small xa-${o.tone}" ${o.attrs || ""}>
          <div class="xa-small-in">
            <div class="xa-small-label">${o.label}</div>
            <div class="xa-small-val">${o.value}</div>
            <div class="xa-small-sub">${o.sub || ""}</div>
          </div>
          <div class="xa-small-ico">${o.icon}</div>
          <div class="xa-small-foot">${o.foot || "&nbsp;"}</div>
        </div>`;

    const card = o => `
        <section class="card xa-card ${o.cls || ""}" ${o.id ? `id="${o.id}"` : ""}>
          <header class="xa-card-head">
            <div><div class="eyebrow">${o.eyebrow || ""}</div><div class="card-title">${o.title}</div></div>
            <div class="xa-tools">${o.right || ""}
              <button class="xa-tool" data-tool="collapse" title="Collapse">–</button>
              <button class="xa-tool" data-tool="max" title="Maximize">⤢</button>
            </div>
          </header>
          <div class="xa-body">${o.body}</div>
        </section>`;

    const callout = (tone, title, text, action = "") =>
        `<div class="xa-callout xa-c-${tone}"><b>${title}</b><p>${text}</p>${action}</div>`;

    const seg = (name, opts, cur) => `<div class="xa-seg" data-seg="${name}">${opts.map(([v, l]) =>
        `<button type="button" class="${String(cur) === String(v) ? "on" : ""}" data-v="${v}">${l}</button>`).join("")}</div>`;

    const numIn = (param, val, step, label) =>
        `<label class="xa-num"><span>${label}</span><input type="number" step="${step}" min="0" data-param="${param}" value="${val}"></label>`;

    const abcBadge = c => `<span class="xa-abc xa-abc-${c}">${c}</span>`;
    const xyzBadge = c => `<span class="xa-xyz xa-xyz-${c}">${c}</span>`;
    const segBadge = s => `<span class="xa-segbadge" style="--sc:${XA.SEGS[s]?.c || "#64748B"}">${s}</span>`;
    const empty = (root, msg = "No data for the current filters.") =>
        (root.innerHTML = `<div class="empty-state"><div class="empty-icon">◇</div><p>${msg}</p><small>Try widening the date range or clearing filters.</small></div>`);

    const growthHtml = m => m.isNew ? `<span class="pos">New</span>`
        : m.pct == null ? `<span class="xa-muted">—</span>`
        : `<span class="${m.pct >= 0 ? "pos" : "neg"}">${m.pct >= 0 ? "▲" : "▼"} ${Math.abs(m.pct).toFixed(1)}%</span>`;
    const trendColor = g => (g == null ? "var(--text-muted)" : g > 5 ? "var(--green)" : g < -5 ? "var(--red)" : "var(--text-muted)");

    const progress = (p, color = "var(--indigo)") =>
        `<div class="xa-prog"><i style="width:${Math.max(0, Math.min(100, p)).toFixed(1)}%;background:${color}"></i></div>`;

    /* ---------- sparkline (inline SVG) ---------- */
    function spark(vals, color = "var(--indigo)", w = 84, h = 22) {
        if (!vals || vals.length < 2) return `<svg class="xa-spark" width="${w}" height="${h}"></svg>`;
        const mn = Math.min(...vals), mx = Math.max(...vals), rg = (mx - mn) || 1;
        const pts = vals.map((v, i) => [(i / (vals.length - 1)) * (w - 2) + 1, h - 2 - ((v - mn) / rg) * (h - 4)]);
        const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
        return `<svg class="xa-spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
            <path d="${d} L${w - 1} ${h} L1 ${h} Z" fill="${color}" opacity=".13"/>
            <path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
    }

    /* ---------- squarified treemap ---------- */
    function squarify(items, x, y, w, h) {
        const out = [];
        let row = [], rx = x, ry = y, rw = w, rh = h;
        const worst = (r, side) => {
            const s = sum(r.map(i => i.area)), mx = Math.max(...r.map(i => i.area)), mn = Math.min(...r.map(i => i.area));
            return Math.max(side * side * mx / (s * s), s * s / (side * side * mn));
        };
        const flush = () => {
            const s = sum(row.map(i => i.area));
            if (rw >= rh) {
                const cw = s / rh; let cy = ry;
                row.forEach(i => { const ch = i.area / cw; out.push({ ...i, x: rx, y: cy, w: cw, h: ch }); cy += ch; });
                rx += cw; rw -= cw;
            } else {
                const rhh = s / rw; let cx = rx;
                row.forEach(i => { const cw = i.area / rhh; out.push({ ...i, x: cx, y: ry, w: cw, h: rhh }); cx += cw; });
                ry += rhh; rh -= rhh;
            }
            row = [];
        };
        items.forEach(it => {
            const side = Math.min(rw, rh);
            if (!row.length || worst([...row, it], side) <= worst(row, side)) row.push(it);
            else { flush(); row.push(it); }
        });
        if (row.length) flush();
        return out;
    }

    function tileColor(g, others) {
        if (others) return "var(--raised)";
        if (g == null || Math.abs(g) < 5) return "#475569";
        const t = Math.min(Math.abs(g), 60) / 60, mix = (x, y) => x.map((v, i) => Math.round(v + (y[i] - v) * t));
        return `rgb(${(g > 0 ? mix([22, 101, 82], [4, 120, 87]) : mix([140, 42, 69], [190, 18, 60])).join(",")})`;
    }

    /** items: [{name, v, g, sub, attrs, others}] — area ∝ v, colour = growth g */
    function treemap(items) {
        const W = 1000, H = 420, list = items.filter(i => i.v > 0).sort((a, b) => b.v - a.v);
        const total = sum(list.map(i => i.v));
        if (!total) return `<div class="xa-muted" style="padding:30px">Nothing to plot.</div>`;
        const rects = squarify(list.map(i => ({ ...i, area: i.v / total * W * H })), 0, 0, W, H);
        return rects.map(r => {
            const big = r.w / W > 0.075 && r.h / H > 0.11;
            return `<div class="xa-tile ${r.others ? "others" : ""}" ${r.attrs || ""}
                style="left:${r.x / W * 100}%;top:${r.y / H * 100}%;width:${r.w / W * 100}%;height:${r.h / H * 100}%;background:${tileColor(r.g, r.others)}"
                title="${esc(r.name)} — ${esc(r.sub || "")}">${big ? `<b>${esc(XA.short(r.name, 22))}</b><span>${esc(r.sub || "")}</span>` : ""}</div>`;
        }).join("");
    }

    /* ---------- chart helpers + guide-line plugin ---------- */
    const guides = {
        id: "xaGuides",
        afterDatasetsDraw(chart, _a, o) {
            const { ctx, chartArea: ca, scales } = chart;
            if (!ca || !o) return;
            const base = tc();
            ctx.save();
            ctx.setLineDash([5, 4]); ctx.lineWidth = 1; ctx.font = "10px DM Sans, sans-serif";
            (o.v || []).forEach(l => {
                const px = scales.x.getPixelForValue(l.at);
                if (!(px >= ca.left && px <= ca.right)) return;
                ctx.strokeStyle = ctx.fillStyle = l.color || base;
                ctx.beginPath(); ctx.moveTo(px, ca.top); ctx.lineTo(px, ca.bottom); ctx.stroke();
                if (l.label) ctx.fillText(l.label, px + 4, ca.top + 11);
            });
            (o.h || []).forEach(l => {
                const py = scales.y.getPixelForValue(l.at);
                if (!(py >= ca.top && py <= ca.bottom)) return;
                ctx.strokeStyle = ctx.fillStyle = l.color || base;
                ctx.beginPath(); ctx.moveTo(ca.left, py); ctx.lineTo(ca.right, py); ctx.stroke();
                if (l.label) ctx.fillText(l.label, ca.left + 4, py - 4);
            });
            ctx.setLineDash([]);
            ctx.font = "600 10px DM Sans, sans-serif"; ctx.globalAlpha = 0.8;
            (o.corners || []).forEach(c => {
                ctx.fillStyle = c.color || base;
                ctx.textAlign = c.right ? "right" : "left";
                ctx.fillText(c.text, c.right ? ca.right - 6 : ca.left + 6, c.bottom ? ca.bottom - 6 : ca.top + 14);
            });
            ctx.restore();
        }
    };

    const chart = (key, id, cfg) => {
        destroy(key);
        const el = $(id);
        if (!el) return null;
        charts[key] = new Chart(el, cfg);
        return charts[key];
    };
    const dark = () => html.getAttribute("data-theme") !== "light";
    const clickOpen = (type, pick) => (_e, els) => { if (els.length) { const t = pick(els[0]); if (t) XA.open(type, t.id, t.name); } };

    /* ---------- sortable / searchable / paged table ---------- */
    function mountTable(id, cfg) {
        const prev = S.tables.get(id);
        S.tables.set(id, { cfg, sortKey: prev?.sortKey ?? cfg.sort ?? null, dir: prev?.dir ?? cfg.dir ?? -1, shown: cfg.pageSize || 12, q: prev?.q || "" });
        drawTable(id);
    }

    function viewRows(st) {
        const { cfg } = st;
        let rows = cfg.rows;
        if (st.q && cfg.search) { const q = st.q.toLowerCase(); rows = rows.filter(r => cfg.search(r).toLowerCase().includes(q)); }
        if (st.sortKey) {
            const col = cfg.cols.find(c => c.k === st.sortKey);
            if (col) {
                const f = col.val || (r => r[col.k]);
                rows = rows.slice().sort((a, b) => {
                    const x = f(a), y = f(b);
                    if (x == null) return 1;
                    if (y == null) return -1;
                    return (typeof x === "string" ? x.localeCompare(y) : x - y) * st.dir;
                });
            }
        }
        return rows;
    }

    function drawTable(id) {
        const st = S.tables.get(id), el = $(id);
        if (!st || !el) return;
        const { cfg } = st, rows = viewRows(st), vis = rows.slice(0, st.shown);
        el.innerHTML = `
          ${cfg.search || cfg.csv ? `<div class="xa-table-tools">
              ${cfg.search ? `<input class="xa-search" data-tsearch="${id}" placeholder="${cfg.placeholder || "Search…"}" value="${esc(st.q)}">` : ""}
              <span class="xa-muted">${rows.length} rows</span>
              ${cfg.csv ? `<button class="btn-ghost xa-mini" data-tcsv="${id}">⬇ CSV</button>` : ""}</div>` : ""}
          <div class="scroll"><table class="xa-table"><thead><tr>${cfg.cols.map(c =>
              `<th class="${c.cls || ""}" ${c.sortable === false ? "" : `data-tsort="${id}|${c.k}"`}>${c.label}${st.sortKey === c.k ? (st.dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead>
          <tbody>${vis.map(r => `<tr ${cfg.rowAttr ? cfg.rowAttr(r) : ""}>${cfg.cols.map(c =>
              `<td class="${c.cls || ""}">${c.render ? c.render(r) : esc(r[c.k])}</td>`).join("")}</tr>`).join("")
              || `<tr><td colspan="${cfg.cols.length}" class="xa-empty">No matching rows</td></tr>`}</tbody></table></div>
          ${rows.length > vis.length ? `<button class="btn-ghost xa-more" data-tmore="${id}">Show more · ${rows.length - vis.length} remaining</button>` : ""}`;
    }

    document.addEventListener("click", e => {
        const s = e.target.closest("[data-tsort]");
        if (s) {
            const [id, k] = s.dataset.tsort.split("|"), st = S.tables.get(id);
            if (st) { st.dir = st.sortKey === k ? -st.dir : -1; st.sortKey = k; drawTable(id); }
            return;
        }
        const m = e.target.closest("[data-tmore]");
        if (m) { const st = S.tables.get(m.dataset.tmore); if (st) { st.shown += 15; drawTable(m.dataset.tmore); } return; }
        const c = e.target.closest("[data-tcsv]");
        if (c) {
            const st = S.tables.get(c.dataset.tcsv);
            if (st) downloadCSV(viewRows(st).map(st.cfg.csv.map), st.cfg.csv.name);
        }
    });
    document.addEventListener("input", e => {
        const t = e.target.closest("[data-tsearch]");
        if (!t) return;
        const id = t.dataset.tsearch, st = S.tables.get(id);
        if (!st) return;
        st.q = t.value; st.shown = st.cfg.pageSize || 12;
        drawTable(id);
        const n = $(id).querySelector(".xa-search");
        if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
    });

    Object.assign(XA, {
        head, box, card, callout, seg, numIn, abcBadge, xyzBadge, segBadge, empty, growthHtml, trendColor,
        progress, spark, treemap, guides, chart, dark, clickOpen, mountTable, drawTable
    });
})();
