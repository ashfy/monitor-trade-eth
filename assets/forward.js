// Forward test (simulasi) otomatis selama 30 hari. Fungsi murni, tanpa jaringan.
// Aturan dan pengaturan dikunci di data/forward.json sejak hari pertama.
import { evaluateDay, fmtNum, journalStats, CANDLE_MS, WIB_OFFSET_MS } from "./engine.js";
import { buildSetups } from "./autosetup.js";
import { checkSetupC } from "./versic.js";
import { applyTargets } from "./versid.js";
import { pesanSetup, pesanKejadian, pesanInfo, rekap, esc } from "./pesan.js";

const D = 864e5, HOUR = 36e5;
export const SETUP_HOUR = 7; // 07.00 WIB = tutup candle 4H
export const wibDate = (ms) => new Date(ms + WIB_OFFSET_MS).toISOString().slice(0, 10);
const at = (date, h) => Date.parse(`${date}T00:00:00+07:00`) + h * HOUR;

/** Kapan candle harus mulai diambil untuk langkah berikutnya. */
export const historyStart = (fwd, now) => {
  const today = at(wibDate(now), SETUP_HOUR);
  if (fwd.setup?.date === wibDate(now)) return at(fwd.setup.date, 0) - 2 * HOUR; // setup hari ini sudah ada
  return Math.min(today, fwd.setup ? at(fwd.setup.date, 0) : today) - 25 * D;
};

/**
 * Satu putaran. candles = 15M urut naik (boleh memuat candle berjalan).
 * daily = candle harian, hanya untuk versi D (rules.tpMode "level").
 * Kembalikan { fwd, messages: [{key, text, chart}], status }. fwd baru; yang lama tidak diubah.
 */
