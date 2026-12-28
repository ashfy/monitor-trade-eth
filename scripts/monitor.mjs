// Dijalankan GitHub Actions tiap 5 menit.
// Ambil candle 15M, evaluasi setup hari ini, kirim notifikasi Telegram untuk kejadian baru,
// dan catat trade yang selesai ke data/journal.json.

import { readFile, writeFile } from "node:fs/promises";
import { evaluateDay, describeEvent, fmtWIB, fmtIdr, fmtUsd, CANDLE_MS, DEFAULT_CONFIG } from "../assets/engine.js";

const DATA = new URL("../data/", import.meta.url);
const readJson = async (f, fallback) => {
  try {
    return JSON.parse(await readFile(new URL(f, DATA), "utf8"));
  } catch {
    return fallback;
  }
};
const writeJson = (f, v) => writeFile(new URL(f, DATA), JSON.stringify(v, null, 2) + "\n");

// Sumber data, dicoba berurutan. Binance Futures menolak server di AS (termasuk GitHub Actions),
// jadi biasanya monitor jatuh ke harga spot Binance (selisih ke perp biasanya beberapa dolar).
const SOURCES = [
  {
    name: "binance-futures",
    url: (sym, start) => `https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=15m&startTime=${start}&limit=1000`,
  },
  {
    name: "binance-spot",
    url: (sym, start) => `https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=15m&startTime=${start}&limit=1000`,
  },
];

export async function fetchCandles(symbol, startTime) {
  const errors = [];
  for (const src of SOURCES) {
    try {
      const res = await fetch(src.url(symbol, startTime), { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = await res.json();
      const candles = rows.map((k) => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
      return { source: src.name, candles };
    } catch (e) {
      errors.push(`${src.name}: ${e.message}`);
    }
  }
  throw new Error("Semua sumber data gagal. " + errors.join(" | "));
}

async function telegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return false;
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
  });
  if (!res.ok) console.error("Telegram gagal:", res.status, await res.text());
  return res.ok;
}

// Pesan tes saat workflow dijalankan manual (Run workflow)
async function telegramTest() {
  if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_CHAT_ID) {
    console.log("Telegram belum diatur: TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID masih kosong.");
    return;
  }
  if (await telegram("Tes berhasil. Notifikasi Monitor Trade ETH sudah aktif.")) console.log("Pesan tes Telegram terkirim.");
  else throw new Error("Pesan tes Telegram gagal. Cek token bot dan chat ID.");
}

async function main() {
  if (process.env.TELEGRAM_TEST === "true") await telegramTest();
  const config = { ...DEFAULT_CONFIG, ...(await readJson("config.json", {})) };
  const setup = await readJson("setup.json", null);
  const state = await readJson("state.json", {});
  const journal = await readJson("journal.json", []);

  if (!setup || !setup.date || !(setup.setups || []).length) {
    console.log("Belum ada setup. Selesai.");
    return;
  }

  const now = Date.now();
  const dayStart = Date.parse(`${setup.date}T00:00:00+07:00`);
  // Mulai 2 jam sebelum hari dimulai supaya candle sebelumnya tersedia untuk cek "menyeberang".
  const { source, candles: all } = await fetchCandles(config.symbol, dayStart - 2 * 3600 * 1000);
  const closed = all.filter((c) => c.t + CANDLE_MS <= now);
  const result = evaluateDay(setup, closed, config, now);
  console.log(`Sumber: ${source}, candle: ${closed.length}, status: ${result.status}`);

  // Kejadian baru = belum pernah dikirim untuk setup ini
  const setupKey = `${setup.date}|${setup.updatedAt || ""}`;
  const sameSetup = state.setupKey === setupKey;
  const sent = new Set(sameSetup ? state.sentEvents || [] : []);
  const fresh = result.events.filter((e) => !sent.has(`${e.type}:${e.setupId}:${e.t}`));

  for (const e of fresh) {
    const msg = `ETH ${setup.date} · ${fmtWIB(e.t)} WIB\n${describeEvent(e, setup)}\n(data: ${source})`;
    await telegram(msg);
    sent.add(`${e.type}:${e.setupId}:${e.t}`);
    console.log("Kejadian:", msg.replace(/\n/g, " | "));
  }

  // Ringkasan hari tanpa trade, sekali saja
  if (result.status === "tidak_ada_trade" && !sent.has("no-trade")) {
    await telegram(`ETH ${setup.date}: lewat batas ${setup.cutoffHourWIB ?? config.cutoffHourWIB}.00 WIB tanpa trade.`);
    sent.add("no-trade");
  }

  // Catat ke jurnal saat trade selesai
  let journalChanged = false;
  if (result.trade && result.trade.result) {
    const id = `${setup.date}-${result.trade.setupId}`;
    if (!journal.some((j) => j.id === id)) {
      const t = result.trade;
      journal.push({
        id,
        date: setup.date,
        side: t.side,
        setup: `${t.setupName} (${t.kind === "rejection" ? "rejection" : t.side === "short" ? "breakdown" : "breakout"})`,
        entry: t.entry,
        sl: t.sl,
        tp: t.tp,
        exit: t.exit,
        qty: +t.qty.toFixed(4),
        result: t.result,
        pnlIdr: Math.round(t.pnlIdr),
        openedAt: new Date(t.filledAt).toISOString(),
        closedAt: new Date(t.closedAt).toISOString(),
        source: `otomatis (${source})`,
        note: t.ambiguous ? "TP dan SL di candle yang sama, dihitung SL" : "",
      });
      journalChanged = true;
      await telegram(`Jurnal diperbarui: ${id} ${t.result.toUpperCase()} ${fmtIdr(t.pnlIdr)} (entry ${fmtUsd(t.entry)}, exit ${fmtUsd(t.exit)})`);
    }
  }

  const newState = {
    setupKey,
    date: setup.date,
    status: result.status,
    source,
    lastPrice: all.length ? all[all.length - 1].c : null,
    setups: result.setups,
    pending: result.pending,
    trade: result.trade,
    events: result.events.map((e) => ({ ...e, text: describeEvent(e, setup) })),
    sentEvents: [...sent],
  };
  // Tulis hanya kalau ada yang berubah (harga terakhir saja tidak dihitung), supaya repo tidak dibanjiri commit.
  const strip = (s) => JSON.stringify({ ...s, lastPrice: null, checkedAt: null });
  if (strip(newState) !== strip(state)) {
    newState.checkedAt = new Date(now).toISOString();
    await writeJson("state.json", newState);
    console.log("state.json diperbarui");
  }
  if (journalChanged) await writeJson("journal.json", journal);
}

main().catch(async (e) => {
  console.error(e);
  process.exitCode = 1;
});
