// node scripts/uji-tpsl.mjs <eth15m.csv.gz>   Entry versi B, berbagai SL dan cara keluar. Dipilih di satu periode, dicek di periode lain.
import { readFileSync } from "node:fs";
import { evaluateDay } from "../assets/engine.js";
import { buildSetups, aggregate } from "../assets/autosetup.js";
import { applyTargets } from "../assets/versid.js";
import { load, stats } from "./backtest.mjs";
const D = 864e5, SLIP = 0.0002, HOLD = 180;
const rules = JSON.parse(readFileSync(new URL("../data/forward-d.json", import.meta.url))).rules;
const all = load(process.argv[2]), daily = aggregate(all, 24), idx = (t) => Math.round((t - all[0].t) / 9e5), U = (s) => Date.parse(s + "T00:00:00Z");
const SLS = [1, 1.5, 2, 2.5, 3];
// tp: kelipatan risiko, "level" = aturan versi D, null = tanpa TP. be: SL ke entry setelah untung be R. trail: SL mengikuti sejauh trail R dari harga terbaik.
const EXITS = { "1:1,7": { tp: 1.7 }, "1:2": { tp: 2 }, "1:3": { tp: 3 }, "1:4": { tp: 4 }, "1:6": { tp: 6 }, "1:3 BE1": { tp: 3, be: 1 }, "1:6 BE2": { tp: 6, be: 2 }, "trail 1R": { tp: null, trail: 1 }, "trail 2R": { tp: null, trail: 2 }, level: { tp: "level" }, "level BE3": { tp: "level", be: 3 } };

const cache = new Map();
const built = (day, slAtr) => {
  const k = day + "|" + slAtr;
  if (!cache.has(k)) cache.set(k, buildSetups(all.slice(Math.max(0, idx(day - 25 * D)), idx(day)), day, { ...rules, slAtr }));
  return cache.get(k);
};
function run(slAtr, x, from, to) {
  const out = [];
  let busy = 0;
  for (let day = from; day < to; day += D) {
    if (busy > day) continue;
    let b = built(day, slAtr);
    if (!b.setups.length) continue;
    if (x.tp === "level") { const k = Math.round((day - daily[0].t) / D); b = applyTargets(b, daily.slice(Math.max(0, k - 200), k + 1), day, rules); }
    const setups = b.setups.map((s) => (x.tp === "level" ? s : { ...s, tp: s.trigger + (s.trigger - s.sl) * (x.tp ?? 1000) }));
    if (!setups.length) continue;
    // Mesin asli menentukan entry; keluar dihitung di bawah supaya SL bisa bergerak. TP short 1000R bisa di bawah nol, itu hanya penanda "tanpa TP".
    const t = evaluateDay({ date: new Date(day).toISOString().slice(0, 10), activeFrom: new Date(day).toISOString(), setups }, all.slice(idx(day) - 1, idx(day + 1.2 * D)), { minRR: 1.3 }, day + 2 * D).trade;
    if (!t) continue;
    const d = t.side === "short" ? -1 : 1, risk = Math.abs(t.entry - t.sl), i0 = idx(t.filledAt), end = Math.min(all.length, i0 + HOLD * 96);
    let sl = t.sl, best = t.entry, exit = null, hitTp = false, i = i0;
    for (; i < end; i++) {
      const c = all[i], bad = d > 0 ? c.l : c.h, good = d > 0 ? c.h : c.l;
      if (d * (bad - sl) <= 0) { exit = sl; break; } // SL dulu, seperti mesin asli
      if (i > i0 && x.tp && d * (good - t.tp) >= 0) { exit = t.tp; hitTp = true; break; }
      if (i > i0 && d * (good - best) > 0) best = good;
      if (x.be && d * (best - t.entry) >= x.be * risk && d * (t.entry - sl) > 0) sl = t.entry;
      if (x.trail && d * (best - d * x.trail * risk - sl) > 0) sl = best - d * x.trail * risk;
    }
    if (exit === null) { i = end - 1; exit = all[i].c; } // tidak selesai: dinilai di harga terakhir
    busy = all[i].t;
    const R = (d * (exit - t.entry)) / risk - ((t.entry + exit) * 0.0005 + (hitTp ? 0 : exit * SLIP)) / risk;
    out.push({ R, gross: R });
  }
  return out;
}
const P = [["2020-07-01", "2022-04-01"], ["2022-04-01", "2024-01-01"], ["2024-01-01", "2025-07-01"], ["2025-07-01", "2026-12-19"]];
const rows = [];
for (const sl of SLS) for (const [name, x] of Object.entries(EXITS)) {
  const p = P.map(([a, z]) => run(sl, x, U(a), U(z))), h1 = [...p[0], ...p[1]], h2 = [...p[2], ...p[3]], s = stats([...h1, ...h2]);
  const sum = (q) => q.reduce((a, y) => a + y.R, 0);
  rows.push({ sl, keluar: name, n: s.n, win: s.win, R1: +sum(h1).toFixed(1), R2: +sum(h2).toFixed(1), perEmpat: p.map((q) => sum(q).toFixed(0)).join(" / "), t: s.t, dd: s.maxDD, runtun: s.kalahBeruntun, tanpa5: +(s.totalR - [...h1, ...h2].map((y) => y.R).sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0)).toFixed(1) });
}
console.table(rows);
const rank = (k) => [...rows].sort((a, b) => b[k] - a[k]);
for (const [a, b] of [["R1", "R2"], ["R2", "R1"]]) {
  const o = rank(b);
  console.log(`5 terbaik menurut ${a}, lalu peringkatnya di ${b} dari ${rows.length}:`, rank(a).slice(0, 5).map((r) => `SL ${r.sl} ${r.keluar}: ${r[a]} -> ${r[b]} (#${o.indexOf(r) + 1})`));
}
const m1 = rows.reduce((a, r) => a + r.R1, 0) / rows.length, m2 = rows.reduce((a, r) => a + r.R2, 0) / rows.length;
console.log("rata-rata semua kombinasi", m1.toFixed(1), m2.toFixed(1), "| korelasi R1-R2", (rows.reduce((a, r) => a + (r.R1 - m1) * (r.R2 - m2), 0) / Math.sqrt(rows.reduce((a, r) => a + (r.R1 - m1) ** 2, 0) * rows.reduce((a, r) => a + (r.R2 - m2) ** 2, 0))).toFixed(2));
