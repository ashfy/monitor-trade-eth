// Mesin aturan trade. Dipakai bersama oleh web app (browser) dan monitor (GitHub Actions).
// Fungsi murni: input setup + candle 15M yang sudah tutup, output status dan daftar kejadian.

export const CANDLE_MS = 15 * 60 * 1000;
export const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export const DEFAULT_CONFIG = {
  symbol: "ETHUSDT",
  startingBalanceIdr: 500000,
  riskIdr: 50000,
  idrPerUsd: 16700,
  leverage: 15,
  feeRate: 0.0005,
  minRR: 1.3,
  fillWindowCandles: 2,
  entryMode: "close", // "close" = limit di harga tutup candle konfirmasi, "trigger" = limit di level trigger
  cutoffHourWIB: 23,
};

// "2026-11-15" -> ms awal hari WIB (00.00 WIB)
export function wibDayStart(dateStr) {
  return Date.parse(`${dateStr}T00:00:00+07:00`);
}

export function fmtWIB(ms, withDate = false) {
  const d = new Date(ms + WIB_OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  if (!withDate) return `${hh}.${mm}`;
  const bulan = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${d.getUTCDate()} ${bulan[d.getUTCMonth()]} ${hh}.${mm}`;
}

export function fmtUsd(v) {
  return "$" + Number(v).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtNum(v, d = 2) {
  return Number(v).toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function fmtIdr(v) {
  const r = Math.round(v / 1000);
  return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r).toLocaleString("id-ID") + "rb";
}

// Hitung rasio, ukuran posisi, margin dan P/L untuk satu entry.
export function sizing({ side, entry, sl, tp }, cfg = DEFAULT_CONFIG) {
  const risk = Math.abs(entry - sl);
  const reward = Math.abs(tp - entry);
  const valid = side === "short" ? sl > entry && tp < entry : sl < entry && tp > entry;
  const riskUsd = cfg.riskIdr / cfg.idrPerUsd;
  const qty = risk > 0 ? riskUsd / risk : 0;
  const notional = qty * entry;
  return {
    valid,
    rr: risk > 0 ? reward / risk : 0,
    qty,
    notional,
    margin: notional / cfg.leverage,
    riskUsd,
  };
}

export function pnl({ side, entry, exit, qty }, cfg = DEFAULT_CONFIG) {
  const gross = side === "short" ? (entry - exit) * qty : (exit - entry) * qty;
  const fees = (entry + exit) * qty * cfg.feeRate;
  const net = gross - fees;
  return { gross, fees, net, netIdr: net * cfg.idrPerUsd };
}

/**
 * Evaluasi satu hari trading.
 * @param {object} setupDoc  isi data/setup.json
 * @param {Array}  candles   candle 15M {t,o,h,l,c} (t = waktu buka, ms), urut naik, hanya yang SUDAH tutup
 * @param {object} config    pengaturan (lihat DEFAULT_CONFIG)
 * @param {number} now       ms sekarang, untuk menentukan apakah batas waktu sudah lewat
 */
export function evaluateDay(setupDoc, candles, config = {}, now = Date.now()) {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const dayStart = wibDayStart(setupDoc.date);
  const activeFrom = setupDoc.activeFrom ? Date.parse(setupDoc.activeFrom) : dayStart;
  const cutoffHour = setupDoc.cutoffHourWIB ?? cfg.cutoffHourWIB;
  const cutoff = dayStart + cutoffHour * 3600 * 1000;

  const setups = (setupDoc.setups || []).map((s) => ({
    ...s,
    phase: "menunggu", // menunggu | zona_tersentuh | order | batal | dilewati | terbuka | tp | sl | kedaluwarsa
    touchedAt: null,
  }));
  const events = [];
  const push = (t, type, s, extra = {}) => events.push({ t, type, setupId: s ? s.id : null, ...extra });

  let pending = null; // { setup, entry, sizing, placedIdx, waited }
  let trade = null; // { setup, entry, qty, filledAt, exit, result, ... }
  let prevClose = null;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const closeT = c.t + CANDLE_MS;
    if (c.t < activeFrom) {
      prevClose = c.c;
      continue;
    }

    // 1) Posisi terbuka: cek SL / TP
    if (trade && !trade.result) {
      const s = trade.setup;
      const sameCandleAsFill = trade.fillIdx === i;
      const hitSL = s.side === "short" ? c.h >= s.sl : c.l <= s.sl;
      // Di candle yang sama dengan pengisian, urutan harga tidak diketahui: hanya SL yang dicek (konservatif).
      const hitTP = !sameCandleAsFill && (s.side === "short" ? c.l <= s.tp : c.h >= s.tp);
      if (hitSL || hitTP) {
        trade.result = hitSL ? "sl" : "tp";
        trade.ambiguous = hitSL && hitTP;
        trade.exit = hitSL ? s.sl : s.tp;
        trade.closedAt = c.t;
        Object.assign(trade, pnl({ side: s.side, entry: trade.entry, exit: trade.exit, qty: trade.qty }, cfg));
        s.phase = trade.result;
        push(c.t, trade.result === "tp" ? "tp" : "sl", s, {
          price: trade.exit,
          pnlIdr: trade.netIdr,
          ambiguous: trade.ambiguous,
        });
      }
      prevClose = c.c;
      if (trade.result) break;
      continue;
    }

    // 2) Order limit menunggu terisi
    if (pending) {
      const s = pending.setup;
      const filled = s.side === "short" ? c.h >= pending.entry : c.l <= pending.entry;
      if (filled) {
        trade = {
          setup: s,
          entry: pending.entry,
          qty: pending.sizing.qty,
          margin: pending.sizing.margin,
          rr: pending.sizing.rr,
          filledAt: c.t,
          fillIdx: i,
          result: null,
        };
        s.phase = "terbuka";
        pending = null;
        push(c.t, "terisi", s, { price: trade.entry, qty: trade.qty });
        for (const o of setups) if (o !== s && ["menunggu", "zona_tersentuh"].includes(o.phase)) o.phase = "tidak_dipakai";
        i--; // evaluasi SL di candle yang sama
        continue;
      }
      pending.waited++;
      if (pending.waited >= cfg.fillWindowCandles) {
        s.phase = "batal";
        push(closeT, "batal", s, { price: pending.entry });
        pending = null;
      }
      prevClose = c.c;
      continue;
    }

    // 3) Cari trigger baru (hanya sebelum batas waktu)
    if (closeT > cutoff) {
      prevClose = c.c;
      continue;
    }
    for (const s of setups) {
      if (!["menunggu", "zona_tersentuh"].includes(s.phase)) continue;
      const short = s.side === "short";
      let confirmed = false;
      if (s.kind === "rejection") {
        const [zLo, zHi] = s.zone;
        if (s.phase === "menunggu" && (short ? c.h >= zLo : c.l <= zHi)) {
          s.phase = "zona_tersentuh";
          s.touchedAt = c.t;
          push(c.t, "zona", s, { price: short ? c.h : c.l });
        }
        if (s.phase === "zona_tersentuh") confirmed = short ? c.c < s.trigger : c.c > s.trigger;
      } else {
        // breakout / breakdown: harus menyeberang trigger (bukan sudah di bawah/atas sejak awal)
        const ref = prevClose ?? c.o;
        confirmed = short ? ref >= s.trigger && c.c < s.trigger : ref <= s.trigger && c.c > s.trigger;
      }
      if (!confirmed) continue;

      const entry = cfg.entryMode === "trigger" ? s.trigger : c.c;
      const sz = sizing({ side: s.side, entry, sl: s.sl, tp: s.tp }, cfg);
      if (!sz.valid || sz.rr < cfg.minRR) {
        s.phase = "dilewati";
        push(closeT, "dilewati", s, { price: entry, rr: sz.rr, reason: !sz.valid ? "entry di luar SL/TP" : "rasio kurang" });
        continue;
      }
      s.phase = "order";
      pending = { setup: s, entry, sizing: sz, waited: 0 };
      push(closeT, "konfirmasi", s, { price: entry, close: c.c, rr: sz.rr, qty: sz.qty });
      break; // satu order saja
    }
    prevClose = c.c;
  }

  const lastClosed = candles.length ? candles[candles.length - 1].t + CANDLE_MS : activeFrom;
  const dayOver = Math.max(now, lastClosed) >= cutoff;
  if (!trade && !pending && dayOver) {
    for (const s of setups) if (["menunggu", "zona_tersentuh"].includes(s.phase)) s.phase = "kedaluwarsa";
  }

  let status;
  if (trade && trade.result) status = trade.result; // tp | sl
  else if (trade) status = "terbuka";
  else if (pending) status = "order";
  else if (dayOver) status = "tidak_ada_trade";
  else status = "menunggu";

  const cleanTrade = trade && {
    setupId: trade.setup.id,
    setupName: trade.setup.name,
    side: trade.setup.side,
    kind: trade.setup.kind,
    entry: trade.entry,
    sl: trade.setup.sl,
    tp: trade.setup.tp,
    qty: trade.qty,
    margin: trade.margin,
    rr: trade.rr,
    filledAt: trade.filledAt,
    result: trade.result,
    exit: trade.exit ?? null,
    closedAt: trade.closedAt ?? null,
    pnlUsd: trade.net ?? null,
    pnlIdr: trade.netIdr ?? null,
    ambiguous: !!trade.ambiguous,
  };

  return {
    date: setupDoc.date,
    status,
    setups: setups.map(({ id, name, phase }) => ({ id, name, phase })),
    pending: pending && { setupId: pending.setup.id, entry: pending.entry, waited: pending.waited },
    trade: cleanTrade,
    events,
  };
}

// Teks kejadian dalam Bahasa Indonesia (dipakai UI dan Telegram)
export function describeEvent(e, setupDoc) {
  const s = (setupDoc.setups || []).find((x) => x.id === e.setupId);
  const nm = s ? `Setup ${s.id} (${s.name})` : "";
  const p = e.price != null ? fmtUsd(e.price) : "";
  switch (e.type) {
    case "zona":
      return `${nm}: harga masuk zona (${p})`;
    case "konfirmasi":
      return `${nm}: candle konfirmasi tutup di ${fmtUsd(e.close)}. Pasang limit ${s?.side === "short" ? "sell" : "buy"} di ${p}, SL ${fmtUsd(s.sl)}, TP ${fmtUsd(s.tp)}, ukuran ${fmtNum(e.qty, 3)} ETH, rasio 1:${fmtNum(e.rr, 2)}`;
    case "dilewati":
      return `${nm}: terpicu tapi dilewati (${e.reason}, rasio 1:${fmtNum(e.rr || 0, 2)})`;
    case "batal":
      return `${nm}: limit ${p} tidak terisi dalam 30 menit, order dibatalkan`;
    case "terisi":
      return `${nm}: limit terisi di ${p}`;
    case "tp":
      return `${nm}: TP kena di ${p}, P/L ≈ ${fmtIdr(e.pnlIdr)}`;
    case "sl":
      return `${nm}: SL kena di ${p}, P/L ≈ ${fmtIdr(e.pnlIdr)}${e.ambiguous ? " (TP dan SL tersentuh di candle yang sama, dihitung SL)" : ""}`;
    default:
      return `${nm}: ${e.type}`;
  }
}

export function journalStats(journal, cfg = DEFAULT_CONFIG) {
  const trades = journal.filter((j) => ["tp", "sl", "tren"].includes(j.result));
  const wins = trades.filter((j) => j.pnlIdr > 0).length;
  const total = trades.reduce((a, j) => a + (j.pnlIdr || 0), 0);
  return {
    count: trades.length,
    wins,
    losses: trades.length - wins,
    winRate: trades.length ? wins / trades.length : 0,
    totalIdr: total,
    balanceIdr: cfg.startingBalanceIdr + total,
  };
}
