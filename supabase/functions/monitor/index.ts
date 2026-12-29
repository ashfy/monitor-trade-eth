// Monitor trade di Supabase Edge Function, dipanggil pg_cron tiap menit.
// Setup, aturan, dan jurnal tetap di repo GitHub. Catatan notifikasi terkirim ada di tabel database.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { evaluateDay, describeEvent, fmtIdr, fmtUsd, CANDLE_MS, DEFAULT_CONFIG } from "https://cdn.jsdelivr.net/gh/ashfy/monitor-trade-eth@61319c47058bf4853290667526927689f64fa872/assets/engine.js";
import { stepForward, historyStart } from "https://cdn.jsdelivr.net/gh/ashfy/monitor-trade-eth@61319c47058bf4853290667526927689f64fa872/assets/forward.js";
import { buildMarket } from "https://cdn.jsdelivr.net/gh/ashfy/monitor-trade-eth@61319c47058bf4853290667526927689f64fa872/assets/versic.js";
import { stepE, kebutuhan } from "https://cdn.jsdelivr.net/gh/ashfy/monitor-trade-eth@61319c47058bf4853290667526927689f64fa872/assets/versie.js";
import { pesanSetup, pesanKejadian, pesanInfo, candleTutup, polos, MAKS } from "https://cdn.jsdelivr.net/gh/ashfy/monitor-trade-eth@61319c47058bf4853290667526927689f64fa872/assets/pesan.js";
import { gambar } from "https://cdn.jsdelivr.net/gh/ashfy/monitor-trade-eth@61319c47058bf4853290667526927689f64fa872/assets/gambar.js";

const REPO = "ashfy/monitor-trade-eth";
const env = (k: string) => Deno.env.get(k) || "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));

const gh = (path: string, init: any = {}) =>
  fetch(`https://api.github.com/repos/${REPO}/contents/data/${path}`, {
    ...init,
    signal: AbortSignal.timeout(15000),
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "monitor-trade",
      ...(env("GH_TOKEN") ? { authorization: `Bearer ${env("GH_TOKEN")}` } : {}),
    },
  });
const decode = (b64: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, "")), (c) => c.charCodeAt(0)));
const encode = (s: string) =>
  btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join(""));

async function ghRead(path: string) {
  const r = await gh(`${path}?ref=main`);
  if (!r.ok) throw new Error(`GitHub baca ${path}: HTTP ${r.status}`);
  const j = await r.json();
  return { data: JSON.parse(decode(j.content)), sha: j.sha };
}
async function ghWrite(path: string, data: unknown, sha: string, message: string) {
  const content = encode(JSON.stringify(data, null, 2) + "\n");
  const r = await gh(path, { method: "PUT", body: JSON.stringify({ message, content, sha, branch: "main" }) });
  if (!r.ok) throw new Error(`GitHub simpan ${path}: HTTP ${r.status}`);
}

