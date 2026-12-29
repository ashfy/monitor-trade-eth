// Menggambar chart candle menjadi PNG untuk notifikasi Telegram. Tanpa pustaka dan tanpa layanan luar.
// Isi gambar (panel, garis, kotak) disusun di pesan.js; di sini hanya cara menggambarnya.
import { HURUF } from "./huruf.js";
import { WIB_OFFSET_MS } from "./engine.js";

const W = 1080, D = 864e5, HOUR = 36e5;
const WARNA = {
  latar: [255, 255, 255], teks: [26, 26, 26], redup: [110, 110, 110], garis: [234, 234, 234],
  hijau: [0, 140, 30], merah: [232, 64, 64], biru: [31, 122, 224],
};
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const titikHuruf = {};
function huruf(nama) {
  return (titikHuruf[nama] ||= { g: HURUF[nama].g, d: Uint8Array.from(atob(HURUF[nama].d), (c) => c.charCodeAt(0)) });
}
const glyph = (f, c) => f.g[c] || f.g["?"];
const lebar = (nama, s) => [...String(s)].reduce((a, c) => a + glyph(huruf(nama), c)[0], 0);
function potong(nama, s, maks) {
  if (lebar(nama, s) <= maks) return s;
  let a = [...s];
  while (a.length && lebar(nama, a.join("") + "…") > maks) a.pop();
  return a.join("").trimEnd() + "…";
}

class Kanvas {
  constructor(w, h) { this.w = w; this.h = h; this.p = new Uint8Array(w * h * 3).fill(255); }
  titik(x, y, c, a) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    for (let k = 0; k < 3; k++) this.p[i + k] += Math.round((c[k] - this.p[i + k]) * a);
  }
  kotak(x0, y0, x1, y1, c, a = 1) {
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(this.w, Math.round(x1)); y1 = Math.min(this.h, Math.round(y1));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.titik(x, y, c, a);
  }
  datar(x0, x1, y, c, tebal = 2, putus = 0) {
    const t = Math.round(y - tebal / 2);
    if (!putus) return this.kotak(x0, t, x1, t + tebal, c);
    for (let x = x0; x < x1; x += putus * 2) this.kotak(x, t, Math.min(x + putus, x1), t + tebal, c);
  }
  bulat(cx, cy, r, c) {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const a = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x - cx, y - cy)));
      if (a) this.titik(x, y, c, a);
    }
  }
  /** Tulis teks; y = garis dasar huruf. */
  teks(nama, s, x, y, c = WARNA.teks, rata = "kiri") {
    const f = huruf(nama);
    let pena = rata === "kanan" ? x - lebar(nama, s) : rata === "tengah" ? x - lebar(nama, s) / 2 : x;
    for (const ch of String(s)) {
      const [maju, dx, dy, w, h, awal] = glyph(f, ch), px = Math.round(pena) + dx, py = Math.round(y) + dy;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const n = awal + j * w + i, v = n % 2 ? f.d[n >> 1] & 15 : f.d[n >> 1] >> 4;
        if (v) this.titik(px + i, py + j, c, v / 15);
      }
      pena += maju;
    }
  }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
async function png({ w, h, p }) {
  const mentah = new Uint8Array((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) mentah.set(p.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  const padat = new Uint8Array(await new Response(new Blob([mentah]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const bagian = (jenis, isi) => {
    const b = new Uint8Array(isi.length + 12), v = new DataView(b.buffer);
    v.setUint32(0, isi.length); b.set([...jenis].map((x) => x.charCodeAt(0)), 4); b.set(isi, 8);
    let crc = 0xffffffff;
    for (let i = 4; i < b.length - 4; i++) crc = CRC[(crc ^ b[i]) & 255] ^ (crc >>> 8);
    v.setUint32(b.length - 4, (crc ^ 0xffffffff) >>> 0);
    return b;
  };
  const kepala = new Uint8Array(13), v = new DataView(kepala.buffer);
  v.setUint32(0, w); v.setUint32(4, h); kepala.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(await new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), bagian("IHDR", kepala), bagian("IDAT", padat), bagian("IEND", new Uint8Array())]).arrayBuffer());
}

const angka = (v, d) => v.toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });
function langkah(rentang, n) {
  const x = rentang / n, p = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 5, 10].map((k) => k * p).find((k) => k >= x);
}

