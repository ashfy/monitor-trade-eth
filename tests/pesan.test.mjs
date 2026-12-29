import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { pesanSetup, pesanKejadian, pesanCekE, pesanTutupE, polos, esc, rekap, MAKS } from "../assets/pesan.js";
import { gambar } from "../assets/gambar.js";

const baca = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const A = baca("forward.json"), C = baca("forward-c.json"), T = Date.parse("2026-12-29T00:00:00Z");
const s = (x) => ({ date: "2026-12-29", trend: "naik", price: 1573.85, adx: 20.7, updatedAt: "2026-12-29T00:00:05Z", ...x });
const zona = { id: "A", name: "Long rejection", side: "long", kind: "rejection", zone: [1511.58, 1526.96], trigger: 1526.96, sl: 1488.52, tp: 1592.3 };
const tembus = { id: "B", name: "Short breakdown", side: "short", kind: "breakout", trigger: 1500, sl: 1540, tp: 1430 };
const deret = (p) => Array.from({ length: 60 }, (_, i) => ({ t: p.from + i * 9e5, o: 1550 + i, c: 1552 + i, h: 1556 + i, l: 1547 + i }));

async function periksa(m) {
  assert.ok(!/undefined|NaN|null/.test(m.text), m.text);
  assert.ok(polos(m.text).length <= MAKS, `panjang ${polos(m.text).length}`);
  const tag = [...m.text.matchAll(/<(\/?)([a-z]+)>/g)], buka = [];
  for (const [, tutup, nama] of tag) tutup ? assert.equal(buka.pop(), nama) : buka.push(nama);
  assert.equal(buka.length, 0, "tag HTML harus ditutup");
  const png = Buffer.from(await gambar(m.chart, m.chart.panel.map(deret)));
  assert.equal(png.toString("latin1", 1, 4), "PNG");
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20), n = png.readUInt32BE(33);
  assert.equal(inflateSync(png.subarray(41, 41 + n)).length, (w * 3 + 1) * h);
}

test("setup harian: teks sah, muat di bawah gambar, dan PNG bisa dibuat", async () => {
  await periksa(pesanSetup(A, s({ setups: [zona, tembus] }), 1, "A"));
  await periksa(pesanSetup(A, s({ setups: [] }), 1, "A"));
  await periksa(pesanSetup(A, s({ setups: [tembus], skipped: [{ id: "A", name: "Long rejection", reason: "target terlalu jauh" }] }), 1, "A"));
});
test("alasan versi C yang panjang dipotong, dan karakter khusus aman", async () => {
  const m = pesanSetup(C, s({ setups: [{ ...zona, name: "Long <b> & uji nama yang sangat panjang 123" }, tembus], reason: "a<b & ".repeat(116) }), 30, "C");
  await periksa(m);
  assert.match(m.text, /…/);
  assert.match(m.text, /tidak perlu pasang order/);
  assert.equal(polos(esc("a<b & c>d &lt;")), "a<b & c>d &lt;");
});
test("semua kejadian trade", async () => {
  const doc = s({ setups: [zona, tembus] }), trade = { entry: 1528, filledAt: T + 36e5 };
  for (const type of ["zona", "konfirmasi", "terisi", "batal", "dilewati", "tp", "sl"]) for (const v of ["A", null]) {
    const e = { type, setupId: "A", t: T + 72e5, price: 1528, qty: 0.08, rr: 1.65, reason: "rasio kurang", ...(["tp", "sl"].includes(type) ? { pnlIdr: 81000 } : {}) };
    await periksa(pesanKejadian(e, doc, v, A.config, trade, rekap([], A.config)));
  }
});
test("cek versi E dan penutupan posisi", async () => {
  await periksa(pesanCekE({ at: T, hari: 1, days: 30, baris: [
    { symbol: "ETHUSDT", aksi: "buka", side: "long", entry: 1574, sl: 1452, berbalik: true },
    { symbol: "BTCUSDT", aksi: "tetap", side: "short", entry: 1600, sl: 1580, pnl: 18400 },
    { symbol: "BNBUSDT", aksi: "libur", alasan: "tren belum cukup kuat (ADX 18,2)" },
    { symbol: "SOLUSDT", aksi: "libur", alasan: "modal simulasi habis", berbalik: true }] }));
  await periksa(pesanTutupE({ setup: "ETH ikut tren", side: "short", entry: 1600, exit: 1560, result: "tren", pnlIdr: 9000, openedAt: new Date(T - 2 * 864e5).toISOString(), closedAt: new Date(T).toISOString() }, "x"));
});
