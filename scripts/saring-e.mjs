// node scripts/saring-e.mjs <folder data> [keluaran.json]
// Dasar: masuk 21.00 WIB searah tren harian (EMA20), SL 0,6 ATR harian, 1:1, paling lama 24 jam. Dicari saringan hari yang layak.
// Dipilih dari ETH, BTC, BNB, SOL Jul 2020 - 2023; dicek di 2024-2026 dan di XRP, ADA, DOGE, LTC, LINK.
import { writeFileSync } from "node:fs";
import { M, S, trade, fitur, hari, ring } from "./harian-e.mjs";
import { PILIH, CEK } from "./backtest-e.mjs";
import { stats } from "./backtest.mjs";
const LAMA = S.slice(0, 4), BARU = S.slice(4), sg = Math.sign;
// f = ciri dari harian-e: 1 gerak 4 jam, 2 gerak 24 jam, 4 gerak 7 hari, 5 gerak 20 hari, 7 tren 4 jam, 10 funding, 11 BTC 24 jam, 12 posisi di rentang 24 jam, 13 ADX. d = arah tren harian.
export const SARING = {
  "ADX 4 jam > 25": (f) => f[13] > 0, "ADX 4 jam > 35": (f) => f[13] > 1, "ADX 4 jam < 25": (f) => f[13] < 0,
  "tren 4 jam searah": (f, d) => f[7] === d, "gerak 7 hari searah": (f, d) => sg(f[4]) === d, "gerak 20 hari searah": (f, d) => sg(f[5]) === d,
  "BTC 24 jam searah": (f, d) => sg(f[11]) === d, "hari ini searah tren": (f, d) => f[2] * d > 0, "hari ini berlawanan (koreksi)": (f, d) => f[2] * d < 0,
  "hari ini searah kuat (>0,5 ATR)": (f, d) => f[2] * d > 0.5, "belum jauh dari EMA50 1 jam (<1 ATR)": (f, d) => f[6] * d < 1,
  "funding tidak ramai": (f, d) => f[10] * d < 0.75, "dekat ujung rentang 24 jam": (f, d) => f[12] * d > 0.25,
  "Senin-Jumat": (f, d, t) => ![0, 6].includes(new Date(t).getUTCDay()), "hanya long": (f, d) => d > 0, "hanya short": (f, d) => d < 0,
};
const semua = Object.fromEntries(S.map((s) => [s, hari(M[s], 21, PILIH[0], CEK[1]).map((i) => { const m = M[s], d = m.upD[i]; return { s, i, d, t: m.all[i].t, f: fitur(m, i), k: 0.6 * m.atrD[i] }; })]));
for (const s of S) for (const q of semua[s]) q.hasil = Object.fromEntries([[1, "1:1"], [2, "1:2"]].map(([rr, n]) => [n, trade(M[s], q.i, q.d, q.k, rr)]));
const ambil = (coins, p, fs, rr = "1:1") => coins.flatMap((s) => semua[s].filter((q) => q.t >= p[0] && q.t < p[1] && fs.every((n) => SARING[n](q.f, q.d, q.t))).map((q) => ({ t: q.t, ...q.hasil[rr] })));
const tHari = (a) => { const h = new Map(); for (const x of a) h.set(x.t, (h.get(x.t) || 0) + x.R); const w = [...h.values()], mu = w.reduce((p, q) => p + q, 0) / w.length; return +(mu / Math.sqrt(w.reduce((p, q) => p + (q - mu) ** 2, 0) / (w.length - 1) / w.length)).toFixed(2); };
const baris = (n, fs, rr) => { const r = { n, fs, rr }; for (const [k, c, p] of [["pilih", LAMA, PILIH], ["cek", LAMA, CEK], ["eth1", ["ETH"], PILIH], ["eth2", ["ETH"], CEK], ["baru1", BARU, PILIH], ["baru2", BARU, CEK]]) { const a = ambil(c, p, fs, rr); r[k] = { ...ring(a), tHari: tHari(a) }; } return r; };
const out = [baris("tanpa saringan", [])];
for (const n of Object.keys(SARING)) out.push(baris(n, [n]));
// Gabungkan saringan yang membantu satu per satu; minimal 25% hari tetap terpakai.
let pakai = [], best = out[0].pilih;
for (const r of out.slice(1).filter((r) => r.pilih.avg > out[0].pilih.avg).sort((a, b) => b.pilih.avg - a.pilih.avg)) { const n = r.n, x = pakai.length ? baris("gabung: " + [...pakai, n].join(" + "), [...pakai, n]) : r; if (pakai.length) out.push(x); if (x.pilih.avg > best.avg && x.pilih.n > out[0].pilih.n * 0.25) { best = x.pilih; pakai = [...pakai, n]; } }
out.push(baris("TERPILIH, 1:2", pakai, "1:2"));
console.table(out.map((r) => ({ aturan: r.n, n1: r.pilih.n, w1: r.pilih.win, avg1: r.pilih.avg, t1: r.pilih.tHari, w2: r.cek.win, avg2: r.cek.avg, t2: r.cek.tHari, eth1: r.eth1.R, eth2: r.eth2.R, ethN2: r.eth2.n, ethW2: r.eth2.win, baru1: r.baru1.avg, baru2: r.baru2.avg })));
console.log("TERPILIH:", pakai, "dicoba:", out.length);
// Pembanding: buang hari secara acak sebanyak saringan terpilih, 2000 kali. Seberapa sering kebetulan sebagus itu?
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const [n, c, p] of [["ETH 20-23", ["ETH"], PILIH], ["ETH 24-26", ["ETH"], CEK]]) {
  const a = ambil(c, p, []).map((x) => x.R), k = ambil(c, p, pakai), nyata = ring(k).R; let lebih = 0; const tot = [];
  for (let z = 0; z < 2000; z++) { const b = a.slice(); let r = 0; for (let j = 0; j < k.length; j++) { const q = j + Math.floor(rnd() * (b.length - j)); [b[j], b[q]] = [b[q], b[j]]; r += b[j]; } tot.push(r); if (r >= nyata) lebih++; }
  tot.sort((x, y) => x - y); console.log(n, "terpilih", nyata, "R; acak median", tot[1000].toFixed(1), "5%-95%", tot[100].toFixed(1), tot[1900].toFixed(1), "| acak sebagus itu:", (lebih / 20).toFixed(1) + "%", JSON.stringify(stats(k.map((x) => ({ R: x.R, gross: x.g })))));
}
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ pakai, seri: Object.fromEntries([["ETH", ["ETH"]], ["BARU", BARU]].map(([k, c]) => [k, [[], pakai].map((fs) => ambil(c, [PILIH[0], CEK[1]], fs).map((x) => [x.t, x.R]))])) }));
