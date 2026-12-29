// Versi E: ikut tren harian di 4 koin, dicek sekali sehari pukul 21.00 WIB. Tanpa TP, SL mengikuti harga.
// Fungsi murni, tanpa jaringan. Aturan lengkap di VERSI-E.md.
import { adx } from "./autosetup.js";
import { fmtNum, fmtIdr, journalStats, CANDLE_MS } from "./engine.js";
import { pesanCekE, pesanTutupE, pesanInfo, rekap as teksRekap, esc } from "./pesan.js";

const D = 864e5, HOUR = 36e5, CEK = 14 * HOUR; // 21.00 WIB = 14.00 UTC
const cekTerakhir = (now) => Math.floor((now - CEK) / D) * D + CEK;
const tanggal = (ms) => new Date(ms + 7 * HOUR).toISOString().slice(0, 10);
export const koin = (s) => s.replace("USDT", "");

/** Arah tren, ATR harian, ADX 4 jam, dan funding pada waktu `at`. Hanya memakai candle yang sudah tutup. */
export function sinyal({ daily, h4, funding }, at, rules) {
  const d = daily.filter((c) => c.t + D <= at), h = h4.filter((c) => c.t + 4 * HOUR <= at).slice(-150);
  if (d.length < 150 || d[d.length - 1].t + 2 * D <= at) throw new Error("data harian belum lengkap");
  if (h.length < 150 || h[h.length - 1].t + 8 * HOUR <= at) throw new Error("data 4 jam belum lengkap");
  let ema = d[0].c, atr = d[0].h - d[0].l;
  for (let i = 1; i < d.length; i++) {
    const c = d[i], p = d[i - 1].c;
    ema += ((c.c - ema) * 2) / (rules.emaDays + 1);
    atr += (Math.max(c.h - c.l, Math.abs(c.h - p), Math.abs(c.l - p)) - atr) / 14;
  }
  const f = funding.filter((x) => x.t <= at && x.t > at - 9 * HOUR).pop();
  if (!f) throw new Error("data funding belum ada");
  return { arah: d[d.length - 1].c > ema ? 1 : -1, atr, adx: adx(h), funding: f.rate };
}
/** Alasan tidak membuka posisi, atau null kalau layak. */
export const libur = (s, rules) =>
  !(s.adx > rules.adxMin) ? `tren belum cukup kuat (ADX ${fmtNum(s.adx, 1)})` : s.funding * s.arah >= rules.fundingMax ? "posisi searah sudah terlalu ramai" : null;

/** Jalankan posisi pada candle 15M sampai `until`. Kembalikan posisi baru; .exit terisi kalau SL kena. */
export function maju(pos, candles, funding, until) {
  const p = { ...pos }, d = p.side === "short" ? -1 : 1;
  const cs = candles.filter((c) => c.t >= p.upto && c.t + CANDLE_MS <= until);
  if (until > p.upto && (!cs.length || cs[0].t !== p.upto || cs[cs.length - 1].t + CANDLE_MS !== until)) throw new Error(`candle ${koin(p.symbol)} belum lengkap`);
  for (const c of cs) {
    for (const f of funding) if (f.t >= c.t && f.t < c.t + CANDLE_MS) p.funding += d * f.rate * c.o;
    p.upto = c.t + CANDLE_MS;
    p.last = c.c;
    if (d > 0 ? c.l <= p.stop : c.h >= p.stop) {
      p.exit = d > 0 ? Math.min(p.stop, c.o) : Math.max(p.stop, c.o); // harga melompati SL: keluar di harga buka
      p.closedAt = c.t;
      return p;
    }
    p.best = d > 0 ? Math.max(p.best, c.h) : Math.min(p.best, c.l);
    const s = p.best - d * p.jarak;
    if (d * (s - p.stop) > 0) p.stop = s;
  }
  return p;
}
/** P/L bersih dalam rupiah kalau keluar di harga `exit`: fee dua sisi, slippage keluar, dan funding. */
export function hasil(p, exit, cfg) {
  const d = p.side === "short" ? -1 : 1, qty = cfg.riskIdr / cfg.idrPerUsd / p.jarak;
  return qty * (d * (exit - p.entry) - (p.entry + exit) * cfg.feeRate - exit * cfg.slipRate - p.funding) * cfg.idrPerUsd;
}

/** Jam cek yang belum dikerjakan. Hari pertama harus tepat waktu, paling lambat 15 menit. */
export function cekTertunda(fwd, now) {
  const akhir = cekTerakhir(now), out = [];
  if (!fwd.lastCheck) return now - akhir <= 15 * 60000 ? [akhir] : [];
  for (let c = Date.parse(fwd.lastCheck) + D; c <= akhir; c += D) out.push(c);
  return out;
}
/** Data yang harus diambil untuk satu koin: awal candle 15M, dan awal data sinyal (null kalau tidak perlu). */
export function kebutuhan(fwd, symbol, now) {
  const p = fwd.positions.find((x) => x.symbol === symbol), c = cekTertunda(fwd, now)[0];
  if (!p && !c) return null;
  const from = Math.min(p?.upto ?? Infinity, c ? c - CANDLE_MS : Infinity);
  return { from, funding: Math.min(from, c ? c - 9 * HOUR : Infinity), daily: c ? c - 260 * D : null, h4: c ? c - 27 * D : null };
}

/**
 * Satu putaran. data = { ETHUSDT: { candles, funding, daily, h4 }, ... } sesuai kebutuhan().
 * Kembalikan { fwd, messages, status }. fwd hanya berubah saat cek 21.00 atau posisi tutup.
 */
