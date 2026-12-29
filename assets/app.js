import * as E from "./engine.js?v=6";
import { maju, hasil, koin } from "./versie.js?v=6";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---------- Penyimpanan lokal ----------
const LS = {
  get(k, d) {
    try {
      const v = localStorage.getItem("mte:" + k);
      return v ? JSON.parse(v) : d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem("mte:" + k, JSON.stringify(v));
    } catch {}
  },
};

function defaultConn() {
  // Di GitHub Pages: ashfy.github.io/monitor-trade-eth/ -> owner=ashfy, repo=monitor-trade-eth
  const m = location.hostname.match(/^([^.]+)\.github\.io$/);
  const repo = location.pathname.split("/").filter(Boolean)[0];
  return { owner: m ? m[1] : "", repo: m && repo ? repo : "", branch: "main", token: "" };
}
let conn = { ...defaultConn(), ...LS.get("conn", {}) };

// ---------- GitHub ----------
const b64e = (s) => btoa(unescape(encodeURIComponent(s)));
const b64d = (s) => decodeURIComponent(escape(atob(s.replace(/\n/g, ""))));

async function siteGet(path) {
  const r = await fetch(`./${path}?_=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return { data: await r.json(), sha: null };
}
// API GitHub tanpa token dibatasi 60 permintaan per jam, jadi baca salinan di situs ini (tertinggal ±1 menit).
// Dengan token, API dipakai lebih dulu dan salinan situs menjadi cadangan.
async function readData(path) {
  const d = defaultConn(), same = !conn.owner || !conn.repo || (conn.owner === d.owner && conn.repo === d.repo && (conn.branch || "main") === "main");
  if (!same) return ghGet(path);
  if (!conn.token || !conn.owner || !conn.repo) return siteGet(path);
  return ghGet(path).catch(() => siteGet(path));
}
async function ghGet(path) {
  const headers = { Accept: "application/vnd.github+json" };
  if (conn.token) headers.Authorization = `Bearer ${conn.token}`;
  const r = await fetch(`https://api.github.com/repos/${conn.owner}/${conn.repo}/contents/${path}?ref=${conn.branch || "main"}&_=${Date.now()}`, { headers, cache: "no-store" });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  const j = await r.json();
  return { data: JSON.parse(b64d(j.content)), sha: j.sha };
}

async function ghPut(path, obj, message) {
  if (!conn.owner || !conn.repo || !conn.token) throw new Error("Isi pemilik, repo, dan token di tab Atur dulu.");
  let sha;
  try {
    sha = (await ghGet(path)).sha;
  } catch {}
  const r = await fetch(`https://api.github.com/repos/${conn.owner}/${conn.repo}/contents/${path}`, {
    method: "PUT",
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${conn.token}` },
    body: JSON.stringify({ message, content: b64e(JSON.stringify(obj, null, 2) + "\n"), sha, branch: conn.branch || "main" }),
  });
  if (!r.ok) throw new Error(`Gagal menyimpan (HTTP ${r.status}): ${(await r.json().catch(() => ({}))).message || ""}`);
}

// ---------- Data pasar ----------
const SOURCES = [
  { name: "Binance Futures", url: (i, l, s) => `https://fapi.binance.com/fapi/v1/klines?symbol=${s}&interval=${i}&limit=${l}` },
  { name: "Binance Spot", url: (i, l, s) => `https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=${i}&limit=${l}` },
];
let sourceIdx = 0;
async function klines(interval, limit, endTime, symbol) {
  let err;
  for (let k = 0; k < SOURCES.length; k++) {
    const idx = (sourceIdx + k) % SOURCES.length;
    try {
      const r = await fetch(SOURCES[idx].url(interval, limit, symbol || app.config.symbol || "ETHUSDT") + (endTime ? `&endTime=${endTime}` : ""));
      if (!r.ok) throw new Error("HTTP " + r.status);
      const rows = await r.json();
      sourceIdx = idx;
      return rows.map((x) => ({ t: x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4] }));
    } catch (e) {
      err = e;
    }
  }
  throw err;
}

// Candle 15M sejak `from`. Satu permintaan maksimal 1000 candle (±10 hari); posisi yang lebih lama perlu candle tambahan.
let older = [];
async function klines15(from, limit) {
  const rows = await klines("15m", Math.min(1000, limit));
  if (limit <= 1000) return rows;
  // `older` disimpan supaya tidak diunduh ulang tiap 15 detik.
  if (older.length && older.at(-1).t < rows[0].t - E.CANDLE_MS) older = [];
  let start = older[0]?.t ?? rows[0].t;
  while (start > from) {
    const page = await klines("15m", 1000, start - 1);
    if (!page.length) break;
    older = page.concat(older);
    start = page[0].t;
  }
  return older.filter((c) => c.t < rows[0].t).concat(rows);
}

// ---------- State aplikasi ----------
const app = {
  config: { ...E.DEFAULT_CONFIG },
  setup: null,
  previewSetup: null,
  journal: [],
  forward: null,
  forwardC: null,
  forwardD: null,
  forwardE: null,
  liveE: {}, // posisi versi E yang dihitung sampai candle terakhir
  simView: "a", // versi simulasi yang ditampilkan
  journalView: "a",
  server: {},
  failed: [], // file data yang gagal dimuat pada percobaan terakhir
  c15: [],
  chartCandles: [],
  tf: "15m",
  result: null,
  lineFilter: "semua",
};
// Setup manual hari ini diutamakan; selain itu tampilkan setup simulasi otomatis.
const activeSetup = () => {
  if (app.previewSetup) return app.previewSetup;
  if (app.setup?.setups?.length && app.setup.date >= todayWIB()) return app.setup;
  if (app.simView === "e") return { date: todayWIB(), auto: true, versiE: true, setups: [] };
  return simNow()?.setup || app.setup;
};
const simNow = () => ({ a: app.forward, c: app.forwardC, d: app.forwardD, e: app.forwardE })[app.simView];
// Versi ini belum punya data sama sekali karena gagal dimuat (bukan karena belum ada setup).
const simGagal = () => !simNow() && app.failed.includes(app.simView === "a" ? "forward" : `forward-${app.simView}`);
const GAGAL = "Data setup gagal dimuat, jadi posisi dan setup belum bisa ditampilkan. App mencoba lagi tiap 2 menit.";
const journalNow = () => (app.journalView === "manual" ? app.journal : simNow()?.journal || []);

// ---------- Chart ----------
let chart, series, priceLines = [];
function initChart() {
  const el = $("#chart");
  if (!window.LightweightCharts) {
    el.innerHTML = '<p class="muted small">Library chart gagal dimuat. Cek koneksi internet.</p>';
    return;
  }
  chart = LightweightCharts.createChart(el, {
    autoSize: true,
    layout: { background: { color: "transparent" }, textColor: "#8a94a3", fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
    grid: { vertLines: { color: "#1c222b" }, horzLines: { color: "#1c222b" } },
    rightPriceScale: { borderColor: "#262d38" },
    timeScale: { borderColor: "#262d38", timeVisible: true, secondsVisible: false },
    crosshair: { mode: 0 },
    localization: { priceFormatter: (p) => p.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
  });
  series = chart.addCandlestickSeries({
    upColor: "#26a69a", downColor: "#ef5350", borderVisible: false, wickUpColor: "#26a69a", wickDownColor: "#ef5350",
  });
}
const toChartTime = (ms) => Math.floor((ms + E.WIB_OFFSET_MS) / 1000); // tampilkan jam WIB

function drawChart(fit = false) {
  if (!series) return;
  series.setData(app.chartCandles.map((c) => ({ time: toChartTime(c.t), open: c.o, high: c.h, low: c.l, close: c.c })));
  priceLines.forEach((p) => series.removePriceLine(p));
  priceLines = [];
  const doc = activeSetup();
  const r = app.result;
  const add = (price, color, style, title, width = 1) =>
    priceLines.push(series.createPriceLine({ price, color, lineStyle: style, lineWidth: width, axisLabelVisible: true, title }));
  if (doc) {
    const tradeId = r?.trade?.setupId || r?.pending?.setupId;
    for (const s of doc.setups || []) {
      if (tradeId && s.id !== tradeId) continue;
      if (!tradeId && app.lineFilter !== "semua" && app.lineFilter !== s.id) continue;
      if (s.kind === "rejection" && s.zone) {
        add(s.zone[0], "#e0a526", 1, `${s.id} zona`);
        add(s.zone[1], "#e0a526", 1, "");
      }
      add(s.trigger, "#8a94a3", 2, `${s.id} trigger`);
      add(s.sl, "#ef5350", 2, `${s.id} SL`);
      add(s.tp, "#26a69a", 2, `${s.id} TP`);
    }
    const entry = r?.trade?.entry ?? r?.pending?.entry;
    if (entry) add(entry, "#4c8dff", 0, "Entry", 2);
    const pe = doc.versiE && (app.liveE.ETHUSDT || app.forwardE?.positions.find((p) => p.symbol === "ETHUSDT"));
    if (pe) {
      add(pe.entry, "#4c8dff", 0, "Entry", 2);
      add(pe.stop, "#ef5350", 2, "SL");
    }
  }
  // Penanda kejadian
  const step = { "15m": 900, "1h": 3600, "4h": 14400 }[app.tf];
  const marks = (r?.events || [])
    .filter((e) => ["konfirmasi", "terisi", "tp", "sl", "batal"].includes(e.type))
    .map((e) => {
      const t = toChartTime(e.type === "konfirmasi" || e.type === "batal" ? e.t - 900000 : e.t);
      const s = (doc?.setups || []).find((x) => x.id === e.setupId);
      const short = s?.side === "short";
      const look = {
        konfirmasi: { color: "#e0a526", text: `${e.setupId} trigger`, shape: "circle" },
        terisi: { color: "#4c8dff", text: "Entry", shape: short ? "arrowDown" : "arrowUp" },
        tp: { color: "#26a69a", text: "TP", shape: "circle" },
        sl: { color: "#ef5350", text: "SL", shape: "circle" },
        batal: { color: "#8a94a3", text: "Batal", shape: "square" },
      }[e.type];
      return { time: Math.floor((t - E.WIB_OFFSET_MS / 1000) / step) * step + E.WIB_OFFSET_MS / 1000, position: short ? "aboveBar" : "belowBar", ...look };
    })
    .sort((a, b) => a.time - b.time);
  series.setMarkers(marks);
  if (fit) chart.timeScale().fitContent();
}

// ---------- Versi E: posisi 4 koin ----------
async function refreshE() {
  const live = {};
  await Promise.all((app.forwardE?.positions || []).map(async (p) => {
    try {
      const n = Math.ceil((Date.now() - p.upto) / E.CANDLE_MS) + 1;
      const rows = await klines("15m", Math.min(1000, Math.max(2, n)), 0, p.symbol);
      const until = Math.floor(Date.now() / E.CANDLE_MS) * E.CANDLE_MS;
      live[p.symbol] = { ...maju(p, rows, [], until), last: rows.at(-1).c };
    } catch (e) {
      console.warn(p.symbol, e);
    }
  }));
  app.liveE = live;
}
function renderE() {
  const f = app.forwardE, ps = f?.positions || [];
  const pill = $("#statusPill"), judul = !f?.start ? "Menunggu cek 21.00" : ps.length ? `${ps.length} posisi terbuka` : "Tidak ada posisi";
  pill.className = "pill " + (ps.length ? "terbuka" : "menunggu");
  pill.textContent = `Simulasi E · ${judul}`;
  const rows = ps.map((p) => ({ p, q: app.liveE[p.symbol] || p }));
  const total = rows.reduce((a, { p, q }) => a + hasil(q, q.exit ?? q.last ?? p.entry, f.config), 0);
  $("#statusCard").innerHTML = `<div class="status-big">${judul}</div>${ps.length ? `<p class="small muted">P/L berjalan semua koin: <b class="${total >= 0 ? "pos" : "neg"}">${E.fmtIdr(total) || "0"}</b></p>` : ""}
    <p class="small muted">ETH, BTC, BNB, dan SOL dicek sekali sehari pukul 21.00 WIB. Tanpa TP, SL mengikuti harga. Chart di atas menampilkan ETH.</p>`;
  $("#setupList").innerHTML = (f?.config.symbols || []).map((s) => {
    const r = rows.find((x) => x.p.symbol === s);
    if (!r) return `<div class="setup-item"><div><b>${koin(s)}</b><div class="lv">tidak ada posisi</div></div><span class="chip">libur</span></div>`;
    const v = hasil(r.q, r.q.exit ?? r.q.last ?? r.p.entry, f.config);
    return `<div class="setup-item"><div><b>${koin(s)}</b> <span class="muted small">${r.p.side}</span>
      <div class="lv">entry ${E.fmtNum(r.p.entry)} · SL ${E.fmtNum(r.q.stop)}${r.q.last ? ` · harga ${E.fmtNum(r.q.last)}` : ""}</div></div>
      <span class="chip ${r.q.exit !== undefined ? "sl" : "terbuka"}">${r.q.exit !== undefined ? "SL kena" : E.fmtIdr(v) || "0"}</span></div>`;
  }).join("");
  $("#timeline").innerHTML = f?.lastText ? f.lastText.split("\n").slice(0, 5).map((x) => `<li>${esc(x.replace("[SIMULASI versi E] ", ""))}</li>`).join("") : `<li>Belum ada kejadian.</li>`;
  $("#serverInfo").textContent = "P/L berjalan dihitung di browser ini, tanpa funding sejak cek terakhir. Catatan resmi ada di tab Jurnal.";
  $("#lineSeg").innerHTML = "";
}

// ---------- Evaluasi & tampilan Pantau ----------
const STATUS_TEXT = {
  menunggu: "Menunggu trigger",
  order: "Order limit aktif",
  terbuka: "Posisi terbuka",
  tp: "Kena TP",
  sl: "Kena SL",
  tidak_ada_trade: "Tidak ada trade",
  kosong: "Belum ada setup",
};
const PHASE_TEXT = {
  menunggu: "menunggu",
  zona_tersentuh: "zona tersentuh",
  order: "order limit",
  terbuka: "posisi terbuka",
  tp: "kena TP",
  sl: "kena SL",
  batal: "batal, tidak terisi",
  dilewati: "dilewati, rasio",
  kedaluwarsa: "lewat batas waktu",
  tidak_dipakai: "tidak dipakai",
};

function evaluate() {
  const doc = activeSetup();
  if (!doc || !(doc.setups || []).length) {
    app.result = null;
    return;
  }
  const now = Date.now();
  const closed = app.c15.filter((c) => c.t + E.CANDLE_MS <= now);
  app.result = E.evaluateDay(doc, closed, app.config, now);
}

function renderGagal() {
  const pill = $("#statusPill");
  pill.className = "pill sl";
  pill.textContent = "Data gagal dimuat";
  $("#statusCard").innerHTML = `<div class="status-big">Data gagal dimuat</div><p class="small muted">${GAGAL}</p>`;
  $("#setupList").innerHTML = `<p class="muted small">Setup belum termuat.</p>`;
  $("#timeline").innerHTML = `<li>Kejadian belum termuat.</li>`;
  $("#serverInfo").textContent = $("#lineSeg").innerHTML = "";
}

function renderPantau() {
  const doc = activeSetup();
  if (!app.previewSetup && simGagal()) return renderGagal();
  if (doc?.versiE) return renderE();
  const r = app.result;
  const last = app.c15.at(-1)?.c;
  const status = r ? r.status : "kosong";
  const pill = $("#statusPill");
  pill.className = "pill " + status;
  pill.textContent = (app.previewSetup ? "Pratinjau · " : doc?.auto ? `Simulasi ${app.simView.toUpperCase()} · ` : "") + STATUS_TEXT[status];

  // Kartu status
  let html = `<div class="status-big">${STATUS_TEXT[status]}</div>`;
  if (!doc || !(doc.setups || []).length) {
    html += `<p class="muted small">${doc?.auto ? (doc.reason ? "Versi C memilih libur hari ini." : doc.sideways ? `Pasar menyamping, versi ${app.simView.toUpperCase()} libur hari ini.` : doc.skipped ? "Versi D libur: target ke support/resistance harian tidak layak." : "Simulasi hari ini tanpa setup karena tren tidak jelas.") : "Isi setup di tab Setup, atau tunggu setup simulasi pukul 07.00 WIB."}</p>`;
  } else if (r?.trade) {
    const t = r.trade;
    let live = t.pnlIdr;
    if (!t.result && last) live = E.pnl({ side: t.side, entry: t.entry, exit: last, qty: t.qty }, app.config).netIdr;
    html += `<p class="small muted">Setup ${esc(t.setupId)} · ${t.side === "short" ? "Short" : "Long"} · terisi ${E.fmtWIB(t.filledAt, true)} WIB</p>
      <div class="kv">
        <div><span>Entry</span><b>${E.fmtUsd(t.entry)}</b></div>
        <div><span>SL / TP</span><b>${E.fmtNum(t.sl)} / ${E.fmtNum(t.tp)}</b></div>
        <div><span>Ukuran</span><b>${E.fmtNum(t.qty, 3)} ETH</b></div>
        <div><span>${t.result ? "P/L bersih" : "P/L berjalan"}</span><b class="${live >= 0 ? "pos" : "neg"}">${E.fmtIdr(live)}</b></div>
      </div>`;
    if (!t.result && last) {
      const toSL = Math.abs(t.sl - last), toTP = Math.abs(last - t.tp);
      html += `<p class="small muted">Jarak ke SL ${E.fmtUsd(toSL)}, ke TP ${E.fmtUsd(toTP)}. Jangan geser SL atau TP.</p>`;
    }
  } else if (r?.pending) {
    const s = doc.setups.find((x) => x.id === r.pending.setupId);
    const sz = E.sizing({ side: s.side, entry: r.pending.entry, sl: s.sl, tp: s.tp }, app.config);
    html += `<p class="small">${doc.auto ? "Simulasi, tidak perlu pasang order:" : "Pasang"} <b>limit ${s.side === "short" ? "sell" : "buy"}</b>${doc.auto ? "." : " sekarang di Binance."} Batal otomatis kalau ${app.config.fillWindowCandles * 15} menit tidak terisi.</p>
      <div class="kv">
        <div><span>Limit</span><b>${E.fmtUsd(r.pending.entry)}</b></div>
        <div><span>SL / TP</span><b>${E.fmtNum(s.sl)} / ${E.fmtNum(s.tp)}</b></div>
        <div><span>Ukuran</span><b>${E.fmtNum(sz.qty, 3)} ETH</b></div>
        <div><span>Margin ${app.config.leverage}x</span><b>${E.fmtUsd(sz.margin)}</b></div>
      </div>`;
  } else if (status === "menunggu") {
    html += `<p class="small muted">Belum ada candle konfirmasi. App akan memberi tahu begitu trigger terpenuhi.</p>`;
  }
  $("#statusCard").innerHTML = html;

  // Daftar setup
  $("#setupList").innerHTML = (doc?.setups || []).length
    ? doc.setups
        .map((s) => {
          const ph = r?.setups.find((x) => x.id === s.id)?.phase || "menunggu";
          const kind = s.kind === "rejection" ? "rejection" : s.side === "short" ? "breakdown" : "breakout";
          const zone = s.kind === "rejection" ? `zona ${E.fmtNum(s.zone[0], 0)}–${E.fmtNum(s.zone[1], 0)} · ` : "";
          const sz = E.sizing({ side: s.side, entry: s.trigger, sl: s.sl, tp: s.tp }, app.config);
          return `<div class="setup-item"><div><b>${esc(s.id)}. ${esc(s.name)}</b> <span class="muted small">${s.side} ${kind}</span>
            <div class="lv">${zone}trigger ${E.fmtNum(s.trigger)} · SL ${E.fmtNum(s.sl)} · TP ${E.fmtNum(s.tp)} · ≈1:${E.fmtNum(sz.rr, 1)}${s.target ? ` · ${esc(s.target)}` : ""}</div></div>
            <span class="chip ${ph}">${PHASE_TEXT[ph] || ph}</span></div>`;
        })
        .join("")
    : `<p class="muted small">Belum ada setup untuk ${esc(doc?.date || "hari ini")}.</p>`;
  for (const s of doc?.skipped || []) $("#setupList").insertAdjacentHTML("beforeend", `<p class="small muted">${esc(s.id)}. ${esc(s.name)} dilewati: ${esc(s.reason)}${s.level ? ` (${E.fmtNum(s.level)})` : ""}.</p>`);
  if (doc?.note) $("#setupList").insertAdjacentHTML("beforeend", `<p class="small muted">${esc(doc.note)}</p>`);

  // Kejadian
  const evs = r?.events || [];
  $("#timeline").innerHTML = evs.length
    ? evs.map((e) => `<li class="${e.type}"><time>${E.fmtWIB(e.t)}</time>${esc(doc.auto ? E.describeEvent(e, doc).replace("Pasang limit", "Limit simulasi") : E.describeEvent(e, doc))}</li>`).join("")
    : `<li>Belum ada kejadian.</li>`;
  const sv = app.server;
  $("#serverInfo").textContent = sv?.checkedAt
    ? `Monitor server terakhir mencatat perubahan ${E.fmtWIB(Date.parse(sv.checkedAt), true)} WIB (data ${sv.source}).`
    : "Monitor server belum mencatat apa pun untuk setup ini.";
  if (doc?.auto) $("#serverInfo").textContent = "Dihitung ulang di browser ini. Catatan resmi simulasi ada di tab Jurnal.";

  // Pilihan garis
  const ids = (doc?.setups || []).map((s) => s.id);
  $("#lineSeg").innerHTML = ids.length > 1
    ? ["semua", ...ids].map((id) => `<button data-line="${id}" class="${app.lineFilter === id ? "on" : ""}">${id === "semua" ? "Semua" : id}</button>`).join("")
    : "";
}

function renderPrice() {
  const last = app.c15.at(-1);
  if (!last) return;
  const el = $("#price");
  const prev = +el.dataset.v || last.c;
  el.textContent = E.fmtNum(last.c);
  el.className = "price mono " + (last.c > prev ? "up" : last.c < prev ? "down" : "");
  el.dataset.v = last.c;
  $("#sourceLabel").textContent = SOURCES[sourceIdx].name;
  $("#mktLabel").textContent = SOURCES[sourceIdx].name.replace("Binance ", "");
  document.title = `${E.fmtNum(last.c)} · ETH`;
}

// ---------- Siklus data ----------
async function refreshMarket(fit = false) {
  try {
    const doc = activeSetup();
    // 15M sejak 2 jam sebelum hari setup untuk mesin aturan. Setup manual lama (tanpa auto) cukup 1000 candle.
    const from = doc?.date ? E.wibDayStart(doc.date) - 2 * 3600e3 : Date.now();
    const need = Math.max(200, Math.ceil((Date.now() - from) / E.CANDLE_MS) + 2);
    app.c15 = await klines15(from, doc?.auto ? need : Math.min(1000, need));
    app.chartCandles = app.tf === "15m" ? app.c15.slice(-300) : await klines(app.tf, 300);
    if (doc?.versiE) await refreshE();
    evaluate();
    renderPrice();
    renderPantau();
    renderOpen();
    drawChart(fit);
  } catch (e) {
    $("#sourceLabel").textContent = "data pasar gagal dimuat";
    console.error(e);
  }
}

async function loadRepoData() {
  const files = ["config", "setup", "journal", "state", "forward", "forward-c", "forward-d", "forward-e"];
  const res = await Promise.allSettled(files.map((f) => readData(`data/${f}.json`)));
  const [cfg, setup, journal, state, forward, forwardC, forwardD, forwardE] = res.map((r) => (r.status === "fulfilled" ? r.value.data : null));
  if (cfg) app.config = { ...E.DEFAULT_CONFIG, ...cfg };
  if (setup) app.setup = setup;
  if (journal) app.journal = journal;
  if (state) app.server = state;
  if (forward) app.forward = forward;
  if (forwardC) app.forwardC = forwardC;
  if (forwardD) app.forwardD = forwardD;
  if (forwardE) app.forwardE = forwardE;
  const failed = res.filter((r) => r.status === "rejected");
  app.failed = files.filter((_, i) => res[i].status === "rejected");
  if (failed.length) console.warn("Gagal memuat:", failed.map((f) => f.reason.message));
}

// ---------- Form setup ----------
const blankSetup = (id) => ({ id, name: id === "A" ? "Short retest" : "Short breakdown", side: "short", kind: id === "A" ? "rejection" : "breakout", zone: ["", ""], trigger: "", sl: "", tp: "", on: true });

function todayWIB(offsetDays = 0) {
  return new Date(Date.now() + E.WIB_OFFSET_MS + offsetDays * 864e5).toISOString().slice(0, 10);
}

function fillSetupForm() {
  const doc = app.setup;
  const wibHour = new Date(Date.now() + E.WIB_OFFSET_MS).getUTCHours();
  const sameDay = doc?.date && doc.date >= todayWIB();
  $("#fDate").value = sameDay ? doc.date : todayWIB(wibHour >= (app.config.cutoffHourWIB || 23) ? 1 : 0);
  $("#fCutoff").value = doc?.cutoffHourWIB ?? app.config.cutoffHourWIB;
  $("#fNote").value = sameDay ? doc?.note || "" : "";
  const list = ["A", "B"].map((id) => {
    const s = sameDay && (doc.setups || []).find((x) => x.id === id);
    return s ? { ...blankSetup(id), ...s, zone: s.zone || ["", ""], on: true } : { ...blankSetup(id), on: id === "A" || !sameDay };
  });
  $("#setupForms").innerHTML = list.map(setupFormHtml).join("");
  list.forEach((s) => updateCalc(s.id));
}

function setupFormHtml(s) {
  return `<div class="card setup-form ${s.on ? "" : "off"}" data-id="${s.id}">
    <header><b>Setup ${s.id}</b><label class="toggle"><input type="checkbox" data-f="on" ${s.on ? "checked" : ""}/> aktif</label></header>
    <div class="fields">
      <label>Nama<input type="text" data-f="name" value="${esc(s.name)}" /></label>
      <div class="grid2">
        <label>Arah<select data-f="side"><option value="short" ${s.side === "short" ? "selected" : ""}>Short</option><option value="long" ${s.side === "long" ? "selected" : ""}>Long</option></select></label>
        <label>Jenis<select data-f="kind"><option value="rejection" ${s.kind === "rejection" ? "selected" : ""}>Rejection (sentuh zona)</option><option value="breakout" ${s.kind === "breakout" ? "selected" : ""}>Breakout / breakdown</option></select></label>
        <label class="zone">Zona bawah<input type="number" step="0.01" inputmode="decimal" data-f="z0" value="${s.zone?.[0] ?? ""}" /></label>
        <label class="zone">Zona atas<input type="number" step="0.01" inputmode="decimal" data-f="z1" value="${s.zone?.[1] ?? ""}" /></label>
        <label>Trigger (tutup candle 15M)<input type="number" step="0.01" inputmode="decimal" data-f="trigger" value="${s.trigger}" /></label>
        <label>Stop loss<input type="number" step="0.01" inputmode="decimal" data-f="sl" value="${s.sl}" /></label>
        <label>Take profit<input type="number" step="0.01" inputmode="decimal" data-f="tp" value="${s.tp}" /></label>
      </div>
      <div class="calc" data-calc></div>
    </div>
  </div>`;
}

function readSetupForm(id) {
  const el = document.querySelector(`.setup-form[data-id="${id}"]`);
  const v = (f) => el.querySelector(`[data-f="${f}"]`);
  const s = {
    id,
    name: v("name").value.trim() || `Setup ${id}`,
    side: v("side").value,
    kind: v("kind").value,
    trigger: parseFloat(v("trigger").value),
    sl: parseFloat(v("sl").value),
    tp: parseFloat(v("tp").value),
  };
  if (s.kind === "rejection") s.zone = [parseFloat(v("z0").value), parseFloat(v("z1").value)];
  return { on: v("on").checked, s };
}

function validateSetup(s) {
  const nums = [s.trigger, s.sl, s.tp, ...(s.kind === "rejection" ? s.zone : [])];
  if (nums.some((n) => !isFinite(n))) return "Lengkapi semua angka.";
  const short = s.side === "short";
  if (short ? !(s.sl > s.trigger && s.tp < s.trigger) : !(s.sl < s.trigger && s.tp > s.trigger))
    return short ? "Untuk short: SL di atas trigger, TP di bawah trigger." : "Untuk long: SL di bawah trigger, TP di atas trigger.";
  if (s.kind === "rejection") {
    const [a, b] = s.zone;
    if (!(a < b)) return "Zona bawah harus lebih kecil dari zona atas.";
    if (short && !(s.trigger <= a)) return "Short rejection: trigger di bawah zona (harga masuk zona lalu tutup kembali di bawah trigger).";
    if (!short && !(s.trigger >= b)) return "Long rejection: trigger di atas zona.";
    if (short && !(s.sl > b)) return "SL sebaiknya di atas zona.";
    if (!short && !(s.sl < a)) return "SL sebaiknya di bawah zona.";
  }
  return null;
}

function updateCalc(id) {
  const el = document.querySelector(`.setup-form[data-id="${id}"]`);
  if (!el) return;
  const { on, s } = readSetupForm(id);
  el.classList.toggle("off", !on);
  el.querySelectorAll(".zone").forEach((z) => z.classList.toggle("hidden", s.kind !== "rejection"));
  const box = el.querySelector("[data-calc]");
  const err = validateSetup(s);
  if (err) {
    box.className = "calc " + (isFinite(s.trigger) ? "err" : "");
    box.textContent = err;
    return;
  }
  const sz = E.sizing({ side: s.side, entry: s.trigger, sl: s.sl, tp: s.tp }, app.config);
  const low = sz.rr < app.config.minRR;
  box.className = "calc " + (low ? "warn" : "");
  box.innerHTML = `Bila entry di trigger: rasio 1:${E.fmtNum(sz.rr)} · ${E.fmtNum(sz.qty, 3)} ETH · margin ${E.fmtUsd(sz.margin)} (${app.config.leverage}x)<br>
    Entry sebenarnya = harga tutup candle konfirmasi; dilewati bila rasionya &lt; 1:${E.fmtNum(app.config.minRR, 1)}.${low ? "<br>Rasio di level trigger sudah di bawah minimum." : ""}`;
}

function collectSetupDoc() {
  const date = $("#fDate").value;
  if (!date) throw new Error("Isi tanggal.");
  const setups = [];
  for (const id of ["A", "B"]) {
    const { on, s } = readSetupForm(id);
    if (!on) continue;
    const err = validateSetup(s);
    if (err) throw new Error(`Setup ${id}: ${err}`);
    setups.push(s);
  }
  if (!setups.length) throw new Error("Aktifkan minimal satu setup.");
  return { date, cutoffHourWIB: parseInt($("#fCutoff").value) || app.config.cutoffHourWIB, note: $("#fNote").value.trim(), updatedAt: new Date().toISOString(), setups };
}

// ---------- Jurnal ----------
function setSim(v) {
  app.simView = v;
  document.querySelectorAll("#simSeg button").forEach((x) => x.classList.toggle("on", x.dataset.sim === v));
  evaluate();
  renderPantau();
  drawChart();
  refreshMarket(); // versi lain bisa punya posisi yang lebih lama, jadi perlu candle lebih banyak
}

function renderCompare() {
  const col = (f) => {
    const s = E.journalStats(f?.journal || [], f?.config || app.config);
    return [s.count, s.count ? Math.round(s.winRate * 100) + "%" : "–", E.fmtIdr(s.totalIdr) || "0", Math.round(s.balanceIdr / 1000) + "rb"];
  };
  const cols = [app.forward, app.forwardC, app.forwardD, app.forwardE].map(col);
  $("#compare").innerHTML = `<table class="cmp"><tr><th></th><th>A</th><th>C</th><th>D</th><th>E</th></tr>${["Trade", "Win rate", "P/L", "Saldo"]
    .map((n, i) => `<tr><td>${n}</td>${cols.map((c) => `<td>${c[i]}</td>`).join("")}</tr>`).join("")}</table>`;
}

// Posisi yang belum selesai pada versi yang sedang dilihat, dihitung di browser ini.
function openPositions() {
  if (app.journalView === "manual") return [];
  const f = simNow();
  if (app.simView === "e") return (f?.positions || []).map((p) => {
    const q = app.liveE[p.symbol] || p;
    return { nama: koin(p.symbol), side: p.side, entry: p.entry, sl: q.stop, pnl: q.last || q.exit !== undefined ? hasil(q, q.exit ?? q.last, f.config) : null };
  });
  const s = f?.setup;
  if (!s?.setups?.length || !app.c15.length || app.c15[0].t > Date.parse(s.activeFrom)) return [];
  const now = Date.now(), t = E.evaluateDay(s, app.c15.filter((c) => c.t + E.CANDLE_MS <= now), f.config, now).trade;
  if (!t || t.result) return [];
  const last = app.c15.at(-1).c;
  return [{ nama: t.setupName, side: t.side, entry: t.entry, sl: t.sl, tp: t.tp, pnl: E.pnl({ side: t.side, entry: t.entry, exit: last, qty: t.qty }, f.config).netIdr }];
}
function renderOpen() {
  const rows = openPositions();
  $("#openCard").classList.toggle("hidden", !rows.length);
  $("#openList").innerHTML = rows.map((p) => `<div class="setup-item"><div><b>${esc(p.nama)}</b> <span class="muted small">${p.side}</span>
    <div class="lv">entry ${E.fmtNum(p.entry)} · SL ${E.fmtNum(p.sl)}${p.tp ? ` · TP ${E.fmtNum(p.tp)}` : ""}</div></div>
    <span class="chip ${p.pnl == null ? "terbuka" : p.pnl >= 0 ? "tp" : "sl"}">${p.pnl == null ? "terbuka" : E.fmtIdr(p.pnl) || "0rb"}</span></div>`).join("");
}

function renderJournal() {
  renderOpen();
  renderCompare();
  const st = E.journalStats(journalNow(), app.config);
  const sim = app.journalView !== "manual", f = simNow();
  document.querySelectorAll("#jrSeg button").forEach((b) => b.classList.toggle("on", b.dataset.jr === app.journalView));
  $("#btnAddTrade").classList.toggle("hidden", sim);
  $("#jrInfo").textContent = sim ? { a: "Versi A: metode awal. ", c: "Versi C: setup disusun Claude dari membaca chart. ", d: "Versi D: entry dan SL sama dengan A, TP mengikuti support/resistance harian, dan libur saat pasar menyamping (ADX 25 ke bawah). ", e: "Versi E: ikut tren harian di ETH, BTC, BNB, dan SOL, tanpa TP. Risiko 25rb per trade, setengah dari versi lain. " }[app.simView] + (f?.start ? `Berjalan sejak ${f.start}, ${f.days} hari, modal simulasi. ${f.active ? "Berjalan otomatis." : "Selesai."}` : "Mulai saat setup pertama terbit pagi hari.") : "Trade yang dicatat dari setup manual.";
  if (sim && simGagal()) $("#jrInfo").textContent = GAGAL;
  $("#stats").innerHTML = `
    <div class="stat"><span>Saldo</span><b>${Math.round(st.balanceIdr / 1000).toLocaleString("id-ID")}rb</b></div>
    <div class="stat"><span>Total P/L</span><b class="${st.totalIdr >= 0 ? "pos" : "neg"}">${E.fmtIdr(st.totalIdr)}</b></div>
    <div class="stat"><span>Win rate</span><b>${Math.round(st.winRate * 100)}%</b></div>
    <div class="stat"><span>Menang / kalah</span><b>${st.wins} / ${st.losses}</b></div>`;
  const sorted = [...journalNow()].sort((a, b) => (a.date < b.date ? 1 : -1));
  $("#journalList").innerHTML = sorted.length
    ? sorted
        .map(
          (j) => `<div class="trade">
      <div><b>${esc(j.date)}</b> · ${j.side === "short" ? "Short" : "Long"} · ${esc(j.setup || "")}
        <div class="meta">${j.entry ? `entry ${E.fmtNum(j.entry)}` : ""}${j.exit ? ` → ${E.fmtNum(j.exit)}` : ""} · ${{ tp: "kena TP", sl: "kena SL", tren: "tren berbalik" }[j.result] || ""} · ${esc(j.source || "")}</div></div>
      <div><div class="p ${j.pnlIdr >= 0 ? "pos" : "neg"}">${E.fmtIdr(j.pnlIdr)}</div>${sim ? "" : `<button data-edit="${esc(j.id)}">ubah</button>`}</div>
      ${j.note ? `<div class="note">${esc(j.note)}</div>` : ""}</div>`
        )
        .join("")
    : `<p class="muted small">Belum ada trade.</p>`;
  renderEquity();
}

function renderEquity() {
  const rows = [...journalNow()].filter((j) => j.result).sort((a, b) => (a.date > b.date ? 1 : -1));
  if (!rows.length) return ($("#equity").innerHTML = "");
  let bal = app.config.startingBalanceIdr;
  const pts = [bal, ...rows.map((j) => (bal += j.pnlIdr || 0))];
  const W = 340, H = 120, P = 8;
  const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
  const x = (i) => P + (i * (W - 2 * P)) / (pts.length - 1 || 1);
  const y = (v) => P + ((hi - v) * (H - 2 * P)) / span;
  const path = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const base = y(app.config.startingBalanceIdr);
  $("#equity").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik saldo per trade">
    <line x1="${P}" x2="${W - P}" y1="${base}" y2="${base}" stroke="#262d38" stroke-dasharray="3 3"/>
    <path d="${path}" fill="none" stroke="#4c8dff" stroke-width="2" stroke-linejoin="round"/>
    ${pts.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="${i === 0 ? "#8a94a3" : rows[i - 1].pnlIdr >= 0 ? "#26a69a" : "#ef5350"}"/>`).join("")}
  </svg><p class="small muted">Garis putus-putus = modal awal ${Math.round(app.config.startingBalanceIdr / 1000)}rb.</p>`;
}

function openTradeForm(j) {
  $("#tradeForm").classList.remove("hidden");
  $("#tId").value = j?.id || "";
  $("#tDate").value = j?.date || todayWIB();
  $("#tSide").value = j?.side || "short";
  $("#tSetup").value = j?.setup || "";
  $("#tResult").value = j?.result || "tp";
  $("#tEntry").value = j?.entry ?? "";
  $("#tExit").value = j?.exit ?? "";
  $("#tPnl").value = j?.pnlIdr ?? "";
  $("#tNote").value = j?.note || "";
}

// ---------- Pengaturan ----------
const CFG_FIELDS = [
  ["startingBalanceIdr", "Modal awal (Rp)", 1000],
  ["riskIdr", "Risiko per trade (Rp)", 1000],
  ["idrPerUsd", "Kurs Rp per $", 1],
  ["leverage", "Leverage", 1],
  ["minRR", "Rasio minimal", 0.1],
  ["fillWindowCandles", "Jendela isi (candle 15M)", 1],
  ["cutoffHourWIB", "Batas trigger (jam WIB)", 1],
  ["feeRate", "Fee per sisi (0,0005 = 0,05%)", 0.0001],
];
function fillSettings() {
  $("#sOwner").value = conn.owner;
  $("#sRepo").value = conn.repo;
  $("#sBranch").value = conn.branch || "main";
  $("#sToken").value = conn.token;
  $("#cfgForm").innerHTML =
    CFG_FIELDS.map(([k, l, st]) => `<label>${l}<input type="number" step="${st}" data-cfg="${k}" value="${app.config[k]}" /></label>`).join("") +
    `<label>Harga entry<select data-cfg="entryMode"><option value="close" ${app.config.entryMode === "close" ? "selected" : ""}>Harga tutup candle konfirmasi</option><option value="trigger" ${app.config.entryMode === "trigger" ? "selected" : ""}>Level trigger</option></select></label>`;
}

// ---------- Event ----------
function bind() {
  $("#tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + b.dataset.view));
    if (b.dataset.view === "setup") fillSetupForm();
    if (b.dataset.view === "jurnal") renderJournal();
    if (b.dataset.view === "atur") fillSettings();
    window.scrollTo(0, 0);
  });
  $("#tfSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    app.tf = b.dataset.tf;
    document.querySelectorAll("#tfSeg button").forEach((x) => x.classList.toggle("on", x === b));
    refreshMarket(true);
  });
  $("#lineSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    app.lineFilter = b.dataset.line;
    renderPantau();
    drawChart();
  });

  $("#setupForms").addEventListener("input", (e) => {
    const f = e.target.closest(".setup-form");
    if (f) updateCalc(f.dataset.id);
  });
  $("#btnPreviewSetup").addEventListener("click", () => {
    try {
      app.previewSetup = collectSetupDoc();
      $("#saveMsg").textContent = "Pratinjau aktif di tab Pantau (belum disimpan).";
      evaluate();
      renderPantau();
      drawChart(true);
      document.querySelector('#tabs [data-view="pantau"]').click();
    } catch (err) {
      $("#saveMsg").textContent = err.message;
    }
  });
  $("#btnSaveSetup").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    try {
      const doc = collectSetupDoc();
      btn.disabled = true;
      $("#saveMsg").textContent = "Menyimpan…";
      await ghPut("data/setup.json", doc, `setup: ${doc.date} (${doc.setups.map((s) => s.id).join("+")})`);
      app.setup = doc;
      app.previewSetup = null;
      $("#saveMsg").textContent = "Tersimpan. Monitor server mulai memantau di putaran berikutnya (±5 menit).";
      await refreshMarket(true);
    } catch (err) {
      $("#saveMsg").textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  $("#simSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (app.journalView !== "manual") app.journalView = b.dataset.sim;
    setSim(b.dataset.sim);
  });
  $("#jrSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    app.journalView = b.dataset.jr;
    if (b.dataset.jr !== "manual") setSim(b.dataset.jr);
    $("#tradeForm").classList.add("hidden");
    renderJournal();
  });
  $("#btnAddTrade").addEventListener("click", () => openTradeForm(null));
  $("#btnCancelTrade").addEventListener("click", () => $("#tradeForm").classList.add("hidden"));
  $("#journalList").addEventListener("click", (e) => {
    const id = e.target.dataset?.edit;
    if (id) openTradeForm(app.journal.find((j) => j.id === id));
  });
  $("#tradeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = $("#tId").value || `${$("#tDate").value}-M${Date.now().toString(36).slice(-4)}`;
    const old = app.journal.find((j) => j.id === id) || {};
    const num = (v) => (v === "" ? null : parseFloat(v));
    const entry = {
      ...old,
      id,
      date: $("#tDate").value,
      side: $("#tSide").value,
      setup: $("#tSetup").value.trim(),
      result: $("#tResult").value,
      entry: num($("#tEntry").value),
      exit: num($("#tExit").value),
      pnlIdr: Math.round(parseFloat($("#tPnl").value) || 0),
      note: $("#tNote").value.trim(),
      source: old.source ? old.source.replace(/ · diubah$/, "") + " · diubah" : "manual",
    };
    const next = app.journal.filter((j) => j.id !== id).concat(entry);
    try {
      await ghPut("data/journal.json", next, `jurnal: ${entry.date} ${entry.result}`);
      app.journal = next;
      $("#tradeForm").classList.add("hidden");
      renderJournal();
    } catch (err) {
      alert(err.message);
    }
  });

  $("#btnSaveConn").addEventListener("click", async () => {
    conn = { owner: $("#sOwner").value.trim(), repo: $("#sRepo").value.trim(), branch: $("#sBranch").value.trim() || "main", token: $("#sToken").value.trim() };
    LS.set("conn", conn);
    $("#connMsg").textContent = "Tersimpan di browser ini. Memuat ulang data…";
    await loadRepoData();
    await refreshMarket(true);
    $("#connMsg").textContent = "Tersimpan.";
  });
  $("#btnTestConn").addEventListener("click", async () => {
    const msg = $("#connMsg");
    try {
      const o = $("#sOwner").value.trim(), r = $("#sRepo").value.trim(), t = $("#sToken").value.trim();
      const res = await fetch(`https://api.github.com/repos/${o}/${r}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
      if (!res.ok) throw new Error(`Repo tidak ditemukan atau token tidak punya akses (HTTP ${res.status}).`);
      const j = await res.json();
      const canWrite = j.permissions?.push;
      msg.textContent = `Terhubung ke ${j.full_name}. ${canWrite ? "Token bisa menyimpan." : "Token belum bisa menyimpan (butuh Contents: Read and write)."}`;
    } catch (e) {
      msg.textContent = e.message;
    }
  });
  $("#btnSaveCfg").addEventListener("click", async () => {
    const next = { ...app.config };
    document.querySelectorAll("[data-cfg]").forEach((el) => {
      next[el.dataset.cfg] = el.tagName === "SELECT" ? el.value : parseFloat(el.value);
    });
    try {
      await ghPut("data/config.json", next, "config: ubah aturan trading");
      app.config = next;
      $("#cfgMsg").textContent = "Aturan tersimpan.";
      evaluate();
      renderPantau();
    } catch (e) {
      $("#cfgMsg").textContent = e.message;
    }
  });
}

// ---------- Mulai ----------
async function start() {
  bind();
  initChart();
  await loadRepoData();
  await refreshMarket(true);
  setInterval(() => refreshMarket(false), 15000);
  setInterval(async () => {
    await loadRepoData();
    evaluate();
    renderPantau();
  }, 120000);
}
start();
