// node scripts/refine-e.mjs <folder data> [keluaran.json]
// Perbaikan satu kandidat versi E: tembus rentang pagi searah tren harian.
// Dipilih hanya dari ETH, BTC, BNB, SOL Jul 2020 - 2023. Ujian: 2024-2026, dan lima koin yang tidak pernah dipakai memilih.
import { writeFileSync } from "node:fs";
import { load, FEE, SLIP, PILIH, CEK } from "./backtest-e.mjs";
import { stats } from "./backtest.mjs";
const D = 864e5, M15 = 9e5;
export const DASAR = { jam: 4, akhir: 14, tutup: 16, sl: 0.8, tp: 1, sempit: 0, adx: 0, buf: 0, btc: false };

export function run(m, v, from, to, btc) {
  const { all } = m, out = [], off = btc ? Math.round((all[0].t - btc.all[0].t) / M15) : 0;
  for (let day = Math.max(from, all[0].t + 30 * D); day < to; day += D) {
    const i0 = Math.round((day - all[0].t) / M15), end = v.tutup * 4, R0 = v.jam * 4;
    if (i0 + end > all.length) break;
    let hi = -Infinity, lo = Infinity, pend = null, pos = null;
    const A = m.atrD[i0 - 1], arah = m.upD[i0 - 1];
    for (let k = 0; k < R0; k++) { hi = Math.max(hi, all[i0 + k].h); lo = Math.min(lo, all[i0 + k].l); }
    if (v.sempit && hi - lo > v.sempit * A) continue;
    if (v.adx && !(m.adx4[i0 - 1] > v.adx)) continue;
    if (v.btc && btc.upD[i0 - 1 + off] !== arah) continue;
    const up = hi + v.buf * A, dn = lo - v.buf * A;
    for (let k = R0; k < end; k++) {
      const c = all[i0 + k];
      if (pend && !pos) { if (pend.d > 0 ? c.l <= pend.entry : c.h >= pend.entry) pos = { ...pend, k }; else if (++pend.wait >= 2) pend = null; }
      if (pos) {
        const { d, entry, sl, tp, risk } = pos;
        let exit = null, res;
        if (d > 0 ? c.l <= sl : c.h >= sl) { exit = sl; res = "sl"; }
        else if (k > pos.k && tp !== null && (d > 0 ? c.h >= tp : c.l <= tp)) { exit = tp; res = "tp"; }
        else if (k === end - 1) { exit = c.c; res = "waktu"; }
        if (exit === null) continue;
        let f = 0;
        for (let h = Math.ceil(all[i0 + pos.k].t / 36e5 + 0.01); h * 36e5 <= c.t; h++) if (h % 8 === 0) f += d * (m.fund.get(h) ?? 0.0001) * entry;
        const gross = d * (exit - entry) / risk;
        out.push({ t: all[i0 + pos.k].t, d, res, gross, R: gross - ((entry + exit) * FEE + (res === "tp" ? 0 : exit * SLIP) + f) / risk });
        break;
      }
      const q = all[i0 + k - 1].c, s = c.c > up && q <= up ? 1 : c.c < dn && q >= dn ? -1 : 0;
      if (pend || s !== arah || !s || k >= v.akhir * 4) continue;
      const risk = v.sl * A;
      pend = { d: s, entry: c.c, risk, sl: c.c - s * risk, tp: v.tp ? c.c + s * risk * v.tp : null, wait: 0 };
    }
  }
  return out;
}
// Satu perubahan pada satu waktu, masing-masing punya alasan. Lalu perubahan yang membantu digabung.
export const UBAH = {
  "rentang 07-13": { jam: 6 }, "rentang 07-15": { jam: 8 },
  "rentang pagi sempit (<0,5 ATR)": { sempit: 0.5 }, "rentang pagi sempit (<0,35 ATR)": { sempit: 0.35 },
  "ADX 4 jam > 25": { adx: 25 }, "tembus lebih jauh (0,1 ATR)": { buf: 0.1 }, "searah BTC": { btc: true },
  "entry paling lambat 17.00": { akhir: 10 }, "tanpa TP": { tp: null }, "SL 0,5 ATR": { sl: 0.5 }, "TP 1:2, SL 0,5 ATR": { sl: 0.5, tp: 2 },
  "tutup 07.00 besok": { tutup: 24 }, "tutup 07.00 besok, tanpa TP": { tutup: 24, tp: null },
};
if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2], LAMA = ["ETH", "BTC", "BNB", "SOL"], BARU = ["XRP", "ADA", "DOGE", "LTC", "LINK"];
  const M = Object.fromEntries([...LAMA, ...BARU].map((s) => [s, load(dir, s)])), btc = M.BTC;
  const go = (v, coins, p) => coins.map((s) => run(M[s], v, ...p, btc));
  const pool = (x) => { const a = x.flat().sort((p, q) => p.t - q.t), s = stats(a); // t dihitung per hari, karena koin bergerak bersama
    const h = new Map(); for (const y of a) { const k = Math.floor(y.t / D); h.set(k, (h.get(k) || 0) + y.R); }
    const w = [...h.values()], sum = w.reduce((q, z) => q + z, 0), mu = sum / w.length, sd = Math.sqrt(w.reduce((q, z) => q + (z - mu) ** 2, 0) / (w.length - 1));
    return { ...s, tHari: +(mu / (sd / Math.sqrt(w.length))).toFixed(2) }; };
  const pilih = (v) => pool(go(v, LAMA, PILIH));
  const base = pilih(DASAR), rows = [["dasar", DASAR, base]];
  for (const [n, u] of Object.entries(UBAH)) rows.push([n, { ...DASAR, ...u }, pilih({ ...DASAR, ...u })]);
  // Gabungan: tambahkan perubahan satu per satu dari yang paling membantu, simpan hanya kalau R per trade naik dan trade masih cukup.
  const order = rows.slice(1).filter((r) => r[2].avgR > base.avgR).sort((a, b) => b[2].avgR - a[2].avgR);
  let cur = DASAR, best = base; const pakai = [];
  for (const [n] of order) { const u = UBAH[n]; if (Object.keys(u).some((k) => pakai.some((p) => k in UBAH[p]))) continue; const v = { ...cur, ...u }, s = pilih(v); rows.push(["coba gabung: " + [...pakai, n].join(" + "), v, s]); if (s.avgR > best.avgR && s.n >= base.n * 0.3) { cur = v; best = s; pakai.push(n); } }
  console.table(rows.map(([n, v, s]) => { const c = pool(go(v, LAMA, CEK)); return { aturan: n, n1: s.n, avg1: s.avgR, R1: s.totalR, t1: s.tHari, "|": "", n2: c.n, avg2: c.avgR, R2: c.totalR, t2: c.tHari }; }));
  console.log("TERPILIH:", pakai.join(" + ") || "dasar", JSON.stringify(cur), "| dicoba:", rows.length);
  for (const [n, v] of [["dasar", DASAR], ["terpilih", cur]]) {
    console.log(n, "koin baru 20-23", JSON.stringify(pool(go(v, BARU, PILIH))), "\n   koin baru 24-26", JSON.stringify(pool(go(v, BARU, CEK))));
    console.log("   per koin 20-23 / 24-26:", Object.keys(M).map((s) => { const a = stats(run(M[s], v, ...PILIH, btc)), b = stats(run(M[s], v, ...CEK, btc)); return `${s} ${a.totalR}/${b.totalR} (${b.n}, win ${b.win}, dd ${b.maxDD})`; }).join(", "));
  }
  if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ cur, pakai, seri: Object.fromEntries(Object.keys(M).map((s) => [s, [DASAR, cur].map((v) => [...run(M[s], v, ...PILIH, btc), ...run(M[s], v, ...CEK, btc)].map((x) => [x.t, x.R]))])) }));
}
