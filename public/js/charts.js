/* ════════════════════════════════════════════════════════════
   VISUAL HELPERS — combo chart, tables, CSV / Excel export
════════════════════════════════════════════════════════════ */
window.Viz = (() => {
    "use strict";

    const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const charts = {};
    const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    function destroy(id) { if (charts[id]) { charts[id].destroy(); delete charts[id]; } }

    /* draws the value above each bar and the coloured growth % above each point (like the Excel version) */
    const labels = {
        id: "saLabels",
        afterDatasetsDraw(chart, _a, o) {
            if (!o || !o.on) return;
            const ctx = chart.ctx;
            ctx.save();
            ctx.font = "600 10px 'DM Sans', system-ui, sans-serif";
            ctx.textAlign = "center"; ctx.textBaseline = "bottom";
            chart.data.datasets.forEach((ds, di) => {
                if (!ds.saKind || chart.getDatasetMeta(di).hidden) return;
                chart.getDatasetMeta(di).data.forEach((el, i) => {
                    const v = ds.data[i];
                    if (v == null) return;
                    if (ds.saKind === "bar") {
                        if (el.base - el.y >= 26) { ctx.fillStyle = o.onBar; ctx.textBaseline = "top"; ctx.fillText(o.fmt(v), el.x, el.y + 5); ctx.textBaseline = "bottom"; }   // inside tall bars
                        else { ctx.fillStyle = o.text; ctx.fillText(o.fmt(v), el.x, el.y - 3); }
                    }
                    else {                                         // growth label sits on a small pill so it stays readable over bars
                        const txt = (v >= 0 ? "+" : "") + v.toFixed(1) + "%", w = ctx.measureText(txt).width + 10, h = 16, x = el.x - w / 2, y = el.y - 10 - h;
                        ctx.fillStyle = o.surface; ctx.strokeStyle = v >= 0 ? o.pos : o.neg; ctx.lineWidth = 1;
                        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, 8); else ctx.rect(x, y, w, h); ctx.fill(); ctx.stroke();
                        ctx.fillStyle = v >= 0 ? o.pos : o.neg; ctx.textBaseline = "middle"; ctx.fillText(txt, el.x, y + h / 2 + 0.5); ctx.textBaseline = "bottom";
                    }
                });
            });
            ctx.restore();
        }
    };

    /** rows: [{label, value, growth}] — value already in display units (Lakhs or K) */
    function combo(id, rows, unit) {
        destroy(id);
        const el = document.getElementById(id);
        if (!el) return;
        const holder = el.parentElement;
        holder.classList.toggle("is-empty", !rows.length);
        if (!rows.length) return;

        const c = { bar: css("--bar"), line: css("--line"), trend: css("--trend"), text: css("--text"), muted: css("--muted"), grid: css("--grid"), pos: css("--green"), neg: css("--red"), surface: css("--surface"), onBar: css("--onbar") };
        const vals = rows.map(r => r.value), gr = rows.map(r => r.growth), n = vals.length;
        const fmt = v => v.toLocaleString("en-IN", { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 });

        let trend = null;                                   // dashed linear trend of the bars
        if (n >= 3) {
            const mx = (n - 1) / 2, my = vals.reduce((a, b) => a + b, 0) / n;
            let sxy = 0, sxx = 0;
            vals.forEach((v, i) => { sxy += (i - mx) * (v - my); sxx += (i - mx) ** 2; });
            const b = sxx ? sxy / sxx : 0;
            trend = vals.map((_, i) => my + b * (i - mx));
        }

        charts[id] = new Chart(el, {
            type: "bar", plugins: [labels],
            data: {
                labels: rows.map(r => r.label),
                datasets: [
                    { type: "line", label: "YoY growth % (right axis)", data: gr, yAxisID: "y2", saKind: "growth", order: 0, spanGaps: true,
                      borderColor: c.line, backgroundColor: c.surface, pointBackgroundColor: c.surface, pointBorderColor: c.line,
                      pointBorderWidth: 2, pointRadius: n > 30 ? 0 : 4, borderWidth: 2.2 },
                    ...(trend ? [{ type: "line", label: "Trend", data: trend, yAxisID: "y", order: 1, borderColor: c.trend, borderDash: [6, 4], borderWidth: 1.6, pointRadius: 0 }] : []),
                    { label: `${unit} (left axis)`, data: vals, yAxisID: "y", saKind: "bar", order: 2, backgroundColor: c.bar, borderRadius: 2, maxBarThickness: 48 }
                ]
            },
            options: {
                responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, transitions: { resize: { animation: { duration: 0 } } },
                interaction: { mode: "index", intersect: false },
                plugins: {
                    legend: { position: "top", align: "start", labels: { color: c.muted, boxWidth: 10, boxHeight: 10, font: { size: 11 }, filter: i => i.text !== "Trend" } },
                    tooltip: { callbacks: { label: x => x.dataset.saKind === "growth" ? ` YoY growth: ${x.raw == null ? "–" : (x.raw >= 0 ? "+" : "") + x.raw.toFixed(1) + "%"}` : x.dataset.label === "Trend" ? ` Trend: ${fmt(x.raw)}` : ` ${unit}: ${fmt(x.raw)}` } },
                    saLabels: { on: n <= 24, fmt, text: c.text, pos: c.pos, neg: c.neg, surface: c.surface, onBar: c.onBar }
                },
                scales: {
                    x: { grid: { display: false }, ticks: { color: c.muted, font: { size: 10 }, maxRotation: 60, autoSkip: true, maxTicksLimit: 24 } },
                    y: { beginAtZero: true, grace: "14%", grid: { color: c.grid }, ticks: { color: c.muted, font: { size: 10 }, callback: v => fmt(v) } },
                    y2: { position: "right", grace: "18%", grid: { display: false }, ticks: { color: c.muted, font: { size: 10 }, callback: v => v + "%" } }
                }
            }
        });
    }

    /* ---------- table ---------- */
    /** head: [{t, num}] · rows: [[html, …]] (cells are trusted HTML built by the caller) */
    function table(head, rows) {
        return `<table class="tbl"><thead><tr>${head.map(h => `<th class="${h.num ? "num" : ""}">${esc(h.t)}</th>`).join("")}</tr></thead>
            <tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${head[i].num ? "num" : ""}">${c}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${head.length}" class="none">No data for this selection.</td></tr>`}</tbody></table>`;
    }

    /* ---------- export ---------- */
    function download(rows, name, kind) {
        if (!rows.length) return false;
        const heads = Object.keys(rows[0]), stamp = new Date().toISOString().slice(0, 10);
        let blob, file;
        if (kind === "csv") {
            const q = v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
            blob = new Blob(["\uFEFF" + [heads.map(q).join(","), ...rows.map(r => heads.map(h => q(r[h])).join(","))].join("\n")], { type: "text/csv;charset=utf-8" });
            file = `${name}_${stamp}.csv`;
        } else {
            const x = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
            const cell = v => `<Cell><Data ss:Type="${typeof v === "number" ? "Number" : "String"}">${x(v ?? "")}</Data></Cell>`;
            const xml = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Data"><Table>` +
                `<Row>${heads.map(cell).join("")}</Row>${rows.map(r => `<Row>${heads.map(h => cell(r[h])).join("")}</Row>`).join("")}</Table></Worksheet></Workbook>`;
            blob = new Blob([xml], { type: "application/vnd.ms-excel" });
            file = `${name}_${stamp}.xls`;
        }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = file;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        return true;
    }

    return { combo, destroy, table, download, esc };
})();
