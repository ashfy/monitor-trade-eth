// node scripts/backtest.mjs <data.csv.gz>   Kolom: t,o,h,l,c (candle 15M)
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { evaluateDay } from "../assets/engine.js";
import { buildSetups } from "../assets/autosetup.js";

const D = 864e5, SLIP = 0.0002; // slippage 0,02% saat SL (order market)
export function load(f) {
  return gunzipSync(readFileSync(f)).toString().trim().split("\n").map((r) => {
    const [t, o, h, l, c] = r.split(",").map(Number);
    return { t, o, h, l, c };
  });
}
export function backtest(all, from, to, opt = {}, cfg = {}) {
  const idx = (t) => Math.round((t - all[0].t) / 900000);
  const trades = [];
  let busyUntil = 0, days = 0, noSetup = 0;
  for (let day = from; day < to; day += D) {
    // day = 00.00 UTC = 07.00 WIB, saat setup disusun
    if (busyUntil > day) continue; // posisi kemarin belum selesai
    days++;
    const { setups } = buildSetups(all.slice(Math.max(0, idx(day - 25 * D)), idx(day)), day, opt);
    if (!setups.length) { noSetup++; continue; }
    const doc = { date: new Date(day).toISOString().slice(0, 10), activeFrom: new Date(day).toISOString(), setups };
    const seg = all.slice(idx(day) - 1, idx(day + 14 * D));
    const r = evaluateDay(doc, seg, { minRR: 1.3, ...cfg }, day + 15 * D);
    const t = r.trade;
    if (!t) continue;
    if (!t.result) { busyUntil = day + 14 * D; continue; }
    busyUntil = t.closedAt;
    const risk = Math.abs(t.entry - t.sl);
    const gross = (t.side === "short" ? t.entry - t.exit : t.exit - t.entry) / risk;
    const cost = ((t.entry + t.exit) * 0.0005 + (t.result === "sl" ? t.exit * SLIP : 0)) / risk;
    trades.push({ t: t.filledAt, side: t.side, kind: t.kind, res: t.result, R: gross - cost, gross });
  }
  return { trades, days, noSetup };
}
export function stats(tr) {
  const n = tr.length, w = tr.filter((x) => x.R > 0).length, sum = tr.reduce((a, x) => a + x.R, 0), avg = sum / n;
  const sd = Math.sqrt(tr.reduce((a, x) => a + (x.R - avg) ** 2, 0) / (n - 1));
  let pk = 0, eq = 0, dd = 0, run = 0, mr = 0;
  for (const x of tr) { eq += x.R; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); run = x.R < 0 ? run + 1 : 0; mr = Math.max(mr, run); }
  return { n, win: +((100 * w) / n).toFixed(1), totalR: +sum.toFixed(1), avgR: +avg.toFixed(3), t: +(avg / (sd / Math.sqrt(n))).toFixed(2), maxDD: +dd.toFixed(1), kalahBeruntun: mr, grossR: +tr.reduce((a, x) => a + x.gross, 0).toFixed(1) };
}
