// node scripts/harian-e.mjs <folder data> [keluaran.json]
// Wajib trade tiap hari, TP:SL 1:1. Yang dicari: penentu arah dengan win rate tertinggi. Dipilih di ETH Jul 2020 - 2023, dicek di 2024-2026.
import { writeFileSync } from "node:fs";
import { load, FEE, SLIP, PILIH, CEK } from "./backtest-e.mjs";
export const S = ["ETH", "BTC", "BNB", "SOL", "XRP", "ADA", "DOGE", "LTC", "LINK"];
const D = 864e5, dir = process.argv[2];
export const M = Object.fromEntries(S.map((s) => [s, load(dir, s)]));
const JAM = [7, 14, 21], SL = [0.3, 0.6]; // jam entry WIB dan jarak SL dalam ATR harian. Ditutup paksa sebelum entry besok.

// Satu trade dari harga tutup candle i. rr = TP dibanding SL.
export function trade(m, i, d, k, rr = 1) {
  const e = m.all[i].c, sl = e - d * k, tp = e + d * k * rr;
  let x = null, res = "waktu", j = i + 1;
  for (; j <= i + 95; j++) { const c = m.all[j]; if (d > 0 ? c.l <= sl : c.h >= sl) { x = sl; res = "sl"; break; } if (d > 0 ? c.h >= tp : c.l <= tp) { x = tp; res = "tp"; break; } }
  if (x === null) { j = i + 95; x = m.all[j].c; }
  let f = 0; for (let h = Math.floor(m.all[i].t / 36e5) + 1; h * 36e5 <= m.all[j].t; h++) if (h % 8 === 0) f += d * (m.fund.get(h) ?? 0.0001) * e;
  const g = d * (x - e) / k;
  return { g, R: g - ((e + x) * FEE + (res === "tp" ? 0 : x * SLIP) + f) / k };
}
const btcAt = (m, i) => i + Math.round((m.all[0].t - M.BTC.all[0].t) / 9e5);
export function fitur(m, i) {
  const c = m.all, a = m.atrD[i], p = c[i].c, b = M.BTC, bi = btcAt(m, i), mv = (n) => (p - c[i - n].c) / a, h = Math.floor(c[i].t / 36e5);
  let f = 0; for (let k = h; k > h - 8; k--) if (m.fund.has(k)) f = m.fund.get(k);
  let hi = -Infinity, lo = Infinity; for (let k = i - 95; k <= i; k++) { hi = Math.max(hi, c[k].h); lo = Math.min(lo, c[k].l); }
  return [mv(4), mv(16), mv(96), mv(288), mv(672), mv(1920), (p - m.e50[i]) / a, m.up4[i], m.upD[i], (m.rsi[i] - 50) / 20, Math.max(-5, Math.min(5, f * 5000)), (b.all[bi].c - b.all[bi - 96].c) / b.atrD[bi], (p - lo) / (hi - lo || 1) - 0.5, (m.adx4[i] - 25) / 10];
}
const sg = (x) => (x >= 0 ? 1 : -1);
export const ARAH = {
  "selalu long": () => 1, "selalu short": () => -1,
  "ikut tren harian": (f) => f[8], "ikut tren 4 jam": (f) => f[7] || f[8],
  "ikut gerak 24 jam": (f) => sg(f[2]), "lawan gerak 24 jam": (f) => -sg(f[2]),
  "ikut gerak 7 hari": (f) => sg(f[4]), "lawan gerak 4 jam": (f) => -sg(f[1]),
  "ikut gerak BTC 24 jam": (f) => sg(f[11]), "lawan funding": (f) => -sg(f[10] - 0.5),
  "lawan RSI 15 menit": (f) => -sg(f[9]), "suara terbanyak (tren harian, 4 jam, 7 hari)": (f) => sg(f[8] + (f[7] || f[8]) + sg(f[4])),
};
export function hari(m, jam, from, to) { const out = [], s = m.all[0].t; for (let d = Math.max(from, s + 60 * D); d < to; d += D) { const i = Math.round((d - s) / 9e5) + (jam - 7) * 4 - 1; if (i + 96 < m.all.length && btcAt(m, i) > 5760) out.push(i); } return out; }
export const ring = (a) => ({ n: a.length, win: +(100 * a.filter((x) => x.R > 0).length / a.length).toFixed(1), kotor: +(a.reduce((q, x) => q + x.g, 0) / a.length).toFixed(3), avg: +(a.reduce((q, x) => q + x.R, 0) / a.length).toFixed(3), R: +a.reduce((q, x) => q + x.R, 0).toFixed(1) });
const uji = (m, jam, sl, fn, p) => hari(m, jam, ...p).map((i) => ({ t: m.all[i].t, ...trade(m, i, fn(fitur(m, i), i), sl * m.atrD[i]) }));

