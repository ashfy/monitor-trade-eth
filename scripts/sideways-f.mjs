// node scripts/sideways-f.mjs <folder data> <hasil jalan-e.json> [keluaran.json]
// Bagian sideways versi F: long dekat batas bawah rentang, short dekat batas atas, hanya saat ADX 4 jam rendah.
// 96 variasi dipilih dari ETH, BTC, BNB, SOL Jul 2020 - 2023; dicek di 2024-2026 dan lima koin lain. Lalu digabung dengan versi E (tren).
import { writeFileSync, readFileSync } from "node:fs";
import { Worker, isMainThread, workerData, parentPort } from "node:worker_threads";
import { load, FEE, SLIP, PILIH, CEK } from "./backtest-e.mjs";
import { stats } from "./backtest.mjs";
const D = 864e5, M15 = 9e5, S = ["ETH", "BTC", "BNB", "SOL", "XRP", "ADA", "DOGE", "LTC", "LINK"], LAMA = S.slice(0, 4), BARU = S.slice(4);
const TEPI = 0.1, MIN_TP = 0.01, MAKS = 7 * 96; // entry 10% dari tepi rentang, target minimal 1% dari harga, paling lama 7 hari

// Tertinggi/terendah w candle terakhir, termasuk candle i.
export function rentang(all, w) {
  const n = all.length, hi = new Float64Array(n).fill(NaN), lo = new Float64Array(n).fill(NaN), a = [], b = []; let p = 0, q = 0;
  for (let i = 0; i < n; i++) {
    while (a.length > p && all[a[a.length - 1]].h <= all[i].h) a.pop(); a.push(i); if (a[p] <= i - w) p++;
    while (b.length > q && all[b[b.length - 1]].l >= all[i].l) b.pop(); b.push(i); if (b[q] <= i - w) q++;
    if (i >= w) { hi[i] = all[a[p]].h; lo[i] = all[b[q]].l; }
  }
  return { hi, lo };
}
// v: w (hari rentang), masuk "sentuh"|"pantul", sl (jarak di luar rentang, x lebar), tp (letak TP dalam rentang), adx [min,maks], bubar (tutup kalau ADX > 25)
// tren: posisi versi E di koin ini. Selama ada posisi tren tidak ada posisi sideways, dan posisi sideways ditutup saat posisi tren dibuka.
export function main(m, v, [from, to], tren = []) {
  const { all, adx4 } = m, { hi, lo } = (m.r ??= {})[v.w] ??= rentang(all, v.w * 96), out = [];
  let pos = null, b = 0;
  for (let i = Math.max(Math.round((from - all[0].t) / M15), 60 * 96); i < all.length && (all[i].t < to || pos); i++) {
    const c = all[i];
    while (b < tren.length && tren[b].tutup < c.t) b++;
    const blok = b < tren.length && tren[b].t <= c.t;
    if (!pos && !blok && all[i].t < to) { // keputusan memakai data sampai candle i-1; entry di candle i (sentuh) atau di penutupan i (pantul)
      const j = i - 1, A = adx4[j], L = hi[j] - lo[j], q = all[j].c;
      if (A >= v.adx[0] && A < v.adx[1] && L > 0) {
        const y = (x) => lo[j] + x * L;
        for (const d of [1, -1]) {
          const P = (x) => y(d > 0 ? x : 1 - x), tepi = P(TEPI);
          if (d * (q - tepi) <= 0 || d * (P(1 - TEPI) - q) <= 0) { if (v.masuk === "sentuh") continue; }
          let e = null;
          if (d > 0 ? c.l <= tepi : c.h >= tepi) e = v.masuk === "sentuh" ? (d * (c.o - tepi) < 0 ? c.o : tepi) : d * (c.c - tepi) > 0 ? c.c : null;
          if (e === null) continue;
          const sl = P(-v.sl), tp = P(v.tp), k = d * (e - sl);
          if (k <= 0 || d * (tp - e) < MIN_TP * e) continue;
          if (v.masuk === "pantul" && (d > 0 ? c.l <= sl : c.h >= sl)) continue;
          pos = { i, d, e, sl, tp, k }; break;
        }
        if (pos && v.masuk === "pantul") continue;
      }
    }
    if (!pos) continue;
    const { d, e, sl, tp, k } = pos; let x = null, res;
    if (d > 0 ? c.l <= sl : c.h >= sl) { x = i > pos.i && d * (c.o - sl) < 0 ? c.o : sl; res = "sl"; }
    else if (i > pos.i && (d > 0 ? c.h >= tp : c.l <= tp)) { x = tp; res = "tp"; }
    else if (blok) { x = c.c; res = "tren"; }
    else if (v.bubar && adx4[i] > 25 && v.adx[1] <= 25) { x = c.c; res = "bubar"; }
    else if (i - pos.i >= MAKS || i === all.length - 1) { x = c.c; res = "waktu"; }
    if (x === null) continue;
    let f = 0; for (let h = Math.floor(all[pos.i].t / 36e5) + 1; h * 36e5 <= c.t; h++) if (h % 8 === 0) f += d * (m.fund.get(h) ?? 0.0001) * e;
    const g = d * (x - e) / k, biaya = ((e + x) * FEE + (res === "tp" ? 0 : x * SLIP) + f) / k;
    out.push({ t: all[pos.i].t, tutup: c.t, s: m.sym, d, e, sl, tp, x, res, g, R: g - biaya, rr: d * (tp - e) / k });
    pos = null;
  }
  return out;
}
export const V = [];
for (const w of [1, 3, 7]) for (const masuk of ["sentuh", "pantul"]) for (const sl of [0.15, 0.4]) for (const tp of [0.5, 0.8]) for (const a of [20, 25]) for (const bubar of [false, true]) V.push({ w, masuk, sl, tp, adx: [0, a], bubar });
const nama = (v) => `${v.w}h ${v.masuk} SL${v.sl} TP${v.tp} ADX${v.adx.join("-")}${v.bubar ? " bubar" : ""}`;