function gambarPanel(k, panel, candles, area, kecil) {
  const { x0, y0, x1, y1 } = area, kotak = panel.kotak || [], label = kecil ? "kecil" : "tebal";
  const atas = y0 + (kecil ? 50 : kotak.length ? 60 : 20), bawah = y1 - 44;
  if (panel.judul) k.teks("tebal", potong("tebal", panel.judul, x1 - x0), x0, y0 + 28);
  if (!candles.length) throw new Error("candle untuk gambar kosong");

  const harga = [...candles.flatMap((c) => [c.h, c.l]), ...kotak.flatMap((b) => [...b.isi.flatMap((i) => [i.a, i.b]), ...b.garis.map((g) => g.p)])];
  let lo = Math.min(...harga), hi = Math.max(...harga);
  const ruang = (hi - lo || hi * 0.01) * 0.07;
  lo -= ruang; hi += ruang;
  const Y = (p) => atas + ((hi - p) / (hi - lo)) * (bawah - atas);

  const step = langkah(hi - lo, kecil ? 4 : 7), des = Math.max(0, -Math.floor(Math.log10(step)));
  const ticks = [];
  for (let p = Math.ceil(lo / step) * step; p <= hi; p += step) ticks.push(p);
  const terakhir = candles[candles.length - 1].c, tag = angka(terakhir, terakhir < 1000 ? 2 : terakhir < 10000 ? 1 : 0);
  const sisi = Math.max(lebar("sumbu", tag) + 16, ...ticks.map((p) => lebar("sumbu", angka(p, des)) + 14));
  const kiri = Math.round(x0 + sisi), lebarKotak = kecil ? 190 : 255, sela = 16;
  const kanan = x1 - kotak.length * (lebarKotak + sela);
  for (const p of ticks) {
    k.datar(kiri, x1, Y(p), WARNA.garis);
    if (Math.abs(Y(p) - Y(terakhir)) > 28) k.teks("sumbu", angka(p, des), kiri - 10, Y(p) + 8, WARNA.redup, "kanan");
  }

  // Candle
  const slot = Math.min((kanan - kiri - 8) / candles.length, 26), badan = Math.max(1, Math.floor(slot * 0.68)), X = (i) => kiri + 8 + slot * (i + 0.5);
  candles.forEach((c, i) => {
    const w = c.c >= c.o ? WARNA.hijau : WARNA.merah, x = Math.round(X(i)), a = Math.round(x - badan / 2), sumbu = Math.max(1, Math.min(3, Math.floor(badan / 4)));
    k.kotak(a + (badan - sumbu) / 2, Y(c.h), a + (badan - sumbu) / 2 + sumbu, Y(c.l) + 1, w);
    const t = Y(Math.max(c.o, c.c)), b = Y(Math.min(c.o, c.c));
    k.kotak(a, t, a + badan, Math.max(b, t + 2), w);
  });

  // Label waktu (WIB)
  const lama = candles[candles.length - 1].t - candles[0].t, harian = lama > 1.5 * D;
  const jarak = harian ? Math.ceil(lama / D / (kecil ? 3 : 5)) * D : [1, 2, 3, 4, 6, 12].map((h) => h * HOUR).find((h) => lama / h <= 6) || 12 * HOUR;
  let batas = -Infinity;
  candles.forEach((c, i) => {
    const w = c.t + WIB_OFFSET_MS, d = new Date(w);
    const pas = harian ? Math.floor(w / jarak) !== Math.floor((candles[i - 1]?.t + WIB_OFFSET_MS) / jarak) && i > 0 : w % jarak === 0;
    if (!pas) return;
    const s = harian ? `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]}` : `${String(d.getUTCHours()).padStart(2, "0")}.00`, l = lebar("sumbu", s) / 2;
    if (X(i) - l < batas + 16 || X(i) + l > kanan + sela) return;
    k.teks("sumbu", s, X(i), y1 - 8, WARNA.redup, "tengah");
    batas = X(i) + l;
  });

  // Kotak skenario di sisi kanan
  kotak.forEach((b, n) => {
    const a = kanan + sela + n * (lebarKotak + sela), z = a + lebarKotak;
    if (b.nama) k.teks(label, potong(label, b.nama, lebarKotak), (a + z) / 2, y0 + 34, WARNA.teks, "tengah");
    for (const i of b.isi) k.kotak(a, Y(Math.max(i.a, i.b)), z, Y(Math.min(i.a, i.b)), WARNA[i.warna], i.warna === "biru" ? 0.25 : 0.13);
    let sebelum = -Infinity;
    const tinggi = kecil ? 28 : 34;
    for (const g of [...b.garis].sort((p, q) => q.p - p.p)) {
      if (g.warna) k.datar(a, z, Y(g.p), WARNA[g.warna], kecil ? 3 : 4);
      const y = Math.max(g.warna ? Y(g.p) - 9 : Y(g.p) + 9, sebelum + tinggi);
      k.teks(g.warna ? label : kecil ? "sumbu" : "biasa", potong(label, g.label, lebarKotak - 16), a + 12, y);
      sebelum = y;
    }
  });

  // Harga terakhir, dan titik masuk/keluar
  k.datar(kiri, kotak.length ? kanan + 6 : x1, Y(terakhir), WARNA.teks, 2, 8);
  k.kotak(kiri - sisi, Y(terakhir) - 17, kiri, Y(terakhir) + 17, WARNA.teks);
  k.teks("sumbu", tag, kiri - 8, Y(terakhir) + 8, WARNA.latar, "kanan");
  for (const m of panel.tanda || []) {
    let i = candles.findIndex((c, j) => c.t <= m.t && (candles[j + 1]?.t ?? Infinity) > m.t);
    if (i < 0) continue;
    k.bulat(X(i), Y(m.p), 13, WARNA.latar);
    k.bulat(X(i), Y(m.p), 10, WARNA[m.warna]);
    const l = lebar(label, m.label), kiriSaja = X(i) + 20 + l > kanan, x = kiriSaja ? X(i) - 20 - l : X(i) + 20;
    k.kotak(x - 6, Y(m.p) - 18, x + l + 6, Y(m.p) + 18, WARNA.latar, 0.88);
    k.teks(label, m.label, x, Y(m.p) + 10);
  }
}

/** isi = { judul, sub, kaki, panel: [...] }; candles = satu deret candle per panel. Kembalikan PNG (Uint8Array). */
export async function gambar(isi, candles) {
  const banyak = isi.panel.length > 1, baris = Math.ceil(isi.panel.length / 2), tp = banyak ? 430 : 780, atas = 136;
  const k = new Kanvas(W, atas + (banyak ? baris * tp : tp) + 56);
  k.teks("judul", potong("judul", isi.judul, W - 80), 40, 68);
  k.teks("biasa", potong("biasa", isi.sub, W - 80), 40, 110, WARNA.redup);
  isi.panel.forEach((p, i) => {
    const x0 = banyak ? (i % 2 ? 556 : 40) : 40, y0 = atas + (banyak ? Math.floor(i / 2) * tp : 0);
    gambarPanel(k, p, candles[i], { x0, y0, x1: banyak ? x0 + 484 : W - 40, y1: y0 + tp - (banyak ? 24 : 0) }, banyak);
  });
  if (isi.kaki) k.teks("sumbu", potong("sumbu", isi.kaki, W - 80), 40, k.h - 20, WARNA.redup);
  return png(k);
}
