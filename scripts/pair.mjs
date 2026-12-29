// node scripts/pair.mjs <folder data> [keluaran.json]
// Pair trading ETH/BTC: long koin yang ketinggalan, short koin yang kemahalan, tutup saat selisihnya kembali ke rata-rata.
// 96 variasi dipilih dari ETH/BTC Jul 2020 - 2023; dicek di 2024-2026 dan di tujuh koin lain lawan BTC.
// Folder berisi <KOIN>USDT-1h.csv (t,o,h,l,c) dan <KOIN>USDT-f.csv (t,funding) dari arsip Binance Futures.
import { readFileSync, writeFileSync } from "node:fs";
import { stats } from "./backtest.mjs";
import { adx } from "../assets/autosetup.js";
const H = 36e5, D = 24, FEE = 0.0005, SLIP = 0.0002, U = (s) => Date.parse(s + "T00:00:00Z");
const PILIH = [U("2020-07-01"), U("2024-01-01")], CEK = [U("2024-01-01"), U("2026-12-29")];
const read = (f) => readFileSync(f, "utf8").trim().split("\n").map((r) => r.split(",").map(Number));
const dir = process.argv[2];

function koin(s) {
  const c = []; // celah data diisi candle datar
  for (const [t, o, h, l, cl] of read(`${dir}/${s}USDT-1h.csv`)) { while (c.length && t - c[c.length - 1].t > H) { const p = c[c.length - 1]; c.push({ t: p.t + H, o: p.c, h: p.c, l: p.c, c: p.c }); } c.push({ t, o, h, l, c: cl }); }
  return { c, f: new Map(read(`${dir}/${s}USDT-f.csv`).map(([t, r]) => [Math.round(t / H), r])) };
}
export function pasang(A, B) {
  const t0 = Math.ceil(Math.max(A.c[0].t, B.c[0].t) / (D * H)) * D * H, a = A.c.slice((t0 - A.c[0].t) / H), b = B.c.slice((t0 - B.c[0].t) / H), n = Math.min(a.length, b.length);
  const kum = (f) => { const s = new Float64Array(n + 1); for (let i = 0; i < n; i++) s[i + 1] = s[i] + f(i); return s; };
  const a0 = Math.log(a[0].c), b0 = Math.log(b[0].c), x = Float64Array.from({ length: n }, (_, i) => Math.log(a[i].c) - a0), y = Float64Array.from({ length: n }, (_, i) => Math.log(b[i].c) - b0);
  const S = { x: kum((i) => x[i]), y: kum((i) => y[i]), xx: kum((i) => x[i] ** 2), yy: kum((i) => y[i] ** 2), xy: kum((i) => x[i] * y[i]) };
  const rx = (i) => (i ? x[i] - x[i - 1] : 0), ry = (i) => (i ? y[i] - y[i - 1] : 0), rxy = kum((i) => rx(i) * ry(i)), ryy = kum((i) => ry(i) ** 2);
  const beta = Float64Array.from({ length: n }, (_, i) => (i < 30 * D ? NaN : (rxy[i + 1] - rxy[i + 1 - 30 * D]) / (ryy[i + 1] - ryy[i + 1 - 30 * D]))); // 30 hari, imbal hasil per jam
  const ax = new Float64Array(n).fill(NaN), w = []; let v = NaN;
  for (let i = 0; i < n; i++) { if (i % 4 === 3) { const q = a.slice(i - 3, i + 1); w.push({ h: Math.max(...q.map((k) => k.h)), l: Math.min(...q.map((k) => k.l)), c: a[i].c }); if (w.length > 150) w.shift(); if (w.length > 40) v = adx(w); } ax[i] = v; }
  // jarak selisih dari rata-ratanya (dalam log) dan simpangan bakunya, untuk w jam terakhir termasuk i
  const z = (i, w, k) => { const g = (s) => (s[i + 1] - s[i + 1 - w]) / w, m = g(S.x) - k * g(S.y), e2 = g(S.xx) - 2 * k * g(S.xy) + k * k * g(S.yy); return [x[i] - k * y[i] - m, Math.sqrt(Math.max(e2 - m * m, 1e-12))]; };
  return { a, b, n, beta, ax, z, fa: A.f, fb: B.f };
}
// v: w hari jendela, k ambang masuk, sl (x simpangan baku), adx batas atas ADX 4 jam ETH, hedge "sama"|"beta", balik: arah dibalik (kontrol)
// Sinyal di penutupan jam, eksekusi di pembukaan jam berikutnya. R = SL. Paling lama 2x jendela.
export function main(p, v, [from, to], biaya = 1) {
  const out = [], W = v.w * D; let pos = null, siap = true, last = 0;
  for (let i = Math.max(Math.round((from - p.a[0].t) / H), W, 30 * D + 1); i < p.n - 1 && (p.a[i].t < to - H || pos); i++) {
    const A = p.a[i + 1].o, B = p.b[i + 1].o;
    if (pos) {
      const { d, h, sd, a0, b0 } = pos, g = d * ((p.a[i].c / a0 - 1) - h * (p.b[i].c / b0 - 1)), [m] = p.z(i, W, h);
      const hr = Math.round(p.a[i].t / H);
      if (i > pos.i) pos.f += d * ((p.fa.get(hr) ?? (hr % 8 ? 0 : 0.0001)) * p.a[i].o / a0 - h * (p.fb.get(hr) ?? (hr % 8 ? 0 : 0.0001)) * p.b[i].o / b0);
      pos.buruk = Math.min(pos.buruk, g);
      const res = g <= -v.sl * sd ? "sl" : m * pos.sisi >= 0 ? "normal" : i - pos.i >= 2 * W || i >= p.n - 2 || p.a[i].t >= to - H ? "waktu" : null;
      if (!res) continue;
      const x = d * ((A / a0 - 1) - h * (B / b0 - 1)), R = v.sl * sd, keluar = A / a0 + h * B / b0;
      const hr1 = hr + 1; pos.f += d * ((p.fa.get(hr1) ?? (hr1 % 8 ? 0 : 0.0001)) - h * (p.fb.get(hr1) ?? (hr1 % 8 ? 0 : 0.0001)));
      const by = FEE * (1 + h + keluar) + SLIP * keluar;
      out.push({ t: p.a[pos.i + 1].t, tutup: p.a[i + 1].t, d, h, res, sd, z: pos.z, adx: pos.adx, g: x / R, fee: by / R, fund: pos.f / R, R: (x - by * biaya - pos.f) / R, nominal: (1 + h) / R, buruk: pos.buruk / R, a0, b0 });
      siap = m * pos.sisi >= 0; last = -pos.sisi; pos = null; continue;
    }
    const h = v.hedge === "sama" ? 1 : p.beta[i], [m, sd] = p.z(i, W, h), z = m / sd;
    if (!siap && z * last <= 0) siap = true; // setelah SL, tunggu selisih kembali normal dulu
    if (!siap || Math.abs(z) < v.k || !(p.ax[i] < v.adx) || !(h > 0.2) || p.a[i].t >= to - H) continue;
    const sisi = z > 0 ? -1 : 1;
    pos = { i, sisi, d: v.balik ? -sisi : sisi, h, sd, a0: A, b0: B, z, adx: p.ax[i], f: 0, buruk: 0 };
  }
  return out;
}
export const V = [];
for (const w of [3, 7, 14, 30]) for (const k of [1.5, 2, 2.5]) for (const sl of [1.5, 3]) for (const a of [25, 999]) for (const hedge of ["sama", "beta"]) V.push({ w, k, sl, adx: a, hedge });
const nama = (v) => `${v.w}h z${v.k} SL${v.sl} ${v.adx < 99 ? "ADX<" + v.adx : "semua"} ${v.hedge}`;
const sum = (a, f) => +a.reduce((s, x) => s + f(x), 0).toFixed(1);
const tB = (a) => { const h = new Map(); for (const x of a) { const w = Math.floor(x.t / (28 * D * H)); h.set(w, (h.get(w) || 0) + x.R); } const w = [...h.values()], mu = w.reduce((p, q) => p + q, 0) / w.length; return +(mu / Math.sqrt(w.reduce((p, q) => p + (q - mu) ** 2, 0) / (w.length - 1) / w.length)).toFixed(2); };
const nilai = (a) => (a.length > 2 ? { ...stats(a.map((x) => ({ R: x.R, gross: x.g }))), tB: tB(a), fee: sum(a, (x) => x.fee), fund: sum(a, (x) => x.fund) } : { n: a.length, totalR: 0, grossR: 0, tB: 0 });

