// Forward test (simulasi) otomatis selama 30 hari. Fungsi murni, tanpa jaringan.
// Aturan dan pengaturan dikunci di data/forward.json sejak hari pertama.
import { evaluateDay, describeEvent, fmtWIB, fmtIdr, fmtUsd, fmtNum, journalStats, CANDLE_MS, WIB_OFFSET_MS } from "./engine.js";
import { buildSetups } from "./autosetup.js";
import { checkSetupC } from "./versic.js";
import { applyTargets } from "./versid.js";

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

function dailyText(fwd, s, day, tag) {
  if (fwd.rules.manual) {
    const h = `${tag} ETH ${s.date} (hari ${day} dari ${fwd.days})\nPembacaan chart: tren ${s.trend}\n${s.reason}`;
    if (!s.setups.length) return `${h}\n\nHari ini libur.`;
    return `${h}\n\n${s.setups.map((x) => `${x.id}. ${x.name}: ${x.zone ? `zona ${fmtNum(x.zone[0])}–${fmtNum(x.zone[1])}, ` : ""}trigger ${fmtNum(x.trigger)}, SL ${fmtNum(x.sl)}, TP ${fmtNum(x.tp)}`).join("\n")}\n\nTidak perlu pasang order.`;
  }
  if (fwd.rules.minAdx) {
    // Versi D (dan B yang sudah dihentikan): ringkas, karena entry dan SL-nya biasanya sama dengan versi A.
    const h = `${tag} ETH ${s.date} (hari ${day} dari ${fwd.days})\nTren 4H: ${s.trend} · ADX ${fmtNum(s.adx, 1)} (batas ${fwd.rules.minAdx})`;
    if (s.sideways) return `${h}\nPasar menyamping, hari ini libur.`;
    const skip = (s.skipped || []).map((x) => `\n${x.id}. ${x.name} dilewati: ${x.reason}${x.level ? ` (${fmtNum(x.level)})` : ""}`).join("");
    if (!s.setups.length) return skip ? `${h}\nHari ini libur.${skip}` : `${h}\nTidak ada setup karena tren tidak jelas.`;
    const why = (x) => (x.target ? ` (1:${fmtNum(x.rr, 1)}, ${x.target}${x.level ? ` ${fmtNum(x.level)}` : ""})` : "");
    return `${h}\nTren cukup kuat, setup dipakai:\n${s.setups.map((x) => `${x.id}. ${x.name}: trigger ${fmtNum(x.trigger)}, SL ${fmtNum(x.sl)}, TP ${fmtNum(x.tp)}${why(x)}`).join("\n")}${skip}`;
  }
  const head = `${tag} Setup ETH ${s.date} (hari ${day} dari ${fwd.days})\nTren 4H: ${s.trend} · harga ${fmtUsd(s.price)}`;
  if (!s.setups.length) return `${head}\nTidak ada setup hari ini karena tren tidak jelas.`;
  const rows = s.setups.map((x) => {
    const z = x.zone ? `masuk zona ${fmtNum(x.zone[0])}–${fmtNum(x.zone[1])}, lalu ` : "";
    return `\n${x.id}. ${x.name}\n${z}candle 15M tutup ${x.side === "short" ? "di bawah" : "di atas"} ${fmtNum(x.trigger)}\nSL ${fmtNum(x.sl)} · TP ${fmtNum(x.tp)}`;
  });
  return `${head}\n${rows.join("\n")}\n\nTidak perlu pasang order. Semua dicatat otomatis.`;
}
function statsText(fwd) {
  const s = journalStats(fwd.journal, fwd.config);
  return `Rekap: ${s.count} trade, ${s.wins} menang, ${s.losses} kalah, P/L ${fmtIdr(s.totalIdr) || "0"}, saldo ${Math.round(s.balanceIdr / 1000)}rb`;
}

/**
 * Satu putaran. candles = 15M urut naik (boleh memuat candle berjalan).
 * daily = candle harian, hanya untuk versi D (rules.tpMode "level").
 * Kembalikan { fwd, messages: [{key, text}], status }. fwd baru; yang lama tidak diubah.
 */
export function stepForward(old, candles, now, source = "", version = "A", external = null, daily = null) {
  const tag = `[SIMULASI versi ${version}]`, prefix = version === "A" ? "sim" : `sim${version}`;
  const fwd = structuredClone(old), messages = [];
  const say = (key, text) => messages.push({ key: `${prefix}|${key}`, text });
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
    for (const e of r?.events || []) {
      if (e.type === "zona") continue;
      const text = describeEvent(e, s).replace("Pasang limit", "Limit simulasi");
      say(`${s.date}|${e.type}:${e.setupId}:${e.t}`, `${tag} ${fmtWIB(e.t, true)} WIB\n${text}`);
    }
    if (!t?.result) return;
    const id = `${s.date}-${t.setupId}`;
    if (!fwd.journal.some((j) => j.id === id))
      fwd.journal.push({
        id, date: s.date, side: t.side, setup: t.setupName, entry: t.entry, sl: t.sl, tp: t.tp, exit: t.exit,
        qty: +t.qty.toFixed(4), result: t.result, pnlIdr: Math.round(t.pnlIdr),
        openedAt: new Date(t.filledAt).toISOString(), closedAt: new Date(t.closedAt).toISOString(),
        source: `simulasi (${source})`, note: t.ambiguous ? "TP dan SL di candle yang sama, dihitung SL" : "",
      });
    say(`${s.date}|rekap`, `${tag} ${statsText(fwd)}`);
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
    say("selesai", `${tag} Forward test selesai${broke ? " karena modal simulasi habis" : ""}.\n${statsText(fwd)}`);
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
    } else if (external?.date === today) say(`${today}|tolak:${bad}`, `${tag} Setup hari ini ditolak: ${bad}.`);
    else if (fwd.start && now >= openAt + 3 * HOUR) say(`${today}|absen`, `${tag} Setup hari ini belum terbit. Dihitung libur kecuali menyusul sebelum ${fwd.config.cutoffHourWIB}.00.`);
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
    say(`${fwd.setup.date}|setup`, dailyText(fwd, fwd.setup, day, tag));
  }
  // Pesan setup harian selalu paling dulu.
  messages.sort((a, b) => b.key.endsWith("|setup") - a.key.endsWith("|setup"));
  return { fwd, messages, status: r?.status || (fwd.setup ? "tidak ada setup" : "menunggu 07.00 WIB") };
}
