// Versi D: entry dan SL sama dengan versi A, libur saat ADX rendah, dan TP mengikuti support/resistance harian.
// Fungsi murni. Aturan lengkap di VERSI-D.md.
import { atr } from "./autosetup.js";

const D = 864e5;
export const TARGET_DEFAULT = {
  levelDays: 90, // sejauh apa ke belakang mencari puncak dan dasar harian
  pivotDays: 10, // puncak/dasar harus paling ekstrem dibanding 10 hari sebelum dan sesudahnya
  mergeAtr: 0.5, // level berdekatan (dalam ATR harian) dianggap satu level
  bufferAtr: 0.1, // TP ditaruh sedikit sebelum level
  strongAdx: 35, // di atas ini tren dianggap kuat: boleh mengincar level kedua
  minTargetRR: 1.7, // level terdekat kurang dari ini: setup dilewati
  maxAtr: 4, // jarak TP terjauh dalam ATR harian, tren biasa
  maxAtrStrong: 8, // idem, tren kuat
  openRR: 6, // patokan kalau tidak ada level yang terjangkau di depan, tren biasa
  openRRStrong: 12, // idem, tren kuat
};
const r2 = (x) => Math.round(x * 100) / 100;

/** Harga puncak dan dasar harian. Hari terbaru cukup punya 1 hari sesudahnya sebagai konfirmasi. */
export function pivots(daily, n) {
  const out = [];
  for (let i = n; i < daily.length - 1; i++) {
    const w = daily.slice(i - n, i + n + 1);
    if (daily[i].h >= Math.max(...w.map((c) => c.h))) out.push(daily[i].h);
    if (daily[i].l <= Math.min(...w.map((c) => c.l))) out.push(daily[i].l);
  }
  return out;
}

/** Level di depan trigger, dari yang terdekat. Yang berdekatan digabung, diwakili sisi yang lebih dulu tersentuh. */
export function levelsAhead(prices, trigger, side, merge) {
  const d = side === "short" ? -1 : 1, out = [];
  for (const p of prices.filter((x) => d * (x - trigger) > 0).sort((a, b) => d * (a - b)))
    if (!out.length || d * (p - out[out.length - 1]) > merge) out.push(p);
  return out;
}

/** Tentukan TP satu setup. Kembalikan { tp, rr, target } atau { skip: alasan, level }. */
export function pickTarget(s, prices, dayAtr, adx, o) {
  const d = s.side === "short" ? -1 : 1, risk = Math.abs(s.trigger - s.sl), strong = adx > o.strongAdx;
  const cap = (strong ? o.maxAtrStrong : o.maxAtr) * dayAtr;
  const dist = (p) => d * (p - s.trigger) - o.bufferAtr * dayAtr;
  const done = (x, target, level) => ({ tp: r2(s.trigger + d * x), rr: r2(x / risk), target, ...(level ? { level } : {}) });
  const levels = levelsAhead(prices, s.trigger, s.side, o.mergeAtr * dayAtr);
  const near = levels[0], name = s.side === "short" ? "support" : "resistance";
  if (near !== undefined && dist(near) / risk < o.minTargetRR) return { skip: `${name} harian terlalu dekat`, level: r2(near) };
  if (near !== undefined && dist(near) <= cap) {
    const second = strong && levels[1] !== undefined && dist(levels[1]) <= cap;
    const lv = second ? levels[1] : near;
    return done(dist(lv), `${name} harian ${second ? "kedua" : "terdekat"}`, r2(lv));
  }
  const x = Math.min((strong ? o.openRRStrong : o.openRR) * risk, cap);
  if (x / risk < o.minTargetRR) return { skip: "target terlalu jauh dibanding gerak harian" };
  return done(x, "jalur bebas");
}

/** Ganti TP hasil buildSetups. daily = candle harian urut naik; hanya yang sudah tutup sebelum `at` yang dipakai. */
export function applyTargets(built, daily, at, rules = {}) {
  const o = { ...TARGET_DEFAULT, ...rules };
  if (!built.setups.length) return { ...built, skipped: [] };
  const past = (daily || []).filter((c) => c.t + D <= at).slice(-o.levelDays);
  if (past.length < 60 || past[past.length - 1].t + D < at) throw new Error("Data candle harian belum lengkap");
  const prices = pivots(past, o.pivotDays), dayAtr = atr(past), setups = [], skipped = [];
  for (const s of built.setups) {
    const { skip, ...t } = pickTarget(s, prices, dayAtr, built.adx, o);
    if (skip) skipped.push({ id: s.id, name: s.name, reason: skip, ...t });
    else setups.push({ ...s, ...t });
  }
  return { ...built, setups, skipped };
}
