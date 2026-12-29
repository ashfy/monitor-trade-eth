// node scripts/jalan-e.mjs <folder data> [keluaran.json]
// Entry sama dengan aturan 21.00 (searah tren harian), tetapi untung dibiarkan jalan: tanpa TP, keluar saat SL kena atau tren harian berbalik (dicek 21.00).
// Dipilih dari ETH, BTC, BNB, SOL Jul 2020 - 2023; dicek di 2024-2026 dan lima koin lain. Satu posisi per koin.
import { writeFileSync } from "node:fs";
import { M, S, fitur, hari, ring, trade } from "./harian-e.mjs";
import { PILIH, CEK, FEE, SLIP } from "./backtest-e.mjs";
import { stats } from "./backtest.mjs";
const D = 864e5, MAKER = 0.0002, LAMA = S.slice(0, 4), BARU = S.slice(4);
const saring = (f, d) => f[13] > 0 && f[10] * d < 0.75;
const titik = Object.fromEntries(S.map((s) => [s, hari(M[s], 21, PILIH[0], CEK[1]).map((i) => ({ i, d: M[s].upD[i], ok: saring(fitur(M[s], i), M[s].upD[i]) }))]));

// 1) Aturan 1:1 yang sudah disaring, dengan fee maker saat masuk dan saat TP. Order limit dianggap selalu terisi (optimistis).
const murah = (s, p) => titik[s].filter((q) => q.ok && M[s].all[q.i].t >= p[0] && M[s].all[q.i].t < p[1]).map((q) => { const m = M[s], k = 0.6 * m.atrD[q.i], e = m.all[q.i].c, x = trade(m, q.i, q.d, k), tp = Math.abs(x.g - 1) < 1e-9; return { t: m.all[q.i].t, g: x.g, R: x.R + (e * (FEE - MAKER) + (tp ? (e + q.d * k) * (FEE - MAKER) : 0)) / k }; });
for (const [n, c] of [["ETH", ["ETH"]], ["4 koin", LAMA], ["5 koin lain", BARU]]) console.log("fee maker,", n, JSON.stringify(ring(c.flatMap((s) => murah(s, PILIH)))), JSON.stringify(ring(c.flatMap((s) => murah(s, CEK)))));

// 2) Untung dibiarkan jalan.
export function jalan(s, v, p) {
  const m = M[s], out = [], T = titik[s].filter((q) => m.all[q.i].t >= p[0] && m.all[q.i].t < p[1]);
  for (let a = 0; a < T.length; a++) {
    const q = T[a]; if (v.saring && !q.ok) continue;
    const d = q.d, e = m.all[q.i].c, k = v.sl * m.atrD[q.i]; let sl = e - d * k, best = e, x = null, res = "tren", j = q.i + 1, b = a + 1;
    const akhir = T[T.length - 1].i;
    for (; j <= akhir; j++) {
      const c = m.all[j];
      if (d > 0 ? c.l <= sl : c.h >= sl) { x = d > 0 ? Math.min(sl, c.o) : Math.max(sl, c.o); res = "sl"; break; }
      best = d > 0 ? Math.max(best, c.h) : Math.min(best, c.l);
      if (v.ikut) { const y = best - d * k; if (d * (y - sl) > 0) sl = y; }
      if (b < T.length && j === T[b].i) { if (T[b].d !== d) { x = c.c; break; } b++; }
    }
    if (x === null) { j = akhir; x = m.all[j].c; res = "akhir"; }
    let f = 0; for (let h = Math.floor(m.all[q.i].t / 36e5) + 1; h * 36e5 <= m.all[j].t; h++) if (h % 8 === 0) f += d * (m.fund.get(h) ?? 0.0001) * m.all[q.i + Math.round((h * 36e5 - m.all[q.i].t) / 9e5)].o;
    const g = d * (x - e) / k;
    out.push({ t: m.all[q.i].t, tutup: m.all[j].t, s, d, g, R: g - ((e + x) * FEE + x * SLIP + f) / k });
    while (a + 1 < T.length && T[a + 1].i < j) a++; // posisi berikutnya baru dibuka setelah yang ini tutup
  }
  return out;
}
const tMinggu = (a) => { const h = new Map(); for (const x of a) { const w = Math.floor(x.t / (28 * D)); h.set(w, (h.get(w) || 0) + x.R); } const w = [...h.values()], mu = w.reduce((p, q) => p + q, 0) / w.length; return +(mu / Math.sqrt(w.reduce((p, q) => p + (q - mu) ** 2, 0) / (w.length - 1) / w.length)).toFixed(2); };
const kol = (coins, v, p) => { const a = coins.flatMap((s) => jalan(s, v, p)).sort((x, y) => x.tutup - y.tutup); return { ...stats(a.map((x) => ({ R: x.R, gross: x.g }))), tBulan: tMinggu(a) }; };
const V = []; for (const sl of [0.6, 1, 2, 3]) for (const ikut of [false, true]) for (const sr of [false, true]) V.push({ sl, ikut, saring: sr });
const rows = V.map((v) => ({ v, p: kol(LAMA, v, PILIH), c: kol(LAMA, v, CEK), e1: kol(["ETH"], v, PILIH), e2: kol(["ETH"], v, CEK), b1: kol(BARU, v, PILIH), b2: kol(BARU, v, CEK) }));
rows.sort((a, b) => b.p.tBulan - a.p.tBulan);
console.table(rows.map((r) => ({ SL: r.v.sl, trailing: r.v.ikut, saring: r.v.saring, n1: r.p.n, R1: r.p.totalR, t1: r.p.tBulan, n2: r.c.n, R2: r.c.totalR, t2: r.c.tBulan, dd2: r.c.maxDD, eth1: r.e1.totalR, eth2: r.e2.totalR, ethN2: r.e2.n, ethWin2: r.e2.win, baru1: r.b1.totalR, baru2: r.b2.totalR, tb2: r.b2.tBulan })));
const top = rows[0]; console.log("TERPILIH", JSON.stringify(top.v), "ETH 24-26", JSON.stringify(top.e2), "\nETH 20-23", JSON.stringify(top.e1));
for (const s of S) { const x = jalan(s, top.v, CEK), r = x.map((y) => y.R).sort((a, b) => b - a), long = x.filter((y) => y.d > 0).reduce((a, y) => a + y.R, 0); console.log(s, "20-23", stats(jalan(s, top.v, PILIH).map((y) => ({ R: y.R, gross: 0 }))).totalR, "24-26", stats(x.map((y) => ({ R: y.R, gross: 0 }))).totalR, "n", x.length, "tanpa 3 terbaik", r.slice(3).reduce((a, b) => a + b, 0).toFixed(1), "long", long.toFixed(1), "lama rata2 hari", (x.reduce((a, y) => a + (y.tutup - y.t) / D, 0) / x.length).toFixed(1)); }
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ v: top.v, trades: Object.fromEntries(S.map((s) => [s, jalan(s, top.v, [PILIH[0], CEK[1]])])) }));