if (import.meta.url === `file://${process.argv[1]}`) {
  const K = Object.fromEntries(["ETH", "BTC", "BNB", "SOL", "XRP", "ADA", "DOGE", "LTC", "LINK"].map((s) => [s, koin(s)])), LAIN = ["BNB", "SOL", "XRP", "ADA", "DOGE", "LTC", "LINK"];
  const P = Object.fromEntries(["ETH", ...LAIN].map((s) => [s, pasang(K[s], K.BTC)]));
  const rows = V.map((v) => ({ v, p: nilai(main(P.ETH, v, PILIH)), c: nilai(main(P.ETH, v, CEK)) })).sort((a, b) => b.p.tB - a.p.tB);
  const show = (r) => ({ aturan: nama(r.v), n1: r.p.n, win1: r.p.win, kotor1: r.p.grossR, R1: r.p.totalR, t1: r.p.tB, n2: r.c.n, win2: r.c.win, kotor2: r.c.grossR, R2: r.c.totalR, t2: r.c.tB, dd2: r.c.maxDD });
  console.table([...rows.slice(0, 12), ...rows.slice(-3)].map(show));
  const hit = (f, q = rows) => q.filter(f).length, dua = (k) => (r) => r.p[k] > 0 && r.c[k] > 0;
  console.log("ETH/BTC dari", rows.length, "| untung 20-23", hit((r) => r.p.totalR > 0), "| 24-26", hit((r) => r.c.totalR > 0), "| keduanya", hit(dua("totalR")), "| tanpa biaya: 20-23", hit((r) => r.p.grossR > 0), "24-26", hit((r) => r.c.grossR > 0), "keduanya", hit(dua("grossR")));
  for (const k of ["w", "k", "sl", "adx", "hedge"]) for (const x of new Set(V.map((v) => v[k]))) { const q = rows.filter((r) => r.v[k] === x), av = (f) => (q.reduce((a, r) => a + f(r), 0) / q.length).toFixed(3); console.log(k, x, "R/trade", av((r) => r.p.avgR), av((r) => r.c.avgR), "| tanpa biaya", av((r) => r.p.grossR / r.p.n), av((r) => r.c.grossR / r.c.n), "| n", av((r) => r.p.n), av((r) => r.c.n)); }
  const top = rows[0].v, T = [PILIH, CEK].map((q) => main(P.ETH, top, q));
  console.log("TERPILIH", nama(top)); for (const a of T) console.log(JSON.stringify(nilai(a)));
  const tahun = {}; for (const x of T.flat()) { const y = new Date(x.t).getUTCFullYear(); (tahun[y] ??= []).push(x); } for (const y in tahun) console.log(y, tahun[y].length, sum(tahun[y], (x) => x.R));
  for (const a of T) { const r = a.map((x) => x.R).sort((p, q) => q - p), c = {}; for (const x of a) { (c[x.res] ??= [0, 0]); c[x.res][0]++; c[x.res][1] += x.R; } console.log("tanpa 3 terbaik", sum(r.slice(3), (x) => x), "terburuk", r.at(-1).toFixed(2), "keluar", JSON.stringify(c), "lama hari", (sum(a, (x) => (x.tutup - x.t) / H / D) / a.length).toFixed(1), "nominal/risiko median", a.map((x) => x.nominal).sort((p, q) => p - q)[a.length >> 1].toFixed(0), "long ETH", sum(a.filter((x) => x.d > 0), (x) => x.R), "short ETH", sum(a.filter((x) => x.d < 0), (x) => x.R)); }
  const KON = [["terpilih", top], ["sideways saja (ADX<25)", { ...top, adx: 25 }], ["semua kondisi", { ...top, adx: 999 }], ["arah dibalik", { ...top, balik: true }]];
  console.table(KON.map(([n, v]) => { const [p, c] = [PILIH, CEK].map((q) => nilai(main(P.ETH, v, q))); return { n, n1: p.n, kotor1: p.grossR, R1: p.totalR, n2: c.n, kotor2: c.grossR, R2: c.totalR }; }));
  for (const f of [0, 0.5, 1.5, 2]) console.log("biaya x", f, [PILIH, CEK].map((q) => nilai(main(P.ETH, top, q, f)).totalR).join(" / "));
  console.table(LAIN.map((s) => { const [p, c] = [PILIH, CEK].map((q) => nilai(main(P[s], top, q))); return { pasangan: s + "/BTC", n1: p.n, kotor1: p.grossR, R1: p.totalR, t1: p.tB, n2: c.n, kotor2: c.grossR, R2: c.totalR, t2: c.tB, dd2: c.maxDD }; }));
  const L = V.map((v) => ({ v, p: nilai(LAIN.flatMap((s) => main(P[s], v, PILIH))), c: nilai(LAIN.flatMap((s) => main(P[s], v, CEK))) }));
  console.log("7 pasangan lain: untung 20-23", hit((r) => r.p.totalR > 0, L), "| 24-26", hit((r) => r.c.totalR > 0, L), "| keduanya", hit(dua("totalR"), L), "| tanpa biaya keduanya", hit(dua("grossR"), L));
  if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ top, rows: rows.map((r) => ({ v: r.v, p: r.p, c: r.c })), trades: T }));
}