if (import.meta.url === `file://${process.argv[1]}`) {
const rows = [];
for (const jam of JAM) for (const sl of SL) for (const [n, fn] of Object.entries(ARAH)) rows.push({ n, jam, sl, fn, a: ring(uji(M.ETH, jam, sl, fn, PILIH)), b: ring(uji(M.ETH, jam, sl, fn, CEK)) });
rows.sort((x, y) => y.a.win - x.a.win);
const show = (r) => ({ arah: r.n, jam: r.jam, sl: r.sl, win1: r.a.win, R1: r.a.R, win2: r.b.win, R2: r.b.R, n2: r.b.n });
console.log(rows.length, "kombinasi, win rate tertinggi di 2020-2023:"); console.table(rows.slice(0, 8).map(show));
console.log("win rate tertinggi di 2024-2026 (dilihat belakangan):"); console.table([...rows].sort((x, y) => y.b.win - x.b.win).slice(0, 4).map(show));
console.log("untung 1:", rows.filter((r) => r.a.R > 0).length, "untung 2:", rows.filter((r) => r.b.R > 0).length, "keduanya:", rows.filter((r) => r.a.R > 0 && r.b.R > 0).map((r) => `${r.n} ${r.jam} SL${r.sl} ${r.a.R}/${r.b.R}`));
const top = rows[0];
console.log("pilihan teratas di koin lain 24-26:", S.slice(1).map((s) => { const x = ring(uji(M[s], top.jam, top.sl, top.fn, CEK)); return `${s} ${x.win}% ${x.R}R`; }).join(", "));

// Regresi logistik: tiap tahun dilatih ulang dari semua koin memakai data sebelum tahun itu saja, lalu menebak arah tahun tersebut.
function latih(X, y) { const k = X[0].length, w = new Float64Array(k + 1); for (let it = 0; it < 150; it++) { const g = new Float64Array(k + 1); X.forEach((x, r) => { let z = w[k]; for (let j = 0; j < k; j++) z += w[j] * x[j]; const e = 1 / (1 + Math.exp(-z)) - y[r]; for (let j = 0; j < k; j++) g[j] += e * x[j]; g[k] += e; }); for (let j = 0; j <= k; j++) w[j] -= 0.5 * (g[j] / X.length + (j < k ? 0.01 * w[j] : 0)); } return w; }
const seri = {};
for (const jam of JAM) for (const sl of SL) {
  const data = S.flatMap((s) => hari(M[s], jam, Date.parse("2020-04-01"), CEK[1]).map((i) => ({ s, i, t: M[s].all[i].t, f: fitur(M[s], i) }))).filter((q) => q.f.every(Number.isFinite));
  for (const q of data) { q.L = trade(M[q.s], q.i, 1, sl * M[q.s].atrD[q.i]); q.S = trade(M[q.s], q.i, -1, sl * M[q.s].atrD[q.i]); }
  const hasil = [];
  for (let th = 2022; th <= 2026; th++) {
    const a = Date.parse(`${th}-01-01`), z = Date.parse(`${th + 1}-01-01`), tr = data.filter((q) => q.t < a - 2 * D), te = data.filter((q) => q.t >= a && q.t < z), k = tr[0].f.length;
    const mu = [...Array(k).keys()].map((j) => tr.reduce((q, x) => q + x.f[j], 0) / tr.length), sd = mu.map((u, j) => Math.sqrt(tr.reduce((q, x) => q + (x.f[j] - u) ** 2, 0) / tr.length) || 1), nz = (f) => f.map((x, j) => (x - mu[j]) / sd[j]);
    const w = latih(tr.map((q) => nz(q.f)), tr.map((q) => (q.L.g > q.S.g ? 1 : 0)));
    for (const q of te) { const f = nz(q.f); let v = w[k]; f.forEach((x, j) => (v += w[j] * x)); hasil.push({ t: q.t, s: q.s, yakin: Math.abs(v), ...(v >= 0 ? q.L : q.S) }); }
  }
  const e = hasil.filter((x) => x.s === "ETH"), l = hasil.filter((x) => x.s !== "ETH"), c = (a) => a.filter((x) => x.t >= CEK[0]), yk = [...hasil].sort((a, b) => b.yakin - a.yakin).slice(0, hasil.length / 5 | 0);
  console.log(`model jam ${jam} SL ${sl}: ETH 22-26`, JSON.stringify(ring(e)), "| ETH 24-26", JSON.stringify(ring(c(e))), "| koin lain 22-26", JSON.stringify(ring(l)), "| 20% paling yakin", JSON.stringify(ring(yk)));
}
// Win rate besar lewat TP dekat: arah tren harian, SL 0,6 ATR.
console.log("TP lebih dekat, ETH 24-26:"); const dekat = [1, 0.5, 0.33, 0.2, 0.1].map((rr) => { const a = hari(M.ETH, 7, ...CEK).map((i) => ({ t: M.ETH.all[i].t, ...trade(M.ETH, i, M.ETH.upD[i], 0.6 * M.ETH.atrD[i], rr) })); return { rr, ...ring(a), seri: a.map((x) => [x.t, x.R]) }; });
console.table(dekat.map(({ seri, ...x }) => x));
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ rows: rows.map(({ fn, ...r }) => r), dekat }));
}