if (!isMainThread && workerData?.f) {
  const { dir, coins, vs, tren } = workerData, o = {};
  for (const s of coins) { const m = load(dir, s); o[s] = vs.map((v) => main(m, v, [PILIH[0], CEK[1]], v.gabung ? tren[s] : [])); }
  parentPort.postMessage(o);
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2], E = JSON.parse(readFileSync(process.argv[3])).trades;
  const jalan = async (vs) => Object.assign({}, ...await Promise.all([["ETH", "XRP", "LINK"], ["BTC", "ADA"], ["BNB", "DOGE"], ["SOL", "LTC"]].map((coins) => new Promise((ok, no) => new Worker(new URL(import.meta.url), { workerData: { f: 1, dir, coins, vs, tren: E } }).on("message", ok).on("error", no)))));
  const tB = (a) => { const h = new Map(); for (const x of a) { const w = Math.floor(x.t / (28 * D)); h.set(w, (h.get(w) || 0) + x.R); } const w = [...h.values()], mu = w.reduce((p, q) => p + q, 0) / w.length; return +(mu / Math.sqrt(w.reduce((p, q) => p + (q - mu) ** 2, 0) / (w.length - 1) / w.length)).toFixed(2); };
  const dari = (o, k) => (coins, p) => { const a = coins.flatMap((s) => o[s][k]).filter((x) => x.t >= p[0] && x.t < p[1]).sort((x, y) => x.tutup - y.tutup); return a.length > 2 ? { ...stats(a.map((x) => ({ R: x.R, gross: x.g }))), tB: tB(a) } : { n: a.length }; };
  const o = await jalan(V), rows = V.map((v, k) => ({ v, k, f: dari(o, k) })).map((r) => ({ ...r, p: r.f(LAMA, PILIH), c: r.f(LAMA, CEK) })).sort((a, b) => b.p.tB - a.p.tB);
  const show = (r) => { const b1 = r.f(BARU, PILIH), b2 = r.f(BARU, CEK), e1 = r.f(["ETH"], PILIH), e2 = r.f(["ETH"], CEK); return { aturan: nama(r.v), n1: r.p.n, win1: r.p.win, kotor1: r.p.grossR, R1: r.p.totalR, t1: r.p.tB, n2: r.c.n, win2: r.c.win, kotor2: r.c.grossR, R2: r.c.totalR, t2: r.c.tB, dd2: r.c.maxDD, eth1: e1.totalR, eth2: e2.totalR, baru1: b1.totalR, baru2: b2.totalR }; };
  console.table([...rows.slice(0, 12), ...rows.slice(-3)].map(show));
  const hit = (f) => rows.filter(f).length;
  console.log("dari", rows.length, "| untung 20-23:", hit((r) => r.p.totalR > 0), "| 24-26:", hit((r) => r.c.totalR > 0), "| keduanya:", hit((r) => r.p.totalR > 0 && r.c.totalR > 0), "| tanpa biaya keduanya:", hit((r) => r.p.grossR > 0 && r.c.grossR > 0), "| ETH keduanya:", hit((r) => r.f(["ETH"], PILIH).totalR > 0 && r.f(["ETH"], CEK).totalR > 0), "| 5 koin lain keduanya:", hit((r) => r.f(BARU, PILIH).totalR > 0 && r.f(BARU, CEK).totalR > 0));
  for (const k of ["w", "masuk", "sl", "tp", "bubar"]) for (const x of new Set(V.map((v) => v[k]))) { const q = rows.filter((r) => r.v[k] === x), av = (f) => (q.reduce((a, r) => a + f(r), 0) / q.length).toFixed(3); console.log(k, x, "R/trade", av((r) => r.p.avgR), av((r) => r.c.avgR), "| tanpa biaya", av((r) => r.p.grossR / r.p.n), av((r) => r.c.grossR / r.c.n)); }
  for (const x of [20, 25]) { const q = rows.filter((r) => r.v.adx[1] === x); console.log("ADX <", x, (q.reduce((a, r) => a + r.p.avgR, 0) / q.length).toFixed(3), (q.reduce((a, r) => a + r.c.avgR, 0) / q.length).toFixed(3)); }
  // Kontrol: aturan terpilih yang sama tanpa saringan ADX, dan justru hanya saat tren kuat. Lalu gabungan dengan versi E.
  const top = rows[0].v, K = [top, { ...top, adx: [0, 999] }, { ...top, adx: [25, 999] }, { ...top, gabung: true }], ok = await jalan(K);
  const X = K.map((v, k) => ({ v, f: dari(ok, k) }));
  console.table(X.map((x) => { const p = x.f(LAMA, PILIH), c = x.f(LAMA, CEK); return { aturan: nama(x.v) + (x.v.gabung ? " + E" : ""), n1: p.n, avg1: p.avgR, R1: p.totalR, kotor1: p.grossR, n2: c.n, avg2: c.avgR, R2: c.totalR, kotor2: c.grossR, dd2: c.maxDD, win2: c.win }; }));
  for (const s of S) { const a = X[0].f([s], PILIH), b = X[0].f([s], CEK); console.log(s, a.totalR, b.totalR, "n", a.n, b.n, "win", b.win, "dd", b.maxDD, "beruntun", b.kalahBeruntun); }
  const res = {}; for (const x of LAMA.flatMap((s) => ok[s][0])) { const r = (res[x.res] ??= { n: 0, R: 0 }); r.n++; r.R += x.R; } console.log("cara keluar", JSON.stringify(res));
  // Rupiah: tren 25rb, sideways 15rb per trade.
  for (const [n, p] of [["20-23", PILIH], ["24-26", CEK]]) {
    const q = (a) => a.filter((x) => x.t >= p[0] && x.t < p[1]), e = LAMA.flatMap((s) => q(E[s]).map((x) => ({ tutup: x.tutup, R: x.R * 25 }))), f = LAMA.flatMap((s) => q(ok[s][3]).map((x) => ({ tutup: x.tutup, R: x.R * 15 })));
    for (const [l, a] of [["tren saja", e], ["sideways saja", f], ["gabungan", [...e, ...f]]]) { const z = stats(a.sort((x, y) => x.tutup - y.tutup).map((x) => ({ ...x, gross: 0 }))); console.log(n, l, "trade", z.n, "win", z.win, "hasil rb", z.totalR, "turun terdalam rb", z.maxDD, "beruntun", z.kalahBeruntun); }
  }
  // Semua 96 variasi dalam bentuk gabungan (sideways hanya saat tidak ada posisi tren di koin itu).
  const og = await jalan(V.map((v) => ({ ...v, gabung: true }))), G = V.map((v, k) => ({ v, f: dari(og, k) })).map((r) => ({ ...r, p: r.f(LAMA, PILIH), c: r.f(LAMA, CEK) })).sort((a, b) => b.p.tB - a.p.tB);
  console.log("bagian sideways saat digabung:"); console.table(G.slice(0, 8).map(show));
  console.log("untung 20-23:", G.filter((r) => r.p.totalR > 0).length, "| 24-26:", G.filter((r) => r.c.totalR > 0).length, "| keduanya:", G.filter((r) => r.p.totalR > 0 && r.c.totalR > 0).length, "| 5 koin lain keduanya:", G.filter((r) => r.f(BARU, PILIH).totalR > 0 && r.f(BARU, CEK).totalR > 0).length);
  if (process.argv[4]) writeFileSync(process.argv[4], JSON.stringify({ top, rows: rows.map((r) => ({ v: r.v, p: r.p, c: r.c })), side: Object.fromEntries(LAMA.map((s) => [s, ok[s]])), E }));
}
