// Penyusun setup otomatis. Fungsi murni: hanya memakai candle yang SUDAH tutup sebelum `at`.
// Meniru cara setup manual: arah tren 4H, puncak/low terakhir, lalu entry, SL, dan TP.
const H = 3600 * 1000;

export const AUTO_DEFAULT = {
  trend: "ema", // "ema" = ikut tren EMA 4H, "both" = dua arah tanpa filter tren
  useA: true, // rejection di zona
  useB: true, // breakdown / breakout
  lookbackH: 24, // jam, untuk mencari puncak dan low terakhir
  slAtr: 1.5, // jarak SL dalam ATR 4H
  rr: 1.7, // target untung dibanding risiko
  minAdx: 0, // 0 = tanpa filter; 25 = libur saat pasar menyamping
};

export function aggregate(c15, hours) {
  const size = hours * H, out = [];
  for (const c of c15) {
    const t = Math.floor(c.t / size) * size, b = out[out.length - 1];
    if (b && b.t === t) { b.h = Math.max(b.h, c.h); b.l = Math.min(b.l, c.l); b.c = c.c; }
    else out.push({ t, o: c.o, h: c.h, l: c.l, c: c.c });
  }
  return out;
}
export function ema(v, n) {
  const k = 2 / (n + 1);
  let e = v[0];
  for (const x of v) e = x * k + e * (1 - k);
  return e;
}
export function atr(c, n = 14) {
  let s = 0;
  const from = Math.max(1, c.length - n);
  for (let i = from; i < c.length; i++) s += Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
  return s / (c.length - from);
}
// ADX (Wilder): kuatnya tren, tanpa melihat arah. Di bawah ~25 dianggap menyamping.
export function adx(c, n = 14) {
  let tr = 0, p = 0, m = 0, a = null, k = 0;
  for (let i = 1; i < c.length; i++) {
    const u = c[i].h - c[i - 1].h, d = c[i - 1].l - c[i].l;
    const x = Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
    const P = u > d && u > 0 ? u : 0, M = d > u && d > 0 ? d : 0;
    if (i <= n) { tr += x; p += P; m += M; } else { tr += x - tr / n; p += P - p / n; m += M - m / n; }
    if (i >= n) {
      const dx = (100 * Math.abs(p - m)) / (p + m || 1);
      k++;
      a = a === null ? dx : k <= n ? a + (dx - a) / k : a + (dx - a) / n;
    }
  }
  return a;
}
const r2 = (x) => Math.round(x * 100) / 100;

export function analyze(c15, at) {
  const past = c15.filter((c) => c.t + 15 * 60000 <= at);
  const h4 = aggregate(past, 4).filter((c) => c.t + 4 * H <= at);
  const cl = h4.map((c) => c.c);
  const price = past[past.length - 1].c, e20 = ema(cl, 20), e50 = ema(cl, 50);
  const trend = price < e50 && e20 < e50 ? "turun" : price > e50 && e20 > e50 ? "naik" : "tidak jelas";
  return { past, price, e20, e50, atr: atr(h4), adx: adx(h4), trend };
}

/** Kembalikan { trend, price, atr, setups } untuk satu hari. setups kosong = tidak ada setup. */
export function buildSetups(c15, at, opt = {}) {
  const o = { ...AUTO_DEFAULT, ...opt };
  const a = analyze(c15, at);
  const recent = a.past.filter((c) => c.t >= at - o.lookbackH * H);
  const hi = Math.max(...recent.map((c) => c.h)), lo = Math.min(...recent.map((c) => c.l));
  const sides = o.trend === "both" ? ["short", "long"] : a.trend === "turun" ? ["short"] : a.trend === "naik" ? ["long"] : [];
  const setups = [], sideways = o.minAdx > 0 && !(a.adx > o.minAdx);
  if (sideways) return { trend: a.trend, price: a.price, atr: a.atr, adx: r2(a.adx), sideways, setups };
  for (const side of sides) {
    const d = side === "short" ? -1 : 1; // arah untung
    const risk = o.slAtr * a.atr;
    const mk = (id, kind, trigger, extra = {}) => ({
      id, side, kind, trigger: r2(trigger), sl: r2(trigger - d * risk), tp: r2(trigger + d * risk * o.rr), ...extra,
    });
    if (o.useA) {
      // Zona di dekat puncak (short) atau low (long) terakhir. Harga harus masuk zona lalu ditolak.
      const edge = side === "short" ? hi : lo, w = 0.3 * a.atr;
      const zone = side === "short" ? [edge - w, edge + w] : [edge - w, edge + w];
      const trig = side === "short" ? zone[0] : zone[1];
      const far = side === "short" ? a.price < trig : a.price > trig;
      if (far) setups.push(mk("A", "rejection", trig, { name: side === "short" ? "Short rejection" : "Long rejection", zone: zone.map(r2) }));
    }
    if (o.useB) {
      const trig = side === "short" ? lo : hi;
      setups.push(mk("B", "breakout", trig, { name: side === "short" ? "Short breakdown" : "Long breakout" }));
    }
  }
  if (o.trend === "both") setups.forEach((s) => (s.id = s.id + (s.side === "short" ? "S" : "L")));
  return { trend: a.trend, price: a.price, atr: a.atr, adx: r2(a.adx), sideways, setups };
}
