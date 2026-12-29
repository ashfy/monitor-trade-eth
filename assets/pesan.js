// Isi notifikasi Telegram: teks (HTML Telegram) dan susunan gambar chart. Fungsi murni, tidak memengaruhi aturan trade.
// Tiap pesan = { text, chart }. chart null berarti tanpa gambar.
import { fmtNum, fmtIdr, journalStats, WIB_OFFSET_MS, CANDLE_MS } from "./engine.js";

const HOUR = 36e5, D = 24 * HOUR;
export const MAKS = 1024; // batas teks di bawah foto Telegram
export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Teks tanpa format, untuk cadangan dan menghitung panjang. */
export const polos = (s) => s.replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const b = (s) => `<b>${esc(s)}</b>`, n = (v) => b(fmtNum(v)), rb = (v) => fmtIdr(v) || "0";
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const wib = (ms) => new Date(ms + WIB_OFFSET_MS);
const tgl = (ms) => `${HARI[wib(ms).getUTCDay()]}, ${wib(ms).getUTCDate()} ${BULAN[wib(ms).getUTCMonth()]}`;
const jam = (ms) => wib(ms).toISOString().slice(11, 16).replace(":", ".");
const waktu = (ms) => `${tgl(ms)} pukul ${jam(ms)} WIB`;
const awal = (date) => Date.parse(`${date}T00:00:00+07:00`);
const koin = (s) => s.replace("USDT", "");

const LAMA = { "15m": CANDLE_MS, "1h": HOUR, "4h": 4 * HOUR };
/** Ukuran candle supaya gambar tidak terlalu padat. */
function selang(from, to) {
  const i = Object.keys(LAMA).find((k) => (to - from) / LAMA[k] <= 110) || "4h";
  return { interval: i, from: Math.floor(from / LAMA[i]) * LAMA[i] };
}
/** Hanya candle yang sudah tutup, supaya gambar sama dengan data yang dipakai aturan. */
export const candleTutup = (candles, interval, now) => candles.filter((c) => c.t + LAMA[interval] <= now);
const namaSelang = (i) => ({ "15m": "15 menit", "1h": "1 jam", "4h": "4 jam" })[i];
const kaki = (i, zona) => `Candle ${namaSelang(i)} Binance, waktu WIB. Garis putus-putus: harga terakhir.${zona ? " Biru: zona tunggu." : ""}`;

const kotakSetup = (x, entry = x.trigger) => ({
  nama: x.name,
  isi: [{ a: entry, b: x.tp, warna: "hijau" }, { a: entry, b: x.sl, warna: "merah" }, ...(x.zone ? [{ a: x.zone[0], b: x.zone[1], warna: "biru" }] : [])],
  garis: [{ p: x.tp, label: `TP ${fmtNum(x.tp)}`, warna: "hijau" }, { p: entry, label: `Entry ${fmtNum(entry)}`, warna: "biru" }, { p: x.sl, label: `SL ${fmtNum(x.sl)}`, warna: "merah" }],
});
const rasio = (x, entry = x.trigger) => `1:${fmtNum(Math.abs(x.tp - entry) / Math.abs(entry - x.sl), 1)}`;
const level = (x, entry = x.trigger) => `🎯 TP ${n(x.tp)} (${rasio(x, entry)})\n🛑 SL ${n(x.sl)}`;

export function rekap(journal, config) {
  const s = journalStats(journal, config);
  return `📊 ${b("Rekap")}: ${s.count} trade, ${s.wins} menang, ${s.losses} kalah\nP/L ${b(rb(s.totalIdr))} · saldo ${b(`${Math.round(s.balanceIdr / 1000).toLocaleString("id-ID")}rb`)}`;
}