export function stepForward(old, candles, now, source = "", version = "A", external = null, daily = null) {
  const prefix = version === "A" ? "sim" : `sim${version}`;
  const fwd = structuredClone(old), messages = [];
  const say = (key, pesan) => messages.push({ key: `${prefix}|${key}`, ...pesan });
  if (!fwd.active) return { fwd, messages, status: "nonaktif" };
  const closed = candles.filter((c) => c.t + CANDLE_MS <= now);
  const today = wibDate(now), openAt = at(today, SETUP_HOUR), cutoff = at(today, fwd.config.cutoffHourWIB);

  const evaluate = () => {
    const s = fwd.setup;
    if (!s?.setups.length) return null;
    const from = at(s.date, 0) - 2 * HOUR;
    return evaluateDay(s, closed.filter((c) => c.t >= from), fwd.config, now);
  };
  const record = (r) => {
    const s = fwd.setup, t = r?.trade;
    const id = t?.result && `${s.date}-${t.setupId}`;
    if (id && !fwd.journal.some((j) => j.id === id))
      fwd.journal.push({
        id, date: s.date, side: t.side, setup: t.setupName, entry: t.entry, sl: t.sl, tp: t.tp, exit: t.exit,
        qty: +t.qty.toFixed(4), result: t.result, pnlIdr: Math.round(t.pnlIdr),
        openedAt: new Date(t.filledAt).toISOString(), closedAt: new Date(t.closedAt).toISOString(),
        source: `simulasi (${source})`, note: t.ambiguous ? "TP dan SL di candle yang sama, dihitung SL" : "",
      });
    for (const e of r?.events || []) {
      if (e.type === "zona") continue;
      const catatan = ["tp", "sl"].includes(e.type) ? rekap(fwd.journal, fwd.config) : "";
      say(`${s.date}|${e.type}:${e.setupId}:${e.t}`, pesanKejadian(e, s, version, fwd.config, t, catatan));
    }
  };

  // 1) Lanjutkan setup yang ada, termasuk posisi yang belum selesai dari hari sebelumnya.
  let r = evaluate();
  record(r);
  const open = r && ["terbuka", "order"].includes(r.status);
  const last = fwd.journal[fwd.journal.length - 1];
  const balance = journalStats(fwd.journal, fwd.config).balanceIdr;

  // 2) Selesai: 30 hari lewat atau modal simulasi tidak cukup untuk satu risiko.
  const over = fwd.start && now >= at(fwd.start, SETUP_HOUR) + fwd.days * D;
  const broke = balance < fwd.config.riskIdr;
  if (!open && (over || broke)) {
    fwd.active = false;
    fwd.endedAt = new Date(now).toISOString();
    say("selesai", pesanInfo(version, "Simulasi selesai", `${broke ? "Modal simulasi habis.\n" : ""}\n${rekap(fwd.journal, fwd.config)}`, "🏁"));
    return { fwd, messages, status: "selesai" };
  }

  // 3) Setup baru, sekali sehari. Dilewati bila posisi lama masih terbuka saat jam setup.
  const busy = open || (last && Date.parse(last.closedAt) > openAt);
  // Hari pertama harus mulai tepat pagi, supaya semua versi mendapat hari yang utuh.
  const manual = fwd.rules.manual, lateFirst = !manual && !fwd.start && now > openAt + 15 * 60000;
  if (manual && !over && !broke && !busy && now >= openAt && now < cutoff && fwd.setup?.date !== today) {
    const bad = external?.date === today ? checkSetupC(external, today, fwd.config.minRR) : "belum ada";
    if (!bad) {
      fwd.start ||= today;
      fwd.setup = {
        date: today, auto: true, trend: external.trend, reason: external.reason, setups: external.setups, cutoffHourWIB: fwd.config.cutoffHourWIB,
        activeFrom: new Date(Math.ceil(now / CANDLE_MS - 1) * CANDLE_MS).toISOString(), updatedAt: new Date(now).toISOString(),
        price: closed[closed.length - 1]?.c, note: external.reason,
      };
      r = evaluate();
      record(r);
    } else if (external?.date === today) say(`${today}|tolak:${bad}`, pesanInfo(version, "Setup hari ini ditolak", `Alasan: ${esc(bad)}.`, "⚠️"));
    else if (fwd.start && now >= openAt + 3 * HOUR) say(`${today}|absen`, pesanInfo(version, "Setup belum terbit", `Dihitung libur, kecuali menyusul sebelum pukul ${fwd.config.cutoffHourWIB}.00 WIB.`, "⚠️"));
  }
  if (!manual && !lateFirst && !over && !broke && !busy && now >= openAt && now < cutoff && fwd.setup?.date !== today) {
    const past = closed.filter((c) => c.t + CANDLE_MS <= openAt);
    if (past.length < 2000 || openAt - (past[past.length - 1].t + CANDLE_MS) > HOUR) throw new Error("Data candle untuk setup belum lengkap");
    let b = buildSetups(past.filter((c) => c.t >= openAt - 25 * D), openAt, fwd.rules);
    if (fwd.rules.tpMode === "level") b = applyTargets(b, daily, openAt, fwd.rules);
    fwd.start ||= today;
    fwd.setup = {
      date: today, auto: true, trend: b.trend, price: b.price, adx: b.adx, sideways: b.sideways, setups: b.setups, ...(b.skipped?.length ? { skipped: b.skipped } : {}), cutoffHourWIB: fwd.config.cutoffHourWIB,
      // Hanya trigger sesudah setup terbit yang dihitung.
      activeFrom: new Date(Math.max(openAt, Math.ceil(now / CANDLE_MS - 1) * CANDLE_MS)).toISOString(),
      updatedAt: new Date(now).toISOString(), note: `Simulasi versi ${version} · tren 4H ${b.trend} · ADX ${fmtNum(b.adx, 1)}${b.sideways ? " · menyamping, libur" : ""}`,
    };
    r = evaluate();
    record(r);
  }
  if (fwd.setup) {
    const day = Math.round((at(fwd.setup.date, 0) - at(fwd.start, 0)) / D) + 1;
    say(`${fwd.setup.date}|setup`, pesanSetup(fwd, fwd.setup, day, version));
  }
  // Pesan setup harian selalu paling dulu.
  messages.sort((a, b) => b.key.endsWith("|setup") - a.key.endsWith("|setup"));
  return { fwd, messages, status: r?.status || (fwd.setup ? "tidak ada setup" : "menunggu 07.00 WIB") };
}
