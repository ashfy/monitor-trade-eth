// Versi C: setup disusun Claude dari membaca chart. Di sini hanya data masukan dan pemeriksaan hasilnya.
import { CANDLE_MS, WIB_OFFSET_MS } from "./engine.js";
import { aggregate } from "./autosetup.js";

/** Data chart ringkas untuk dibaca Claude. Hanya candle yang sudah tutup sebelum `at`. */
export function buildMarket(c15, at, date, needed, source) {
  const past = c15.filter((c) => c.t + CANDLE_MS <= at);
  const f = (rows, n) => rows.slice(-n).map((c) => [new Date(c.t + WIB_OFFSET_MS).toISOString().slice(5, 16).replace("T", " "), ...[c.o, c.h, c.l, c.c].map((x) => Math.round(x * 100) / 100)]);
  return {
    date, needed, source, price: past[past.length - 1].c,
    kolom: "waktu buka WIB, open, high, low, close",
    h4: f(aggregate(past, 4), 90), h1: f(aggregate(past, 1), 72), m15: f(past, 64),
  };
}

/** null bila sah, atau alasan penolakan. */
export function checkSetupC(doc, today, minRR = 1.3) {
  if (!doc || doc.date !== today) return "tanggal bukan hari ini";
  if (typeof doc.reason !== "string" || doc.reason.length < 20 || doc.reason.length > 700) return "alasan wajib 20–700 karakter";
  if (!["naik", "turun", "menyamping"].includes(doc.trend)) return "trend harus naik, turun, atau menyamping";
  if (!Array.isArray(doc.setups) || doc.setups.length > 2) return "maksimal 2 setup";
  const ids = new Set();
  for (const s of doc.setups) {
    const n = `setup ${s.id}: `, d = s.side === "short" ? -1 : 1;
    if (!["A", "B"].includes(s.id) || ids.has(s.id)) return n + "id harus A atau B dan tidak boleh sama";
    ids.add(s.id);
    if (!["short", "long"].includes(s.side)) return n + "side harus short atau long";
    if (!["rejection", "breakout"].includes(s.kind)) return n + "kind harus rejection atau breakout";
    if (typeof s.name !== "string" || !s.name || s.name.length > 40) return n + "nama wajib, maksimal 40 karakter";
    if (![s.trigger, s.sl, s.tp].every((x) => Number.isFinite(x) && x > 0)) return n + "trigger, sl, tp harus angka";
    if (!(d * (s.tp - s.trigger) > 0 && d * (s.trigger - s.sl) > 0)) return n + "posisi SL/TP terbalik";
    const risk = Math.abs(s.trigger - s.sl);
    if (risk / s.trigger < 0.004 || risk / s.trigger > 0.08) return n + "jarak SL harus 0,4%–8% dari harga";
    if (Math.abs(s.tp - s.trigger) / risk < minRR) return n + `rasio di bawah 1:${minRR}`;
    if (s.kind === "rejection") {
      const z = s.zone;
      if (!Array.isArray(z) || z.length !== 2 || !(z[0] < z[1])) return n + "zone harus [bawah, atas]";
      if (d < 0 ? !(s.trigger <= z[0] && s.sl > z[1]) : !(s.trigger >= z[1] && s.sl < z[0])) return n + "zona harus di antara trigger dan SL";
    }
  }
  return null;
}