/** Setup harian versi A, C, dan D. */
export function pesanSetup(fwd, s, day, version) {
  const x = s.setups, arah = (k) => (k.side === "short" ? "🔴" : "🟢");
  const judul = x.length ? "Setup ETH" : "Hari ini libur";
  const info = [`Tren ${fwd.rules.manual ? "" : "4 jam "}${b(s.trend)}`, ...(s.price ? [`harga ${n(s.price)}`] : [])].join(" · ") +
    (fwd.rules.minAdx ? `\nKekuatan tren (ADX) ${b(fmtNum(s.adx, 1))}, batas ${fwd.rules.minAdx}` : "");
  const isi = x.map((k) => {
    const tutup = `candle 15 menit tutup di ${k.side === "short" ? "bawah" : "atas"} ${n(k.trigger)}`;
    const masuk = k.zone ? `Tunggu harga ke zona ${fmtNum(k.zone[0])}–${fmtNum(k.zone[1])}, lalu ${tutup}` : `Masuk kalau ${tutup}`;
    const target = k.target ? `\nTP dari ${esc(k.target)}${k.level ? ` ${fmtNum(k.level)}` : ""}` : "";
    return `${arah(k)} ${b(k.name)}\n${masuk}\n${level(k)}${target}`;
  });
  for (const k of s.skipped || []) isi.push(`⚪ ${b(k.name)} dilewati\n${esc(k.reason[0].toUpperCase() + k.reason.slice(1))}${k.level ? ` (${fmtNum(k.level)})` : ""}`);
  if (!x.length && !(s.skipped || []).length && !fwd.rules.manual)
    isi.push(s.sideways ? "Pasar sedang menyamping, jadi tidak ada setup." : "Tren belum jelas, jadi tidak ada setup.");
  if (x.length) isi.push("<i>Simulasi, tidak perlu pasang order.</i>");
  const depan = `${x.length ? "📋" : "😴"} ${b(`Versi ${version} · ${judul}`)}\n${tgl(awal(s.date))} · hari ${day} dari ${fwd.days}\n\n${info}\n\n`;
  let text = depan + isi.join("\n\n");
  if (fwd.rules.manual && s.reason) {
    // Alasan versi C bisa panjang. Dipotong secukupnya supaya muat di bawah gambar.
    const sisa = MAKS - 10 - polos(text).length;
    const r = s.reason.length <= sisa ? s.reason : s.reason.slice(0, Math.max(0, sisa - 1)).replace(/\s+\S*$/, "") + "…";
    text = `${depan}${isi.length ? `${isi.slice(0, -1).join("\n\n")}\n\n` : ""}💬 ${esc(r)}${isi.length ? `\n\n${isi[isi.length - 1]}` : ""}`;
  }
  const at = Date.parse(s.updatedAt), k = selang(at - (x.length ? 1.5 : 4) * D, at);
  if (x.length) Object.assign(k, { interval: "1h", from: Math.floor((at - 2 * D) / HOUR) * HOUR });
  return {
    text,
    chart: {
      judul: `Versi ${version}: ${x.length ? "setup" : "libur,"} ETH ${tgl(awal(s.date)).split(", ")[1]}`,
      sub: `Tren ${s.trend}${s.adx != null ? `, ADX ${fmtNum(s.adx, 1)}` : ""} · simulasi, bukan order sungguhan`,
      kaki: kaki(k.interval, x.some((q) => q.zone)), panel: [{ symbol: fwd.config.symbol, ...k, kotak: x.map((q) => kotakSetup(q)) }],
    },
  };
}

/** Kejadian pada setup: terpicu, terisi, batal, dilewati, TP, SL. version null = setup manual (order sungguhan). */
export function pesanKejadian(e, doc, version, config, trade = null, catatan = "") {
  const s = doc.setups.find((x) => x.id === e.setupId), sim = version != null, nama = sim ? `Versi ${version}` : "Setup manual";
  const entry = ["tp", "sl", "terisi"].includes(e.type) && trade ? trade.entry : (e.price ?? s.trigger);
  const [ikon, kepala, isi] = {
    zona: ["👀", "Harga masuk zona", `Harga menyentuh ${n(e.price)}. Tunggu candle 15 menit tutup di ${s.side === "short" ? "bawah" : "atas"} ${n(s.trigger)}.`],
    konfirmasi: ["🔔", "Setup terpicu", `${sim ? "Order simulasi" : `Pasang limit ${s.side === "short" ? "sell" : "buy"}`} di ${n(entry)}\n${level(s, entry)}\nUkuran ${fmtNum(e.qty || 0, 3)} ETH`],
    terisi: ["🚀", "Posisi terbuka", `Masuk di ${n(entry)}\n${level(s, entry)}`],
    batal: ["⚪", "Order dibatalkan", `Limit ${n(entry)} tidak terisi dalam ${config.fillWindowCandles * 15} menit.`],
    dilewati: ["⚪", "Setup dilewati", `Terpicu di ${n(entry)}, tapi ${esc(e.reason)} (1:${fmtNum(e.rr || 0, 2)}).`],
    tp: ["✅", `TP kena, ${rb(e.pnlIdr)}`, `Masuk ${n(entry)}\nKeluar ${n(e.price)}`],
    sl: ["❌", `SL kena, ${rb(e.pnlIdr)}`, `Masuk ${n(entry)}\nKeluar ${n(e.price)}${e.ambiguous ? "\nTP dan SL tersentuh di candle yang sama, dihitung SL." : ""}`],
  }[e.type] || ["ℹ️", e.type, ""];
  const selesai = ["tp", "sl"].includes(e.type);
  const buka = trade && ["terisi", "tp", "sl"].includes(e.type) ? trade.filledAt : null;
  const k = selang(Math.min(awal(doc.date), (buka ?? e.t) - 8 * HOUR), e.t + CANDLE_MS);
  const tanda = [...(buka != null ? [{ t: buka, p: entry, label: "Masuk", warna: "biru" }] : []), ...(selesai ? [{ t: e.t, p: e.price, label: e.type.toUpperCase(), warna: e.type === "tp" ? "hijau" : "merah" }] : [])];
  return {
    text: `${ikon} ${b(`${nama} · ${kepala}`)}\n${esc(s.name)} ETH · ${waktu(e.t)}\n\n${isi}${catatan ? `\n\n${catatan}` : ""}${sim && !selesai ? "\n\n<i>Simulasi, tidak perlu pasang order.</i>" : ""}`,
    chart: {
      judul: `${nama}: ${kepala}`, sub: `${s.name} ETH · ${waktu(e.t)}${sim ? " · simulasi" : ""}`, kaki: kaki(k.interval, s.zone),
      panel: [{ symbol: config.symbol, ...k, kotak: [kotakSetup(s, entry)], tanda }],
    },
  };
}

