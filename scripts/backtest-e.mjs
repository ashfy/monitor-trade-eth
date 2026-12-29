// node scripts/backtest-e.mjs <folder data> [keluaran.json] [--putaran2] [--murah]
// Versi E (trade harian): 96 variasi dipilih di ETH Jul 2020 - 2023, lalu dicek di ETH 2024-2026 dan di BTC, BNB, SOL.
// Folder berisi <KOIN>USDT-k.csv.gz (t,o,h,l,c 15M) dan <KOIN>USDT-f.csv.gz (t,jam,funding) dari arsip Binance.
import { writeFileSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { stats } from "./backtest.mjs";
import { adx } from "../assets/autosetup.js";

const D = 864e5, M15 = 9e5, U = (s) => Date.parse(s + "T00:00:00Z");
export const FEE = 0.0005, SLIP = 0.0002;
const MAKER = 0.0002; // --murah: limit entry dan TP dihitung 0,02%, keluar lewat SL/waktu tetap 0,05%
const LAST_ENTRY = 14 * 4, CLOSE = 16 * 4; // candle ke-n sejak 07.00 WIB: entry terakhir 21.00, tutup paksa 23.00 WIB
const read = (f) => gunzipSync(readFileSync(f)).toString().trim().split("\n").map((r) => r.split(",").map(Number));

export function load(dir, sym) {
  const raw = read(`${dir}/${sym}USDT-k.csv.gz`), c = [];
  for (const [t, o, h, l, cl] of raw) {
    // Celah data diisi candle datar supaya indeks tetap 15 menit.
    while (c.length && t - c[c.length - 1].t > M15) { const p = c[c.length - 1]; c.push({ t: p.t + M15, o: p.c, h: p.c, l: p.c, c: p.c }); }
    c.push({ t, o, h: h, l, c: cl });
  }
  const start = c.findIndex((x) => x.t % D === 0), all = c.slice(start);
  const fund = new Map(read(`${dir}/${sym}USDT-f.csv.gz`).map((r) => [Math.round(r[0] / 36e5), r[2]]));
  return { sym, all, fund, ...indicators(all) };
}
// Nilai di indeks i hanya memakai bar yang sudah tutup pada akhir candle 15M ke-i.
function indicators(all) {
  const n = all.length, col = () => new Float64Array(n).fill(NaN);
  const e20 = col(), e50 = col(), atr = col(), up4 = new Int8Array(n), rsi = col();
  const tf = (k, on) => { let b = null, prev = null; for (let i = 0; i < n; i++) { const c = all[i]; if (i % k === 0) b = { h: c.h, l: c.l, c: c.c }; else { b.h = Math.max(b.h, c.h); b.l = Math.min(b.l, c.l); b.c = c.c; } if (i % k === k - 1) { on(b, prev, i); prev = b; } else on(null, null, i); } };
  let a, b, r;
  tf(4, (x, p, i) => {
    if (x) { a = a === undefined ? x.c : a + (x.c - a) * 2 / 21; b = b === undefined ? x.c : b + (x.c - b) * 2 / 51;
      const tr = p ? Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)) : x.h - x.l; r = r === undefined ? tr : r + (tr - r) / 14; }
    e20[i] = a ?? NaN; e50[i] = b ?? NaN; atr[i] = r ?? NaN;
  });
  let f, g, s = 0;
  tf(16, (x, p, i) => { if (x) { f = f === undefined ? x.c : f + (x.c - f) * 2 / 21; g = g === undefined ? x.c : g + (x.c - g) * 2 / 51; s = x.c > g && f > g ? 1 : x.c < g && f < g ? -1 : 0; } up4[i] = s; });
  let gu = 0, gd = 0;
  for (let i = 1; i < n; i++) { const d = all[i].c - all[i - 1].c; gu += (Math.max(d, 0) - gu) / 14; gd += (Math.max(-d, 0) - gd) / 14; rsi[i] = 100 * gu / (gu + gd || 1); }
  // Untuk putaran kedua: ADX 4 jam, serta arah (di atas/bawah EMA20) dan ATR harian.
  const adx4 = col(), atrD = col(), upD = new Int8Array(n), w = [];
  let ax = NaN, ad, ed, sd = 0;
  tf(16, (x, p, i) => { if (x) { w.push(x); if (w.length > 150) w.shift(); if (w.length > 40) ax = adx(w); } adx4[i] = ax; });
  tf(96, (x, p, i) => { if (x) { const tr = p ? Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)) : x.h - x.l; ad = ad === undefined ? tr : ad + (tr - ad) / 14; ed = ed === undefined ? x.c : ed + (x.c - ed) * 2 / 21; sd = x.c > ed ? 1 : -1; } atrD[i] = ad ?? NaN; upD[i] = sd; });
  return { e20, e50, atr, up4, rsi, adx4, atrD, upD };
}

