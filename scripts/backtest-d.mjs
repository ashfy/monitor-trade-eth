// node scripts/backtest-d.mjs <eth15m.csv.gz> [funding.csv]   Versi B vs D di hari yang sama. Aturan D dibaca dari data/forward-d.json.
import { readFileSync } from "node:fs";
import { evaluateDay } from "../assets/engine.js";
import { buildSetups, aggregate } from "../assets/autosetup.js";
import { applyTargets } from "../assets/versid.js";
import { load, stats } from "./backtest.mjs";

const D = 864e5, SLIP = 0.0002, HOLD = 180; // posisi diikuti sampai SL/TP, paling lama 180 hari
const rules = JSON.parse(readFileSync(new URL("../data/forward-d.json", import.meta.url))).rules;
const all = load(process.argv[2]), daily = aggregate(all, 24), END = all[all.length - 1].t + 9e5;
const fund = process.argv[3] ? readFileSync(process.argv[3], "utf8").trim().split("\n").map((r) => r.split(",").map(Number)) : [];
const idx = (t) => Math.round((t - all[0].t) / 9e5);

/** mode: "B" = TP 1:1,7; "D" = TP level; "Bf" = TP 1:1,7 hanya untuk setup yang diterima D. */
export function run(mode, from, to) {
  const trades = [], n = { days: 0, setups: 0, skipped: 0 };
  let busy = 0, open = null;
  for (let day = from; day < to; day += D) {
    if (busy > day) continue;
    const base = buildSetups(all.slice(Math.max(0, idx(day - 25 * D)), idx(day)), day, rules);
    let b = base;
    if (mode !== "B" && base.setups.length) {
      b = applyTargets(base, daily.slice(Math.max(0, Math.round((day - daily[0].t) / D) - 200), Math.round((day - daily[0].t) / D) + 1), day, rules);
      n.skipped += b.skipped.length;
      if (mode === "Bf") b = { ...b, setups: b.setups.map((s) => ({ ...s, tp: base.setups.find((x) => x.id === s.id).tp })) };
    }
    if (!b.setups.length) continue;
    n.days++; n.setups += b.setups.length;
    const doc = { date: new Date(day).toISOString().slice(0, 10), activeFrom: new Date(day).toISOString(), setups: b.setups };
    const t = evaluateDay(doc, all.slice(idx(day) - 1, idx(day + HOLD * D)), { minRR: 1.3 }, day + (HOLD + 1) * D).trade;
    if (!t) continue;
    if (!t.result) { open = { date: doc.date, rr: t.rr }; busy = day + HOLD * D; continue; }
    busy = t.closedAt;
    const risk = Math.abs(t.entry - t.sl), d = t.side === "short" ? -1 : 1, s = b.setups.find((x) => x.id === t.setupId);
    const gross = (d * (t.exit - t.entry)) / risk;
    const cost = ((t.entry + t.exit) * 0.0005 + (t.result === "sl" ? t.exit * SLIP : 0)) / risk;
    // Funding dihitung dengan harga entry sebagai perkiraan nilai posisi.
    const f = fund.reduce((a, [x, r]) => (x > t.filledAt && x <= t.closedAt ? a + d * r : a), 0) * (t.entry / risk);
    trades.push({ date: doc.date, day, rr: t.rr, target: s.target || "", gross, R: gross - cost, fund: f, hold: (t.closedAt - t.filledAt) / D });
  }
  return { trades, n, open };
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const row = (tr) => {
  if (tr.length < 2) return { trade: tr.length };
  const s = stats(tr), h = tr.map((x) => x.hold);
  return { trade: s.n, menang: s.win, totalR: s.totalR, avgR: s.avgR, t: s.t, turunR: s.maxDD, kalahBeruntun: s.kalahBeruntun, denganFunding: +(s.totalR - tr.reduce((a, x) => a + x.fund, 0)).toFixed(1), tanpa3Terbaik: +(s.totalR - tr.map((x) => x.R).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0)).toFixed(1), rrMedian: +med(tr.map((x) => x.rr)).toFixed(2), hariMedian: +med(h).toFixed(1), hariTerlama: +Math.max(...h).toFixed(0) };
};
const U = (s) => Date.parse(s + "T00:00:00Z");
const PERIODS = [["2024-01-01", "2026-12-19", "periode uji lama"], ["2024-01-01", "2026-01-01", ""], ["2026-01-01", "2026-12-19", ""], ["2020-07-01", "2024-01-01", "belum pernah dipakai memilih aturan"]];
for (const [a, z, note] of PERIODS) {
  if (all[0].t > U(a) - 180 * D) continue;
  console.log(`\n${a} s.d. ${z} ${note}`);
  const out = {}, res = {};
  for (const m of ["B", "D", "Bf"]) {
    const r = (res[m] = run(m, U(a), Math.min(U(z), END)));
    out[m] = row(r.trades);
    if (r.open) console.log(m, "masih terbuka di akhir:", r.open);
  }
  console.table(out);
  const D_ = res.D;
  console.log("D: hari ada setup", D_.n.days, "| setup dipakai", D_.n.setups, "| dilewati", D_.n.skipped);
  const g = {};
  for (const [k, lo, hi] of [["<3", 0, 3], ["3-6", 3, 5.9], ["6-12", 5.9, 11.5], ["12+", 11.5, 99]]) g[k] = row(D_.trades.filter((x) => x.rr >= lo && x.rr < hi));
  console.table(g, ["trade", "menang", "totalR", "avgR", "hariMedian", "hariTerlama"]);
}
