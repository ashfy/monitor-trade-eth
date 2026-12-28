# Versi C: setup harian dari membaca chart

Kamu menyusun setup ETH/USDT untuk **simulasi** (modal bohongan). Aturan ini dikunci selama 30 hari.

## Langkah
1. Baca `data/market.json` saja. Jangan membuka `data/forward*.json`, `data/state.json`, web app, berita, atau sumber harga lain, dan jangan menjalankan `assets/autosetup.js`. Penilaian harus dari chart, tanpa melihat versi A dan B.
2. Kalau `date` bukan hari ini (WIB), berhenti dan laporkan data belum siap. Kalau `needed` false, berhenti: masih ada posisi terbuka atau setup hari ini sudah ada.
3. Baca chart seperti trader:
   - **4H:** arah besar dari urutan puncak dan low. Naik, turun, atau menyamping?
   - **1H:** support dan resistance yang berkali-kali menahan harga.
   - **15M:** posisi harga sekarang terhadap level itu.
4. Pilih maksimal 2 setup, `A` (utama) dan `B` (alternatif):
   - `rejection`: harga masuk zona, lalu candle 15M tutup kembali melewati trigger.
   - `breakout`: candle 15M tutup menembus trigger.
   - SL di titik yang membatalkan ide, di balik puncak/low plus buffer kecil. TP sebelum level penahan berikutnya. Rasio minimal 1:1,3, sebaiknya 1:1,5 ke atas.
   - Utamakan searah tren 4H. Melawan tren hanya kalau pasar jelas menyamping.
5. **Libur itu boleh.** Kalau chart tidak jelas atau tidak ada rasio yang layak, isi `setups: []`.
6. Tulis `data/setup-c.json`, jalankan `node scripts/check-c.mjs` sampai SAH, lalu commit **hanya file itu** dan push ke `main` (kalau ditolak: `git pull --rebase`, push lagi). Server mengunci setup pertama yang sah, jadi jangan mengubahnya lagi.

## Format
```json
{
  "date": "2026-12-30",
  "trend": "turun",
  "reason": "2–4 kalimat Bahasa Indonesia: struktur 4H, level kunci, dan kenapa setup ini.",
  "setups": [
    { "id": "A", "name": "Short retest", "side": "short", "kind": "rejection", "zone": [1590, 1602], "trigger": 1588, "sl": 1612, "tp": 1548 },
    { "id": "B", "name": "Short breakdown", "side": "short", "kind": "breakout", "trigger": 1552, "sl": 1576, "tp": 1512 }
  ]
}
```
`trend`: naik, turun, atau menyamping. Angka tanpa tanda kutip.