/** Pesan singkat tanpa gambar. */
export const pesanInfo = (version, kepala, isi, ikon = "ℹ️") => ({ text: `${ikon} ${b(`${version ? `Versi ${version}` : "Setup manual"} · ${kepala}`)}\n${isi}`, chart: null });

/** Hasil cek harian versi E. baris = [{ symbol, aksi: "buka"|"tetap"|"libur", side, entry, sl, pnl, alasan, berbalik }] */
export function pesanCekE({ at, hari, days, baris }) {
  const isi = baris.map((r) => {
    const k = b(koin(r.symbol)), balik = r.berbalik ? "Tren berbalik, posisi lama ditutup\n" : "", i = r.side === "short" ? "🔴" : "🟢";
    if (r.aksi === "libur") return `⚪ ${k} · libur\n${balik}${esc(r.alasan[0].toUpperCase() + r.alasan.slice(1))}`;
    if (r.aksi === "tetap") return `${i} ${k} · tetap ${r.side} (${b(rb(r.pnl))})\n🛑 SL sekarang ${n(r.sl)}`;
    return `${i} ${k} · buka ${r.side}\n${balik}Masuk ${n(r.entry)}\n🛑 SL ${n(r.sl)}`;
  });
  const from = Math.floor((at - 9 * D) / (4 * HOUR)) * 4 * HOUR;
  return {
    text: `🌙 ${b("Versi E · Cek 21.00")}\n${tgl(at)} · hari ${Math.min(hari, days)} dari ${days}\n\n${isi.join("\n\n")}\n\n<i>Simulasi, tidak perlu pasang order.</i>`,
    chart: {
      judul: `Versi E: cek 21.00, ${tgl(at).split(", ")[1]}`, sub: "Ikut tren harian, tanpa TP, SL mengikuti harga · simulasi", kaki: kaki("4h"),
      panel: baris.map((r) => ({
        symbol: r.symbol, interval: "4h", from, judul: `${koin(r.symbol)} · ${r.aksi === "libur" ? "libur" : `${r.aksi} ${r.side}`}`,
        kotak: r.aksi === "libur" ? [] : [kotakE(r.entry, r.sl, r.side, "SL")],
      })),
    },
  };
}
// Hijau kalau garis kedua sudah di sisi untung dari harga masuk, merah kalau belum.
function kotakE(entry, p, side, nama) {
  const warna = (side === "short" ? p < entry : p > entry) ? "hijau" : "merah";
  return { isi: [{ a: entry, b: p, warna }], garis: [{ p: entry, label: `Entry ${ringkas(entry)}`, warna: "biru" }, { p, label: `${nama} ${ringkas(p)}`, warna }] };
}
const ringkas = (v) => fmtNum(v, v >= 10000 ? 0 : v >= 1000 ? 1 : 2);

/** Posisi versi E ditutup. j = catatan jurnal. */
export function pesanTutupE(j, catatan) {
  const [t0, t1] = [Date.parse(j.openedAt), Date.parse(j.closedAt)], nama = koin(j.setup.split(" ")[0]), sl = j.result === "sl";
  const k = selang(t0 - Math.max(12 * HOUR, (t1 - t0) / 3), t1 + CANDLE_MS), untung = j.pnlIdr > 0, kepala = `${nama} ditutup, ${rb(j.pnlIdr)}`;
  return {
    text: `${untung ? "✅" : "❌"} ${b(`Versi E · ${kepala}`)}\n${j.side === "short" ? "Short" : "Long"} ${nama} · ${waktu(t1)}\n\nMasuk ${n(j.entry)}\nKeluar ${n(j.exit)}\n${sl ? "SL kena." : "Tren harian berbalik."}\n\n${catatan}`,
    chart: {
      judul: `Versi E: ${kepala}`, sub: `${j.side === "short" ? "Short" : "Long"} · ${sl ? "SL kena" : "tren berbalik"} · ${waktu(t1)} · simulasi`, kaki: kaki(k.interval),
      panel: [{ symbol: `${nama}USDT`, ...k, kotak: [{ nama: `${nama} ${j.side}`, ...kotakE(j.entry, j.exit, j.side, "Keluar") }], tanda: [{ t: t0, p: j.entry, label: "Masuk", warna: "biru" }, { t: t1, p: j.exit, label: "Keluar", warna: untung ? "hijau" : "merah" }] }],
    },
  };
}