export function stepE(old, data, now, source = "") {
  const fwd = structuredClone(old), { rules, config } = fwd, tag = "[SIMULASI versi E]", messages = [];
  if (!fwd.active) return { fwd, messages, status: "nonaktif" };
  const batas = Math.floor(now / CANDLE_MS) * CANDLE_MS;
  const tutup = (p, alasan) => {
    const pnl = hasil(p, p.exit, config);
    fwd.positions = fwd.positions.filter((x) => x.symbol !== p.symbol);
    fwd.journal.push({
      id: `${tanggal(p.openedAt)}-${koin(p.symbol)}`, date: tanggal(p.openedAt), side: p.side, setup: `${koin(p.symbol)} ikut tren`,
      entry: p.entry, sl: p.sl, tp: null, exit: p.exit, qty: +(config.riskIdr / config.idrPerUsd / p.jarak).toPrecision(4),
      result: alasan, pnlIdr: Math.round(pnl), openedAt: new Date(p.openedAt).toISOString(), closedAt: new Date(p.closedAt).toISOString(),
      source: `simulasi (${source})`, note: alasan === "tren" ? "Keluar karena tren harian berbalik" : "SL kena",
    });
  };

  for (const at of cekTertunda(old, now)) {
    const baru = !fwd.start, baris = [], rinci = []; // baris: teks untuk web, rinci: isi pesan Telegram
    fwd.start ||= tanggal(at);
    const hari = Math.round((Date.parse(tanggal(at)) - Date.parse(fwd.start)) / D) + 1;
    for (const symbol of config.symbols) {
      const x = data[symbol], s = sinyal(x, at, rules), side = s.arah > 0 ? "long" : "short", n = koin(symbol);
      const c = x.candles.find((k) => k.t + CANDLE_MS === at);
      if (!c) throw new Error(`candle ${n} belum lengkap`);
      let p = fwd.positions.find((q) => q.symbol === symbol), teks = "";
      if (p) {
        p = maju(p, x.candles, x.funding, at);
        if (p.exit !== undefined) { tutup(p, "sl"); p = null; }
        else if (p.side !== side) { tutup({ ...p, exit: c.c, closedAt: c.t }, "tren"); teks = "tren berbalik, posisi ditutup. "; p = null; }
        else fwd.positions = fwd.positions.map((q) => (q.symbol === symbol ? p : q));
      }
      if (p) { baris.push(`${n}: tetap ${side}, SL sekarang ${fmtNum(p.stop)} (berjalan ${fmtIdr(hasil(p, c.c, config)) || "0"})`); rinci.push({ symbol, aksi: "tetap", side, entry: p.entry, sl: p.stop, pnl: Math.round(hasil(p, c.c, config)) }); continue; }
      const alasan = hari > fwd.days ? "masa uji sudah selesai" : journalStats(fwd.journal, config).balanceIdr < config.riskIdr ? "modal simulasi habis" : libur(s, rules);
      if (alasan) { baris.push(`${n}: ${teks}libur, ${alasan}`); rinci.push({ symbol, aksi: "libur", alasan, berbalik: !!teks }); continue; }
      const jarak = rules.slAtr * s.atr, sl = c.c - s.arah * jarak;
      fwd.positions.push({ symbol, side, entry: c.c, sl, jarak, stop: sl, best: c.c, last: c.c, funding: 0, openedAt: at, upto: at });
      baris.push(`${n}: ${teks}buka ${side} di ${fmtNum(c.c)}, SL ${fmtNum(sl)}`);
      rinci.push({ symbol, aksi: "buka", side, entry: c.c, sl, berbalik: !!teks });
    }
    fwd.lastCheck = new Date(at).toISOString();
    fwd.lastCek = { at, hari, days: fwd.days, baris: rinci };
    fwd.lastText = `${tag} Cek 21.00, ${tanggal(at)} (hari ${Math.min(hari, fwd.days)} dari ${fwd.days})\n${baris.join("\n")}${baru ? "\n\nTidak perlu pasang order. Semua dicatat otomatis." : ""}`;
  }
  // Di antara jam cek hanya SL yang dipantau. Kemajuan SL tidak disimpan supaya riwayat repo tidak penuh.
  for (const p of [...fwd.positions]) {
    const q = maju(p, data[p.symbol].candles, data[p.symbol].funding, batas);
    if (q.exit !== undefined) tutup(q, "sl");
  }

  // Pesan disusun dari isi file, jadi yang gagal terkirim bisa dicoba lagi di putaran berikutnya.
  const s = journalStats(fwd.journal, config), rekap = teksRekap(fwd.journal, config);
  for (const j of fwd.journal) if (now - Date.parse(j.closedAt) < 2 * D) messages.push({ key: `simE|${j.id}|tutup`, ...pesanTutupE(j, rekap) });
  if (fwd.lastText) messages.push({ key: `simE|${fwd.lastCheck}|cek`, ...(fwd.lastCek ? pesanCekE(fwd.lastCek) : { text: esc(fwd.lastText), chart: null }) });
  const lewat = fwd.start && Date.parse(fwd.lastCheck) >= Date.parse(`${fwd.start}T14:00:00Z`) + fwd.days * D;
  if (!fwd.positions.length && (lewat || s.balanceIdr < config.riskIdr)) {
    fwd.active = false;
    fwd.endedAt = new Date(now).toISOString();
    messages.push({ key: "simE|selesai", ...pesanInfo("E", "Simulasi selesai", `\n${rekap}`, "🏁") });
    return { fwd, messages, status: "selesai" };
  }
  return { fwd, messages, status: fwd.start ? `${fwd.positions.length} posisi terbuka` : "menunggu 21.00 WIB" };
}