// Tiap pola mengembalikan 1 (long), -1 (short), atau 0 untuk candle ke-i yang baru tutup. st = catatan sepanjang hari.
export const SIGNALS = {
  // Tren 1 jam jelas, harga menyentuh EMA20 1 jam, lalu candle 15M tutup kembali searah tren melewati candle sebelumnya.
  pullback(m, i, k, st) {
    const c = m.all[i], p = m.all[i - 1], up = m.e20[i] > m.e50[i];
    if (up !== st.up) { st.up = up; st.hit = false; }
    if (up ? c.l <= m.e20[i] : c.h >= m.e20[i]) st.hit = true;
    if (!st.hit) return 0;
    if (up && c.c > m.e20[i] && c.c > p.h) { st.hit = false; return 1; }
    if (!up && c.c < m.e20[i] && c.c < p.l) { st.hit = false; return -1; }
    return 0;
  },
  // Candle 15M tutup di luar rentang harga 07.00-11.00 WIB.
  tembus(m, i, k, st) {
    const c = m.all[i];
    if (k < 16) { st.hi = Math.max(st.hi ?? -Infinity, c.h); st.lo = Math.min(st.lo ?? Infinity, c.l); return 0; }
    const q = m.all[i - 1].c;
    return c.c > st.hi && q <= st.hi ? 1 : c.c < st.lo && q >= st.lo ? -1 : 0;
  },
  // Harga menembus high/low 24 jam sebelum 07.00, lalu candle 15M tutup kembali di dalam (tembusan gagal).
  jebakan(m, i, k, st) {
    if (st.hi === undefined) { const w = m.all.slice(i - k - 96, i - k); st.hi = Math.max(...w.map((x) => x.h)); st.lo = Math.min(...w.map((x) => x.l)); }
    const c = m.all[i];
    if (c.l < st.lo) st.dn = i;
    if (c.h > st.hi) st.top = i;
    if (st.dn !== undefined && i - st.dn <= 4 && c.c > st.lo) { st.dn = undefined; return 1; }
    if (st.top !== undefined && i - st.top <= 4 && c.c < st.hi) { st.top = undefined; return -1; }
    return 0;
  },
  // RSI 15M keluar dari wilayah jenuh 25/75.
  balik(m, i) {
    return m.rsi[i - 1] < 25 && m.rsi[i] >= 25 ? 1 : m.rsi[i - 1] > 75 && m.rsi[i] <= 75 ? -1 : 0;
  },
};

