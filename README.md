# Monitor Trade ETH

Web app untuk memantau setup trading ETH/USDT futures harian: chart live dengan level setup, deteksi trigger otomatis, hitung ukuran posisi, jurnal dan statistik, plus notifikasi Telegram.

App ini **hanya memantau dan mencatat**. Order tetap dipasang sendiri di Binance, jadi tidak ada API key trading yang disimpan.

## Isi project

```
index.html              Web app (GitHub Pages)
assets/engine.js        Mesin aturan trade (dipakai web app dan monitor)
assets/app.js           Logika web app
assets/pesan.js         Teks dan susunan gambar notifikasi Telegram
assets/gambar.js        Menggambar chart jadi PNG (huruf dari huruf.js)
assets/style.css        Tampilan
supabase/               Monitor server: Edge Function + jadwal pg_cron tiap menit
scripts/monitor.mjs     Monitor cadangan, dijalankan manual lewat GitHub Actions
.github/workflows/      Workflow cadangan (manual)
data/config.json        Aturan trading (risiko, kurs, leverage, rasio minimal, dst.)
data/setup.json         Setup hari ini (diisi dari web app)
data/journal.json       Jurnal trade (sudah berisi 6 trade 9–14 Nov)
data/state.json         Status terakhir dari monitor server
tests/                  Tes mesin aturan (npm test)
```

## Aturan yang dijalankan mesin

1. **Rejection:** harga harus masuk zona dulu, lalu candle 15M tutup kembali melewati trigger.
2. **Breakout / breakdown:** candle 15M tutup menyeberangi trigger. Kalau harga sudah di seberang trigger sejak awal, tidak dihitung.
3. **Entry:** limit di harga tutup candle konfirmasi (bisa diganti ke level trigger di tab Atur).
4. **Rasio minimal 1:1,3** dihitung ulang dari harga entry. Di bawah itu, setup dilewati.
5. **Jendela isi 30 menit** (2 candle). Tidak terisi berarti batal.
6. **Satu trade per hari.** Setelah satu order terisi, setup lain tidak dipakai.
7. **Batas trigger 23.00 WIB.** Posisi yang sudah terbuka tetap dipantau sampai kena SL atau TP.
8. Kalau SL dan TP tersentuh di candle yang sama, hasilnya dihitung **SL** (konservatif). Di candle tempat limit terisi, hanya SL yang dicek.
9. Ukuran posisi = risiko ÷ jarak SL. Fee 0,05% per sisi.

## Cara pasang (sekali saja)

1. **Buat repo baru** di GitHub, misalnya `monitor-trade-eth`, dengan visibilitas **Public**. GitHub Pages dan menit Actions gratis hanya untuk repo publik di akun gratis.
2. **Upload semua isi folder ini** ke repo (tombol *Add file → Upload files*, atau `git push`).
3. **Aktifkan GitHub Pages:** *Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`*. Web app akan ada di `https://<username>.github.io/monitor-trade-eth/`.
4. **Izinkan Actions menulis ke repo:** *Settings → Actions → General → Workflow permissions → Read and write permissions*.
5. **Buat token untuk web app:** *Settings akun → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*. Pilih *Only select repositories* → repo ini, lalu *Repository permissions → Contents: Read and write*. Tempel token di tab **Atur** web app. Token hanya disimpan di browser itu.
6. **Notifikasi Telegram (opsional):**
   - Chat `@BotFather`, kirim `/newbot`, simpan token bot.
   - Kirim pesan apa saja ke bot barumu, buka `https://api.telegram.org/bot<TOKEN>/getUpdates`, catat angka `chat.id`.
   - Di repo: *Settings → Secrets and variables → Actions → New repository secret*: `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID`.
7. **Tes monitor:** tab *Actions → Monitor trade → Run workflow* menjalankan monitor cadangan sekali.

## Pemakaian harian

1. Buka tab **Setup**, isi tanggal dan level setup A / B, lalu **Simpan ke GitHub**.
2. Tab **Pantau** menampilkan chart, status, dan kejadian. Saat trigger terpenuhi, kartu status memberi tahu harga limit, SL, TP, dan ukuran posisi yang harus dipasang di Binance. Telegram juga mengirim pesan yang sama.
3. Saat TP atau SL kena, trade otomatis masuk ke **Jurnal**. Kalau hasil di Binance berbeda, tekan **ubah** dan isi P/L sebenarnya.

## Monitor server (Supabase)

Monitor jalan di project Supabase `monitor-trade` tiap menit. Secret yang dipakai: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GH_TOKEN` (token GitHub, berlaku 90 hari, perlu diganti sebelum habis). Cek kesehatan: tabel `heartbeat` mencatat waktu dan hasil putaran terakhir.

## Batasan yang perlu diketahui

- **Notifikasi dicek tiap menit**, tetapi trigger baru muncul setelah candle 15M tutup.
- **Binance Futures menolak server di AS**, termasuk server GitHub Actions. Monitor server otomatis memakai harga **spot** Binance (`data-api.binance.vision`), yang biasanya selisih beberapa dolar dari perp. Web app mencoba Futures dulu, lalu pindah ke Spot kalau Futures tidak bisa diakses dari jaringanmu. Sumber data selalu ditulis di pesan Telegram dan di app.
- **Repo publik berarti jurnal juga publik.** Token dan secret Telegram tidak ikut terlihat.
- **Project Supabase gratis bisa dijeda** setelah seminggu tanpa aktivitas. Kalau notifikasi berhenti, cek status project-nya.
- Hasil di app adalah simulasi dari candle 15M. Pucuk harga di Binance bisa berbeda, terutama kalau SL atau TP hanya tersentuh tipis. Selalu cocokkan dengan Order History.
- Ini alat bantu disiplin, bukan nasihat keuangan.

## Tes

```bash
npm test
```

Tes memakai candle nyata 15 Nov 2026 dan beberapa kasus buatan (long breakout, rasio kurang, tidak menyeberang, SL dan TP di candle yang sama, lewat batas waktu).

## Forward test otomatis (simulasi)

Tiap hari pukul 07.00 WIB monitor menyusun setup sendiri (`assets/autosetup.js`), memantaunya, dan mencatat hasilnya di `data/forward.json` selama 30 hari. Tanpa uang sungguhan. Aturan dan pengaturannya dikunci sejak hari pertama, jadi perubahan di tab Atur tidak mempengaruhi simulasi.

Ada empat versi: **A** (`data/forward.json`, metode awal). **C** (`data/forward-c.json`): Claude membaca `data/market.json` tiap pagi lewat tugas terjadwal dan menulis `data/setup-c.json` sesuai `VERSI-C.md`; server mengunci setup pertama yang sah. **D** (`data/forward-d.json`): entry dan SL sama dengan A, libur kalau ADX 4H tidak di atas 25, dan TP mengikuti support/resistance harian (`assets/versid.js`, aturan di `VERSI-D.md`). Versi B (A dengan filter ADX, TP 1:1,7) dihentikan 29 Des 2026 sebelum sempat trade, digantikan D. **E** (`data/forward-e.json`): ikut tren harian di ETH, BTC, BNB, dan SOL, dicek pukul 21.00 WIB, tanpa TP (`assets/versie.js`, aturan di `VERSI-E.md`).