const SOURCES: [string, string][] = [
  ["binance-futures", "https://fapi.binance.com/fapi/v1/klines"],
  ["binance-spot", "https://data-api.binance.vision/api/v3/klines"],
];
async function fetchCandles(symbol: string, start: number, sources = SOURCES, interval = "15m") {
  const errors: string[] = [];
  for (const [name, base] of sources) {
    try {
      const r = await fetch(`${base}?symbol=${symbol}&interval=${interval}&startTime=${start}&limit=1000`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const candles = (await r.json()).map((k: any) => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
      return { source: name, candles };
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
    }
  }
  throw new Error("Data harga gagal: " + errors.join(" | "));
}

async function tg(method: string, body: FormData | Record<string, unknown>) {
  const form = body instanceof FormData;
  const r = await fetch(`https://api.telegram.org/bot${env("TELEGRAM_BOT_TOKEN")}/${method}`, {
    method: "POST",
    ...(form ? {} : { headers: { "content-type": "application/json" } }),
    body: form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(form ? 20000 : 10000),
  });
  if (!r.ok) throw new Error(`Telegram: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
}
async function telegram(text: string) {
  const chat_id = env("TELEGRAM_CHAT_ID");
  try {
    await tg("sendMessage", { chat_id, text, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
  } catch (e) {
    if (!(e as Error).message.includes("HTTP 400")) throw e;
    await tg("sendMessage", { chat_id, text: polos(text) }); // format ditolak: kirim teks biasa
  }
}
// Kirim dengan gambar. Kalau gambarnya gagal, teksnya tetap dikirim supaya kabar tidak hilang.
async function kirim({ text, chart }: { text: string; chart?: any }) {
  if (chart) {
    try {
      const now = Date.now();
      const candles = await Promise.all(chart.panel.map(async (p: any) =>
        candleTutup((await fetchCandles(p.symbol, p.from, SOURCES, p.interval)).candles, p.interval, now)));
      const muat = polos(text).length <= MAKS, form = new FormData();
      form.set("chat_id", env("TELEGRAM_CHAT_ID"));
      form.set("photo", new Blob([await gambar(chart, candles)], { type: "image/png" }), "chart.png");
      if (muat) { form.set("caption", text); form.set("parse_mode", "HTML"); }
      await tg("sendPhoto", form);
      if (muat) return;
    } catch (e) {
      console.error("Gambar gagal: " + (e as Error).message);
    }
  }
  await telegram(text);
}

// Kirim sekali saja per kunci. Dicatat setelah berhasil, jadi yang gagal dicoba lagi menit berikutnya.
async function notifyOnce(key: string, pesan: { text: string; chart?: any }) {
  const { data, error } = await db.from("sent_events").select("key").eq("key", key).maybeSingle();
  if (error) throw new Error("Database: " + error.message);
  if (data) return;
  await kirim(pesan);
  const ins = await db.from("sent_events").insert({ key });
  if (ins.error) throw new Error("Database: " + ins.error.message);
}

// Forward test otomatis: terpisah dari setup dan jurnal manual.
async function fetchHistory(symbol: string, start: number) {
  const all = new Map<number, any>();
  let from = start;
  for (let i = 0; i < 8; i++) {
    const r = await fetchCandles(symbol, from, SOURCES.slice(0, 1)); // Futures saja, supaya data simulasi konsisten
    for (const c of r.candles) all.set(c.t, c);
    if (r.candles.length < 1000) break;
    from = r.candles.at(-1).t + CANDLE_MS;
  }
  return { source: SOURCES[0][0], candles: [...all.values()].sort((a, b) => a.t - b.t) };
}
async function runForward(file: string, version: string) {
  const { data: fwd, sha } = await ghRead(file);
  if (!fwd.active) return "nonaktif";
  const now = Date.now();
  const { source, candles } = await fetchHistory(fwd.config.symbol, historyStart(fwd, now));
  let external = null;
  if (fwd.rules.manual) {
    const today = new Date(now + 7 * 36e5).toISOString().slice(0, 10), openAt = Date.parse(`${today}T07:00:00+07:00`);
    external = (await ghRead("setup-c.json")).data;
    const m = await ghRead("market.json");
    if (now >= openAt && m.data.date !== today) {
      // Data chart untuk dibaca Claude pagi ini.
      const h = await fetchHistory(fwd.config.symbol, openAt - 25 * 864e5);
      const st = stepForward(fwd, h.candles, now, source, version, null).status;
      await ghWrite("market.json", buildMarket(h.candles, openAt, today, !["terbuka", "order"].includes(st), h.source), m.sha, `data chart ${today}`);
    }
  }
  let daily = null;
  if (fwd.rules.tpMode === "level" && fwd.setup?.date !== new Date(now + 7 * 36e5).toISOString().slice(0, 10))
    daily = (await fetchCandles(fwd.config.symbol, now - 200 * 864e5, SOURCES.slice(0, 1), "1d")).candles;
  const out = stepForward(fwd, candles, now, source, version, external, daily);
  // Simpan dulu baru kirim pesan. Pesan yang gagal dicoba lagi menit berikutnya.
  if (JSON.stringify(out.fwd) !== JSON.stringify(fwd)) {
    if (!out.fwd.active) for (const m of out.messages) await notifyOnce(m.key, m);
    await ghWrite(file, out.fwd, sha, `simulasi ${version}: ${out.status}`);
  }
  for (const m of out.messages) await notifyOnce(m.key, m);
  return `${out.status} (${source})`;
}

// Versi E: 4 koin, dicek 21.00 WIB. Di luar itu hanya memantau SL, cukup tiap 5 menit.
async function fetchFunding(symbol: string, start: number) {
  const r = await fetch(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${symbol}&startTime=${start}&limit=1000`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Funding ${symbol}: HTTP ${r.status}`);
  return (await r.json()).map((f: any) => ({ t: f.fundingTime, rate: +f.fundingRate }));
}
async function runE() {
  const now = Date.now();
  if (new Date(now).getUTCMinutes() % 5 !== 1) return "jeda";
  const { data: fwd, sha } = await ghRead("forward-e.json");
  if (!fwd.active) return "nonaktif";
  const data: any = {}, futures = SOURCES.slice(0, 1);
  await Promise.all(fwd.config.symbols.map(async (s: string) => {
    const k = kebutuhan(fwd, s, now);
    if (!k) return;
    const [h, funding, daily, h4] = await Promise.all([
      fetchHistory(s, k.from), fetchFunding(s, k.funding),
      k.daily ? fetchCandles(s, k.daily, futures, "1d") : null, k.h4 ? fetchCandles(s, k.h4, futures, "4h") : null,
    ]);
    data[s] = { candles: h.candles, funding, daily: daily?.candles, h4: h4?.candles };
  }));
  const out = stepE(fwd, data, now, SOURCES[0][0]);
  // Simpan dulu baru kirim pesan. Pesan yang gagal dicoba lagi di putaran berikutnya.
  if (JSON.stringify(out.fwd) !== JSON.stringify(fwd)) {
    if (!out.fwd.active) for (const m of out.messages) await notifyOnce(m.key, m);
    await ghWrite("forward-e.json", out.fwd, sha, `simulasi E: ${out.status}`);
  }
  for (const m of out.messages) await notifyOnce(m.key, m);
  return out.status;
}

async function run() {
  const { data: cfg } = await ghRead("config.json");
  const config = { ...DEFAULT_CONFIG, ...cfg };
  const { data: setup } = await ghRead("setup.json");
  if (!setup?.date || !(setup.setups || []).length) return "belum ada setup";

  const now = Date.now();
  const dayStart = Date.parse(`${setup.date}T00:00:00+07:00`);
  const { source, candles } = await fetchCandles(config.symbol, dayStart - 2 * 3600 * 1000);
  const closed = candles.filter((c: any) => c.t + CANDLE_MS <= now);
  const result: any = evaluateDay(setup, closed, config, now);
  const setupKey = `${setup.date}|${setup.updatedAt || ""}`;

  for (const e of result.events) {
    await notifyOnce(
      `${setupKey}|${e.type}:${e.setupId}:${e.t}`,
      pesanKejadian(e, setup, null, config, result.trade, `Data: ${source}`),
    );
  }
  if (result.status === "tidak_ada_trade") {
    await notifyOnce(
      `${setupKey}|no-trade`,
      pesanInfo(null, "Tidak ada trade", `Sudah lewat pukul ${setup.cutoffHourWIB ?? config.cutoffHourWIB}.00 WIB tanpa setup yang terpicu.`, "⚪"),
    );
  }

  const t = result.trade;
  if (t?.result) {
    const id = `${setup.date}-${t.setupId}`;
    const { data: journal, sha } = await ghRead("journal.json");
    if (!journal.some((j: any) => j.id === id)) {
      const kind = t.kind === "rejection" ? "rejection" : t.side === "short" ? "breakdown" : "breakout";
      journal.push({
        id, date: setup.date, side: t.side, setup: `${t.setupName} (${kind})`,
        entry: t.entry, sl: t.sl, tp: t.tp, exit: t.exit, qty: +t.qty.toFixed(4),
        result: t.result, pnlIdr: Math.round(t.pnlIdr),
        openedAt: new Date(t.filledAt).toISOString(), closedAt: new Date(t.closedAt).toISOString(),
        source: `otomatis (${source})`,
        note: t.ambiguous ? "TP dan SL di candle yang sama, dihitung SL" : "",
      });
      await ghWrite("journal.json", journal, sha, `jurnal: ${id} ${t.result}`);
    }
    await notifyOnce(
      `${setupKey}|jurnal:${id}`,
      pesanInfo(null, "Jurnal diperbarui", `${id}: ${t.result.toUpperCase()} ${fmtIdr(t.pnlIdr)}`, "📒"),
    );
  }

  // Status untuk web app, ditulis hanya kalau berubah supaya riwayat repo tidak penuh.
  const { data: old, sha } = await ghRead("state.json");
  const state = {
    setupKey, date: setup.date, status: result.status, source,
    setups: result.setups, pending: result.pending, trade: result.trade,
    events: result.events.map((e: any) => ({ ...e, text: describeEvent(e, setup) })),
  };
  const { checkedAt: _c, ...prev } = old;
  if (JSON.stringify(prev) !== JSON.stringify(state)) {
    await ghWrite("state.json", { ...state, checkedAt: new Date(now).toISOString() }, sha, `monitor: ${result.status}`);
  }
  return `${result.status} (${source})`;
}

Deno.serve(async (req: Request) => {
  const { data: s } = await db.from("app_secrets").select("value").eq("name", "cron").maybeSingle();
  if (!s || req.headers.get("x-cron-secret") !== s.value) return new Response("Ditolak", { status: 401 });
  // Contoh tampilan: kirim ulang setup versi A yang sedang berlaku, tanpa mengubah catatan apa pun.
  if (new URL(req.url).searchParams.get("test") === "pesan") {
    const { data: f } = await ghRead("forward.json"), hari = Math.round((Date.parse(f.setup.date) - Date.parse(f.start)) / 864e5) + 1;
    const m = pesanSetup(f, f.setup, hari, "A");
    await kirim({ ...m, text: `🧪 Contoh tampilan baru\n\n${m.text}` });
    return Response.json({ ok: true });
  }
  let ok = true;
  let status: string;
  try {
    if (new URL(req.url).searchParams.get("test") === "1") {
      // Tes lengkap: ambil harga, simpan ke GitHub, lalu kirim Telegram.
      const { source, candles } = await fetchCandles("ETHUSDT", Date.now() - 3600 * 1000);
      const { data: old, sha } = await ghRead("state.json");
      await ghWrite("state.json", { ...old, source, checkedAt: new Date().toISOString() }, sha, "monitor: tes dari Supabase");
      await telegram(`Tes lengkap berhasil dari Supabase. Harga ETH ${fmtUsd(candles.at(-1).c)} (${source}), simpan ke GitHub OK.`);
    }
    // Berurutan supaya penyimpanan ke GitHub tidak bertabrakan; galat satu bagian tidak menghentikan yang lain.
    const parts: [string, () => Promise<string>][] = [
      ["manual", run],
      ["versi A", () => runForward("forward.json", "A")],
      ["versi C", () => runForward("forward-c.json", "C")],
      ["versi D", () => runForward("forward-d.json", "D")],
      ["versi E", runE],
    ];
    const res: string[] = [];
    for (const [name, fn] of parts) {
      try {
        res.push(`${name}: ${await fn()}`);
      } catch (e) {
        ok = false;
        res.push(`${name}: ${(e as Error).message}`);
      }
    }
    status = res.join(" | ");
    if (!ok) console.error(status);
  } catch (e) {
    ok = false;
    status = (e as Error).message;
    console.error(status);
  }
  await db.from("heartbeat").upsert({ id: 1, ran_at: new Date().toISOString(), ok, status });
  return Response.json({ ok, status }, { status: ok ? 200 : 500 });
});