export function run(m, v, from, to) {
  const out = [], { all } = m, sig = SIGNALS[v.pola];
  for (let day = Math.max(from, all[0].t + 30 * D); day < to; day += D) {
    const i0 = Math.round((day - all[0].t) / M15);
    if (i0 + CLOSE > all.length) break;
    const st = {};
    let pend = null, pos = null;
    for (let k = 0; k < CLOSE; k++) {
      const i = i0 + k, c = all[i];
      if (pend && !pos) {
        if (pend.d > 0 ? c.l <= pend.entry : c.h >= pend.entry) { pos = { ...pend, i }; }
        else if (++pend.wait >= 2) pend = null;
      }
      if (pos) {
        const { d, entry, sl, tp, risk } = pos;
        let exit = null, res;
        if (d > 0 ? c.l <= sl : c.h >= sl) { exit = sl; res = "sl"; } // SL dan TP di candle yang sama dihitung SL
        else if (i > pos.i && tp !== null && (d > 0 ? c.h >= tp : c.l <= tp)) { exit = tp; res = "tp"; }
        else if (k === CLOSE - 1) { exit = c.c; res = "waktu"; }
        if (exit !== null) {
          let f = 0;
          for (let h = Math.ceil(all[pos.i].t / 36e5 + 0.01); h * 36e5 <= c.t; h++) if (h % 8 === 0) f += d * (m.fund.get(h) ?? 0.0001) * entry;
          const gross = d * (exit - entry) / risk, cost = ((v.murah ? entry * MAKER + exit * (res === "tp" ? MAKER : FEE) : (entry + exit) * FEE) + (res === "tp" ? 0 : exit * SLIP) + f) / risk;
          out.push({ t: all[pos.i].t, tutup: c.t, d, entry, sl, tp, exit, res, gross, R: gross - cost, cost, riskPct: risk / entry });
          break; // satu trade per hari
        }
        continue;
      }
      const s = sig(m, i, k, st);
      if (pend || !s || k >= LAST_ENTRY || (v.tren && m.up4[i] !== s) || (v.kuat && !(m.adx4[i] > 25)) || (v.harian && m.upD[i] !== s)) continue;
      const risk = v.sl * (v.lebar ? m.atrD[i] : m.atr[i]);
      pend = { d: s, entry: c.c, risk, sl: c.c - s * risk, tp: v.tp ? c.c + s * risk * v.tp : null, wait: 0 };
    }
  }
  return out;
}
export const VARIANTS = [];
for (const pola of Object.keys(SIGNALS)) for (const tren of [true, false]) for (const sl of [1, 1.5, 2.5]) for (const tp of [1, 1.5, 2.5, null]) VARIANTS.push({ pola, tren, sl, tp });
// Putaran kedua (setelah putaran pertama gagal): SL lebar dari ATR harian supaya fee mengecil, hanya searah tren kuat.
export const VARIANTS2 = [];
for (const pola of ["pullback", "tembus", "jebakan"]) for (const f of [{ tren: true, kuat: true }, { harian: true }]) for (const sl of [0.4, 0.8]) for (const tp of [1, null]) VARIANTS2.push({ pola, ...f, sl, tp, lebar: true });
export const nama = (v) => `${v.pola}${v.tren ? " + tren 4H" : ""}${v.kuat ? " ADX>25" : ""}${v.harian ? " + tren harian" : ""}, SL ${v.sl} ATR${v.lebar ? " harian" : ""}, ${v.tp ? "1:" + v.tp : "tutup malam"}`;
export const PILIH = [U("2020-07-01"), U("2024-01-01")], CEK = [U("2024-01-01"), U("2026-12-28")];

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2], eth = load(dir, "ETH");
  const murah = process.argv.includes("--murah");
  const rows = (process.argv.includes("--putaran2") ? VARIANTS2 : VARIANTS).map((v) => ({ ...v, murah })).map((v) => ({ v, a: stats(run(eth, v, ...PILIH)), b: stats(run(eth, v, ...CEK)) }));
  const show = (r) => ({ aturan: nama(r.v), n1: r.a.n, win1: r.a.win, kotor1: r.a.grossR, R1: r.a.totalR, t1: r.a.t, n2: r.b.n, win2: r.b.win, kotor2: r.b.grossR, R2: r.b.totalR, t2: r.b.t, dd2: r.b.maxDD });
  rows.sort((x, y) => y.a.avgR - x.a.avgR);
  console.table(rows.slice(0, 12).map(show));
  console.log("untung di periode pilih:", rows.filter((r) => r.a.totalR > 0).length, "| di periode cek:", rows.filter((r) => r.b.totalR > 0).length, "| di keduanya:", rows.filter((r) => r.a.totalR > 0 && r.b.totalR > 0).length, "dari", rows.length);
  console.log("tanpa biaya, untung di keduanya:", rows.filter((r) => r.a.grossR > 0 && r.b.grossR > 0).length);
  for (const p of Object.keys(SIGNALS)) { const q = rows.filter((r) => r.v.pola === p), av = (f) => (q.reduce((s, r) => s + f(r), 0) / q.length).toFixed(3); console.log(p, "rata-rata R/trade", av((r) => r.a.avgR), av((r) => r.b.avgR), "| tanpa biaya", av((r) => r.a.grossR / r.a.n), av((r) => r.b.grossR / r.b.n), "| trade/bulan", (q.reduce((s, r) => s + r.b.n, 0) / q.length / 35.9).toFixed(1)); }
  const top = rows.slice(0, 5), lain = {};
  for (const s of ["BTC", "BNB", "SOL"]) { const m = load(dir, s); lain[s] = top.map((r) => [stats(run(m, r.v, ...PILIH)), stats(run(m, r.v, ...CEK))]); }
  console.table(top.map((r, i) => ({ aturan: nama(r.v), ...Object.fromEntries(Object.entries(lain).flatMap(([s, x]) => [[s + " 20-23", x[i][0].totalR], [s + " 24-26", x[i][1].totalR]])) })));
  const keluar = process.argv.slice(3).find((x) => !x.startsWith("--"));
  if (keluar) writeFileSync(keluar, JSON.stringify(rows));
}
